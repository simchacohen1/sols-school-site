/* Shorashim student page: keeps the small  rec.stats  block the teacher dashboard reads
   (answers and accuracy per day, active seconds per day, words missed most, when a word became mastered).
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
})();
