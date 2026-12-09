'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function makeDatabase(seed) {
  const root = structuredClone(seed || {});
  const transactionFailures = new Map();
  const transactionQueues = new Map();
  const parts = path => String(path || '').split('/').filter(Boolean);
  const read = path => parts(path).reduce((value, key) => value?.[key], root) ?? null;
  const write = (path, value) => {
    const keys = parts(path);
    if (!keys.length) throw new Error('Root replacement is not used by this fixture.');
    let parent = root;
    for (const key of keys.slice(0, -1)) parent = parent[key] ||= {};
    if (value == null) delete parent[keys.at(-1)];
    else parent[keys.at(-1)] = structuredClone(value);
  };
  const snapshot = value => ({ val: () => value == null ? null : structuredClone(value), exists: () => value != null });
  const ref = path => ({
    get: async () => snapshot(read(path)),
    set: async value => { write(path, value); },
    transaction: update => {
      const previous = transactionQueues.get(path) || Promise.resolve();
      const operation = previous.then(() => {
        if ((transactionFailures.get(path) || 0) > 0) {
          transactionFailures.set(path, transactionFailures.get(path) - 1);
          throw new Error('Synthetic temporary transaction failure.');
        }
        const current = read(path);
        const next = update(current == null ? null : structuredClone(current));
        if (next === undefined) return { committed: false, snapshot: snapshot(current) };
        write(path, next);
        return { committed: true, snapshot: snapshot(read(path)) };
      });
      transactionQueues.set(path, operation.then(() => undefined, () => undefined));
      return operation;
    },
    update: async updates => { for (const [key, value] of Object.entries(updates)) write(path ? path + '/' + key : key, value); },
    orderByChild() { return this; }, endAt() { return this; }, limitToFirst() { return this; },
  });
  return { ref, read, root, failNextTransaction: path => transactionFailures.set(path, 1) };
}

function fictionalClass() {
  const seed = { b3Games: {
    workspaces: { testSchool: { classes: {
      grade3: { active: true, toolGrants: { 'multiplayer-center': true }, members: {}, teacherIds: { teacher1: true }, multiplayerGamePoints: { win: 10, finish: 4, sportsmanship: 2, computerMultiplier: 0.5, dailyCap: 30 } },
      grade4: { active: true, toolGrants: { 'multiplayer-center': true }, members: {} },
    }, teachers: {} } },
    students: {},
  } };
  for (const [studentId, name] of [['avi', 'Avi'], ['benny', 'Benny']]) {
    seed.b3Games.workspaces.testSchool.classes.grade3.members[studentId] = { name, active: true };
    seed.b3Games.students[studentId] = { memberships: { 'testSchool_grade3': {
      workspaceId: 'testSchool', classId: 'grade3', active: true,
    } } };
  }
  seed.b3Games.workspaces.testSchool.classes.grade4.members.chana = { name: 'Chana', active: true };
  seed.b3Games.students.chana = { memberships: { testSchool_grade4: { workspaceId: 'testSchool', classId: 'grade4', active: true } } };
  seed.b3Games.workspaces.testSchool.teachers.teacher1 = { active: true, role: 'teacher', classIds: { grade3: true }, displayName: 'Teacher One' };
  seed.studentRewards = { students: { r_avi: { id: 'r_avi', b3StudentId: 'avi', name: 'Avi', classId: 'b3_grade3', rewardBalance: 18, active: true } } };
  seed.multiplayerCenter = { workspaces: { testSchool: { classes: { grade3: { itemAccess: { defaultOn: require('./arcade-all-open.cjs') } }, grade4: { itemAccess: { defaultOn: require('./arcade-all-open.cjs') } } } } } };
  return seed;
}

// ── Linked classes: a teacher links classes so their boys share one game lobby ──────────────────────────────────
function load(database) {
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  let adminMock, action;
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return adminMock;
    if (request === 'firebase-functions/v2/https') return { onCall: (_options, handler) => handler, HttpsError };
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    adminMock = { apps: [], initializeApp() { this.apps.push({}); }, database: () => database };
    delete require.cache[require.resolve('../backend/functions/multiplayer-games.js')];
    action = require('../backend/functions/multiplayer-games.js').multiplayerGameAction;
  } finally { Module._load = originalLoad; }
  const names = { avi: 'Avi', benny: 'Benny', chana: 'Chana', dov: 'Dov' };
  const student = (studentId, data, classId) => action({
    auth: { uid: `auth_${studentId}`, token: { b3StudentId: studentId, b3StudentName: names[studentId], b3ClassId: classId } },
    data: { workspaceId: 'testSchool', classId, ...data },
  });
  const teacher = (uid, data, classId = 'grade3') => action({ auth: { uid, token: { name: uid } }, data: { workspaceId: 'testSchool', classId, ...data } });
  return { student, teacher };
}

