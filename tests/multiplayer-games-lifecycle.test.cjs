'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const core = require('../backend/functions/multiplayer-games-core.cjs');
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'firebase-admin') return { apps: [{}], initializeApp() {}, database() { throw new Error('Unexpected Firebase access in unit test'); } };
  if (request === 'firebase-functions/v2/https') return { onCall: (_options, handler) => handler, HttpsError: class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } } };
  return originalLoad.call(this, request, parent, isMain);
};
const { mutateRoom, reserveMatchmakingRoom, publishMatchmakingMirror } = require('../backend/functions/multiplayer-games')._test;
Module._load = originalLoad;

const workspaceId = 'test-workspace';
const classId = 'test-class';
const roomCode = '123456';
const roomPath = 'b3Private/multiplayerGames/workspaces/' + workspaceId + '/classes/' + classId + '/rooms/' + roomCode;
const handsPath = roomPath + '/hands';

function databaseWith(room) {
  let current = structuredClone(room);
  const writes = [];
  return {
    writes,
    current: () => structuredClone(current),
    ref(path) {
      if (!path) return { update: async values => { writes.push(structuredClone(values)); } };
      if (path !== roomPath) throw new Error('Unexpected database path: ' + path);
      return {
        transaction: async update => {
          const next = update(structuredClone(current));
          if (next === undefined) return { committed: false, snapshot: { val: () => structuredClone(current) } };
          current = next;
          return { committed: true, snapshot: { val: () => structuredClone(current) } };
        },
      };
    },
  };
}

function actor(studentId, name) {
  return { studentId, name, classId, workspaceId };
}

test('concurrent matchmaking room reservations preserve the first room state', async () => {
  const path = '/private/match/123456';
  let current = null;
  let serial = Promise.resolve();
  const db = { ref: requestedPath => {
    assert.equal(requestedPath, path);
    return { transaction: update => {
      const run = serial.then(() => {
        const next = update(structuredClone(current));
        if (next !== undefined) current = next;
        return { committed: next !== undefined, snapshot: { val: () => structuredClone(current) } };
      });
      serial = run.then(() => undefined);
      return run;
    } };
  } };
  const initial = { roomCode: '123456', gameKey: 'tic-tac-toe', host: 'avi', matchmaking: true, state: 'lobby', players: { avi: { active: true } } };
  const changed = { ...initial, state: 'playing', players: { ...initial.players, benny: { active: true } } };
  const [first, retry] = await Promise.all([
    reserveMatchmakingRoom(db, path, initial, 'tic-tac-toe', 'avi'),
    reserveMatchmakingRoom(db, path, changed, 'tic-tac-toe', 'avi'),
  ]);
  assert.equal(first.created, true);
  assert.equal(retry.created, false);
  assert.deepEqual(current, initial);
});

test('matchmaking retry repairs a missing mirror and rejects stale mirror state', async () => {
  let current = null;
  const db = { ref: () => ({ transaction: async update => {
    const next = update(structuredClone(current));
    if (next !== undefined) current = next;
    return { committed: next !== undefined, snapshot: { val: () => structuredClone(current) } };
  } }) };
  await publishMatchmakingMirror(db, '/public/match', { state: 'lobby', updatedAt: 10 }, 10);
  assert.deepEqual(current, { state: 'lobby', updatedAt: 10 });
  await publishMatchmakingMirror(db, '/public/match', { state: 'playing', updatedAt: 20 }, 20);
  await publishMatchmakingMirror(db, '/public/match', { state: 'lobby', updatedAt: 10 }, 10);
  assert.deepEqual(current, { state: 'playing', updatedAt: 20 });
});

