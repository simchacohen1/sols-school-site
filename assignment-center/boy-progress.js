/* Assignments "By boy": one row per boy, worst first.
   Each row: how many of his assignments are done (a coloured bar: red = behind, yellow = some missing, green = all done),
   the names of the ones he is missing (past due first), and small tags for work waiting for the teacher's check or sent back.
   Pure logic, no page access, so tests/homework-by-boy.test.cjs can check it. */
(function (root) {
  'use strict';
  // B3 ET / B3 WT: the class record also lists afternoon-only boys (Nissan Eber), so only the morning boys of these two classes
  // are shown. Same boys as Quiz Center's CLASS_ROSTERS (weekly-quiz/teacher.html); a test keeps the two lists the same.
  // Real lists never go to staging: staging/prepare-site.cjs replaces the block between the two markers.
  var MORNING = /*morning-lists*/{
    et: ['chaim_chaikin', 'yossi_gourarie', 'sholom_huebner', 'moshe_lapine', 'kehos_notik', 'yisroel_oirechman', 'student_a01a530c7b964c89acc0395e83104410',
      'moshe_raichman', 'avrohom_rosenfeld', 'levi_rozmarin', 'arik_traxler', 'student_314b354d2ed2417693d2747f871b116b', 'simcha_cohen'],
    wt: ['ari_greenberg', 'zev_rosenfeld', 'levi_schtroks', 'yisroel_aryeh_simmonds', 'leibel_vogel', 'leib_wolf', 'simcha_cohen']
  }/*end-morning-lists*/;

  // Is this boy in this class? Classes without a morning list keep every boy.
  function inClass(classId, id) {
    var list = MORNING && Object.prototype.hasOwnProperty.call(MORNING, classId) ? MORNING[classId] : null;
    return !list || list.indexOf(id) >= 0;
  }

  var RANK = { behind: 0, some: 1, all: 2, none: 3 };

  // input: { classId, students: {id: {name}}, assignments: [{id, title, dueAt, students: {id: rec}}],
  //          state(a, rec) -> 'done' | 'waiting' | 'returned' | 'open' | 'excused' (Absent / Excused: not counted), late(a, rec) -> true when past due and not handed in }
  // Drafts must already be left out (boys never saw them).
  function rows(input) {
    var map = {}, classId = input.classId;
    function row(id, name) {
      if (!map[id]) map[id] = { id: id, name: name || id, given: 0, done: 0, waiting: [], returned: [], missing: [] };
      return map[id];
    }
    Object.keys(input.students || {}).forEach(function (id) { if (inClass(classId, id)) row(id, input.students[id].name); });
    (input.assignments || []).forEach(function (a) {
      Object.keys(a.students || {}).forEach(function (id) {
        if (!inClass(classId, id)) return;
        var rec = a.students[id], m = row(id, rec.name), st = input.state(a, rec);
        if (st === 'excused') return;
        m.given++;
        if (st === 'done' || st === 'waiting') m.done++;
        if (st === 'waiting') m.waiting.push(a.id);
        if (st === 'returned') m.returned.push(a.id);
        if (st !== 'done' && st !== 'waiting') m.missing.push({ id: a.id, title: a.title, late: !!input.late(a, rec), dueAt: a.dueAt == null ? Infinity : a.dueAt });
      });
    });
    return Object.keys(map).map(function (k) {
      var m = map[k], late = m.missing.filter(function (x) { return x.late; }).length;
      m.late = late;
      m.level = !m.given ? 'none' : late ? 'behind' : m.missing.length ? 'some' : 'all';
      m.missing.sort(function (x, y) { return (y.late - x.late) || (x.dueAt - y.dueAt) || String(x.title).localeCompare(String(y.title)); });
      return m;
    }).sort(function (a, b) {
      return (RANK[a.level] - RANK[b.level]) || (b.late - a.late) || (b.missing.length - a.missing.length) || String(a.name).localeCompare(String(b.name));
    });
  }

  var api = { rows: rows, inClass: inClass };
  root.HomeworkByBoy = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
