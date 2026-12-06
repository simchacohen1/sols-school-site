/* Nigri IDs self-setup: matching a teacher's own Nigri classes to ours (pure code, no page, no network).
   Input is what the sync service read from HIS OWN Nigri login (see NigriSync /nigri-directory):
     { courses:[{className, classGrade, coursID}], grades:[{classGrade}], classCount }
   It holds only Class_Name, Class_Grade and coursID: no students, nothing else is ever sent here.
   (Student ids come from the owner's own Nigri export, see nigri-student-import-core.js.)
   Used by sync-to-nigri/nigri-ids-setup.js and tests/nigri-ids-core.test.cjs. Fake data only in tests. */
(function (root, factory) {
  const api = factory(root.NigriNameMatch || (typeof require === 'function' ? require('./nigri-name-match.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NigriIdsCore = api;
})(typeof self !== 'undefined' ? self : this, function (NM) {
  'use strict';

  // Our class "B3 ET Morning" fits Nigri grade "B3 ET": every word of the grade is in our class name. The class that fits with
  // the fewest extra words wins (so "B3 ET" beats "B3 ET Extra"). Returns the site class or null.
  function matchClass(grade, siteClasses) {
    const g = NM.tokens(grade);
    if (!g.length) return null;
    let best = null;
    (siteClasses || []).forEach(c => {
      const t = NM.tokens(c.name || c.id);
      if (!g.every(w => t.includes(w))) return;
      const extra = t.length - g.length;
      if (!best || extra < best.extra) best = { c, extra };
    });
    return best ? best.c : null;
  }

  // directory + our classes ([{id, name}]) -> everything the screen shows and the save sends.
  function matchDirectory(directory, siteClasses) {
    const d = directory || {};
    const classes = [], unmatchedClasses = [];
    (d.grades || []).forEach(g => {
      const site = matchClass(g.classGrade, siteClasses);
      const courses = (d.courses || []).filter(c => c.classGrade === g.classGrade);
      if (!site) unmatchedClasses.push(g.classGrade);
      classes.push({ classGrade: g.classGrade, courses, siteClassId: site ? site.id : '', siteClassName: site ? site.name : '' });
    });
    return { classes, unmatchedClasses, courses: (d.courses || []).slice() };
  }

  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  // "Found 2 classes, 11 courses", as the teacher reads it.
  function summaryText(result) {
    return 'Found ' + plural(result.classes.length, 'class', 'classes') + ', ' + plural(result.courses.length, 'course', 'courses');
  }
  function detailText(result) {
    const matched = result.classes.filter(c => c.siteClassId).length;
    return matched + ' of ' + result.classes.length + ' matched to our classes' + (result.unmatchedClasses.length ? '; ' + plural(result.unmatchedClasses.length, 'class has', 'classes have') + ' no class of ours yet.' : '.');
  }

  // What the save sends: whitelisted fields only (the service drops anything else too).
  function savePayload(result) {
    const siteClasses = {};
    result.classes.forEach(c => { if (c.siteClassId) siteClasses[c.classGrade] = c.siteClassId; });
    return { courses: result.courses.map(c => ({ className: c.className, classGrade: c.classGrade, coursID: c.coursID })), siteClasses };
  }

  return { matchClass, matchDirectory, summaryText, detailText, savePayload };
});
