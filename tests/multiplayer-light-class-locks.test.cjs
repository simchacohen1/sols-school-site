'use strict';
// Regression for the 18 Dec 2026 download spike: the Arcade function (multiplayerGameAction) must not download the whole
// class record (the boys' saved words made ET ~316 KB) on its 5-second room-list calls, AND a teacher's lock or a game the
// teacher closes must still stop the boys on their very next call (nothing cached).
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function makeDatabase(seed) {
  const root = structuredClone(seed);
  const reads = [];
  const parts = p => String(p || '').split('/').filter(Boolean);
  const read = p => parts(p).reduce((v, k) => v?.[k], root) ?? null;
  const write = (p, value) => {
    const keys = parts(p); let parent = root;
    for (const k of keys.slice(0, -1)) parent = parent[k] ||= {};
    if (value == null) delete parent[keys.at(-1)]; else parent[keys.at(-1)] = structuredClone(value);
  };
  const snapshot = value => ({ val: () => value == null ? null : structuredClone(value), exists: () => value != null,
    forEach: fn => Object.entries(value || {}).forEach(([key, v]) => fn({ key, val: () => structuredClone(v) })) });
  const ref = p => ({
    get: async () => { reads.push(String(p || '')); return snapshot(read(p)); },
    once: async () => { reads.push(String(p || '')); return snapshot(read(p)); },
    set: async value => write(p, value),
    update: async updates => { for (const [k, v] of Object.entries(updates)) write(p ? p + '/' + k : k, v); },
    transaction: async fn => { const next = fn(structuredClone(read(p))); if (next === undefined) return { committed: false, snapshot: snapshot(read(p)) }; write(p, next); return { committed: true, snapshot: snapshot(read(p)) }; },
    remove: async () => write(p, null),
    orderByChild() { return this; }, orderByKey() { return this; }, startAt() { return this; }, endAt() { return this; }, limitToFirst() { return this; }, equalTo() { return this; },
    child: k => ref(p + '/' + k), push: () => ref(p + '/k' + Math.random().toString(36).slice(2)),
    onDisconnect: () => ({ remove: async () => {} }),
  });
  return { ref, read, write, reads };
}

function seed() {
  const words = {};
  for (let i = 0; i < 400; i++) words['w_' + i] = { hebrew: 'מילה', english: 'word ' + i, lessons: { l1: true }, practiceCount: 3 };
  return {
    b3Games: {
      siteSettings: {},
      workspaces: { testSchool: { classes: { grade3: {
        active: true, name: 'Grade 3', toolGrants: { 'multiplayer-center': true }, teacherIds: { teacher1: true },
        members: { avi: { name: 'Avi', active: true }, benny: { name: 'Benny', active: true } },
        studentVocabulary: { avi: words, benny: words }, resources: { big: 'x'.repeat(50000) }, managementAudit: { a: { at: 1 } },
      } }, teachers: { teacher1: { active: true, role: 'teacher', classIds: { grade3: true }, displayName: 'Teacher One' } } } },
      students: { avi: { memberships: { testSchool_grade3: { workspaceId: 'testSchool', classId: 'grade3', active: true } } },
        benny: { memberships: { testSchool_grade3: { workspaceId: 'testSchool', classId: 'grade3', active: true } } } },
    },
    multiplayerCenter: { workspaces: { testSchool: { classes: { grade3: { itemAccess: { defaultOn: { 'tic-tac-toe': true, checkers: true } } } } } } },
  };
}

function loadAction(database) {
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return { apps: [{}], initializeApp() {}, database: () => database };
    if (request === 'firebase-functions/v2/https') return { onCall: (_o, handler) => handler, HttpsError };
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../backend/functions/multiplayer-games.js')];
    return require('../backend/functions/multiplayer-games.js').multiplayerGameAction;
  } finally { Module._load = originalLoad; }
}

const CLASS = 'b3Games/workspaces/testSchool/classes/grade3';
const heavyRead = p => p === CLASS || /\/classes\/[^/]+\/(studentVocabulary|resources|managementAudit)(\/|$)/.test(p) || p === 'b3Games/workspaces/testSchool/classes';

test('Arcade calls read only small class fields, never the saved words or the whole class', async () => {
  const database = makeDatabase(seed());
  const action = loadAction(database);
  const asAvi = body => action({ auth: { uid: 'auth_avi', token: { b3StudentId: 'avi', b3StudentName: 'Avi', b3ClassId: 'grade3' } }, data: { workspaceId: 'testSchool', classId: 'grade3', ...body } });
  const asTeacher = body => action({ auth: { uid: 'teacher1', token: { name: 'Teacher One' } }, data: { workspaceId: 'testSchool', classId: 'grade3', ...body } });
  await asAvi({ action: 'list-rooms' });
  await asAvi({ action: 'classmates' });
  const room = await asAvi({ action: 'create', gameKey: 'tic-tac-toe' });
  assert.ok(room.roomCode);
  await asTeacher({ action: 'list-rooms' });
  const bad = database.reads.filter(heavyRead);
  assert.deepEqual(bad, [], 'no whole-class or saved-words reads');
  assert.ok(database.reads.includes(CLASS + '/members'), 'membership is still checked against the live class members');
});

test('a game the teacher closes, and the Arcade lock, stop the boy on his very next call', async () => {
  const database = makeDatabase(seed());
  const action = loadAction(database);
  const asAvi = body => action({ auth: { uid: 'auth_avi', token: { b3StudentId: 'avi', b3StudentName: 'Avi', b3ClassId: 'grade3' } }, data: { workspaceId: 'testSchool', classId: 'grade3', ...body } });
  const access = 'multiplayerCenter/workspaces/testSchool/classes/grade3';

  assert.ok((await asAvi({ action: 'create', gameKey: 'checkers' })).roomCode, 'checkers is open');
  database.write(access + '/itemAccess/defaultOn/checkers', null); // the teacher closes checkers
  await assert.rejects(asAvi({ action: 'create', gameKey: 'checkers' }), /not opened|locked/i, 'closed at once, no waiting');
  assert.ok((await asAvi({ action: 'create', gameKey: 'tic-tac-toe' })).roomCode, 'the other game stays open');

  database.write(access + '/gamesLocked', true); // the teacher's "Lock Games" button
  await assert.rejects(asAvi({ action: 'list-rooms' }), /locked/i, 'the whole Arcade locks at once');
  database.write(access + '/gamesLocked', null);
  await asAvi({ action: 'list-rooms' });

  database.write(CLASS + '/members/avi/active', false); // a boy taken out of the class
  await assert.rejects(asAvi({ action: 'list-rooms' }), /membership/i, 'membership changes apply at once');
  database.write(CLASS + '/members/avi/active', true);
  database.write(CLASS + '/active', false); // the class turned off
  await assert.rejects(asAvi({ action: 'list-rooms' }), /membership/i, 'a turned-off class is refused at once');
});
