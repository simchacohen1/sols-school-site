/* Shorashim (new page): homework mode (?hw=...&hwItem=...). The homework item is ticked by itself, the same rule as the old page:
   - ?hwMinutes=N: done after N minutes of practice (at most 180),
   - otherwise: done after one round of practice (10 answers) or 5 minutes of practice.
   app.js sends a "shorashim-practice" event after every answer ({seconds} since the last one, at most 120).
   Nothing runs outside homework mode (HomeworkMode.active is false). Counts survive a reload (sessionStorage). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimHomework = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const ROUND_ANSWERS = 10, DEFAULT_SECONDS = 300, MAX_STEP = 120;

  function wantSeconds(minutes) { const m = Number(minutes); return m > 0 ? Math.min(m, 180) * 60 : 0; }
  /* counts = {answers, seconds}; returns the new counts (never changes the one given) */
  function add(counts, seconds) {
    const s = Math.max(0, Math.min(MAX_STEP, Math.round(Number(seconds) || 0)));
    return { answers: (Number(counts && counts.answers) || 0) + 1, seconds: (Number(counts && counts.seconds) || 0) + s };
  }
  function isDone(counts, need) {
    const a = Number(counts && counts.answers) || 0, s = Number(counts && counts.seconds) || 0;
    return need ? s >= need : (a >= ROUND_ANSWERS || s >= DEFAULT_SECONDS);
  }
  function statusText(need) {
    return need ? 'Practice Shorashim for ' + Math.round(need / 60) + ' minutes. It is ticked on your homework by itself.'
      : 'Practice Shorashim: one round (10 answers) or 5 minutes. It is ticked on your homework by itself.';
  }

  function start(w) {
    const HM = w && w.HomeworkMode;
    if (!HM || !HM.active || HM.isDone()) return false;
    const key = 'shorashimRevampHw_' + HM.assignmentId + '_' + HM.itemId, need = wantSeconds(HM.params.get('hwMinutes'));
    let counts; try { counts = JSON.parse(w.sessionStorage.getItem(key) || 'null'); } catch (e) { counts = null; }
    counts = counts || { answers: 0, seconds: 0 };
    let finished = false;
    HM.setStatus(statusText(need));
    w.addEventListener('shorashim-practice', ev => {
      if (finished) return;
      counts = add(counts, ev && ev.detail && ev.detail.seconds);
      try { w.sessionStorage.setItem(key, JSON.stringify(counts)); } catch (e) { /* private mode */ }
      if (!isDone(counts, need)) return;
      finished = true;
      try { HM.complete(); } catch (e) { console.warn(e); }
    });
    return true;
  }

  if (typeof window !== 'undefined' && window.document) start(window);
  return { ROUND_ANSWERS, DEFAULT_SECONDS, wantSeconds, add, isDone, statusText, start };
});
