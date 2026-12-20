'use strict';

const crypto = require('node:crypto');
const admin = require('firebase-admin');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const core = require('./multiplayer-games-core.cjs');
const matchmaking = require('./multiplayer-matchmaking-core.cjs');
const pointsCore = require('./multiplayer-game-points-core.cjs');
const switchesCore = require('./multiplayer-game-switches-core.cjs');
const gameCenter = require('./game-center-balance-core.cjs'); // game points live in the Game Center balance only, never Student Rewards
const { allowsMultiplayer, dayStatus } = require('./multiplayer-lock-policy.cjs');
const lockAllow = require('./lock-allow-server.cjs');
const { featureLockedForClass } = require('./student-locks-core.cjs');
const arcadeOpen = require('./arcade-open-policy.cjs');
// The one lock (step 5). Off until switch day: with the switch off every check below is exactly as before.
const oneLockServer = require('./one-lock-server.cjs');
const dbStore = db => ({ get: async path => (await db.ref(path).get()).val() });
const { readLightClass, readLightClassFromDb } = require('./class-light-read.cjs'); // never the boys' saved words etc. (download size)

if (!admin.apps.length) admin.initializeApp();

const OPTIONS = { region: 'us-central1', memory: '256MiB', maxInstances: 20 };
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_SPECTATORS = 12;
// How long a player who left mid-game has to come back before classmates may continue without them.
const AWAY_GRACE_MS = 45_000;
// A player whose page has sent no sign of life for this long is treated as gone: the others may continue without him.
const SILENT_MS = 30_000;
// A boy whose game tab is in the background (looking at Zoom) reports in rarely: browsers slow or freeze background timers. He tells the
// server he is hidden, and then he counts as present for much longer.
const HIDDEN_SILENT_MS = 10 * 60_000;
const twoPlayerGame = gameKey => core.gameConfig(gameKey)?.maxPlayers === 2;
const activeQueue = room => (Array.isArray(room.winnerQueue) ? room.winnerQueue : []).filter(id => room.spectators?.[id]);
const now = () => Date.now();
// Play the winner: the winner keeps the table, so count each win in the room.
const NEXT_CHALLENGER_DELAY_MS = 10_000;
// A boy who joined a started turn-based game is seated when the round has been over for this long (the others read the result first).
const QUEUED_ROUND_DELAY_MS = 6_000;
const waitingEntries = room => Object.entries(room.waiting || {}).filter(([, w]) => w)
  .sort((a, b) => (a[1].queuedAt || 0) - (b[1].queuedAt || 0) || a[0].localeCompare(b[0]));
// Rooms a boy may be offered while the game is already going. Games against the computer stay private.
const startedAndJoinable = room => ['playing', 'countdown'].includes(room.state) && room.computerOpponent !== true;
function recordWin(room, game) {
  if (!game?.finished || game.draw || !game.winner || !room.players?.[game.winner]) return;
  room.wins = room.wins && typeof room.wins === 'object' ? room.wins : {};
  room.wins[game.winner] = (Number(room.wins[game.winner]) || 0) + 1;
}
const safeName = value => String(value || 'Classmate').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 32) || 'Classmate';
// A room lives under the boy's own class (`classes/<id>`) or, when the teacher linked classes, under the shared lobby
// (`lobbies/<lobbyId>`). Pass a plain class id or a scope string from scopeOf().
const scopeSeg = scope => (String(scope).includes('/') ? String(scope) : `classes/${scope}`);
const scopeOf = actor => actor.scope || `classes/${actor.classId}`;
const paths = (workspaceId, classId, roomCode) => ({
  privateRoom: `b3Private/multiplayerGames/workspaces/${workspaceId}/${scopeSeg(classId)}/rooms/${roomCode}`,
  privateHands: `b3Private/multiplayerGames/workspaces/${workspaceId}/${scopeSeg(classId)}/rooms/${roomCode}/hands`,
  publicRoom: `multiplayerCenter/workspaces/${workspaceId}/${scopeSeg(classId)}/strategyRooms/${roomCode}`,
  seen: `multiplayerCenter/workspaces/${workspaceId}/${scopeSeg(classId)}/strategySeen/${roomCode}`,
  invite: `multiplayerCenter/workspaces/${workspaceId}/${scopeSeg(classId)}/rooms/arcade-${roomCode}`,
});

async function reserveMatchmakingRoom(db, path, candidate, gameKey, actorId) {
  const result = await db.ref(path).transaction(current => current == null ? candidate : undefined);
  const saved = result.snapshot.val();
  if (result.committed) return { created: true, room: saved };
  if (saved?.gameKey !== gameKey || saved?.host !== actorId || saved?.matchmaking !== true) {
    throw new HttpsError('already-exists', 'The reserved game room is unavailable.');
  }
  return { created: false, room: saved };
}

async function publishMatchmakingMirror(db, path, value, version) {
  await db.ref(path).transaction(current => {
    if (current && Number(current.updatedAt || 0) > version) return undefined;
    return value;
  });
}

// ── Linked classes (shared game lobby) ──────────────────────────────────────────────────────────────────────────
// A teacher can link classes (for example B3 ET and B3 WT) so their boys share one game lobby. Links are written only by
// this server (set-lobby-link): multiplayerCenter/workspaces/<ws>/lobbyLinks/<lobbyId> = { name, classes: {id: true},
// teachers: {uid: true} } and lobbyOf/<classId> = <lobbyId>. An unlinked class keeps its own class-scoped lobby.
// Locks, access and game points always stay with the boy's own class.
async function resolveLobby(db, workspaceId, classId) {
  const own = { scope: `classes/${classId}`, lobbyId: null, classIds: [classId] };
  const base = `multiplayerCenter/workspaces/${workspaceId}`;
  const lobbyId = (await db.ref(`${base}/lobbyOf/${classId}`).get()).val();
  if (!SAFE_ID.test(String(lobbyId || ''))) return own;
  const link = (await db.ref(`${base}/lobbyLinks/${lobbyId}`).get()).val();
  const ids = Object.keys(link?.classes || {}).filter(id => SAFE_ID.test(id) && link.classes[id] === true);
  if (!ids.includes(classId) || ids.length < 2) return own;
  return { scope: `lobbies/${lobbyId}`, lobbyId, classIds: ids.sort() };
}

// Active members of every class in the actor's lobby, keyed by student id.
async function lobbyMembers(db, actor) {
  const ids = actor.lobbyClassIds?.length ? actor.lobbyClassIds : [actor.classId];
  const rows = await Promise.all(ids.map(async id => {
    const members = (await db.ref(`b3Games/workspaces/${actor.workspaceId}/classes/${id}/members`).get()).val() || {};
    return Object.fromEntries(Object.entries(members).map(([studentId, member]) => [studentId, { ...member, classId: id }]));
  }));
  return Object.assign({}, ...rows);
}

// The school-wide defaults the owner set (multiplayerCenter/workspaces/<w>/schoolDefaults and gameGroups), shaped like the
// policy's state.school. Missing or unreadable data is simply empty (nothing opened, no limit).
async function readSchoolDefaults(store, workspaceId) {
  const base = `multiplayerCenter/workspaces/${workspaceId}`;
  const [defaults, groups] = await Promise.all([store.get(`${base}/schoolDefaults`).catch(() => null), store.get(`${base}/gameGroups`).catch(() => null)]);
  return { defaultOn: defaults?.defaultOn || {}, dailyMinutes: defaults?.dailyMinutes || {}, groups: groups || {} };
}

// Is the Arcade closed for the boys of this class right now? ONE answer for everything a boy can do here: the site lock, the
// class lock from Class Access (locked, schedule, timed unlock, starred tool), the tool switched off for the class, the
// teacher's "Lock Games" button in the Arcade, and the older Locks-panel record. Pass `settings` / `classRow` when the caller
// already read them. Unreadable data counts as locked (the server never opens the Arcade because a read failed).
async function classGamesLocked(db, workspaceId, classId, { settings, classRow, studentId = '' } = {}) {
  if (!SAFE_ID.test(String(classId || ''))) return true;
  try {
    const store = { get: async path => (await db.ref(path).get()).val() };
    // The one lock, once switched on: the Arcade is open for a boy when at least one game is open for HIM (all his classes asked).
    // Without a boy (the classmates list) the class's own answer is used; each boy's own calls are still checked for him.
    if (await oneLockServer.isOn(store, workspaceId, classId)) {
      const verdict = studentId
        ? await oneLockServer.forBoy(store, { workspaceId, studentId, classId, item: 'multiplayer-center' })
        : await oneLockServer.forClass(store, { workspaceId, classId, item: 'multiplayer-center' });
      return verdict.open !== true;
    }
    const arcadeBase = `multiplayerCenter/workspaces/${workspaceId}/classes/${classId}`;
    const [siteSettings, row, flag, itemAccess, school, lock, schedule] = await Promise.all([
      settings !== undefined ? settings : store.get('b3Games/siteSettings'),
      classRow !== undefined ? classRow : readLightClass(store.get, workspaceId, classId),
      store.get(`${arcadeBase}/gamesLocked`),
      store.get(`${arcadeBase}/itemAccess`),
      readSchoolDefaults(store, workspaceId),
      featureLockedForClass(store, classId, 'multiplayer-center', Date.now(), workspaceId),
      store.get(`${arcadeBase}/schedule`),
    ]);
    // The class times (class-day.cjs): in class the class is locked, in the breaks it is open.
    const lockRow = { ...(row || {}), schedule };
    // Every game is CLOSED by default every day (arcade-open-policy.cjs); the Arcade is open when the teacher has opened at least one
    // game (one tap, a timer, or a game set to open by default). The old hard lock and the Locks-panel lock still close it; a temporary unlock from the Locks panel
    // is the teacher opening it, so it counts as open.
    // Outside the school day every game is open except what the teacher closed.
    const state = { gamesLocked: flag, itemAccess, school, free: dayStatus({ classId, settings: siteSettings || {}, classRow: lockRow, game: true }).free };
    if (flag === true) return true;
    // "Allow now": the class is locked but the teacher let a game through, so the Arcade is reachable (assertGameOn keeps
    // every other game closed). Before the Locks-panel lock, because the big LOCK button locks the class AND every tool there.
    if (lockAllow.anyGameThrough({ classId, settings: siteSettings || {}, classRow: lockRow, itemAccess, date: new Date() })) return false;
    if (lock.locked) return true;
    if (!arcadeOpen.anyGameOpen(state, Date.now()) && lock.state?.kind !== 'override-open') return true;
    return !allowsMultiplayer({ actorRole: 'student', classId, studentId, settings: siteSettings || {}, classRow: lockRow });
  } catch (error) { return true; }
}

// Classes of the actor's lobby where the Arcade is locked right now (see classGamesLocked). A locked boy is never offered as a
// classmate, never gets an invitation and his games are hidden from the others; his class's lock is checked on every call, so
// when it ends he is back at once.
async function lockedLobbyClassIds(db, actor) {
  const ids = actor.lobbyClassIds?.length ? actor.lobbyClassIds : [actor.classId];
  const settings = (await db.ref('b3Games/siteSettings').get()).val() || {};
  const locked = new Set();
  await Promise.all(ids.map(async id => { if (await classGamesLocked(db, actor.workspaceId, id, { settings })) locked.add(id); }));
  return locked;
}