test('a student can leave and rejoin a playing room without losing private cards or game progress', async () => {
  const players = {
    host: { name: 'Host', active: true, joinedAt: 1 },
    guest: { name: 'Guest', active: true, joinedAt: 2 },
  };
  const game = {
    deck: [{ id: 3, rank: 3, suit: 0 }],
    hands: { host: [{ id: 0, rank: 0, suit: 0 }], guest: [{ id: 1, rank: 1, suit: 0 }] },
    books: { host: [], guest: [2] },
    playersOrder: ['host', 'guest'],
    turn: 'guest',
    winner: null,
    draw: false,
    finished: false,
    moves: 4,
  };
  const db = databaseWith({
    roomCode, gameKey: 'go-fish', host: 'host', hostName: 'Host', state: 'playing',
    createdAt: Date.now(), updatedAt: Date.now(), startedAt: Date.now(), players, game,
  });

  await mutateRoom(db, actor('guest', 'Guest'), 'go-fish', roomCode, 'leave');
  let room = db.current();
  assert.equal(room.state, 'playing', 'a non-host leaving does not close the room');
  assert.equal(room.players.guest.active, false);
  assert.deepEqual(core.participantIds(room.players), ['host']);
  assert.equal(db.writes.at(-1)[handsPath + '/guest'], null, 'leaving clears the private hand path');

  await mutateRoom(db, actor('guest', 'Guest'), 'go-fish', roomCode, 'join');
  room = db.current();
  assert.equal(room.state, 'playing');
  assert.equal(room.players.guest.active, true);
  assert.deepEqual(core.participantIds(room.players), ['host', 'guest']);
  assert.deepEqual(room.game.hands.guest, [{ id: 1, rank: 1, suit: 0 }]);
  assert.deepEqual(room.game.books.guest, [2]);
  assert.equal(room.game.moves, 4);
  assert.deepEqual(db.writes.at(-1)[handsPath + '/guest'], { hand: [{ id: 1, rank: 1, suit: 0 }] },
    'rejoining restores the student-only hand path');
});

function startedRoom(gameKey, extra = {}) {
  const players = {
    host: { name: 'Host', role: 'student', active: true, joinedAt: 1 },
    guest: { name: 'Guest', role: 'student', active: true, joinedAt: 2 },
  };
  const game = core.createGameState(gameKey, players, { seed: 7 });
  core.startGameState(gameKey, game, core.participantIds(players));
  return { roomCode, gameKey, host: 'host', hostName: 'Host', state: 'playing', createdAt: Date.now(), updatedAt: Date.now(), startedAt: Date.now(), round: 1, players, game, ...extra };
}

test('turn-based game under way: a new boy gets "next round" (a place in line), not an error, and is not seated yet', async () => {
  for (const gameKey of ['connect-four', 'checkers', 'reversi', 'tic-tac-toe', 'uno-style', 'go-fish', 'dominoes', 'ludo', 'set', 'memory-match']) {
    const db = databaseWith(startedRoom(gameKey));
    const result = await mutateRoom(db, actor('late', 'Late Boy'), gameKey, roomCode, 'join');
    const room = db.current();
    assert.equal(room.players.late, undefined, gameKey + ': he is not seated in the running round');
    assert.equal(room.waiting.late.name, 'Late Boy', gameKey);
    assert.deepEqual(result.public.waiting, [{ studentId: 'late', name: 'Late Boy' }], gameKey);
    assert.equal(result.public.lateJoin, 'next-round');
    assert.equal(room.state, 'playing');
    // joining again changes nothing, and he can step out of the line
    await mutateRoom(db, actor('late', 'Late Boy'), gameKey, roomCode, 'join');
    assert.equal(Object.keys(db.current().waiting).length, 1);
    await mutateRoom(db, actor('late', 'Late Boy'), gameKey, roomCode, 'leave');
    assert.deepEqual(db.current().waiting, {}, gameKey + ': leaving takes him out of the line');
  }
});

