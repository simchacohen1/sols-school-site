/* One shared answer to "which words has this student learned?" for the student page.
   The Learned badge, the Mastered badge, Review cycles ("N left in this cycle"), My Words and the
   guided path all use these groups, so the numbers can never disagree.
   Loaded after app.js and mastery-core.js. */
(function () {
  'use strict';
  const M = window.ShorashimMastery;
  if (!M) return;

  // A word counts only while it is a real, visible word in the student's lists.
  function resolve(key) {
    try { const it = getItem(key); return it && isStudentAvailable(it) ? it : null; } catch (e) { return null; }
  }
  function groups(track, rec) {
    try { rec = rec || student(); } catch (e) { return []; }
    if (!rec) return [];
    return M.learnedGroups(rec, resolve, track || 'shorashim');
  }
  function counts(track) {
    const rec = student(), g = groups(track, rec);
    let mastered = 0;
    g.forEach(x => { if (M.isMasteredGroup(rec, x)) mastered++; });
    return { learned: g.length, mastered, groups: g };
  }
  window.B3Words = { groups, counts, resolve };
})();
