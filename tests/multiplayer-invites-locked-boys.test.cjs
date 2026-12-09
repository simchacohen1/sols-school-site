'use strict';

// A boy whose class has the Arcade locked is never listed, never invited, and gets his invitations back when the lock ends.
// Two linked classes (open grade3 + locked grade4), fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const WS = 'testSchool', MP = `multiplayerCenter/workspaces/${WS}`, LOBBY = 'lobby-1';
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

function seed() {
  const cls = (members) => ({ active: true, toolGrants: { 'multiplayer-center': true }, members, teacherIds: { teacher1: true } });
  return {
    b3Games: { workspaces: { [WS]: {
      classes: {
        grade3: cls({ avi: { name: 'Avi', active: true }, benny: { name: 'Benny', active: true } }),
        grade4: cls({ dovi: { name: 'Dovi', active: true } }),
      },
      teachers: { teacher1: { active: true, role: 'teacher', classIds: { grade3: true, grade4: true }, displayName: 'Teacher One' } } } },
      students: Object.fromEntries([['avi', 'grade3'], ['benny', 'grade3'], ['dovi', 'grade4']].map(([id, c]) => [id, { memberships: { [`${WS}_${c}`]: { workspaceId: WS, classId: c, active: true } } }])) },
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
    return (studentId, classId, data) => action({
      auth: { uid: 'auth_' + studentId, token: { b3StudentId: studentId, b3StudentName: studentId.toUpperCase(), b3ClassId: classId } },
      data: { workspaceId: WS, classId, ...data } });
  } finally { Module._load = original; }
}
const lockGrade4 = db => db.write(`b3Games/workspaces/${WS}/classes/grade4/locks`, { features: { 'multiplayer-center': { locked: true } } });
const unlockGrade4 = db => db.write(`b3Games/workspaces/${WS}/classes/grade4/locks`, null);
const ping = (call) => Promise.all([['avi', 'grade3'], ['benny', 'grade3'], ['dovi', 'grade4']].map(([id, c]) => call(id, c, { action: 'presence-ping' })));

test('a locked boy of a linked class is not listed or invitable by the open class; his lock ending brings him back', async () => {
  const db = makeDatabase(seed()); const call = load(db);
  await ping(call);
  assert.deepEqual((await call('avi', 'grade3', { action: 'online-list' })).online.map(r => r.studentId), ['benny', 'dovi']);

  lockGrade4(db);
  assert.deepEqual((await call('avi', 'grade3', { action: 'online-list' })).online.map(r => r.studentId), ['benny'], 'locked boy hidden from the online list');
  assert.deepEqual((await call('avi', 'grade3', { action: 'classmates' })).classmates.map(r => r.studentId), ['benny'], 'and from the classmates list');
  await assert.rejects(call('avi', 'grade3', { action: 'send-invite', gameKey: 'connect-four', toStudentId: 'dovi' }), /not available for games/i);
  assert.equal(db.read(`${MP}/lobbies/${LOBBY}/invites/dovi`), null, 'no invitation was written for the locked boy');
  await call('avi', 'grade3', { action: 'send-invite', gameKey: 'connect-four', toStudentId: 'benny' });
  assert.ok(db.read(`${MP}/lobbies/${LOBBY}/invites/benny/avi`), 'an open classmate still gets invitations');

  unlockGrade4(db);
  assert.deepEqual((await call('avi', 'grade3', { action: 'online-list' })).online.map(r => r.studentId), ['benny', 'dovi'], 'back when the lock ends');
  await call('avi', 'grade3', { action: 'send-invite', gameKey: 'connect-four', toStudentId: 'dovi' }).catch(e => { if (/Wait a few seconds/.test(e.message)) return; throw e; });
});