// Members of the lobby who can be invited or listed right now: active, allowed, and not locked out of the Arcade.
function availableForGames(member, lockedClasses) {
  return Boolean(member) && member.active !== false && member.toolAccess?.['multiplayer-center'] !== false && !lockedClasses.has(member.classId);
}

async function authorizeActor(request, db, requestedWorkspace, requestedClassId) {
  const token = request.auth?.token;
  const studentId = String(token?.b3StudentId || '');
  const classId = String(requestedClassId || token?.b3ClassId || '');
  if (!SAFE_ID.test(classId) || !SAFE_ID.test(requestedWorkspace || '')) throw new HttpsError('permission-denied', 'Choose an assigned class to play.');
  let member = null, cls = null, actorRole = 'student', participantId = studentId, name = '', ownerFlag = false, teacherUid = '';
  if (studentId) {
    if (!SAFE_ID.test(studentId)) throw new HttpsError('permission-denied', 'Your active class membership is required.');
    const membershipKey = `${requestedWorkspace}_${classId}`;
    if (String(token?.b3ClassId || '') !== classId) throw new HttpsError('permission-denied', 'Your active class membership is required.');
    const [membershipSnap, classRow] = await Promise.all([
      db.ref(`b3Games/students/${studentId}/memberships/${membershipKey}`).get(),
      readLightClassFromDb(db, requestedWorkspace, classId),
    ]);
    const membership = membershipSnap.val();
    cls = classRow;
    member = cls?.members?.[studentId];
    if (!membership || membership.active === false || membership.classId !== classId || membership.workspaceId !== requestedWorkspace ||
        !cls || cls.active === false || !member || member.active === false) {
      throw new HttpsError('permission-denied', 'Your active class membership is required.');
    }
    name = safeName(token?.b3StudentName || member.name);
  } else {
    const uid = String(request.auth?.uid || '');
    if (!uid || !SAFE_ID.test(uid)) throw new HttpsError('permission-denied', 'Sign in with an authorized teacher account.');
    const [teacherSnap, classRow] = await Promise.all([
      db.ref(`b3Games/workspaces/${requestedWorkspace}/teachers/${uid}`).get(),
      readLightClassFromDb(db, requestedWorkspace, classId),
    ]);
    const teacher = teacherSnap?.val();
    const ownerMode = teacher?.role === 'owner';
    const admin = ownerMode ? (await db.ref(`b3Games/admins/${uid}`).get()).val() : null;
    const assignedTeacher = teacher?.role === 'teacher' && teacher.classIds?.[classId] === true;
    const authorizedOwner = ownerMode && admin && admin.active !== false;
    if (!teacher || teacher.active !== true ||
        !(assignedTeacher || authorizedOwner)) {
      throw new HttpsError('permission-denied', 'An active teacher assignment for this class is required.');
    }
    participantId = `teacher_${uid}`;
    ownerFlag = Boolean(authorizedOwner); teacherUid = uid;
    if (!SAFE_ID.test(participantId)) throw new HttpsError('permission-denied', 'This teacher account cannot join the game.');
    actorRole = 'teacher';
    name = safeName(teacher.displayName || token?.name || 'Teacher');
    cls = classRow;
  }
  const legacySettingsSnap = await db.ref('b3Games/siteSettings').get();
  if (!cls || cls.active === false) throw new HttpsError('permission-denied', 'Your active class membership is required.');
  if (actorRole === 'teacher' && cls?.teacherIds?.[request.auth.uid] !== true) {
    throw new HttpsError('permission-denied', 'This teacher is not assigned to the selected class.');
  }
  const legacySettings = legacySettingsSnap?.val() || {};
  const centerEnabled = ['et', 'wt'].includes(classId)
    ? legacySettings.games?.['multiplayer-center'] !== false && legacySettings.classGames?.[classId]?.['multiplayer-center'] !== false
    : cls.toolGrants?.['multiplayer-center'] === true;
  if (!centerEnabled || actorRole === 'student' && member?.toolAccess?.['multiplayer-center'] === false) {
    throw new HttpsError('permission-denied', 'Ask your teacher to turn on Multiplayer Center.');
  }
  // The class times belong to the class's lock (class-day.cjs): everything that asks "is the class locked?" gets them with the class.
  const classTimes = (await db.ref(`multiplayerCenter/workspaces/${requestedWorkspace}/classes/${classId}/schedule`).get())?.val?.() ?? null;
  const lobby = await resolveLobby(db, requestedWorkspace, classId);
  return { studentId: participantId, participantId, actorRole, classId, workspaceId: requestedWorkspace, name,
    lockSettings: legacySettings, classRow: { ...cls, schedule: classTimes }, className: safeName(cls.name || classId),
    scope: lobby.scope, lobbyId: lobby.lobbyId, lobbyClassIds: lobby.classIds, ownerMode: ownerFlag, teacherUid };
}

function roomPublic(gameKey, room, state, timestamp) {
  const view = core.publicView(gameKey, state, room, timestamp);
  view.allowSpectators = room.allowSpectators === true;
  view.spectators = Object.entries(room.spectators || {}).map(([studentId, spectator]) => ({ studentId, name: spectator.name }));
  view.winnerQueue = activeQueue(room);
  view.wins = Object.fromEntries(Object.entries(room.wins || {}).map(([id, count]) => [id, Number(count) || 0]));
  view.invitedStudentId = room.invitedStudentId || null;
  view.invitedStudentName = room.invitedStudentName || null;
  view.round = room.round || 1;
  view.waiting = waitingEntries(room).map(([studentId, w]) => ({ studentId, name: safeName(w.name) }));
  view.lateJoin = core.lateJoinMode(gameKey);
  if (room.state === 'finished' && room.finishedAt) view.finishedAt = Number(room.finishedAt);
  if (room.state === 'countdown' && Number.isFinite(Number(room.countdownAt))) view.countdownAt = Number(room.countdownAt);
  if (room.state === 'playing') {
    const away = Object.entries(room.players || {})
      .filter(([, player]) => player && player.active === false && player.role !== 'computer')
      .map(([studentId, player]) => ({ studentId, name: safeName(player.name), leftAt: Number(player.leftAt) || 0 }));
    if (away.length) { view.awayPlayers = away; view.awayGraceMs = AWAY_GRACE_MS; }
  }
  if (room.forfeitBy) view.forfeitBy = room.forfeitBy;
  return view;
}

function inviteSummary(gameKey, room, state, timestamp) {
  const config = core.gameConfig(gameKey);
  return {
    host: room.host, hostName: room.hostName, hostRole: room.players?.[room.host]?.role || 'student', hostClassId: room.hostClassId || null, gameKey,
    gameName: config.name, gameUrl: '../multiplayer/game.html?game=' + encodeURIComponent(gameKey),
    roomCode: room.roomCode, state: room.state, playerCount: core.participantIds(room.players).length,
    maxPlayers: config.maxPlayers, allowSpectators: room.allowSpectators === true,
    spectatorCount: Object.keys(room.spectators || {}).length, queueCount: activeQueue(room).length,
    lateJoin: core.lateJoinMode(gameKey), waitingCount: waitingEntries(room).length, computerOpponent: room.computerOpponent === true,
    invitedStudentId: room.invitedStudentId || null, invitedStudentName: room.invitedStudentName || null,
    createdAt: room.createdAt, updatedAt: timestamp,
  };
}

// How long a room may sit unused before it leaves everyone's lobby: a waiting room nobody touches, a game nobody moves in.
const LOBBY_IDLE_MS = 10 * 60 * 1000;
const PLAYING_IDLE_MS = 15 * 60 * 1000;
const staleRoom = (room, at = now()) => {
  const age = at - Number(room?.updatedAt || room?.createdAt || 0);
  if (!room || ['closed', 'finished'].includes(room.state)) return true;
  if (room.state === 'lobby') return age >= LOBBY_IDLE_MS;
  return age >= PLAYING_IDLE_MS;
};
async function cleanupStaleRooms(db, actor) {
  const classPath = `multiplayerCenter/workspaces/${actor.workspaceId}/${scopeOf(actor)}`;
  const base = `${classPath}/rooms`;
  const cutoff = now() - LOBBY_IDLE_MS;
  const stale = await db.ref(base).orderByChild('updatedAt').endAt(cutoff).limitToFirst(50).get();
  const updates = {};
  const entries = Object.entries(stale.val() || {}).filter(([key, row]) => key.startsWith('arcade-') && core.gameConfig(row?.gameKey));
  for (const [key, summary] of entries) {
    const roomCode = String(summary.roomCode || '');
    if (!SAFE_ID.test(roomCode)) { updates[`${base}/${key}`] = null; continue; }
    const p = paths(actor.workspaceId, scopeOf(actor), roomCode);
    const snapshot = await db.ref(p.privateRoom).get();
    const room = snapshot.val();
    if (!room || staleRoom(room)) {
      // Nobody is using it any more: the room leaves the lobby and anyone still on its page is told it closed.
      updates[p.privateRoom] = null;
      updates[p.publicRoom] = null;
      updates[p.seen] = null;
      updates[p.invite] = null;
    } else if (room.state !== 'lobby') updates[p.invite] = null;
  }
  const oldRooms = await db.ref(`${classPath}/strategyRooms`).orderByChild('updatedAt').endAt(cutoff).limitToFirst(50).get();
  for (const [roomCode, room] of Object.entries(oldRooms.val() || {})) {
    if (!room || !core.gameConfig(room.gameKey)) continue;
    if (!SAFE_ID.test(roomCode) || !staleRoom(room)) continue;
    const p = paths(actor.workspaceId, scopeOf(actor), roomCode);
    updates[p.publicRoom] = null;
    updates[p.privateRoom] = null;
    updates[p.seen] = null;
    updates[p.invite] = null;
  }
  if (Object.keys(updates).length) await db.ref().update(updates);
  return { cleaned: entries.length };
}

function projectPlayerSecrets(gameKey, state, players) {
  const updates = {};
  for (const studentId of Object.keys(players || {})) {
    updates[`players/${studentId}`] = core.privateView(gameKey, state, studentId);
  }
  return updates;
}

async function publishRoom(db, gameKey, room, state, p, beforeRoom) {
  const timestamp = now();
  const writes = {
    [p.publicRoom]: roomPublic(gameKey, room, state, timestamp),
    [p.invite]: room.state === 'lobby' || room.allowSpectators && room.state === 'playing' || startedAndJoinable(room)
      ? inviteSummary(gameKey, room, state, timestamp) : null,
  };
  const ids = new Set([...Object.keys(beforeRoom?.players || {}), ...Object.keys(room.players || {})]);
  for (const studentId of ids) {
    const previous = beforeRoom?.players?.[studentId]?.active === false
      ? {}
      : core.privateView(gameKey, beforeRoom?.game || {}, studentId);
    const next = !room.players?.[studentId] || room.players[studentId].active === false || ['closed', 'finished'].includes(room.state)
      ? {} : core.privateView(gameKey, state, studentId);
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      writes[p.privateHands + '/' + studentId] = Object.keys(next).length ? next : null;
    }
  }
  await db.ref().update(writes);
}

