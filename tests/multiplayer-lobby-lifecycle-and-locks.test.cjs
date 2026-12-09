'use strict';

// Arcade server rules added for the Dec 3 classroom bugs (fictional data only):
//  - every lock (Class Access, the Arcade's own "Lock Games" button) closes the Arcade for a class: no games, no classmates, no invites;
//  - a game follows the lock and the game switches of the class that opened it (a teacher's test in a locked class is not shown to other grades);
//  - one open game per boy (a new game, or joining a classmate's, closes the old one);
//  - a room leaves everyone's lobby when its host leaves, when it ends, when everyone has left and after a short idle time;
//  - "Play again" restarts the same room for the boys still in it.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const WS = 'testSchool', MP = `multiplayerCenter/workspaces/${WS}`, LOBBY = 'lobby-1', ROOMS = `${MP}/lobbies/${LOBBY}/rooms`;
function makeDatabase(seed) {
  const root = structuredClone(seed);
  const parts = path => String(path || '').split('/').filter(Boolean);
  const read = path => parts(path).reduce((value, key) => value?.[key], root) ?? null;
  const write = (path, value) => {
    const keys = parts(path); let parent = root;
    for (const key of keys.slice(0, -1)) parent = parent[key] ||= {};
    if (value == null) delete parent[keys.at(-1)]; else parent[keys.at(-1)] = structuredClone(value);
  };
  const snap = value => ({ val: () => value == null ? null : structuredClone(value), exists: () => value != null });
  const ref = path => ({
    get: async () => snap(read(path)), set: async value => write(path, value), remove: async () => write(path, null),
    update: async updates => { for (const [key, value] of Object.entries(updates)) write(path ? path + '/' + key : key, value); },
    transaction: async update => { const next = update(read(path) == null ? null : structuredClone(read(path))); if (next === undefined) return { committed: false, snapshot: snap(read(path)) }; write(path, next); return { committed: true, snapshot: snap(read(path)) }; },
    orderByChild() { return this; }, endAt() { return this; }, limitToFirst() { return this; },
  });
  return { ref, read, write };
}

const STUDENTS = [['avi', 'grade3'], ['benny', 'grade3'], ['dovi', 'grade4']];
function seed() {
  const cls = members => ({ active: true, toolGrants: { 'multiplayer-center': true }, members, teacherIds: { teacher1: true } });
  return {
    b3Games: { workspaces: { [WS]: {
      classes: {
        grade3: cls({ avi: { name: 'Avi', active: true }, benny: { name: 'Benny', active: true } }),
        grade4: cls({ dovi: { name: 'Dovi', active: true } }),
      },
      teachers: { teacher1: { active: true, role: 'teacher', classIds: { grade3: true, grade4: true }, displayName: 'Teacher One' } } } },
      students: Object.fromEntries(STUDENTS.map(([id, c]) => [id, { memberships: { [`${WS}_${c}`]: { workspaceId: WS, classId: c, active: true } } }])) },
    multiplayerCenter: { workspaces: { [WS]: {
      classes: { grade3: { itemAccess: { defaultOn: require('./arcade-all-open.cjs') } }, grade4: { itemAccess: { defaultOn: require('./arcade-all-open.cjs') } } },
      lobbyOf: { grade3: LOBBY, grade4: LOBBY },
      lobbyLinks: { [LOBBY]: { name: 'Linked', classes: { grade3: true, grade4: true }, teachers: { teacher1: true } } } } } },
  };
}

