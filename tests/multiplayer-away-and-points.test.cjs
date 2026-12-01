'use strict';

// Fictional-data tests: players who leave mid-game must not leave the others stuck,
// and finished games must pay Student Rewards points, capped per day.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const core = require('../backend/functions/multiplayer-games-core.cjs');

function loadBackend(dir) {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return { apps: [{}], initializeApp() {}, database() { throw new Error('Unexpected Firebase access in unit test'); } };
    if (request === 'firebase-functions/v2/https') return { onCall: (_options, handler) => handler, HttpsError: class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } } };
    return originalLoad.call(this, request, parent, isMain);
  };
  try { return require(`../backend/${dir}/multiplayer-games.js`)._test; }
  finally { Module._load = originalLoad; }
}

const workspaceId = 'testSchool';
const classId = 'grade3';
const roomCode = '424242';
const roomPath = `b3Private/multiplayerGames/workspaces/${workspaceId}/classes/${classId}/rooms/${roomCode}`;
const publicPath = `multiplayerCenter/workspaces/${workspaceId}/classes/${classId}/strategyRooms/${roomCode}`;
const policyPath = `b3Games/workspaces/${workspaceId}/classes/${classId}/multiplayerGamePoints`;
const rewards = id => ({ studentRewards: { students: { ['r_' + id]: { id: 'r_' + id, b3StudentId: id, name: id.toUpperCase(), classId: 'b3_grade3', rewardBalance: 0, active: true } } } });
const seedRewards = (db, ids) => ids.forEach(id => db.write('studentRewards/students/r_' + id, rewards(id).studentRewards.students['r_' + id]));
const balance = (db, id) => db.read('b3Private/multiplayerGames/gameCenter/students/' + id + '/balance') || 0;
const rewardsBalance = (db, id) => db.read('studentRewards/students/r_' + id + '/rewardBalance');
const today = () => require('../backend/functions/multiplayer-game-points-core.cjs').nyDay(Date.now());

function memoryDb(seed) {
  const root = structuredClone(seed || {});
  const keys = path => String(path || '').split('/').filter(Boolean);
  const read = path => keys(path).reduce((value, key) => value?.[key], root) ?? null;
  const write = (path, value) => {
    const parts = keys(path); let parent = root;
    for (const key of parts.slice(0, -1)) parent = parent[key] ||= {};
    if (value == null) delete parent[parts.at(-1)]; else parent[parts.at(-1)] = structuredClone(value);
  };
  const snap = value => ({ val: () => value == null ? null : structuredClone(value), exists: () => value != null });
  return {
    read, write,
    ref: path => ({
      get: async () => snap(read(path)),
      set: async value => write(path, value),
      update: async updates => { for (const [key, value] of Object.entries(updates)) write(path ? path + '/' + key : key, value); },
      transaction: async update => {
        const next = update(read(path) == null ? null : structuredClone(read(path)));
        if (next === undefined) return { committed: false, snapshot: snap(read(path)) };
        write(path, next);
        return { committed: true, snapshot: snap(read(path)) };
      },
    }),
  };
}

const actor = (studentId, name = studentId) => ({ studentId, name, classId, workspaceId, actorRole: 'student' });

function playingRoom(gameKey, ids, extra = {}) {
  const players = Object.fromEntries(ids.map((id, index) => [id, { name: id.toUpperCase(), role: 'student', active: true, joinedAt: index + 1 }]));
  const game = core.createGameState(gameKey, players, { seed: 7 });
  core.startGameState(gameKey, game, core.participantIds(players));
  return { roomCode, gameKey, host: ids[0], hostName: ids[0].toUpperCase(), state: 'playing', createdAt: Date.now(), updatedAt: Date.now(),
    startedAt: Date.now(), awardId: 'award-1', round: 1, players, game, ...extra };
}

