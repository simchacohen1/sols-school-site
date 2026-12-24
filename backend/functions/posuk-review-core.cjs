'use strict';
// Posuk Practice teacher review (Issue #694).
//
// The student makes ONE recording (reading + translation together) and
// submits it. There is no AI grading: the teacher listens and grades it.
//
//   submit  : free for Posuk Practice; −5 points for Mishnayos Practice (the balance may go negative). The posuk is then
//             "pending" and cannot be submitted again until it is graded.
//   grade   : the teacher taps a number from 0 to 10. Posuk Practice pays half of it, rounded normally (10 and 9 = 5 points,
//             8 and 7 = 4 ...). Mishnayos Practice, and Posuk recordings sent while sending still cost 5 points, pay the
//             number itself (10 points for a 10): see pointsRule on the submission. 10 = gold standard: the
//             posuk is locked for 30 days. 1-9 = points, no lock (the student
//             may re-record for gold). 0 = no points, the student may retry.
//             The teacher can change the number later: the server pays or
//             takes back only the difference and updates the lock.
//             A re-record only pays the difference from the best score the
//             student already earned on that posuk (6 then 10 -> +4), so
//             points cannot be farmed.
//   redo    : with a grade the teacher can also ask for a redo. The grade and its
//             points count as usual; the posuk opens again for the student to
//             record and send again (normal send fee), even when it would be
//             gold-locked or not open for sending. Sending again clears the redo.
//           Or a redo WITHOUT a mark (noMark): no grade and no points; the posuk
//             just opens again and the student sees "Redo" with the note.
//   discard : the teacher deletes a waiting recording without grading it.
//             A 5-point charge, if there was one, is refunded; nothing is awarded,
//             the posuk is not locked and can be submitted again.
//
// Students can write their own attempt records, so nothing here trusts
// them for grades or points. Submissions, per-posuk review status and all
// point changes are written only by this server code (rules: write false).

const wordMarks = require('./posuk-word-marks-core.cjs');

const SUBMIT_COST = 5;        // Mishnayos Practice. Posuk Practice sends are free (pointsRule 'half').
const HALF_RULE = 'half';
const MAX_SPLIT_PARTS = 40;   // "Split into parts" makes 2-4; "Smaller parts" (a stored list per posuk) can be many more
const SEFORIM = Object.freeze(['Bereishis', 'Shemos', 'Vayikra', 'Bamidbar', 'Devarim']);
const GOLD_POINTS = 10;
const LOCK_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_RANGE = 40;
const MAX_MISTAKES = 100;
const REDO_NOTE_MAX = 300;
// A teacher's short note as it is saved: one line, no angle brackets, at most 300 characters.
const cleanNote = text => [...String(text == null ? '' : text)].filter(c => c >= ' ' && c !== '<' && c !== '>').join('').trim().slice(0, REDO_NOTE_MAX);
const SOURCES = Object.freeze({ submit: 'posuk-submit', gold: 'posuk-gold', refund: 'posuk-refund' });

const validKey = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const validSelectionKey = v => typeof v === 'string' && /^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*_\d{1,3}_\d{1,3}(?:-\d{1,3})?$/.test(v) && v.length <= 120;
const fail = (message, code = 400) => { throw Object.assign(new Error(message), { code }); };
const EXCUSE_WHY = Object.freeze(['absent', 'excused']);
const validDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
// A missed pasuk's key ("ChayeiSarah_23_2", or a range "ChayeiSarah_23_2-4"): a database key, no dots or slashes.
const validExcuseKey = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(v);

// "Vayeitzei_29_5-7" → ["Vayeitzei_29_5","Vayeitzei_29_6","Vayeitzei_29_7"]
function posukKeysForSelection(selectionKey){
  if(!validSelectionKey(selectionKey)) return null;
  const parts = selectionKey.split('_');
  const last = parts.pop(), perek = Number(parts.pop()), prefix = parts.join('_');
  const m = /^(\d+)(?:-(\d+))?$/.exec(last);
  const start = Number(m[1]), end = Number(m[2] || m[1]);
  if(!perek || !start || end < start || end - start + 1 > MAX_RANGE) return null;
  const out = [];
  for(let n = start; n <= end; n++) out.push(prefix + '_' + perek + '_' + n);
  return { prefix, perek, start, end, keys: out };
}

