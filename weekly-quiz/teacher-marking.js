/* Quiz Center teacher: "Mark this question" (every boy's answer to one question, one after another) and typed answers that
 * are the same as the answer key marking themselves.
 * Loaded after teacher-live.js; uses the page's globals (db, QROOT, allLaunches, responsesByLaunch, saveAnswerMark …).
 * The single-answer "Review answer" window stays as it was. */

/* =====================  MARK THIS QUESTION  ===================== */
let markQ = null;   // {lid, i, studentId, key, busy, note}

// Every boy who answered this question, in the same order as the table. On Reports a boy's finished retake counts instead of
// his first try (as in the table), so each entry carries its own quiz id.
function markQuestionItems(lid, i, results) {
  const launch = launchById(lid); if (!launch) return [];
  return rosterRowsForLaunch(launch).map(st => {
    const id = results ? studentDisplayAttempt(lid, st.id).id : lid;
    return { studentId: st.id, name: st.name, launchId: id, r: responseFor(st.id, i, responsesByLaunch(id) || {}) };
  });
}
function markQuestionCounts(items) {
  const answered = items.filter(x => x.r);
  return { answered, total: answered.length, marked: answered.filter(x => !WQMarks.isPending(x.r)).length, missing: items.length - answered.length };
}
// The next boy who still needs marking, looking after the current one first and then from the top. '' = nobody is left.
function nextToMark(answered, fromId) {
  const at = answered.findIndex(x => x.studentId === fromId);
  for (let k = 1; k <= answered.length; k++) { const x = answered[(at + k) % answered.length]; if (WQMarks.isPending(x.r)) return x.studentId; }
  return '';
}
function openMarkQuestion(i, source, launchId) {
  const results = source === 'results', lid = launchId || (results ? resultsLaunchId : activeLaunchId);
  if (!launchById(lid)) return;
  const qr = byId('qResultsModal'); if (qr) qr.classList.add('hidden');
  const { answered } = markQuestionCounts(markQuestionItems(lid, i, results));
  markQ = { lid, i, results, studentId: nextToMark(answered, '') || (answered[0] ? answered[0].studentId : ''), key: '', busy: false, note: '' };
  byId('markQuestionModal').classList.remove('hidden');
  renderMarkQuestion(); byId('markQuestionBox').focus();
}
function closeMarkQuestion() { markQ = null; byId('markQuestionModal').classList.add('hidden'); }
function markQuestionResultText(r) {
  if (WQMarks.isPending(r)) return 'Waiting for you to mark it';
  const p = WQTypes.pointsOf(r);
  return (p >= 1 ? '✓ Correct' : p > 0 ? '◐ ' + WQTypes.fmtPoints(p) + ' of 1 point' : '✗ Incorrect') + (r.adjusted ? ' (marked by a teacher)' : r.autoMarked ? ' (same as the answer key)' : '');
}
// Also called when answers arrive while the window is open: the note and points being typed are kept unless the answer shown changed.
function renderMarkQuestion() {
  if (!markQ) return;
  const { lid, i } = markQ, c = markQuestionCounts(markQuestionItems(lid, i, markQ.results)), list = c.answered;
  let at = list.findIndex(x => x.studentId === markQ.studentId);
  if (at < 0 && list.length) { at = 0; markQ.studentId = list[0].studentId; }
  const cur = list[at] || null, launch = launchById(cur ? cur.launchId : lid), q = asArray(launch && launch.quizSnapshot && launch.quizSnapshot.questions)[i];
  if (!q) { closeMarkQuestion(); return; }
  const qLid = cur ? cur.launchId : lid;
  byId('markQTitle').textContent = 'Mark question ' + (i + 1);
  byId('markQCount').textContent = c.marked + ' of ' + c.total + ' marked';
  byId('markQCount').classList.toggle('all', !!c.total && c.marked === c.total);
  byId('markQMissing').textContent = c.missing ? c.missing + (c.missing === 1 ? ' boy has' : ' boys have') + ' not answered' : '';
  byId('markQQuestion').textContent = WQTypes.questionLine(viewOf(q, qLid, true));
  byId('markQKey').textContent = questionKeyText(q, qLid) || '(no answer key)';
  byId('markQBoy').textContent = cur ? cur.name : '';
  byId('markQPlace').textContent = cur ? 'Boy ' + (at + 1) + ' of ' + list.length : '';
  byId('markQAnswer').textContent = cur ? responseText(q, cur.r, qLid) : 'No boy has answered this question yet.';
  const res = byId('markQResult'); res.textContent = cur ? markQuestionResultText(cur.r) : '';
  res.className = 'mq-result ' + (cur ? cellClass(cur.r) : '');
  byId('markQStatus').textContent = markQ.busy ? 'Saving…' : markQ.note;
  const typed = WQTypes.typeOf(q) === 'freetext';
  byId('markQPointsRow').classList.toggle('hidden', !typed || !cur);
  const key = cur ? cur.launchId + '/' + cur.studentId + '/' + (cur.r.submittedAt || '') : '';
  if (key !== markQ.key) {
    markQ.key = key; byId('markQNote').value = '';
    const p = cur ? WQTypes.pointsOf(cur.r) : 0; byId('markQPoints').value = cur && cur.r.adjusted && p > 0 && p < 1 ? String(p) : '0.5';
  }
  markQ.shown = cur;
  byId('markQPrev').disabled = markQ.busy || at <= 0;
  byId('markQNext').disabled = markQ.busy || at < 0 || at >= list.length - 1;
  ['markQRight', 'markQWrong', 'markQGive'].forEach(id => { byId(id).disabled = markQ.busy || !cur; });
}
function stepMarkQuestion(d) {
  if (!markQ || markQ.busy) return;
  const list = markQuestionCounts(markQuestionItems(markQ.lid, markQ.i, markQ.results)).answered, x = list[list.findIndex(y => y.studentId === markQ.studentId) + d];
  if (!x) return;
  markQ.studentId = x.studentId; markQ.note = ''; renderMarkQuestion(); byId('markQuestionBox').focus();
}
async function markQuestionAnswer(mark) {
  if (!markQ || markQ.busy || !markQ.shown) return;
  const me = markQ, cur = me.shown, ctx = { launchId: cur.launchId, studentId: cur.studentId, i: me.i, response: cur.r };
  me.busy = true; me.note = ''; renderMarkQuestion();
  let how = 'failed';
  try {
    // A boy may still be changing his answer: never mark one the teacher has not seen.
    const now = (await db.ref(QROOT + '/responses/' + ctx.launchId + '/' + ctx.studentId + '/' + ctx.i).once('value')).val();
    if (!now || (now.submittedAt || 0) !== (cur.r.submittedAt || 0)) how = 'changed';
    else how = await saveAnswerMark(ctx, mark, byId('markQNote').value.trim());
  } catch (e) { console.error(e); }
  if (how !== 'failed') await refreshQuizLaunch(ctx.launchId).catch(e => console.warn('Could not refresh this quiz after marking:', e));
  me.busy = false;
  if (markQ !== me) return;   // closed (or opened again) while saving
  if (how === 'failed') me.note = 'Could not save. Check your connection and try again.';
  else if (how === 'changed') me.note = cur.name + ' just changed his answer. Look again, then mark it.';
  else {
    const next = nextToMark(markQuestionCounts(markQuestionItems(me.lid, me.i, me.results)).answered, cur.studentId);
    if (next) { me.studentId = next; me.note = cur.name + ' saved.'; } else me.note = '✓ Saved. Every answer to this question is marked.';
  }
  renderMarkQuestion(); byId('markQuestionBox').focus();
}
function giveMarkQuestionPoints() {
  const raw = byId('markQPoints').value, v = Number(raw);
  if (raw === '' || !isFinite(v) || v < 0 || v > 1) { if (markQ) { markQ.note = 'Give points from 0 to 1 (for example 0.5 for half).'; renderMarkQuestion(); } return; }
  return markQuestionAnswer(Math.round(v * 100) / 100);
}
document.addEventListener('keydown', e => {
  if (!markQ) return;
  if (e.key === 'Escape') { closeMarkQuestion(); return; }
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;   // moving inside a box he types in
  e.preventDefault(); stepMarkQuestion(e.key === 'ArrowRight' ? 1 : -1);
});

