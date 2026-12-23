/* SOLS live scores. SOLS puts this inside an activity by itself when the activity uses SolsLab.score.
 *   SolsLab.score(points)     -> he got something right: add points to his score. Answers true when it counted.
 *   SolsLab.setScore(total)   -> set his total instead of adding.
 *   SolsLab.onStart(fn)       -> fn() is called when the teacher starts a new competition: begin again from the first question.
 * With no competition running, score() answers false and nothing else happens. */
(function () {
  'use strict';
  var framed = true;
  try { framed = window.parent !== window; } catch (e) { /* framed */ }
  var role = null, waiting = [], game = { on: false, running: false, round: 0 }, startFns = [], startedRound = 0;
  // Where the full SolsLab helper is not there (Class Activities), its other functions answer politely instead of failing.
  var lab = window.SolsLab || (window.SolsLab = {
    inSols: framed,
    me: function () { return new Promise(function (ok) { function done() { ok({ role: role || 'student' }); } if (role || !framed) done(); else { waiting.push(done); setTimeout(done, 1500); } }); },
    save: function () { return Promise.resolve(false); },
    load: function () { return Promise.resolve(null); },
    classList: function () { return Promise.resolve([]); },
    allWork: function () { return Promise.resolve([]); },
    page: function () { return Promise.resolve(true); },
    onGoToPage: function () {}, onLock: function () {}
  });
  if (lab.score) return;
  function call(fn) { try { fn(); } catch (e) { setTimeout(function () { throw e; }); } }
  function send(op, points) {
    points = Number(points);
    if (!isFinite(points)) return false;
    if (!framed) return true; // trying the file on your own computer
    if (!game.running || role !== 'student') return false;
    window.parent.postMessage({ type: 'sols-score', op: op, points: points }, '*');
    return true;
  }
  lab.score = function (points) { return send('add', points === undefined ? 1 : points); };
  lab.setScore = function (total) { return send('set', total); };
  lab.onStart = function (fn) {
    if (typeof fn !== 'function') return;
    startFns.push(fn);
    if (game.running) setTimeout(function () { call(fn); });
  };
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.type !== 'sols-game') return;
    role = e.data.role === 'teacher' ? 'teacher' : 'student';
    waiting.splice(0).forEach(call);
    game = { on: e.data.on === true, running: e.data.running === true, round: Number(e.data.round) || 0 };
    if (game.running && game.round !== startedRound) { startedRound = game.round; startFns.slice().forEach(call); }
  });
  if (framed) window.parent.postMessage({ type: 'sols-score-ready' }, '*');
})();