function load(database) {
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return { apps: [{}], initializeApp() {}, database: () => database };
    if (request === 'firebase-functions/v2/https') return { onCall: (_o, handler) => handler, HttpsError };
    return original.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../backend/functions/multiplayer-games.js')];
    const action = require('../backend/functions/multiplayer-games.js').multiplayerGameAction;
    const student = (studentId, classId, data) => action({
      auth: { uid: 'auth_' + studentId, token: { b3StudentId: studentId, b3StudentName: studentId.toUpperCase(), b3ClassId: classId } },
      data: { workspaceId: WS, classId, ...data } });
    const teacher = (classId, data) => action({ auth: { uid: 'teacher1', token: { name: 'Teacher One' } }, data: { workspaceId: WS, classId, ...data } });
    return { student, teacher };
  } finally { Module._load = original; }
}
const classPath = id => `b3Games/workspaces/${WS}/classes/${id}`;
const lockClassAccess = (db, id) => { db.write(`${classPath(id)}/access`, { mode: 'locked' }); db.write(`${classPath(id)}/siteEnabled`, false); };
const unlockClassAccess = (db, id) => { db.write(`${classPath(id)}/access`, { mode: 'open' }); db.write(`${classPath(id)}/siteEnabled`, true); };
const ping = (api) => Promise.all(STUDENTS.map(([id, c]) => api.student(id, c, { action: 'presence-ping' })));
const roomOf = (db, code) => db.read(`b3Private/multiplayerGames/workspaces/${WS}/lobbies/${LOBBY}/rooms/${code}`);
const listed = async (api, id, c) => Object.values((await api.student(id, c, { action: 'list-rooms' })).rooms).map(r => r.roomCode);

test('a class locked in Class Access is closed in the Arcade: no list, no games, not listed or invitable by the open class', async () => {
  const db = makeDatabase(seed()); const api = load(db);
  await ping(api);
  assert.deepEqual((await api.student('avi', 'grade3', { action: 'online-list' })).online.map(r => r.studentId), ['benny', 'dovi']);
  lockClassAccess(db, 'grade4');
  assert.deepEqual((await api.student('avi', 'grade3', { action: 'online-list' })).online.map(r => r.studentId), ['benny'], 'the locked boy is not online for the open class');
  await assert.rejects(api.student('avi', 'grade3', { action: 'send-invite', gameKey: 'connect-four', toStudentId: 'dovi' }), /not available for games/i);
  for (const data of [{ action: 'create', gameKey: 'connect-four' }, { action: 'list-rooms' }, { action: 'online-list' }, { action: 'quick-play', gameKey: 'connect-four' }]) {
    await assert.rejects(api.student('dovi', 'grade4', data), /locked/i, `${data.action} is refused to the locked boy`);
  }
  unlockClassAccess(db, 'grade4');
  assert.ok((await api.student('dovi', 'grade4', { action: 'list-rooms' })).rooms, 'back when the lock ends');
});

test('the Arcade\'s own "Lock Games" button is enforced by the server, not only by the page', async () => {
  const db = makeDatabase(seed()); const api = load(db);
  db.write(`${MP}/classes/grade3/gamesLocked`, true);
  await assert.rejects(api.student('avi', 'grade3', { action: 'create', gameKey: 'dreidel-battle' }), /locked/i);
  await assert.rejects(api.student('avi', 'grade3', { action: 'list-rooms' }), /locked/i);
  assert.ok((await api.teacher('grade3', { action: 'create', gameKey: 'dreidel-battle' })).roomCode, 'the teacher can still test');
  db.write(`${MP}/classes/grade3/gamesLocked`, null);
  assert.ok((await api.student('avi', 'grade3', { action: 'create', gameKey: 'dreidel-battle' })).roomCode);
});

test('a game follows each class\'s own lock and switches: a teacher test in a locked class is not shown to other grades', async () => {
  const db = makeDatabase(seed()); const api = load(db);
  lockClassAccess(db, 'grade3');
  const test = await api.teacher('grade3', { action: 'create', gameKey: 'dreidel-battle' });
  assert.equal(db.read(`${ROOMS}/arcade-${test.roomCode}`).hostClassId, 'grade3');
  assert.deepEqual(await listed(api, 'dovi', 'grade4'), [], 'grade 4 does not see a game of the locked grade 3');
  await assert.rejects(api.student('dovi', 'grade4', { action: 'join', gameKey: 'dreidel-battle', roomCode: test.roomCode }), /not open/i);
  unlockClassAccess(db, 'grade3');
  assert.deepEqual(await listed(api, 'dovi', 'grade4'), [test.roomCode], 'visible once grade 3 is open');
  // A class that switched the game off does not offer it either.
  db.write(`${MP}/classes/grade3/disabledGames`, { 'dreidel-battle': true });
  assert.deepEqual(await listed(api, 'dovi', 'grade4'), []);
  await assert.rejects(api.student('dovi', 'grade4', { action: 'join', gameKey: 'dreidel-battle', roomCode: test.roomCode }), /not open/i);
});

