/* Playground Games: Regular Tag and Manhunt for the Multiplayer Arcade.
 *
 * No server is involved in play. Each player runs their own avatar and writes only their own small node under
 * multiplayerCenter/.../games/{tag|manhunt}/rooms/{code}/players/{id}; the host writes the room itself (start, roles).
 * Tags are decided by the player who gets tagged (their screen sees IT touch them), so nobody ever writes another
 * player's data. The lobby/online list lives in games/playground/rooms/hub/players/{id}.
 */
(function () {
  'use strict';
  // ---------- constants ----------
  var ROUND_MS = 180000, COUNTDOWN_MS = 3500, MAX_PLAYERS = 12, MIN_PLAYERS = 2;
  var MODES = {
    tag: { name: 'Regular Tag', icon: '🏷️', hideMs: 3000 },
    manhunt: { name: 'Manhunt', icon: '🔍', hideMs: 15000 }
  };
  var W = 54, H = 36, PR = 0.45, SPEED = 6.2, YS = 0.78, TAG_DIST = 1.05, SIGHT = 8, CLOSE_SIGHT = 1.9;
  var AV_KEY = 'classGalleryExplorerAvatarV1';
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

  // ---------- the playground ----------
  // kind: tree, bush, slide, swing, frame, house, sand, seesaw, rock, fence. solid = [circle|rect]; los = blocks sight.
  var OBJECTS = [
    { k: 'slide', x: 12, y: 9, w: 4.4, d: 2.4, solid: 'rect', los: true },
    { k: 'slide', x: 42, y: 27, w: 4.4, d: 2.4, solid: 'rect', los: true },
    { k: 'swing', x: 27, y: 7.5, w: 5.2, d: 0.7, solid: 'posts' },
    { k: 'frame', x: 10, y: 27, w: 5, d: 4, solid: 'rect', los: true },
    { k: 'frame', x: 45, y: 10, w: 4, d: 4, solid: 'rect', los: true },
    { k: 'house', x: 27, y: 20.5, w: 5.2, d: 3.4, solid: 'rect', los: true },
    { k: 'sand', x: 27, y: 29.5, w: 9, d: 5 },
    { k: 'seesaw', x: 37, y: 24, w: 5, d: 0.9, solid: 'rect' },
    { k: 'fence', x: 40.5, y: 18, w: 0.4, d: 6, solid: 'rect', los: true },
    { k: 'fence', x: 7, y: 21.5, w: 6, d: 0.4, solid: 'rect', los: true },
    { k: 'fence', x: 19, y: 33, w: 6, d: 0.4, solid: 'rect', los: true }
  ];
  [[5, 6], [6, 18], [5, 31], [20, 20], [34, 17], [50, 5], [51, 20], [48, 32], [17, 31], [35, 5], [15, 15], [32, 13], [22, 5], [44, 18.5]]
    .forEach(function (p) { OBJECTS.push({ k: 'tree', x: p[0], y: p[1], r: 0.75, solid: 'circle', los: true }); });
  [[9, 15], [19, 25], [23, 33], [33, 25], [47, 16], [16, 4], [40, 5], [22, 12], [31, 12], [52, 28], [3, 25], [38, 31], [12, 20], [28, 14], [47, 24]]
    .forEach(function (p) { OBJECTS.push({ k: 'bush', x: p[0], y: p[1], r: 1.35 }); });
  [[6, 12], [44, 22], [24, 26]].forEach(function (p) { OBJECTS.push({ k: 'rock', x: p[0], y: p[1], r: 0.55, solid: 'circle' }); });
  var SOLIDS = [], BUSHES = [], SAND = null;
  OBJECTS.forEach(function (o) {
    if (o.k === 'bush') BUSHES.push(o);
    if (o.k === 'sand') SAND = o;
    if (o.solid === 'circle') SOLIDS.push({ c: true, x: o.x, y: o.y, r: o.r, los: !!o.los });
    else if (o.solid === 'rect') SOLIDS.push({ c: false, x: o.x, y: o.y, w: o.w, d: o.d, los: !!o.los });
    else if (o.solid === 'posts') {
      SOLIDS.push({ c: true, x: o.x - o.w / 2, y: o.y, r: 0.4, los: false }, { c: true, x: o.x + o.w / 2, y: o.y, r: 0.4, los: false });
    }
  });

  // ---------- state ----------
  var params = new URLSearchParams(location.search);
  var pickedMode = params.get('game') === 'manhunt' ? 'manhunt' : 'tag';
  var $ = function (id) { return document.getElementById(id); };
  var db = null, classInfo = null, base = '', offset = 0, locked = false, teacherLocked = false, gateLocked = false, hubRef = null, myHub = null, hubTimer = null;
  var hostId = '', roomTimer = null, lastHud = 0;
  var hubPlayers = {}, me = { id: '', name: 'Student', av: 'sprout', teacher: false };
  var roomRef = null, ownRef = null, roomCode = '', roomMode = '', S = '', M = {}, listeners = [], P = new Map(), invited = {};
  var L = null;           // the local view of the current round
  var keys = { up: 0, down: 0, left: 0, right: 0 };
  var raf = 0, lastT = 0, canvas = null, ctx = null, ground = null, camX = 0, camY = 0, scale = 30, dpr = 1, cw = 0, ch = 0;
  var lastWrite = 0, lastHeartbeat = 0, lastFix = 0, lastResultDraw = 0, resultKey = '';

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

  // ---------- locks: the teacher's "games locked" switch AND the site / class lock (game-gate.js) ----------
  // Tag and Manhunt run in the browsers with no server in between, so nothing else would ever stop them: when either lock
  // is on, the student is taken out of his room and off the online list, and the page shows the "locked" message.
  function applyLock() {
    var was = locked;
    locked = (teacherLocked || gateLocked) && !me.teacher;
    show('pgLocked', locked);
    if (locked) {
      leaveRoom(true);
      if (myHub) myHub.remove().catch(function () {});
      show('pgLobby', false); show('pgRoom', false); show('pgGame', false);
    } else if (was && hubRef) { publishHub(); if (!roomRef) show('pgLobby', true); }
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
      myHub = hubRef.child('players/' + me.id);
      myHub.onDisconnect().remove();
      publishHub();
      hubTimer = setInterval(publishHub, 10000);
      hubRef.child('players').on('value', function (s) { hubPlayers = s.val() || {}; drawLobby(); if (roomRef) drawRoom(); });
      if (!locked) show('pgLobby', true);
    });
    document.querySelectorAll('.pg-mode').forEach(function (b) {
      b.addEventListener('click', function () { pickMode(b.getAttribute('data-mode')); });
    });
    pickMode(pickedMode);
    $('pgCreate').addEventListener('click', createRoom);
    $('pgStart').addEventListener('click', hostStart);
    $('pgLeave').addEventListener('click', function () { leaveRoom(false); });
    bindInput();
    window.addEventListener('pagehide', function () { leaveRoom(true); if (myHub) myHub.remove(); });
  }
  function pickMode(m) {
    pickedMode = m;
    document.querySelectorAll('.pg-mode').forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-mode') === m ? 'true' : 'false'); });
  }
  function publishHub() {
    if (!myHub || locked) return;
    var gm = null;
    if (roomRef && M && roomMode && ownerOfRoom()) {
      gm = { c: roomCode, m: roomMode, s: S === 'lobby' ? 'lobby' : 'playing', k: countPlayers(), i: invited };
    }
    myHub.set({ n: me.name, a: me.av, ts: TS(), rm: roomCode || '', gm: gm }).catch(function () {});
  }
  function ownerOfRoom() { return roomRef && hostId === me.id; }
  function countPlayers() { var n = 0; P.forEach(function (p) { if (active(p)) n++; }); return n; }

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
      if (g && (g.s === 'lobby' || g.s === 'playing') && MODES[g.m] && (g.k || 1) < MAX_PLAYERS && !roomRef) {
        any = true;
        var inv = g.i && g.i[me.id], card = text('div', 'pg-room' + (inv ? ' invited' : ''));
        var going = g.s === 'playing';
        var info = text('div'); info.append(text('b', '', (inv ? '⭐ ' + (p.n || 'A classmate') + ' invited you!' : (p.n || 'A classmate') + (going ? ' is playing — jump in!' : ' is starting a game'))), text('small', '', MODES[g.m].icon + ' ' + MODES[g.m].name + ' · ' + (g.k || 1) + ' player' + ((g.k || 1) === 1 ? '' : 's') + (going ? ' · game on' : '')));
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
    if (locked) return;
    $('pgCreate').disabled = true;
    var mode = pickedMode, code = randomCode(), ref = db.ref(base + '/' + mode + '/rooms/' + code);
    ref.once('value').then(function (s) {
      if (s.exists()) throw new Error('retry');
      return ref.set({ host: me.id, hostName: me.name, state: 'lobby', createdAt: TS(), m: { mode: mode, round: 0 } });
    }).then(function () { invited = {}; enterRoom(mode, code, true); })
      .catch(function (e) { notice(e && e.message === 'retry' ? 'Please try again.' : 'Could not start a game right now. Check that the Arcade is open for your class.', true); })
      .then(function () { $('pgCreate').disabled = false; });
  }
  function joinRoom(mode, code) {
    if (locked) return;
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
    roomMode = mode; roomCode = code; roomRef = db.ref(base + '/' + mode + '/rooms/' + code);
    P = new Map(); S = ''; M = {}; L = null; hostId = isHost ? me.id : '';
    clearTimeout(lateJoinTimer); lateJoinTimer = null;
    ownRef = roomRef.child('players/' + me.id);
    ownRef.onDisconnect().remove();
    clearInterval(roomTimer); roomTimer = setInterval(function () { if (ownRef) ownRef.update({ ts: TS() }).catch(function () {}); }, 5000);
    ownRef.set({ n: me.name, a: me.av, ts: TS(), r: 0 }).catch(function () { notice('Could not join the game.', true); });
    listen(roomRef.child('host'), 'value', function (s) { hostId = s.val() || hostId; drawRoom(); });
    listen(roomRef.child('state'), 'value', function (s) {
      var was = S; S = s.val() || '';
      if (!s.exists() && was) { leaveRoom(true); notice('The host closed that game.', true); return; }
      onState();
    });
    listen(roomRef.child('m'), 'value', function (s) { M = s.val() || {}; onState(); });
    var upsert = function (s) { var p = s.val(); if (!p) return; ingest(s.key, p); };
    listen(roomRef.child('players'), 'child_added', upsert);
    listen(roomRef.child('players'), 'child_changed', upsert);
    listen(roomRef.child('players'), 'child_removed', function (s) {
      var p = P.get(s.key); P.delete(s.key);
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
    p.r = v.r || 0; p.x = Number(v.x) || 0; p.y = Number(v.y) || 0; p.d = Number(v.d) || 0; p.v = v.v ? 1 : 0;
    p.it = !!v.it; p.ia = v.ia || 0; p.from = v.from || ''; p.ms = v.ms || 0; p.tm = v.tm || ''; p.cg = v.cg || 0; p.by = v.by || ''; p.fin = !!v.fin; p.pt = v.pt || 0;
    if (L && p.r === L.round && L.round) {
      if (roomMode === 'tag' && p.it && !wasIt && p.from && !L.over) {
        var from = P.get(p.from);
        toast((from && from.n || 'Someone') + ' tagged ' + p.n + '!');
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
    own.remove().catch(function () {});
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
    if (!roomRef || hostId !== me.id || S !== 'lobby') return;
    var ids = []; P.forEach(function (p) { if (active(p) || p.id === me.id) ids.push(p.id); });
    if (ids.length < MIN_PLAYERS) return;
    var mode = roomMode, round = (M.round || 0) + 1, roster = {}, it = null, seekers = null;
    ids.forEach(function (id) { roster[id] = true; });
    var shuffled = ids.slice().sort(function () { return Math.random() - 0.5; });
    if (mode === 'tag') it = shuffled[0];
    else { seekers = {}; shuffled.slice(0, Math.max(1, Math.round(ids.length / 4))).forEach(function (id) { seekers[id] = true; }); }
    $('pgStart').disabled = true;
    roomRef.update({
      state: 'playing', 'm/mode': mode, 'm/round': round, 'm/startedAt': now() + COUNTDOWN_MS, 'm/roundMs': ROUND_MS, 'm/hideMs': MODES[mode].hideMs,
      'm/roster': roster, 'm/it': it, 'm/itSeq': round * 100, 'm/seekers': seekers
    }).then(function () { invited = {}; publishHub(); }).catch(function () { notice('Could not start the game.', true); $('pgStart').disabled = false; });
  }
  function hostAgain() {
    if (hostId !== me.id) return;
    S = 'lobby'; roomRef.update({ state: 'lobby' }).then(function () { hostStart(); });
  }
  function hostBackToLobby() { if (hostId === me.id) roomRef.update({ state: 'lobby' }); }

  // ---------- a round on this screen ----------
  function spawnPoint(index, total) {
    var a = (index / Math.max(1, total)) * Math.PI * 2 - Math.PI / 2;
    return { x: 27 + Math.cos(a) * 4.2, y: 13.5 + Math.sin(a) * 3.2 };
  }
  function beginRound(late) {
    var ids = Object.keys(M.roster || {}).sort(), idx = Math.max(0, ids.indexOf(me.id)), sp = spawnPoint(idx, ids.length);
    if (late) sp = spawnPoint(Math.floor(Math.random() * 12), 12);
    var tm = roomMode === 'manhunt' ? (M.seekers && M.seekers[me.id] ? 's' : 'h') : '';   // a boy who joins late hides
    L = { round: M.round, mode: roomMode, startedAt: M.startedAt, roundMs: M.roundMs || ROUND_MS, hideMs: M.hideMs || 0, x: sp.x, y: sp.y, d: Math.PI / 2, v: 0,
      it: roomMode === 'tag' && M.it === me.id, ia: M.startedAt, ms: 0, from0: Math.max(now(), M.startedAt || 0), tm: tm, stun: 0, seq: M.itSeq || 0, over: false, overAt: 0, lastRelease: 0, lastShown: 0, wx: 0, wy: 0, phase: 'count', cgTime: 0, by: '' };
    P.forEach(function (p) { if (p.id !== me.id) { p.rx = p.x; p.ry = p.y; } });
    ownRef.update({ r: L.round, x: r2(L.x), y: r2(L.y), d: r2(L.d), v: 0, it: L.it ? 1 : 0, ia: L.ia, ms: 0, tm: tm, cg: null, by: null, from: null, fin: null, ts: TS() });
    show('pgRoom', false); show('pgGame', true); show('pgResult', false);
    $('pgResult').replaceChildren(); resultKey = '';
    $('pgHudMode').textContent = MODES[roomMode].icon + ' ' + MODES[roomMode].name;
    setupCanvas(); startLoop();
    try { canvas.focus(); $('pgGame').scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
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
    if (L.phase === 'hide') return L.mode === 'tag' ? L.it : L.tm === 's';
    return false;
  }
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
  function canSee(p) {
    // Manhunt: seekers cannot see hiders who are far away, behind objects, or tucked into a bush.
    if (L.mode !== 'manhunt' || L.tm !== 's' || p.tm !== 'h') return true;
    var d = dist(L.x, L.y, p.rx, p.ry);
    if (d <= CLOSE_SIGHT) return true;
    if (d > SIGHT || inBush(p.rx, p.ry, 0)) return false;
    return !sightBlocked(L.x, L.y, p.rx, p.ry);
  }

  // ---------- simulation ----------
  function step(dt) {
    var t = now();
    P.forEach(function (p) {
      if (p.id === me.id) return;
      var k = 1 - Math.exp(-14 * dt); p.rx += (p.x - p.rx) * k; p.ry += (p.y - p.ry) * k;
      if (Math.abs(p.x - p.rx) > 6 || Math.abs(p.y - p.ry) > 6) { p.rx = p.x; p.ry = p.y; }
    });
    var phase = phaseOf(t); L.phase = phase;
    if (phase === 'over' && !L.over) finishRound(t);
    if (!L.over && L.mode === 'manhunt' && phase === 'play' && hidersLeft() === 0) finishRound(t);
    if (L.over) { L.v = 0; return; }
    // host housekeeping: make sure exactly someone is IT
    if (L.mode === 'tag' && isHost() && phase !== 'count' && t - lastFix > 1000) { lastFix = t; ensureIt(); }
    if (L.mode === 'tag' && M.itSeq > L.seq) { L.seq = M.itSeq; var wasIt = L.it; L.it = M.it === me.id; if (L.it && !wasIt) { L.ia = t; toast('You are IT!'); ownRef.update({ it: 1, ia: t, from: null }); } }
    // movement
    var dx = keys.right - keys.left, dy = keys.down - keys.up, moving = false;
    if (!frozenNow(t) && (dx || dy)) {
      var len = Math.hypot(dx, dy); dx /= len; dy /= len;
      var sp = SPEED * ((L.it || L.tm === 's') ? 1.04 : 1) * (inSand(L.x, L.y) ? 0.62 : 1);
      var r = resolve(L.x + dx * sp * dt, L.y + dy * sp * dt);
      moving = Math.abs(r.x - L.x) + Math.abs(r.y - L.y) > 0.001; L.x = r.x; L.y = r.y; L.d = Math.atan2(dy, dx);
    }
    L.v = moving ? 1 : 0;
    // game rules
    if (phase === 'play') {
      if (L.mode === 'tag') tagRules(t, dt); else manhuntRules(t);
    }
    // network
    var changed = moving || L.v !== L.wv;
    if ((changed && t - lastWrite > 140) || (!moving && L.wv && t - lastWrite > 140)) {
      lastWrite = t; L.wv = L.v;
      ownRef.update({ x: r2(L.x), y: r2(L.y), d: r2(L.d), v: L.v });
    }
    if (t - lastHeartbeat > 4000) { lastHeartbeat = t; ownRef.update({ ts: TS(), ms: Math.round(L.ms) }); }
  }
  function isHost() { return !!roomRef && hostId === me.id; }

  function tagRules(t, dt) {
    if (L.it) {
      L.ms += dt * 1000;
      P.forEach(function (p) {
        if (p.id === me.id || p.r !== L.round) return;
        if (p.it && p.from === me.id && p.ia > L.ia) {
          L.it = false; L.lastRelease = t; ownRef.update({ it: 0, ms: Math.round(L.ms), from: null });
        }
      });
    } else if (t - L.lastRelease > 1200) {
      P.forEach(function (p) {
        if (L.it || !inRound(p) || !p.it || t - p.ia < 2000) return;
        if (dist(L.x, L.y, p.rx, p.ry) < TAG_DIST) {
          L.it = true; L.ia = t; toast('You were tagged by ' + p.n + ' — you are IT!');
          ownRef.update({ it: 1, ia: t, from: p.id, ms: Math.round(L.ms) });
        }
      });
    }
  }
  function ensureIt() {
    var anyIt = false;
    if (L.it) anyIt = true;
    P.forEach(function (p) { if (p.id !== me.id && p.r === L.round && active(p) && p.it) anyIt = true; });
    if (anyIt) return;
    var ids = []; P.forEach(function (p) { if (active(p) || p.id === me.id) ids.push(p.id); });
    if (ids.length < 2) return;
    var pick = ids[Math.floor(Math.random() * ids.length)];
    roomRef.update({ 'm/it': pick, 'm/itSeq': (M.itSeq || 0) + 1 });
  }
  function manhuntRules(t) {
    if (L.tm !== 'h' || t < L.stun) return;
    P.forEach(function (p) {
      if (L.tm !== 'h' || !inRound(p) || p.tm !== 's') return;
      if (dist(L.x, L.y, p.rx, p.ry) < TAG_DIST) {
        L.tm = 's'; L.stun = t + 1800; L.by = p.id;
        toast(p.n + ' found you! You are a seeker now.');
        ownRef.update({ tm: 's', cg: t, by: p.id });
      }
    });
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
    ownRef.update({ ms: Math.round(L.ms), pt: playMs(t), fin: 1, v: 0, ts: TS() });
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
    if (L.mode === 'tag') {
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
    if (t - lastHud < 150) return; lastHud = t;
    var left = L.over ? 0 : L.startedAt + L.roundMs - t;
    $('pgHudTime').textContent = fmt(left);
    var role = $('pgHudRole'), info = $('pgHudInfo'), cd = $('pgCountdown'), blind = $('pgBlind');
    if (L.mode === 'tag') {
      role.className = 'pg-chip pg-role ' + (L.it ? 'it' : 'free'); role.textContent = L.it ? 'You are IT!' : 'Run!';
      var it = null; P.forEach(function (p) { if (p.r === L.round && p.it) it = p; });
      info.textContent = L.it ? 'Your IT time ' + fmt(L.ms) : 'IT: ' + (it ? it.n : '…');
    } else {
      var seeker = L.tm === 's'; role.className = 'pg-chip pg-role ' + (seeker ? 'seeker' : 'hider'); role.textContent = seeker ? 'You are a seeker' : 'You are hiding';
      info.textContent = 'Hiders left: ' + hidersLeft();
    }
    if (L.phase === 'count') { cd.hidden = false; cd.textContent = Math.max(1, Math.ceil((L.startedAt - t) / 1000)); }
    else cd.hidden = true;
    var blinded = !L.over && L.phase === 'hide' && (L.mode === 'tag' ? L.it : L.tm === 's');
    blind.hidden = !blinded;
    if (blinded) { blind.replaceChildren(text('div', '', L.mode === 'tag' ? 'You are IT — count to ' + Math.ceil((L.startedAt + L.hideMs - t) / 1000) : 'Eyes closed! Counting… ' + Math.ceil((L.startedAt + L.hideMs - t) / 1000)), text('small', '', L.mode === 'tag' ? 'Everyone else is running away.' : 'Hiders are finding a hiding spot.')); }
  }

  // ---------- input ----------
  function bindInput() {
    var map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
    window.addEventListener('keydown', function (e) {
      if (!L || e.ctrlKey || e.metaKey || e.altKey) return;
      var k = map[e.key]; if (!k) return;
      var tag = e.target && e.target.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keys[k] = 1; e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { var k = map[e.key]; if (k) keys[k] = 0; });
    window.addEventListener('blur', function () { keys.up = keys.down = keys.left = keys.right = 0; });
    document.querySelectorAll('#pgTouch button').forEach(function (b) {
      var k = b.getAttribute('data-k');
      var on = function (e) { keys[k] = 1; e.preventDefault(); }, off = function () { keys[k] = 0; };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
    });
    window.addEventListener('resize', function () { if (canvas && L) sizeCanvas(); });
  }

  // ---------- rendering ----------
  function setupCanvas() {
    canvas = $('pgCanvas'); ctx = canvas.getContext('2d');
    sizeCanvas();
    if (!ground) ground = buildGround();
  }
  function sizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var rect = canvas.getBoundingClientRect(); cw = Math.max(320, rect.width); ch = Math.max(240, rect.height);
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    scale = Math.max(22, Math.min(46, cw / 24));
  }
  function startLoop() { if (raf) return; lastT = performance.now(); raf = requestAnimationFrame(frame); }
  function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  function frame(tms) {
    raf = requestAnimationFrame(frame);
    if (!L || !canvas) return;
    var dt = Math.min(0.05, (tms - lastT) / 1000); lastT = tms;
    step(dt);
    render(tms / 1000);
    hud(now());
  }

  var U = 32; // pixels per world unit in the pre-drawn ground layer
  function buildGround() {
    var g = document.createElement('canvas'); g.width = Math.round(W * U); g.height = Math.round(H * U * YS);
    var c = g.getContext('2d'), vy = U * YS;
    var grad = c.createLinearGradient(0, 0, 0, g.height); grad.addColorStop(0, '#8fd36a'); grad.addColorStop(1, '#79c455');
    c.fillStyle = grad; c.fillRect(0, 0, g.width, g.height);
    // mown stripes
    for (var i = 0; i < W; i += 4) { c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(i * U, 0, 2 * U, g.height); }
    // deterministic flowers and tufts
    var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var n = 0; n < 260; n++) {
      var x = rnd() * W * U, y = rnd() * g.height, kind = rnd();
      if (kind < .6) { c.strokeStyle = 'rgba(40,110,40,.35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 3, y - 7); c.moveTo(x, y); c.lineTo(x + 3, y - 7); c.stroke(); }
      else { c.fillStyle = ['#fff', '#ffd84a', '#ff9fc2', '#c9b3ff'][Math.floor(rnd() * 4)]; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill(); c.fillStyle = '#f59e0b'; c.beginPath(); c.arc(x, y, 1.2, 0, 7); c.fill(); }
    }
    // dirt paths: a ring around the middle and a cross
    c.strokeStyle = '#e9d3a1'; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 2.4 * U;
    c.beginPath(); c.moveTo(6 * U, 4 * vy); c.lineTo(48 * U, 4 * vy); c.moveTo(6 * U, 32 * vy); c.lineTo(48 * U, 32 * vy);
    c.moveTo(27 * U, 4 * vy); c.lineTo(27 * U, 17 * vy); c.stroke();
    c.strokeStyle = '#f1e0b8'; c.lineWidth = 1.4 * U;
    c.beginPath(); c.moveTo(6 * U, 4 * vy); c.lineTo(48 * U, 4 * vy); c.moveTo(6 * U, 32 * vy); c.lineTo(48 * U, 32 * vy); c.moveTo(27 * U, 4 * vy); c.lineTo(27 * U, 17 * vy); c.stroke();
    // sandbox
    var sb = SAND; c.fillStyle = '#c98a4b'; rr(c, (sb.x - sb.w / 2 - .35) * U, (sb.y - sb.d / 2 - .35) * vy, (sb.w + .7) * U, (sb.d + .7) * vy, 14); c.fill();
    c.fillStyle = '#f6dc9a'; rr(c, (sb.x - sb.w / 2) * U, (sb.y - sb.d / 2) * vy, sb.w * U, sb.d * vy, 10); c.fill();
    c.fillStyle = 'rgba(190,150,80,.4)'; for (var q = 0; q < 40; q++) { c.beginPath(); c.arc((sb.x - sb.w / 2 + rnd() * sb.w) * U, (sb.y - sb.d / 2 + rnd() * sb.d) * vy, 2, 0, 7); c.fill(); }
    // top and side fence (back of the playground)
    fenceRow(c, 0, 1.0 * vy, W * U, U, true);
    vFence(c, 0.5 * U, 0, g.height); vFence(c, (W - 0.5) * U, 0, g.height);
    return g;
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function fenceRow(c, x0, y, w, u, rail) {
    c.fillStyle = '#b6makes';
    c.fillStyle = '#d99b5b'; for (var x = x0; x < x0 + w; x += u * 0.95) { c.fillRect(x, y - u * 1.1, u * 0.55, u * 1.1); c.fillStyle = '#c4844a'; c.fillRect(x + u * 0.38, y - u * 1.1, u * 0.17, u * 1.1); c.fillStyle = '#d99b5b'; }
    c.fillStyle = '#b97a43'; c.fillRect(x0, y - u * 0.8, w, u * 0.16); c.fillRect(x0, y - u * 0.35, w, u * 0.16);
  }
  function vFence(c, x, y0, y1) { c.fillStyle = '#c4844a'; c.fillRect(x - 6, y0, 12, y1 - y0); c.fillStyle = '#d99b5b'; for (var y = y0; y < y1; y += 22) c.fillRect(x - 8, y, 16, 9); }

  function colorOf(av) { return AVATARS[av] || AVATARS.sprout; }
  function render(time) {
    var t = now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var viewW = cw / scale, viewH = ch / (scale * YS);
    camX = Math.max(viewW / 2, Math.min(W - viewW / 2, L.x)); camY = Math.max(viewH / 2, Math.min(H - viewH / 2, L.y));
    if (viewW >= W) camX = W / 2; if (viewH >= H) camY = H / 2;
    ctx.fillStyle = '#79c455'; ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(ground, 0, 0, ground.width, ground.height, cw / 2 - camX * scale, ch / 2 - camY * scale * YS, W * scale, H * scale * YS);
    var items = [];
    OBJECTS.forEach(function (o) { if (o.k !== 'sand') items.push({ y: o.y + (o.d ? o.d / 2 : o.k === 'bush' ? 0.35 : 0), o: o }); });
    var self = { id: me.id, x: L.x, y: L.y, d: L.d, v: L.v, a: me.av, n: me.name, it: L.it, tm: L.tm, self: true };
    items.push({ y: L.y, p: self });
    P.forEach(function (p) {
      if (p.id === me.id || p.r !== L.round || !active(p)) return;
      if (!canSee(p)) return;
      items.push({ y: p.ry, p: { id: p.id, x: p.rx, y: p.ry, d: p.d, v: p.v, a: p.a, n: p.n, it: p.it, tm: p.tm } });
    });
    items.sort(function (a, b) { return a.y - b.y; });
    var sx = function (x) { return cw / 2 + (x - camX) * scale; }, sy = function (y) { return ch / 2 + (y - camY) * scale * YS; };
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.o) drawObject(it.o, sx(it.o.x), sy(it.o.y), time); else drawAvatar(it.p, sx(it.p.x), sy(it.p.y), time);
    }
    // front fence along the bottom edge
    var fy = sy(H - 0.4); if (fy < ch + 40) { var gx = cw / 2 - camX * scale; ctx.save(); ctx.translate(gx, 0); fenceRow(ctx, 0, fy + 4, W * scale, scale * 0.9, true); ctx.restore(); }
    // hiders in a bush get a hint ring for themselves
    if (L.tm === 'h' && inBush(L.x, L.y, 0)) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = '700 13px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🌿 hidden', sx(L.x), sy(L.y) - scale * 2.1); }
    // seekers: a soft vignette so the limited view reads clearly
    if (L.mode === 'manhunt' && L.tm === 's' && !L.over) {
      var g = ctx.createRadialGradient(cw / 2, ch / 2, scale * SIGHT * .55, cw / 2, ch / 2, scale * SIGHT * 1.25);
      g.addColorStop(0, 'rgba(20,10,50,0)'); g.addColorStop(1, 'rgba(20,10,50,.34)'); ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    }
    drawArrowToIt(sx, sy);
  }
  function drawArrowToIt(sx, sy) {
    if (L.mode !== 'tag' || L.it || L.phase === 'count') return;
    var it = null; P.forEach(function (p) { if (p.r === L.round && p.it && active(p)) it = p; });
    if (!it) return;
    var x = sx(it.rx), y = sy(it.ry);
    if (x > 20 && x < cw - 20 && y > 50 && y < ch - 20) return;
    var cx = Math.max(24, Math.min(cw - 24, x)), cy = Math.max(60, Math.min(ch - 24, y));
    ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 12px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillText('IT', cx, cy + 4);
  }

  function drawObject(o, x, y, time) {
    var u = scale, v = scale * YS, c = ctx;
    var shadow = function (w, h) { c.fillStyle = 'rgba(30,60,20,.22)'; c.beginPath(); c.ellipse(x + u * 0.25, y + v * 0.15, w, h, 0, 0, 7); c.fill(); };
    if (o.k === 'tree') {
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
      else { var fh = o.d * v; c.fillStyle = 'rgba(30,60,20,.2)'; c.fillRect(x - u * .1, y - fh / 2, u * .5, fh); for (var yy = y - fh / 2; yy < y + fh / 2; yy += u * .75) { c.fillStyle = '#d99b5b'; c.fillRect(x - u * .22, yy - u * .9, u * .44, u * .95); c.fillStyle = '#b97a43'; c.fillRect(x - u * .22, yy - u * .55, u * .44, u * .12); } }
    }
  }
  function blob(c, x, y, rx, ry) { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 7); c.fill(); }

  function drawAvatar(p, x, y, time) {
    var cfg = colorOf(p.a), u = scale, c = ctx, bob = p.v ? Math.abs(Math.sin(time * 13)) * u * .12 : 0, sway = p.v ? Math.sin(time * 13) : 0;
    var bw = cfg.shape === 'squat' ? .5 : cfg.shape === 'tall' ? .4 : .45, bh = cfg.shape === 'squat' ? .85 : cfg.shape === 'tall' ? 1.25 : 1.05;
    var body = hex(cfg.body), acc = hex(cfg.accent), hidden = p.self && L.tm === 'h' && inBush(p.x, p.y, 0), alpha = hidden ? .5 : 1;
    c.globalAlpha = alpha;
    // ring: IT is red, seekers purple, you get a white ring
    var ring = p.it ? '#ef4444' : p.tm === 's' ? '#8b5cf6' : (p.self ? '#ffffff' : null);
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
    if (p.it) { c.fillStyle = '#dc2626'; rr(c, x - u * .4, ty - u * .95, u * .8, u * .42, 8); c.fill(); c.fillStyle = '#fff'; c.font = '900 ' + Math.round(u * .32) + 'px system-ui,sans-serif'; c.fillText('IT', x, ty - u * .62); }
    else if (p.tm === 's') { c.fillStyle = '#7c3aed'; rr(c, x - u * .62, ty - u * .95, u * 1.24, u * .42, 8); c.fill(); c.fillStyle = '#fff'; c.font = '900 ' + Math.round(u * .26) + 'px system-ui,sans-serif'; c.fillText('SEEKER', x, ty - u * .65); }
  }
  function tri(c, x, y, w, h) { c.beginPath(); c.moveTo(x - w, y); c.lineTo(x, y - h); c.lineTo(x + w, y); c.closePath(); c.fill(); }
  function lighten(h6) { var n = parseInt(h6.slice(1), 16), r = Math.min(255, (n >> 16) + 38), g = Math.min(255, ((n >> 8) & 255) + 38), b = Math.min(255, (n & 255) + 38); return 'rgb(' + r + ',' + g + ',' + b + ')'; }

  start();
})();