function seed() {
  const data = fictionalClass();
  const ws = data.b3Games.workspaces.testSchool;
  data.multiplayerCenter.workspaces.testSchool.classes.grade5 = { itemAccess: { defaultOn: require('./arcade-all-open.cjs') } };
  ws.classes.grade5 = { active: true, toolGrants: { 'multiplayer-center': true }, members: { dov: { name: 'Dov', active: true } }, teacherIds: { teacher1: true } };
  data.b3Games.students.dov = { memberships: { testSchool_grade5: { workspaceId: 'testSchool', classId: 'grade5', active: true } } };
  ws.classes.grade4.teacherIds = { teacher1: true };
  ws.teachers.teacher1.classIds = { grade3: true, grade4: true };
  ws.teachers.teacher2 = { active: true, role: 'teacher', classIds: { grade3: true }, displayName: 'Teacher Two' };
  ws.classes.grade3.teacherIds.teacher2 = true;
  return data;
}

test('without a link each class keeps its own lobby', async () => {
  const database = makeDatabase(seed());
  const { student } = load(database);
  const room = await student('avi', { action: 'create', gameKey: 'tic-tac-toe' }, 'grade3');
  assert.ok(database.read(`multiplayerCenter/workspaces/testSchool/classes/grade3/strategyRooms/${room.roomCode}`));
  assert.equal(database.read('multiplayerCenter/workspaces/testSchool/lobbies'), null);
  const identity = await student('chana', { action: 'identity' }, 'grade4');
  assert.equal(identity.lobbyId, null);
  assert.deepEqual((await student('chana', { action: 'list-rooms' }, 'grade4')).rooms, {});
});

test('a teacher links two classes and their boys share rooms, invitations and the online list', async () => {
  const database = makeDatabase(seed());
  const { student, teacher } = load(database);
  const before = await teacher('teacher1', { action: 'get-lobby-link' });
  assert.deepEqual(before.classes.map(row => row.id).sort(), ['grade3', 'grade4']);
  assert.equal(before.isLinked, false);

  const saved = await teacher('teacher1', { action: 'set-lobby-link', classIds: ['grade3', 'grade4'] });
  assert.equal(saved.isLinked, true);
  const lobbyId = saved.lobbyId;
  assert.match(lobbyId, /^lobby-[0-9a-f]{10}$/);
  const link = database.read(`multiplayerCenter/workspaces/testSchool/lobbyLinks/${lobbyId}`);
  assert.deepEqual(link.classes, { grade3: true, grade4: true });
  assert.equal(link.teachers.teacher1, true);
  assert.equal(database.read('multiplayerCenter/workspaces/testSchool/lobbyOf/grade4'), lobbyId);

  const identity = await student('chana', { action: 'identity' }, 'grade4');
  assert.equal(identity.lobbyId, lobbyId);
  assert.deepEqual(identity.lobbyClassIds, ['grade3', 'grade4']);
  assert.equal((await student('dov', { action: 'identity' }, 'grade5')).lobbyId, null, 'an unlinked class is not in the shared lobby');

  // Avi (grade 3) opens a game; Chana (grade 4) sees it, joins and plays in the same room.
  const room = await student('avi', { action: 'create', gameKey: 'tic-tac-toe' }, 'grade3');
  assert.ok(database.read(`multiplayerCenter/workspaces/testSchool/lobbies/${lobbyId}/strategyRooms/${room.roomCode}`), 'room mirrors live under the shared lobby');
  assert.equal(database.read(`multiplayerCenter/workspaces/testSchool/classes/grade3/strategyRooms/${room.roomCode}`), null);
  const seen = await student('chana', { action: 'list-rooms' }, 'grade4');
  assert.deepEqual(Object.keys(seen.rooms), [`arcade-${room.roomCode}`]);
  await student('chana', { action: 'join', gameKey: 'tic-tac-toe', roomCode: room.roomCode }, 'grade4');
  const stored = database.read(`b3Private/multiplayerGames/workspaces/testSchool/lobbies/${lobbyId}/rooms/${room.roomCode}`);
  assert.deepEqual(Object.keys(stored.players).sort(), ['avi', 'chana']);
  // The third class never sees it.
  assert.deepEqual((await student('dov', { action: 'list-rooms' }, 'grade5')).rooms, {});
  await assert.rejects(student('dov', { action: 'join', gameKey: 'tic-tac-toe', roomCode: room.roomCode }, 'grade5'), /no longer available/);

  // Online list and invitations cross the classes.
  await student('chana', { action: 'presence-ping' }, 'grade4');
  const online = await student('avi', { action: 'online-list' }, 'grade3');
  assert.deepEqual(online.online.map(row => row.studentId), ['chana']);
  assert.deepEqual((await student('avi', { action: 'classmates' }, 'grade3')).classmates.map(row => row.studentId).sort(), ['benny', 'chana']);
  assert.equal((await student('chana', { action: 'lobby-of' }, 'grade4')).lobbyId, lobbyId);
  const invite = await student('avi', { action: 'send-invite', gameKey: 'connect-four', toStudentId: 'chana' }, 'grade3');
  assert.ok(database.read(`multiplayerCenter/workspaces/testSchool/lobbies/${lobbyId}/invites/chana/avi`));
  const accepted = await student('chana', { action: 'respond-invite', fromStudentId: 'avi', accept: true }, 'grade4');
  assert.equal(accepted.roomCode, invite.roomCode);
});