// One open game per boy. The room he hosts is remembered here (server-only data) so opening a new game, or joining a
// classmate's, closes the old one instead of leaving it in everyone's lobby.
const hostedPath = actor => `b3Private/multiplayerGames/workspaces/${actor.workspaceId}/${scopeOf(actor)}/hosted/${actor.studentId}`;
async function closeOwnOtherRooms(db, actor, keepCode = '') {
  if (actor.actorRole !== 'student' || !SAFE_ID.test(String(actor.studentId || ''))) return;
  let previous;
  try { previous = (await db.ref(hostedPath(actor)).get()).val(); } catch (error) { return; }
  if (!previous || previous.roomCode === keepCode || !SAFE_ID.test(String(previous.roomCode || '')) || !core.gameConfig(previous.gameKey)) return;
  try { await mutateRoom(db, actor, previous.gameKey, previous.roomCode, 'leave'); }
  catch (error) { /* already closed, or he is no longer in it: nothing to close */ }
  try { await db.ref(hostedPath(actor)).remove(); } catch (error) { /* the next call tries again */ }
}

async function newRoom(db, actor, gameKey, options = {}) {
  await cleanupStaleRooms(db, actor);
  const config = core.gameConfig(gameKey);
  if (!config) throw new HttpsError('invalid-argument', 'Unknown game.');
  const timestamp = now();
  let roomCode = String(options.roomCode || ''), p;
  if (roomCode) {
    if (!/^\d{6}$/.test(roomCode)) throw new HttpsError('invalid-argument', 'Invalid reserved room code.');
    p = paths(actor.workspaceId, scopeOf(actor), roomCode);
    const existing = (await db.ref(p.privateRoom).get()).val();
    if (existing) {
      if (existing.gameKey !== gameKey || existing.host !== actor.studentId) throw new HttpsError('already-exists', 'The reserved game room is unavailable.');
      if (options.matchmaking !== true) return { roomCode, public: roomPublic(gameKey, existing, existing.game, now()) };
    }
  } else {
    for (let attempts = 0; attempts < 8; attempts += 1) {
      roomCode = crypto.randomInt(100000, 1000000).toString();
      p = paths(actor.workspaceId, scopeOf(actor), roomCode);
      if (!(await db.ref(p.privateRoom).get()).exists()) break;
      roomCode = '';
    }
  }
  if (!roomCode) throw new HttpsError('resource-exhausted', 'Could not open a game room. Try again.');
  await closeOwnOtherRooms(db, actor, roomCode);
  const computerOpponent = options.computerOpponent === true;
  if (computerOpponent && (actor.actorRole !== 'student' || !core.supportsComputerOpponent(gameKey))) {
    throw new HttpsError('invalid-argument', 'Computer opponents are available for Tic Tac Toe, Connect 4 and the Dreidel games.');
  }
  const computerId = computerOpponent ? `computer_${roomCode}` : '';
  const players = { [actor.studentId]: { name: actor.name, role: actor.actorRole, active: true, joinedAt: timestamp } };
  if (computerOpponent) players[computerId] = { name: 'Computer', role: 'computer', active: true, joinedAt: timestamp + 1 };
  const room = {
    roomCode, gameKey, host: actor.studentId, hostName: actor.name, hostClassId: actor.classId, state: 'lobby', createdAt: timestamp,
    updatedAt: timestamp, awardId: crypto.randomUUID(), allowSpectators: twoPlayerGame(gameKey), round: 1, players,
    ...(computerOpponent ? { computerOpponent: true, computerId } : {}), ...(options.matchmaking === true ? { matchmaking: true } : {}),
    ...(options.autoStart === true ? { autoStart: true, invitedStudentId: options.invitedStudentId, invitedStudentName: options.invitedStudentName } : {}),
  };
  const state = core.createGameState(gameKey, room.players, { seed: crypto.randomInt(1, 0x7fffffff) });
  // The host's dreidel(s), chosen on the start menu (a bad list is ignored: he plays the default one).
  if (options.dreidels && core.dreidel.isDreidel(gameKey)) { try { core.setDreidelPick(gameKey, state, actor.studentId, options.dreidels); } catch (error) { /* default dreidel */ } }
  if (computerOpponent) { core.startGameState(gameKey, state, core.participantIds(room.players)); room.state = 'playing'; room.startedAt = timestamp; }
  const privateRoom = { ...room, game: state };
  let publishedRoom = privateRoom;
  let mirrorVersion = Number(privateRoom.updatedAt || timestamp);
  if (options.matchmaking === true) {
    // A queue match can trigger concurrent callable retries from its creator.
    // Reserve the shared room with a transaction so only one request installs
    // the initial state; retries return the winning room without resetting it.
    const reservation = await reserveMatchmakingRoom(db, p.privateRoom, privateRoom, gameKey, actor.studentId);
    publishedRoom = reservation.room;
    mirrorVersion = Number(publishedRoom.updatedAt || publishedRoom.createdAt || timestamp);
  }
  const publishedState = core.hydrateGameState(gameKey, publishedRoom.game);
  const publicSnapshot = roomPublic(gameKey, publishedRoom, publishedState, mirrorVersion);
  const inviteSnapshot = publishedRoom.state === 'lobby' || publishedRoom.allowSpectators && publishedRoom.state === 'playing' || startedAndJoinable(publishedRoom)
    ? inviteSummary(gameKey, publishedRoom, publishedState, mirrorVersion) : null;
  if (options.matchmaking === true) {
    // A creator retry repairs a failed/missing mirror from the latest room,
    // while the version-checked transactions reject any stale publication.
    await Promise.all([
      publishMatchmakingMirror(db, p.publicRoom, publicSnapshot, mirrorVersion),
      publishMatchmakingMirror(db, p.invite, inviteSnapshot, mirrorVersion),
    ]);
  } else {
    const multi = { [p.publicRoom]: publicSnapshot, [p.invite]: inviteSnapshot, [p.privateRoom]: privateRoom };
    const secret = core.privateView(gameKey, publishedState, actor.studentId);
    if (secret.hand?.length || secret.card?.board?.length) multi[p.privateHands + '/' + actor.studentId] = secret;
    await db.ref().update(multi);
  }
  if (actor.actorRole === 'student') {
    try { await db.ref(hostedPath(actor)).set({ roomCode, gameKey, at: now() }); } catch (error) { /* the room itself is saved */ }
  }
  return { roomCode, public: roomPublic(gameKey, publishedRoom, publishedState, now()) };
}

async function quickPlay(db, actor, gameKey) {
  if (actor.actorRole !== 'student') throw new HttpsError('permission-denied', 'Quick Play is for students.');
  if (!core.gameConfig(gameKey)) throw new HttpsError('invalid-argument', 'Unknown game.');
  const base = `b3Private/multiplayerGames/workspaces/${actor.workspaceId}/${scopeOf(actor)}`;
  const queuePath = `${base}/quickPlay/${gameKey}`;
  const nowAt = now();
  // A finished (or long-abandoned) earlier match must not keep sending the student back to that old room.
  const mine = (await db.ref(`${queuePath}/${actor.studentId}`).get()).val();
  if (mine?.status === 'matched' && mine.roomCode) {
    const old = (await db.ref(paths(actor.workspaceId, scopeOf(actor), mine.roomCode).privateRoom).get()).val();
    // A room that was abandoned while still 'playing' stops accepting players after 6 hours (see mutateRoom), so it counts as over too; otherwise the boy is sent back to that dead room for ever ("That game room has closed.").
    const over = old ? (old.state === 'finished' || old.state === 'closed' || nowAt - Number(old.createdAt || 0) > 6 * 60 * 60 * 1000) : nowAt - Number(mine.matchedAt || mine.createdAt || 0) > matchmaking.QUEUE_TTL_MS;
    if (over) {
      await db.ref(queuePath).transaction(entries => {
        if (entries && entries[actor.studentId]?.roomCode === mine.roomCode) delete entries[actor.studentId];
        return entries;
      });
    }
  }
  const proposedRoomCode = crypto.randomInt(100000, 1000000).toString();
  const queueTx = await db.ref(queuePath).transaction(entries => {
    entries ||= {};
    const current = entries[actor.studentId];
    if (current?.inviteLocked === true && nowAt - Number(current.inviteAt || current.createdAt || 0) <= matchmaking.QUEUE_TTL_MS) return entries;
    if (current?.inviteLocked === true) delete entries[actor.studentId];
    if (current?.status === 'matched') return entries;
    const match = matchmaking.availableEntries(entries, nowAt, actor.studentId)[0];
    if (match) {
      entries[match[0]].status = 'matched';
      entries[match[0]].matchedAt = nowAt;
      entries[match[0]].matchedWith = actor.studentId;
      entries[match[0]].creatorId = actor.studentId;
      entries[match[0]].roomCode = proposedRoomCode;
      entries[actor.studentId] = { status: 'matched', createdAt: nowAt, matchedAt: nowAt, matchedWith: match[0], creatorId: actor.studentId, roomCode: proposedRoomCode };
    } else entries[actor.studentId] = { status: 'waiting', createdAt: nowAt };
    Object.keys(entries).forEach(id => { if (nowAt - Number(entries[id]?.createdAt || 0) > matchmaking.QUEUE_TTL_MS * 2) delete entries[id]; });
    return entries;
  });
  const entry = queueTx.snapshot.val()?.[actor.studentId];
  if (entry?.inviteLocked === true) return { status: 'invite-locked' };
  if (entry?.matchedWith && entry.roomCode && entry.creatorId === actor.studentId) {
    // newRoom reserves atomically and repairs version-checked mirrors from
    // the existing room on callable retries, without resetting private state.
    await newRoom(db, actor, gameKey, { roomCode: entry.roomCode, matchmaking: true });
    return { status: 'matched', roomCode: entry.roomCode };
  }
  if (entry?.matchedWith && entry.roomCode) {
    const roomPath = paths(actor.workspaceId, scopeOf(actor), entry.roomCode).privateRoom;
    if ((await db.ref(roomPath).get()).exists()) return { status: 'matched', roomCode: entry.roomCode };
    return { status: 'matching', matchedWith: entry.matchedWith };
  }
  return { status: 'waiting', expiresAt: nowAt + matchmaking.QUEUE_TTL_MS };
}

async function updateInviteQueue(db, actor, gameKey, inviteId, targetId) {
  const queuePath = `b3Private/multiplayerGames/workspaces/${actor.workspaceId}/${scopeOf(actor)}/quickPlay/${gameKey}`;
  await db.ref(queuePath).transaction(entries => {
    if (targetId) return matchmaking.reserveForInvite(entries, [actor.studentId, targetId], now(), inviteId);
    return matchmaking.releaseInvite(entries, inviteId, now());
  });
}

async function cancelQuickPlay(db, actor, gameKey) {
  if (actor.actorRole !== 'student' || !core.gameConfig(gameKey)) throw new HttpsError('permission-denied', 'Only a signed-in student can cancel Quick Play.');
  const path = `b3Private/multiplayerGames/workspaces/${actor.workspaceId}/${scopeOf(actor)}/quickPlay/${gameKey}`;
  let result;
  const tx = await db.ref(path).transaction(entries => {
    result = matchmaking.cancelQueue(entries, actor.studentId, now());
    return result.entries;
  });
  const value = tx.snapshot.val() || {};
  const state = value[actor.studentId];
  if (state?.roomCode) return { status: 'room-assigned', roomCode: state.roomCode };
  return { status: result?.status || 'cancelled' };
}

