/* Weekly Quiz — a boy's mark as he goes (teacher side only; nothing here is sent to the server).
 * His mark is the points of every answer so far over ALL the questions. An answer waiting for the teacher
 * (response.pending === true) counts 0 until the teacher marks it, and is reported separately. */
(function (root, factory) {
  var api = factory(root.WQTypes || (typeof require === 'function' ? require('./question-types.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api; else root.WQMarks = api;
})(typeof self !== 'undefined' ? self : this, function (T) {
  'use strict';
  function isPending(r) { return !!r && r.pending === true; }
  function markOf(total, responses) {
    var rr = responses || {}, pts = 0, answered = 0, pending = 0, n = Number(total) || 0;
    for (var i = 0; i < n; i++) {
      var r = rr[i] || rr[String(i)];
      if (!r) continue;
      answered++;
      if (isPending(r)) pending++; else pts += T.pointsOf(r);
    }
    pts = Math.round(pts * 100) / 100;
    return { points: pts, answered: answered, pending: pending, total: n, pct: n ? Math.round(pts / n * 100) : 0 };
  }
  // How many typed (free text) answers are still waiting for the teacher, across every boy (byStudent = {studentId: {index: response}}).
  // The quiz may not be sent to Nigri while this is above 0.
  function pendingCount(total, byStudent) {
    var n = 0, by = byStudent || {};
    Object.keys(by).forEach(function (sid) {
      var rr = by[sid] || {};
      for (var i = 0; i < (Number(total) || 0); i++) if (isPending(rr[i] || rr[String(i)])) n++;
    });
    return n;
  }
  function pendingText(n) { return n === 1 ? '1 typed answer left to mark' : n + ' typed answers left to mark'; }
  return { isPending: isPending, markOf: markOf, pendingCount: pendingCount, pendingText: pendingText };
});
