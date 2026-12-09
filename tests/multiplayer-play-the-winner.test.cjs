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
  for (const [studentId, name] of [['avi', 'Avi'], ['benny', 'Benny'], ['dan', 'Dan'], ['eli', 'Eli']]) {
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

test('play the winner: watchers join a line, wins are counted, the winner keeps the table', async () => {
  const database = makeDatabase(fictionalClass());
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  let adminMock;
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return adminMock;
    if (request === 'firebase-functions/v2/https') return { onCall: (_options, handler) => handler, HttpsError };
    return originalLoad.call(this, request, parent, isMain);
  };
  let action;
  try {
    adminMock = { apps: [], initializeApp() { this.apps.push({}); }, database: () => database };
    delete require.cache[require.resolve('../backend/functions/multiplayer-games.js')];
    action = require('../backend/functions/multiplayer-games.js').multiplayerGameAction;
  } finally { Module._load = originalLoad; }
  const names = { avi: 'Avi', benny: 'Benny', dan: 'Dan', eli: 'Eli' };
  const call = (studentId, data) => action({
    auth: { uid: `auth_${studentId}`, token: { b3StudentId: studentId, b3StudentName: names[studentId], b3ClassId: 'grade3' } },
    data: { workspaceId: 'testSchool', classId: 'grade3', gameKey: 'tic-tac-toe', ...data },
  });
  const publicRoom = code => database.read(`multiplayerCenter/workspaces/testSchool/classes/grade3/strategyRooms/${code}`);

  const { roomCode } = await call('avi', { action: 'create' });
  assert.equal(publicRoom(roomCode).allowSpectators, true, 'two-player rooms let classmates watch by default');
  await call('benny', { action: 'join', roomCode });
  await call('avi', { action: 'start', roomCode });
  await call('dan', { action: 'spectate', roomCode });
  await call('eli', { action: 'spectate', roomCode });
  await call('eli', { action: 'queue-winner', roomCode });
  await call('dan', { action: 'queue-winner', roomCode });
  assert.deepEqual(publicRoom(roomCode).winnerQueue, ['eli', 'dan']);

  // Avi (X) wins the top row.
  for (const [who, index] of [['avi', 0], ['benny', 3], ['avi', 1], ['benny', 4], ['avi', 2]]) {
    await call(who, { action: 'move', roomCode, move: { type: 'place', index } });
  }
  assert.equal(publicRoom(roomCode).state, 'finished');
  assert.deepEqual(publicRoom(roomCode).wins, { avi: 1 });
  await assert.rejects(call('dan', { action: 'next-round', roomCode }), /winner must choose/, 'only the first in line, and only after a wait');
  await assert.rejects(call('eli', { action: 'next-round', roomCode }), /winner must choose/, 'the first in line may not skip the winner right away');
  await call('avi', { action: 'next-round', roomCode });
  const second = publicRoom(roomCode);
  assert.deepEqual(second.players.map(player => player.studentId).sort(), ['avi', 'eli']);
  assert.deepEqual(second.winnerQueue, ['dan']);
  assert.ok(second.spectators.some(person => person.studentId === 'benny'), 'the loser goes to watch');
  assert.equal(second.wins.avi, 1, 'wins carry over to the next game');

  // The first boy in line can start the next game when the winner does not, once the wait is over.
  const order = database.read(`b3Private/multiplayerGames/workspaces/testSchool/classes/grade3/rooms/${roomCode}`).game.playersOrder;
  const winnerOfSecond = order[1]; // the second player wins: first player blunders
  const loserOfSecond = order[0];
  const cells = [[loserOfSecond, 3], [winnerOfSecond, 0], [loserOfSecond, 4], [winnerOfSecond, 1], [loserOfSecond, 8], [winnerOfSecond, 2]];
  for (const [who, index] of cells) await call(who, { action: 'move', roomCode, move: { type: 'place', index } });
  assert.equal(publicRoom(roomCode).wins[winnerOfSecond], winnerOfSecond === 'avi' ? 2 : 1);
  const key = `b3Private/multiplayerGames/workspaces/testSchool/classes/grade3/rooms/${roomCode}`;
  const finished = database.read(key);
  finished.finishedAt = Date.now() - 20_000;
  await database.ref(key).set(finished);
  await call('dan', { action: 'next-round', roomCode });
  const third = publicRoom(roomCode);
  assert.ok(third.players.some(player => player.studentId === 'dan'));
  assert.ok(third.players.some(player => player.studentId === winnerOfSecond), 'the winner stays');
});

test('a race game room can hold twelve players', () => {
  const core = require('../backend/functions/multiplayer-games-core.cjs');
  assert.equal(core.gameConfig('math-race').maxPlayers, 12);
  assert.equal(core.gameConfig('bingo').maxPlayers, 12);
  const race = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'b3-race.js'), 'utf8');
  assert.match(race, /MAX_PLAYERS = 12/);
});