test('the running game is listed to other boys (join in progress) but a game against the computer stays private', async () => {
  const db = databaseWith(startedRoom('uno-style'));
  await mutateRoom(db, actor('late', 'Late Boy'), 'uno-style', roomCode, 'join');
  assert.ok(db.writes.at(-1)['multiplayerCenter/workspaces/' + workspaceId + '/classes/' + classId + '/rooms/arcade-' + roomCode], 'a started room keeps its card in the games to join');
  const computer = databaseWith(startedRoom('tic-tac-toe', { computerOpponent: true, computerId: 'computer_1', players: {
    host: { name: 'Host', role: 'student', active: true, joinedAt: 1 }, computer_1: { name: 'Computer', role: 'computer', active: true, joinedAt: 2 } } }));
  await assert.rejects(mutateRoom(computer, actor('late', 'Late Boy'), 'tic-tac-toe', roomCode, 'join'), /against the computer/);
});

test('when the round ends the boy in line is pulled into the next round automatically: the winner stays, the other player goes to the back of the line', async () => {
  const db = databaseWith(startedRoom('connect-four'));
  await mutateRoom(db, actor('late', 'Late Boy'), 'connect-four', roomCode, 'join');
  // while the round is still going nothing changes
  assert.equal((await mutateRoom(db, actor('late', 'Late Boy'), 'connect-four', roomCode, 'start-queued-round')).public.state, 'playing');
  const finished = db.current();
  finished.state = 'finished'; finished.game.finished = true; finished.game.winner = 'guest'; finished.finishedAt = Date.now();
  const db2 = databaseWith(finished);
  await assert.rejects(mutateRoom(db2, actor('late', 'Late Boy'), 'connect-four', roomCode, 'start-queued-round'), /in a moment/);
  const aged = db2.current(); aged.finishedAt = Date.now() - 7000;
  const db3 = databaseWith(aged);
  const result = await mutateRoom(db3, actor('late', 'Late Boy'), 'connect-four', roomCode, 'start-queued-round');
  const next = db3.current();
  assert.equal(next.state, 'playing');
  assert.equal(next.round, 2);
  assert.deepEqual(core.participantIds(next.players).sort(), ['guest', 'late'], 'the winner and the boy who was waiting');
  assert.deepEqual(Object.keys(next.waiting), ['host'], 'the player who lost waits for the round after');
  assert.equal(next.host, 'guest');
  assert.equal(next.game.finished, false);
  assert.deepEqual(next.game.board.filter(Boolean), [], 'a fresh board');
  assert.deepEqual(result.public.players.map(p => p.studentId).sort(), ['guest', 'late']);
  // a second call (someone else's browser) is harmless
  assert.equal((await mutateRoom(db3, actor('guest', 'Guest'), 'connect-four', roomCode, 'start-queued-round')).public.round, 2);
});

test('a game with room for more (Memory Match, 4 seats) seats everybody in line; a full game rotates the others out in order', async () => {
  const room = startedRoom('memory-match');
  room.state = 'finished'; room.finishedAt = Date.now() - 9000; room.game.finished = true; room.game.winner = 'host';
  room.waiting = { w1: { name: 'W1', role: 'student', queuedAt: 10 } };
  const db = databaseWith(room);
  await mutateRoom(db, actor('w1', 'W1'), 'memory-match', roomCode, 'start-queued-round');
  assert.deepEqual(core.participantIds(db.current().players).sort(), ['guest', 'host', 'w1']);
  assert.deepEqual(db.current().waiting, {});
  const crowded = startedRoom('memory-match');
  crowded.players.c = { name: 'C', role: 'student', active: true, joinedAt: 3 };
  crowded.players.d = { name: 'D', role: 'student', active: true, joinedAt: 4 };
  crowded.state = 'finished'; crowded.finishedAt = Date.now() - 9000; crowded.game.finished = true; crowded.game.winner = 'c';
  crowded.waiting = { w1: { name: 'W1', role: 'student', queuedAt: 10 }, w2: { name: 'W2', role: 'student', queuedAt: 11 } };
  const db2 = databaseWith(crowded);
  await mutateRoom(db2, actor('w2', 'W2'), 'memory-match', roomCode, 'start-queued-round');
  const next = db2.current();
  assert.equal(core.participantIds(next.players).length, 4);
  assert.ok(next.players.c && next.players.w1 && next.players.w2, 'the winner and both boys in line play');
  assert.equal(Object.keys(next.waiting).length, 2, 'two of the earlier players step out to the line');
});