test('one open game per boy: a new game, or joining a classmate\'s, closes the one he opened', async () => {
  const db = makeDatabase(seed()); const api = load(db);
  const first = await api.student('avi', 'grade3', { action: 'create', gameKey: 'connect-four' });
  const second = await api.student('avi', 'grade3', { action: 'create', gameKey: 'dreidel-battle' });
  assert.notEqual(first.roomCode, second.roomCode);
  assert.equal(roomOf(db, first.roomCode).state, 'closed', 'the old game is closed');
  assert.equal(db.read(`${ROOMS}/arcade-${first.roomCode}`), null, 'and gone from the lobby');
  assert.deepEqual(await listed(api, 'benny', 'grade3'), [second.roomCode], 'only the newest game is listed');
  // Benny hosts one, then joins Avi's: his own closes.
  const bennys = await api.student('benny', 'grade3', { action: 'create', gameKey: 'tic-tac-toe' });
  await api.student('benny', 'grade3', { action: 'join', gameKey: 'dreidel-battle', roomCode: second.roomCode });
  assert.equal(roomOf(db, bennys.roomCode).state, 'closed');
  assert.deepEqual(await listed(api, 'dovi', 'grade4'), [second.roomCode]);
});

test('a room leaves the lobby when its host leaves, when everyone left, when it ends, and after a short idle time', async () => {
  const db = makeDatabase(seed()); const api = load(db);
  // host leaves a waiting room
  const a = await api.student('avi', 'grade3', { action: 'create', gameKey: 'connect-four' });
  assert.deepEqual(await listed(api, 'benny', 'grade3'), [a.roomCode]);
  await api.student('avi', 'grade3', { action: 'leave', gameKey: 'connect-four', roomCode: a.roomCode });
  assert.deepEqual(await listed(api, 'benny', 'grade3'), []);
  // a started game whose players all left
  const b = await api.student('avi', 'grade3', { action: 'create', gameKey: 'tic-tac-toe' });
  await api.student('benny', 'grade3', { action: 'join', gameKey: 'tic-tac-toe', roomCode: b.roomCode });
  await api.student('avi', 'grade3', { action: 'start', gameKey: 'tic-tac-toe', roomCode: b.roomCode });
  await api.student('avi', 'grade3', { action: 'leave', gameKey: 'tic-tac-toe', roomCode: b.roomCode });
  assert.equal(roomOf(db, b.roomCode).state, 'playing', 'one boy is still in it');
  await api.student('benny', 'grade3', { action: 'leave', gameKey: 'tic-tac-toe', roomCode: b.roomCode });
  assert.equal(roomOf(db, b.roomCode).state, 'closed', 'nobody left: closed');
  assert.deepEqual(await listed(api, 'dovi', 'grade4'), []);
  // a game that ends leaves the lobby at once
  const c = await api.student('avi', 'grade3', { action: 'create', gameKey: 'tic-tac-toe' });
  await api.student('benny', 'grade3', { action: 'join', gameKey: 'tic-tac-toe', roomCode: c.roomCode });
  await api.student('avi', 'grade3', { action: 'start', gameKey: 'tic-tac-toe', roomCode: c.roomCode });
  assert.deepEqual(await listed(api, 'dovi', 'grade4'), [c.roomCode], 'a game going on can be joined or watched');
  for (const [who, index] of [['avi', 0], ['benny', 3], ['avi', 1], ['benny', 4], ['avi', 2]]) await api.student(who, 'grade3', { action: 'move', gameKey: 'tic-tac-toe', roomCode: c.roomCode, move: { type: 'place', index } });
  assert.equal(roomOf(db, c.roomCode).state, 'finished');
  assert.deepEqual(await listed(api, 'dovi', 'grade4'), [], 'finished: not in the lobby any more');
  // an idle waiting room is hidden and swept
  const d = await api.student('benny', 'grade3', { action: 'create', gameKey: 'connect-four' });
  assert.deepEqual(await listed(api, 'avi', 'grade3'), [d.roomCode]);
  const old = Date.now() - 11 * 60 * 1000;
  db.write(`${ROOMS}/arcade-${d.roomCode}/updatedAt`, old);
  db.write(`b3Private/multiplayerGames/workspaces/${WS}/lobbies/${LOBBY}/rooms/${d.roomCode}/updatedAt`, old);
  assert.deepEqual(await listed(api, 'avi', 'grade3'), [], 'idle for ten minutes: gone from the lobby');
  await api.student('avi', 'grade3', { action: 'cleanup' });
  assert.equal(roomOf(db, d.roomCode), null, 'and removed by the cleanup');
});

