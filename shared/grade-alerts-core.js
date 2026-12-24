'use strict';
/* Grade alerts for students: pure helpers (no Firebase, no page). Used by grade-alerts.js on the student home page
   and by tests/grade-alerts.test.cjs.

   When a teacher grades a Posuk Practice recording or a Rashi reading, the student gets a red badge on that tool's tile and a
   pop-up the next time he is on the site. These helpers turn the stored grades into "alert items" and decide which are new.

   An item is: { key, kind: 'posuk'|'mishnayos'|'rashi', tool, at, sig, title, gradeText, pointsText, note, hasMarks, readWrong[],
                 translationWrong[], missedWords[], href }
   - key  identifies the graded piece (posuk_<submissionId>, mishnayos_<submissionId> or rashi_<sectionId>)
   - sig  changes when the teacher grades or marks it again, so a regrade alerts again
   - href is relative to the site root (the page that shows the marks) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3GradeAlerts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAY = 24 * 60 * 60 * 1000;
  const FIRST_RUN_DAYS = 7;   // a device that never ran this alerts only for grades from the last week
  const num = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  // The 0-10 grade the student sees for one Posuk Practice submission, or null when it is not graded.
  function posukScore(sub) {
    if (!sub) return null;
    const status = String(sub.status || '');
    if (!['gold', 'scored', 'retry'].includes(status)) return null;
    const s = num(sub.score);
    if (s !== null) return clamp(s, 0, 10);
    if (status === 'gold') return clamp(10 - (num(sub.mistakes) || 0), 0, 10);
    return 0;
  }

  // Mishnayos Practice sends are saved in the same place as Posuk Practice, marked unit: 'mishnah'.
  const isMishnah = sub => !!sub && sub.unit === 'mishnah';
  function refLabel(sub) {
    const a = Number(sub.startPosuk), b = Number(sub.endPosuk || a);
    return (isMishnah(sub) && sub.sefer ? sub.sefer + ' · ' : '') + 'Perek ' + Number(sub.perek) + (isMishnah(sub) ? ' · Mishnah part ' : ' · Posuk ') + a + (b > a ? '–' + b : '');
  }

  // WM: B3PosukWordMarks. The words the teacher marked, only when the saved marks still match the posuk text.
  function posukWrongWords(sub, WM) {
    const rev = sub && sub.wordReview;
    const none = { hasMarks: false, read: [], translation: [] };
    if (!WM || !rev || !sub.hebrewText) return none;
    const words = WM.splitWords(sub.hebrewText);
    if (!words.length || rev.total !== words.length || !(rev.words || []).every((w, n) => w && w.w === words[n])) return none;
    const wrong = WM.wrongSets(rev);
    const pick = set => words.filter((_, i) => set.has(i));
    return { hasMarks: true, read: pick(wrong.read), translation: pick(wrong.translation) };
  }

  // A comment the teacher added after the grade alerts again. The same ending in fromPosuk and posukSeen.
  const commentSig = sub => (num(sub.commentedAt) ? '|c' + num(sub.commentedAt) : '');

  function posukHref(sub, id) {
    const p = new URLSearchParams();
    if (sub.sefer) p.set('sefer', sub.sefer);
    p.set('perek', String(Number(sub.perek)));
    p.set('posuk', String(Number(sub.startPosuk)));
    if (Number(sub.endPosuk) > Number(sub.startPosuk)) p.set('endPosuk', String(Number(sub.endPosuk)));
    p.set('marks', id);
    return (isMishnah(sub) ? 'record-mishnayos' : 'record_pesukim') + '/student.html?' + p.toString();
  }

  // submissions: posukPractice/submissions/<studentId>. WM: B3PosukWordMarks.
  function fromPosuk(submissions, WM) {
    const items = [];
    for (const [rowKey, sub] of Object.entries(submissions || {})) {
      // A redo sent without a mark (status 'redo') has no grade: the student sees "Redo" and the note.
      const noMark = !!sub && sub.status === 'redo' && sub.redo === true;
      const score = noMark ? null : posukScore(sub);
      const gradedAt = num(sub && sub.gradedAt);
      if ((score === null && !noMark) || gradedAt === null) continue;
      const id = String(sub.id || rowKey);
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || !num(sub.perek) || !num(sub.startPosuk)) continue;
      const marks = posukWrongWords(sub, WM);
      const markedAt = num(sub.wordReview && sub.wordReview.markedAt) || 0;
      const points = num(sub.pointsAwarded) || 0;
      // The teacher graded it AND asked him to record it again; it stays a "redo" until he sends it again.
      const redo = sub.redo === true && !sub.redoResolvedAt;
      const redoAt = redo ? (num(sub.redoAt) || gradedAt) : 0;
      const commentedAt = num(sub.commentedAt) || 0;
      items.push({
        key: (isMishnah(sub) ? 'mishnayos_' : 'posuk_') + id, kind: isMishnah(sub) ? 'mishnayos' : 'posuk', tool: isMishnah(sub) ? 'Mishnayos Practice' : 'Posuk Practice', at: Math.max(gradedAt, markedAt, redoAt, commentedAt),
        sig: gradedAt + '|' + markedAt + (redo ? '|r' + redoAt : '') + commentSig(sub), title: refLabel(sub), redo,
        noMark, score,
        gradeText: noMark ? 'Redo' : score + '/10' + (sub.status === 'gold' ? ' · Gold standard' : ''),
        pointsText: noMark ? '' : '+' + points + ' point' + (points === 1 ? '' : 's') + (num(sub.bonus) ? ' (includes ' + num(sub.bonus) + ' bonus)' : ''),
        note: redo && sub.redoNote ? String(sub.redoNote) : sub.teacherNote ? String(sub.teacherNote) : '',
        hasMarks: marks.hasMarks, readWrong: marks.read, translationWrong: marks.translation, missedWords: [],
        href: posukHref(sub, id)
      });
    }
    return items;
  }

  // The words (as read) that contain a letter the teacher marked "not read right". LM: B3RashiLetterMarks.
  function rashiMissedWords(review, LM) {
    if (!review || !LM || !Array.isArray(review.words)) return [];
    const missed = new Set(review.missed || []), out = [];
    let offset = 0;
    for (const w of review.words) {
      const tk = LM.tokenize(w);
      for (const word of tk.words) {
        if (word.some(p => p.letter && missed.has(p.i + offset))) out.push(word.map(p => p.text).join(''));
      }
      offset += tk.total;
    }
    return out;
  }

  // Same names as backend/functions/rashi-recording-core.cjs (SECTIONS), so the student sees what he recorded.
  const RASHI_LABELS = Object.freeze({
    zayin: 'Mission 1 (ז) words', bet: 'Mission 2 (בּ / ב) words', tsadi: 'Mission 3 (צ) words', alef: 'Mission 4 (א) words',
    tsadisofit: 'Mission 5 (ץ) words', memsofit: 'Mission 6 (ם) words', shin: 'Mission 7 (שׁ / שׂ) words', samech: 'Mission 8 (ס) words',
    finalreview: 'Final review words', words2: '2-letter words', words3: '3-letter words', words4: '4-letter words'
  });
  function rashiLabel(id) {
    if (RASHI_LABELS[id]) return RASHI_LABELS[id];
    const m = /^(vayeira|chayeisarah)-(\d+)-(\d+)$/.exec(String(id));
    return m ? (m[1] === 'chayeisarah' ? 'Parshas Chayei Sarah ' : 'Parshas Vayeira ') + m[2] + ':' + m[3] : 'Rashi reading';
  }

  // sections: the "sections" of the rashi-student-status answer. LM: B3RashiLetterMarks.
  function fromRashi(sections, LM) {
    const items = [];
    for (const [id, e] of Object.entries(sections || {})) {
      if (!e || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) continue;
      if (e.status !== 'approved' && e.status !== 'rejected') continue;
      const at = Math.max(num(e.reviewedAt) || 0, num(e.review && e.review.markedAt) || 0);
      if (!at) continue;
      const review = e.review || null, points = num(e.points) || 0;
      const redo = e.redo === true, redoAt = redo ? (num(e.redoAt) || at) : 0;
      let gradeText, pointsText;
      if (e.status === 'rejected') { gradeText = 'Try again'; pointsText = ''; }
      else if (e.letterMode && review) { gradeText = points + ' of 5 points'; pointsText = ''; }
      else {
        gradeText = e.grade != null ? 'Grade ' + e.grade + '/100' : 'Approved';
        pointsText = '+' + points + ' point' + (points === 1 ? '' : 's');
      }
      items.push({
        key: 'rashi_' + id, kind: 'rashi', tool: 'Rashi Letters', at: Math.max(at, redoAt), sig: String(at) + (redo ? '|r' + redoAt : ''), redo,
        title: rashiLabel(id), gradeText, pointsText,
        note: redo && e.redoNote ? String(e.redoNote) : e.feedback ? String(e.feedback) : '',
        hasMarks: !!review, readWrong: [], translationWrong: [], missedWords: rashiMissedWords(review, LM),
        href: 'rashi-letters/student.html?gradeAlert=' + encodeURIComponent(id)
      });
    }
    return items;
  }

  // store: { <key>: { sig, shown, viewed } } the student has already seen. since: when this student first used alerts (ms).
  // Returns { badge: items not opened yet, popup: items the pop-up has not shown yet }, newest first.
  function plan(items, store, since) {
    const badge = [], popup = [];
    for (const it of items) {
      const seen = store && store[it.key];
      if (seen && seen.sig === it.sig) {
        if (!seen.viewed || it.redo) badge.push(it);   // a redo keeps its badge until he sends the posuk again
        if (!seen.shown) popup.push(it);
      } else if (it.at > since) { badge.push(it); popup.push(it); }
      else if (it.redo) badge.push(it);
    }
    const byNew = (a, b) => b.at - a.at;
    return { badge: badge.sort(byNew), popup: popup.sort(byNew) };
  }

  // The note saved when the student has opened a graded piece, so its badge clears. Same key and sig as the alert item.
  function seenRecord(key, sig, now) { return { sig: String(sig), shown: true, viewed: true, at: now }; }
  function posukSeen(sub, now) {
    const gradedAt = num(sub && sub.gradedAt);
    if ((posukScore(sub) === null && !(sub && sub.status === 'redo' && sub.redo === true)) || gradedAt === null) return null;
    const id = String(sub.id || '');
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
    const redo = sub.redo === true && !sub.redoResolvedAt;   // same signature as fromPosuk, so opening a redo does not re-alert
    return { key: (isMishnah(sub) ? 'mishnayos_' : 'posuk_') + id, value: seenRecord(null, gradedAt + '|' + (num(sub.wordReview && sub.wordReview.markedAt) || 0) + (redo ? '|r' + (num(sub.redoAt) || gradedAt) : '') + commentSig(sub), now) };
  }
  function rashiSeen(id, e, now) {
    if (!e || (e.status !== 'approved' && e.status !== 'rejected') || !/^[A-Za-z0-9_-]{1,100}$/.test(String(id))) return null;
    const at = Math.max(num(e.reviewedAt) || 0, num(e.review && e.review.markedAt) || 0);
    return at ? { key: 'rashi_' + id, value: seenRecord(null, String(at) + (e.redo === true ? '|r' + (num(e.redoAt) || at) : ''), now) } : null;
  }
  // Grades he has not looked at yet: new since the last time (or first week), or shown but never opened. A redo he has already
  // opened is NOT listed again here (it stays in the tool's redo list until he sends the posuk again).
  function unseen(items, store, since) {
    const out = [];
    for (const it of items) {
      const seen = store && store[it.key];
      if (seen && seen.sig === it.sig) { if (!seen.viewed) out.push(it); }
      else if (it.at > since) out.push(it);
    }
    // Redos first, then the newest first.
    return out.sort((a, b) => (b.redo ? 1 : 0) - (a.redo ? 1 : 0) || b.at - a.at);
  }
  // The "seen" note for an item the student has now looked at (same key and sig as the item).
  const seenFromItem = (item, now) => ({ key: item.key, value: seenRecord(null, item.sig, now) });
  // More than this many new grades are shown as a short summary, not one card each.
  const SUMMARY_OVER = 5;

  const firstRunSince = now => now - FIRST_RUN_DAYS * DAY;
  const countFor = (items, kind) => items.filter(i => i.kind === kind).length;
  const countRedo = (items, kind) => items.filter(i => i.kind === kind && i.redo).length;

  return { DAY, FIRST_RUN_DAYS, unseen, seenFromItem, posukScore, posukWrongWords, posukSeen, rashiSeen, SUMMARY_OVER, fromPosuk, rashiMissedWords, rashiLabel, fromRashi, plan, firstRunSince, countFor, countRedo };
});
