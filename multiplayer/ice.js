/* Dreidel on Ice for the Multiplayer Arcade.
 *
 * Like the Playground games there is no server in play. Each boy runs his own dreidel (rules: ice-rules.js) and writes only his own small node
 * under multiplayerCenter/.../games/dreidel-ice/rooms/{code}/players/{id}; the host writes the room itself (start, roster).
 * Every screen works out "who is still in" and "who won" from the same data, so they all agree.
 * Lobby / online list: games/dreidel-ice/rooms/hub/players/{id}.
 */
(function () {
  'use strict';
  var RU = window.DreidelIceRules, RL = RU.RULES;
  var GAME_KEY = 'dreidel-ice', NEXT_ROUND_MS = 9000, WRITE_MS = 125, OVER_HOLD_MS = 800;
  var COLORS = ['#2f80ed', '#e8423f', '#27ae60', '#f2a900', '#9b51e0', '#00b4d8', '#ef6c9a', '#6d4c41', '#1b9aaa', '#ff7f2a', '#4c5fd5', '#8bc34a'];
  var LETTERS = ['נ', 'ג', 'ה', 'ש'];

  var params = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var db = null, classInfo = null, base = '', offset = 0, locked = false, teacherLocked = false, gateLocked = false;
  var hubRef = null, myHub = null, hubTimer = null, hubPlayers = {}, me = { id: '', name: 'Student', teacher: false };
  var roomRef = null, ownRef = null, roomCode = '', S = '', M = {}, hostId = '', listeners = [], P = new Map(), invited = {}, roomTimer = null, joinedAt = 0;
  var R = null;            // the round on this screen: { round, startedAt, ids, over, winner }
  var L = null;            // my own dreidel in this round (null when I am watching)
  var keys = { space: false };
  var charge = { on: false, at: 0 };
  var raf = 0, lastT = 0, acc = 0, lastWrite = 0, nextTimer = null, lastStatus = '';
  var canvas = null, ctx = null, cw = 0, ch = 0, dpr = 1, back = null, puffs = [], flakes = [];
  var duplicateTab = false, playersLoaded = false;

  // ---------- one boy, one tab (the database rules key a boy's node by his student id) ----------
  var TAB = (function () {
    var t = '';
    try { t = sessionStorage.getItem('icTabId') || ''; if (!t) { t = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('icTabId', t); } }
    catch (e) { t = Math.random().toString(36).slice(2, 10); }
    return t;
  })();
  function ident(extra) { var o = { n: me.name, tab: TAB }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }
  function removeIfMine(ref) {
    if (!ref) return Promise.resolve();
    return ref.transaction(function (cur) { return cur && cur.tab && cur.tab !== TAB ? undefined : null; }).catch(function () {});
  }
  function now() { return Date.now() + offset; }
  function text(tag, cls, value) { var n = document.createElement(tag); if (cls) n.className = cls; if (value != null) n.textContent = value; return n; }
  function notice(msg, bad) { var n = $('icMessage'); n.className = 'notice' + (bad ? ' error' : ''); n.textContent = msg; n.hidden = !msg; }
  function TS() { return firebase.database.ServerValue.TIMESTAMP; }
  function show(id, on) {
    var n = $(id); if (n) n.hidden = !on;
    if (id === 'icGame') { document.body.classList.toggle('ic-ingame', !!on); if (on) fitGame(); }
  }
  // The game screen is exactly as tall as the room left under whatever sits above it (a banner, the header): the page never scrolls.
  // 52px stay free at the bottom for the floating "Report a bug" button, so it never covers the meters.
  function fitGame() {
    var g = $('icGame'); if (!g || g.hidden) return;
    var top = g.getBoundingClientRect().top + (window.pageYOffset || 0);
    g.style.height = Math.max(360, Math.floor(window.innerHeight - top - 54)) + 'px';
    // Whatever else the page adds below (margins, the site's own rows) is taken off again, so the page itself never scrolls.
    // With a line along the bottom (a boy's "may view your screen" line, activity-share.js) the page scrolls inside <body>.
    var box = getComputedStyle(document.documentElement).overflowY === 'hidden' ? document.body : document.documentElement;
    var over = box === document.body ? box.scrollHeight - box.clientHeight : box.scrollHeight - window.innerHeight;
    if (over > 0) g.style.height = Math.max(360, g.offsetHeight - over) + 'px';
    if (R && canvas) { var rk = $('icRink'); dpr = Math.min(2, window.devicePixelRatio || 1); cw = Math.max(50, rk.clientWidth); ch = Math.max(50, rk.clientHeight); canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); back = null; }
  }
  window.addEventListener('resize', function () { fitGame(); });
  function r2(n) { return Math.round(n * 100) / 100; }
  function active(p) { return p && now() - (p.ts || 0) < 20000; }
  function dotEl(color) { var d = text('span', 'ic-dot'); d.style.background = color; return d; }
  function colorOf(id) { var ids = R ? R.ids : Object.keys(M.roster || {}).sort(); var i = ids.indexOf(id); if (i < 0) { var all = Array.from(P.keys()).sort(); i = all.indexOf(id); } return COLORS[Math.max(0, i) % COLORS.length]; }

  // ---------- start-up ----------
  function start() {
    var link = $('icBack');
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
        me = { id: info.participantId, name: info.participantName, teacher: info.role === 'teacher' };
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
  // The game runs in the browsers with no server in between, so nothing else would ever stop it: when either lock is on, the student is
  // taken out of his room and off the online list, and the page shows the "locked" message.
  function applyLock() {
    var was = locked;
    locked = (teacherLocked || gateLocked) && !me.teacher;
    show('icLocked', locked);
    if (locked) {
      leaveRoom(true);
      if (myHub) removeIfMine(myHub);
      show('icLobby', false); show('icRoom', false); show('icGame', false);
    } else if (was && hubRef) { publishHub(); if (!roomRef && !duplicateTab) show('icLobby', true); }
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
    hubRef = db.ref(base + '/' + GAME_KEY + '/rooms/hub');
    hubRef.child('state').once('value').then(function (s) {
      if (!s.exists()) return hubRef.set({ host: me.id, state: 'lobby', createdAt: TS() }).catch(function () {});
    }).catch(function () {}).then(function () {
      var mine = hubRef.child('players/' + me.id);
      return mine.once('value').catch(function () { return null; }).then(function (s) {
        var v = s && s.val();
        if (v && v.tab && v.tab !== TAB && now() - (v.ts || 0) < 25000) {
          duplicateTab = true;
          notice('Dreidel on Ice is already open in another tab on this computer. Use that tab, or close it and reload this one.', true);
          show('icLobby', false);
          return;
        }
        myHub = mine; myHub.onDisconnect().remove(); publishHub();
        hubTimer = setInterval(publishHub, 10000);
        hubRef.child('players').on('value', function (ps) { hubPlayers = ps.val() || {}; drawLobby(); if (roomRef && !R) drawRoom(); });
        watchConnection();
        if (!locked) show('icLobby', true);
      });
    });
    $('icCreate').addEventListener('click', createRoom);
    $('icStart').addEventListener('click', hostStart);
    $('icLeave').addEventListener('click', function () { leaveRoom(false); });
    $('icLeave2').addEventListener('click', function () { leaveRoom(false); });
    $('icAgain').addEventListener('click', hostStart);
    bindInput();
    window.addEventListener('pagehide', function () { leaveRoom(true); if (myHub) removeIfMine(myHub); });
  }
  function ownState() {
    var o = ident({ ts: TS() });
    if (L && R) { o.r = R.round; o.x = r2(L.x); o.y = r2(L.y); o.vx = r2(L.vx); o.vy = r2(L.vy); o.w = r2(L.w); o.l = L.launched ? 1 : 0; if (L.out) { o.o = 1; o.why = L.out; o.ot = L.ot || now(); } }
    return o;
  }
  // After a drop the server forgets the "remove me" instructions and may already have removed his nodes: arm them and write again.
  function rearm() {
    if (locked || duplicateTab) return;
    if (myHub) { myHub.onDisconnect().remove(); publishHub(); }
    if (ownRef) { ownRef.onDisconnect().remove(); ownRef.update(ownState()).catch(function () {}); }
  }
  var connectionWatched = false;
  function watchConnection() {
    if (connectionWatched) return; connectionWatched = true;
    var first = true;
    db.ref('.info/connected').on('value', function (s) { if (!s.val()) return; if (first) { first = false; return; } rearm(); });
  }
  function publishHub() {
    if (!myHub || locked) return;
    var gm = null;
    if (roomRef && hostId === me.id) gm = { c: roomCode, s: S === 'lobby' ? 'lobby' : 'playing', k: countPlayers(), i: invited };
    myHub.set({ n: me.name, tab: TAB, ts: TS(), rm: roomCode || '', gm: gm }).catch(function () {});
  }
  function countPlayers() { var n = 0; P.forEach(function (p) { if (active(p) || p.id === me.id) n++; }); return n; }

  function drawLobby() {
    var rooms = $('icRooms'), online = $('icOnline'), t = now(), any = false;
    rooms.replaceChildren(); online.replaceChildren();
    Object.keys(hubPlayers).forEach(function (id) {
      var p = hubPlayers[id];
      if (!p || id === me.id || t - (p.ts || 0) > 30000) return;
      var chip = text('span', 'ic-person');
      chip.append(document.createTextNode(p.n || 'Classmate'));
      if (p.rm) chip.append(text('small', '', ' · in a game'));
      online.appendChild(chip);
      var g = p.gm;
      if (g && (g.s === 'lobby' || g.s === 'playing') && (g.k || 1) < RL.MAX_PLAYERS && !roomRef) {
        any = true;
        var inv = g.i && g.i[me.id], card = text('div', 'ic-room' + (inv ? ' invited' : '')), going = g.s === 'playing';
        var info = text('div');
        info.append(text('b', '', (inv ? '⭐ ' + (p.n || 'A classmate') + ' invited you!' : (p.n || 'A classmate') + (going ? ' has a round going' : ' is starting a game'))),
          text('small', '', '❄️ Dreidel on Ice · ' + (g.k || 1) + ' player' + ((g.k || 1) === 1 ? '' : 's') + (going ? ' · you can watch until the next round' : '')));
        var join = text('button', 'btn', going ? 'Watch / join' : 'Join'); join.type = 'button';
        join.addEventListener('click', function () { join.disabled = true; joinRoom(g.c); });
        card.append(info, join); rooms.appendChild(card);
      }
    });
    if (!online.children.length) online.appendChild(text('span', 'muted', 'Nobody else is here yet.'));
    show('icRoomsEmpty', !any);
  }

  // ---------- rooms ----------
  function randomCode() { return String(Math.floor(100000 + Math.random() * 900000)); }
  function createRoom() {
    if (locked || duplicateTab) return;
    $('icCreate').disabled = true;
    var code = randomCode(), ref = db.ref(base + '/' + GAME_KEY + '/rooms/' + code);
    ref.once('value').then(function (s) {
      if (s.exists()) throw new Error('retry');
      return ref.set({ host: me.id, hostName: me.name, state: 'lobby', createdAt: TS(), m: { round: 0 } });
    }).then(function () { invited = {}; enterRoom(code, true); })
      .catch(function (e) { notice(e && e.message === 'retry' ? 'Please try again.' : 'Could not start a game right now. Check that the Arcade is open for your class.', true); })
      .then(function () { $('icCreate').disabled = false; });
  }
  function joinRoom(code) {
    if (locked || duplicateTab) return;
    db.ref(base + '/' + GAME_KEY + '/rooms/' + code).once('value').then(function (s) {
      var v = s.val();
      if (!v || (v.state !== 'lobby' && v.state !== 'playing')) throw new Error('That game closed.');
      if (Object.keys(v.players || {}).length >= RL.MAX_PLAYERS && !(v.players || {})[me.id]) throw new Error('That game is full (12 players).');
      enterRoom(code, false);
    }).catch(function (e) { notice(e && e.message || 'Could not join that game.', true); drawLobby(); });
  }
  function listen(ref, ev, fn) { ref.on(ev, fn, function () {}); listeners.push([ref, ev, fn]); }
  function enterRoom(code, isHost) {
    roomCode = code; roomRef = db.ref(base + '/' + GAME_KEY + '/rooms/' + code);
    P = new Map(); S = ''; M = {}; R = null; L = null; hostId = isHost ? me.id : ''; joinedAt = Date.now(); playersLoaded = false;
    ownRef = roomRef.child('players/' + me.id);
    ownRef.onDisconnect().remove();
    clearInterval(roomTimer);
    roomTimer = setInterval(function () { if (ownRef) ownRef.update(ident({ ts: TS() })).catch(function () {}); checkHost(); }, 5000);
    ownRef.set(ident({ ts: TS(), r: 0 })).catch(function () { notice('Could not join the game.', true); });
    listen(roomRef.child('host'), 'value', function (s) { hostId = s.val() || hostId; if (!R) drawRoom(); else drawList(); });
    listen(roomRef.child('state'), 'value', function (s) {
      var was = S; S = s.val() || '';
      if (!s.exists() && was) { leaveRoom(true); notice('The host closed that game.', true); show('icLobby', !locked); drawLobby(); return; }
      onState();
    });
    listen(roomRef.child('m'), 'value', function (s) { M = s.val() || {}; onState(); });
    var upsert = function (s) { var p = s.val(); if (p) ingest(s.key, p); };
    listen(roomRef.child('players'), 'child_added', upsert);
    listen(roomRef.child('players'), 'child_changed', upsert);
    listen(roomRef.child('players'), 'child_removed', function (s) {
      P.delete(s.key);
      if (s.key === me.id && ownRef) { try { ownRef.onDisconnect().remove(); ownRef.update(ownState()).catch(function () {}); } catch (e) {} }
      if (R) { drawList(); checkEnd(); } else drawRoom();
    });
    // Nobody is counted as gone before the players already in the room have all arrived (a boy who joins a round that is going would
    // otherwise see his classmates as missing and the round as over). The child events above come first, then this one.
    roomRef.child('players').once('value').then(function () { playersLoaded = true; if (R) { drawList(); checkEnd(); } }).catch(function () { playersLoaded = true; });
    show('icLobby', false); show('icRoom', true); show('icGame', false);
    drawRoom(); publishHub();
  }
  // The host's own node going quiet means the host is gone: nobody else can start a round (only the host may write the room).
  function checkHost() {
    if (!roomRef || hostId === me.id || !hostId || Date.now() - joinedAt < 12000) return;
    var h = P.get(hostId);
    if (!h || !active(h)) { leaveRoom(true); notice('The host left, so that game ended.', true); show('icLobby', !locked); drawLobby(); }
  }
  function ingest(id, v) {
    var p = P.get(id);
    if (!p) { p = { id: id, dx: Number(v.x) || 0, dy: Number(v.y) || 0 }; P.set(id, p); }
    p.n = v.n || 'Player'; p.ts = v.ts || p.ts || 0;
    if (id !== me.id) {
      var wasOut = p.o;
      p.r = v.r || 0; p.x = Number(v.x) || 0; p.y = Number(v.y) || 0; p.vx = Number(v.vx) || 0; p.vy = Number(v.vy) || 0; p.w = Number(v.w) || 0;
      p.l = v.l ? 1 : 0; p.o = !!v.o; p.why = v.why || ''; p.ot = Number(v.ot) || 0; p.t = Date.now();
      if (p.o && !wasOut) p.outSeen = Date.now();
    }
    if (R) { drawList(); checkEnd(); } else drawRoom();
  }
  function onState() {
    if (!roomRef) return;
    if (S === 'lobby') {
      if (R) { stopLoop(); R = null; L = null; }
      show('icGame', false); show('icRoom', true); drawRoom(); publishHub(); return;
    }
    if (S === 'playing' && M.round && M.roster && (!R || R.round !== M.round)) beginRound();
  }
  function leaveRoom(quiet) {
    if (!roomRef) return;
    listeners.forEach(function (l) { l[0].off(l[1], l[2]); }); listeners = [];
    var wasHost = hostId === me.id, ref = roomRef, own = ownRef;
    stopLoop(); R = null; L = null; clearInterval(roomTimer); roomTimer = null; clearTimeout(nextTimer);
    try { own.onDisconnect().cancel(); } catch (e) {}
    removeIfMine(own);
    if (wasHost) ref.remove().catch(function () {});   // only the host may write the room, so a game cannot go on without him
    roomRef = ownRef = null; roomCode = ''; P = new Map(); S = ''; M = {}; invited = {}; hostId = '';
    show('icRoom', false); show('icGame', false);
    publishHub();
    if (!quiet && !locked) { show('icLobby', true); drawLobby(); notice('Playing as ' + me.name + ' · ' + classInfo.className, false); }
  }

  function drawRoom() {
    if (!roomRef || R) return;
    var host = hostId === me.id, count = 0, roster = $('icRoster'); roster.replaceChildren();
    $('icRoomTitle').textContent = '❄️ Dreidel on Ice — room ' + roomCode;
    P.forEach(function (p) {
      if (!active(p) && p.id !== me.id) return; count++;
      var chip = text('span', 'ic-person' + (p.id === me.id ? ' me' : '') + (p.id === hostId ? ' host' : ''));
      chip.append(document.createTextNode((p.n || 'Player') + (p.id === me.id ? ' (you)' : '') + (p.id === hostId ? ' · host' : '')));
      roster.appendChild(chip);
    });
    $('icRoomHint').textContent = host ? (count < RL.MIN_PLAYERS ? 'Invite a classmate (or wait for one to join): you need at least 2 players. Up to 12 can play.' : 'Everyone here will play. Press Start when ready!') : 'Waiting for the host to start…';
    show('icInvitePanel', host && S === 'lobby');
    var startBtn = $('icStart'); startBtn.hidden = !(host && S === 'lobby'); startBtn.disabled = count < RL.MIN_PLAYERS;
    startBtn.textContent = count < RL.MIN_PLAYERS ? 'Start! (needs 2+ players)' : 'Start! (' + count + ' players)';
    if (host && S === 'lobby') drawInvites();
  }
  function drawInvites() {
    var box = $('icInviteList'); box.replaceChildren();
    var t = now(), n = 0;
    Object.keys(hubPlayers).forEach(function (id) {
      var p = hubPlayers[id];
      if (!p || id === me.id || t - (p.ts || 0) > 30000 || P.has(id)) return; n++;
      var chip = text('span', 'ic-person'); chip.append(document.createTextNode(p.n || 'Classmate'));
      var b = text('button', '', invited[id] ? 'Invited ✓' : 'Invite'); b.type = 'button'; b.disabled = !!invited[id] || !!p.rm;
      if (p.rm) b.textContent = 'In a game';
      b.addEventListener('click', function () { invited[id] = true; publishHub(); drawInvites(); });
      chip.appendChild(b); box.appendChild(chip);
    });
    if (!n) box.appendChild(text('span', 'muted', 'Nobody else is online right now.'));
  }

  // ---------- starting a round (host only) ----------
  // Everybody in the room when the round starts plays it, up to 12. A boy who comes in later only watches until the next round.
  function hostStart() {
    if (!roomRef || hostId !== me.id) return;
    var ids = []; P.forEach(function (p) { if (active(p) || p.id === me.id) ids.push(p.id); });
    ids.sort(); ids = ids.slice(0, RL.MAX_PLAYERS);
    if (ids.length < RL.MIN_PLAYERS) { if (S !== 'lobby') roomRef.update({ state: 'lobby' }); return; }
    var roster = {}; ids.forEach(function (id) { roster[id] = true; });
    clearTimeout(nextTimer);
    $('icStart').disabled = true; $('icAgain').disabled = true;
    roomRef.update({ state: 'playing', 'm/round': (M.round || 0) + 1, 'm/startedAt': now() + RL.COUNTDOWN_MS, 'm/roster': roster })
      .then(function () { invited = {}; publishHub(); })
      .catch(function () { notice('Could not start the game.', true); $('icStart').disabled = false; $('icAgain').disabled = false; });
  }

  // ---------- a round on this screen ----------
  function beginRound() {
    var ids = Object.keys(M.roster || {}).sort(), idx = ids.indexOf(me.id);
    clearTimeout(nextTimer);
    R = { round: M.round, startedAt: M.startedAt, ids: ids, over: false, winner: '', status: null };
    L = null; charge.on = false; puffs = [];
    if (idx >= 0 && !locked) {
      L = RU.newSim(idx, ids.length); L.ot = 0; L.fallAt = 0;
      ownRef.update(ident({ r: R.round, x: r2(L.x), y: r2(L.y), vx: 0, vy: 0, w: 0, l: 0, o: null, why: null, ot: null, ts: TS() }));
    }
    P.forEach(function (p) { if (p.id !== me.id) { p.dx = p.x || 0; p.dy = p.y || 0; } });
    $('icAgain').hidden = true; $('icAgain').disabled = false;
    setupCanvas(); show('icRoom', false); show('icGame', true); startLoop(); drawList(); setStatus();
    try { canvas.focus(); } catch (e) {}
    checkEnd();
  }
  function getPlayer(id) {
    if (id === me.id) return L ? { present: true, r: R.round, o: !!L.out, why: L.out, ot: L.ot } : (P.get(id) ? { present: active(P.get(id)), r: P.get(id).r, o: P.get(id).o, why: P.get(id).why, ot: P.get(id).ot } : null);
    var p = P.get(id);
    return p ? { present: active(p), r: p.r, o: p.o, why: p.why, ot: p.ot } : null;
  }
  function checkEnd() {
    if (!R || R.over || !playersLoaded) return;
    var st = RU.roundStatus(R.ids, getPlayer, R.round, now(), R.startedAt);
    R.status = st;
    // The result must hold steady for a moment before it is final, so one late or out-of-order update can never end a round early.
    if (!st.over) { R.overSince = 0; return; }
    if (!R.overSince) { R.overSince = Date.now(); return; }
    if (Date.now() - R.overSince < OVER_HOLD_MS) return;
    R.over = true; R.winner = st.winner; R.overAt = Date.now();
    drawList(); setStatus();
    // The host starts the next round by himself after a few seconds (or sooner with the button).
    if (hostId === me.id) {
      $('icAgain').hidden = false;
      var round = R.round;
      clearTimeout(nextTimer);
      nextTimer = setTimeout(function () { if (R && R.round === round && roomRef && hostId === me.id) hostStart(); }, NEXT_ROUND_MS);
    }
  }
  function nameOf(id) { if (id === me.id) return me.name; var p = P.get(id); return p && p.n || 'A player'; }

  function setStatus() {
    var el = $('icStatus'), msg = '', cls = 'ic-status';
    if (!R) return;
    var t = now(), toStart = R.startedAt - t;
    if (R.over) {
      var won = R.winner === me.id;
      msg = R.winner ? (won ? '🏆 You win! Last one spinning on the ice!' : '🏆 ' + nameOf(R.winner) + ' wins!') : 'Nobody is left on the ice.';
      msg += hostId === me.id ? ' Next round starts in a moment.' : ' The next round starts in a moment.';
      cls += ' win';
    } else if (!L) { msg = '👀 You are watching this round. You will play in the next one.'; }
    else if (toStart > 0) { msg = 'Get ready… ' + Math.ceil(toStart / 1000); }
    else if (L.out) { msg = L.out === 'edge' ? '💦 You slid off the ice! Watching until a winner is decided.' : '😵 Your dreidel stopped spinning! Watching until a winner is decided.'; cls += ' out'; }
    else if (!L.launched) { msg = charge.on ? 'Charging… let go to spin!' : 'Hold to charge, let go to spin!'; }
    else { msg = 'Spinning! Tap to nudge back toward the middle.'; }
    if (msg !== lastStatus || el.className !== cls) { el.textContent = msg; el.className = cls; lastStatus = msg; }
  }

  // The live list: who is still on the ice, who is out, and who is only watching.
  function drawList() {
    if (!R) return;
    var list = $('icList'), st = R.status || RU.roundStatus(R.ids, getPlayer, R.round, now(), R.startedAt);
    list.replaceChildren();
    var rows = [];
    st.alive.forEach(function (id) { rows.push({ id: id, alive: true }); });
    st.out.forEach(function (o) { rows.push({ id: o.id, alive: false, why: o.why }); });
    rows.sort(function (a, b) { return (b.alive ? 1 : 0) - (a.alive ? 1 : 0); });
    $('icListTitle').textContent = R.over ? 'Final result' : 'Still on the ice: ' + st.alive.length + ' of ' + R.ids.length;
    rows.forEach(function (r) {
      var p = r.id === me.id ? null : P.get(r.id), w = r.id === me.id ? (L ? L.w : 0) : (p ? p.w : 0), launched = r.id === me.id ? (L && L.launched) : (p && p.l);
      var li = text('li', (r.id === me.id ? 'me ' : '') + (r.alive ? '' : 'out ') + (R.over && r.id === R.winner ? 'win' : ''));
      li.setAttribute('data-id', r.id); li.setAttribute('data-state', r.alive ? 'in' : 'out');
      li.append(dotEl(colorOf(r.id)), text('span', 'nm', (R.over && r.id === R.winner ? '🏆 ' : '') + nameOf(r.id) + (r.id === me.id ? ' (you)' : '')),
        text('span', 'st', r.alive ? (launched ? 'spinning' : 'getting ready') : (r.why === 'edge' ? 'slid off' : r.why === 'stopped' ? 'stopped' : 'left')));
      list.appendChild(li);
    });
    var watchers = [];
    P.forEach(function (p) { if (R.ids.indexOf(p.id) < 0 && (active(p) || p.id === me.id)) watchers.push(p.id === me.id ? me.name + ' (you)' : p.n); });
    if (R.ids.indexOf(me.id) < 0 && !P.has(me.id)) watchers.push(me.name + ' (you)');
    $('icWatching').textContent = watchers.length ? '👀 Watching: ' + watchers.join(', ') : '';
  }

  // ---------- input: hold to charge, let go to spin, tap to nudge ----------
  function press() {
    if (!R || !L || R.over || L.out || locked) return;
    if (now() < R.startedAt) return;
    if (!L.launched) { if (!charge.on) { charge.on = true; charge.at = now(); } return; }
    if (RU.nudge(L, now())) { puffs.push({ x: L.x, y: L.y, t: Date.now() }); writeOwn(true); }
  }
  function release() {
    if (!charge.on) return;
    charge.on = false;
    if (R && L && !L.launched && !L.out && !R.over) doLaunch(RU.powerFor(now() - charge.at));
  }
  function doLaunch(p) {
    RU.launch(L, p, Math.random() * Math.PI * 2);
    writeOwn(true); setStatus();
  }
  function bindInput() {
    var rink = $('icRink');
    rink.addEventListener('pointerdown', function (e) { e.preventDefault(); try { rink.setPointerCapture(e.pointerId); } catch (x) {} press(); });
    rink.addEventListener('pointerup', function () { release(); });
    rink.addEventListener('pointercancel', function () { release(); });
    rink.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('keydown', function (e) {
      if (e.code !== 'Space' || !R || $('icGame').hidden) return;
      var tag = (e.target && e.target.tagName) || ''; if (/INPUT|TEXTAREA|SELECT|BUTTON/.test(tag)) return;
      e.preventDefault(); if (e.repeat || keys.space) return; keys.space = true; press();
    });
    document.addEventListener('keyup', function (e) { if (e.code !== 'Space') return; keys.space = false; release(); });
    window.addEventListener('blur', function () { keys.space = false; release(); });
  }

  // ---------- the loop ----------
  function startLoop() { stopLoop(); lastT = performance.now(); acc = 0; raf = requestAnimationFrame(frame); }
  function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    var dt = Math.min(0.1, (t - lastT) / 1000); lastT = t; acc += dt;
    var STEP = 1 / 120;
    while (acc >= STEP) { acc -= STEP; simStep(STEP); }
    var nowMs = now();
    if (L && !L.launched && !L.out && R && !R.over && nowMs >= R.startedAt + RL.LAUNCH_MS) { var pw = charge.on ? RU.powerFor(nowMs - charge.at) : RL.AUTO_POWER; charge.on = false; doLaunch(pw); }
    if (L && L.launched && !L.out && nowMs - lastWrite >= WRITE_MS) writeOwn(false);
    checkEnd();
    render(nowMs);
    updateMeters(nowMs); setStatus();
  }
  function simStep(dt) {
    if (!L || !R || R.over || R.overSince) return;   // the moment the round looks decided, the last dreidel stops where it is
    if (L.launched && !L.out) {
      RU.step(L, dt);
      if (L.out) { L.ot = now(); L.fallAt = Date.now(); charge.on = false; writeOwn(true); drawList(); }
    }
  }
  function writeOwn(force) {
    if (!ownRef || !L || !R) return;
    var t = Date.now(); if (!force && t - lastWrite < WRITE_MS) return; lastWrite = t;
    ownRef.update(ownState()).catch(function () {});
  }
  var lastMeter = '';
  function updateMeters(nowMs) {
    var pw = 0, sp = 0, help = '';
    if (R && L) {
      pw = L.launched ? L.power : (charge.on ? RU.powerFor(nowMs - charge.at) : 0);
      sp = L.launched ? Math.max(0, Math.min(1, L.w)) : 0;
      help = R.over ? '' : L.out ? 'You are out. Watch the others!' : !L.launched ? 'Hold the mouse, a finger or the space bar to charge. Let go to spin. A strong spin lasts longer but slides faster.' : 'Tap (or press space) to nudge toward the middle. Each nudge slows your spin a little.';
    } else if (R) help = 'You are watching. Join the next round!';
    var key = Math.round(pw * 100) + ':' + Math.round(sp * 100) + ':' + help;
    if (key === lastMeter) return; lastMeter = key;
    $('icPower').style.width = Math.round(pw * 100) + '%'; $('icSpin').style.width = Math.round(sp * 100) + '%';
    $('icHelp').textContent = help;
  }

  // ---------- drawing ----------
  function setupCanvas() {
    canvas = $('icCanvas'); ctx = canvas.getContext('2d');
    if (!flakes.length) for (var i = 0; i < 70; i++) flakes.push({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 1.8, v: 0.02 + Math.random() * 0.05, ph: Math.random() * 6.28 });
    var fit = function () {
      var rink = $('icRink'); dpr = Math.min(2, window.devicePixelRatio || 1);
      cw = Math.max(50, rink.clientWidth); ch = Math.max(50, rink.clientHeight);
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); back = null;
    };
    fit();
  }
  function unit() { return Math.min(cw, ch) / (2 * (RL.RINK_R + 1.3)); }
  function buildBack() {
    var c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
    var g = c.getContext('2d'), u = unit() * dpr, cx = c.width / 2, cy = c.height / 2, rr = RL.RINK_R * u;
    var w = g.createLinearGradient(0, 0, 0, c.height); w.addColorStop(0, '#06214a'); w.addColorStop(1, '#0d3f7d');
    g.fillStyle = w; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = 'rgba(160,210,255,.12)'; g.lineWidth = 1 * dpr;
    for (var y = 12 * dpr; y < c.height; y += 22 * dpr) { g.beginPath(); for (var x = 0; x <= c.width; x += 16 * dpr) g.lineTo(x, y + Math.sin(x / (22 * dpr) + y) * 3 * dpr); g.stroke(); }
    // snow bank around the ice
    g.beginPath(); g.arc(cx, cy, rr + 0.55 * u, 0, 7); g.fillStyle = '#f4fbff'; g.fill();
    g.beginPath(); g.arc(cx, cy, rr + 0.18 * u, 0, 7); g.fillStyle = '#b8dcf5'; g.fill();
    var ice = g.createRadialGradient(cx - rr * 0.25, cy - rr * 0.3, rr * 0.1, cx, cy, rr);
    ice.addColorStop(0, '#ffffff'); ice.addColorStop(0.55, '#dff1ff'); ice.addColorStop(1, '#a9d4f5');
    g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.fillStyle = ice; g.fill();
    g.save(); g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.clip();
    g.strokeStyle = 'rgba(70,140,205,.35)'; g.lineWidth = 2 * dpr;
    [3, 6, 9].forEach(function (k) { g.beginPath(); g.arc(cx, cy, k * u, 0, 7); g.stroke(); });
    g.strokeStyle = 'rgba(70,140,205,.45)'; g.lineWidth = 3 * dpr;   // a star of David in the middle
    [-Math.PI / 2, Math.PI / 2].forEach(function (a0) { g.beginPath(); for (var i = 0; i < 3; i++) { var a = a0 + i * Math.PI * 2 / 3; g.lineTo(cx + Math.cos(a) * 2.2 * u, cy + Math.sin(a) * 2.2 * u); } g.closePath(); g.stroke(); });
    var seed = 7; var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.2 * dpr;   // scratches on the ice
    for (var i = 0; i < 26; i++) { var a = rnd() * 6.28, d = rnd() * rr * 0.9, x0 = cx + Math.cos(a) * d, y0 = cy + Math.sin(a) * d, b = rnd() * 6.28, l = (0.5 + rnd() * 1.6) * u; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(b) * l, y0 + Math.sin(b) * l); g.stroke(); }
    g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 3 * dpr; g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.stroke();
    back = c;
  }
  function dreidelPos(id) {
    if (id === me.id && L) return { x: L.x, y: L.y };
    var p = P.get(id); if (!p) return null;
    var age = Math.min(0.4, (Date.now() - (p.t || 0)) / 1000), tx = (p.x || 0) + (p.vx || 0) * (p.o ? 0 : age), ty = (p.y || 0) + (p.vy || 0) * (p.o ? 0 : age);
    p.dx += (tx - p.dx) * 0.35; p.dy += (ty - p.dy) * 0.35;
    return { x: p.dx, y: p.dy };
  }
  function render(nowMs) {
    if (!ctx || !R) return;
    if (!back) buildBack();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(back, 0, 0);
    var u = unit() * dpr, cx = canvas.width / 2, cy = canvas.height / 2, tsec = Date.now() / 1000;
    // dreidels: the ones still spinning on top, the fallen ones underneath
    var items = [];
    R.ids.forEach(function (id) {
      var pos = dreidelPos(id); if (!pos) return;
      var self = id === me.id && L, p = P.get(id);
      var w = self ? L.w : (p ? p.w : 0), out = self ? L.out : (p && p.o ? (p.why || 'edge') : ''), launched = self ? L.launched : (p && p.l);
      var fallT = out ? (Date.now() - (self ? (L.fallAt || Date.now()) : (p.outSeen || Date.now()))) / 1000 : 0;
      items.push({ id: id, x: pos.x, y: pos.y, w: w, out: out, launched: !!launched, fall: fallT, me: id === me.id });
    });
    items.sort(function (a, b) { return (a.out ? 0 : 1) - (b.out ? 0 : 1); });
    items.forEach(function (it) { drawDreidel(it, u, cx, cy, tsec); });
    puffs = puffs.filter(function (p) { return Date.now() - p.t < 450; });
    puffs.forEach(function (p) { var k = (Date.now() - p.t) / 450; ctx.strokeStyle = 'rgba(255,255,255,' + (0.9 - k * 0.9) + ')'; ctx.lineWidth = 3 * dpr; ctx.beginPath(); ctx.arc(cx + p.x * u, cy + p.y * u, (0.7 + k * 1.3) * u, 0, 7); ctx.stroke(); });
    // snow falling over everything on the canvas
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    flakes.forEach(function (f) {
      var fy = (f.y + tsec * f.v) % 1, fx = (f.x + Math.sin(tsec * 0.6 + f.ph) * 0.015) % 1;
      ctx.beginPath(); ctx.arc(fx * canvas.width, fy * canvas.height, f.s * dpr, 0, 7); ctx.fill();
    });
  }
  function drawDreidel(it, u, cx, cy, tsec) {
    var color = colorOf(it.id), rad = 0.62 * u, x = cx + it.x * u, y = cy + it.y * u;
    var spinRate = 4 + it.w * 34, ang = it.launched ? (tsec * spinRate) % (Math.PI * 2) : 0.4, alpha = 1, sy = 1, size = 1;
    if (it.out === 'edge') { var k = Math.min(1, it.fall / 0.8); size = 1 - 0.6 * k; alpha = 1 - k; }
    else if (it.out === 'stopped') { sy = 0.62; alpha = it.fall > 1.2 ? 0.45 : 1; ang = 0.7; }
    if (alpha <= 0.02) return;
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.scale(size, size * sy);
    ctx.fillStyle = 'rgba(8,40,90,.28)'; ctx.beginPath(); ctx.ellipse(rad * 0.3, rad * 0.55, rad * 1.1, rad * 0.55, 0, 0, 7); ctx.fill();
    if (it.me && !it.out) { ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 3 * dpr; ctx.beginPath(); ctx.arc(0, 0, rad * 1.55, 0, 7); ctx.stroke(); }
    if (it.launched && !it.out) { ctx.strokeStyle = 'rgba(255,255,255,' + (0.25 + it.w * 0.5) + ')'; ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.arc(0, 0, rad * (1.15 + Math.sin(tsec * 9 + it.x) * 0.05), 0, 7); ctx.stroke(); }
    ctx.rotate(ang);
    ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5 * dpr;
    ctx.beginPath(); ctx.rect(-rad, -rad, rad * 2, rad * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.beginPath(); ctx.rect(-rad * 0.62, -rad * 0.62, rad * 1.24, rad * 1.24); ctx.fill();
    ctx.rotate(-ang);
    ctx.fillStyle = '#fff'; ctx.font = 'bold ' + Math.round(rad * 1.15) + 'px "Segoe UI",Arial,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(LETTERS[Math.floor(((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI / 2)) % 4], 0, 1);
    ctx.restore();
    if (alpha > 0.25) {
      ctx.save(); ctx.globalAlpha = Math.min(1, alpha); ctx.font = 'bold ' + Math.round(12 * dpr) + 'px "Segoe UI",Arial,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      var nm = nameOf(it.id); ctx.lineWidth = 3.5 * dpr; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.strokeText(nm, x, y + rad * 1.35); ctx.fillStyle = '#0b2a55'; ctx.fillText(nm, x, y + rad * 1.35); ctx.restore();
    }
  }

  start();
})();