test('Play again restarts the same room for the boys still in it (a boy who left stays out; a second press changes nothing)', async () => {
  const db = makeDatabase(seed()); const api = load(db);
  const r = await api.student('avi', 'grade3', { action: 'create', gameKey: 'tic-tac-toe' });
  const call = (who, action, extra = {}) => api.student(who, 'grade3', { action, gameKey: 'tic-tac-toe', roomCode: r.roomCode, ...extra });
  await call('benny', 'join'); await call('avi', 'start');
  for (const [who, index] of [['avi', 0], ['benny', 3], ['avi', 1], ['benny', 4], ['avi', 2]]) await call(who, 'move', { move: { type: 'place', index } });
  assert.equal(roomOf(db, r.roomCode).state, 'finished');
  await assert.rejects(api.student('dovi', 'grade4', { action: 'play-again', gameKey: 'tic-tac-toe', roomCode: r.roomCode }), /./, 'a boy who was not in the game cannot restart it');
  await call('benny', 'play-again');
  let room = roomOf(db, r.roomCode);
  assert.equal(room.state, 'countdown', 'both boys are still in: a new round is on its way');
  assert.equal(room.round, 2);
  assert.deepEqual(Object.keys(room.players).sort(), ['avi', 'benny']);
  assert.equal(room.game.finished, false, 'a fresh board');
  assert.equal(room.wins.avi, 1, 'wins carry over');
  assert.ok(db.read(`${ROOMS}/arcade-${r.roomCode}`), 'it is a live room again');
  await call('avi', 'play-again');           // the second press (avi saw the old screen)
  assert.equal(roomOf(db, r.roomCode).round, 2, 'a second press does not restart it again');
  // second game, then one boy leaves before pressing
  room = roomOf(db, r.roomCode); room.countdownAt = Date.now() - 1; db.write(`b3Private/multiplayerGames/workspaces/${WS}/lobbies/${LOBBY}/rooms/${r.roomCode}`, room);
  await call('avi', 'countdown-start');
  for (const [who, index] of [[room.game.turn, 0], [room.game.turn === 'avi' ? 'benny' : 'avi', 3]]) await call(who, 'move', { move: { type: 'place', index } }).catch(() => undefined);
  const stuck = roomOf(db, r.roomCode); stuck.state = 'finished'; stuck.game.finished = true; stuck.game.winner = 'avi'; stuck.finishedAt = Date.now() - 20000;
  db.write(`b3Private/multiplayerGames/workspaces/${WS}/lobbies/${LOBBY}/rooms/${r.roomCode}`, stuck);
  await call('benny', 'leave');
  await call('avi', 'play-again');
  room = roomOf(db, r.roomCode);
  assert.equal(room.state, 'lobby', 'one boy alone waits for a classmate');
  assert.deepEqual(Object.keys(room.players), ['avi']);
  assert.equal(room.round, 3);
  assert.ok(db.read(`${ROOMS}/arcade-${r.roomCode}`), 'the waiting room is offered to classmates again');
});

test('both copies of the Arcade function carry the new rules', () => {
  const fs = require('node:fs');
  const a = fs.readFileSync('backend/functions/multiplayer-games.js', 'utf8'), b = fs.readFileSync('backend/functions-staging/multiplayer-games.js', 'utf8');
  assert.equal(a, b, 'the staging copy is the same file');
  for (const needle of ['classGamesLocked(', 'closeOwnOtherRooms(', "action === 'play-again'", 'hostClassOpenFor(', 'staleRoom(']) assert.ok(a.includes(needle), needle);
});
