'use strict';

// Fictional-data tests for "who is online" and game invitations: same class only, one open invite at a time,
// accept opens the room for both, decline closes it, and the Arcade locks still apply.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function makeDatabase(seed) {
  const root = structuredClone(seed || {});
  const parts = path => String(path || '').split('/').filter(Boolean);
  const read = path => parts(path).reduce((value, key) => value?.[key], root) ?? null;
  const write = (path, value) => {
    const keys = parts(path); let parent = root;
    for (const key of keys.slice(0, -1)) parent = parent[key] ||= {};
    if (value == null) delete parent[keys.at(-1)]; else parent[keys.at(-1)] = structuredClone(value);
  };
  const snap = value => ({ val: () => value == null ? null : structuredClone(value), exists: () => value != null });
  const ref = path => ({
    get: async () => snap(read(path)),
    set: async value => write(path, value),
    remove: async () => write(path, null),
    update: async updates => { for (const [key, value] of Object.entries(updates)) write(path ? path + '/' + key : key, value); },
    transaction: async update => {
      const next = update(read(path) == null ? null : structuredClone(read(path)));
      if (next === undefined) return { committed: false, snapshot: snap(read(path)) };
      write(path, next);
      return { committed: true, snapshot: snap(read(path)) };
    },
    orderByChild() { return this; }, endAt() { return this; }, limitToFirst() { return this; },
  });
  return { ref, read, write };
}

function seed() {
  const members = {};
  const students = {};
  for (const [id, name] of [['avi', 'Avi'], ['benny', 'Benny'], ['dovi', 'Dovi']]) {
    members[id] = { name, active: true };
    students[id] = { memberships: { testSchool_grade3: { workspaceId: 'testSchool', classId: 'grade3', active: true } } };
  }
  members.eli = { name: 'Eli', active: true, toolAccess: { 'multiplayer-center': false } };
  students.eli = { memberships: { testSchool_grade3: { workspaceId: 'testSchool', classId: 'grade3', active: true } } };
  return { b3Games: { workspaces: { testSchool: { classes: { grade3: { active: true, toolGrants: { 'multiplayer-center': true }, members, teacherIds: { teacher1: true } } },
    teachers: { teacher1: { active: true, role: 'teacher', classIds: { grade3: true }, displayName: 'Teacher One' } } } }, students },
    multiplayerCenter: { workspaces: { testSchool: { classes: { grade3: { itemAccess: { defaultOn: require('./arcade-all-open.cjs') } } } } } } };
}

function load(database) {
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return { apps: [{}], initializeApp() {}, database: () => database };
    if (request === 'firebase-functions/v2/https') return { onCall: (_options, handler) => handler, HttpsError };
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../backend/functions/multiplayer-games.js')];
    const action = require('../backend/functions/multiplayer-games.js').multiplayerGameAction;
    return (studentId, data) => action({
      auth: { uid: 'auth_' + studentId, token: { b3StudentId: studentId, b3StudentName: studentId.toUpperCase(), b3ClassId: 'grade3' } },
      data: { workspaceId: 'testSchool', classId: 'grade3', ...data },
    });
  } finally { Module._load = originalLoad; }
}

const inbox = (db, to, from) => db.read(`multiplayerCenter/workspaces/testSchool/classes/grade3/invites/${to}/${from}`);

test('online list shows only fresh, eligible classmates (not me, not stale, not blocked from the Arcade)', async () => {
  const db = makeDatabase(seed()); const call = load(db);
  for (const id of ['avi', 'benny', 'dovi', 'eli']) assert.deepEqual(await call(id, { action: 'presence-ping' }), { ok: true });
  db.write('multiplayerCenter/workspaces/testSchool/classes/grade3/presence/dovi/at', Date.now() - 10 * 60 * 1000);
  const { online } = await call('avi', { action: 'online-list' });
  assert.deepEqual(online.map(row => row.studentId), ['benny']);
});

test('a ping needs a real class member', async () => {
  const db = makeDatabase(seed()); const call = load(db);
  assert.deepEqual(await call('stranger', { action: 'presence-ping' }), { ok: false });
  assert.equal(db.read('multiplayerCenter/workspaces/testSchool/classes/grade3/presence/stranger'), null);
});

