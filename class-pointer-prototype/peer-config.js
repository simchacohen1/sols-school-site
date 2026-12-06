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

  // A teacher and a student can land on different services (for example a teacher tab opened before our server existed, or a
  // check that timed out on one side). A STUDENT who cannot find the teacher calls flip(): the next connection uses the other
  // service, and keeps using it until the next problem. The teacher never flips: he is the one being looked for.
  var flipped = false;
  // The teacher writes which service he is on into his lesson record (peerSide); a boy then goes straight to that service instead of
  // guessing and being bounced (which used to cost 10 to 30 seconds of "Can't reach your teacher's class").
  var forcedSide = null;
  var ready = decide();
  function baseOurs() { return forcedSide ? forcedSide === 'ours' : !!choice.ours; }
  function relaysNow() { return choice.ice && choice.ice.length ? choice.ice : relaysCache; }
  function sideNow() { var ours = flipped ? !baseOurs() : baseOurs(); return ours ? 'ours' : 'public'; }
  var api = {
    host: PEER_HOST, build: build, ready: ready,
    options: function () {
      if (!forcedSide && !flipped) return build(choice);
      var ours = sideNow() === 'ours';
      // Our server: with the relay servers we know. The free service: default settings, as before.
      return build({ ours: ours, ice: ours ? relaysNow() : [] });
    },
    // Once the teacher's side is known (his lesson record), a failed attempt never moves the boy off it: the teacher never flips, so
    // flipping only put boys on the wrong service after a short internet drop (the first try fails with 'network', the boy flipped, and
    // then waited on a service his teacher was not on).
    flip: function () { if (forcedSide) return flipped; flipped = !flipped; return flipped; },
    // Use the side the teacher is on. Asking again for the side already in use changes nothing (a flip made since then is kept).
    useSide: function (side) { if ((side === 'ours' || side === 'public') && forcedSide !== side) { forcedSide = side; flipped = false; } return sideNow(); },
    side: sideNow,
    choice: function () { return { ours: choice.ours, flipped: flipped, forced: forcedSide, relays: choice.ice.length }; }
  };
  var relaysCache = [];
  ready.then(function (c) { if (c && c.ice && c.ice.length) relaysCache = c.ice; });
  root.ClassPointerPeerReady = ready;
  root.ClassPointerPeerOptions = api.options;
  root.ClassPointerPeerFlip = api.flip;
  root.ClassPointerPeerUseSide = api.useSide;
  root.ClassPointerPeerSide = api.side;
  root.ClassPointerPeerConfig = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
