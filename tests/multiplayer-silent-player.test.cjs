'use strict';
// Card, board and dreidel games must not freeze for up to 15 minutes on a boy who vanished (closed laptop, dead Wi-Fi, closed tab).
// Each game page reports in while a game is on; after 30 s of silence the others see "Continue without him?" and the game goes on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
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

const workspaceId = 'testSchool', classId = 'grade3', roomCode = '515151';
const roomPath = `b3Private/multiplayerGames/workspaces/${workspaceId}/classes/${classId}/rooms/${roomCode}`;
const publicPath = `multiplayerCenter/workspaces/${workspaceId}/classes/${classId}/strategyRooms/${roomCode}`;
const seenPath = `multiplayerCenter/workspaces/${workspaceId}/classes/${classId}/strategySeen/${roomCode}`;

function memoryDb(seed) {
  const root = structuredClone(seed || {});
  const keys = p => String(p || '').split('/').filter(Boolean);
  const read = p => keys(p).reduce((value, key) => value?.[key], root) ?? null;
  const write = (p, value) => {
    const parts = keys(p); let parent = root;
    for (const key of parts.slice(0, -1)) parent = parent[key] ||= {};
    if (value == null) delete parent[parts.at(-1)]; else parent[parts.at(-1)] = structuredClone(value);
  };
  const snap = value => ({ val: () => value == null ? null : structuredClone(value), exists: () => value != null });
  return {
    read, write,
    ref: p => ({
      get: async () => snap(read(p)),
      set: async value => write(p, value),
      update: async updates => { for (const [key, value] of Object.entries(updates)) write(p ? p + '/' + key : key, value); },
      transaction: async update => {
        const next = update(read(p) == null ? null : structuredClone(read(p)));
        if (next === undefined) return { committed: false, snapshot: snap(read(p)) };
        write(p, next);
        return { committed: true, snapshot: snap(read(p)) };
      },
    }),
  };
}
const actor = (studentId, name = studentId) => ({ studentId, name, classId, workspaceId, actorRole: 'student' });
function playingRoom(gameKey, ids) {
  const players = Object.fromEntries(ids.map((id, index) => [id, { name: id.toUpperCase(), role: 'student', active: true, joinedAt: index + 1 }]));
  const game = core.createGameState(gameKey, players, { seed: 7 });
  core.startGameState(gameKey, game, core.participantIds(players));
  return { roomCode, gameKey, host: ids[0], hostName: ids[0].toUpperCase(), state: 'playing', createdAt: Date.now(), updatedAt: Date.now(),
    startedAt: Date.now(), awardId: 'award-1', round: 1, players, game };
}

