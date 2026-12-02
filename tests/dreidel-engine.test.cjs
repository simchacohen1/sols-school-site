'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../backend/functions/dreidel-engine.js');
const core = require('../backend/functions/multiplayer-games-core.cjs');
const switches = require('../backend/functions/multiplayer-game-switches-core.cjs');

const players = (...ids) => Object.fromEntries(ids.map((id, i) => [id, { name: id, role: id.startsWith('computer_') ? 'computer' : 'student', active: true, joinedAt: i + 1 }]));
const spin = (power = 0.7, steady = 0.8, aim = 0, extra = {}) => ({ type: 'spin', power, steady, aim, ...extra });
function start(key, ids) {
  const p = players(...ids), state = core.createGameState(key, p, { seed: 4242 });
  core.startGameState(key, state, core.participantIds(p));
  return { p, state };
}
const later = () => ({ now: Date.now() + 1e9 });

test('all nine Dreidel games are registered as 2-6 player games that allow the computer', () => {
  assert.equal(E.MODE_KEYS.length, 9);
  for (const key of E.MODE_KEYS) {
    const config = core.gameConfig(key);
    assert.equal(config.minPlayers, 2); assert.equal(config.maxPlayers, 6);
    assert.equal(core.supportsComputerOpponent(key), true);
    assert.equal(core.lateJoinMode(key), 'next-round');
  }
});

test('spin input is clamped and never trusted', () => {
  assert.deepEqual(E.sanitizeSpin('dreidel-target', { power: 9, aim: -9, steady: -3 }), { power: 1, aim: -1, steady: 0 });
  assert.throws(() => E.sanitizeSpin('dreidel-target', { power: 'x', steady: 1 }));
  assert.equal(E.sanitizeSpin('dreidel-longest', { power: 0.5, aim: 1, steady: 0.5 }).aim, 0);
  assert.throws(() => E.sanitizeSpin('dreidel-gelt', { power: 0.5, steady: 0.5, steer: 'LXR' }));
  assert.ok(E.sanitizeSpin('dreidel-gelt', { power: 0.5, steady: 0.5, steer: 'L'.repeat(5000) }).steer.length <= 205);
  assert.equal(E.sanitizeSpin('dreidel-letter', { power: 1, steady: 1, tapMs: 999999 }).tapMs, 20000);
});

test('stronger, steadier spins last longer', () => {
  assert.ok(E.spinSeconds(1, 1) > E.spinSeconds(0.5, 1));
  assert.ok(E.spinSeconds(0.8, 1) > E.spinSeconds(0.8, 0));
});

test('classic: ante, turns, and a full game ends with a winner; gelt is only moved around', () => {
  const { p, state } = start('dreidel-classic', ['a', 'b', 'c']);
  assert.equal(state.pot, 3); assert.equal(state.gelt.a, 9);
  let guard = 0;
  while (!state.finished && guard < 100) { guard += 1; core.applyMove('dreidel-classic', state, state.turn, spin(0.3 + (guard % 7) / 10, 0.6), p); }
  assert.equal(state.finished, true); assert.ok(state.winner); assert.equal(state.draw, false);
  const total = Object.values(state.gelt).reduce((x, y) => x + y, 0) + state.pot;
  assert.equal(total, 30);
  assert.equal(guard, 15, 'five rounds of three boys');
});

test('classic: only the boy whose turn it is may spin; a sleeping turn can be moved on after the timer', () => {
  const { p, state } = start('dreidel-classic', ['a', 'b']);
  assert.throws(() => core.applyMove('dreidel-classic', state, 'b', spin(), p), /turn/);
  assert.throws(() => core.applyMove('dreidel-classic', state, 'b', { type: 'timeout' }, p), /few more seconds/);
  state.turnEnds = Date.now() - 1;
  core.applyMove('dreidel-classic', state, 'b', { type: 'timeout' }, p);
  assert.equal(state.turn, 'b');
});

test('classic: a stronger spin never lands a worse letter than a weak one (best of several faces)', () => {
  let better = 0, worse = 0;
  for (let seed = 1; seed < 400; seed += 1) {
    const mk = () => { const p = players('a', 'b'), s = core.createGameState('dreidel-classic', p, { seed }); core.startGameState('dreidel-classic', s, ['a', 'b']); return { p, s }; };
    const weak = mk(), strong = mk();
    core.applyMove('dreidel-classic', weak.s, 'a', spin(0.05, 0.05), weak.p);
    core.applyMove('dreidel-classic', strong.s, 'a', spin(1, 1), strong.p);
    const rank = l => E.LETTER_RANK[l];
    if (rank(strong.s.last.letter) > rank(weak.s.last.letter)) better += 1; else if (rank(strong.s.last.letter) < rank(weak.s.last.letter)) worse += 1;
  }
  assert.equal(worse, 0); assert.ok(better > 40);
});