test('Bingo and Math Race are always open: a late boy is seated at once, with no points, and the game goes on', async () => {
  const db = databaseWith(startedRoom('bingo'));
  await mutateRoom(db, actor('host', 'Host'), 'bingo', roomCode, 'move', { type: 'draw' });
  const result = await mutateRoom(db, actor('late', 'Late Boy'), 'bingo', roomCode, 'join');
  let room = db.current();
  assert.ok(room.players.late.active, 'seated straight away');
  assert.equal(room.waiting, undefined);
  assert.equal(room.game.scores.late, 0);
  assert.deepEqual(room.game.cards.late.marked, [12], 'his card starts empty');
  assert.ok(room.game.playersOrder.includes('late'));
  assert.deepEqual(result.private.card.marked, [12]);
  const called = room.game.called.length;
  await mutateRoom(db, actor('host', 'Host'), 'bingo', roomCode, 'move', { type: 'draw' });
  room = db.current();
  assert.equal(room.game.called.length, called + 1, 'drawing still works with the new seat');

  const db2 = databaseWith(startedRoom('math-race'));
  await mutateRoom(db2, actor('host', 'Host'), 'math-race', roomCode, 'move', { type: 'answer', answer: 0 });
  await mutateRoom(db2, actor('late', 'Late Boy'), 'math-race', roomCode, 'join');
  room = db2.current();
  assert.ok(room.players.late.active);
  assert.equal(room.game.scores.late, 0);
  const wait = room.game.questionIndex;
  await mutateRoom(db2, actor('guest', 'Guest'), 'math-race', roomCode, 'move', { type: 'answer', answer: 0 });
  assert.equal(db2.current().game.questionIndex, wait, 'the question waits for the new boy too');
  await mutateRoom(db2, actor('late', 'Late Boy'), 'math-race', roomCode, 'move', { type: 'answer', answer: 0 });
  assert.equal(db2.current().game.questionIndex, wait + 1);
});

test('a lobby still fills up as before, and a full always-open game says it is full', async () => {
  const lobbyPlayers = { host: { name: 'Host', role: 'student', active: true, joinedAt: 1 }, guest: { name: 'Guest', role: 'student', active: true, joinedAt: 2 } };
  const lobby = databaseWith({ roomCode, gameKey: 'connect-four', host: 'host', state: 'lobby', createdAt: Date.now(), updatedAt: Date.now(), players: lobbyPlayers, game: core.createGameState('connect-four', lobbyPlayers) });
  await assert.rejects(mutateRoom(lobby, actor('third', 'Third'), 'connect-four', roomCode, 'join'), /full or has already started/);
  const many = startedRoom('math-race');
  for (let i = 0; i < 10; i += 1) many.players['p' + i] = { name: 'P' + i, role: 'student', active: true, joinedAt: 10 + i };
  await assert.rejects(mutateRoom(databaseWith(many), actor('late', 'Late Boy'), 'math-race', roomCode, 'join'), /This game is full/);
});

test('a boy whose Arcade access was switched off is not pulled into the next round', async () => {
  const room = startedRoom('connect-four');
  room.state = 'finished'; room.finishedAt = Date.now() - 9000; room.game.finished = true; room.game.winner = 'host';
  room.waiting = { blocked: { name: 'Blocked', role: 'student', queuedAt: 5 } };
  const db = databaseWith(room);
  await assert.rejects(mutateRoom(db, actor('host', 'Host'), 'connect-four', roomCode, 'start-queued-round', undefined, null, new Set(['blocked'])), /no next round/);
  assert.deepEqual(db.current().waiting, { blocked: { name: 'Blocked', role: 'student', queuedAt: 5 } }, 'nothing was committed');
});
