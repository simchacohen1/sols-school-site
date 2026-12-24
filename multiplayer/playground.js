/* Playground Games: Regular Tag, Reverse Tag and Manhunt for the Multiplayer Arcade.
 *
 * No server is involved in play. Each player runs their own avatar and writes only their own small node under
 * multiplayerCenter/.../games/{tag|reverse|manhunt}/rooms/{code}/players/{id}; the host writes the room itself (start, roles).
 * A tag is applied by the player who gets tagged, so nobody ever writes another player's data: either his own screen sees IT
 * touch him, or IT's screen saw the touch and wrote a claim on IT's own node, which his screen accepts when he really was that
 * close at that moment (see "fair tags"). Manhunt catches work the same way. The lobby/online list lives in
 * games/playground/rooms/hub/players/{id}.
 */
(function () {
  'use strict';
  // ---------- constants ----------
  var ROUND_MS = 180000, COUNTDOWN_MS = 3500, MAX_PLAYERS = 12, MIN_PLAYERS = 2;
  var MODES = {
    tag: { name: 'Regular Tag', icon: '🏷️', hideMs: 3000 },
    reverse: { name: 'Reverse Tag', icon: '👑', hideMs: 3000 },
    manhunt: { name: 'Manhunt', icon: '🔍', hideMs: 15000 }
  };
  // Regular Tag and Reverse Tag share one "who is IT" engine; only the goal differs.
  var IT_MODES = { tag: true, reverse: true };
  // After somebody becomes IT: how long he cannot be bumped again (safeMs), and how long the boy who just lost it cannot take it straight back (backMs).
  var HANDOFF = { tag: { safeMs: 2000, backMs: 1200 }, reverse: { safeMs: 3000, backMs: 3000 } };
  var BASE_W = 54, BASE_H = 36;
  var W = BASE_W, H = BASE_H, SC = 1;   // the real size of the map for this round (see buildWorld)
  var PR = 0.45, SPEED = 6.2, YS = 0.78, TAG_DIST = 1.05, CLOSE_SIGHT = 1.9;
  // Manhunt, the same rules for both sides (owner, 23 Dec 2026): how far each side sees the other, how far steps are heard, how
  // long a boy must stand still before a bush hides him, and the last part of the round when hiders flash on the seekers' map.
  var SIGHT = { s: 11, h: 9 }, HEAR = 14, STILL_MS = 500, FLASH = { lastMs: 30000, everyMs: 6000, showMs: 1200 };
  // Network. While a boy moves he sends his spot every 60 ms (up to 4 players), 75 ms (up to 8) or 90 ms (9 to 12), plus at once
  // when he starts, stops or turns sharply. Every other screen moves him on from his last spot by his speed and direction (at
  // most PREDICT_S ahead), so he glides instead of jumping and is drawn where he really is now, not where he was a moment ago.
  // On screen he never moves faster than his own speed plus DRAW_CATCHUP: after a turn that reaches this screen late (slow or
  // uneven internet) he catches up in a short glide instead of hopping. (Measured on staging with a 300 ms + jitter connection:
  // a longer look-ahead made hops worse; this limit cut them by about three-quarters without losing tags.)
  var SEND_MIN_MS = 35, PREDICT_S = 0.25, DRAW_CATCHUP = 5.5;
  function sendGapMs(n) { return n <= 4 ? 60 : n <= 8 ? 75 : 90; }
  // Fair tags: the catcher's screen claims a tag when it sees contact; the tagged boy's screen takes it if, at that moment, he
  // really was within CLAIM_DIST of the catcher (a little more when the claim arrives late), up to CLAIM_MAX.
  var CLAIM_REPEAT_MS = 350, CLAIM_MAX_AGE_MS = 1500, CLAIM_DIST = 2.0, CLAIM_MAX = 2.5;
  var AV_KEY = 'classGalleryExplorerAvatarV1', VIEW_KEY = 'pgViewPrefV1';
  var AVATARS = {
    sprout: { body: 0x58b7a1, accent: 0x2f6d61, feature: 'antennae', eyes: 2, shape: 'round' },
    pebble: { body: 0x6296d2, accent: 0x294d76, feature: 'ears', eyes: 2, shape: 'squat' },
    comet: { body: 0x8a6bd1, accent: 0x513584, feature: 'onehorn', eyes: 1, shape: 'round' },
    zip: { body: 0xf08a55, accent: 0xa74f2b, feature: 'horns', eyes: 2, shape: 'tall' },
    moss: { body: 0x79ad54, accent: 0x3e6d2d, feature: 'ears', eyes: 2, shape: 'round' },
    sunny: { body: 0xe7b84c, accent: 0x8b6720, feature: 'antennae', eyes: 2, shape: 'tall' },
    berry: { body: 0xc75f8c, accent: 0x7a3155, feature: 'horns', eyes: 1, shape: 'squat' },
    sky: { body: 0x59b9d7, accent: 0x2e6a82, feature: 'onehorn', eyes: 2, shape: 'round' }
  };
  function hex(n) { return '#' + ('000000' + n.toString(16)).slice(-6); }

  // ---------- the map ----------
  // What stands where (and how it looks) comes from the world the host picked: multiplayer/playground-worlds.js.
  // The map grows with the number of players: every round the host picks a scale (m/map) and a world (m/world), and every screen
  // builds the same map from them (the world's own map spread out, plus extra things placed with a fixed random seed).
  var WORLDS = window.B3PlaygroundWorlds, WORLD = WORLDS.get('');
  var OBJECTS = [], SOLIDS = [], BUSHES = [], SAND = null, PAINT = [];   // BUSHES = hiding spots, SAND = the slow patch, PAINT = what is painted on the ground
  // Map scale for a round with n players: 1.5x (86 x 54) for two boys, +0.1 for each extra boy, at most 2.5x (135 x 90).
  function mapScaleFor(n) { return Math.min(2.5, Math.round((1.5 + 0.1 * Math.max(0, n - 2)) * 20) / 20); }
  // Where boy number `index` of `total` starts: a ring around the middle of the map.
  function startSpot(index, total) {
    var a = (index / Math.max(1, total)) * Math.PI * 2 - Math.PI / 2;
    return { x: W / 2 + Math.cos(a) * 4.2 * SC, y: H * 0.375 + Math.sin(a) * 3.2 * SC };
  }
  // Nothing solid grows on a start spot of this map's number of boys. Not in the original playground: its map never changes.
  function onStart(o, x, y) {
    if (!o.solid || WORLD.id === WORLDS.DEFAULT) return false;
    for (var n = Math.max(2, Math.round((SC - 1.5) * 10) + 2), i = 0; i < n; i++) {
      var s = startSpot(i, n), gx = Math.abs(s.x - x) - (o.w ? o.w / 2 : o.r), gy = Math.abs(s.y - y) - (o.d ? o.d / 2 : o.r || 0.4);
      if (gx < PR + 0.8 && gy < PR + 0.8) return true;
    }
    return false;
  }
  function buildWorld(scale, worldId) {
    WORLD = WORLDS.get(worldId);
    SC = Math.max(1, Math.min(2.5, Number(scale) || 1));
    W = Math.round(BASE_W * SC); H = Math.round(BASE_H * SC);
    OBJECTS = []; SOLIDS = []; BUSHES = []; SAND = null;
    WORLD.objects.forEach(function (o) { OBJECTS.push(WORLDS.thing(o, o.x * SC, o.y * SC)); });
    // Extra equipment and plants for the bigger map, placed with a fixed seed so every boy gets the identical map.
    var extra = SC * SC - 1, seed = Math.round(SC * 100) * 7 + 13;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var farFrom = function (x, y, gap) { for (var i = 0; i < OBJECTS.length; i++) { var o = OBJECTS[i]; if (Math.hypot(o.x - x, o.y - y) < gap + (o.w ? o.w / 2 : o.r || 0)) return false; } return true; };
    var place = function (proto, n, gap) {
      for (var made = 0, tries = 0; made < n && tries < 400; tries++) {
        var x = 4 + rnd() * (W - 8), y = 5 + rnd() * (H - 9);
        if (!farFrom(x, y, gap) || onStart(proto, x, y) || WORLD.keepOff && WORLD.keepOff(proto, x, y, SC)) continue;
        var o = {}; for (var k in proto) o[k] = proto[k]; o.x = Math.round(x * 10) / 10; o.y = Math.round(y * 10) / 10; OBJECTS.push(o); made++;
      }
    };
    if (extra > 0) WORLD.extras.forEach(function (e) { place(e[0], Math.round(e[1] * extra), e[2]); });
    OBJECTS.forEach(function (o) {
      if (o.hide) BUSHES.push(o);
      if (o.slow) SAND = o;
      if (o.solid === 'circle') SOLIDS.push({ c: true, x: o.x, y: o.y, r: o.r, los: !!o.los });
      else if (o.solid === 'rect') SOLIDS.push({ c: false, x: o.x, y: o.y, w: o.w, d: o.d, los: !!o.los });
      else if (o.solid === 'posts') {
        SOLIDS.push({ c: true, x: o.x - o.w / 2, y: o.y, r: 0.4, los: false }, { c: true, x: o.x + o.w / 2, y: o.y, r: 0.4, los: false });
      }
    });
    PAINT = [];
    if (WORLD.paint) WORLD.paint({ W: W, H: H, S: SC, area: SC * SC, rnd: WORLDS.seeded(7), slow: function (fn) { if (SAND) fn(SAND); },
      disc: function (x, y, rx, ry, fill) { PAINT.push({ x: x, y: y, rx: rx, ry: ry, fill: fill }); },
      rect: function (x0, y0, x1, y1, fill) { PAINT.push({ box: true, x0: x0, y0: y0, x1: x1, y1: y1, fill: fill }); } });
  }
  buildWorld(1);

  // ---------- state ----------
  var params = new URLSearchParams(location.search);
  var pickedMode = MODES[params.get('game')] ? params.get('game') : 'tag';
  var pickedWorld = WORLDS.DEFAULT;
  var $ = function (id) { return document.getElementById(id); };
  var db = null, classInfo = null, base = '', offset = 0, locked = false, teacherLocked = false, gateLocked = false, hubRef = null, myHub = null, hubTimer = null;
  var hostId = '', roomTimer = null, lastHud = 0;
  var hubPlayers = {}, me = { id: '', name: 'Student', av: 'sprout', teacher: false };
  var roomRef = null, ownRef = null, roomCode = '', roomMode = '', S = '', M = {}, listeners = [], P = new Map(), invited = {};
  var L = null;           // the local view of the current round
  var keys = { up: 0, down: 0, left: 0, right: 0, rotl: 0, rotr: 0 };
  var view = '2d', viewPref = '', camYaw = 0, fpsAcc = 0, fpsN = 0, slowRuns = 0, noItSince = 0;
  var raf = 0, lastT = 0, canvas = null, ctx = null, ground = null, camX = 0, camY = 0, scale = 30, dpr = 1, cw = 0, ch = 0;
  var lastWrite = 0, lastHeartbeat = 0, lastFix = 0, lastResultDraw = 0, resultKey = '';

  // ---------- test measurements (only with ?pgdebug=1 in the address; boys never see or use this) ----------
  // pglag=<ms> makes this screen act like a boy on slow internet: every update he receives and every write he sends waits that long.
  // NET keeps what the staging test reads: how old each update is when it arrives, where this boy really was, where he drew the
  // others, and every "visible touch" (on the catcher's screen the catcher touches a boy who can be tagged) and whether it tagged him.
  var DEBUG = params.get('pgdebug') === '1';
  var SIM_LAG = DEBUG ? Math.max(0, Math.min(1500, Number(params.get('pglag')) || 0)) : 0;
  // pgjitter=<ms> adds a random 0..ms on top, message by message, but keeps their order (like a real connection, where a late
  // message holds up the ones behind it).
  var SIM_JIT = DEBUG ? Math.max(0, Math.min(1500, Number(params.get('pgjitter')) || 0)) : 0;
  var simAt = { inn: 0, out: 0 };
  function simDelay(way) {
    var t = performance.now(), d = Math.max(t + SIM_LAG + Math.random() * SIM_JIT, simAt[way]);
    simAt[way] = d; return d - t;
  }
  var NET = { delays: [], own: [], drawn: [], touches: [], sends: 0, claimsSent: 0, claimsOk: 0, claimsNo: 0, lastSample: 0, open: {} };
  // His connection: rtt = how long the database takes to confirm his writes (smoothed); pending = writes not confirmed yet.
  var NQ = { seq: 0, rtt: 0, pending: {}, connected: true, q: '', badSince: 0, warnedRound: 0 };
  function capPush(a, v, max) { a.push(v); if (a.length > max) a.splice(0, a.length - max); }
  // Every write of his own node goes through here, so the pretend slow connection (test only) also slows what he sends.
  // It also times each write until the database confirms it: that is his own connection, shown as the dot in the game.
  function put(obj) {
    if (!ownRef) return Promise.resolve();
    var ref = ownRef, id = ++NQ.seq, t0 = performance.now();
    NQ.pending[id] = t0;
    var done = function () { delete NQ.pending[id]; };
    var p = !SIM_LAG && !SIM_JIT ? ref.update(obj) : new Promise(function (res, rej) { setTimeout(function () { ref.update(obj).then(res, rej); }, simDelay('out')); });
    return p.then(function (v) { done(); var ms = performance.now() - t0; NQ.rtt = NQ.rtt ? NQ.rtt * 0.8 + ms * 0.2 : ms; return v; }, function (e) { done(); throw e; });
  }
  function debugSample(t) {
    if (!DEBUG || !L || !L.round || t - NET.lastSample < 90) return;
    NET.lastSample = t;
    capPush(NET.own, [Math.round(t), r2(L.x), r2(L.y)], 4000);
    P.forEach(function (p) { if (inRound(p)) capPush(NET.drawn, [Math.round(t), p.id, r2(p.rx), r2(p.ry)], 40000); });
    // Visible touches, judged on the catcher's own screen: Regular Tag (he is IT) and Manhunt (he is a seeker).
    var chasing = L.phase === 'play' && !L.over && (L.mode === 'tag' ? L.it && t - L.ia >= HANDOFF.tag.safeMs : L.mode === 'manhunt' && L.tm === 's' && t >= L.stun);
    P.forEach(function (p) {
      var ep = NET.open[p.id];
      var caught = L.mode === 'tag' ? p.it : p.tm === 's';
      if (ep) {
        if (caught && !ep.closed) { ep.ok = true; ep.ms = Math.round(t - ep.t0); delete NET.open[p.id]; return; }
        if (t - ep.t0 > 1500) { ep.ok = false; ep.ms = 1500; ep.closed = true; }
        if (ep.closed && (caught || dist(L.x, L.y, p.rx, p.ry) > TAG_DIST + 0.3)) delete NET.open[p.id];   // a new touch needs a new contact
        return;
      }
      if (!chasing || !inRound(p) || caught) return;
      if (L.mode === 'tag' && t - (p.lostAt || 0) < HANDOFF.tag.backMs) return;
      if (dist(L.x, L.y, p.rx, p.ry) < TAG_DIST) { ep = { id: p.id, t0: Math.round(t), ok: null, ms: 0, mode: L.mode }; NET.open[p.id] = ep; NET.touches.push(ep); }
    });
  }
  if (DEBUG) {
    window.__pgDebug = {
      net: NET,
      state: function () {
        if (!L) return { inRound: false, room: !!roomRef, me: me.id };
        var o = []; P.forEach(function (p) { if (inRound(p)) o.push({ id: p.id, n: p.n, x: r2(p.rx), y: r2(p.ry), it: !!p.it, tm: p.tm, ia: p.ia }); });
        return { inRound: true, me: me.id, world: WORLD.id, map: [W, H, OBJECTS.length], mode: L.mode, view: view, phase: L.phase, over: L.over, it: L.it, ia: L.ia, tm: L.tm, sees: o.filter(function (q) { return canSee(P.get(q.id)); }).map(function (q) { return q.id; }), steps: heardSteps(), flash: hidersFlash(now()), left: Math.round(L.startedAt + L.roundMs - now()), bushes: BUSHES.map(function (b) { return [r2(b.x), r2(b.y), b.r]; }), sound: audio ? audio.state : '', stun: L.stun, x: r2(L.x), y: r2(L.y), t: Math.round(now()), others: o };
      }
    };
  }

  // ---------- one boy, one tab ----------
  // The database rules key a boy's node by his student id, so two tabs of the same boy share one node. Every write carries this tab's
  // id (`tab`), a second tab refuses to start while another tab of his is live, and a tab only ever removes a node that is still its own.
  var TAB = (function () {
    var t = '';
    try { t = sessionStorage.getItem('pgTabId') || ''; if (!t) { t = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('pgTabId', t); } }
    catch (e) { t = Math.random().toString(36).slice(2, 10); }
    return t;
  })();
  var duplicateTab = false;
  // Who he is, on every write: a write that re-creates a node the server removed (a drop) must never leave it nameless.
  function ident(extra) { var o = { n: me.name, a: me.av, tab: TAB }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }
  function removeIfMine(ref) {
    if (!ref) return Promise.resolve();
    return ref.transaction(function (cur) { return cur && cur.tab && cur.tab !== TAB ? undefined : null; }).catch(function () {});
  }
  function now() { return Date.now() + offset; }
  function text(tag, cls, value) { var n = document.createElement(tag); if (cls) n.className = cls; if (value != null) n.textContent = value; return n; }
  function notice(msg, bad) { var n = $('pgMessage'); n.className = 'notice' + (bad ? ' error' : ''); n.textContent = msg; n.hidden = !msg; }
  function fmt(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function TS() { return firebase.database.ServerValue.TIMESTAMP; }
  function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
  function show(id, on) { var n = $(id); if (n) n.hidden = !on; }
  function faceEl(av) {
    var cfg = AVATARS[av] || AVATARS.sprout, f = text('span', 'pg-face');
    f.style.background = hex(cfg.body); return f;
  }
  function myAvatar() { try { var a = localStorage.getItem(AV_KEY); return AVATARS[a] ? a : 'sprout'; } catch (e) { return 'sprout'; } }
  function active(p) { return p && now() - (p.ts || 0) < 20000; }

  // ---------- start-up ----------
  function start() {
    var link = $('pgBack');
    if (!window.firebase || !window.B3_FIREBASE_CONFIG) { notice('Sign in on Fun Torah Tools first.', true); return; }
    var sessionId = '';
    try { sessionId = String(sessionStorage.getItem('b3Games_studentId') || sessionStorage.getItem('posukPractice_studentId') || '').trim(); } catch (e) {}
    try { if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG); db = firebase.database(); }
    catch (e) { notice('Could not connect right now. Try again in a moment.', true); return; }
    firebase.auth().onAuthStateChanged(function (user) {
      if (!user) { notice('Your saved sign-in has expired. Please sign in on Fun Torah Tools again.', true); return; }
      var req = params.get('classId') || params.get('class') || '';
      window.B3MultiplayerIdentity.resolve(db, user, req, sessionId).then(function (info) {
        classInfo = info;
        me = { id: info.participantId, name: info.participantName, av: myAvatar(), teacher: info.role === 'teacher' };
        // Linked classes share one lobby (info.scopePath = lobbies/<id>); otherwise the class has its own. Locks stay per class below.
        base = 'multiplayerCenter/workspaces/' + info.workspaceId + '/' + (info.scopePath || 'classes/' + info.classId) + '/games';
        if (me.teacher) { link.href = '../teacher-home.html?class=' + encodeURIComponent(info.classId); link.textContent = '← Back to teacher home'; }
        else { link.href = 'index.html?classId=' + encodeURIComponent(info.classId); }
        notice('Playing as ' + me.name + ' · ' + info.className + (info.lobbyId ? ' · shared lobby with linked classes' : ''), false);
        db.ref('.info/serverTimeOffset').on('value', function (s) { offset = Number(s.val()) || 0; });
        watchLock();
        setupLobby();
      }).catch(function (e) { notice(e && e.message || 'A class sign-in is required to play.', true); });
    });
  }

  // Temporary schoolwide gameplay pause. Expires at 8:00 a.m. New York time on Mon Dec 21.
  // Use the database's time offset when available; no class configuration or new listeners.
  var PAUSE_UNTIL = Date.parse('2026-12-21T13:00:00Z');
  var pauseActive;
  function modePaused(mode, at) {
    return (mode === 'tag' || mode === 'reverse' || mode === 'manhunt') && at < PAUSE_UNTIL;
  }
  function syncPause() {
    var paused = modePaused('tag', now());
    if (pauseActive === paused) return;
    pauseActive = paused;
    show('pgTemporaryPause', paused);
    document.querySelectorAll('.pg-mode').forEach(function (b) {
      b.disabled = modePaused(b.getAttribute('data-mode'), now());
    });
    if (paused && modePaused(pickedMode, now())) pickMode('');
    if (!paused && !pickedMode) pickMode(MODES[params.get('game')] ? params.get('game') : 'tag');
    if (roomRef && modePaused(roomMode, now())) {
      leaveRoom(true);
      tellGate();
      if (!locked && !duplicateTab) show('pgLobby', true);
    }
    if (hubRef && !roomRef && !locked) drawLobby();
  }

  // ---------- locks: the teacher's "games locked" switch AND the site / class lock (game-gate.js) ----------
  // Tag and Manhunt run in the browsers with no server in between, so nothing else would ever stop them: when either lock
  // is on, the student is taken out of his room and off the online list, and the page shows the "locked" message.
  // Which game he is in (and whether its round is going): the gate runs that game's own daily minutes only, never the lobby's.
  var toldGate = '';
  function tellGate() {
    var gate = window.B3GameGate; if (!gate || !gate.setPlaying) return;
    var inRound = !!(L && !L.over), say = roomMode + '|' + inRound;
    if (say !== toldGate) { toldGate = say; gate.setPlaying(roomMode, inRound); }
  }
  // His daily minutes of this game are used up, or the teacher closed it: he is told why, and can pick another game here.
  function mayPlay(mode) {
    if (!Object.prototype.hasOwnProperty.call(MODES, mode)) return false;
    if (modePaused(mode, now())) { syncPause(); return false; }
    var gate = window.B3GameGate, r = gate && gate.canPlay ? gate.canPlay(mode) : null;
    if (!r || r.open) return true;
    notice(r.message, true); return false;
  }
  tellGate();
  setInterval(function () { syncPause(); tellGate(); }, 500);
  document.addEventListener('visibilitychange', syncPause);
  window.addEventListener('b3gate:time-up', function (e) {
    if (!roomRef) return;
    leaveRoom(true); tellGate();
    if (!locked) { show('pgLobby', true); drawLobby(); }
    notice(e.detail && e.detail.message || 'Your time for this game is up for today.', true);
  });
  function applyLock() {
    var was = locked;
    locked = (teacherLocked || gateLocked) && !me.teacher;
    show('pgLocked', locked);
    if (locked) {
      leaveRoom(true);
      if (myHub) removeIfMine(myHub);
      show('pgLobby', false); show('pgRoom', false); show('pgGame', false);
    } else if (was && hubRef) { publishHub(); if (!roomRef && !duplicateTab) show('pgLobby', true); }
  }
  function watchLock() {
    var ref = db.ref('multiplayerCenter/workspaces/' + classInfo.workspaceId + '/classes/' + classInfo.classId + '/gamesLocked');
    ref.on('value', function (s) { teacherLocked = !!s.val(); applyLock(); });
    gateLocked = !!(window.B3GameGate && window.B3GameGate.isLocked());
    window.addEventListener('b3gate:state', function (e) { gateLocked = !!(e && e.detail && e.detail.locked); applyLock(); });
    if (gateLocked) applyLock();
  }

  // ---------- lobby (hub) ----------
  function setupLobby() {
    hubRef = db.ref(base + '/playground/rooms/hub');
    hubRef.child('state').once('value').then(function (s) {
      if (!s.exists()) return hubRef.set({ host: me.id, state: 'lobby', createdAt: TS() }).catch(function () {});
    }).catch(function () {}).then(function () {
      var mine = hubRef.child('players/' + me.id);
      return mine.once('value').catch(function () { return null; }).then(function (s) {
        var v = s && s.val();
        // Another tab of his is already live here: this tab stays out, so closing it can never remove the first one.
        if (v && v.tab && v.tab !== TAB && now() - (v.ts || 0) < 25000) {
          duplicateTab = true;
          notice('The Playground is already open in another tab on this computer. Use that tab, or close it and reload this one.', true);
          show('pgLobby', false);
          return;
        }
        myHub = mine;
        myHub.onDisconnect().remove();
        publishHub();
        hubTimer = setInterval(publishHub, 10000);
        hubRef.child('players').on('value', function (ps) { hubPlayers = ps.val() || {}; drawLobby(); if (roomRef) drawRoom(); });
        watchConnection();
        if (!locked) show('pgLobby', true);
      });
    });
    document.querySelectorAll('.pg-mode').forEach(function (b) {
      b.addEventListener('click', function () { pickMode(b.getAttribute('data-mode')); });
    });
    pickMode(pickedMode);
    worldPicker($('pgWorlds'), function (id) { pickedWorld = id; markWorld($('pgWorlds'), id); }); markWorld($('pgWorlds'), pickedWorld);
    worldPicker($('pgRoomWorlds'), changeRoomWorld);
    $('pgCreate').addEventListener('click', createRoom);
    $('pgStart').addEventListener('click', hostStart);
    $('pgLeave').addEventListener('click', function () { leaveRoom(false); });
    bindInput();
    window.addEventListener('pagehide', function () { leaveRoom(true); if (myHub) removeIfMine(myHub); });
  }
  // After a drop the server runs (and forgets) the "remove me" instructions, and may already have removed his nodes.
  // Every time the connection comes back: arm them again and write his nodes again, with his name, so "player left" works again.
  function ownState() {
    var o = ident({ ts: TS() });
    if (L && L.round) {
      o.r = L.round; o.x = r2(L.x); o.y = r2(L.y); o.d = r2(L.d); o.v = L.v; o.it = L.it ? 1 : 0; o.ia = L.ia; o.ms = Math.round(L.ms); o.tm = L.tm;
      if (L.over) { o.fin = 1; o.pt = playMs(L.overAt || now()); }
    }
    return o;
  }
  function rearm() {
    if (locked || duplicateTab) return;
    if (myHub) { myHub.onDisconnect().remove(); publishHub(); }
    if (ownRef) { ownRef.onDisconnect().remove(); ownRef.update(ownState()).catch(function () {}); }
  }
  var connectionWatched = false;
  function watchConnection() {
    if (connectionWatched) return; connectionWatched = true;
    var first = true;
    db.ref('.info/connected').on('value', function (s) { NQ.connected = !!s.val(); if (!s.val()) return; if (first) { first = false; return; } rearm(); });
  }
  // The dot in the game: green = good, yellow = slow, red = very slow, grey = offline. It measures HIS connection only (how long
  // the database takes to confirm what his screen sends), so a boy on slow internet can see that the delay is on his side.
  function drawNet(t) {
    var chip = $('pgNet'); if (!chip) return;
    var oldest = 0, pnow = performance.now();
    for (var k in NQ.pending) oldest = Math.max(oldest, pnow - NQ.pending[k]);
    var ms = Math.max(NQ.rtt, oldest);
    var q = !NQ.connected ? 'off' : ms < 250 ? 'good' : ms < 600 ? 'slow' : 'bad';
    if (q !== NQ.q) {
      NQ.q = q; chip.setAttribute('data-q', q);
      $('pgNetText').textContent = { good: 'Internet: good', slow: 'Internet: slow', bad: 'Internet: very slow', off: 'Internet: offline' }[q];
      chip.title = q === 'good' ? 'Your internet connection is good.' : 'Your internet connection is ' + (q === 'off' ? 'offline' : 'slow') + ' right now, so the game may look jumpy on your screen.';
    }
    // Once a round, after a few seconds of very slow or no internet: tell him it is his connection.
    if (q === 'bad' || q === 'off') {
      if (!NQ.badSince) NQ.badSince = t;
      if (t - NQ.badSince > 3000 && L && NQ.warnedRound !== L.round) { NQ.warnedRound = L.round; toast('Your internet is slow right now, so other players may jump around and tags can come late. It is your connection, not the game.'); }
    } else NQ.badSince = 0;
  }
  function pickMode(m) {
    if (modePaused(m, now())) return;
    pickedMode = m;
    $('pgCreate').disabled = !m;
    document.querySelectorAll('.pg-mode').forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-mode') === m ? 'true' : 'false'); });
  }
  // ---------- picking the world ----------
  function worldPicker(box, onPick) {
    WORLDS.list.forEach(function (w) {
      var b = text('button', 'pg-world'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('data-world', w.id);
      b.append(text('span', 'pg-world-icon', w.icon), document.createTextNode(w.name));
      b.addEventListener('click', function () { onPick(w.id); }); box.appendChild(b);
    });
  }
  function markWorld(box, id) { box.querySelectorAll('.pg-world').forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-world') === id ? 'true' : 'false'); }); }
  // The host may change the world while everyone waits in the room, never during a round.
  function changeRoomWorld(id) {
    if (!roomRef || hostId !== me.id || S !== 'lobby' || !WORLDS.has(id)) return;
    pickedWorld = id; markWorld($('pgWorlds'), id); markWorld($('pgRoomWorlds'), id);
    roomRef.child('m/world').set(id).then(publishHub).catch(function () { notice('Could not change the world. Try again.', true); });
  }
  function publishHub() {
    if (!myHub || locked) return;
    var gm = null;
    if (roomRef && M && roomMode && ownerOfRoom()) {
      gm = { c: roomCode, m: roomMode, s: S === 'lobby' ? 'lobby' : 'playing', k: countPlayers(), i: invited, w: WORLDS.get(M.world).id };
    }
    myHub.set({ n: me.name, a: me.av, tab: TAB, ts: TS(), rm: roomCode || '', gm: gm }).catch(function () {});
  }
  function ownerOfRoom() { return roomRef && hostId === me.id; }
  function countPlayers() { var n = 0; P.forEach(function (p) { if (active(p)) n++; }); return n; }

  function worldLabel(id) { var w = WORLDS.get(id); return w.icon + ' ' + w.name; }
  function drawLobby() {
    var rooms = $('pgRooms'), online = $('pgOnline'), t = now(), any = false;
    rooms.replaceChildren(); online.replaceChildren();
    Object.keys(hubPlayers).forEach(function (id) {
      var p = hubPlayers[id];
      if (!p || id === me.id || t - (p.ts || 0) > 30000) return;
      var chip = text('span', 'pg-person');
      chip.append(faceEl(p.a), document.createTextNode(p.n || 'Classmate'));
      if (p.rm) chip.append(text('small', '', ' · in a game'));
      online.appendChild(chip);
      var g = p.gm;
      // A game that has already started stays in the list: a late boy jumps straight into the round that is going.
      if (g && (g.s === 'lobby' || g.s === 'playing') && MODES[g.m] && !modePaused(g.m, t) && (g.k || 1) < MAX_PLAYERS && !roomRef) {
        any = true;
        var inv = g.i && g.i[me.id], card = text('div', 'pg-room' + (inv ? ' invited' : ''));
        var going = g.s === 'playing';
        var info = text('div'); info.append(text('b', '', (inv ? '⭐ ' + (p.n || 'A classmate') + ' invited you!' : (p.n || 'A classmate') + (going ? ' is playing — jump in!' : ' is starting a game'))), text('small', '', MODES[g.m].icon + ' ' + MODES[g.m].name + ' · ' + worldLabel(g.w) + ' · ' + (g.k || 1) + ' player' + ((g.k || 1) === 1 ? '' : 's') + (going ? ' · game on' : '')));
        var join = text('button', 'btn', 'Join'); join.type = 'button';
        join.addEventListener('click', function () { join.disabled = true; joinRoom(g.m, g.c); });
        card.append(faceEl(p.a), info, join); rooms.appendChild(card);
      }
    });
    if (!online.children.length) online.appendChild(text('span', 'muted', 'Nobody else is on the playground yet.'));
    show('pgRoomsEmpty', !any);
  }

  // ---------- rooms ----------
  function randomCode() { return String(Math.floor(100000 + Math.random() * 900000)); }
  function createRoom() {
    if (locked || duplicateTab) return;
    if (!mayPlay(pickedMode)) return;
    $('pgCreate').disabled = true;
    var mode = pickedMode, code = randomCode(), ref = db.ref(base + '/' + mode + '/rooms/' + code);
    ref.once('value').then(function (s) {
      if (s.exists()) throw new Error('retry');
      if (modePaused(mode, now())) return;
      return ref.set({ host: me.id, hostName: me.name, state: 'lobby', createdAt: TS(), m: { mode: mode, round: 0, world: pickedWorld } });
    }).then(function () { invited = {}; enterRoom(mode, code, true); })
      .catch(function (e) { notice(e && e.message === 'retry' ? 'Please try again.' : 'Could not start a game right now. Check that the Arcade is open for your class.', true); })
      .then(function () { $('pgCreate').disabled = !pickedMode; });
  }
  function joinRoom(mode, code) {
    if (locked || duplicateTab) return;
    if (!mayPlay(mode)) { drawLobby(); return; }
    var ref = db.ref(base + '/' + mode + '/rooms/' + code);
    ref.once('value').then(function (s) {
      var v = s.val();
      if (!v || (v.state !== 'lobby' && v.state !== 'playing')) throw new Error('That game closed.');
      if (Object.keys(v.players || {}).length >= MAX_PLAYERS) throw new Error('That game is full.');
      enterRoom(mode, code, false);
    }).catch(function (e) { notice(e && e.message || 'Could not join that game.', true); drawLobby(); });
  }
  function listen(ref, ev, fn) { ref.on(ev, fn, function () {}); listeners.push([ref, ev, fn]); }
  function enterRoom(mode, code, isHost) {
    if (modePaused(mode, now())) { syncPause(); return; }
    roomMode = mode; roomCode = code; roomRef = db.ref(base + '/' + mode + '/rooms/' + code);
    P = new Map(); S = ''; M = {}; L = null; hostId = isHost ? me.id : '';
    clearTimeout(lateJoinTimer); lateJoinTimer = null;
    ownRef = roomRef.child('players/' + me.id);
    ownRef.onDisconnect().remove();
    clearInterval(roomTimer); roomTimer = setInterval(function () { if (ownRef) ownRef.update(ident({ ts: TS() })).catch(function () {}); }, 5000);
    ownRef.set(ident({ ts: TS(), r: 0 })).catch(function () { notice('Could not join the game.', true); });
    listen(roomRef.child('host'), 'value', function (s) { hostId = s.val() || hostId; drawRoom(); });
    listen(roomRef.child('state'), 'value', function (s) {
      var was = S; S = s.val() || '';
      if (!s.exists() && was) { leaveRoom(true); notice('The host closed that game.', true); return; }
      onState();
    });
    listen(roomRef.child('m'), 'value', function (s) { M = s.val() || {}; onState(); });
    var upsert = function (s) {
      var p = s.val(); if (!p) return;
      if (SIM_LAG || SIM_JIT) { var room = roomRef; setTimeout(function () { if (roomRef === room) ingest(s.key, p); }, simDelay('inn')); }
      else ingest(s.key, p);
    };
    listen(roomRef.child('players'), 'child_added', upsert);
    listen(roomRef.child('players'), 'child_changed', upsert);
    listen(roomRef.child('players'), 'child_removed', function (s) {
      var p = P.get(s.key); P.delete(s.key);
      // His own node vanished while he is still here (the server removed it during a drop): put it back, with his name.
      if (s.key === me.id && ownRef) { try { ownRef.onDisconnect().remove(); ownRef.update(ownState()).catch(function () {}); } catch (e) {} }
      if (p && L && L.round && s.key !== me.id) toast((p.n || 'A player') + ' left the game');
      drawRoom(); if (L && L.over) drawResult();
    });
    show('pgLobby', false); show('pgRoom', true); show('pgGame', false);
    pickMode(mode); drawRoom(); publishHub();
  }
  function ingest(id, v) {
    var p = P.get(id);
    if (!p) { p = { id: id, rx: v.x || 0, ry: v.y || 0, x: v.x || 0, y: v.y || 0, d: 0, v: 0 }; P.set(id, p); }
    p.n = v.n || 'Player'; p.a = v.a || 'sprout'; p.ts = v.ts || p.ts || 0;
    if (id === me.id) { drawRoom(); return; }
    var wasIt = p.it;
    if (DEBUG && v.st && v.st !== p.dst && v.r && L && v.r === L.round) { p.dst = v.st; capPush(NET.delays, Math.round(now() - v.st), 5000); }   // new spots only, not heartbeats
    if (wasIt && !v.it) p.lostAt = now();
    p.r = v.r || 0; p.x = Number(v.x) || 0; p.y = Number(v.y) || 0; p.d = Number(v.d) || 0; p.v = v.v ? 1 : 0;
    p.it = !!v.it; p.ia = v.ia || 0; p.from = v.from || ''; p.ms = v.ms || 0; p.tm = v.tm || ''; p.cg = v.cg || 0; p.by = v.by || ''; p.fin = !!v.fin; p.pt = v.pt || 0;
    // his speed and direction, and when (server time) he sent this spot: older screens send none, and are then just smoothed as before
    p.vx = Number(v.vx) || 0; p.vy = Number(v.vy) || 0; p.st = Number(v.st) || 0;
    if (L && p.r === L.round && L.round) {
      var claim = v.cl && v.cl[me.id];
      if (claim && claim.at && claim.at !== p.clAt) { p.clAt = claim.at; takeClaim(p, claim); }
      if (IT_MODES[roomMode] && p.it && !wasIt && p.from && !L.over) {
        var from = p.from && P.get(p.from);
        toast(roomMode === 'reverse' ? p.n + ' grabbed IT!' : (from && from.n || 'Someone') + ' tagged ' + p.n + '!');
      }
      if (L.over) drawResult();
    }
    if (!L || !L.round) drawRoom();
  }
  function onState() {
    if (!roomRef) return;
    if (S === 'lobby') {
      if (L) { stopLoop(); L = null; }
      show('pgGame', false); show('pgRoom', true); drawRoom(); publishHub(); return;
    }
    if (S === 'playing' && M.round && M.roster && M.roster[me.id]) {
      if (!L || L.round !== M.round) beginRound();
    } else if (S === 'playing') {
      drawRoom();
      // Joined while a round was already going: jump in (the roster was fixed before he came, so he spawns in himself).
      if (!L && M.round && M.roster && !M.roster[me.id] && !lateJoinTimer) lateJoinTimer = setTimeout(function () { lateJoinTimer = null; maybeLateJoin(); }, 700);
    }
  }
  var lateJoinTimer = null;
  function maybeLateJoin() {
    if (!roomRef || locked || S !== 'playing' || L || !M.round || !M.roster || M.roster[me.id]) return;
    if (now() >= (M.startedAt || 0) + (M.roundMs || ROUND_MS)) return;   // that round is over: he plays the next one
    var over = false; P.forEach(function (p) { if (p.id !== me.id && p.r === M.round && p.fin) over = true; });
    if (!over) beginRound(true);
  }
  function leaveRoom(quiet) {
    if (!roomRef) return;
    listeners.forEach(function (l) { l[0].off(l[1], l[2]); }); listeners = [];
    var wasHost = hostId === me.id, ref = roomRef, own = ownRef;
    stopLoop(); L = null; clearInterval(roomTimer); roomTimer = null;
    try { own.onDisconnect().cancel(); } catch (e) {}
    removeIfMine(own);
    if (wasHost && (S === 'lobby' || countPlayers() <= 1)) ref.remove().catch(function () {});
    roomRef = ownRef = null; roomCode = roomMode = ''; P = new Map(); S = ''; M = {}; invited = {}; hostId = '';
    show('pgRoom', false); show('pgGame', false);
    publishHub();
    if (!quiet && !locked) { show('pgLobby', true); drawLobby(); notice('Playing as ' + me.name + ' · ' + classInfo.className, false); }
  }

  function drawRoom() {
    if (!roomRef || L && L.round) return;
    var mode = MODES[roomMode], host = hostId === me.id;
    $('pgRoomTitle').textContent = mode.icon + ' ' + mode.name + ' — room ' + roomCode;
    var count = 0, roster = $('pgRoster'); roster.replaceChildren();
    P.forEach(function (p) {
      if (!active(p) && p.id !== me.id) return; count++;
      var chip = text('span', 'pg-person' + (p.id === me.id ? ' me' : '') + (p.id === hostId ? ' host' : ''));
      chip.append(faceEl(p.a), document.createTextNode((p.n || 'Player') + (p.id === me.id ? ' (you)' : '') + (p.id === hostId ? ' · host' : '')));
      roster.appendChild(chip);
    });
    $('pgRoomHint').textContent = S === 'playing' ? 'A round is in progress. Wait here for the next one.'
      : host ? (count < MIN_PLAYERS ? 'Invite a classmate (or wait for one to join) — you need at least 2 players.' : 'Everyone here will play. Press Start when ready!')
        : 'Waiting for the host to start…';
    var picking = host && S === 'lobby';
    $('pgRoomWorld').textContent = picking ? 'World:' : 'World: ' + worldLabel(M.world);
    show('pgRoomWorlds', picking); markWorld($('pgRoomWorlds'), WORLDS.get(M.world).id);
    show('pgInvitePanel', host && S === 'lobby');
    var start = $('pgStart'); start.hidden = !(host && S === 'lobby'); start.disabled = count < MIN_PLAYERS;
    start.textContent = count < MIN_PLAYERS ? 'Start! (needs 2+ players)' : 'Start! (' + count + ' players)';
    if (host && S === 'lobby') drawInvites();
  }
  function drawInvites() {
    var box = $('pgInviteList'); box.replaceChildren();
    var t = now(), n = 0;
    Object.keys(hubPlayers).forEach(function (id) {
      var p = hubPlayers[id];
      if (!p || id === me.id || t - (p.ts || 0) > 30000 || P.has(id)) return; n++;
      var chip = text('span', 'pg-person'); chip.append(faceEl(p.a), document.createTextNode(p.n || 'Classmate'));
      var b = text('button', '', invited[id] ? 'Invited ✓' : 'Invite'); b.type = 'button'; b.disabled = !!invited[id] || !!p.rm;
      if (p.rm) b.textContent = 'In a game';
      b.addEventListener('click', function () { invited[id] = true; publishHub(); drawInvites(); });
      chip.appendChild(b); box.appendChild(chip);
    });
    if (!n) box.appendChild(text('span', 'muted', 'Nobody else is online right now.'));
  }

  // ---------- starting a round (host) ----------
  function hostStart() {
    if (modePaused(roomMode, now())) { syncPause(); return; }
    if (!roomRef || hostId !== me.id || S !== 'lobby') return;
    var ids = []; P.forEach(function (p) { if (active(p) || p.id === me.id) ids.push(p.id); });
    if (ids.length < MIN_PLAYERS) return;
    var mode = roomMode, round = (M.round || 0) + 1, roster = {}, it = null, seekers = null;
    ids.forEach(function (id) { roster[id] = true; });
    var shuffled = ids.slice().sort(function () { return Math.random() - 0.5; });
    if (IT_MODES[mode]) it = shuffled[0];   // exactly ONE catcher, chosen here by the host and nowhere else
    else { seekers = {}; shuffled.slice(0, Math.max(1, Math.round(ids.length / 4))).forEach(function (id) { seekers[id] = true; }); }
    $('pgStart').disabled = true;
    roomRef.update({
      state: 'playing', 'm/mode': mode, 'm/round': round, 'm/startedAt': now() + COUNTDOWN_MS, 'm/roundMs': ROUND_MS, 'm/hideMs': MODES[mode].hideMs,
      'm/roster': roster, 'm/it': it, 'm/itSeq': round * 100, 'm/seekers': seekers, 'm/map': mapScaleFor(ids.length), 'm/world': WORLDS.get(M.world).id
    }).then(function () { invited = {}; publishHub(); }).catch(function () { notice('Could not start the game.', true); $('pgStart').disabled = false; });
  }
  function hostAgain() {
    if (hostId !== me.id) return;
    S = 'lobby'; roomRef.update({ state: 'lobby' }).then(function () { hostStart(); });
  }
  function hostBackToLobby() { if (hostId === me.id) roomRef.update({ state: 'lobby' }); }

  // ---------- a round on this screen ----------
  function spawnPoint(index, total) {
    var s = startSpot(index, total);
    return resolve(s.x, s.y);
  }
  function beginRound(late) {
    buildWorld(M.map || 1, M.world); ground = null; camYaw = 0; noItSince = 0;   // every screen builds the same map for this round
    var ids = Object.keys(M.roster || {}).sort(), idx = Math.max(0, ids.indexOf(me.id)), sp = spawnPoint(idx, ids.length);
    if (late) sp = spawnPoint(Math.floor(Math.random() * 12), 12);
    var tm = roomMode === 'manhunt' ? (M.seekers && M.seekers[me.id] ? 's' : 'h') : '';   // a boy who joins late hides
    L = { round: M.round, mode: roomMode, startedAt: M.startedAt, roundMs: M.roundMs || ROUND_MS, hideMs: M.hideMs || 0, x: sp.x, y: sp.y, d: Math.PI / 2, v: 0,
      it: !!IT_MODES[roomMode] && M.it === me.id, ia: M.startedAt, ms: 0, from0: Math.max(now(), M.startedAt || 0), tm: tm, stun: 0, seq: M.itSeq || 0, over: false, overAt: 0, lastRelease: 0, lastShown: 0, wx: 0, wy: 0, phase: 'count', cgTime: 0, by: '',
      vx: 0, vy: 0, wvx: 0, wvy: 0, hist: [], claimed: {} };
    P.forEach(function (p) { if (p.id !== me.id) { p.rx = p.x; p.ry = p.y; } });
    ownRef.update(ident({ r: L.round, x: r2(L.x), y: r2(L.y), d: r2(L.d), v: 0, it: L.it ? 1 : 0, ia: L.ia, ms: 0, tm: tm, cg: null, by: null, from: null, fin: null, cl: null, vx: 0, vy: 0, st: Math.round(now()), ts: TS() }));
    show('pgRoom', false); show('pgGame', true); show('pgResult', false);
    $('pgResult').replaceChildren(); resultKey = '';
    $('pgHudMode').textContent = MODES[roomMode].icon + ' ' + MODES[roomMode].name;
    view = pickView(); setupCanvas(); startLoop(); applyViewButtons(); soundButton(); wakeAudio();
    keys.up = keys.down = keys.left = keys.right = keys.rotl = keys.rotr = 0;
    try { canvas.focus({ preventScroll: true }); $('pgGame').scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
  }
  function r2(n) { return Math.round(n * 100) / 100; }

  function phaseOf(t) {
    if (t < L.startedAt) return 'count';
    if (t < L.startedAt + L.hideMs) return 'hide';
    if (t < L.startedAt + L.roundMs) return 'play';
    return 'over';
  }
  function frozenNow(t) {
    if (L.phase === 'count' || L.over) return true;
    if (t < L.stun) return true;
    if (L.phase === 'hide') return frozenInHide();
    return false;
  }
  // The first seconds of a round: Regular Tag freezes IT (he counts), Manhunt freezes the seekers, Reverse Tag gives IT a head start (the chasers wait).
  function frozenInHide() { return L.mode === 'tag' ? L.it : L.mode === 'reverse' ? !L.it : L.tm === 's'; }
  function inRound(p) { return p.id !== me.id && p.r === L.round && active(p); }

  // ---------- movement and collisions ----------
  function resolve(x, y) {
    for (var i = 0; i < SOLIDS.length; i++) {
      var s = SOLIDS[i];
      if (s.c) {
        var dx = x - s.x, dy = y - s.y, dd = Math.hypot(dx, dy), min = s.r + PR;
        if (dd < min) { if (dd < 0.0001) { dx = 1; dy = 0; dd = 1; } x = s.x + dx / dd * min; y = s.y + dy / dd * min; }
      } else {
        var hx = s.w / 2 + PR, hy = s.d / 2 + PR, ox = x - s.x, oy = y - s.y;
        if (Math.abs(ox) < hx && Math.abs(oy) < hy) {
          var px = hx - Math.abs(ox), py = hy - Math.abs(oy);
          if (px < py) x += (ox < 0 ? -px : px); else y += (oy < 0 ? -py : py);
        }
      }
    }
    return { x: Math.min(W - 1.3, Math.max(1.3, x)), y: Math.min(H - 1.4, Math.max(2.0, y)) };
  }
  function inBush(x, y, extra) { for (var i = 0; i < BUSHES.length; i++) if (dist(x, y, BUSHES[i].x, BUSHES[i].y) < BUSHES[i].r + (extra || 0)) return true; return false; }
  function inSand(x, y) { return SAND && Math.abs(x - SAND.x) < SAND.w / 2 && Math.abs(y - SAND.y) < SAND.d / 2; }
  function sightBlocked(ax, ay, bx, by) {
    for (var i = 0; i < SOLIDS.length; i++) {
      var s = SOLIDS[i]; if (!s.los) continue;
      if (s.c) { if (segCircle(ax, ay, bx, by, s.x, s.y, s.r + 0.15)) return true; }
      else if (segRect(ax, ay, bx, by, s.x - s.w / 2, s.y - s.d / 2, s.x + s.w / 2, s.y + s.d / 2)) return true;
    }
    return false;
  }
  function segCircle(ax, ay, bx, by, cx, cy, r) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0;
    return Math.hypot(ax + dx * t - cx, ay + dy * t - cy) < r;
  }
  function segRect(ax, ay, bx, by, x0, y0, x1, y1) {
    var t0 = 0, t1 = 1, dx = bx - ax, dy = by - ay, p = [-dx, dx, -dy, dy], q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
    for (var i = 0; i < 4; i++) {
      if (p[i] === 0) { if (q[i] < 0) return false; }
      else { var r = q[i] / p[i]; if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } }
    }
    return true;
  }
  // A bush hides a boy only while he stands still in it. While he moves the bush shakes and he can be seen.
  function stillInBush(x, y, movedAt, t) { return t - (movedAt || 0) >= STILL_MS && inBush(x, y, 0); }
  function canSee(p) {
    // Manhunt: neither side sees the other far away, behind objects, or standing still in a bush. Boys on the same side see each other.
    if (L.mode !== 'manhunt' || p.tm === L.tm) return true;
    var d = dist(L.x, L.y, p.rx, p.ry);
    if (d <= CLOSE_SIGHT) return true;
    if (d > SIGHT[L.tm] || stillInBush(p.rx, p.ry, p.movedAt, now())) return false;
    return !sightBlocked(L.x, L.y, p.rx, p.ry);
  }

  // The other side's runners he can hear: moving, near enough. near = 0 (far) to 1 (right here). Standing still is silent.
  function heardSteps() {
    if (!L || L.mode !== 'manhunt' || L.phase !== 'play' || L.over) return [];
    var out = [];
    P.forEach(function (p) {
      if (!inRound(p) || p.tm === L.tm || !p.v) return;
      var dx = p.rx - L.x, dy = p.ry - L.y, d = Math.hypot(dx, dy);
      if (d < HEAR) out.push({ id: p.id, tm: p.tm, dx: dx, dy: dy, near: 1 - d / HEAR, seen: canSee(p) });
    });
    return out.sort(function (a, b) { return b.near - a.near; }).slice(0, 3);
  }
  // Where a runner is on this screen, seen from the middle of it: right = 0, down = a quarter turn. One of 8 directions, never the exact spot.
  function stepAngle(s) {
    var x = s.dx, y = s.dy * YS;
    if (view === '3d') { x = s.dx * Math.cos(camYaw) + s.dy * Math.sin(camYaw); y = -(s.dx * Math.sin(camYaw) - s.dy * Math.cos(camYaw)); }
    return Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4);
  }
  // The last 30 seconds: every 6 seconds the hiders' spots show on the seekers' map for a moment, so a round never stalls.
  function hidersFlash(t) {
    if (!L || L.mode !== 'manhunt' || L.phase !== 'play' || L.over) return false;
    var left = L.startedAt + L.roundMs - t;
    return left > 0 && left < FLASH.lastMs && (FLASH.lastMs - left) % FLASH.everyMs < FLASH.showMs;
  }

  // ---------- the sound of steps (Manhunt) ----------
  var SOUND_KEY = 'pgStepsSoundV1', soundOn = true, audio = null, nextStep = 0;
  try { soundOn = localStorage.getItem(SOUND_KEY) !== 'off'; } catch (e) {}
  function wakeAudio() {   // a browser lets a page make sound only after a key or a click
    if (!soundOn || !L || L.mode !== 'manhunt') return;
    try { if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { audio = null; }
  }
  function playSteps(t) {
    if (t < nextStep) return; nextStep = t + 290;
    if (!soundOn || !audio || audio.state !== 'running') return;
    heardSteps().slice(0, 2).forEach(function (s, i) {
      try {
        var at = audio.currentTime + i * 0.09, o = audio.createOscillator(), g = audio.createGain(), pan = audio.createStereoPanner ? audio.createStereoPanner() : null;
        o.type = 'triangle'; o.frequency.setValueAtTime(s.tm === 's' ? 130 : 190, at); o.frequency.exponentialRampToValueAtTime(55, at + 0.09);
        g.gain.setValueAtTime(0.03 + 0.4 * s.near * s.near, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.11);
        o.connect(g); if (pan) { pan.pan.value = Math.cos(stepAngle(s)) * 0.8; g.connect(pan); pan.connect(audio.destination); } else g.connect(audio.destination);
        o.start(at); o.stop(at + 0.13);
      } catch (e) {}
    });
  }
  function soundButton() {
    var b = $('pgSound'); if (!b) return;
    b.hidden = !L || L.mode !== 'manhunt'; b.textContent = soundOn ? '🔊 Steps' : '🔇 Steps'; b.setAttribute('aria-pressed', String(soundOn));
  }

  // ---------- simulation ----------
  function step(dt) {
    var t = now();
    P.forEach(function (p) {
      if (p.id === me.id) return;
      if (p.v) p.movedAt = t;
      // Where he is now: his last spot, moved on by his speed for as long as that spot has been on its way (at most PREDICT_S).
      var tx = p.x, ty = p.y, moving = p.v && p.st && (p.vx || p.vy), ox = p.rx, oy = p.ry;
      if (moving) {
        var age = Math.min(PREDICT_S, Math.max(0, (t - p.st) / 1000)), q = resolve(p.x + p.vx * age, p.y + p.vy * age);
        tx = q.x; ty = q.y;
        p.rx += p.vx * dt; p.ry += p.vy * dt;   // keep gliding at his speed between updates ...
      }
      var k = 1 - Math.exp(-14 * dt); p.rx += (tx - p.rx) * k; p.ry += (ty - p.ry) * k;   // ... and ease out any difference
      if (Math.abs(tx - p.rx) > 5 || Math.abs(ty - p.ry) > 5) { p.rx = tx; p.ry = ty; }   // far off (he was blocked, or a long drop): put him there at once
      else if (p.st && dt > 0) {
        // Never faster on screen than he can run, plus a little to catch up: after a turn he trails for a moment, he never hops.
        var mx = p.rx - ox, my = p.ry - oy, d = Math.hypot(mx, my), cap = (Math.hypot(p.vx, p.vy) + DRAW_CATCHUP) * dt;
        if (d > cap) { p.rx = ox + mx / d * cap; p.ry = oy + my / d * cap; }
      }
    });
    if (L.hist) { L.hist.push([t, L.x, L.y]); while (L.hist.length && t - L.hist[0][0] > 2500) L.hist.shift(); }
    var phase = phaseOf(t); L.phase = phase;
    if (phase === 'over' && !L.over) finishRound(t);
    if (!L.over && L.mode === 'manhunt' && phase === 'play' && hidersLeft() === 0) finishRound(t);
    if (L.over) { L.v = 0; return; }
    // host housekeeping: make sure somebody is IT (only when nobody has been IT for a while), never a second one
    if (IT_MODES[L.mode] && isHost() && phase === 'play' && t - lastFix > 1000) { lastFix = t; ensureIt(t); }
    // The host named a replacement catcher: only that boy picks the role up. Nobody is ever stripped of it from here (the yield rule in tagRules keeps it to one).
    if (IT_MODES[L.mode] && M.itSeq > L.seq) { L.seq = M.itSeq; if (M.it === me.id && !L.it) becomeIt(t, ''); }
    // movement (in 3D the arrow keys are relative to the camera: up = away from the camera)
    var dx = keys.right - keys.left, dy = keys.down - keys.up, moving = false;
    if (view === '3d') camYaw += (keys.rotr - keys.rotl) * 1.9 * dt;
    if (!frozenNow(t) && (dx || dy)) {
      var len = Math.hypot(dx, dy); dx /= len; dy /= len;
      if (view === '3d') { var cy3 = Math.cos(camYaw), sy3 = Math.sin(camYaw), wx = dx * cy3 - dy * sy3, wy = dx * sy3 + dy * cy3; dx = wx; dy = wy; }
      var sp = SPEED * (L.mode === 'reverse' ? (L.it ? 0.97 : 1) : (L.it || L.tm === 's') ? 1.04 : 1) * (inSand(L.x, L.y) ? 0.62 : 1);
      var r = resolve(L.x + dx * sp * dt, L.y + dy * sp * dt);
      moving = Math.abs(r.x - L.x) + Math.abs(r.y - L.y) > 0.001;
      if (dt > 0) { L.vx = (r.x - L.x) / dt; L.vy = (r.y - L.y) / dt; }   // his real speed, after sliding along anything in the way
      L.x = r.x; L.y = r.y; L.d = Math.atan2(dy, dx);
    }
    if (moving) L.movedAt = t; else { L.vx = 0; L.vy = 0; }
    if (L.mode === 'manhunt') {
      playSteps(t);
      if (phase === 'play' && !L.lastPart && L.startedAt + L.roundMs - t < FLASH.lastMs) { L.lastPart = true; toast(L.tm === 's' ? 'Last 30 seconds! Hiders flash on your map.' : 'Last 30 seconds! Your spot flashes on the seekers’ map.'); }
    }
    L.v = moving ? 1 : 0;
    // game rules
    if (phase === 'play') {
      if (IT_MODES[L.mode]) tagRules(t, dt); else manhuntRules(t);
      sendClaims(t);
    }
    // network: often while moving, at once when he starts, stops or turns (see sendGapMs)
    if (t < lastWrite) lastWrite = 0; if (t < lastHeartbeat) lastHeartbeat = 0;   // his clock was set back: do not wait for it to catch up
    var since = t - lastWrite, gap = sendGapMs(countPlayers());
    var turned = moving && L.wv && Math.abs(L.vx - L.wvx) + Math.abs(L.vy - L.wvy) > 1.5;
    var due = moving ? (since > gap || (!L.wv && since > SEND_MIN_MS) || (turned && since > Math.max(SEND_MIN_MS, gap / 2)))
      : (L.wv && since > SEND_MIN_MS);
    if (due) {
      lastWrite = t; L.wv = L.v; L.wvx = L.vx; L.wvy = L.vy; NET.sends++;
      put(ident({ x: r2(L.x), y: r2(L.y), d: r2(L.d), v: L.v, vx: r2(L.vx), vy: r2(L.vy), st: Math.round(t) })).catch(function () {});
    }
    if (t - lastHeartbeat > 4000) { lastHeartbeat = t; put(ident({ ts: TS(), ms: Math.round(L.ms) })).catch(function () {}); }
    debugSample(t);
  }
  function isHost() { return !!roomRef && hostId === me.id; }

  // Regular Tag and Reverse Tag. Whoever touches IT (or IT touches) becomes the new IT on his OWN screen; nobody writes another boy's data.
  // There is only ever ONE IT: if two boys end up IT at the same moment (two bumps at once, a slow screen), the one who became IT last
  // keeps it and the other gives it up the instant he sees that, so it always settles back to a single IT within a fraction of a second.
  function becomeIt(t, fromId) {
    L.it = true; L.ia = t;
    if (fromId) NET.handoffs = (NET.handoffs || 0) + 1;
    var from = fromId && P.get(fromId);
    toast(fromId ? (L.mode === 'reverse' ? 'You grabbed IT from ' + (from ? from.n : 'IT') + '! You are safe for a moment.' : 'You were tagged by ' + (from ? from.n : 'IT') + ' — you are IT!') : 'You are IT!');
    put({ it: 1, ia: t, from: fromId || null, ms: Math.round(L.ms) }).catch(function () {});
  }
  function tagRules(t, dt) {
    var h = HANDOFF[L.mode];
    if (L.it) {
      L.ms += dt * 1000;
      P.forEach(function (p) {
        if (!inRound(p) || !p.it) return;
        if (p.ia > L.ia || (p.ia === L.ia && p.id < me.id)) {
          L.it = false; L.lastRelease = t; put({ it: 0, ms: Math.round(L.ms), from: null }).catch(function () {});
          if (L.mode === 'reverse') toast(p.n + ' took IT from you!');
        }
      });
    } else if (t - L.lastRelease > h.backMs) {
      P.forEach(function (p) {
        if (L.it || !inRound(p) || !p.it || t - p.ia < h.safeMs) return;
        if (dist(L.x, L.y, p.rx, p.ry) < TAG_DIST) becomeIt(t, p.id);
      });
    }
  }
  // Host only. If nobody has been IT for a while (the IT boy left or his screen froze), pick one new IT. Waiting a few seconds first
  // means a slow screen that has not reported yet can never cause a second IT.
  function ensureIt(t) {
    var anyIt = !!L.it;
    P.forEach(function (p) { if (p.id !== me.id && p.r === L.round && active(p) && p.it) anyIt = true; });
    if (anyIt) { noItSince = 0; return; }
    if (!noItSince) noItSince = t;
    if (t - noItSince < 4000 || t < L.startedAt + (L.hideMs || 0) + 3000) return;
    var ids = []; P.forEach(function (p) { if (p.id !== me.id && p.r === L.round && active(p)) ids.push(p.id); }); ids.push(me.id);
    if (ids.length < 2) return;
    noItSince = 0;
    roomRef.update({ 'm/it': ids[Math.floor(Math.random() * ids.length)], 'm/itSeq': (M.itSeq || 0) + 1 });
  }
  function manhuntRules(t) {
    if (L.tm !== 'h' || t < L.stun) return;
    P.forEach(function (p) {
      if (L.tm !== 'h' || !inRound(p) || p.tm !== 's') return;
      if (dist(L.x, L.y, p.rx, p.ry) < TAG_DIST) caughtBy(p, t);
    });
  }
  function caughtBy(p, t) {
    L.tm = 's'; L.stun = t + 1800; L.by = p.id;
    toast(p.n + ' found you! You are a seeker now.');
    put({ tm: 's', cg: t, by: p.id }).catch(function () {});
  }

  // ---------- fair tags: the catcher's screen claims, the caught boy's screen checks ----------
  // Regular Tag (IT is the catcher) and Manhunt (seekers are the catchers): when the catcher's screen shows him touching a boy,
  // it writes a claim on HIS OWN node: cl/<that boy> = { round, when, where the catcher was }. Nobody writes another boy's data.
  // (Reverse Tag needs none: there the boy who grabs IT is the one moving in, and his own screen already decides.)
  function sendClaims(t) {
    var tag = L.mode === 'tag', hunt = L.mode === 'manhunt';
    if (!(tag && L.it && t - L.ia >= HANDOFF.tag.safeMs) && !(hunt && L.tm === 's' && t >= L.stun)) return;
    P.forEach(function (p) {
      if (!inRound(p) || (tag ? p.it || t - (p.lostAt || 0) < HANDOFF.tag.backMs : p.tm !== 'h')) return;
      if (dist(L.x, L.y, p.rx, p.ry) >= TAG_DIST || t - (L.claimed[p.id] || 0) < CLAIM_REPEAT_MS) return;
      L.claimed[p.id] = t; NET.claimsSent++;
      var u = {}; u['cl/' + p.id] = { r: L.round, at: Math.round(t), x: r2(L.x), y: r2(L.y) };
      put(ident(u)).catch(function () {});   // with his name, like every write that could re-create his node
    });
  }
  // How close he really was to the spot (x, y) at server time `at`, from his own last 2.5 s of movement. The window of
  // +-250 ms covers the small difference between two computers' clocks.
  function nearestAt(at, x, y) {
    var h = L.hist || [], best = Infinity, closestT = Infinity, closestD = Infinity;
    for (var i = 0; i < h.length; i++) {
      var d = dist(h[i][1], h[i][2], x, y), dt = Math.abs(h[i][0] - at);
      if (dt <= 250 && d < best) best = d;
      if (dt < closestT) { closestT = dt; closestD = d; }
    }
    return best < Infinity ? best : closestD;
  }
  // A claim reached his screen: take it when he really was that close at that moment, and the usual safe / back-off times allow it.
  function takeClaim(p, c) {
    var t = now();
    if (!L || L.over || L.phase !== 'play' || c.r !== L.round) return;
    var age = t - c.at;
    var allow = Math.min(CLAIM_MAX, CLAIM_DIST + SPEED * 0.25 * Math.max(0, age / 1000 - 0.15));   // a late claim gets a little more room
    var d = nearestAt(c.at, c.x, c.y);
    var fair = age <= CLAIM_MAX_AGE_MS && age > -500 && d <= allow && (d <= TAG_DIST || !sightBlocked(L.x, L.y, c.x, c.y));
    if (L.mode === 'tag') {
      if (L.it || !p.it || t - L.lastRelease <= HANDOFF.tag.backMs || t - p.ia < HANDOFF.tag.safeMs) return;
      if (!fair) { NET.claimsNo++; return; }
      NET.claimsOk++; becomeIt(t, p.id);
    } else if (L.mode === 'manhunt') {
      if (L.tm !== 'h' || p.tm !== 's' || t < L.stun) return;
      if (!fair) { NET.claimsNo++; return; }
      NET.claimsOk++; caughtBy(p, t);
    }
  }
  function hidersLeft() {
    var n = L.tm === 'h' ? 1 : 0;
    P.forEach(function (p) { if (inRound(p) && p.tm === 'h') n++; });
    return n;
  }
  // How long this boy actually played in the round (a boy who joined late played less), for the fair IT share.
  function playMs(t) { return Math.max(1000, Math.round(Math.min(t, L.startedAt + L.roundMs) - L.from0)); }
  function finishRound(t) {
    L.over = true; L.overAt = t; L.v = 0;
    ownRef.update(ident({ ms: Math.round(L.ms), pt: playMs(t), fin: 1, v: 0, ts: TS() }));
    drawResult();
    setTimeout(function () { if (L && L.over) drawResult(); }, 1800);
  }

  // ---------- results ----------
  function members() {
    var list = [{ id: me.id, n: me.name, a: me.av, it: L.it, ms: L.ms, pt: playMs(L.overAt || now()), tm: L.tm, by: L.by, self: true }];
    P.forEach(function (p) { if (p.id !== me.id && p.r === L.round) list.push({ id: p.id, n: p.n, a: p.a, it: p.it, ms: p.ms, pt: p.pt || L.roundMs, tm: p.tm, by: p.by }); });
    return list;
  }
  function drawResult() {
    if (!L || !L.over) return;
    var list = members(), box = $('pgResult'), card = text('div', 'pg-result-card'), key;
    if (L.mode === 'reverse') {
      // Reverse Tag: one point for every second a boy held IT; the most points wins.
      list.forEach(function (m) { m.pts = Math.floor(m.ms / 1000); });
      list.sort(function (a, b) { return b.ms - a.ms; });
      var topPts = list[0] ? list[0].pts : 0, champs = list.filter(function (m) { return m.pts === topPts; });
      key = list.map(function (m) { return m.id + ':' + m.pts; }).join('|');
      card.appendChild(text('h2', '', '👑 Time’s up!'));
      card.appendChild(text('p', '', topPts <= 0 ? 'Nobody held IT for a full second.'
        : champs.map(function (m) { return m.n; }).join(' & ') + (champs.length > 1 ? ' tied with ' : ' held IT the longest: ') + topPts + ' point' + (topPts === 1 ? '' : 's') + '. 🏆'));
      var olr = text('ol');
      list.forEach(function (m) {
        var li = text('li', topPts > 0 && champs.indexOf(m) >= 0 ? 'win' : ''); li.append(faceEl(m.a), text('span', '', (m.self ? 'You' : m.n) + (m.it ? ' (IT now)' : '')), text('span', 'v', m.pts + ' point' + (m.pts === 1 ? '' : 's') + ' (held ' + fmt(m.ms) + ')'));
        olr.appendChild(li);
      });
      card.appendChild(olr);
    } else if (L.mode === 'tag') {
      // Fair for late joiners: each boy is ranked by the share of HIS OWN playing time that he spent as IT.
      list.forEach(function (m) { m.share = Math.min(1, m.ms / Math.max(1000, m.pt)); });
      list.sort(function (a, b) { return a.share - b.share; });
      var best = list[0] && list[0].share;
      key = list.map(function (m) { return m.id + ':' + Math.round(m.share * 100); }).join('|');
      card.appendChild(text('h2', '', '⏱️ Time’s up!'));
      var winners = list.filter(function (m) { return Math.round(m.share * 100) === Math.round(best * 100); });
      card.appendChild(text('p', '', winners.map(function (m) { return m.n; }).join(' & ') + (winners.length > 1 ? ' were' : ' was') + ' IT the smallest share of their time. 🏆'));
      var ol = text('ol');
      list.forEach(function (m) {
        var li = text('li', winners.indexOf(m) >= 0 ? 'win' : ''); li.append(faceEl(m.a), text('span', '', (m.self ? 'You' : m.n) + (m.it ? ' (IT now)' : '')), text('span', 'v', Math.round(m.share * 100) + '% as IT (' + fmt(m.ms) + ' of ' + fmt(m.pt) + ')'));
        ol.appendChild(li);
      });
      card.appendChild(ol);
    } else {
      var left = list.filter(function (m) { return m.tm === 'h'; }), hidersWin = left.length > 0;
      key = list.map(function (m) { return m.id + ':' + m.tm + m.by; }).join('|');
      card.appendChild(text('h2', '', hidersWin ? '🌳 The hiders win!' : '🔍 The seekers win!'));
      card.appendChild(text('p', '', hidersWin ? left.length + ' hider' + (left.length === 1 ? '' : 's') + ' stayed hidden until the end.' : 'Every hider was found.'));
      var catches = {}; list.forEach(function (m) { if (m.by) catches[m.by] = (catches[m.by] || 0) + 1; });
      list.sort(function (a, b) { return (a.tm === 'h' ? 0 : 1) - (b.tm === 'h' ? 0 : 1) || (catches[b.id] || 0) - (catches[a.id] || 0); });
      var ol2 = text('ol');
      list.forEach(function (m) {
        var li = text('li', m.tm === 'h' ? 'win' : ''); li.append(faceEl(m.a), text('span', '', m.self ? 'You' : m.n), text('span', 'v', m.tm === 'h' ? 'Hid all round 🌳' : 'Found ' + (catches[m.id] || 0)));
        ol2.appendChild(li);
      });
      card.appendChild(ol2);
    }
    if (key === resultKey && !box.hidden) return; resultKey = key;
    var row = text('div', 'pg-actions');
    if (isHost()) {
      var again = text('button', 'btn', 'Play again'); again.type = 'button'; again.addEventListener('click', function () { again.disabled = true; hostAgain(); });
      var lob = text('button', 'quiet', 'Back to lobby'); lob.type = 'button'; lob.addEventListener('click', hostBackToLobby);
      row.append(again, lob);
    } else row.appendChild(text('span', 'muted', 'Waiting for the host to start another round…'));
    var leave = text('button', 'quiet', 'Leave game'); leave.type = 'button'; leave.addEventListener('click', function () { leaveRoom(false); });
    row.appendChild(leave); card.appendChild(row);
    box.replaceChildren(card); box.hidden = false;
  }

  // ---------- toasts / HUD ----------
  function toast(msg) {
    var box = $('pgToasts'); if (!box) return;
    var n = text('div', 'pg-toast', msg); box.appendChild(n);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(function () { n.remove(); }, 3300);
  }
  function hud(t) {
    if (t - lastHud < 150 && t >= lastHud) return; lastHud = t;
    grabFocus(); keyHint();   // also after a pop-up or lesson closes by itself, with no click
    drawNet(t);
    var left = L.over ? 0 : L.startedAt + L.roundMs - t;
    $('pgHudTime').textContent = fmt(left);
    var role = $('pgHudRole'), info = $('pgHudInfo'), cd = $('pgCountdown'), blind = $('pgBlind');
    if (L.mode === 'reverse') {
      var holder = null; P.forEach(function (p) { if (p.r === L.round && p.it && active(p)) holder = p; });
      var mine = Math.floor(L.ms / 1000), safeLeft = L.it ? L.ia + HANDOFF.reverse.safeMs - t : 0;
      role.className = 'pg-chip pg-role ' + (L.it ? 'it' : 'free');
      role.textContent = L.it ? (safeLeft > 0 ? 'You are IT — safe for a moment' : 'You are IT — keep it!') : (L.phase === 'hide' ? 'Wait… IT runs first' : 'Catch IT!');
      info.textContent = 'Your points: ' + mine + (L.it ? '' : ' · IT: ' + (holder ? holder.n : '…'));
    } else if (L.mode === 'tag') {
      role.className = 'pg-chip pg-role ' + (L.it ? 'it' : 'free'); role.textContent = L.it ? 'You are IT!' : 'Run!';
      var it = null; P.forEach(function (p) { if (p.r === L.round && p.it) it = p; });
      info.textContent = L.it ? 'Your IT time ' + fmt(L.ms) : 'IT: ' + (it ? it.n : '…');
    } else {
      var seeker = L.tm === 's'; role.className = 'pg-chip pg-role ' + (seeker ? 'seeker' : 'hider'); role.textContent = seeker ? 'You are a seeker' : 'You are hiding';
      info.textContent = 'Hiders left: ' + hidersLeft();
    }
    if (L.phase === 'count') { cd.hidden = false; cd.textContent = Math.max(1, Math.ceil((L.startedAt - t) / 1000)); }
    else cd.hidden = true;
    var blinded = !L.over && L.phase === 'hide' && L.mode !== 'reverse' && (L.mode === 'tag' ? L.it : L.tm === 's');
    blind.hidden = !blinded;
    if (blinded) { blind.replaceChildren(text('div', '', L.mode === 'tag' ? 'You are IT — count to ' + Math.ceil((L.startedAt + L.hideMs - t) / 1000) : 'Eyes closed! Counting… ' + Math.ceil((L.startedAt + L.hideMs - t) / 1000)), text('small', '', L.mode === 'tag' ? 'Everyone else is running away.' : 'Hiders are finding a hiding spot.')); }
  }

  // ---------- input ----------
  // By the key's place on the keyboard first, so W A S D also work when the keyboard is set to Hebrew, then by its letter.
  var CODES = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', KeyQ: 'rotl', KeyE: 'rotr' };
  var LETTERS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', q: 'rotl', e: 'rotr' };
  function moveKey(e) { var key = String(e.key || ''); return CODES[e.code] || LETTERS[key] || LETTERS[key.toLowerCase()] || ''; }
  function onScreen(el) { return !!(el && el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); }
  // He is really typing: a text box he can see. A box left focused inside a closed pop-up does not count, so it can never hold his keys.
  function typingIn(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName, box = tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || (tag === 'INPUT' && !/^(button|checkbox|radio|range|color|file|image|reset|submit)$/.test(el.type || ''));
    return !!box && onScreen(el);
  }
  // Something else on the page (the teacher's lesson, his whiteboard, a lock page) is on top of the middle of the game.
  function gameCovered() {
    var r = canvas && canvas.getBoundingClientRect(); if (!r) return false;
    var el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!el && !$('pgGame').contains(el);   // nothing there = the game is scrolled away, not covered
  }
  // Give the game the keyboard, but never take it from a text box, or from a button or frame that is still on the screen:
  // keys pressed on a button reach the game anyway, and a frame he can see is one he may be using (then the hint shows).
  function grabFocus() {
    if (!L || L.over || !canvas) return;
    var el = document.activeElement;
    if (el === canvas || gameCovered()) return;
    if (el && el !== document.body && el !== document.documentElement && onScreen(el) && !($('pgGame').contains(el) && !typingIn(el))) return;
    try { canvas.focus({ preventScroll: true }); } catch (e) {}
  }
  // Keys cannot reach the game (another window, or a frame on this page, has the keyboard): the line under the game says what to do.
  var KEYS_TEXT = 'Move with the arrow keys or W A S D. In 3D, Q and E turn the camera.';
  function keyHint() {
    var n = $('pgKeys'); if (!n) return;
    var el = document.activeElement, lost = !L.over && (!document.hasFocus() || !!(el && el.tagName === 'IFRAME')) && !gameCovered();
    if (n.classList.contains('lost') === lost) return;
    n.classList.toggle('lost', lost); n.textContent = lost ? '👆 Click the game to move' : KEYS_TEXT;
  }
  function bindInput() {
    // Capture phase: the game sees the key before the Class Pointer / whiteboard scripts on this page, which use (and stop) the
    // same arrow keys for their own marks. While one of their screens covers the game, the keys are theirs.
    window.addEventListener('keydown', function (e) {
      if (!L || e.ctrlKey || e.metaKey || e.altKey) return;
      var k = moveKey(e); if (!k) return;
      if (typingIn(e.target) || gameCovered()) return;
      keys[k] = 1; e.preventDefault(); e.stopPropagation();
    }, true);
    window.addEventListener('keyup', function (e) { var k = moveKey(e); if (k) keys[k] = 0; }, true);
    // After any click, and when he comes back to this window or tab, the game takes the keyboard again by itself.
    ['pointerup', 'click'].forEach(function (type) { window.addEventListener(type, function () { setTimeout(grabFocus, 0); }, true); });
    window.addEventListener('focus', function () { setTimeout(grabFocus, 0); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(grabFocus, 0); });
    window.addEventListener('blur', function () { keys.up = keys.down = keys.left = keys.right = keys.rotl = keys.rotr = 0; });
    var sb = $('pgSound');
    if (sb) sb.addEventListener('click', function () { soundOn = !soundOn; try { localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); } catch (e) {} soundButton(); wakeAudio(); try { canvas.focus(); } catch (e) {} });
    window.addEventListener('keydown', wakeAudio, true); window.addEventListener('pointerdown', wakeAudio, true);
    var vb = $('pgView');
    if (vb) vb.addEventListener('click', function () { setView(view === '3d' ? '2d' : '3d', true); try { canvas.focus(); } catch (e) {} });
    [['pgRotL', 'rotl'], ['pgRotR', 'rotr']].forEach(function (pair) {
      var b = $(pair[0]); if (!b) return;
      var on = function (e) { keys[pair[1]] = 1; e.preventDefault(); }, off = function () { keys[pair[1]] = 0; };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
    });
    document.querySelectorAll('#pgTouch button').forEach(function (b) {
      var k = b.getAttribute('data-k');
      var on = function (e) { keys[k] = 1; e.preventDefault(); }, off = function () { keys[k] = 0; };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
    });
    window.addEventListener('resize', function () { if (canvas && L) sizeCanvas(); });
    try { viewPref = localStorage.getItem(VIEW_KEY) || ''; } catch (e) { viewPref = ''; }
  }

  // ---------- 2D or 3D ----------
  // Each boy chooses for himself (the button in the game); until he does, the page picks by how strong his computer looks:
  // a Chromebook or any machine with few cores / little memory starts in 2D, and a 3D view that runs too slowly drops back to 2D by itself.
  function weakComputer() {
    var cores = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4, cros = /CrOS/.test(navigator.userAgent || '');
    return cros ? !(cores >= 6 && mem >= 8) : (cores < 4 || mem < 4);
  }
  var autoDown = false;
  function pickView() { return viewPref === '2d' || viewPref === '3d' ? viewPref : (autoDown || weakComputer() ? '2d' : '3d'); }
  function setView(v, byBoy) {
    view = v; fpsAcc = 0; fpsN = 0; slowRuns = 0;
    if (byBoy) { viewPref = v; try { localStorage.setItem(VIEW_KEY, v); } catch (e) {} }
    applyViewButtons(); if (canvas) sizeCanvas();
  }
  function applyViewButtons() {
    var vb = $('pgView'); if (vb) { vb.textContent = view === '3d' ? 'View: 3D · switch to 2D' : 'View: 2D · switch to 3D'; vb.setAttribute('data-view', view); }
    show('pgRotL', view === '3d'); show('pgRotR', view === '3d');
  }
  // If the 3D view cannot keep up (about 20 frames a second or less for a few seconds), go back to 2D unless the boy picked 3D himself.
  function watchSpeed(rawDt) {
    if (view !== '3d' || viewPref === '3d' || rawDt <= 0) return;
    fpsAcc += rawDt; fpsN++;
    if (fpsN < 90) return;
    slowRuns = fpsAcc / fpsN > 0.05 ? slowRuns + 1 : 0; fpsAcc = 0; fpsN = 0;
    if (slowRuns >= 2) { autoDown = true; setView('2d', false); toast('Switched to 2D to keep the game smooth. You can switch back with the 2D / 3D button.'); }
  }

  // ---------- rendering ----------
  function setupCanvas() {
    canvas = $('pgCanvas'); ctx = canvas.getContext('2d');
    sizeCanvas();
    if (!ground) ground = buildGround();
  }
  function sizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, view === '3d' ? 1.25 : 1.5);
    var rect = canvas.getBoundingClientRect(); cw = Math.max(320, rect.width); ch = Math.max(240, rect.height);
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    scale = Math.max(22, Math.min(46, cw / 24));
  }
  function startLoop() { if (raf) return; lastT = performance.now(); raf = requestAnimationFrame(frame); }
  function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  function frame(tms) {
    raf = requestAnimationFrame(frame);
    if (!L || !canvas) return;
    var raw = (tms - lastT) / 1000; lastT = tms;
    watchSpeed(raw);
    // A slow computer draws fewer pictures, but he still runs at full speed: a long gap is played in short steps (so he cannot
    // pass through a wall), up to half a second. One capped step here made a boy with a slow 3D view barely move.
    var gap = Math.min(0.5, Math.max(0, raw)), parts = Math.max(1, Math.ceil(gap / 0.05));
    for (var i = 0; i < parts && L; i++) step(gap / parts);
    render(tms / 1000);
    hud(now());
  }

  var U = 32; // pixels per world unit in the pre-drawn ground layer
  function buildGround() {
    U = Math.max(14, Math.min(32, Math.floor(2200 / W)));   // a big map uses a smaller picture so a Chromebook never holds a huge canvas
    var g = document.createElement('canvas'); g.width = Math.round(W * U); g.height = Math.round(H * U * YS);
    var c = g.getContext('2d'), vy = U * YS;
    if (WORLD.paint) {
      c.fillStyle = WORLD.floor; c.fillRect(0, 0, g.width, g.height);
      PAINT.forEach(function (q) {
        c.fillStyle = q.fill;
        if (q.box) c.fillRect(q.x0 * U, q.y0 * vy, (q.x1 - q.x0) * U, (q.y1 - q.y0) * vy); else { c.beginPath(); c.ellipse(q.x * U, q.y * vy, q.rx * U, q.ry * vy, 0, 0, 7); c.fill(); }
      });
      return edgeFence(c, g, vy);
    }
    var grad = c.createLinearGradient(0, 0, 0, g.height); grad.addColorStop(0, '#8fd36a'); grad.addColorStop(1, '#79c455');
    c.fillStyle = grad; c.fillRect(0, 0, g.width, g.height);
    // mown stripes
    for (var i = 0; i < W; i += 4) { c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(i * U, 0, 2 * U, g.height); }
    // deterministic flowers and tufts
    var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var n = 0, flowers = Math.round(260 * SC * SC); n < flowers; n++) {
      var x = rnd() * W * U, y = rnd() * g.height, kind = rnd();
      if (kind < .6) { c.strokeStyle = 'rgba(40,110,40,.35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 3, y - 7); c.moveTo(x, y); c.lineTo(x + 3, y - 7); c.stroke(); }
      else { c.fillStyle = ['#fff', '#ffd84a', '#ff9fc2', '#c9b3ff'][Math.floor(rnd() * 4)]; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill(); c.fillStyle = '#f59e0b'; c.beginPath(); c.arc(x, y, 1.2, 0, 7); c.fill(); }
    }
    // dirt paths: a ring around the middle and a cross
    c.strokeStyle = '#e9d3a1'; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 2.4 * U;
    var pathLines = function () { c.beginPath(); c.moveTo(6 * SC * U, 4 * SC * vy); c.lineTo(48 * SC * U, 4 * SC * vy); c.moveTo(6 * SC * U, 32 * SC * vy); c.lineTo(48 * SC * U, 32 * SC * vy); c.moveTo(27 * SC * U, 4 * SC * vy); c.lineTo(27 * SC * U, 17 * SC * vy); c.stroke(); };
    pathLines();
    c.strokeStyle = '#f1e0b8'; c.lineWidth = 1.4 * U;
    pathLines();
    // sandbox
    var sb = SAND; c.fillStyle = '#c98a4b'; rr(c, (sb.x - sb.w / 2 - .35) * U, (sb.y - sb.d / 2 - .35) * vy, (sb.w + .7) * U, (sb.d + .7) * vy, 14); c.fill();
    c.fillStyle = '#f6dc9a'; rr(c, (sb.x - sb.w / 2) * U, (sb.y - sb.d / 2) * vy, sb.w * U, sb.d * vy, 10); c.fill();
    c.fillStyle = 'rgba(190,150,80,.4)'; for (var q = 0; q < 40; q++) { c.beginPath(); c.arc((sb.x - sb.w / 2 + rnd() * sb.w) * U, (sb.y - sb.d / 2 + rnd() * sb.d) * vy, 2, 0, 7); c.fill(); }
    return edgeFence(c, g, vy);
  }
  // top and side fence (back of the playground)
  function edgeFence(c, g, vy) {
    fenceRow(c, 0, 1.0 * vy, W * U, U, true);
    vFence(c, 0.5 * U, 0, g.height); vFence(c, (W - 0.5) * U, 0, g.height);
    return g;
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function fenceRow(c, x0, y, w, u, rail) {
    var F = WORLD.fence;
    c.fillStyle = F.post; for (var x = x0; x < x0 + w; x += u * 0.95) { c.fillRect(x, y - u * 1.1, u * 0.55, u * 1.1); c.fillStyle = F.dark; c.fillRect(x + u * 0.38, y - u * 1.1, u * 0.17, u * 1.1); c.fillStyle = F.post; }
    c.fillStyle = F.rail; c.fillRect(x0, y - u * 0.8, w, u * 0.16); c.fillRect(x0, y - u * 0.35, w, u * 0.16);
  }
  function vFence(c, x, y0, y1) { c.fillStyle = WORLD.fence.dark; c.fillRect(x - 6, y0, 12, y1 - y0); c.fillStyle = WORLD.fence.post; for (var y = y0; y < y1; y += 22) c.fillRect(x - 8, y, 16, 9); }

  function colorOf(av) { return AVATARS[av] || AVATARS.sprout; }
  function render(time) {
    if (view === '3d') render3d(time); else render2d(time);
    drawSteps(); drawMinimap();
  }
  function safeNow(isIt, ia) { return L.mode === 'reverse' && isIt && now() - ia < HANDOFF.reverse.safeMs; }
  function render2d(time) {
    var t = now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var viewW = cw / scale, viewH = ch / (scale * YS);
    camX = Math.max(viewW / 2, Math.min(W - viewW / 2, L.x)); camY = Math.max(viewH / 2, Math.min(H - viewH / 2, L.y));
    if (viewW >= W) camX = W / 2; if (viewH >= H) camY = H / 2;
    ctx.fillStyle = WORLD.floor; ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(ground, 0, 0, ground.width, ground.height, cw / 2 - camX * scale, ch / 2 - camY * scale * YS, W * scale, H * scale * YS);
    var items = [];
    OBJECTS.forEach(function (o) { if (!o.slow) items.push({ y: o.y + (o.d ? o.d / 2 : o.hide ? 0.35 : 0), o: o }); });
    var self = { id: me.id, x: L.x, y: L.y, d: L.d, v: L.v, a: me.av, n: me.name, it: L.it, tm: L.tm, self: true, safe: safeNow(L.it, L.ia) };
    items.push({ y: L.y, p: self });
    P.forEach(function (p) {
      if (p.id === me.id || p.r !== L.round || !active(p)) return;
      if (!canSee(p)) return;
      items.push({ y: p.ry, p: { id: p.id, x: p.rx, y: p.ry, d: p.d, v: p.v, a: p.a, n: p.n, it: p.it, tm: p.tm, safe: safeNow(p.it, p.ia) } });
    });
    items.sort(function (a, b) { return a.y - b.y; });
    var sx = function (x) { return cw / 2 + (x - camX) * scale; }, sy = function (y) { return ch / 2 + (y - camY) * scale * YS; };
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.o) drawObject(it.o, sx(it.o.x), sy(it.o.y), time); else drawAvatar(it.p, sx(it.p.x), sy(it.p.y), time);
    }
    // front fence along the bottom edge
    var fy = sy(H - 0.4); if (fy < ch + 40) { var gx = cw / 2 - camX * scale; ctx.save(); ctx.translate(gx, 0); fenceRow(ctx, 0, fy + 4, W * scale, scale * 0.9, true); ctx.restore(); }
    if (WORLD.overlay) WORLD.overlay(ctx, cw, ch, time);
    // hiders in a bush get a hint ring for themselves
    if (L.tm === 'h' && stillInBush(L.x, L.y, L.movedAt, t)) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = '700 13px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillText(WORLD.hidden, sx(L.x), sy(L.y) - scale * 2.65); }
    // Manhunt: a soft vignette so the limited view reads clearly
    if (L.mode === 'manhunt' && !L.over) {
      var g = ctx.createRadialGradient(cw / 2, ch / 2, scale * SIGHT[L.tm] * .55, cw / 2, ch / 2, scale * SIGHT[L.tm] * 1.25);
      g.addColorStop(0, 'rgba(20,10,50,0)'); g.addColorStop(1, 'rgba(20,10,50,.34)'); ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    }
    drawArrowToIt(function (wx, wy) { return [sx(wx), sy(wy)]; });
  }
  function drawArrowToIt(pt) {
    if (!IT_MODES[L.mode] || L.it || L.phase === 'count') return;
    var it = null; P.forEach(function (p) { if (p.r === L.round && p.it && active(p)) it = p; });
    if (!it) return;
    var xy = pt(it.rx, it.ry), x = xy[0], y = xy[1];
    if (x > 20 && x < cw - 20 && y > 50 && y < ch - 20) return;
    var cx = Math.max(24, Math.min(cw - 24, x)), cy = Math.max(60, Math.min(ch - 24, y));
    ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 12px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillText('IT', cx, cy + 4);
  }

  // ---------- 3D view (third person) ----------
  // A light canvas projection, no 3D library: the ground, paths and fences are real perspective shapes and the equipment, trees and
  // boys are drawn upright and scaled by distance. The camera follows from behind and above; Q / E (or the round buttons) turn it.
  var CAM = { dist: 8, h: 5.5, pitch: 0.5, near: 0.6 };
  function render3d(time) {
    var c = ctx; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    var fl = ch * 0.72, cp = Math.cos(CAM.pitch), sp = Math.sin(CAM.pitch);
    var fwx = Math.sin(camYaw), fwy = -Math.cos(camYaw), rgx = Math.cos(camYaw), rgy = Math.sin(camYaw);
    var ox = L.x - fwx * CAM.dist, oy = L.y - fwy * CAM.dist, hx = cw / 2, hy = ch / 2;
    // world point -> {a: distance ahead, b: sideways, depth, up}
    var cam = function (x, y, h) { var dx = x - ox, dy = y - oy, z = (h || 0) - CAM.h, a = dx * fwx + dy * fwy; return { b: dx * rgx + dy * rgy, depth: a * cp - z * sp, up: a * sp + z * cp }; };
    var scr = function (q) { return [hx + q.b * fl / q.depth, hy - q.up * fl / q.depth]; };
    // a flat or upright polygon of world points [x, y, height], cut at the camera so nothing behind it is drawn
    var poly = function (pts, fill, line) {
      var q = [], i, a, b, out = [];
      for (i = 0; i < pts.length; i++) q.push(cam(pts[i][0], pts[i][1], pts[i][2]));
      for (i = 0; i < q.length; i++) {
        a = q[i]; b = q[(i + 1) % q.length];
        var ain = a.depth >= CAM.near, bin = b.depth >= CAM.near;
        if (ain) out.push(a);
        if (ain !== bin) { var t = (CAM.near - a.depth) / (b.depth - a.depth); out.push({ b: a.b + (b.b - a.b) * t, up: a.up + (b.up - a.up) * t, depth: CAM.near }); }
      }
      if (out.length < 3) return;
      c.beginPath();
      for (i = 0; i < out.length; i++) { var p = scr(out[i]); if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }
      c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.strokeStyle = line; c.lineWidth = 1; c.stroke(); }
    };
    var rect = function (x0, y0, x1, y1, fill) { poly([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], fill); };
    var band = function (x0, y0, x1, y1, hw, fill) { if (x0 === x1) rect(x0 - hw, y0, x0 + hw, y1, fill); else rect(x0, y0 - hw, x1, y0 + hw, fill); };
    // sky, the grass outside the fence, then the playground itself
    var horizon = hy - fl * Math.tan(CAM.pitch);
    var sky = c.createLinearGradient(0, 0, 0, Math.max(1, horizon)); sky.addColorStop(0, WORLD.sky ? WORLD.sky[0] : '#7cc4f4'); sky.addColorStop(1, WORLD.sky ? WORLD.sky[1] : '#e3f4ff');
    c.fillStyle = sky; c.fillRect(0, 0, cw, ch);
    // things far away (stars, pyramids, houses): at(angle) = where that direction is on this screen, or null when it is not in view
    if (WORLD.horizon && horizon > 4) WORLD.horizon({ c: c, y: horizon, u: fl, time: time, at: function (a) {
      var da = Math.atan2(Math.sin(a - camYaw), Math.cos(a - camYaw)); if (Math.abs(da) > 1.2) return null;
      var px = hx + Math.tan(da) * fl; return px < -fl * 0.3 || px > cw + fl * 0.3 ? null : px;
    } });
    c.fillStyle = WORLD.out || '#6aae49'; c.fillRect(0, Math.max(0, horizon), cw, ch);
    rect(0, 0, W, H, WORLD.paint ? WORLD.floor : '#8fd36a');
    if (WORLD.paint) PAINT.forEach(function (q) {
      if (q.box) { rect(q.x0, q.y0, q.x1, q.y1, q.fill); return; }
      var m = cam(q.x, q.y, 0), big = Math.max(q.rx, q.ry); if (m.depth < -big || m.depth > (big < 0.4 ? 20 : 48) || Math.abs(m.b) > Math.max(1, m.depth) * cw / fl * 0.6 + big + 2) return;
      var pts = [], k = big < 0.4 ? 6 : 16; for (var a = 0; a < k; a++) pts.push([q.x + Math.cos(a / k * Math.PI * 2) * q.rx, q.y + Math.sin(a / k * Math.PI * 2) * q.ry, 0]);
      poly(pts, q.fill);
    });
    else ground3d();
    function ground3d() {
    for (var i = 0; i < W; i += 4) rect(i, 0, i + 2, H, 'rgba(255,255,255,.07)');
    band(6 * SC, 4 * SC, 48 * SC, 4 * SC, 1.4, '#e9d3a1'); band(6 * SC, 32 * SC, 48 * SC, 32 * SC, 1.4, '#e9d3a1'); band(27 * SC, 4 * SC, 27 * SC, 17 * SC, 1.4, '#e9d3a1');
    band(6 * SC, 4 * SC, 48 * SC, 4 * SC, 0.8, '#f1e0b8'); band(6 * SC, 32 * SC, 48 * SC, 32 * SC, 0.8, '#f1e0b8'); band(27 * SC, 4 * SC, 27 * SC, 17 * SC, 0.8, '#f1e0b8');
    if (SAND) { rect(SAND.x - SAND.w / 2 - 0.35, SAND.y - SAND.d / 2 - 0.35, SAND.x + SAND.w / 2 + 0.35, SAND.y + SAND.d / 2 + 0.35, '#c98a4b'); rect(SAND.x - SAND.w / 2, SAND.y - SAND.d / 2, SAND.x + SAND.w / 2, SAND.y + SAND.d / 2, '#f6dc9a'); }
    }
    // everything that stands up, drawn far to near
    var items = [], wall = function (x0, y0, x1, y1, hgt) {
      var m = cam((x0 + x1) / 2, (y0 + y1) / 2, 0); if (m.depth < 0.1 || m.depth > 90) return;
      items.push({ depth: m.depth, wall: [x0, y0, x1, y1, hgt] });
    };
    var seg = 7, k;
    for (k = 0; k < W; k += seg) { wall(k, 0.4, Math.min(W, k + seg), 0.4, 1.3); wall(k, H - 0.3, Math.min(W, k + seg), H - 0.3, 1.3); }
    for (k = 0; k < H; k += seg) { wall(0.4, k, 0.4, Math.min(H, k + seg), 1.3); wall(W - 0.4, k, W - 0.4, Math.min(H, k + seg), 1.3); }
    OBJECTS.forEach(function (o) {
      if (o.slow) return;
      if (o.k === 'fence') { if (o.w > o.d) wall(o.x - o.w / 2, o.y, o.x + o.w / 2, o.y, 1.15); else wall(o.x, o.y - o.d / 2, o.x, o.y + o.d / 2, 1.15); return; }
      var q = cam(o.x, o.y, 0); if (q.depth < 0.8 || q.depth > 75) return;
      var sx = hx + q.b * fl / q.depth; if (sx < -fl * 0.9 / q.depth * 6 - 60 || sx > cw + fl * 0.9 / q.depth * 6 + 60) return;
      items.push({ depth: q.depth, o: o, q: q });
    });
    var relDir = function (d) { var dx = Math.cos(d), dy = Math.sin(d); return Math.atan2(-(dx * fwx + dy * fwy), dx * rgx + dy * rgy); };
    var addBoy = function (p) {
      var q = cam(p.x, p.y, 0); if (q.depth < 0.8) return;
      items.push({ depth: q.depth, p: p, q: q });
    };
    addBoy({ id: me.id, x: L.x, y: L.y, d: L.d, v: L.v, a: me.av, n: me.name, it: L.it, tm: L.tm, self: true, safe: safeNow(L.it, L.ia) });
    P.forEach(function (p) {
      if (p.id === me.id || p.r !== L.round || !active(p)) return;
      if (!canSee(p)) return;
      addBoy({ id: p.id, x: p.rx, y: p.ry, d: p.d, v: p.v, a: p.a, n: p.n, it: p.it, tm: p.tm, safe: safeNow(p.it, p.ia) });
    });
    items.sort(function (a, b) { return b.depth - a.depth; });
    var saved = scale;
    for (var n = 0; n < items.length; n++) {
      var it = items[n];
      if (it.wall) {
        var w = it.wall, hg = w[4];
        poly([[w[0], w[1], 0], [w[2], w[3], 0], [w[2], w[3], hg], [w[0], w[1], hg]], WORLD.fence.post, WORLD.fence.edge);
        poly([[w[0], w[1], hg * 0.3], [w[2], w[3], hg * 0.3], [w[2], w[3], hg * 0.45], [w[0], w[1], hg * 0.45]], WORLD.fence.rail);
        poly([[w[0], w[1], hg * 0.72], [w[2], w[3], hg * 0.72], [w[2], w[3], hg * 0.87], [w[0], w[1], hg * 0.87]], WORLD.fence.rail);
        continue;
      }
      var xy = scr(it.q); scale = Math.max(4, fl / it.q.depth);
      if (it.o) drawObject(it.o, xy[0], xy[1], time);
      else { var bp = it.p; bp.d = relDir(bp.d); drawAvatar(bp, xy[0], xy[1], time); }
    }
    scale = saved;
    if (WORLD.overlay) WORLD.overlay(c, cw, ch, time);
    drawArrowToIt(function (wx, wy) {
      var q = cam(wx, wy, 0);
      if (q.depth < CAM.near) return [hx + (q.b >= 0 ? 1 : -1) * cw, ch + 120];
      var p = scr(q); return [p[0], p[1]];
    });
    // Manhunt: the same soft vignette as in 2D
    if (L.mode === 'manhunt' && !L.over) {
      var g = c.createRadialGradient(hx, hy, ch * 0.28, hx, hy, ch * 0.75); g.addColorStop(0, 'rgba(20,10,50,0)'); g.addColorStop(1, 'rgba(20,10,50,.34)'); c.fillStyle = g; c.fillRect(0, 0, cw, ch);
    }
  }
  // Steps he hears from a runner he cannot see: a footprint on that side of the screen, bigger as the runner gets closer.
  function drawSteps() {
    var list = heardSteps().filter(function (s) { return !s.seen; }); if (!list.length) return;
    var c = ctx, R = Math.min(cw, ch) * 0.3;
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.textAlign = 'center'; c.textBaseline = 'middle';
    list.forEach(function (s) {
      var a = stepAngle(s), x = cw / 2 + Math.cos(a) * R * 1.35, y = ch / 2 + Math.sin(a) * R, r = 15 + 13 * s.near;
      c.globalAlpha = 0.75 + 0.25 * s.near;
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.lineWidth = 3; c.strokeStyle = s.tm === 's' ? '#dc2626' : '#16a34a'; c.stroke();
      c.fillStyle = '#1e293b'; c.font = Math.round(r * 1.1) + 'px system-ui,sans-serif'; c.fillText('👣', x, y + 1);
    });
    c.restore();
  }
  // A small map in the corner: where you are, where IT is, and the equipment. Needed now that the playground is bigger.
  // Manhunt: only you and the equipment, for both sides; the hiders' spots flash on the seekers' map in the last 30 seconds.
  function drawMinimap() {
    var mw = Math.max(90, Math.min(150, cw * 0.2)), mh = mw * H / W, x0 = 8, y0 = ch - mh - 26, k = mw / W, c = ctx;
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = 0.9; c.fillStyle = WORLD.mini; c.fillRect(x0, y0, mw, mh); c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.5; c.strokeRect(x0, y0, mw, mh);
    c.fillStyle = 'rgba(255,255,255,.35)';
    SOLIDS.forEach(function (sd) { if (!sd.c) c.fillRect(x0 + (sd.x - sd.w / 2) * k, y0 + (sd.y - sd.d / 2) * k, Math.max(1.5, sd.w * k), Math.max(1.5, sd.d * k)); });
    var flash = L.tm === 's' && hidersFlash(now());
    var dot = function (x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x0 + x * k, y0 + y * k, r, 0, 7); c.fill(); };
    P.forEach(function (p) {
      if (p.id === me.id || p.r !== L.round || !active(p)) return;
      if (L.mode === 'manhunt') { if (flash && p.tm === 'h') dot(p.rx, p.ry, 5, '#facc15'); return; }
      dot(p.rx, p.ry, p.it ? 4.2 : 2.6, p.it ? '#ef4444' : p.tm === 's' ? '#8b5cf6' : '#fde68a');
    });
    dot(L.x, L.y, 3.6, L.it ? '#ef4444' : '#ffffff'); c.strokeStyle = '#1e293b'; c.lineWidth = 1; c.beginPath(); c.arc(x0 + L.x * k, y0 + L.y * k, 3.6, 0, 7); c.stroke();
    c.restore();
  }

  // A bush shakes while a boy he can see (or he himself) moves in it.
  function bushShakes(o) {
    if (L.mode !== 'manhunt' || !o.hide) return false;
    var t = now(), hit = function (x, y, movedAt) { return t - (movedAt || 0) < STILL_MS && dist(x, y, o.x, o.y) < o.r; };
    if (hit(L.x, L.y, L.movedAt)) return true;
    var any = false; P.forEach(function (p) { if (!any && inRound(p) && hit(p.rx, p.ry, p.movedAt) && canSee(p)) any = true; });
    return any;
  }
  function drawObject(o, x, y, time) {
    if (bushShakes(o)) x += Math.sin(time * 38) * scale * 0.09;
    var u = scale, v = scale * YS, c = ctx;
    var shadow = function (w, h) { c.fillStyle = 'rgba(30,60,20,.22)'; c.beginPath(); c.ellipse(x + u * 0.25, y + v * 0.15, w, h, 0, 0, 7); c.fill(); };
    var own = WORLD.draw && WORLD.draw[o.k];
    if (own) {
      own({ c: c, o: o, x: x, y: y, u: u, v: v, w: (o.w || 0) * u, dp: (o.d || 0) * v, f: y + (o.d || 0) * v / 2, time: time, shadow: shadow });
    } else if (o.k === 'tree') {
      shadow(u * 1.5, v * 0.9);
      c.fillStyle = '#8a5a2f'; c.fillRect(x - u * 0.28, y - u * 1.5, u * 0.56, u * 1.5 + v * 0.3);
      c.fillStyle = '#5a3a1c'; c.fillRect(x + u * 0.05, y - u * 1.5, u * 0.23, u * 1.5 + v * 0.3);
      var cy = y - u * 2.7; c.fillStyle = '#2f8f3c'; blob(c, x, cy + u * .25, u * 1.9, u * 1.45); c.fillStyle = '#3aa648'; blob(c, x - u * .55, cy - u * .1, u * 1.15, u * 1.0); blob(c, x + u * .6, cy - u * .05, u * 1.1, u * .95); c.fillStyle = '#4cbb59'; blob(c, x - u * .1, cy - u * .55, u * 1.1, u * .9);
    } else if (o.k === 'bush') {
      c.fillStyle = 'rgba(30,60,20,.2)'; c.beginPath(); c.ellipse(x, y + v * .35, o.r * u * 1.05, o.r * v * .8, 0, 0, 7); c.fill();
      c.fillStyle = '#2f8a43'; blob(c, x, y - u * .2, o.r * u * 1.05, o.r * u * .85);
      c.fillStyle = '#3fa857'; blob(c, x - o.r * u * .5, y - u * .35, o.r * u * .65, o.r * u * .6); blob(c, x + o.r * u * .5, y - u * .3, o.r * u * .6, o.r * u * .55);
      c.fillStyle = '#58c26c'; blob(c, x, y - u * .65, o.r * u * .6, o.r * u * .5);
      c.fillStyle = '#e11d48'; [[-.5, -.2], [.4, -.5], [.55, -.05], [-.1, -.7]].forEach(function (q) { c.beginPath(); c.arc(x + q[0] * o.r * u, y + q[1] * o.r * u, u * .09, 0, 7); c.fill(); });
    } else if (o.k === 'rock') {
      c.fillStyle = '#9aa3ad'; blob(c, x, y - u * .2, o.r * u * 1.2, o.r * u * .9); c.fillStyle = '#b8c0c9'; blob(c, x - u * .12, y - u * .35, o.r * u * .7, o.r * u * .5);
    } else if (o.k === 'slide') {
      var w = o.w * u, d = o.d * v; shadow(w * .6, d * .7);
      c.fillStyle = '#cfd6df'; c.fillRect(x - w / 2, y - u * 2.2, u * .18, u * 2.2); c.fillRect(x - w / 2 + u * .9, y - u * 2.2, u * .18, u * 2.2);
      c.fillStyle = '#ef4444'; c.fillRect(x - w / 2 - u * .1, y - u * 2.4, u * 1.4, u * .22);
      c.fillStyle = '#facc15'; c.beginPath(); c.moveTo(x - w / 2 + u * 1.2, y - u * 2.2); c.lineTo(x + w / 2, y - u * .2); c.lineTo(x + w / 2, y + d * .35); c.lineTo(x - w / 2 + u * 1.2, y - u * 1.9); c.closePath(); c.fill();
      c.strokeStyle = '#f59e0b'; c.lineWidth = 3; c.beginPath(); c.moveTo(x - w / 2 + u * 1.2, y - u * 2.2); c.lineTo(x + w / 2, y - u * .2); c.stroke();
      c.strokeStyle = '#94a3b8'; c.lineWidth = 3; for (var r = 0; r < 4; r++) { c.beginPath(); c.moveTo(x - w / 2, y - u * (.4 + r * .5)); c.lineTo(x - w / 2 + u * .9, y - u * (.4 + r * .5)); c.stroke(); }
    } else if (o.k === 'swing') {
      var sw = o.w * u / 2; shadow(sw * 1.1, v * .6);
      c.strokeStyle = '#3b82f6'; c.lineWidth = 5; c.lineCap = 'round';
      [-sw, sw].forEach(function (px) { c.beginPath(); c.moveTo(x + px - u * .4, y + v * .2); c.lineTo(x + px, y - u * 2.6); c.lineTo(x + px + u * .4, y + v * .2); c.stroke(); });
      c.beginPath(); c.moveTo(x - sw, y - u * 2.6); c.lineTo(x + sw, y - u * 2.6); c.stroke();
      [-sw * .45, sw * .45].forEach(function (px, i) {
        var a = Math.sin(time * 1.6 + i * 1.7) * .22, bx = x + px + Math.sin(a) * u * 1.7, by = y - u * 2.6 + Math.cos(a) * u * 1.7;
        c.strokeStyle = '#64748b'; c.lineWidth = 2; c.beginPath(); c.moveTo(x + px - u * .22, y - u * 2.6); c.lineTo(bx - u * .22, by); c.moveTo(x + px + u * .22, y - u * 2.6); c.lineTo(bx + u * .22, by); c.stroke();
        c.fillStyle = i ? '#f59e0b' : '#ef4444'; c.fillRect(bx - u * .32, by, u * .64, u * .14);
      });
    } else if (o.k === 'frame') {
      var fw = o.w * u, fd = o.d * v, ht = u * 2.3; shadow(fw * .6, fd * .6);
      c.fillStyle = '#e2e8f0'; c.fillRect(x - fw / 2, y + fd / 2 - ht, fw, ht);
      c.fillStyle = '#3b82f6'; c.fillRect(x - fw / 2, y + fd / 2 - ht, fw, u * .2);
      c.strokeStyle = '#ef4444'; c.lineWidth = 4;
      for (var gx = 0; gx <= 4; gx++) { c.beginPath(); c.moveTo(x - fw / 2 + gx * fw / 4, y + fd / 2); c.lineTo(x - fw / 2 + gx * fw / 4, y + fd / 2 - ht); c.stroke(); }
      for (var gy = 1; gy <= 3; gy++) { c.beginPath(); c.moveTo(x - fw / 2, y + fd / 2 - gy * ht / 4); c.lineTo(x + fw / 2, y + fd / 2 - gy * ht / 4); c.stroke(); }
      c.fillStyle = '#facc15'; c.fillRect(x - fw / 2, y + fd / 2 - ht - u * .55, fw, u * .55);
      c.fillStyle = '#16a34a'; c.fillRect(x - fw / 2, y - fd / 2 - u * .1, fw, u * .15);
    } else if (o.k === 'house') {
      var hw = o.w * u, hd = o.d * v, hh = u * 2.2; shadow(hw * .6, hd * .6);
      c.fillStyle = '#f59e8b'; c.fillRect(x - hw / 2, y + hd / 2 - hh, hw, hh);
      c.fillStyle = '#e07b67'; c.fillRect(x - hw / 2, y + hd / 2 - hh, hw, u * .2);
      c.fillStyle = '#7c4a2d'; c.fillRect(x - u * .55, y + hd / 2 - u * 1.4, u * 1.1, u * 1.4);
      c.fillStyle = '#bae6fd'; c.fillRect(x - hw / 2 + u * .45, y + hd / 2 - hh + u * .6, u * .85, u * .7); c.fillRect(x + hw / 2 - u * 1.3, y + hd / 2 - hh + u * .6, u * .85, u * .7);
      c.fillStyle = '#b91c1c'; c.beginPath(); c.moveTo(x - hw / 2 - u * .35, y + hd / 2 - hh + u * .1); c.lineTo(x, y + hd / 2 - hh - u * 1.3); c.lineTo(x + hw / 2 + u * .35, y + hd / 2 - hh + u * .1); c.closePath(); c.fill();
      c.fillStyle = '#dc2626'; c.beginPath(); c.moveTo(x - hw / 2 - u * .35, y + hd / 2 - hh + u * .1); c.lineTo(x, y + hd / 2 - hh - u * 1.3); c.lineTo(x, y + hd / 2 - hh + u * .1); c.closePath(); c.fill();
    } else if (o.k === 'seesaw') {
      var ss = o.w * u / 2; shadow(ss, v * .5); c.fillStyle = '#64748b'; c.beginPath(); c.moveTo(x - u * .35, y + v * .25); c.lineTo(x, y - u * .6); c.lineTo(x + u * .35, y + v * .25); c.fill();
      var tilt = Math.sin(time * 1.3) * .22; c.strokeStyle = '#f97316'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - ss, y - u * .6 + tilt * ss * .6); c.lineTo(x + ss, y - u * .6 - tilt * ss * .6); c.stroke();
    } else if (o.k === 'fence') {
      if (o.w > o.d) { var fw2 = o.w * u; c.save(); fenceRow(c, x - fw2 / 2, y + v * .2, fw2, u * .9, true); c.restore(); }
      else { var fh = o.d * v; c.fillStyle = 'rgba(30,60,20,.2)'; c.fillRect(x - u * .1, y - fh / 2, u * .5, fh); for (var yy = y - fh / 2; yy < y + fh / 2; yy += u * .75) { c.fillStyle = WORLD.fence.post; c.fillRect(x - u * .22, yy - u * .9, u * .44, u * .95); c.fillStyle = WORLD.fence.rail; c.fillRect(x - u * .22, yy - u * .55, u * .44, u * .12); } }
    }
  }
  function blob(c, x, y, rx, ry) { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 7); c.fill(); }

  function drawAvatar(p, x, y, time) {
    var cfg = colorOf(p.a), u = scale, c = ctx, bob = p.v ? Math.abs(Math.sin(time * 13)) * u * .12 : 0, sway = p.v ? Math.sin(time * 13) : 0;
    var bw = cfg.shape === 'squat' ? .5 : cfg.shape === 'tall' ? .4 : .45, bh = cfg.shape === 'squat' ? .85 : cfg.shape === 'tall' ? 1.25 : 1.05;
    var body = hex(cfg.body), acc = hex(cfg.accent), hidden = p.self && L.tm === 'h' && stillInBush(p.x, p.y, L.movedAt, now()), alpha = hidden ? .5 : 1;
    c.globalAlpha = alpha;
    // ring: IT is red, seekers purple, you get a white ring
    var ring = p.it ? (p.safe ? '#fbbf24' : '#ef4444') : p.tm === 's' ? '#8b5cf6' : (p.self ? '#ffffff' : null);
    c.fillStyle = 'rgba(30,60,20,.28)'; c.beginPath(); c.ellipse(x, y, u * .55, u * .55 * YS, 0, 0, 7); c.fill();
    if (ring) { c.strokeStyle = ring; c.lineWidth = p.it ? 4 : 3; c.globalAlpha = (p.it ? .65 + .35 * Math.sin(time * 6) : .7) * alpha; c.beginPath(); c.ellipse(x, y, u * .72, u * .72 * YS, 0, 0, 7); c.stroke(); c.globalAlpha = alpha; }
    var top = y - u * (.3 + bh) - bob;
    // legs and feet
    c.fillStyle = acc; blob(c, x - u * .17 + sway * u * .06, y - u * .08, u * .15, u * .11); blob(c, x + u * .17 - sway * u * .06, y - u * .08, u * .15, u * .11);
    // arms
    c.fillStyle = body; blob(c, x - u * (bw + .06), y - u * (.3 + bh * .45) - bob + sway * u * .06, u * .1, u * .2); blob(c, x + u * (bw + .06), y - u * (.3 + bh * .45) - bob - sway * u * .06, u * .1, u * .2);
    // features behind the body
    c.fillStyle = body;
    if (cfg.feature === 'ears') { blob(c, x - u * bw * .85, top + u * .1, u * .16, u * .26); blob(c, x + u * bw * .85, top + u * .1, u * .16, u * .26); }
    c.fillStyle = acc; c.strokeStyle = acc; c.lineWidth = 3;
    if (cfg.feature === 'horns') { tri(c, x - u * .24, top + u * .12, u * .09, u * .3); tri(c, x + u * .24, top + u * .12, u * .09, u * .3); }
    if (cfg.feature === 'onehorn') tri(c, x, top + u * .08, u * .1, u * .34);
    if (cfg.feature === 'antennae') { [-1, 1].forEach(function (sd) { c.beginPath(); c.moveTo(x + sd * u * .12, top + u * .1); c.lineTo(x + sd * u * .22, top - u * .26); c.stroke(); c.beginPath(); c.arc(x + sd * u * .22, top - u * .3, u * .07, 0, 7); c.fill(); }); }
    // body
    var g = c.createLinearGradient(0, top, 0, y - u * .2); g.addColorStop(0, lighten(body)); g.addColorStop(1, body);
    c.fillStyle = g; c.beginPath(); c.ellipse(x, (top + y - u * .15) / 2 - bob * .3, u * bw, (y - u * .15 - top) / 2, 0, 0, 7); c.fill();
    c.fillStyle = 'rgba(0,0,0,.08)'; c.beginPath(); c.ellipse(x, y - u * .3, u * bw * .9, u * .14, 0, 0, Math.PI); c.fill();
    // face: looks toward the direction of travel; seen from behind when walking up the screen
    var fx = Math.cos(p.d), fy = Math.sin(p.d), back = fy < -.6;
    if (!back) {
      var ey = top + (y - top) * .32, ox = fx * u * .1;
      var eyes = cfg.eyes === 1 ? [0] : [-.17, .17];
      eyes.forEach(function (ex) {
        c.fillStyle = '#fff'; blob(c, x + ex * u + ox, ey, u * (cfg.eyes === 1 ? .15 : .12), u * (cfg.eyes === 1 ? .17 : .14));
        c.fillStyle = '#27323a'; blob(c, x + ex * u + ox + fx * u * .045, ey + Math.max(0, fy) * u * .04, u * .055, u * .065);
      });
      c.strokeStyle = '#27323a'; c.lineWidth = 2; c.beginPath(); c.arc(x + ox, ey + u * .2, u * .1, .15, Math.PI - .15); c.stroke();
    }
    c.globalAlpha = 1;
    // name and status tag
    c.font = '800 ' + Math.round(Math.max(11, u * .4)) + 'px system-ui,sans-serif'; c.textAlign = 'center';
    var label = p.n.length > 12 ? p.n.slice(0, 11) + '…' : p.n, ty = top - u * (cfg.feature === 'antennae' ? .55 : .35);
    c.lineWidth = 4; c.strokeStyle = 'rgba(20,40,10,.7)'; c.strokeText(label, x, ty); c.fillStyle = p.self ? '#fde68a' : '#fff'; c.fillText(label, x, ty);
    if (p.it) { var itw = p.safe ? 1.5 : .8; c.fillStyle = p.safe ? '#d97706' : '#dc2626'; rr(c, x - u * itw / 2, ty - u * .95, u * itw, u * .42, 8); c.fill(); c.fillStyle = '#fff'; c.font = '900 ' + Math.round(u * (p.safe ? .26 : .32)) + 'px system-ui,sans-serif'; c.fillText(p.safe ? 'IT · SAFE' : 'IT', x, ty - u * .62); }
    else if (p.tm === 's') { c.fillStyle = '#7c3aed'; rr(c, x - u * .62, ty - u * .95, u * 1.24, u * .42, 8); c.fill(); c.fillStyle = '#fff'; c.font = '900 ' + Math.round(u * .26) + 'px system-ui,sans-serif'; c.fillText('SEEKER', x, ty - u * .65); }
  }
  function tri(c, x, y, w, h) { c.beginPath(); c.moveTo(x - w, y); c.lineTo(x, y - h); c.lineTo(x + w, y); c.closePath(); c.fill(); }
  function lighten(h6) { var n = parseInt(h6.slice(1), 16), r = Math.min(255, (n >> 16) + 38), g = Math.min(255, ((n >> 8) & 255) + 38), b = Math.min(255, (n & 255) + 38); return 'rgb(' + r + ',' + g + ',' + b + ')'; }

  syncPause();
  start();
})();