// Points to pay for one grade: only the part above the best score the student
// already earned on this posuk before this recording.
// rule 'half' = half the grade, rounded normally (at most 5). Both grades are turned into points by this recording's own rule.
function pointsForGrade({ score, prior = 0, rule = null }){
  const worth = n => rule === HALF_RULE ? Math.round(n / 2) : n;
  return Math.max(0, worth(score) - worth(prior));
}
const statusForScore = score => score >= GOLD_POINTS ? 'gold' : score > 0 ? 'scored' : 'retry';

function intInRange(v, min, max){
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

// Is this posuk blocked from a new submission right now?
function blockedReason(row, now){
  if(!row || typeof row !== 'object') return '';
  if(row.status === 'pending') return 'pending';
  if(row.status === 'gold' && Number(row.lockedUntil) > now && row.redo !== true) return 'gold';
  return '';
}

const balanceCore = require('./rewards-balance-core.cjs');

function createPosukReview({ rtdb, now = () => Date.now(), SR_ROOT = 'studentRewards', resolveRewardStudentId, studentInfo, fileExists }){
  const reviewsRef = sid => rtdb.ref(`posukPractice/reviews/${sid}`);
  const submissionRef = (sid, id) => rtdb.ref(`posukPractice/submissions/${sid}/${id}`);

  // Posts an already-authorized point change exactly once. Unlike the other
  // awards this does NOT clamp at zero: the owner wants the −5 submit charge
  // to be able to take a balance below zero, and a later gold award must add
  // its full amount to a negative balance.
  async function postPoints({ requestId, rewardStudentId, studentId, source, amount, reason, record }){
    const ref = rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
    const info = studentInfo ? await studentInfo(rewardStudentId) : { name: rewardStudentId, classId: null };
    const claimId = `${now()}_${Math.random().toString(36).slice(2)}`;
    const seed = { id: requestId, status: 'processing', automatic: true, amount, source, reason,
      practiceStudentId: studentId, studentId, rewardStudentId, studentName: info.name, classId: info.classId,
      createdAt: now(), claimId, ...record };
    const tx = await ref.transaction(cur => cur ? undefined : seed);
    const claimed = tx.committed && tx.snapshot.val()?.claimId === claimId;
    if(!claimed){
      const existing = (await ref.get()).val() || {};
      return { ok: true, newlyPosted: false, status: existing.status || 'approved', amount: Number(existing.actualAmount ?? existing.amount ?? amount) };
    }
    const bal = await balanceCore.change(rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`), amount);
    if(!bal.committed){
      await ref.update({ status: 'error', lastError: 'Balance update did not commit' });
      return { ok: false, error: 'Could not update the point balance.' };
    }
    const balanceAfter = Number(bal.snapshot.val() || 0);
    await ref.update({ status: 'approved', actualAmount: amount, balanceAfter, balanceBefore: bal.before, approvedAutomatically: true,
      reviewedBy: 'Posuk Practice teacher review', reviewedAt: now() });
    return { ok: true, newlyPosted: true, status: 'approved', amount, balanceAfter };
  }

  async function submit({ studentId, classId, selectionKey, attemptId, hebrewText, sefer }){
    if(!validKey(studentId)) fail('Student sign-in required.', 401);
    if(!validKey(attemptId)) fail('Missing recording.');
    const sel = posukKeysForSelection(String(selectionKey || ''));
    if(!sel) fail('Choose a valid posuk.');

    const attempt = (await rtdb.ref(`posukPractice/attempts/${studentId}/${selectionKey}/${attemptId}`).get()).val();
    // Mishnayos Practice: one recording per line. The attempt holds lineAudio/<line number>; all of them are sent together.
    const isMishnah = attempt?.unit === 'mishnah';
    const lineAudio = [];
    if(attempt && isMishnah && attempt.lineAudio && typeof attempt.lineAudio === 'object'){
      for(const [n, v] of Object.entries(attempt.lineAudio)){
        const line = Number(n), p = String(v?.path || '');
        if(!v || !Number.isInteger(line) || line < 1 || line > 80 || !p) continue;
        if(!p.startsWith(`posukPractice/${studentId}/`) || p.includes('..')) fail('That recording does not belong to you.', 403);
        if(fileExists && !(await fileExists(p))) fail('A line recording was not uploaded. Please record it again.', 409);
        lineAudio.push({ line, path: p, mimeType: String(v.mime || '').slice(0, 60) || null, durationMs: Number(v.durationMs) || null });
      }
      lineAudio.sort((a, b) => a.line - b.line);
    }
    // Posuk Practice "Split into parts" and "Smaller parts": one recording per section, all sent together in one free send.
    // The attempt holds partAudio/<part number>, partsCount and partTexts. Every section must be there, in order.
    const partAudio = [];
    let partTexts = [];
    if(attempt && !isMishnah && attempt.partAudio && typeof attempt.partAudio === 'object'){
      const wanted = Number(attempt.partsCount);
      if(!Number.isInteger(wanted) || wanted < 2 || wanted > MAX_SPLIT_PARTS) fail('The sections were not saved. Please record again.', 409);
      for(const [n, v] of Object.entries(attempt.partAudio)){
        const part = Number(n), p = String(v?.path || '');
        if(!v || !Number.isInteger(part) || part < 1 || part > wanted || !p) continue;
        if(!p.startsWith(`posukPractice/${studentId}/`) || p.includes('..')) fail('That recording does not belong to you.', 403);
        if(fileExists && !(await fileExists(p))) fail('A section recording was not uploaded. Please record it again.', 409);
        partAudio.push({ part, path: p, mimeType: String(v.mime || '').slice(0, 60) || null, durationMs: Number(v.durationMs) || null });
      }
      partAudio.sort((a, b) => a.part - b.part);
      if(partAudio.length !== wanted) fail('Record every section before sending.', 409);
      partTexts = Array.isArray(attempt.partTexts) ? attempt.partTexts.slice(0, wanted).map(t => String(t || '').slice(0, 1500)) : [];
    }
    const audioPath = lineAudio.length ? lineAudio[0].path : partAudio.length ? partAudio[0].path : String(attempt?.combinedAudioStoragePath || '');
    if(!attempt || !audioPath || (isMishnah && !lineAudio.length)) fail('The recording was not saved. Please record again.', 409);
    if(!audioPath.startsWith(`posukPractice/${studentId}/`) || audioPath.includes('..')) fail('That recording does not belong to you.', 403);
    if(!lineAudio.length && !partAudio.length && fileExists && !(await fileExists(audioPath))) fail('The recording file was not uploaded. Please record again.', 409);

    const existing = (await submissionRef(studentId, attemptId).get()).val();
    if(existing) return { ok: true, alreadySubmitted: true, submission: existing };

    // One transaction over this student's whole review node, so every posuk
    // in the selection is checked and marked pending together.
    const t = now();
    let blocked = null, redoFrom = null;
    const tx = await reviewsRef(studentId).transaction(cur => {
      blocked = null; redoFrom = null;
      const next = { ...(cur || {}) };
      for(const key of sel.keys){
        const why = blockedReason(next[key], t);
        if(why){ blocked = { key, why, lockedUntil: next[key].lockedUntil || null }; return; }
        // Sending again answers a redo request: remember which recording asked for it.
        if(next[key] && next[key].redo === true && next[key].submissionId && !redoFrom)
          redoFrom = { id: String(next[key].submissionId), note: next[key].redoNote || null, at: Number(next[key].redoAt) || null,
            unit: next[key].unit || null, sefer: next[key].sefer || null, selectionKey: next[key].selectionKey || null };
      }
      for(const key of sel.keys) next[key] = { status: 'pending', submissionId: attemptId, selectionKey, submittedAt: t, bestPoints: Number(next[key]?.bestPoints) || 0 };
      return next;
    });
    if(!tx.committed){
      if(blocked?.why === 'pending') fail('This posuk is waiting for your teacher to grade it.', 409);
      if(blocked?.why === 'gold') fail('This posuk is gold standard and locked until ' + new Date(Number(blocked.lockedUntil)).toDateString() + '.', 409);
      fail('Could not submit. Please try again.', 409);
    }

    const cost = isMishnah ? SUBMIT_COST : 0;
    const submission = {
      id: attemptId, studentId, classId: validKey(classId) ? classId : null, selectionKey,
      sefer: validKey(String(sefer || '')) ? String(sefer) : null,
      perek: sel.perek, startPosuk: sel.start, endPosuk: sel.end, posukKeys: sel.keys,
      hebrewText: String(hebrewText || '').slice(0, 4000),
      audioStoragePath: audioPath, mimeType: String(attempt.combinedAudioMimeType || '').slice(0, 60) || null,
      durationMs: Number(attempt.combinedDurationMs) || lineAudio.reduce((sum, l) => sum + (l.durationMs || 0), 0) || partAudio.reduce((sum, l) => sum + (l.durationMs || 0), 0) || null,
      ...(isMishnah ? { unit: 'mishnah', lineAudio } : {}),
      ...(partAudio.length ? { partAudio, partsCount: partAudio.length, partTexts } : {}),
      ...(redoFrom ? { redoFrom } : {}),
      status: 'pending', submittedAt: t, submitCost: cost,
      // Kept on the recording, so one that was paid for keeps the old points even when it is graded or changed later.
      ...(isMishnah ? {} : { pointsRule: HALF_RULE })
    };
    await submissionRef(studentId, attemptId).set(submission);
    if(redoFrom) await submissionRef(studentId, redoFrom.id).update({ redoResolvedAt: t, redoResolvedBy: attemptId }).catch(() => {});

    let charge = { ok: false, error: 'No Student Rewards profile.' };
    const rewardStudentId = resolveRewardStudentId ? await resolveRewardStudentId(studentId) : null;
    if(rewardStudentId && cost){
      charge = await postPoints({ requestId: `posuksubmit_${studentId}_${attemptId}`.slice(0, 220), rewardStudentId, studentId,
        source: SOURCES.submit, amount: -cost, reason: `${isMishnah ? 'Mishnayos' : 'Posuk'} Practice submitted — ${sel.prefix} Perek ${sel.perek} · ${isMishnah ? 'Mishnah section' : 'Posuk'} ${sel.start}${sel.end > sel.start ? '–' + sel.end : ''}`,
        record: { submissionId: attemptId, selectionKey, perek: sel.perek, posuk: sel.start } });
    }
    await submissionRef(studentId, attemptId).update({ submitCharged: !!charge.ok, rewardStudentId: rewardStudentId || null });
    return { ok: true, submission: { ...submission, submitCharged: !!charge.ok }, pointsCharged: charge.ok ? cost : 0, balanceAfter: charge.balanceAfter ?? null };
  }

  // Shared by grade and discard: the teacher must own this student and class.
  async function loadForTeacher({ scope, studentId, submissionId }){
    if(!validKey(studentId) || !validKey(submissionId)) fail('Missing submission.');
    if(scope && !scope.students?.[studentId]) fail('This student does not belong to your selected class.', 403);
    const ref = submissionRef(studentId, submissionId);
    const before = (await ref.get()).val();
    if(!before) fail('Submission not found.', 404);
    if(scope && scope.selected && before.classId && !(scope.students[studentId].classIds || [scope.students[studentId].classId]).includes(before.classId))
      fail('This submission belongs to another class.', 403);
    return { ref, before };
  }
  const keysOf = sub => Array.isArray(sub.posukKeys) ? sub.posukKeys : (posukKeysForSelection(sub.selectionKey)?.keys || []);
  const unitWord = sub => sub && sub.unit === 'mishnah' ? 'Mishnah section' : 'Posuk';
  const toolName = sub => sub && sub.unit === 'mishnah' ? 'Mishnayos Practice' : 'Posuk Practice';
  const refLabel = sub => `Perek ${sub.perek} · ${unitWord(sub)} ${sub.startPosuk}${sub.endPosuk > sub.startPosuk ? '–' + sub.endPosuk : ''}`;

  // points: a whole number 0-10. Can be called again to change the grade.
  // (Old cached pages that send gold + mistakes still work.)
  // comment: the teacher's optional words, shown to the boy with his grade (any grade, not only a redo). Left out (an older page) = keep it.
  async function grade({ teacherEmail, scope, studentId, submissionId, points: picked, gold, mistakes, redo, redoNote, noMark, comment }){
    // A redo with no mark: only when the teacher asks for it on purpose (noMark) together with a redo and no number.
    const markless = noMark === true && redo === true && (picked === undefined || picked === null);
    let score = null;
    if(markless){
      // no grade at all
    }else if(picked !== undefined && picked !== null){
      score = intInRange(picked, 0, GOLD_POINTS);
      if(score === null) fail('Pick a grade from 0 to 10.');
    }else{
      const m = intInRange(mistakes ?? 0, 0, MAX_MISTAKES);
      if(m === null) fail('Mistakes must be a whole number from 0 to ' + MAX_MISTAKES + '.');
      score = gold === true ? Math.max(0, GOLD_POINTS - m) : 0;
    }
    const t = now();
    const wantRedo = redo === true;
    const note = wantRedo ? cleanNote(redoNote) : '';
    const { ref, before } = await loadForTeacher({ scope, studentId, submissionId });
    if(before.status === 'deleted') fail('This recording was deleted.', 409);
    if(markless && before.status !== 'pending' && before.status !== 'redo') fail('This recording already has a mark. Give a mark with the redo instead.', 409);
    if(wantRedo){
      // A redo only makes sense while this is still his latest recording for the posuk.
      const rows = (await reviewsRef(studentId).get()).val() || {};
      if(!keysOf(before).some(key => rows[key] && rows[key].submissionId === submissionId))
        fail('He already sent a newer recording for this posuk, so a redo is not needed.', 409);
    }

    // The best score earned on these posuk(im) BEFORE this recording. It was
    // copied into the review row when the student sent it; once saved here it
    // stays on the submission so a later change of grade still has it.
    let prior = Number(before.priorPoints);
    if(before.priorPoints === undefined || before.priorPoints === null || !Number.isFinite(prior)){
      const reviewRows = (await reviewsRef(studentId).get()).val() || {};
      prior = keysOf(before).reduce((best, key) => {
        const row = reviewRows[key];
        return row && row.submissionId === submissionId ? Math.max(best, Number(row.bestPoints) || 0) : best;
      }, 0);
    }
    // A change of an already-saved grade: bestPoints in the row then includes
    // this recording's own score, so only trust it for a first grade.
    if(before.status !== 'pending' && !(before.priorPoints !== undefined && before.priorPoints !== null)) prior = 0;
    const status = markless ? 'redo' : statusForScore(score);
    const target = markless ? 0 : pointsForGrade({ score, prior, rule: before.pointsRule });
    let delta = 0, seq = 0, paidBefore = 0;
    const tx = await ref.transaction(cur => {
      if(cur === null) return null;
      if(cur.status === 'deleted') return;
      if(markless && cur.status !== 'pending' && cur.status !== 'redo') return;
      // Older grades only recorded pointsAwarded (gold + any bonus), so that is what was paid.
      paidBefore = cur.status === 'pending' ? 0 : Number.isFinite(Number(cur.pointsPaid)) ? Number(cur.pointsPaid) : (Number(cur.pointsAwarded) || 0);
      delta = target - paidBefore;
      seq = (Number(cur.gradeSeq) || 0) + 1;
      const sameRedo = cur.redo === true && (cur.redoNote || '') === note && !cur.redoResolvedAt;
      return { ...cur, status, score, mistakes: 0, bonus: 0, pointsAwarded: target, pointsPaid: target, priorPoints: prior, gradeSeq: seq,
        gradedAt: t, gradedBy: String(teacherEmail || '').slice(0, 200), lockedUntil: status === 'gold' && !wantRedo ? t + LOCK_MS : null, teacherNote: comment === undefined ? (cur.teacherNote || null) : (cleanNote(comment) || null),
        redo: wantRedo, redoNote: wantRedo && note ? note : null, redoAt: wantRedo ? (sameRedo && cur.redoAt ? cur.redoAt : t) : null, redoResolvedAt: null };
    });
    if(!tx.committed){
      const live = (await ref.get()).val() || {};
      if(live.status === 'deleted') fail('This recording was deleted.', 409);
      fail('Could not save the grade. Please try again.', 409);
    }
    const sub = tx.snapshot.val() || { ...before };

    // Update the per-posuk status, but only where this submission is still the one on record.
    await reviewsRef(studentId).transaction(cur => {
      const next = { ...(cur || {}) };
      for(const key of keysOf(sub)){
        if(next[key] && next[key].submissionId !== submissionId) continue;
        next[key] = { status, submissionId, selectionKey: sub.selectionKey, submittedAt: sub.submittedAt || null,
          gradedAt: t, lockedUntil: sub.lockedUntil || null, score, bestPoints: markless ? prior : Math.max(prior, score),
          mistakes: 0, bonus: 0, pointsAwarded: target,
          ...(sub.redo === true ? { redo: true, redoNote: sub.redoNote || null, redoAt: sub.redoAt || t, unit: sub.unit || null, sefer: sub.sefer || null } : {}) };
      }
      return next;
    });

    let award = { ok: true, amount: 0 };
    if(delta !== 0){
      const rewardStudentId = sub.rewardStudentId || (resolveRewardStudentId ? await resolveRewardStudentId(studentId) : null);
      if(rewardStudentId){
        award = await postPoints({ requestId: `posukgrade_${studentId}_${submissionId}_${seq}`.slice(0, 220), rewardStudentId, studentId,
          source: SOURCES.gold, amount: delta,
          reason: `${toolName(sub)} grade ${score}/10${prior ? ' (already had ' + prior + ')' : ''}${paidBefore ? ' — grade changed' : ''} — ${refLabel(sub)}`,
          record: { submissionId, selectionKey: sub.selectionKey, perek: sub.perek || null, posuk: sub.startPosuk || null, score, priorPoints: prior } });
      }else award = { ok: false, error: 'No Student Rewards profile.' };
      if(!award.ok){
        // Nothing was posted, so keep the record of what was paid honest.
        await ref.transaction(cur => cur ? { ...cur, pointsPaid: (Number(cur.pointsPaid) || 0) - delta } : cur);
      }
      await ref.update({ pointsPosted: !!award.ok });
    }
    return { ok: true, submission: { ...sub, pointsPosted: delta !== 0 ? !!award.ok : null }, points: delta, pointsTotal: target,
      pointsPosted: !!award.ok, score, priorPoints: prior, status, redo: wantRedo };
  }

  // The teacher adds, changes or clears the comment on a recording he already graded. Only the comment: the grade, the points and the
  // lock stay exactly as they are. commentedAt makes the boy's "new grade" alert show again, so clearing a comment does not touch it.
  async function saveComment({ scope, studentId, submissionId, comment }){
    const { ref } = await loadForTeacher({ scope, studentId, submissionId });
    const note = cleanNote(comment), t = now();
    const tx = await ref.transaction(cur => {
      if(cur === null) return null;
      if(cur.status === 'pending' || cur.status === 'deleted') return;
      return { ...cur, teacherNote: note || null, ...(note && note !== cur.teacherNote ? { commentedAt: t } : {}) };
    });
    if(!tx.committed) fail('Give this recording a grade first. The comment goes with it.', 409);
    return { ok: true, submission: tx.snapshot.val() };
  }

  // The teacher deletes a waiting recording without grading it. The record is
  // kept (status "deleted"), nothing is awarded, the posuk is not locked, and
  // a 5-point submit charge, if there was one, is refunded.
  // byStudent: the student deleting their own recording (same rule: only while it is still waiting for the teacher).
  async function discard({ teacherEmail, scope, studentId, submissionId, byStudent = false }){
    const t = now();
    let ref;
    if(byStudent){
      if(!validKey(studentId)) fail('Student sign-in required.', 401);
      if(!validKey(submissionId)) fail('Missing submission.');
      ref = submissionRef(studentId, submissionId);
      if(!(await ref.get()).val()) fail('Recording not found.', 404);
    }else{
      ({ ref } = await loadForTeacher({ scope, studentId, submissionId }));
    }
    const tx = await ref.transaction(cur => {
      if(cur === null) return null;
      if(cur.status !== 'pending') return;
      return { ...cur, status: 'deleted', deletedAt: t, deletedBy: byStudent ? 'student' : String(teacherEmail || '').slice(0, 200), pointsAwarded: 0 };
    });
    if(!tx.committed){
      const live = (await ref.get()).val() || {};
      if(live.status === 'deleted') fail('This recording was already deleted.', 409);
      if(live.status && live.status !== 'pending') fail('This recording was already graded, so it can no longer be deleted.', 409);
      fail('Could not delete the recording. Please try again.', 409);
    }
    const sub = tx.snapshot.val();

    // Put each posuk back the way it was before this recording was sent.
    await reviewsRef(studentId).transaction(cur => {
      const next = { ...(cur || {}) };
      for(const key of keysOf(sub)){
        const row = next[key];
        if(!row || row.submissionId !== submissionId) continue;
        const best = Number(row.bestPoints) || 0;
        // Deleting the recording he sent to answer a redo puts the redo request back.
        const back = sub.redoFrom ? { redo: true, redoNote: sub.redoFrom.note || null, redoAt: sub.redoFrom.at || null, submissionId: sub.redoFrom.id,
          unit: sub.redoFrom.unit || null, sefer: sub.redoFrom.sefer || null, selectionKey: sub.redoFrom.selectionKey || sub.selectionKey } : {};
        if(best > 0) next[key] = { status: statusForScore(best), score: best, bestPoints: best, lockedUntil: null, mistakes: 0, pointsAwarded: 0, ...back };
        else delete next[key];
      }
      return Object.keys(next).length ? next : null;
    });

    if(sub.redoFrom && sub.redoFrom.id) await submissionRef(studentId, sub.redoFrom.id).update({ redoResolvedAt: null, redoResolvedBy: null }).catch(() => {});

    let refund = { ok: true, amount: 0 };
    if(sub.submitCharged === true){
      const rewardStudentId = sub.rewardStudentId || (resolveRewardStudentId ? await resolveRewardStudentId(studentId) : null);
      refund = rewardStudentId
        ? await postPoints({ requestId: `posukrefund_${studentId}_${submissionId}`.slice(0, 220), rewardStudentId, studentId,
            source: SOURCES.refund, amount: SUBMIT_COST, reason: `${toolName(sub)} recording deleted by ${byStudent ? 'student' : 'teacher'}, 5 points refunded — ${refLabel(sub)}`,
            record: { submissionId, selectionKey: sub.selectionKey, perek: sub.perek || null, posuk: sub.startPosuk || null } })
        : { ok: false, error: 'No Student Rewards profile.' };
      await ref.update({ refundPosted: !!refund.ok });
    }
    return { ok: true, refunded: refund.ok && sub.submitCharged === true ? SUBMIT_COST : 0, refundPosted: !!refund.ok };
  }

  // The teacher taps words of the posuk (read wrong / translated wrong). This only stores the marks and the SUGGESTED
  // score worked out from them. It never touches status, score, points, the lock or the Student Rewards balance.
  async function saveWordMarks({ teacherEmail, scope, studentId, submissionId, readWrong, translationWrong }){
    const { ref, before } = await loadForTeacher({ scope, studentId, submissionId });
    if(before.status === 'deleted') fail('This recording was deleted.', 409);
    const record = wordMarks.build(before.hebrewText, readWrong, translationWrong);
    const t = now();
    const tx = await ref.transaction(cur => {
      if(cur === null) return null;
      if(cur.status === 'deleted') return;
      return { ...cur, wordReview: { ...record, markedAt: t, markedBy: String(teacherEmail || '').slice(0, 200) } };
    });
    if(!tx.committed) fail('Could not save the word marks. Please try again.', 409);
    return { ok: true, total: record.total, suggested: record.suggested, markedAt: t };
  }

  // True when the teacher has asked this student to redo any of these posuk keys (a redo opens the posuk for sending).
  async function hasRedo({ studentId, keys }){
    if(!validKey(studentId) || !Array.isArray(keys) || !keys.length) return false;
    const rows = (await reviewsRef(studentId).get()).val() || {};
    return keys.some(key => rows[key] && rows[key].redo === true);
  }

  // ---------- Absent / Excused (the weekly Nigri marks leave these out: not a 0, not counted at all) ----------
  // One recording: excused = { why: 'absent'|'excused', at, by } on the submission. why '' takes it off. Grades, points,
  // the lock and the redo are never touched.
  async function excuse({ teacherEmail, scope, studentId, submissionId, why }){
    const w = String(why || '');
    if(w && !EXCUSE_WHY.includes(w)) fail('Choose Absent or Excused.');
    const { ref, before } = await loadForTeacher({ scope, studentId, submissionId });
    if(before.status === 'deleted') fail('This recording was deleted.', 409);
    const t = now();
    const tx = await ref.transaction(cur => {
      if(cur === null) return null;
      if(cur.status === 'deleted') return;
      const next = { ...cur };
      if(w) next.excused = { why: w, at: t, by: String(teacherEmail || '').slice(0, 200) }; else delete next.excused;
      return next;
    });
    if(!tx.committed) fail('Could not save. Please try again.', 409);
    return { ok: true, excused: w ? { why: w, at: t } : null };
  }
  // A pasuk he missed (no recording to tap), or a whole day: posukPractice/excusals/<student>/<YYYY-MM-DD>/day or
  // .../pesukim/<posukKey> = { why, at, by }. Written only here (no browser rule); read back with listExcusals.
  const excusalsPath = sid => `posukPractice/excusals/${sid}`;
  function checkStudent(scope, studentId){
    if(!validKey(studentId)) fail('Missing student.');
    if(scope && !scope.students?.[studentId]) fail('This student does not belong to your selected class.', 403);
  }
  async function excuseMissed({ teacherEmail, scope, studentId, day, posukKey, why }){
    checkStudent(scope, studentId);
    const w = String(why || ''), d = String(day || ''), k = posukKey == null ? '' : String(posukKey);
    if(w && !EXCUSE_WHY.includes(w)) fail('Choose Absent or Excused.');
    if(!validDay(d)) fail('Choose a day.');
    if(k && !validExcuseKey(k)) fail('That pasuk cannot be marked here.');
    const ref = rtdb.ref(excusalsPath(studentId) + '/' + d + '/' + (k ? 'pesukim/' + k : 'day'));
    const t = now();
    if(w) await ref.set({ why: w, at: t, by: String(teacherEmail || '').slice(0, 200) }); else await ref.remove();
    return { ok: true, excused: w ? { why: w, at: t } : null };
  }
  // { studentId: { 'YYYY-MM-DD': { day: why, pesukim: { key: why } } } } for days from..to (at most 8 days), only the
  // teacher's own students.
  async function listExcusals({ scope, studentIds, from, to }){
    const a = String(from || ''), b = String(to || '');
    if(!validDay(a) || !validDay(b) || b < a || (Date.parse(b) - Date.parse(a)) > 8 * 86400000) fail('Choose a one-week window.');
    const out = {};
    for(const sid of (Array.isArray(studentIds) ? studentIds.slice(0, 80) : [])){
      if(!validKey(sid) || (scope && !scope.students?.[sid])) continue;
      const rows = (await rtdb.ref(excusalsPath(sid)).get()).val() || {};   // a few short entries per boy: read them all, keep the week
      const days = {};
      Object.entries(rows).forEach(([d, row]) => {
        if(!validDay(d) || d < a || d > b || !row) return;
        const day = row.day && EXCUSE_WHY.includes(row.day.why) ? row.day.why : '';
        const pesukim = {};
        Object.entries(row.pesukim || {}).forEach(([k, v]) => { if(v && EXCUSE_WHY.includes(v.why)) pesukim[k] = v.why; });
        if(day || Object.keys(pesukim).length) days[d] = { day, pesukim };
      });
      out[sid] = days;
    }
    return { ok: true, students: out };
  }

  // "Smaller parts": a teacher adds, moves or removes the breaks of one posuk, for every class. words = how many words the
  // posuk has, breaks = a part ends after these words (none = the boys do not see "Smaller parts" there). The boys' page reads
  // posukPractice/settings/smallerParts; who changed what stays in smallerPartsLog, which they cannot read.
  async function saveSmallerParts({ teacherEmail, sefer, perek, posuk, words, breaks }){
    const p = Number(perek), n = Number(posuk), total = Number(words);
    if(!SEFORIM.includes(sefer) || !Number.isInteger(p) || p < 1 || p > 60 || !Number.isInteger(n) || n < 1 || n > 200) fail('Choose a posuk.');
    if(!Number.isInteger(total) || total < 2 || total > 200) fail('This posuk is too short to split.');
    if(!Array.isArray(breaks) || breaks.length >= MAX_SPLIT_PARTS || breaks.some((b, i) => !Number.isInteger(b) || b < 1 || b >= total || (i > 0 && b <= breaks[i - 1])))
      fail('Those breaks do not fit this posuk. Please reload the page and try again.');
    const ref = rtdb.ref(`posukPractice/settings/smallerParts/${sefer}/${p}/${n}`), t = now();
    const before = (await ref.get()).val() || null, entry = { words: total, breaks, at: t };
    await ref.set(entry);
    await rtdb.ref(`posukPractice/smallerPartsLog/${sefer}_${p}_${n}/${t}`).set({ before, after: entry, by: String(teacherEmail || '').slice(0, 200) });
    return { ok: true, entry };
  }

  return { submit, grade, saveComment, discard, postPoints, saveWordMarks, hasRedo, excuse, excuseMissed, listExcusals, saveSmallerParts };
}

module.exports = { createPosukReview, EXCUSE_WHY, posukKeysForSelection, pointsForGrade, statusForScore, blockedReason, validSelectionKey,
  SUBMIT_COST, GOLD_POINTS, LOCK_MS, SOURCES };
