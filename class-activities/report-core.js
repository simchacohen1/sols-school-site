/* Class Activities in Class Reports: what each boy did in each activity (class-activities/report.html).
   Plain functions only (no page, no database), so tests/class-activities-report.test.cjs can check them.
   The data is the answer of the classActivities server function, action "report". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClassActivitiesReport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /* problem: he did not open it, or did not finish it. unknown: nothing is saved, but opens were not recorded yet when this activity was given. */
  var STATUS = {
    none: { label: 'Didn’t open', cls: 'bad', problem: true, order: 0 },
    part: { label: 'Not finished', cls: 'part', problem: true, order: 1 },
    unknown: { label: 'No record', cls: 'dim', problem: false, order: 2, why: 'This activity is from before opens were recorded, and he saved nothing in it, so we cannot tell if he opened it.' },
    opened: { label: 'Opened', cls: 'ok', problem: false, order: 3, why: 'This activity does not tell the site when a boy has finished.' },
    done: { label: 'Finished ✓', cls: 'ok', problem: false, order: 4 }
  };
  function num(v) { return Number(v) || 0; }
  function games(a, boy) { return (a.games || []).filter(function (g) { return g.scores && g.scores[boy]; }).map(function (g) { return { at: g.at, points: num(g.scores[boy].s), place: num(g.scores[boy].p), of: Object.keys(g.scores).length }; }); }
  // One boy in one activity.
  function row(a, boy) {
    var u = (a.students || {})[boy] || {}, played = games(a, boy), key;
    if (u.done) key = 'done';
    else if (u.first || u.savedAt || played.length) key = a.tellsFinish ? 'part' : 'opened';
    else key = a.tracked ? 'none' : 'unknown';
    return { boy: boy, status: key, info: STATUS[key], first: num(u.first), last: num(u.last), opens: num(u.opens), secs: num(u.secs), done: num(u.done), savedAt: num(u.savedAt), days: u.days || {}, games: played };
  }
  // Does this activity belong to the chosen days: given then, or a boy of the class worked on it then. No days chosen: always.
  function inDates(a, R) {
    if (!R.hasRange()) return true;
    if (R.inRange(a.given)) return true;
    if ((a.games || []).some(function (g) { return R.inRange(g.at); })) return true;
    return Object.keys(a.students || {}).some(function (b) { var u = a.students[b]; return [u.first, u.last, u.done, u.savedAt].some(function (t) { return !!t && R.inRange(t); }) || Object.keys(u.days || {}).some(R.inDay); });
  }
  // Hidden from the boys and nobody ever worked on it: it was never really given.
  function wasGiven(a) { return !a.hidden || Object.keys(a.students || {}).length > 0 || (a.games || []).length > 0; }
  /* data: the server's activities. R: the shared filters (shared/report-view.js). -> the activities to show, each with its boys to show. */
  function build(data, R) {
    var f = R.filters(), names = f.roster, ids = Object.keys(names).filter(function (b) { return R.keep(b, names[b]); });
    return data.filter(function (a) { return wasGiven(a) && inDates(a, R) && R.hasItem(a.name); }).map(function (a) {
      var all = ids.map(function (b) { var r = row(a, b); r.name = names[b]; return r; });
      var rows = f.problems ? all.filter(function (r) { return r.info.problem; }) : all;
      rows.sort(function (x, y) { return x.info.order - y.info.order || x.name.localeCompare(y.name); });
      return { activity: a, rows: rows, total: all.length,
        opened: all.filter(function (r) { return r.status !== 'none' && r.status !== 'unknown'; }).length,
        finished: all.filter(function (r) { return r.status === 'done'; }).length,
        problems: all.filter(function (r) { return r.info.problem; }).length };
    }).filter(function (x) { return x.rows.length; });
  }
  function time(secs) {
    if (!secs) return '–';
    if (secs < 60) return 'under 1 min';
    var m = Math.round(secs / 60);
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  }
  function place(n) { var t = n % 100; return n + (t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); }

  /* ---------- his answers: whatever the activity saved, in words ---------- */
  // "currentQuestion" / "current_question" -> "Current question"; a number (the place in a list) -> "3"
  function title(key) {
    var s = String(key).replace(/[_-]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/ ([A-Z])(?=[a-z])/g, function (m) { return m.toLowerCase(); }) : String(key);
  }
  function simple(v) { return v === null || typeof v !== 'object'; }
  function words(v) { return v === true ? '✓ Yes' : v === false ? '✗ No' : v === null || v === undefined || v === '' ? '–' : String(v); }
  /* -> { text } | { pairs: [[title, node]] } | { heads, table: [[node]] } (a list of the same kind of thing, one line each) | { list: [node] } */
  function view(v, depth) {
    depth = depth || 0;
    if (simple(v)) return { text: words(v) };
    if (depth > 6) return { text: JSON.stringify(v) };
    var keys = Object.keys(v);
    if (!keys.length) return { text: '–' };
    var items = keys.map(function (k) { return v[k]; });
    var records = items.every(function (x) { return x && typeof x === 'object' && !Array.isArray(x); });
    if (records && (Array.isArray(v) || keys.length > 1)) {
      var heads = [];
      items.forEach(function (x) { Object.keys(x).forEach(function (k) { if (heads.indexOf(k) < 0) heads.push(k); }); });
      if (heads.length && heads.length <= 6) return { heads: ['#'].concat(heads.map(title)), table: keys.map(function (k, i) {
        return [{ text: Array.isArray(v) || /^\d+$/.test(k) ? String(Array.isArray(v) ? i + 1 : k) : title(k) }].concat(heads.map(function (h) { return view(v[k][h], depth + 1); }));
      }) };
    }
    if (Array.isArray(v)) return { list: items.map(function (x) { return view(x, depth + 1); }) };
    return { pairs: keys.map(function (k) { return [title(k), view(v[k], depth + 1)]; }) };
  }
  return { STATUS: STATUS, row: row, build: build, inDates: inDates, time: time, place: place, title: title, view: view };
});