/* =====================  TYPED ANSWERS THE SAME AS THE KEY MARK THEMSELVES  ===================== */
// New answers are marked when the boy sends them. This catches the ones already waiting from before: only an answer that is
// still waiting and is the same as the key is changed, never one a teacher marked. Each is tried once per page visit.
const autoMarkTried = new Set();
async function autoMarkWaiting(launchIds) {
  const jobs = [];
  (launchIds || Object.keys(allResponses)).forEach(lid => {
    const launch = launchById(lid), by = responsesByLaunch(lid) || {}; if (!launch) return;
    asArray(launch.quizSnapshot && launch.quizSnapshot.questions).forEach((q, i) => {
      if (WQTypes.typeOf(q) !== 'freetext') return;
      Object.keys(by).forEach(sid => {
        const r = responseFor(sid, i, by), key = lid + '/' + sid + '/' + i + '/' + ((r && r.submittedAt) || '');
        if (!waitingSameAsKey(q, r) || autoMarkTried.has(key)) return;
        autoMarkTried.add(key); jobs.push({ launchId: lid, studentId: sid, i, q });
      });
    });
  });
  const changed = new Set();
  for (const j of jobs) {
    try {
      const res = await db.ref(QROOT + '/responses/' + j.launchId + '/' + j.studentId + '/' + j.i).transaction(cur => {
        if (cur === null) return null;   // not loaded yet: the server's copy is asked for and this runs again
        return waitingSameAsKey(j.q, cur) ? { ...cur, pending: null, points: 1, correct: true, originalPoints: 1, originalCorrect: true, autoMarked: true } : undefined;
      }, undefined, false);
      if (!res.committed || !res.snapshot.exists()) continue;
      changed.add(j.launchId);
      await writeAudit('auto_marked', false, true, 'Same as the answer key', { wasPending: true, beforePoints: 0, afterPoints: 1 }, j);
      await syncCompletionScore(j.launchId, j.studentId);
    } catch (e) { console.warn('Could not mark an answer that is the same as the key:', e); }
  }
  for (const lid of changed) await refreshQuizLaunch(lid).catch(e => console.warn('Could not refresh this quiz:', e));
  return changed.size;
}
function waitingSameAsKey(q, r) {
  return !!r && r.pending === true && r.adjusted !== true && !!r.answer && WQTypes.sameTyped(r.answer.text, q.modelAnswer);
}
