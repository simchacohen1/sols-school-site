/* Shorashim student page: keeps the small  rec.stats  block the teacher dashboard reads
   (answers and accuracy per day, which activities and words per day, active seconds per day, words missed most,
   when a word became mastered) and tells the teacher what the boy is doing right now (rec.presence).
   Nothing here changes what the student sees. Loaded after app.js, mastery-core.js, shorashim-words.js, class-metrics-core.js. */
(function () {
  'use strict';
  const C = window.ShorashimClass, M = window.ShorashimMastery;
  if (!C || !M) return;
  let timer = null, lastSeconds = null;

  const rec = () => { try { return student(); } catch (e) { return null; } };
  function saveSoon() { clearTimeout(timer); timer = setTimeout(() => { try { saveDB(); } catch (e) { /* offline */ } }, 1500); }

  window.addEventListener('shorashim-answer', e => {
    const s = rec(), d = e.detail || {}; if (!s || !d.key) return;
    const now = Date.now(); C.recordAnswer(s, d.key, !!d.ok, now);
    try {
      const g = window.B3Words && window.B3Words.groups('shorashim', s).find(x => x.keys.includes(d.key));
      if (g) C.markMastered(s, g, now);
    } catch (err) { /* the answer is already counted */ }
    saveSoon();
  });

  // Every credited activity (right answer, finished trace, matched pair, learned card) is also logged per day,
  // so the teacher can filter the class by Today / This week. The original recording is untouched.
  if (!M.__statsWrapped) {
    M.__statsWrapped = true;
    const orig = M.recordPractice;
    M.recordPractice = function (studentObj, itemKey, stageId, now) {
      const n = orig.apply(this, arguments);
      if (n) { try { C.recordActivity(studentObj, itemKey, stageId, now || Date.now()); } catch (e) { /* the practice is already counted */ } }
      return n;
    };
  }

  // Active time per day: the page already counts totalActiveSeconds while the boy is on Learn, Review or Games; add the
  // time he spends on the practice screen (not counted there) and record both per day. Saved at most every 20 seconds.
  let lastSave = 0;
  setInterval(() => {
    const s = rec(); if (!s) return;
    const total = Number(s.totalActiveSeconds) || 0; let add = 0;
    if (lastSeconds !== null && total > lastSeconds && total - lastSeconds < 600) add += total - lastSeconds;
    lastSeconds = total;
    try { if (activeScreenId === 'practiceScreen' && document.visibilityState === 'visible' && Date.now() - lastInteraction < 30000) add += 1; } catch (e) { /* page not ready */ }
    if (!add) return;
    C.recordSeconds(s, add, Date.now());
    if (Date.now() - lastSave > 20000) { lastSave = Date.now(); try { saveDB(); } catch (e) { /* offline */ } }
  }, 1000);

  /* ---------- "Right now": rec.presence = { at, act } ---------- */
  const SCREEN_ACT = { studentHome: 'home', learnScreen: 'learn', reviewScreen: 'review', practiceScreen: 'practice', gamesScreen: 'games' };
  let act = 'home', lastPush = 0, lastPushedAct = '';
  function push(force) {
    const s = rec(); if (!s) return;
    const now = Date.now();
    C.setPresence(s, act, now);
    if (!force && act === lastPushedAct && now - lastPush < 30000) return;
    if (now - lastPush < 8000 && act === lastPushedAct) return;
    lastPush = now; lastPushedAct = act;
    try { if (cloudEnabled && cloudStudentId) cloudDb.ref(`${CLOUD_ROOT}/students/${cloudStudentId}/presence`).set(s.presence).catch(() => { /* offline */ }); } catch (e) { /* not signed in */ }
  }
  window.B3Presence = { set(a) { act = a || act; push(true); }, current: () => act };

  const origGo = goScreen;
  goScreen = function presenceAwareGo(id) {
    const r = origGo.apply(this, arguments);
    try { if (activeScreenId === id) { act = SCREEN_ACT[id] || act; push(true); } } catch (e) { /* page not ready */ }
    return r;
  };
  // A light heartbeat while the page is open and he is doing something, so the teacher's list ages out when he leaves.
  setInterval(() => { try { if (document.visibilityState === 'visible' && Date.now() - lastInteraction < 120000 && rec()) push(true); } catch (e) { /* not ready */ } }, 45000);
})();
