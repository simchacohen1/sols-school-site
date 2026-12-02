/*
 * Which connection (signalling) service Class Pointer uses to introduce teacher and students to each other, and the relay
 * (TURN) servers for boys on strict school networks.
 *
 * Every page asks OUR server (PEER_HOST) first: GET /health (is it up?) and GET /ice (relay credentials). If our server answers,
 * the page uses it; if not, it uses the free public service (0.peerjs.com) exactly as before. A teacher and the boys all ask the
 * same server at about the same time, so they land on the same side. If our server dies in the middle of a lesson, connections
 * already open keep working; a boy who has to rebuild his connection then goes to the free service, which a teacher still on
 * our server cannot be found on, so reopen the class (it re-checks) to bring everybody to the same side.
 *
 * ClassPointerPeerReady resolves (never rejects, never takes more than ~3.5 s) once the choice is made.
 * ClassPointerPeerOptions() then returns the options for `new Peer(id, options)`.
 */
(function (root) {
  'use strict';
  var PEER_HOST = 'peer.sols.tools';
  var PEER_PATH = '/peerjs';
  var STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }];
  var CACHE_KEY = 'classPointerPeerChoice', CACHE_MS = 60000;

  function build(choice) {
    var o = {};
    if (choice && choice.ours) { o.host = PEER_HOST; o.port = 443; o.secure = true; o.path = PEER_PATH; }
    var ice = choice && choice.ice && choice.ice.length ? choice.ice : null;
    if (ice) o.config = { iceServers: STUN.concat(ice), sdpSemantics: 'unified-plan' };
    return o;
  }

  function timed(url, ms) {
    var c = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (c) c.abort(); }, ms);
    return fetch(url, c ? { signal: c.signal, cache: 'no-store' } : { cache: 'no-store' }).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
  }

  var choice = { ours: false, ice: [] };
  function remember(c) { try { root.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), c: c })); } catch (_) { } }
  function recall() {
    try {
      var s = JSON.parse(root.sessionStorage.getItem(CACHE_KEY) || 'null');
      if (s && Date.now() - s.at < CACHE_MS && s.c) return s.c;
    } catch (_) { }
    return null;
  }

  function decide() {
    var cached = recall();
    if (cached) { choice = cached; return Promise.resolve(choice); }
    if (!PEER_HOST || typeof fetch !== 'function') return Promise.resolve(choice);
    var base = 'https://' + PEER_HOST;
    var health = timed(base + '/health', 2500).then(function (r) { return r.ok; }, function () { return false; });
    var ice = timed(base + '/ice', 3500).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { return j && Array.isArray(j.iceServers) ? j.iceServers : []; }, function () { return []; });
    return Promise.all([health, ice]).then(function (r) {
      choice = { ours: !!r[0], ice: r[0] ? r[1] : [] };
      remember(choice);
      return choice;
    }, function () { return choice; });
  }

  var ready = decide();
  var api = {
    host: PEER_HOST, build: build, ready: ready,
    options: function () { return build(choice); },
    choice: function () { return { ours: choice.ours, relays: choice.ice.length }; }
  };
  root.ClassPointerPeerReady = ready;
  root.ClassPointerPeerOptions = api.options;
  root.ClassPointerPeerConfig = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