// The older race games publish their waiting rooms as <gameKey>-<code> next to the arcade-<code> rooms.
const RACE_GAME_KEYS = new Set(['shorashim', 'yiddish', 'gematria', 'weekly-quiz', 'rashi-letters']);
// Which class opened a room: the class written on it, else the class of its host (a boy of the lobby).
const hostClassOf = (room, members) => room.hostClassId || members[room.host]?.classId || '';
// A game follows the lock and the game switches of EACH class that takes part: a class that is locked, or has the game
// switched off, has no games in anybody's lobby, and a game opened in such a class is not offered to the other classes either.
async function hostClassOpenFor(db, actor, gameKey, hostClassId, lockedClasses) {
  if (!hostClassId || hostClassId === actor.classId) return true;
  if (lockedClasses.has(hostClassId)) return false;
  const off = switchesCore.normalize((await db.ref(SWITCHES_PATH({ workspaceId: actor.workspaceId, classId: hostClassId })).get()).val());
  return !switchesCore.isDisabled(off, gameKey);
}
async function assertHostClassOpen(db, actor, gameKey, roomCode) {
  if (actor.actorRole === 'teacher' || !SAFE_ID.test(roomCode) || !core.gameConfig(gameKey)) return;
  const room = (await db.ref(paths(actor.workspaceId, scopeOf(actor), roomCode).privateRoom).get()).val();
  if (!room?.hostClassId || room.hostClassId === actor.classId) return;
  const locked = await lockedLobbyClassIds(db, actor);
  if (!(await hostClassOpenFor(db, actor, gameKey, room.hostClassId, locked))) throw new HttpsError('permission-denied', 'That game is not open right now.');
}
async function listPublicRooms(db, actor) {
  const path = `multiplayerCenter/workspaces/${actor.workspaceId}/${scopeOf(actor)}/rooms`;
  const rooms = (await db.ref(path).get()).val() || {};
  const off = actor.actorRole === 'teacher' ? {} : await readGameSwitches(db, actor);
  const student = actor.actorRole !== 'teacher';
  const [members, lockedClasses] = student ? await Promise.all([lobbyMembers(db, actor), lockedLobbyClassIds(db, actor)]) : [{}, new Set()];
  const at = now();
  const open = {};   // per host class and game: does that class let this game be seen
  const recent = [];
  for (const [key, room] of Object.entries(rooms)) {
    if (!room || switchesCore.isDisabled(off, room.gameKey) || !SAFE_ID.test(String(room.roomCode || '')) ||
        !(key.startsWith('arcade-') && core.gameConfig(room.gameKey) || RACE_GAME_KEYS.has(room.gameKey) && key === `${room.gameKey}-${room.roomCode}`)) continue;
    if (key.startsWith('arcade-') && staleRoom(room, at)) continue;   // finished, closed or idle: it is on its way out
    if (student) {
      const hostClass = hostClassOf(room, members), id = `${hostClass}:${room.gameKey}`;
      open[id] ??= await hostClassOpenFor(db, actor, room.gameKey, hostClass, lockedClasses);
      if (!open[id]) continue;
    }
    recent.push([key, room]);
  }
  recent.sort((a, b) => Number(b[1].updatedAt || b[1].createdAt || 0) - Number(a[1].updatedAt || a[1].createdAt || 0));
  return { rooms: Object.fromEntries(recent.slice(0, 50)) };
}

