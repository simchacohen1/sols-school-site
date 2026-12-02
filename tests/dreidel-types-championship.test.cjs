'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../backend/functions/dreidel-engine.js');
const PH = require('../backend/functions/dreidel-physics.js');
const core = require('../backend/functions/multiplayer-games-core.cjs');

const players = (...ids) => Object.fromEntries(ids.map((id, i) => [id, { name: id, role: id.startsWith('computer_') ? 'computer' : 'student', active: true, joinedAt: i + 1 }]));
const BASE = { m: 0.028, R: 0.020, rt: 0.0016, e: 0.0006 };
const variant = changes => Object.assign({ id: 'x' }, BASE, changes);
const THROW = { power: 0.8, steady: 1, aim: 0 };
const shotOf = (d, input = THROW, roll) => PH.shot(d, input, { vScale: 1, start: { x: 0, y: 0 }, heading: 0, roll });

test('there are at least eight dreidels, each with fun name and four honest bars; none is best at everything and none is always worse', () => {
  const cat = E.dreidelCatalog();
  assert.ok(cat.length >= 8);
  assert.equal(new Set(cat.map(c => c.id)).size, cat.length);
  for (const c of cat) {
    assert.ok(c.name && c.blurb && /^#[0-9a-f]{6}$/i.test(c.color));
    for (const k of ['spin', 'power', 'aim', 'speed']) assert.ok(c.bars[k] >= 15 && c.bars[k] <= 100, `${c.id} ${k}`);
  }
  for (const a of cat) for (const b of cat) {
    if (a.id === b.id) continue;
    assert.ok(['spin', 'power', 'aim', 'speed'].some(k => a.bars[k] > b.bars[k]), `${a.id} is never better than ${b.id}`);
  }
  for (const k of ['spin', 'power', 'aim', 'speed']) {
    const top = Math.max(...cat.map(c => c.bars[k]));
    assert.ok(cat.some(c => c.bars[k] === top && ['spin', 'power', 'aim', 'speed'].some(o => o !== k && c.bars[o] < 100)), `the best at ${k} is not best at everything`);
  }
});

test('physics: heavier hits harder and loses speed faster', () => {
  const light = variant({ m: 0.014 }), heavy = variant({ m: 0.05 });
  const lb = PH.body(light), hb = PH.body(heavy);
  // The same speed into a 30 g target: the heavy one sends it flying and keeps going.
  const hit = (m, v) => { const a = { x: 0, y: 0, vx: 0, vy: v, m }, t = { x: 0, y: 0.05, vx: 0, vy: 0, m: 0.03 }; PH.collide(a, t, PH.P.restitution); return { target: t.vy, self: a.vy }; };
  assert.ok(hit(0.05, 1).target > hit(0.014, 1).target * 1.4 && hit(0.05, 1).self > hit(0.014, 1).self);
  assert.ok(hb.mu > lb.mu, 'the felt drags harder on a heavy dreidel');
  assert.ok(shotOf(heavy).y < shotOf(light).y, 'a heavy dreidel slides less far');
  assert.ok(PH.spinTime(heavy, PH.launch(heavy, THROW, 1).w0).T < PH.spinTime(light, PH.launch(light, THROW, 1).w0).T, 'and a heavy one spins down sooner (more inertia for the same twist)');
});

test('physics: smaller is more stable and spins longer', () => {
  const small = variant({ R: 0.014 }), big = variant({ R: 0.030 });
  const margin = d => PH.launch(d, THROW, 1).w0 / PH.body(d).wCrit;
  assert.ok(margin(small) > margin(big) * 1.4, 'a small dreidel spins up far beyond the speed it needs to stand');
  assert.ok(PH.spinTime(small, PH.launch(small, THROW, 1).w0).T > PH.spinTime(big, PH.launch(big, THROW, 1).w0).T);
});

test('physics: a sharp tip slides farther and aims better; a wide tip stays put', () => {
  const sharp = variant({ rt: 0.0005 }), wide = variant({ rt: 0.004 });
  assert.ok(shotOf(sharp).y > shotOf(wide).y * 1.5);
  assert.ok(PH.headingError(PH.body(sharp), 1) < PH.headingError(PH.body(wide), 1));
  const spread = d => { let sum = 0; for (let i = 0; i < 60; i += 1) { const s = shotOf(d, THROW, [PH.clamp01((i * 0.37) % 1), PH.clamp01((i * 0.61) % 1), PH.clamp01((i * 0.13) % 1)]); sum += Math.abs(s.x) / Math.max(0.1, s.y); } return sum / 60; };
  assert.ok(spread(sharp) < spread(wide), 'sideways error per unit travelled is smaller with a sharp tip');
});

test('physics: a well-balanced dreidel wobbles less and lands more predictably', () => {
  const good = variant({ e: 0.0002 }), bad = variant({ e: 0.0026 });
  const sp = d => PH.spinTime(d, PH.launch(d, THROW, 1).w0);
  assert.ok(sp(good).wobble < sp(bad).wobble / 3);
  assert.ok(sp(good).T >= sp(bad).T, 'wobble costs spin');
  const scatter = d => { let sum = 0; for (let i = 0; i < 80; i += 1) sum += Math.abs(shotOf(d, THROW, [(i * 0.37) % 1, (i * 0.61) % 1, (i * 0.13) % 1]).x); return sum / 80; };
  assert.ok(scatter(good) < scatter(bad) / 1.5);
});

test('physics: spin decays, a dreidel that spins below the standing limit falls, and the same inputs give the same shot', () => {
  const d = E.dreidelOf('classic'), b = PH.body(d);
  const a = PH.launch(d, { power: 1, steady: 1 }, 1).w0, c = PH.launch(d, { power: 0.2, steady: 1 }, 1).w0;
  assert.ok(a > c && PH.spinTime(d, a).T > PH.spinTime(d, c).T);
  assert.equal(PH.spinTime(d, b.wCrit * 0.9).T, 0);
  assert.deepEqual(shotOf(d, THROW, [0.2, 0.4, 0.9]).path, shotOf(d, THROW, [0.2, 0.4, 0.9]).path);
});

test('distance: a sharp-tipped dreidel slides farther than a wide-tipped one, and the farthest wins the round', () => {
  const ids = ['a', 'b'], picks = { a: ['needle'], b: ['puck'] };
  const state = E.createState('dreidel-distance', ids, 21, 0, { picks });
  const ctx = { ids, botIds: [], now: Date.now() + 1e9 };
  E.applyMove('dreidel-distance', state, 'a', { type: 'spin', power: 0.9, aim: 0, steady: 1 }, ctx);
  E.applyMove('dreidel-distance', state, 'b', { type: 'spin', power: 0.9, aim: 0, steady: 1 }, ctx);
  const r = state.last.results;
  assert.ok(r.a.meters > r.b.meters && r.a.rank === 1 && r.a.points > r.b.points);
  assert.equal(r.a.dreidel, 'needle');
  assert.ok(r.a.path.split(',').length > 6);
});

test('every mode uses the dreidel the boy chose: the same throw gives different results', () => {
  for (const mode of ['dreidel-longest', 'dreidel-distance', 'dreidel-target']) {
    const run = typeId => {
      const s = E.createState(mode, ['a'], 5, 0, { picks: { a: [typeId] } });
      E.applyMove(mode, s, 'a', { type: 'spin', power: 0.7, aim: 0, steady: 1 }, { ids: ['a'], botIds: [], now: 0 });
      return JSON.stringify(s.last.results.a);
    };
    assert.notEqual(run('needle'), run('tank'), mode);
  }
});

test('bowling: a heavy dreidel knocks down more pins than a light one at the same power', () => {
  const pins = typeId => {
    let total = 0;
    for (let seed = 1; seed <= 6; seed += 1) {
      const s = E.createState('dreidel-bowling', ['a'], seed * 31, 0, { picks: { a: [typeId] } });
      E.applyMove('dreidel-bowling', s, 'a', { type: 'spin', power: 0.9, aim: 0, steady: 1 }, { ids: ['a'], botIds: [], now: 0 });
      total += s.last.results.a.n;
    }
    return total;
  };
  assert.ok(pins('tank') > pins('pixie') + 6);
});

test('battle: a heavy dreidel pushes a light one around', () => {
  let heavyWins = 0;
  for (let seed = 1; seed <= 12; seed += 1) {
    const ids = ['h', 'l'], s = E.createState('dreidel-battle', ids, seed * 17, 0, { picks: { h: ['anvil'], l: ['pixie'] } });
    const ctx = { ids, botIds: [], now: 0 };
    E.applyMove('dreidel-battle', s, 'h', { type: 'spin', power: 0.8, aim: 0, steady: 1 }, ctx);
    E.applyMove('dreidel-battle', s, 'l', { type: 'spin', power: 0.8, aim: 0, steady: 1 }, ctx);
    if (s.last.results.h.rank === 1) heavyWins += 1;
  }
  assert.ok(heavyWins >= 6, `heavy won ${heavyWins} of 12`);
});

test('picks: one dreidel for a regular game, three for the Championship; strangers are refused; the computer picks for itself', () => {
  const state = E.createState('dreidel-battle', ['a', 'computer_1'], 3, 0);
  assert.deepEqual(state.picks.a, ['classic']); assert.equal(state.picks.computer_1.length, 1);
  assert.deepEqual(E.setPick('dreidel-battle', state, 'a', ['tank']), ['tank']);
  assert.throws(() => E.setPick('dreidel-battle', state, 'a', ['tank', 'tank']), /one/i);
  assert.throws(() => E.setPick('dreidel-battle', state, 'a', ['golden-dreidel']));
  const champ = E.createState(E.CHAMP_KEY, ['a', 'computer_1'], 3, 0);
  assert.equal(champ.picks.a.length, 3); assert.equal(champ.picks.computer_1.length, 3);
  assert.deepEqual(E.setPick(E.CHAMP_KEY, champ, 'a', ['comet', 'comet', 'comet']), ['comet', 'comet', 'comet']);
  assert.throws(() => E.setPick(E.CHAMP_KEY, champ, 'a', ['comet', 'pixie']));
});

test('picks made in the lobby carry into the game that starts, and a boy cannot change dreidel mid-game', () => {
  const p = players('a', 'b'), state = core.createGameState('dreidel-target', p, { seed: 9 });
  core.setDreidelPick('dreidel-target', state, 'a', ['needle']); core.setDreidelPick('dreidel-target', state, 'b', ['anvil']);
  core.startGameState('dreidel-target', state, ['a', 'b']);
  assert.deepEqual(state.dreidels, { a: 'needle', b: 'anvil' });
  assert.equal(core.publicView('dreidel-target', state, { players: p, roomCode: '1', state: 'playing', host: 'a' }).dreidel.picks.a[0], 'needle');
  assert.throws(() => core.applyMove('dreidel-target', state, 'a', { type: 'spin', power: 0.5, aim: 0, steady: 1, dreidel: 'tank' }, p).dreidels.a === 'tank' ? (() => { throw new Error('swapped'); })() : (() => { throw new Error('ok'); })(), /ok/);
  assert.equal(state.dreidels.a, 'needle');
});

test('the Championship plays modes in turn and starts over in a new order; the first rounds are shown before it starts', () => {
  const seq = E.champSequence(77);
  assert.equal(seq.length, E.CHAMP_ROUNDS_MAX);
  assert.deepEqual(new Set(seq.slice(0, 7)), new Set(E.CHAMP_MODES));
  assert.deepEqual(new Set(seq.slice(7, 14)), new Set(E.CHAMP_MODES));
  const state = E.createState(E.CHAMP_KEY, ['a', 'b'], 77, 0);
  assert.deepEqual(E.publicView(state).champ.seq.slice(0, 7), seq.slice(0, 7));
  assert.deepEqual(E.publicView(state).champ.roundMode, seq[0]);
});

// Plays a whole Championship: every boy plays his first living dreidel with a plain spin until the tournament ends.
function playChampionship(ids, picks, seed, hooks = {}) {
  const botIds = ids.filter(id => id.startsWith('computer_'));
  const state = E.createState(E.CHAMP_KEY, ids, seed, 0, { picks });
  const ctx = { ids, botIds, now: 0 };
  let guard = 0; const rounds = [];
  while (!state.finished && guard < 40) {
    guard += 1;
    const mode = E.publicView(state).champ.roundMode, extra = mode === 'dreidel-letter' ? { tapMs: 1800 } : mode === 'dreidel-gelt' ? { steer: 'S'.repeat(40) } : {};
    for (const id of ids.filter(i => !botIds.includes(i))) {
      const alive = state.champ.alive[id].map((a, i) => (a ? i : -1)).filter(i => i >= 0);
      if (alive.length && !state.finished && !state.inputs[id]) E.applyMove(E.CHAMP_KEY, state, id, { type: 'spin', power: 0.4 + (guard % 5) / 10, aim: 0.05, steady: 0.9, slot: alive[0], ...extra }, ctx);
    }
    if (state.last && state.last.round === guard) rounds.push(state.last);
  }
  return { state, rounds };
}

test('Championship: dreidels are knocked out round by round until one boy is left (3 boys, then solo against the computer)', () => {
  const ids = ['a', 'b', 'c'], picks = { a: ['classic', 'needle', 'tank'], b: ['pixie', 'anvil', 'comet'], c: ['puck', 'wobbler', 'classic'] };
  const { state, rounds } = playChampionship(ids, picks, 1234);
  assert.equal(state.finished, true);
  const left = ids.filter(id => state.champ.alive[id].some(Boolean));
  assert.equal(left.length, 1, 'exactly one boy still has a dreidel');
  assert.equal(state.winner, left[0]);
  for (const r of rounds) {
    assert.ok(r.eliminated.length >= 1 && r.eliminated.length <= Math.floor(r.order.length / 2) || r.eliminated.length === 1);
    assert.deepEqual(Object.keys(r.results).sort(), r.order.slice().sort());
  }
  // A boy is out only after all three of his dreidels are out.
  for (const id of ids) { const out = state.champ.alive[id].filter(a => !a).length; assert.equal(state.champ.outRound[id] > 0, out === 3); }
  // Each dreidel is knocked out at most once, and the one knocked out is the one that played.
  const seen = new Set();
  rounds.forEach(r => r.eliminated.forEach(o => { const k = o.id + ':' + o.slot; assert.ok(!seen.has(k)); seen.add(k); assert.equal(r.results[o.id].slot, o.slot); }));
  const solo = playChampionship(['a', 'computer_1'], { a: ['comet', 'comet', 'comet'] }, 99);
  assert.equal(solo.state.finished, true); assert.ok(['a', 'computer_1'].includes(solo.state.winner));
});

test('Championship: works with 2 to 6 boys and the public view stays small', () => {
  for (const n of [2, 4, 6]) {
    const ids = Array.from({ length: n }, (_, i) => 'b' + i), picks = Object.fromEntries(ids.map((id, i) => [id, [E.DREIDEL_IDS[i % 8], E.DREIDEL_IDS[(i + 3) % 8], E.DREIDEL_IDS[(i + 5) % 8]]]));
    const { state } = playChampionship(ids, picks, 500 + n);
    assert.equal(state.finished, true, `${n} boys finish`);
    const p = players(...ids);
    assert.ok(Buffer.byteLength(JSON.stringify(core.publicView(E.CHAMP_KEY, state, { players: p, roomCode: '1', state: 'finished', host: 'b0' }))) < 24000);
  }
});

test('Championship: only a living dreidel can be played, nobody spins twice, an eliminated boy cannot spin, and a boy who leaves is out', () => {
  const ids = ['a', 'b'], state = E.createState(E.CHAMP_KEY, ids, 8, 0, { picks: { a: ['comet', 'comet', 'comet'], b: ['tank', 'tank', 'tank'] } });
  const ctx = { ids, botIds: [], now: 0 };
  assert.throws(() => E.applyMove(E.CHAMP_KEY, state, 'a', { type: 'spin', power: 0.5, aim: 0, steady: 1, slot: 7 }, ctx), /still in/);
  const mode = E.publicView(state).champ.roundMode, extra = mode === 'dreidel-letter' ? { tapMs: 1500 } : mode === 'dreidel-gelt' ? { steer: 'S' } : {};
  E.applyMove(E.CHAMP_KEY, state, 'a', { type: 'spin', power: 0.5, aim: 0, steady: 1, slot: 1, ...extra }, ctx);
  assert.throws(() => E.applyMove(E.CHAMP_KEY, state, 'a', { type: 'spin', power: 0.5, aim: 0, steady: 1, slot: 1, ...extra }, ctx), /already spun/);
  state.champ.alive.b = [false, false, false];
  assert.throws(() => E.applyMove(E.CHAMP_KEY, state, 'b', { type: 'spin', power: 0.5, aim: 0, steady: 1, slot: 0, ...extra }, ctx), /out of the Championship/);
  const leave = E.createState(E.CHAMP_KEY, ['a', 'b', 'c'], 8, 0);
  assert.equal(E.skipAbsent(E.CHAMP_KEY, leave, ['a', 'b'], [], 1), true);
  assert.deepEqual(leave.champ.alive.c, [false, false, false]);
  const alone = E.createState(E.CHAMP_KEY, ['a', 'b'], 8, 0);
  E.skipAbsent(E.CHAMP_KEY, alone, ['a'], [], 1);
  assert.equal(alone.finished, true); assert.equal(alone.winner, 'a');
});

test('Championship and Distance are in the game list, the teacher switches and the computer-opponent list', () => {
  const switches = require('../backend/functions/multiplayer-game-switches-core.cjs');
  for (const key of ['dreidel-distance', E.CHAMP_KEY]) {
    assert.ok(core.gameConfig(key), key); assert.ok(switches.ALL_GAME_KEYS.includes(key)); assert.equal(core.supportsComputerOpponent(key), true);
    assert.equal(core.lateJoinMode(key), 'next-round', 'a late boy joins the next game, never a game under way');
  }
});