test('classic vs the computer plays itself out after each boy move', () => {
  const { p, state } = start('dreidel-classic', ['a', 'computer_1']);
  let guard = 0;
  while (!state.finished && guard < 50) {
    guard += 1;
    core.applyMove('dreidel-classic', state, state.turn, spin(0.6, 0.7), p);
    if (!state.finished && state.turn === 'computer_1') core.applyMove('dreidel-classic', state, 'computer_1', core.computerMove('dreidel-classic', state, 'computer_1'), p);
  }
  assert.equal(state.finished, true);
});

for (const key of E.MODE_KEYS.filter(k => k !== 'dreidel-classic' && k !== E.CHAMP_KEY)) {
  const extra = key === 'dreidel-letter' ? { tapMs: 1800 } : key === 'dreidel-gelt' ? { steer: 'S'.repeat(60) } : {};
  test(`${key}: a round resolves once every boy has spun; the game finishes with a winner`, () => {
    const { p, state } = start(key, ['a', 'b', 'c']);
    core.applyMove(key, state, 'a', spin(0.7, 0.8, 0.1, extra), p);
    assert.equal(state.round, 1);
    assert.throws(() => core.applyMove(key, state, 'a', spin(0.7, 0.8, 0, extra), p), /already spun/);
    core.applyMove(key, state, 'b', spin(0.4, 0.5, -0.2, extra), p);
    assert.equal(state.round, 1, 'waits for the third boy');
    core.applyMove(key, state, 'c', spin(0.9, 0.9, 0, extra), p);
    assert.equal(state.round, 2); assert.equal(state.last.kind, 'round');
    assert.deepEqual(Object.keys(state.last.results).sort(), ['a', 'b', 'c']);
    assert.equal(Object.keys(state.inputs).length, 0);
    let guard = 0;
    while (!state.finished && guard < 20) { guard += 1; for (const id of ['a', 'b', 'c']) if (!state.finished) core.applyMove(key, state, id, spin(0.5 + guard / 40, 0.7, 0.05, extra), p); }
    assert.equal(state.finished, true); assert.ok(['a', 'b', 'c'].includes(state.winner));
    const view = core.publicView(key, state, { players: p, roomCode: '123456', state: 'finished', host: 'a' });
    assert.equal(view.dreidel.mode, key); assert.ok(view.dreidel.last);
    assert.ok(Buffer.byteLength(JSON.stringify(view)) < 24000, 'public room stays small');
  });
  test(`${key}: solo against the computer resolves at once; a missing or departed boy does not block the round`, () => {
    const solo = start(key, ['a', 'computer_1']);
    core.applyMove(key, solo.state, 'a', spin(0.6, 0.7, 0, extra), solo.p);
    assert.equal(solo.state.round, 2); assert.ok(solo.state.last.results.computer_1);
    const room = start(key, ['a', 'b']);
    core.applyMove(key, room.state, 'a', spin(0.6, 0.7, 0, extra), room.p);
    assert.throws(() => core.applyMove(key, room.state, 'a', { type: 'timeout' }, room.p), /few more seconds/);
    room.state.roundEnds = Date.now() - 1;
    core.applyMove(key, room.state, 'a', { type: 'timeout' }, room.p);
    assert.equal(room.state.round, 2); assert.equal(room.state.last.results.b.points, 0, 'a boy who did not spin scores nothing');
    room.p.b.active = false; room.state.inputs = { a: E.sanitizeSpin(key, spin(0.6, 0.7, 0, extra)) };
    assert.equal(core.skipAbsentPlayers(key, room.state, room.p), true);
  });
}

test('target: a well-aimed throw scores, a wild one off the table scores 0, and the target moves each round', () => {
  const t1 = E.targetSetup(7, 1), t2 = E.targetSetup(7, 2);
  assert.notDeepEqual(t1, t2);
  const dx = t1.tx, dy = t1.ty - E.TARGET_START.y, aim = Math.atan2(dx, dy) / 0.61;
  // The boy works out how hard to throw by feel; the computer does it with the physics.
  const classic = E.dreidelOf('classic');
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i += 1) { const mid = (lo + hi) / 2, s = E.PH.shot(classic, { power: mid, steady: 1, aim }, { vScale: 1, start: E.TARGET_START, heading: aim * 0.61 }); if (s.y - E.TARGET_START.y < Math.hypot(dx, dy)) lo = mid; else hi = mid; }
  const power = (lo + hi) / 2;
  assert.ok(Math.abs(aim) <= 1 && power > 0 && power < 1);
  const state = E.createState('dreidel-target', ['a', 'b'], 7, 0);
  state.inputs.a = E.sanitizeSpin('dreidel-target', { power, aim, steady: 1 });
  state.inputs.b = E.sanitizeSpin('dreidel-target', { power: 1, aim: 1, steady: 0 });
  E.applyMove('dreidel-target', state, 'a', { type: 'timeout' }, { ids: ['a', 'b'], botIds: [], ...later() });
  assert.ok(state.last.results.a.points >= 3, 'a well-judged throw lands in the rings'); assert.equal(state.last.results.b.points, 0);
});

