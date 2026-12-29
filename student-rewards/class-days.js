/* The days saved for one site class in Student Rewards (attendance and daily points), for Class Reports. Reads only; no page, no database.
   One site class can have MORE THAN ONE Student Rewards class: B3 ET and B3 WT have the class their days are really saved in (made before
   the site had classes, id "class-...") and a newer "b3_<site id>" one with no days in it. So the days of all of them are put together. */
(function (root) {
  'use strict';
  // The Student Rewards classes that are this site class ('et'), or the one with this id.
  function linkedIds(classes, siteId) {
    var all = classes || {};
    return Object.keys(all).filter(function (id) {
      var c = all[id];
      return !!siteId && !!c && c.active !== false && (id === siteId || String(c.b3ClassId || '') === siteId);
    });
  }
  // A teacher's own load (not the owner's) lists only "b3_<site id>", but his boys' days still come with the older class's id.
  // Only B3 ET and B3 WT have such an older class.
  function countsFor(cid, ids, classes, siteId) {
    if (ids.indexOf(cid) >= 0) return true;
    return (siteId === 'et' || siteId === 'wt') && ids.length > 0 && !(classes || {})[cid] && /^class-/.test(cid);
  }
  /* What was really saved. Points do not say that a boy was there, and a row with no status does not either: '' = attendance not recorded.
     Points: 0 only when 0 was saved; undefined = no points were recorded. */
  function statusOf(row) { var s = String((row && row.status) || '').trim().toLowerCase(); return s === 'absent' || s === 'present' ? s : ''; }
  function pointsOf(row) { var p = row ? row.points : undefined; return p === undefined || p === null || p === '' || !isFinite(Number(p)) ? undefined : Number(p); }
  var NOT_RECORDED = 'not recorded';
  function statusText(status) { return status || NOT_RECORDED; }
  function pointsText(points, after) { return points === undefined ? NOT_RECORDED : points + (after || ''); }
  // One boy's saved days in one Student Rewards class, newest first: every day that has points OR attendance.
  function savedDays(data, sid, cid) {
    var of = function (table) { return (((data || {})[table] || {})[sid] || {})[cid] || {}; }, aw = of('dailyAwards'), at = of('dailyAttendance'), dates = {};
    Object.keys(aw).concat(Object.keys(at)).forEach(function (day) { dates[day] = 1; });
    return Object.keys(dates).sort().reverse().map(function (day) { return { date: day, status: statusOf(at[day]), points: pointsOf(aw[day]) }; });
  }
  /* -> { ids, rows: [{ s, days: { 'YYYY-MM-DD': { status, points } } }] }, boys A to Z.
     onList(student): is he on the site's class list now? A boy who is not is shown only when he has days in these dates.
     The same day in two classes: absent wins (the same rule as Weekly marks), then present, and the points saved last count.
     No status = attendance not recorded; no points = points not recorded. */
  function read(data, siteId, inDay, onList) {
    var d = data || {}, ids = linkedIds(d.classes, siteId), boys = {};
    ids.forEach(function (cid) {
      var e = (d.enrollments || {})[cid] || {};
      Object.keys(e).forEach(function (sid) { var s = (d.students || {})[sid]; if (e[sid] === true && s && s.active) boys[sid] = s; });
    });
    var rows = Object.keys(boys).map(function (sid) {
      var days = {}, saved = {};
      function each(table, fn) {
        var byClass = (d[table] || {})[sid] || {};
        Object.keys(byClass).forEach(function (cid) {
          if (!countsFor(cid, ids, d.classes, siteId)) return;
          Object.keys(byClass[cid] || {}).forEach(function (day) { if (inDay(day)) fn(days[day] || (days[day] = {}), byClass[cid][day] || {}, day); });
        });
      }
      each('dailyAttendance', function (c, a) { var s = statusOf(a); if (s && c.status !== 'absent') c.status = s; });
      each('dailyAwards', function (c, a, day) { var at = String(a.savedAt || ''), p = pointsOf(a); if (p !== undefined && (c.points === undefined || at > saved[day])) { c.points = p; saved[day] = at; } });
      return { s: boys[sid], days: days };
    }).filter(function (r) { return !onList || onList(r.s) || Object.keys(r.days).length > 0; });
    rows.sort(function (a, b) { return String(a.s.name || '').localeCompare(String(b.s.name || '')); });
    return { ids: ids, rows: rows };
  }
  var api = { linkedIds: linkedIds, read: read, savedDays: savedDays, statusText: statusText, pointsText: pointsText };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.B3RewardsClassDays = api;
})(typeof self !== 'undefined' ? self : this);
