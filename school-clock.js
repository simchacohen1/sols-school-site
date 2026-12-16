/*
 * The school's clock. Everything that opens, closes or runs out (class schedules, timers, stars, daily minutes) must use the
 * real New York school time, never the clock of the computer the page happens to run on: a boy's computer with the wrong time
 * kept tools "Closed right now" after his teacher opened them (14 Dec 2026), and could keep them open too long.
 *
 * The time comes from the site's own server (the Date line of a tiny request to this same file), then runs on the browser's
 * stopwatch (performance.now), so changing the computer's clock while a page is open changes nothing either.
 *   B3SchoolClock.now()    the real time, in ms (the computer's own time until the server has answered)
 *   B3SchoolClock.ready    a promise: the server has answered, or could not be reached in time
 * The rules themselves turn this time into New York hours (class-schedule.js, arcade-open-policy.js, site-settings.js).
 */
(function (root) {
  'use strict';
  var CLOSE_ENOUGH_MS = 2000;      // the server's time comes in whole seconds: a smaller difference is not a wrong clock
  var WAIT_MS = 2500;              // nothing waits longer than this for the first answer
  var AGAIN_MS = 15 * 60 * 1000, RETRY_MS = 10000, JUMP_MS = 5000, SLOW_MS = 10000;

  // env: { date() ms, perf() ms, ask() -> Promise<server ms>, later(fn, ms), changed(wrongByMs) }. Passed in so tests can run it.
  function createClock(env) {
    var base = null;               // { server, perf, date }: one moment, as the server and this computer saw it
    var asking = null, lastAsk = -Infinity, wrongBy = 0;
    function now() {
      if (!base) return env.date();
      var t = base.server + (env.perf() - base.perf);
      // This computer's clock was changed, or it slept (some computers stop the stopwatch then): ask the server again.
      if (Math.abs((env.date() - base.date) - (env.perf() - base.perf)) > JUMP_MS && env.perf() - lastAsk > RETRY_MS) sync();
      return t;
    }
    function sync() {
      if (asking) return asking;
      var sent = env.perf(); lastAsk = sent;
      asking = Promise.resolve().then(env.ask).then(function (server) {
        asking = null;
        if (!(server > 0)) throw new Error('no time');
        var perf = env.perf(), date = env.date();
        // A very late answer (the computer slept in between) says little about now: keep the time we have, and ask again.
        if (base && perf - sent > SLOW_MS) throw new Error('too late');
        var real = server + 500 + (perf - sent) / 2;   // the middle of the server's second, plus the way back
        var diff = real - date, told = base ? base.server + (perf - base.perf) : date;
        wrongBy = Math.abs(diff) < CLOSE_ENOUGH_MS ? 0 : Math.round(diff);
        base = { server: date + wrongBy, perf: perf, date: date };
        if (Math.abs(base.server - told) >= CLOSE_ENOUGH_MS && env.changed) env.changed(base.server - told);
        return true;
      }).catch(function () { asking = null; env.later(sync, RETRY_MS); return false; });
      return asking;
    }
    var ready = Promise.race([sync(), new Promise(function (done) { env.later(function () { done(false); }, WAIT_MS); })]);
    return { now: now, sync: sync, ready: ready, wrongBy: function () { return wrongBy; } };
  }

  if (typeof module === 'object' && module.exports) { module.exports = { createClock: createClock }; return; }
  if (root.B3SchoolClock) return;
  var script = root.document.currentScript;
  var src = script && script.src || new URL('school-clock.js', root.location.href).href;
  var clock = createClock({
    date: function () { return Date.now(); },
    perf: function () { return root.performance.now(); },
    // A new address every time, so no copy kept along the way can answer with an old time.
    ask: function () {
      var url = new URL(src); url.search = '?clock=' + Date.now() + Math.random().toString(36).slice(2, 7);
      return root.fetch(url.href, { method: 'HEAD', cache: 'no-store' }).then(function (r) { return Date.parse(r.headers.get('date') || ''); });
    },
    later: function (fn, ms) { root.setTimeout(fn, ms); },
    changed: function () { try { root.dispatchEvent(new Event('b3:school-clock')); } catch (e) { /* old browser */ } }
  });
  root.B3SchoolClock = clock;
  root.setInterval(clock.sync, AGAIN_MS);
  root.document.addEventListener('visibilitychange', function () { if (root.document.visibilityState === 'visible') clock.now(); });
})(typeof window !== 'undefined' ? window : globalThis);