// ── Teacher: link classes into one game lobby ──────────────────────────────────────────────────────────────────
// The classes a teacher may link are the classes assigned to that teacher (an owner may link any existing class).
async function linkableClasses(db, actor) {
  const base = `b3Games/workspaces/${actor.workspaceId}`;
  let ids;
  if (actor.ownerMode) {
    const all = (await db.ref(`${base}/classes`).get()).val() || {};
    ids = Object.keys(all).filter(id => SAFE_ID.test(id) && all[id]?.active !== false);
  } else {
    const teacher = (await db.ref(`${base}/teachers/${actor.teacherUid}`).get()).val() || {};
    ids = Object.keys(teacher.classIds || {}).filter(id => SAFE_ID.test(id) && teacher.classIds[id] === true);
  }
  if (!ids.includes(actor.classId)) ids.push(actor.classId);
  const rows = await Promise.all(ids.map(async id => {
    const row = await readLightClassFromDb(db, actor.workspaceId, id, ['active', 'name']);
    return row && row.active !== false ? { id, name: safeName(row.name || id) } : null;
  }));
  return rows.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

async function getLobbyLink(db, actor) {
  if (actor.actorRole !== 'teacher') throw new HttpsError('permission-denied', 'Only a teacher can see or change linked classes.');
  const classes = await linkableClasses(db, actor);
  const linked = actor.lobbyId ? actor.lobbyClassIds : [actor.classId];
  const names = {};
  await Promise.all(linked.map(async id => {
    names[id] = classes.find(row => row.id === id)?.name
      || safeName((await db.ref(`b3Games/workspaces/${actor.workspaceId}/classes/${id}/name`).get()).val() || id);
  }));
  return { classes, linked: linked.map(id => ({ id, name: names[id] })), isLinked: Boolean(actor.lobbyId) };
}

// Makes the lobby of the teacher's current class exactly `classIds` (it must include the current class). Fewer than two
// classes means "not linked". A class that already belongs to a different link has to be unlinked there first.
async function setLobbyLink(db, actor, requested) {
  if (actor.actorRole !== 'teacher') throw new HttpsError('permission-denied', 'Only a teacher can see or change linked classes.');
  const wanted = [...new Set((Array.isArray(requested) ? requested : []).map(String))];
  if (wanted.length > 12 || wanted.some(id => !SAFE_ID.test(id))) throw new HttpsError('invalid-argument', 'Choose which classes to link.');
  if (!wanted.includes(actor.classId)) wanted.push(actor.classId);
  const allowed = new Set((await linkableClasses(db, actor)).map(row => row.id));
  if (wanted.some(id => !allowed.has(id))) throw new HttpsError('permission-denied', 'You can only link classes that are assigned to you.');
  const base = `multiplayerCenter/workspaces/${actor.workspaceId}`;
  const [lobbyOfSnap, linksSnap] = await Promise.all([db.ref(`${base}/lobbyOf`).get(), db.ref(`${base}/lobbyLinks`).get()]);
  const lobbyOf = lobbyOfSnap.val() || {}, links = linksSnap.val() || {};
  const updates = {};
  const currentId = actor.lobbyId;
  // Classes already in a different link block this one.
  for (const id of wanted) {
    const other = lobbyOf[id];
    if (other && other !== currentId && links[other]?.classes?.[id] === true && Object.keys(links[other].classes).length > 1) {
      throw new HttpsError('failed-precondition', 'One of those classes is already linked with another class. Unlink it first.');
    }
  }
  // Classes dropped from the current link go back to their own lobby. (Not when the whole link is removed below: the
  // database refuses one update that writes both a node and a child of it.)
  if (currentId && wanted.length >= 2) {
    for (const id of Object.keys(links[currentId]?.classes || {})) {
      if (!wanted.includes(id)) { updates[`${base}/lobbyLinks/${currentId}/classes/${id}`] = null; updates[`${base}/lobbyOf/${id}`] = null; }
    }
  }
  if (wanted.length < 2) {
    if (currentId) {
      updates[`${base}/lobbyLinks/${currentId}`] = null;
      new Set([...wanted, ...Object.keys(links[currentId]?.classes || {})]).forEach(id => { updates[`${base}/lobbyOf/${id}`] = null; });
    }
    if (Object.keys(updates).length) await db.ref().update(updates);
    return { isLinked: false, linked: [{ id: actor.classId }] };
  }
  const lobbyId = currentId || `lobby-${crypto.randomBytes(5).toString('hex')}`;
  // The teachers who may join the shared lobby: everyone assigned to any linked class, plus owners (checked live by the rules).
  const teachers = (await db.ref(`b3Games/workspaces/${actor.workspaceId}/teachers`).get()).val() || {};
  const teacherUids = {};
  for (const [uid, row] of Object.entries(teachers)) {
    if (!SAFE_ID.test(uid) || row?.active !== true || row.role !== 'teacher') continue;
    if (wanted.some(id => row.classIds?.[id] === true)) teacherUids[uid] = true;
  }
  const classes = Object.fromEntries(wanted.map(id => [id, true]));
  updates[`${base}/lobbyLinks/${lobbyId}`] = { classes, teachers: teacherUids, updatedAt: now(), updatedBy: actor.participantId };
  wanted.forEach(id => { updates[`${base}/lobbyOf/${id}`] = lobbyId; });
  await db.ref().update(updates);
  return { isLinked: true, lobbyId, linked: wanted.map(id => ({ id })) };
}

// ── Teacher switches: which games are on for this class ────────────────────────────────────────────────────────
// Stored beside the class's other Arcade settings, where the class's boys can read it (the lists hide a game that is off).
const SWITCHES_PATH = actor => `multiplayerCenter/workspaces/${actor.workspaceId}/classes/${actor.classId}/disabledGames`;
async function readGameSwitches(db, actor) { return switchesCore.normalize((await db.ref(SWITCHES_PATH(actor)).get()).val()); }
async function setGameSwitches(db, actor, data) {
  if (actor.actorRole !== 'teacher') throw new HttpsError('permission-denied', 'Only this class’s teacher can turn games on or off.');
  let disabled;
  try { disabled = switchesCore.fromRequest(data); } catch (error) { throw new HttpsError('invalid-argument', error.message); }
  await db.ref(SWITCHES_PATH(actor)).set(Object.keys(disabled).length ? disabled : null);
  return { disabled, keys: switchesCore.ALL_GAME_KEYS };
}
// A boy cannot open, join or be invited to a game his teacher turned off (a game already under way is left alone).
async function assertGameOn(db, actor, gameKey) {
  if (actor.actorRole === 'teacher' || !gameKey) return;
  // The per-game "Lock game for students" switch: an extra lock that stays, also with the one lock on.
  if (switchesCore.isDisabled(await readGameSwitches(db, actor), gameKey)) throw new HttpsError('permission-denied', 'Your teacher turned this game off for now.');
  // A key that is not a game at all is left for the normal 'Choose a game' check below; it can never be opened anyway.
  if (!arcadeOpen.isKnown(gameKey)) return;
  if (await oneLockServer.isOn(dbStore(db), actor.workspaceId, actor.classId)) return await assertGameOpenByOneLock(db, actor, gameKey);
  // Every game is closed by default: this game must be open for the class right now (a Locks-panel temporary unlock counts as open).
  const base = `multiplayerCenter/workspaces/${actor.workspaceId}/classes/${actor.classId}`;
  const store = { get: async path => (await db.ref(path).get()).val() };
  const [flag, itemAccess, school] = await Promise.all([store.get(`${base}/gamesLocked`), store.get(`${base}/itemAccess`), readSchoolDefaults(store, actor.workspaceId)]);
  const at = Date.now();
  const state = { gamesLocked: flag, itemAccess, school, free: dayStatus({ classId: actor.classId, settings: actor.lockSettings || {}, classRow: actor.classRow || {}, game: true, date: new Date(at) }).free };
  // "Allow now" during a class lock: only the games the teacher let through can be opened, whatever the normal list says.
  const through = lockAllow.verdict({ classId: actor.classId, settings: actor.lockSettings || {}, classRow: actor.classRow || {}, itemAccess, date: new Date(at) });
  if (flag !== true && through.locked && !through.emergency && through.ids.length) {
    if (through.ids.includes(gameKey)) return;
    throw new HttpsError('permission-denied', 'Only the games your teacher allowed are open right now.');
  }
  if (arcadeOpen.evaluate(state, gameKey, at).open === true) {
    // Open for the class: a boy may still have used up his daily minutes for this game (teachers are never limited, see above).
    const studentId = String(actor.studentId || '');
    const used = SAFE_ID.test(studentId) && arcadeOpen.limitMinutes(state, gameKey) > 0
      ? Number(await store.get(`${base}/gameTime/${arcadeOpen.dayKey(at)}/${studentId}/${gameKey}`)) || 0 : 0;
    const result = arcadeOpen.evaluateFor(state, gameKey, studentId, used, at);
    if (result.open === true) return;
    if (result.reason === 'time-used') {
      const name = arcadeOpen.ITEMS.find(item => item.id === gameKey)?.name || 'this game';
      throw new HttpsError('permission-denied', `You have used your ${result.limitMinutes} minutes of ${name} today.`);
    }
  }
  const lock = await featureLockedForClass(store, actor.classId, 'multiplayer-center', at, actor.workspaceId).catch(() => ({}));
  if (lock?.state?.kind === 'override-open' && flag !== true) return;
  throw new HttpsError('permission-denied', 'Your teacher has not opened this game yet.');
}

// The one lock (switch on): this game must be open for this boy right now, and his daily minutes for it (which stay) not used up.
async function assertGameOpenByOneLock(db, actor, gameKey) {
  const store = dbStore(db), at = Date.now();
  const verdict = await oneLockServer.forBoy(store, { workspaceId: actor.workspaceId, studentId: actor.studentId, classId: actor.classId, item: gameKey, now: at });
  const name = arcadeOpen.ITEMS.find(item => item.id === gameKey)?.name || 'This game';
  if (verdict.open !== true) throw new HttpsError('permission-denied', oneLockServer.refusal(verdict, name));
  const base = `multiplayerCenter/workspaces/${actor.workspaceId}/classes/${actor.classId}`;
  const [itemAccess, school] = await Promise.all([store.get(`${base}/itemAccess`), readSchoolDefaults(store, actor.workspaceId)]);
  const state = { itemAccess, school };
  const studentId = String(actor.studentId || '');
  if (!SAFE_ID.test(studentId) || !(arcadeOpen.limitMinutes(state, gameKey) > 0)) return;
  const used = Number(await store.get(`${base}/gameTime/${arcadeOpen.dayKey(at)}/${studentId}/${gameKey}`)) || 0;
  const left = arcadeOpen.timeLeftSeconds(state, gameKey, studentId, used, at);
  if (left !== null && left <= 0) throw new HttpsError('permission-denied', `You have used your ${arcadeOpen.limitMinutes(state, gameKey)} minutes of ${name} today.`);
}

const POLICY_PATH = actor => `b3Games/workspaces/${actor.workspaceId}/classes/${actor.classId}/multiplayerGamePoints`;

async function getGamePointsPolicy(db, actor) {
  if (actor.actorRole !== 'teacher') throw new HttpsError('permission-denied', 'Only this class’s teacher can view game point settings.');
  const saved = (await db.ref(POLICY_PATH(actor)).get()).val();
  return { policy: pointsCore.normalizePolicy(saved), isDefault: !saved };
}

async function setGamePointsPolicy(db, actor, value) {
  if (actor.actorRole !== 'teacher') throw new HttpsError('permission-denied', 'Only this class’s teacher can change game point settings.');
  let policy;
  try { policy = pointsCore.validatePolicy(value); } catch (error) { throw new HttpsError('invalid-argument', error.message); }
  await db.ref(POLICY_PATH(actor)).set(policy);
  return { policy };
}

async function persistCompletionAwards(db, actor, gameKey, roomCode, room) {
  if (room.state !== 'finished' || !room.game?.finished || !room.finishedAt) return null;
  const policy = pointsCore.normalizePolicy((await db.ref(POLICY_PATH(actor)).get()).val());
  // In a shared lobby each boy earns by his own class's point settings.
  const lobbyOf = actor.lobbyId ? await lobbyMembers(db, actor) : {};
  const policies = { [actor.classId]: policy };
  const policyFor = async studentId => {
    const classId = lobbyOf[studentId]?.classId || actor.classId;
    policies[classId] ||= pointsCore.normalizePolicy((await db.ref(POLICY_PATH({ workspaceId: actor.workspaceId, classId })).get()).val());
    return policies[classId];
  };
  const results = matchmaking.completionResults(room);
  // Rematches and next-challenger rounds reuse the room, so each round needs its own award id.
  const baseAwardId = room.awardId || `${roomCode}_${room.createdAt}`;
  const awardId = Number(room.round) > 1 ? `${baseAwardId.slice(0, 56)}_r${Number(room.round)}` : baseAwardId;
  const stayed = !room.forfeitBy && Object.values(room.players || {}).every(player => player && player.active !== false);
  const day = pointsCore.nyDay(now());
  const earned = {};
  for (const result of results) {
    const studentId = result.studentId;
    if (!SAFE_ID.test(studentId) || studentId.startsWith('computer_') || studentId.startsWith('bot_') || studentId.startsWith('teacher_')) continue;
    const own = await policyFor(studentId);
    const amount = pointsCore.amountFor({ ...result, sportsmanship: stayed }, own);
    if (!amount) continue;
    const dailyPath = `b3Private/multiplayerGames/gamePointsDaily/${studentId}/${day}`;
    let reservation;
    await db.ref(dailyPath).transaction(current => { reservation = pointsCore.reserve(current, awardId, amount, own.dailyCap); return reservation.record; });
    earned[studentId] = reservation.grant;
    if (reservation.done || reservation.grant <= 0) continue;
    const paid = await gameCenter.award(db, {
      studentId, entryId: `mpgame_${awardId}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 120), amount: reservation.grant,
      reason: `Arcade game — ${(core.gameConfig(gameKey)?.name || gameKey)} (${result.outcome === 'win' ? 'win' : result.outcome === 'draw' ? 'draw' : 'played'})`,
      gameKey, day,
    });
    if (paid.ok) await db.ref(dailyPath).transaction(current => pointsCore.markDone(current, awardId));
  }
  const balance = SAFE_ID.test(actor.studentId || '') ? await gameCenter.getBalance(db, actor.studentId).catch(() => null) : null;
  return { earned, cap: policy.dailyCap, awardId, balance };
}

function pointsSummary(result, room, studentId) {
  if (!result) return null;
  return { earned: Number(result.earned?.[studentId]) || 0, cap: result.cap, balance: result.balance, computerGame: room.computerOpponent === true };
}

async function mutateRoom(db, actor, gameKey, roomCode, action, move, validatedInvite = null, blockedIds = null) {
  if (!SAFE_ID.test(roomCode || '') || !core.gameConfig(gameKey)) throw new HttpsError('invalid-argument', 'Invalid room or game.');
  const p = paths(actor.workspaceId, scopeOf(actor), roomCode);
  let operationError = '';
  let previousRoom = null;
  // "Continue without him": who has been silent (no sign of life from his page) is read once, before the transaction.
  const seen = action === 'claim-forfeit' ? ((await db.ref(p.seen).get()).val() || {}) : {};
  const tx = await db.ref(p.privateRoom).transaction(current => {
    operationError = '';
    if (current == null) { operationError = 'That game room is no longer available.'; return null; }
    if (current.gameKey !== gameKey || current.roomCode !== roomCode) { operationError = 'That game room is no longer available.'; return; }
    previousRoom = structuredClone(current);
    const room = current;
    if (room.state === 'closed' || (now() - Number(room.createdAt || 0) > 6 * 60 * 60 * 1000)) { operationError = 'That game room has closed.'; return; }
    const game = room.game = core.hydrateGameState(gameKey, room.game);
    if (action === 'join') {
      const previousPlayer = room.players?.[actor.studentId];
      if (previousPlayer && previousPlayer.active !== false) return room;
      if (room.waiting?.[actor.studentId]) return room;
      const returningPlayer = Boolean(previousPlayer);
      const config = core.gameConfig(gameKey), ids = core.participantIds(room.players);
      const started = room.state !== 'lobby';
      if (!started && !returningPlayer && room.invitedStudentId && room.invitedStudentId !== actor.studentId) {
        operationError = 'This playing spot is reserved for an invited classmate.'; return;
      }
      if (started && room.computerOpponent === true && !returningPlayer) {
        operationError = 'This game is against the computer.'; return;
      }
      const lateNow = started && !returningPlayer && core.lateJoinMode(gameKey) === 'now' && ['playing', 'countdown'].includes(room.state);
      const seatedNow = !started || lateNow || returningPlayer && room.state === 'playing';
      if (!seatedNow) {
        // A turn-based game that is under way (or just over): he waits in line and is seated when the round ends.
        if (!['playing', 'countdown', 'finished'].includes(room.state)) { operationError = 'That game room has closed.'; return; }
        room.waiting ||= {};
        if (Object.keys(room.waiting).length >= core.MAX_WAITING) { operationError = 'The line for the next round is full.'; return; }
        room.waiting[actor.studentId] = { name: actor.name, role: actor.actorRole, queuedAt: now() };
        if (room.spectators?.[actor.studentId]) delete room.spectators[actor.studentId];
        room.winnerQueue = activeQueue(room);
        room.updatedAt = now();
        return room;
      }
      if (!returningPlayer && ids.length >= config.maxPlayers) {
        operationError = started ? 'This game is full.' : 'This game is full or has already started.'; return;
      }
      room.players ||= {};
      room.players[actor.studentId] = {
        ...(previousPlayer || {}), name: actor.name, role: actor.actorRole, active: true,
        joinedAt: previousPlayer?.joinedAt || now(),
      };
      if (room.spectators?.[actor.studentId]) delete room.spectators[actor.studentId];
      room.winnerQueue = activeQueue(room);
      if (room.invitedStudentId === actor.studentId) {
        delete room.invitedStudentId; delete room.invitedStudentName;
      }
      if (!returningPlayer) {
        if (gameKey === 'memory-match') game.scores[actor.studentId] = 0;
        if (gameKey === 'bingo') {
          game.cards[actor.studentId] = core.makeBingoCard ? core.makeBingoCard(Date.now(), actor.studentId) : null;
          game.scores[actor.studentId] = 0;
          // Numbers are marked for the seats in playersOrder, so a boy who joins mid-game takes the last seat (marks from the next number on).
          const order = Array.isArray(game.playersOrder) ? game.playersOrder : Object.values(game.playersOrder || {});
          if (!order.includes(actor.studentId)) order.push(actor.studentId);
          game.playersOrder = order;
        }
        if (gameKey === 'math-race') game.scores[actor.studentId] = 0;
      }
      if ((room.matchmaking === true || room.autoStart === true) && core.participantIds(room.players).length >= 2 && room.state === 'lobby') {
        try { core.startGameState(gameKey, game, core.participantIds(room.players)); }
        catch (error) { operationError = error.message; return; }
        room.state = 'countdown';
        room.countdownAt = now() + 3000;
      }
    } else if (action === 'invite-target') {
      if (!twoPlayerGame(gameKey) || room.host !== actor.studentId || room.state !== 'lobby' || core.participantIds(room.players).length !== 1) {
        operationError = 'Only the host can invite a classmate while waiting for an opponent.'; return;
      }
      const target = String(move?.studentId || '');
      if (!target) { delete room.invitedStudentId; delete room.invitedStudentName; }
      else if (target === actor.studentId || target !== validatedInvite?.studentId) {
        operationError = 'Choose an eligible classmate.'; return;
      } else {
        room.invitedStudentId = validatedInvite.studentId;
        room.invitedStudentName = validatedInvite.name;
      }
    } else if (action === 'spectators') {
      if (!twoPlayerGame(gameKey) || actor.studentId !== room.host) { operationError = 'Only the host can change spectator access.'; return; }
      room.allowSpectators = move?.allow === true;
      if (!room.allowSpectators) { room.spectators = {}; room.winnerQueue = []; }
    } else if (action === 'spectate') {
      if (!twoPlayerGame(gameKey) || !room.allowSpectators || !['lobby', 'playing', 'finished'].includes(room.state)) {
        operationError = 'Spectators are not allowed in this room.'; return;
      }
      if (room.players?.[actor.studentId] && room.players[actor.studentId].active !== false) return room;
      room.spectators ||= {};
      if (!room.spectators[actor.studentId] && Object.keys(room.spectators).length >= MAX_SPECTATORS) {
        operationError = 'Spectator spots are full.'; return;
      }
      room.spectators[actor.studentId] ||= { name: actor.name, joinedAt: now() };
    } else if (action === 'queue-winner') {
      if (!twoPlayerGame(gameKey) || !room.allowSpectators || !room.spectators?.[actor.studentId]) {
        operationError = 'Join as a spectator to play the winner next.'; return;
      }
      if (core.participantIds(room.players).length < 2) { operationError = 'Wait until both players have joined.'; return; }
      room.winnerQueue = activeQueue(room);
      if (!room.winnerQueue.includes(actor.studentId)) room.winnerQueue.push(actor.studentId);
    } else if (action === 'unqueue-winner') {
      room.winnerQueue = activeQueue(room).filter(id => id !== actor.studentId);
    } else if (action === 'next-round') {
      const queue = activeQueue(room), winnerId = String(room.game?.winner || '');
      if (!twoPlayerGame(gameKey) || !room.allowSpectators || room.state !== 'finished' || !winnerId ||
          !room.players?.[winnerId] || room.players[winnerId].active === false || !queue.length) {
        operationError = 'The winner must choose to play the next waiting challenger.'; return;
      }
      // The winner starts the next game. If the winner does not, the first boy in line may start it after a short wait.
      if (actor.studentId !== winnerId && !(actor.studentId === queue[0] && now() - Number(room.finishedAt || 0) >= NEXT_CHALLENGER_DELAY_MS)) {
        operationError = 'The winner must choose to play the next waiting challenger.'; return;
      }
      const challengerId = queue[0], challenger = room.spectators[challengerId], winner = room.players[winnerId];
      const formerPlayers = room.players;
      room.players = { [winnerId]: { ...winner, joinedAt: now() - 1 }, [challengerId]: { name: challenger.name, role: 'student', active: true, joinedAt: now() } };
      delete room.spectators[challengerId];
      for (const [id, player] of Object.entries(formerPlayers)) if (id !== winnerId) room.spectators[id] = { name: player.name, joinedAt: now() };
      room.winnerQueue = queue.slice(1); room.host = winnerId; room.hostName = winner.name;
      delete room.invitedStudentId; delete room.invitedStudentName;
      room.game = core.createGameState(gameKey, room.players, { seed: crypto.randomInt(1, 0x7fffffff), picks: game.picks });
      core.startGameState(gameKey, room.game, core.participantIds(room.players));
      room.round = (Number(room.round) || 1) + 1; room.state = 'playing'; room.startedAt = now(); delete room.finishedAt; delete room.forfeitBy;
    } else if (action === 'start-queued-round') {
      const here = room.players?.[actor.studentId] && room.players[actor.studentId].active !== false || room.waiting?.[actor.studentId];
      if (!here) { operationError = 'Join this room first.'; return; }
      if (room.state === 'playing') return room;
      // A boy whose Arcade access was switched off (or who left the class) is not pulled into the next round.
      for (const id of Object.keys(room.waiting || {})) if (blockedIds?.has(id)) delete room.waiting[id];
      if (room.state !== 'finished' || !room.finishedAt || !waitingEntries(room).length) { operationError = 'There is no next round to start.'; return; }
      if (now() - Number(room.finishedAt) < QUEUED_ROUND_DELAY_MS) { operationError = 'The next round starts in a moment.'; return; }
      const plan = core.planNextRound(gameKey, room);
      if (!plan) { operationError = 'Wait for another player to join.'; return; }
      const former = room.players || {}, queue = room.waiting || {}, stamp = now();
      const nextPlayers = {}, nextWaiting = {};
      const entryOf = id => (former[id] && former[id].active !== false ? former[id] : queue[id]);
      plan.seated.forEach((id, index) => {
        const source = entryOf(id);
        nextPlayers[id] = { name: source.name, role: source.role === 'teacher' ? 'teacher' : 'student', active: true, joinedAt: stamp + index };
      });
      plan.line.forEach((id, index) => {
        const source = entryOf(id);
        nextWaiting[id] = { name: source.name, role: source.role === 'teacher' ? 'teacher' : 'student', queuedAt: queue[id]?.queuedAt || stamp + index };
      });
      room.players = nextPlayers; room.waiting = nextWaiting;
      room.host = plan.anchor; room.hostName = nextPlayers[plan.anchor].name;
      delete room.invitedStudentId; delete room.invitedStudentName;
      room.game = core.createGameState(gameKey, room.players, { seed: crypto.randomInt(1, 0x7fffffff), picks: game.picks });
      core.startGameState(gameKey, room.game, core.participantIds(room.players));
      room.round = (Number(room.round) || 1) + 1; room.state = 'playing'; room.startedAt = stamp; delete room.finishedAt; delete room.forfeitBy;
    } else if (action === 'play-again') {
      // "Play again" in the same room: the boys still here play a new round with each other, nobody makes a new game.
      // The first boy to press it resets the room; a press that arrives after that finds the new round and changes nothing.
      const me = room.players?.[actor.studentId];
      if (!me || me.active === false) { operationError = 'Only a player in this game can play again.'; return; }
      if (room.state !== 'finished') return room;
      const config = core.gameConfig(gameKey), stamp = now();
      const nextPlayers = {};
      for (const [id, player] of Object.entries(room.players || {})) {
        if (player && player.active !== false) nextPlayers[id] = { ...player, active: true, joinedAt: player.joinedAt || stamp };
      }
      // Boys waiting in line for the next round take the free seats.
      const nextWaiting = {};
      for (const [id, entry] of waitingEntries(room)) {
        if (!blockedIds?.has(id) && Object.keys(nextPlayers).length < config.maxPlayers) nextPlayers[id] = { name: entry.name, role: entry.role === 'teacher' ? 'teacher' : 'student', active: true, joinedAt: stamp };
        else nextWaiting[id] = entry;
      }
      room.players = nextPlayers; room.waiting = nextWaiting;
      if (!nextPlayers[room.host]) { room.host = actor.studentId; room.hostName = me.name; }
      delete room.invitedStudentId; delete room.invitedStudentName; delete room.finishedAt; delete room.forfeitBy; delete room.countdownAt;
      room.game = core.createGameState(gameKey, room.players, { seed: crypto.randomInt(1, 0x7fffffff), picks: game.picks });
      room.round = (Number(room.round) || 1) + 1; room.state = 'lobby'; room.startedAt = null;
      const ids = core.participantIds(room.players);
      try {
        if (room.computerOpponent === true && ids.length >= 2) {
          core.startGameState(gameKey, room.game, ids); room.state = 'playing'; room.startedAt = stamp;
        } else if (twoPlayerGame(gameKey) && ids.length >= 2) {
          core.startGameState(gameKey, room.game, ids); room.state = 'countdown'; room.countdownAt = stamp + 3000;
        }
      } catch (error) { room.state = 'lobby'; delete room.countdownAt; }   // e.g. the Championship needs every boy's dreidels first
    } else if (action === 'rematch-draw') {
      if (!twoPlayerGame(gameKey) || room.state !== 'finished' || !room.game?.draw || !room.players?.[actor.studentId] || room.players[actor.studentId].active === false) {
        operationError = 'Only current players can restart a drawn match.'; return;
      }
      room.game = core.createGameState(gameKey, room.players, { seed: crypto.randomInt(1, 0x7fffffff), picks: game.picks });
      core.startGameState(gameKey, room.game, core.participantIds(room.players));
      room.round = (Number(room.round) || 1) + 1; room.state = 'playing'; room.startedAt = now(); delete room.finishedAt;
    } else if (action === 'dreidel-pick') {
      // A boy chooses his dreidel (one for a regular game, three for the Championship) before the game starts; a boy waiting in line may choose for the next one.
      const isPlayer = room.players?.[actor.studentId] && room.players[actor.studentId].active !== false, isWaiting = Boolean(room.waiting?.[actor.studentId]);
      if (!core.dreidel.isDreidel(gameKey) || (!isPlayer && !isWaiting)) { operationError = 'Join this room before choosing a dreidel.'; return; }
      if (isPlayer && !['lobby', 'countdown'].includes(room.state)) { operationError = 'The game has started, so your dreidel is already chosen.'; return; }
      try { core.setDreidelPick(gameKey, game, actor.studentId, move && move.dreidels); }
      catch (error) { operationError = error.message; return; }
      room.updatedAt = now();
    } else if (action === 'start') {
      if (actor.studentId !== room.host) { operationError = 'Only the host can start this game.'; return; }
      if (room.state !== 'lobby') { operationError = 'This game has already started.'; return; }
      if (gameKey === core.dreidel.CHAMP_KEY) {
        // Everyone sees the modes coming up and picks his three dreidels first.
        const waitingFor = core.participantIds(room.players).filter(id => room.players[id]?.role !== 'computer' && !game.picked?.[id]);
        if (waitingFor.length) { operationError = 'Waiting for ' + waitingFor.map(id => room.players[id].name || 'a classmate').join(', ') + ' to pick three dreidels.'; return; }
      }
      try { core.startGameState(gameKey, game, core.participantIds(room.players)); }
      catch (error) { operationError = error.message; return; }
      room.state = 'playing'; room.startedAt = now();
    } else if (action === 'countdown-start') {
      if (!room.players?.[actor.studentId] || room.players[actor.studentId].active === false) {
        operationError = 'The shared game countdown is not ready.'; return;
      }
      if (room.state === 'playing') return room;
      if (room.state !== 'countdown') { operationError = 'The shared game countdown is not ready.'; return; }
      if (Number(room.countdownAt) > now()) { operationError = 'The countdown has not finished yet.'; return; }
      room.state = 'playing'; room.startedAt = now();
    } else if (action === 'move') {
      if (room.state !== 'playing') { operationError = 'Wait for the host to start the game.'; return; }
      try { core.applyMove(gameKey, game, actor.studentId, move, room.players); }
      catch (error) { operationError = error.message; return; }
      if (!game.finished && room.computerOpponent === true && game.turn === room.computerId) {
        const botMove = core.computerMove(gameKey, game, room.computerId);
        if (botMove) core.applyMove(gameKey, game, room.computerId, botMove, room.players);
      }
      if (game.finished) { room.state = 'finished'; room.finishedAt = now(); recordWin(room, game); }
    } else if (action === 'settle') {
      if (!room.players?.[actor.studentId] || room.players[actor.studentId].role !== 'student') {
        operationError = 'Only a student who played this game can collect its points.'; return;
      }
      if (room.state !== 'finished' || !game.finished || !room.finishedAt) {
        operationError = 'This game is not ready for point settlement.'; return;
      }
      // Returning the finished room lets a client safely retry settlement.
      // Point awards are idempotent per game round.
      return room;
    } else if (action === 'leave') {
      if (!room.players?.[actor.studentId] || room.players[actor.studentId].active === false) {
        if (room.waiting?.[actor.studentId]) delete room.waiting[actor.studentId];
        else if (!room.spectators?.[actor.studentId]) { operationError = 'Join this room before leaving it.'; return; }
        else { delete room.spectators[actor.studentId]; room.winnerQueue = activeQueue(room); }
      } else { room.players[actor.studentId].active = false; room.players[actor.studentId].leftAt = now(); }
      if (matchmaking.shouldAbortCountdown(room)) {
        room.state = 'closed'; room.closedAt = now();
      }
      {
        // Nobody left in the room (every player has gone, none waiting): it leaves the lobby now, not after the idle timeout.
        const left = core.participantIds(room.players).filter(id => room.players[id]?.role !== 'computer');
        if (room.state !== 'closed' && !left.length && !Object.keys(room.waiting || {}).length) { room.state = 'closed'; room.closedAt = now(); }
      }
      if (room.host === actor.studentId && room.state !== 'closed') {
        // A host leaving a game in progress (or one just finished, with classmates still looking at the result) hands the room
        // to another player instead of ending it for everyone (the host can still rejoin). A lobby host closes the room.
        const humans = core.participantIds(room.players).filter(id => room.players[id]?.role !== 'computer');
        if (['playing', 'finished'].includes(room.state) && humans.length) {
          room.host = humans[0]; room.hostName = room.players[humans[0]].name;
          // Bingo numbers are drawn by the first seat, so the new host takes it.
          if (gameKey === 'bingo') game.playersOrder = [humans[0], ...core.participantIds(room.players).filter(id => id !== humans[0])];
        } else {
          room.state = 'closed';
          room.closedAt = now();
        }
      }
    } else if (action === 'claim-forfeit') {
      if (room.state !== 'playing' || !room.players?.[actor.studentId] || room.players[actor.studentId].active === false) {
        operationError = 'Only a player in this game can continue without a classmate.'; return;
      }
      // A boy whose page went quiet (closed laptop, dead Wi-Fi, a closed tab with no goodbye) never pressed "leave", so he still counts as
      // in the game and everyone waits for him. After SILENT_MS without a sign of life he is treated exactly like a boy who left.
      const silentIds = silentPlayerIds(room.players, seen, actor.studentId);
      for (const id of silentIds) { room.players[id].active = false; room.players[id].leftAt = now() - AWAY_GRACE_MS - 1; }
      if (silentIds.includes(room.host)) {
        const humans = core.participantIds(room.players).filter(id => room.players[id]?.role !== 'computer');
        if (humans.length) { room.host = humans[0]; room.hostName = room.players[humans[0]].name; }
      }
      const away = Object.entries(room.players).filter(([, player]) => player && player.active === false && player.role !== 'computer');
      if (!away.length) { operationError = 'Everyone is still in the game.'; return; }
      if (away.some(([, player]) => now() - Number(player.leftAt || 0) < AWAY_GRACE_MS)) {
        operationError = 'Give your classmate a little longer to come back.'; return;
      }
      if (core.participantIds(room.players).length === 1) {
        // Everyone else left: the student who stayed wins. Players who left earn nothing.
        game.finished = true; game.winner = actor.studentId; game.draw = false;
        room.forfeitBy = away.map(([id]) => id).slice(0, 8);
      } else if (!core.skipAbsentPlayers(gameKey, game, room.players) && !silentIds.length) {   // a silent boy is taken out even when it is not his turn
        operationError = 'The game can continue — it is not an absent classmate’s turn.'; return;
      }
      if (game.finished) { room.state = 'finished'; room.finishedAt = now(); recordWin(room, game); }
    } else { operationError = 'Unknown game action.'; return; }
    room.updatedAt = now();
    return room;
  }, undefined, false);
  if (!tx.committed || operationError) {
    throw new HttpsError('failed-precondition', operationError || 'That move could not be saved.');
  }
  const room = tx.snapshot.val();
  room.game = core.hydrateGameState(gameKey, room.game);
  await publishRoom(db, gameKey, room, room.game, p, previousRoom);
  if (action === 'invite-target' && previousRoom?.host === actor.studentId) {
    const target = room.invitedStudentId || '';
    if (previousRoom.invitedStudentId && previousRoom.invitedStudentId !== target) {
      await updateInviteQueue(db, actor, gameKey, roomCode, '');
    }
    if (target) await updateInviteQueue(db, actor, gameKey, roomCode, target);
  }
  if (action === 'join' && previousRoom?.invitedStudentId === actor.studentId) {
    await updateInviteQueue(db, actor, gameKey, roomCode, '');
  }
  let points = null;
  if (room.state === 'finished' && (previousRoom?.state !== 'finished' || action === 'settle')) {
    // Publish completion first so every client can retry the idempotent
    // settlement if the separate points transaction temporarily fails.
    points = pointsSummary(await persistCompletionAwards(db, actor, gameKey, roomCode, room), room, actor.studentId);
  }
  return { roomCode, public: roomPublic(gameKey, room, room.game, now()), private: core.privateView(gameKey, room.game, actor.studentId),
    ...(points ? { points } : {}) };
}

// Players (not the asker, not bots) whose page has not been heard from for SILENT_MS. Only a boy who has been heard from at least once counts,
// so a classmate on an older page that never reports in is never treated as gone.
// A report-in is stored as { at, hidden }; plain numbers (older reports) are the time only.
const seenAt = entry => Number(entry && typeof entry === 'object' ? entry.at : entry);
function silentPlayerIds(players, seen, exceptId, at = now()) {
  return Object.entries(players || {})
    .filter(([id, player]) => id !== exceptId && player && player.active !== false && player.role !== 'computer'
      && Number.isFinite(seenAt(seen?.[id])) && at - seenAt(seen[id]) > (seen[id] && seen[id].hidden === true ? HIDDEN_SILENT_MS : SILENT_MS))
    .map(([id]) => id);
}

// Light call from a game page every few seconds while a game is being played: it is how the others learn that a boy has vanished.
// It needs only the sign-in token and one small read, and writes one number into a node only the server can write.
async function roomPing(db, request, data) {
  const token = request.auth?.token;
  const studentId = String(token?.b3StudentId || ''), workspaceId = String(data.workspaceId || ''), roomCode = String(data.roomCode || '');
  const scopePath = String(data.scopePath || '');
  if (!SAFE_ID.test(studentId) || !SAFE_ID.test(workspaceId) || !SAFE_ID.test(roomCode) || !/^(classes|lobbies)\/[A-Za-z0-9_-]{1,80}$/.test(scopePath)) return { ok: false };
  const p = paths(workspaceId, scopePath, roomCode);
  const players = (await db.ref(`${p.publicRoom}/players`).get()).val();
  if (!players || typeof players !== 'object' || !Object.values(players).some(player => player && player.studentId === studentId)) return { ok: false };
  await db.ref(`${p.seen}/${studentId}`).set({ at: now(), hidden: data.hidden === true });
  return { ok: true };
}

// ── Who is online, and game invitations ─────────────────────────────────────────────────────────────────────────
// Presence and invitations are written only here (the database rules keep students from writing), and read live by
// the students of the same class, so a pop-up can appear on any page of the site.
const PRESENCE_FRESH_MS = 150_000;
const INVITE_TTL_MS = 120_000;
const INVITE_COOLDOWN_MS = 8_000;
const classBase = actor => `multiplayerCenter/workspaces/${actor.workspaceId}/${scopeOf(actor)}`;

// Light call from every student page about once a minute; it needs only the sign-in token and one membership read.
async function presencePing(db, request, data) {
  const token = request.auth?.token;
  const studentId = String(token?.b3StudentId || ''), classId = String(token?.b3ClassId || ''), workspaceId = String(data.workspaceId || '');
  if (!SAFE_ID.test(studentId) || !SAFE_ID.test(classId) || !SAFE_ID.test(workspaceId)) return { ok: false };
  const member = (await db.ref(`b3Games/workspaces/${workspaceId}/classes/${classId}/members/${studentId}`).get()).val();
  if (!member || member.active === false) return { ok: false };
  const lobby = await resolveLobby(db, workspaceId, classId);
  await db.ref(`multiplayerCenter/workspaces/${workspaceId}/${lobby.scope}/presence/${studentId}`)
    .set({ name: safeName(token.b3StudentName || member.name), at: now() });
  return { ok: true };
}

// Which lobby (shared or the class's own) this student plays in. Used by the invitation pop-up on every page.
async function lobbyOfStudent(db, request, data) {
  const token = request.auth?.token;
  const studentId = String(token?.b3StudentId || ''), classId = String(token?.b3ClassId || ''), workspaceId = String(data.workspaceId || '');
  if (!SAFE_ID.test(studentId) || !SAFE_ID.test(classId) || !SAFE_ID.test(workspaceId)) return { ok: false };
  const lobby = await resolveLobby(db, workspaceId, classId);
  return { ok: true, lobbyId: lobby.lobbyId };
}

async function onlineClassmates(db, actor) {
  const base = classBase(actor);
  const [presenceSnap, members, lockedClasses] = await Promise.all([
    db.ref(`${base}/presence`).get(),
    lobbyMembers(db, actor),
    lockedLobbyClassIds(db, actor),
  ]);
  const cutoff = now() - PRESENCE_FRESH_MS;
  const online = Object.entries(presenceSnap.val() || {})
    .filter(([id, row]) => id !== actor.studentId && SAFE_ID.test(id) && Number(row?.at) > cutoff &&
      availableForGames(members[id], lockedClasses))
    .map(([studentId, row]) => ({ studentId, name: safeName(members[studentId].name || row.name) }))
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 80);
  return { online };
}

async function sendInvite(db, actor, data) {
  if (actor.actorRole !== 'student') throw new HttpsError('permission-denied', 'Only a student can send a game invitation.');
  const gameKey = String(data.gameKey || ''), toId = String(data.toStudentId || '');
  const config = core.gameConfig(gameKey);
  if (!config) throw new HttpsError('invalid-argument', 'Choose a game to play.');
  if (!SAFE_ID.test(toId) || toId === actor.studentId) throw new HttpsError('invalid-argument', 'Choose a classmate to invite.');
  const base = classBase(actor);
  const [members, lockedClasses, presenceSnap, outSnap] = await Promise.all([
    lobbyMembers(db, actor),
    lockedLobbyClassIds(db, actor),
    db.ref(`${base}/presence/${toId}`).get(),
    db.ref(`${base}/invitesOut/${actor.studentId}`).get(),
  ]);
  const member = members[toId], presence = presenceSnap.val(), previous = outSnap.val();
  if (!availableForGames(member, lockedClasses)) {
    throw new HttpsError('permission-denied', 'That classmate is not available for games.');
  }
  if (!presence || now() - Number(presence.at) > PRESENCE_FRESH_MS) throw new HttpsError('failed-precondition', 'That classmate is not online right now.');
  if (previous && now() - Number(previous.at) < INVITE_COOLDOWN_MS) throw new HttpsError('resource-exhausted', 'Wait a few seconds before sending another invitation.');
  const twoPlayer = twoPlayerGame(gameKey), toName = safeName(member.name);
  const created = await newRoom(db, actor, gameKey, twoPlayer ? { autoStart: true, invitedStudentId: toId, invitedStudentName: toName } : {});
  const at = now();
  const invite = { fromId: actor.studentId, fromName: actor.name, gameKey, gameName: config.name, roomCode: created.roomCode, at, expiresAt: at + INVITE_TTL_MS, status: 'pending' };
  const updates = { [`${base}/invites/${toId}/${actor.studentId}`]: invite, [`${base}/invitesOut/${actor.studentId}`]: { toId, roomCode: created.roomCode, gameKey, at } };
  // An earlier, unanswered invitation from this boy is withdrawn.
  if (previous?.toId && previous.toId !== toId) updates[`${base}/invites/${previous.toId}/${actor.studentId}`] = null;
  await db.ref().update(updates);
  return { roomCode: created.roomCode, gameKey, toName };
}

async function respondInvite(db, actor, data) {
  if (actor.actorRole !== 'student') throw new HttpsError('permission-denied', 'Only a student can answer a game invitation.');
  const fromId = String(data.fromStudentId || '');
  if (!SAFE_ID.test(fromId)) throw new HttpsError('invalid-argument', 'Invalid invitation.');
  const path = `${classBase(actor)}/invites/${actor.studentId}/${fromId}`;
  const invite = (await db.ref(path).get()).val();
  if (!invite || invite.status !== 'pending' || Number(invite.expiresAt) < now() || !SAFE_ID.test(String(invite.roomCode || '')) || !core.gameConfig(invite.gameKey)) {
    await db.ref(path).remove();
    throw new HttpsError('failed-precondition', 'This invitation has expired.');
  }
  if (data.accept === true) {
    // Accepting is joining: the game must be open for this boy (the join that follows is checked again).
    await assertGameOn(db, actor, String(invite.gameKey));
    await db.ref(path).update({ status: 'accepted' });
    return { accepted: true, roomCode: invite.roomCode, gameKey: invite.gameKey };
  }
  await db.ref(path).remove();
  // The room was opened for this invitation only; close it so the sender is told it was declined.
  try {
    const room = (await db.ref(paths(actor.workspaceId, scopeOf(actor), invite.roomCode).privateRoom).get()).val();
    if (room && room.host === fromId && room.state === 'lobby') {
      await mutateRoom(db, { studentId: fromId, actorRole: 'student', workspaceId: actor.workspaceId, classId: actor.classId, scope: scopeOf(actor), name: safeName(room.hostName) },
        invite.gameKey, invite.roomCode, 'leave');
    }
  } catch (error) { console.warn('Arcade invite: could not close a declined room'); }
  return { accepted: false };
}

exports.multiplayerGameAction = onCall(OPTIONS, async request => {
  const db = admin.database();
  const data = request.data || {};
  try {
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > 2048) {
      throw new HttpsError('invalid-argument', 'That game action is too large.');
    }
    if (data.action === 'presence-ping') return await presencePing(db, request, data);
    if (data.action === 'room-ping') return await roomPing(db, request, data);
    if (data.action === 'lobby-of') return await lobbyOfStudent(db, request, data);
    const actor = await authorizeActor(request, db, String(data.workspaceId || ''), String(data.classId || request.auth?.token?.b3ClassId || ''));
    if (data.action === 'identity') {
      return { workspaceId: actor.workspaceId, classId: actor.classId, participantId: actor.participantId,
        participantName: actor.name, role: actor.actorRole, className: actor.className,
        lobbyId: actor.lobbyId || null, lobbyClassIds: actor.lobbyId ? actor.lobbyClassIds : null };
    }
    // With the one lock on, the old site and class locks are not asked: the check just below asks the one lock for this boy.
    const oneLockOn = actor.actorRole === 'student' && await oneLockServer.isOn(dbStore(db), actor.workspaceId, actor.classId);
    if (!oneLockOn && !['leave', 'cleanup', 'list-rooms'].includes(data.action) && !allowsMultiplayer({
      actorRole: actor.actorRole, classId: actor.classId, studentId: actor.studentId,
      settings: actor.lockSettings, classRow: actor.classRow,
    }) && !lockAllow.anyGameThrough({ classId: actor.classId, settings: actor.lockSettings || {}, classRow: actor.classRow || {},
      itemAccess: SAFE_ID.test(String(actor.classId || '')) ? (await db.ref(`multiplayerCenter/workspaces/${actor.workspaceId}/classes/${actor.classId}/itemAccess`).get()).val() : null })) {
      throw new HttpsError('permission-denied', 'Multiplayer Arcade is locked for your class. Ask your teacher to unlock it.');
    }
    // Every lock a teacher or the school can set (site lock, Class Access, the Arcade's own "Lock Games" button, the older Locks
    // panel). Everything a student does here is refused while it is locked, the room list included, except leaving a room.
    if (actor.actorRole === 'student' && !['leave', 'cleanup'].includes(data.action)) {
      if (await classGamesLocked(db, actor.workspaceId, actor.classId, { settings: actor.lockSettings, classRow: actor.classRow, studentId: actor.studentId })) {
        throw new HttpsError('permission-denied', 'Multiplayer Arcade is locked by your teacher.');
      }
    }
    if (data.action === 'get-game-switches') return { disabled: await readGameSwitches(db, actor), keys: switchesCore.ALL_GAME_KEYS };
    if (data.action === 'set-game-switches') return await setGameSwitches(db, actor, data);
    if (['create', 'join', 'spectate', 'quick-play', 'send-invite'].includes(data.action)) await assertGameOn(db, actor, String(data.gameKey || ''));
    if (data.action === 'get-lobby-link') return await getLobbyLink(db, actor);
    if (data.action === 'set-lobby-link') return await setLobbyLink(db, actor, data.classIds);
    if (data.action === 'online-list') return await onlineClassmates(db, actor);
    if (data.action === 'send-invite') return await sendInvite(db, actor, data);
    if (data.action === 'respond-invite') return await respondInvite(db, actor, data);
    if (data.action === 'cleanup') return await cleanupStaleRooms(db, actor);
    if (data.action === 'list-rooms') return await listPublicRooms(db, actor);
    if (['join', 'spectate'].includes(data.action)) await assertHostClassOpen(db, actor, String(data.gameKey || ''), String(data.roomCode || ''));
    if (data.action === 'quick-play') return await quickPlay(db, actor, String(data.gameKey || ''));
    if (data.action === 'cancel-quick-play') return await cancelQuickPlay(db, actor, String(data.gameKey || ''));
    if (data.action === 'game-center-balance') return { balance: await gameCenter.getBalance(db, actor.studentId) };
    if (data.action === 'get-points-policy') return await getGamePointsPolicy(db, actor);
    if (data.action === 'set-points-policy') return await setGamePointsPolicy(db, actor, data.policy);
    if (data.action === 'classmates') {
      const [members, lockedClasses] = await Promise.all([lobbyMembers(db, actor), lockedLobbyClassIds(db, actor)]);
      return { classmates: Object.entries(members)
        .filter(([id, member]) => id !== actor.studentId && SAFE_ID.test(id) && availableForGames(member, lockedClasses))
        .slice(0, 80).map(([studentId, member]) => ({ studentId, name: safeName(member.name) }))
        .sort((a, b) => a.name.localeCompare(b.name)) };
    }
    if (data.action === 'create') return await newRoom(db, actor, String(data.gameKey || ''), { computerOpponent: data.computerOpponent === true, dreidels: data.dreidels });
    if (data.action === 'get-private') {
      if (!SAFE_ID.test(data.roomCode || '') || !core.gameConfig(data.gameKey)) throw new HttpsError('invalid-argument', 'Invalid room or game.');
      const p = paths(actor.workspaceId, scopeOf(actor), data.roomCode);
      const [roomSnapshot, handSnapshot] = await Promise.all([db.ref(p.privateRoom).get(), db.ref(p.privateHands + '/' + actor.studentId).get()]);
      const room = roomSnapshot.val();
      if (!room || room.gameKey !== data.gameKey || !room.players?.[actor.studentId] || room.players[actor.studentId].active === false) {
        throw new HttpsError('permission-denied', 'Join this room to see your game cards.');
      }
      return { private: handSnapshot.val() || core.privateView(data.gameKey, room.game, actor.studentId) };
    }
    let validatedInvite = null;
    if (data.action === 'invite-target' && data.move?.studentId) {
      const target = String(data.move.studentId);
      if (!SAFE_ID.test(target) || target === actor.studentId) throw new HttpsError('invalid-argument', 'Choose a different classmate.');
      const [targetMembers, lockedClasses] = await Promise.all([lobbyMembers(db, actor), lockedLobbyClassIds(db, actor)]);
      const member = targetMembers[target];
      if (!availableForGames(member, lockedClasses)) {
        throw new HttpsError('permission-denied', 'That classmate is not currently available for this game.');
      }
      validatedInvite = { studentId: target, name: safeName(member.name) };
    }
    let blockedIds = null;
    if (['start-queued-round', 'play-again'].includes(data.action)) {
      const [members, lockedClasses] = await Promise.all([lobbyMembers(db, actor), lockedLobbyClassIds(db, actor)]);
      blockedIds = new Set(Object.entries(members).filter(([, member]) => !availableForGames(member, lockedClasses)).map(([id]) => id));
    }
    const outcome = await mutateRoom(db, actor, String(data.gameKey || ''), String(data.roomCode || ''), String(data.action || ''), data.move, validatedInvite, blockedIds);
    // Joining a classmate's game ends the game he opened himself (one open game per boy).
    if (data.action === 'join') await closeOwnOtherRooms(db, actor, String(data.roomCode || ''));
    return outcome;
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('Multiplayer game action failed:', JSON.stringify({
      action: String(data.action || ''), gameKey: String(data.gameKey || ''), errorCode: String(error?.code || 'runtime'),
    }));
    throw new HttpsError('internal', 'The game server could not save that action. Please try again.');
  }
});

exports._test = { silentPlayerIds, roomPing, SILENT_MS, HIDDEN_SILENT_MS, resolveLobby, lobbyMembers, getLobbyLink, setLobbyLink, authorizeActor, mutateRoom, newRoom, paths, reserveMatchmakingRoom, publishMatchmakingMirror, listPublicRooms, persistCompletionAwards, pointsCore };