for (const dir of ['functions', 'functions-staging']) {
  const { mutateRoom, silentPlayerIds, roomPing, SILENT_MS, HIDDEN_SILENT_MS } = loadBackend(dir);

  test(`${dir}: only a boy who reported in and then went quiet counts as silent`, () => {
    const players = { a: { active: true, role: 'student' }, b: { active: true, role: 'student' }, c: { active: true, role: 'student' }, d: { active: false, role: 'student' }, bot: { active: true, role: 'computer' } };
    const at = 1_000_000;
    const seen = { a: at - 1000, b: at - SILENT_MS - 1, d: at - 999999, bot: at - 999999 };   // c never reported in
    assert.deepEqual(silentPlayerIds(players, seen, 'a', at), ['b'], 'quiet b only: c never reported, d already left, the bot is not a boy');
    assert.deepEqual(silentPlayerIds(players, seen, 'b', at), [], 'the asker is never counted');
  });

  test(`${dir}: the game goes on without a boy who vanished while it was his turn`, async () => {
    const db = memoryDb();
    const room = playingRoom('uno-style', ['avi', 'benny', 'chaim']);
    room.game.turn = 'benny';
    db.write(roomPath, room);
    // Benny's page went quiet 40 s ago; Avi and Chaim are fine.
    db.write(seenPath, { avi: Date.now() - 2000, benny: Date.now() - 40_000, chaim: Date.now() - 3000 });
    const result = await mutateRoom(db, actor('avi'), 'uno-style', roomCode, 'claim-forfeit');
    const after = db.read(roomPath);
    assert.equal(after.players.benny.active, false, 'the quiet boy is out');
    assert.equal(after.players.avi.active, true);
    assert.equal(after.players.chaim.active, true);
    assert.notEqual(after.game.turn, 'benny', 'the turn moved on to someone who is still here');
    assert.equal(result.public.state, 'playing', 'the others keep playing');
  });

  test(`${dir}: a vanished boy is taken out even when it is not his turn`, async () => {
    const db = memoryDb();
    const room = playingRoom('uno-style', ['avi', 'benny', 'chaim']);
    room.game.turn = 'avi';
    db.write(roomPath, room);
    db.write(seenPath, { avi: Date.now(), benny: Date.now(), chaim: Date.now() - 90_000 });
    const result = await mutateRoom(db, actor('avi'), 'uno-style', roomCode, 'claim-forfeit');
    assert.equal(db.read(roomPath).players.chaim.active, false);
    assert.equal(db.read(roomPath).game.turn, 'avi', 'the turn stays with the boy whose turn it is');
    assert.equal(result.public.state, 'playing');
  });

  test(`${dir}: a boy whose tab is in the background (Zoom) for minutes still counts as present`, async () => {
    const players = { a: { active: true, role: 'student' }, b: { active: true, role: 'student' }, c: { active: true, role: 'student' } };
    const at = 10_000_000;
    // b reported "hidden" 5 minutes ago (the browser has since throttled his timers); c reported as visible 40 s ago.
    const seen = { a: { at, hidden: false }, b: { at: at - 5 * 60_000, hidden: true }, c: { at: at - 40_000, hidden: false } };
    assert.deepEqual(silentPlayerIds(players, seen, 'a', at), ['c'], 'hidden b is present, visible-but-quiet c is gone');
    assert.deepEqual(silentPlayerIds(players, { ...seen, b: { at: at - HIDDEN_SILENT_MS - 1000, hidden: true } }, 'a', at), ['b', 'c'], 'but not for ever');
    assert.deepEqual(silentPlayerIds(players, { a: at, b: at - 40_000 }, 'a', at), ['b'], 'older plain-number reports still work');
    // End to end: the room refuses to skip the hidden boy.
    const db = memoryDb();
    db.write(roomPath, playingRoom('tic-tac-toe', ['avi', 'benny']));
    db.write(seenPath, { avi: { at: Date.now(), hidden: false }, benny: { at: Date.now() - 5 * 60_000, hidden: true } });
    await assert.rejects(mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'claim-forfeit'), /Everyone is still in the game/);
    assert.equal(db.read(roomPath).players.benny.active, true);
    // A page that is hidden says so when it reports in.
    db.write(publicPath, { players: [{ studentId: 'avi' }] });
    await roomPing(db, { auth: { token: { b3StudentId: 'avi' } } }, { workspaceId, scopePath: `classes/${classId}`, roomCode, hidden: true });
    assert.equal(db.read(`${seenPath}/avi`).hidden, true);
  });

  test(`${dir}: a boy who is still reporting in cannot be skipped`, async () => {
    const db = memoryDb();
    db.write(roomPath, playingRoom('tic-tac-toe', ['avi', 'benny']));
    db.write(seenPath, { avi: Date.now(), benny: Date.now() - (SILENT_MS - 10_000) });   // 20 s: thinking, not gone
    await assert.rejects(mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'claim-forfeit'), /Everyone is still in the game/);
    assert.equal(db.read(roomPath).players.benny.active, true);
    // A boy on an older page that never reports in is never skipped either.
    db.write(seenPath, { avi: Date.now() });
    await assert.rejects(mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'claim-forfeit'), /Everyone is still in the game/);
  });

  test(`${dir}: in a two-player game the boy who stayed wins when the other one vanished, and a host who vanished hands over`, async () => {
    const db = memoryDb();
    db.write(roomPath, playingRoom('tic-tac-toe', ['avi', 'benny']));
    db.write(seenPath, { avi: Date.now(), benny: Date.now() - 60_000 });
    await assert.rejects(mutateRoom(db, actor('benny'), 'tic-tac-toe', roomCode, 'claim-forfeit'), /Everyone is still in the game|Only a player/);
    const result = await mutateRoom(db, actor('avi'), 'tic-tac-toe', roomCode, 'claim-forfeit');
    assert.equal(result.public.state, 'finished');
    assert.equal(result.public.winner, 'avi');
    assert.deepEqual(result.public.forfeitBy, ['benny']);

    const db2 = memoryDb();
    const three = playingRoom('uno-style', ['avi', 'benny', 'chaim']);
    db2.write(roomPath, three);
    db2.write(seenPath, { avi: Date.now() - 50_000, benny: Date.now(), chaim: Date.now() });
    await mutateRoom(db2, actor('benny'), 'uno-style', roomCode, 'claim-forfeit');
    assert.notEqual(db2.read(roomPath).host, 'avi', 'a host who vanished is replaced');
  });

  test(`${dir}: a game page reports in only for a player who is really in that room`, async () => {
    const db = memoryDb();
    db.write(publicPath, { players: [{ studentId: 'avi' }, { studentId: 'benny' }] });
    const call = (studentId, extra = {}) => roomPing(db, { auth: { token: { b3StudentId: studentId } } }, { workspaceId, scopePath: `classes/${classId}`, roomCode, ...extra });
    assert.deepEqual(await call('avi'), { ok: true });
    assert.ok(db.read(`${seenPath}/avi`).at > 0); assert.equal(db.read(`${seenPath}/avi`).hidden, false);
    assert.deepEqual(await call('stranger'), { ok: false });
    assert.equal(db.read(`${seenPath}/stranger`), null, 'someone who is not in the room writes nothing');
    assert.deepEqual(await call('avi', { scopePath: 'classes/../x' }), { ok: false });
    assert.deepEqual(await call('avi', { roomCode: '../x' }), { ok: false });
  });
}

