/*
 * ONE DOOR to the lock page (owner, 25 Dec 2026). While the new lock is on, every old lock screen (the Home padlock, the owner menu's
 * Class Access, Teacher Home's Lock button, the Arcade's "What can the boys use?") leads to ONE page, "What's open, when"
 * (one-lock.html), because the boys follow only that page. While it is off, the old screens stay exactly as they were. Nothing the
 * old screens saved is changed or removed.
 *
 *   var door = B3OneLockDoor.create({ token: function () { return user.getIdToken(); }, onChange: function () { redraw(); } });
 *   door.mode(classId)  -> 'on' (open the lock page) | 'off' (the old screen) | 'checking' (show neither yet)
 *   B3OneLockDoor.url(classId, { embed: true, plan: true })
 *
 * The answer is the server's (oneLockStatus, through shared/one-lock-client.js), never the one that page kept from a minute ago: right after
 * the owner turns the new lock on or off, an old answer would send the teacher to the wrong screen. No answer after 10 seconds: what was true the last
 * time on this computer, so a slow connection never brings an old screen back while the new lock is on.
 */
(function (root) {
  'use strict';
  var WAIT_MS = 10000, KEY = 'b3NewLockOn';
  function lastOn() { try { return root.localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function remember(on) { try { root.localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* private mode */ } }
  // One rule for every screen. waitedMs = since this class was first asked about.
  function decide(state, waitedMs, wasOn) {
    if (state && state.ready) return state.on === true ? 'on' : 'off';
    if (waitedMs < WAIT_MS) return 'checking';
    return wasOn ? 'on' : 'off';
  }
  function url(classId, opts) {
    var q = [];
    if (classId) q.push('class=' + encodeURIComponent(classId));
    if (opts && opts.embed) q.push('embed=1');
    if (opts && opts.plan) q.push('page=plan');
    return 'one-lock.html' + (q.length ? '?' + q.join('&') : '');
  }
  function create(o) {
    var id = '', watch = null, state = null, kept = null, since = 0, timer = null;
    function changed() { if (o.onChange) o.onChange(); }
    function stop() { if (watch && watch.stop) watch.stop(); clearTimeout(timer); watch = null; state = kept = null; id = ''; }
    function mode(classId) {
      var client = o.client || root.B3OneLockClient;
      if (!client) return 'off';
      if (!classId) return 'checking';
      if (classId !== id) {
        stop(); id = classId; since = Date.now();
        timer = setTimeout(changed, WAIT_MS + 50);
        watch = client.watch({ classId: classId, token: o.token, onChange: function (s) {
          if (classId !== id || (kept && s === kept)) return;
          state = s; if (s.ready) remember(s.on === true);
          changed();
        } });
        kept = watch && watch.state ? watch.state() : null;   // what the browser kept from before (sent first, a moment from now)
      }
      return decide(state, Date.now() - since, lastOn());
    }
    return { mode: mode, stop: stop, state: function () { return state; } };
  }
  var api = { create: create, decide: decide, url: url, lastOn: lastOn, WAIT_MS: WAIT_MS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3OneLockDoor = api;
})(typeof window !== 'undefined' ? window : globalThis);