test("locks still follow each boy's own class", async () => {
  const database = makeDatabase(seed());
  const { student, teacher } = load(database);
  await teacher('teacher1', { action: 'set-lobby-link', classIds: ['grade3', 'grade4'] });
  const grade4 = database.read('b3Games/workspaces/testSchool/classes/grade4');
  await database.ref('b3Games/workspaces/testSchool/classes/grade4').set({ ...grade4, access: { mode: 'locked' } });
  await assert.rejects(student('chana', { action: 'create', gameKey: 'tic-tac-toe' }, 'grade4'), /locked for your class/);
  const room = await student('avi', { action: 'create', gameKey: 'tic-tac-toe' }, 'grade3');
  assert.match(room.roomCode, /^\d{6}$/, 'the unlocked class can still play in the shared lobby');
  await assert.rejects(student('chana', { action: 'join', gameKey: 'tic-tac-toe', roomCode: room.roomCode }, 'grade4'), /locked for your class/);
});

test('only a teacher assigned to every class can link them, and links can be removed', async () => {
  const database = makeDatabase(seed());
  const { student, teacher } = load(database);
  await assert.rejects(teacher('teacher2', { action: 'set-lobby-link', classIds: ['grade3', 'grade4'] }), /assigned to you/);
  await assert.rejects(student('avi', { action: 'set-lobby-link', classIds: ['grade3', 'grade4'] }, 'grade3'), /Only a teacher/);
  await assert.rejects(teacher('teacher1', { action: 'set-lobby-link', classIds: ['grade3', '../x'] }), /Choose which classes/);
  const saved = await teacher('teacher1', { action: 'set-lobby-link', classIds: ['grade3', 'grade4'] });
  // A class that already belongs to another link cannot be pulled into a second one.
  database.root.b3Games.workspaces.testSchool.teachers.teacher2.classIds = { grade3: true, grade5: true };
  database.root.b3Games.workspaces.testSchool.classes.grade5.teacherIds.teacher2 = true;
  await assert.rejects(teacher('teacher2', { action: 'set-lobby-link', classIds: ['grade3', 'grade5'] }, 'grade5'), /already linked/);
  const removed = await teacher('teacher1', { action: 'set-lobby-link', classIds: ['grade3'] });
  assert.equal(removed.isLinked, false);
  assert.equal(database.read(`multiplayerCenter/workspaces/testSchool/lobbyLinks/${saved.lobbyId}`), null);
  assert.equal(database.read('multiplayerCenter/workspaces/testSchool/lobbyOf/grade4'), null);
  assert.equal((await student('chana', { action: 'identity' }, 'grade4')).lobbyId, null);
});