for (const dir of ['functions', 'functions-staging']) {
  const { mutateRoom } = loadBackend(dir);

  test(`${dir}: host leaving a game in progress hands it over instead of closing it`, async () => {
    const db = memoryDb();
    db.write(roomPath, playingRoom('connect-four', ['avi', 'benny']));
    await mutateRoom(db, actor('avi'), 'connect-four', roomCode, 'leave');
    const room = db.read(roomPath);
    assert.equal(room.state, 'playing');
    assert.equal(room.host, 'benny');
    assert.ok(room.players.avi.leftAt > 0);
    const view = db.read(publicPath);
    assert.deepEqual(view.awayPlayers.map(p => p.studentId), ['avi'], 'the remaining player is told who left');

    // Leaving from a lobby still closes the room, as before.
    const lobby = playingRoom('connect-four', ['avi', 'benny']); lobby.state = 'lobby'; delete lobby.players.benny;
    db.write(roomPath, lobby);
    await mutateRoom(db, actor('avi'), 'connect-four', roomCode, 'leave');
    assert.equal(db.read(roomPath).state, 'closed');
  });

  test(`${dir}: the student who stays wins after the grace period and is paid Game Center points`, async () => {
    const db = memoryDb();
    seedRewards(db, ['avi', 'benny']);
    db.write(roomPath, playingRoom('tic-tac-toe', ['avi', 'benny']));
    await mutateRoom(db, actor('benny'), 'tic-tac-toe', roomCode, 'leave');
    await assert.rejects(mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'claim-forfeit'), /a little longer/);
    db.write(`${roomPath}/players/benny/leftAt`, Date.now() - 60_000);
    await assert.rejects(mutateRoom(db, actor('benny'), 'tic-tac-toe', roomCode, 'claim-forfeit'), /Only a player/);
    const result = await mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'claim-forfeit');
    assert.equal(result.public.state, 'finished');
    assert.equal(result.public.winner, 'avi');
    assert.deepEqual(result.public.forfeitBy, ['benny']);
    // No policy saved: the defaults pay 5 for a win (no sportsmanship bonus when a player left), cap 20.
    assert.deepEqual(result.points, { earned: 5, cap: 20, balance: 5, computerGame: false });
    assert.equal(balance(db, 'avi'), 5);
    assert.equal(balance(db, 'benny'), 0, 'the student who left earns nothing');
    const entries = Object.values(db.read('b3Private/multiplayerGames/gameCenter/ledger/avi'));
    assert.equal(entries.length, 1);
    assert.equal(entries[0].status, 'approved');
    assert.equal(rewardsBalance(db, 'avi'), 0, 'Student Rewards balance is untouched by games');
    assert.equal(db.read('studentRewards/pointRequests'), null, 'nothing from a game appears in Student Rewards history');

    const settle = await mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'settle');
    assert.equal(settle.points.earned, 5, 'settling again reports the same award');
    assert.equal(balance(db, 'avi'), 5, 'and does not pay twice');
  });

  test(`${dir}: an absent player's turn passes on in a three-player game`, async () => {
    const db = memoryDb();
    db.write(roomPath, playingRoom('uno-style', ['avi', 'benny', 'chana']));
    const turnHolder = db.read(roomPath).game.turn;
    await mutateRoom(db, actor(turnHolder), 'uno-style', roomCode, 'leave');
    const stayer = ['avi', 'benny', 'chana'].find(id => id !== turnHolder);
    db.write(`${roomPath}/players/${turnHolder}/leftAt`, Date.now() - 60_000);
    const result = await mutateRoom(db, actor(stayer), 'uno-style', roomCode, 'claim-forfeit');
    assert.equal(result.public.state, 'playing');
    assert.notEqual(result.public.turn, turnHolder);
    assert.ok(result.public.players.some(p => p.studentId === result.public.turn), 'the turn moves to a player who is still here');
  });

  test(`${dir}: Math Race moves on when only the absent player had not answered`, async () => {
    const db = memoryDb();
    db.write(roomPath, playingRoom('math-race', ['avi', 'benny', 'chana']));
    const answer = db.read(roomPath).game.questions[0].answer;
    await mutateRoom(db, actor('avi'), 'math-race', roomCode, 'move', { type: 'answer', answer });
    await mutateRoom(db, actor('benny'), 'math-race', roomCode, 'move', { type: 'answer', answer });
    await mutateRoom(db, actor('chana'), 'math-race', roomCode, 'leave');
    db.write(`${roomPath}/players/chana/leftAt`, Date.now() - 60_000);
    const result = await mutateRoom(db, actor('avi'), 'math-race', roomCode, 'claim-forfeit');
    assert.equal(result.public.question.index, 2);
  });

  test(`${dir}: a rematch after a draw pays points again for the new round`, async () => {
    const db = memoryDb();
    seedRewards(db, ['avi', 'benny']);
    db.write(`b3Private/multiplayerGames/gamePointsDaily/avi/${today()}`, { total: 3, awards: { 'award-1': { amount: 3, done: true } } });
    const room = playingRoom('tic-tac-toe', ['avi', 'benny'], { round: 2 });
    db.write(roomPath, room);
    const [x, o] = room.game.playersOrder;
    for (const [player, index] of [[x, 0], [o, 3], [x, 1], [o, 4], [x, 2]]) {
      await mutateRoom(db, actor(player), 'tic-tac-toe', roomCode, 'move', { type: 'place', index });
    }
    assert.equal(balance(db, x), 5 + 1, 'the winner gets the win plus the sportsmanship point (everyone stayed)');
    assert.equal(balance(db, o), 2 + 1, 'the other player gets the finish points plus sportsmanship');
    assert.equal(db.read(`b3Private/multiplayerGames/gamePointsDaily/avi/${today()}`).awards['award-1_r2'].done, true);
  });

  test(`${dir}: the teacher's daily cap limits what one boy earns, across games`, async () => {
    const db = memoryDb();
    seedRewards(db, ['avi', 'benny']);
    db.write(policyPath, { win: 5, finish: 2, sportsmanship: 0, computerMultiplier: 0.5, dailyCap: 7 });
    for (const round of [1, 2, 3]) {
      const room = playingRoom('tic-tac-toe', ['avi', 'benny'], { round, awardId: 'cap-room' });
      db.write(roomPath, room);
      const [x, o] = room.game.playersOrder;
      for (const [player, index] of [[x, 0], [o, 3], [x, 1], [o, 4], [x, 2]]) {
        await mutateRoom(db, actor(player), 'tic-tac-toe', roomCode, 'move', { type: 'place', index });
      }
      assert.equal(balance(db, x) <= 7 && balance(db, o) <= 7, true);
    }
    const [x] = playingRoom('tic-tac-toe', ['avi', 'benny']).game.playersOrder;
    assert.equal(balance(db, x), 7, 'the winner of every round stops at the cap');
  });

  test(`${dir}: a daily cap of 0 turns game points off`, async () => {
    const db = memoryDb();
    seedRewards(db, ['avi', 'benny']);
    db.write(policyPath, { win: 5, finish: 2, sportsmanship: 1, computerMultiplier: 0.5, dailyCap: 0 });
    db.write(roomPath, playingRoom('tic-tac-toe', ['avi', 'benny']));
    await mutateRoom(db, actor('benny'), 'tic-tac-toe', roomCode, 'leave');
    db.write(`${roomPath}/players/benny/leftAt`, Date.now() - 60_000);
    const result = await mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'claim-forfeit');
    assert.equal(result.points.earned, 0);
    assert.equal(balance(db, 'avi'), 0);
    assert.equal(db.read('studentRewards/pointRequests'), null);
  });
}