test('the game page reports in, watches the times, and offers "Continue without him?" only for quiet boys', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'game.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'game.html'), 'utf8');
  assert.match(js, /action: 'room-ping'/);
  assert.match(js, /strategySeen/);
  assert.match(js, /Continue without ' \+ \(onlyOne \? 'him' : 'them'\)/);
  assert.match(html, /game\.js\?v=dreidel-20261206-quiet/, 'the page version changed, so cached copies reload');
  // Run the real silentPlayers() with fake state.
  const m = /function silentPlayers\(\) \{[\s\S]*?\n  \}\n/.exec(js);
  assert.ok(m, 'silentPlayers exists');
  const ctx = { room: { state: 'playing', players: [{ studentId: 'me' }, { studentId: 'a', name: 'A' }, { studentId: 'b', name: 'B' }, { studentId: 'c', name: 'C', active: false }] }, studentId: 'me', SILENT_MS: 30000, HIDDEN_SILENT_MS: 600000, serverNow: () => 100000,
    seenAtOf: new vm.Script('(entry => Number(entry && typeof entry === "object" ? entry.at : entry))').runInThisContext(),
    seenMap: { me: 1, a: 100000 - 31000, b: 100000 - 5000, c: 1 } };
  vm.createContext(ctx); vm.runInContext(m[0], ctx);
  assert.deepEqual([...ctx.silentPlayers().map(p => p.studentId)], ['a'], 'a is quiet; b reported recently; c already left; I am never listed');
  // A boy whose tab is in the background (reported "hidden" 5 minutes ago) is still present; a visible one that quiet is not.
  ctx.seenMap = { a: { at: 100000 - 300000 + 400000, hidden: true }, b: { at: 100000 - 40000, hidden: false } };
  ctx.serverNow = () => 100000 + 300000;
  assert.deepEqual([...ctx.silentPlayers().map(p => p.studentId)], ['b']);
  // The page reports "hidden" and reports in the moment a boy leaves or returns to the tab.
  assert.match(js, /hidden: document\.hidden === true/);
  assert.match(js, /addEventListener\('visibilitychange', \(\) => sendPing\(\)\)/);
  ctx.room.state = 'finished';
  assert.equal(ctx.silentPlayers().length, 0, 'only while a game is on');
});
