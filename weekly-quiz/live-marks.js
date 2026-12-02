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
  return { isPending: isPending, markOf: markOf };
});
