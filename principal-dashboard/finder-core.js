/* Principal pages: finding a class or a student. Plain functions only (no page, no database); tests/principal-finder.test.cjs checks them.
   Every function works on the classes it is GIVEN. The callers give only the classes on the principal's own supervision list
   (access.classIds), read one by one, so nothing here can show a class he does not supervise. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3PrincipalFinder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var obj = function (v) { return v && typeof v === 'object' ? v : {}; };
  var SAFE = /^[A-Za-z0-9_-]{1,100}$/, NO_GRADE = 'Grade not set';

  /* The same rule as the School usage report (school-usage-report/core.js gradeOf); a test keeps the two equal. */
  function gradeOf(cls) {
    var g = String(obj(cls).grade == null ? '' : cls.grade).trim(), name = String(obj(cls).name || '');
    if (g) return /^\d+$/.test(g) ? 'Grade ' + Number(g) : g;
    var m = name.match(/^\s*b\s*(\d{1,2})(?!\d)/i);
    if (!m || +m[1] < 1 || +m[1] > 12) m = name.match(/(\d{1,2})\s*(?:st|nd|rd|th)?\b/i);
    return m && +m[1] >= 1 && +m[1] <= 12 ? 'Grade ' + Number(m[1]) : NO_GRADE;
  }
  function gradeOrder(g) { var m = /(\d+)/.exec(g); return m ? Number(m[1]) : 99; }
  /* ids the principal may open: never '*', never twice. */
  function safeIds(ids) { var seen = {}; return (Array.isArray(ids) ? ids : []).filter(function (id) { return typeof id === 'string' && SAFE.test(id) && !seen[id] && (seen[id] = 1); }); }
  function teachersOf(id, supervised, nameOf) {
    return Object.keys(obj(supervised)).filter(function (t) { return obj(obj(supervised[t]).classIds)[id] === true; })
      .map(function (t) { return nameOf ? nameOf(t, supervised[t].name) : String(supervised[t].name || t); }).sort(function (a, b) { return a.localeCompare(b); });
  }
  /* One class for the page. row undefined = it could not be read (then the number of boys is not known, never 0); null or inactive = not shown. */
  function classInfo(id, row, supervised, nameOf) {
    var read = row !== undefined, legacy = id === 'et' || id === 'wt';
    if (read && (!row || row.active === false)) return null;
    var r = obj(row), name = legacy ? 'B3 ' + id.toUpperCase() : String(r.name || id), members = obj(r.members), boys = [];
    Object.keys(members).forEach(function (sid) { if (SAFE.test(sid) && (!members[sid] || members[sid].active !== false)) boys.push({ id: sid, name: String(obj(members[sid]).name || '').trim() }); });
    return { id: id, name: name, read: read, grade: gradeOf({ grade: r.grade, name: name }), teachers: teachersOf(id, supervised, nameOf), boys: boys, count: read ? boys.length : null, row: r };
  }
  function byName(a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); }
  /* [{grade, classes}] in grade order; the tracks (ET, WT ...) stay next to each other inside a grade. */
  function groups(classes) {
    var g = {};
    (classes || []).forEach(function (c) { (g[c.grade] = g[c.grade] || []).push(c); });
    return Object.keys(g).sort(function (a, b) { return gradeOrder(a) - gradeOrder(b) || a.localeCompare(b); }).map(function (k) { return { grade: k, classes: g[k].slice().sort(byName) }; });
  }
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9א-ת]+/g, ' ').trim(); }
  /* Every word typed starts a word of the text ("mo la" finds Moshe Lapine, "3 et" finds B3 ET and Grade 3 ... ET). */
  function hits(words, text) { var parts = norm(text).split(' '); return words.every(function (w) { return parts.some(function (p) { return p.indexOf(w) === 0; }); }); }
  function searchClasses(classes, q) {
    var words = norm(q).split(' ').filter(Boolean);
    return !words.length ? (classes || []).slice() : (classes || []).filter(function (c) { return hits(words, [c.name, c.grade, c.teachers.join(' ')].join(' ')); });
  }
  /* Boys of these classes, one line for each boy; a boy who is in two classes has both on his line. Two boys with one name are two lines
     (sameName: true), told apart by class and teacher. */
  function searchBoys(classes, q) {
    var words = norm(q).split(' ').filter(Boolean), found = {}, names = {}, out;
    if (!words.length) return [];
    (classes || []).forEach(function (c) { c.boys.forEach(function (b) {
      if (!hits(words, b.name || b.id)) return;
      if (!found[b.id]) found[b.id] = { id: b.id, name: b.name || b.id, classes: [] };
      if (b.name) found[b.id].name = b.name;
      found[b.id].classes.push(c);
    }); });
    out = Object.keys(found).map(function (id) { return found[id]; });
    out.forEach(function (b) { names[norm(b.name)] = (names[norm(b.name)] || 0) + 1; });
    out.forEach(function (b) { b.sameName = names[norm(b.name)] > 1; b.classes.sort(byName); });
    return out.sort(function (a, b) { return byName(a, b) || byName(a.classes[0], b.classes[0]); });
  }
  /* Class Reports opened on one class and one tool. boy: his id, or nothing for the whole class (a boy picked earlier is then let go). */
  function reportHref(classId, tool, boy) {
    return 'class-reports/index.html?class=' + encodeURIComponent(classId) + (tool ? '&tool=' + encodeURIComponent(tool) : '') + '&boy=' + encodeURIComponent(boy || 'all');
  }
  function posukHref(classId, boy) { return 'record_pesukim/teacher.html?class=' + encodeURIComponent(classId) + (boy ? '&student=' + encodeURIComponent(boy) : ''); }
  /* The report shortcuts on Principal Home. Each one only turns the class list into "choose a class"; the report itself opens for ONE class
     (Class Reports, the same page and the same tool switches as everywhere else). */
  var QUICK = [{ id: 'posuk', title: 'Posuk Practice', icon: '📜' }, { id: 'chazara', title: 'Chazara', icon: '🔁' }, { id: 'shorashim', title: 'Shorashim', icon: '🌳' }, { id: 'homework', title: 'Homework', icon: '📝' }];
  function quick(id) { return QUICK.filter(function (q) { return q.id === id; })[0] || null; }
  return { QUICK: QUICK, quick: quick, NO_GRADE: NO_GRADE, gradeOf: gradeOf, gradeOrder: gradeOrder, safeIds: safeIds, teachersOf: teachersOf, classInfo: classInfo, groups: groups, norm: norm, searchClasses: searchClasses, searchBoys: searchBoys, reportHref: reportHref, posukHref: posukHref };
});