test('inviting needs an online classmate; accept returns the room; the room starts when both are in', async () => {
  const db = makeDatabase(seed()); const call = load(db);
  await call('avi', { action: 'presence-ping' });
  await assert.rejects(call('avi', { action: 'send-invite', toStudentId: 'benny', gameKey: 'tic-tac-toe' }), /not online/);
  await call('benny', { action: 'presence-ping' });
  await assert.rejects(call('avi', { action: 'send-invite', toStudentId: 'avi', gameKey: 'tic-tac-toe' }), /Choose a classmate/);
  await assert.rejects(call('avi', { action: 'send-invite', toStudentId: 'benny', gameKey: 'no-such-game' }), /Choose a game/);
  const sent = await call('avi', { action: 'send-invite', toStudentId: 'benny', gameKey: 'tic-tac-toe' });
  assert.match(sent.roomCode, /^\d{6}$/);
  const invite = inbox(db, 'benny', 'avi');
  assert.equal(invite.status, 'pending'); assert.equal(invite.fromName, 'AVI'); assert.equal(invite.gameName.length > 0, true);
  await assert.rejects(call('avi', { action: 'send-invite', toStudentId: 'benny', gameKey: 'tic-tac-toe' }), /Wait a few seconds/);

  // Only the invited boy can take the second seat.
  await call('dovi', { action: 'presence-ping' });
  await assert.rejects(call('dovi', { action: 'join', gameKey: 'tic-tac-toe', roomCode: sent.roomCode }), /reserved/);
  const accepted = await call('benny', { action: 'respond-invite', fromStudentId: 'avi', accept: true });
  assert.deepEqual(accepted, { accepted: true, roomCode: sent.roomCode, gameKey: 'tic-tac-toe' });
  assert.equal(inbox(db, 'benny', 'avi').status, 'accepted');
  await call('avi', { action: 'join', gameKey: 'tic-tac-toe', roomCode: sent.roomCode });
  const joined = await call('benny', { action: 'join', gameKey: 'tic-tac-toe', roomCode: sent.roomCode });
  assert.equal(joined.public.state, 'countdown', 'both are in, so the game starts together');
  assert.equal(joined.public.players.length, 2);
});

test('declining closes the room; an expired or unknown invite is refused', async () => {
  const db = makeDatabase(seed()); const call = load(db);
  await call('benny', { action: 'presence-ping' });
  const sent = await call('avi', { action: 'send-invite', toStudentId: 'benny', gameKey: 'connect-four' });
  assert.deepEqual(await call('benny', { action: 'respond-invite', fromStudentId: 'avi', accept: false }), { accepted: false });
  assert.equal(inbox(db, 'benny', 'avi'), null);
  assert.equal(db.read(`b3Private/multiplayerGames/workspaces/testSchool/classes/grade3/rooms/${sent.roomCode}`).state, 'closed');
  await assert.rejects(call('benny', { action: 'respond-invite', fromStudentId: 'avi', accept: true }), /expired/);

  db.write('multiplayerCenter/workspaces/testSchool/classes/grade3/invitesOut/avi/at', 0);
  await call('avi', { action: 'send-invite', toStudentId: 'benny', gameKey: 'connect-four' });
  db.write('multiplayerCenter/workspaces/testSchool/classes/grade3/invites/benny/avi/expiresAt', Date.now() - 1000);
  await assert.rejects(call('benny', { action: 'respond-invite', fromStudentId: 'avi', accept: true }), /expired/);
});

test('a new invite from the same boy to someone else withdraws the earlier one', async () => {
  const db = makeDatabase(seed()); const call = load(db);
  await call('benny', { action: 'presence-ping' }); await call('dovi', { action: 'presence-ping' });
  await call('avi', { action: 'send-invite', toStudentId: 'benny', gameKey: 'tic-tac-toe' });
  db.write('multiplayerCenter/workspaces/testSchool/classes/grade3/invitesOut/avi/at', 0);
  await call('avi', { action: 'send-invite', toStudentId: 'dovi', gameKey: 'tic-tac-toe' });
  assert.equal(inbox(db, 'benny', 'avi'), null);
  assert.equal(inbox(db, 'dovi', 'avi').status, 'pending');
});