test('letter hunt: stopping when the called letter faces him scores; the wrong face scores nothing', () => {
  const setup = E.letterSetup(99, 1);
  let good = -1, bad = -1;
  for (let ms = 0; ms < 8000 && (good < 0 || bad < 0); ms += 5) {
    const at = E.letterAt(setup, ms);
    if (at.face === setup.letter && Math.abs(at.offset) < 3 && good < 0) good = ms;
    if (at.face !== setup.letter && bad < 0) bad = ms;
  }
  const state = E.createState('dreidel-letter', ['a', 'b'], 99, 0);
  state.inputs.a = E.sanitizeSpin('dreidel-letter', { power: 1, steady: 1, tapMs: good });
  state.inputs.b = E.sanitizeSpin('dreidel-letter', { power: 1, steady: 1, tapMs: bad });
  E.applyMove('dreidel-letter', state, 'a', { type: 'timeout' }, { ids: ['a', 'b'], botIds: [], ...later() });
  assert.ok(state.last.results.a.points >= 4); assert.equal(state.last.results.b.points, 0);
});

test('longest spin: the harder, steadier spin wins the round', () => {
  const state = E.createState('dreidel-longest', ['a', 'b'], 5, 0);
  state.inputs.a = E.sanitizeSpin('dreidel-longest', { power: 1, steady: 1 }); state.inputs.b = E.sanitizeSpin('dreidel-longest', { power: 0.3, steady: 0.4 });
  E.applyMove('dreidel-longest', state, 'a', { type: 'timeout' }, { ids: ['a', 'b'], botIds: [], ...later() });
  assert.equal(state.last.results.a.rank, 1); assert.ok(state.last.results.a.seconds > state.last.results.b.seconds);
});

test('bowling: too little power reaches no pins; a straight strong spin knocks some down', () => {
  const run = input => {
    const s = E.createState('dreidel-bowling', ['a'], 11, 0); s.inputs.a = E.sanitizeSpin('dreidel-bowling', input);
    E.applyMove('dreidel-bowling', s, 'a', { type: 'timeout' }, { ids: ['a'], botIds: [], ...later() }); return s.last.results.a;
  };
  assert.equal(run({ power: 0.05, aim: 0, steady: 1 }).n, 0);
  assert.ok(run({ power: 0.9, aim: 0, steady: 1 }).n >= 1);
});

test('gelt grab: the server counts the same coins the browser does when it replays the steering', () => {
  const setup = E.geltSetup(31, 1), input = E.sanitizeSpin('dreidel-gelt', { power: 0.8, aim: 0.1, steady: 0.9, steer: 'LLSSSRRRS'.repeat(15) });
  const live = E.geltStart(setup, input);
  for (let i = 0; i < live.ticks; i += 1) E.geltTick(live, input.steer[i] || 'S');
  assert.equal(E.geltRun(setup, input).score, live.score);
  assert.equal(setup.coins.length, 16);
});

test('battle: everyone who spun is placed, someone wins, and the result stays small', () => {
  const entries = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, input: E.sanitizeSpin('dreidel-battle', { power: 0.3 + i * 0.12, aim: (i - 2) / 5, steady: 0.8 }) }));
  const state = E.createState('dreidel-battle', entries.map(e => e.id), 3, 0);
  entries.forEach(e => { state.inputs[e.id] = e.input; });
  E.applyMove('dreidel-battle', state, 'a', { type: 'timeout' }, { ids: entries.map(e => e.id), botIds: [], ...later() });
  assert.deepEqual(Object.values(state.last.results).map(r => r.rank).sort(), [1, 2, 3, 4, 5, 6]);
  const byRank = rank => Object.values(state.last.results).find(r => r.rank === rank);
  assert.ok(byRank(1).points > byRank(6).points);
  assert.ok(JSON.stringify(state.last).length < 14000);
});

test('the same seed always produces the same round (server and browser agree)', () => {
  const run = () => {
    const s = E.createState('dreidel-battle', ['a', 'b'], 77, 0);
    s.inputs.a = E.sanitizeSpin('dreidel-battle', spin(0.7, 0.7, 0.2)); s.inputs.b = E.sanitizeSpin('dreidel-battle', spin(0.5, 0.9, -0.1));
    E.applyMove('dreidel-battle', s, 'a', { type: 'timeout' }, { ids: ['a', 'b'], botIds: [], ...later() }); return JSON.stringify(s.last);
  };
  assert.equal(run(), run());
});

test('teacher switches: all on, all off, exact list; unknown games refused', () => {
  assert.equal(switches.ALL_GAME_KEYS.length, 28);
  assert.deepEqual(switches.fromRequest({ mode: 'all-on' }), {});
  assert.equal(Object.keys(switches.fromRequest({ mode: 'all-off' })).length, 28);
  assert.deepEqual(switches.fromRequest({ disabled: { 'dreidel-battle': true, tag: true, 'dreidel-gelt': false } }), { 'dreidel-battle': true, tag: true });
  assert.throws(() => switches.fromRequest({ disabled: { 'not-a-game': true } }));
  assert.throws(() => switches.fromRequest({}));
  assert.equal(switches.isDisabled({ tag: true }, 'tag'), true); assert.equal(switches.isDisabled({ tag: true }, 'manhunt'), false);
  for (const key of E.MODE_KEYS) assert.ok(switches.ALL_GAME_KEYS.includes(key));
});
