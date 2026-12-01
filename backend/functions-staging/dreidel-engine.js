'use strict';
// Dreidel arcade engine: the rules of all seven Dreidel modes.
// One file, two homes: the Cloud Function settles every round with it (so a boy cannot make up a score),
// and the browser loads the same file to draw the setup of each round (target position, letter, pins, gelt) and to steer.
// Pure functions only: no database, no clock (the caller passes `now`).
//
// Skill input (the same for every mode): { type:'spin', power 0..1, aim -1..1, steady 0..1 }
//   power  = how hard the flick was (or where the power meter was stopped)  -> longer spin, farther travel
//   aim    = left/right direction of the flick (or the aim arrow)
//   steady = how straight the flick was (or whether the meter was in the golden zone) -> less wobble
// Letter hunt adds tapMs (when he stopped the spin); Gelt grab adds steer (a string of L / S / R per 0.1 second).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FTT_DREIDEL = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const LETTERS = ['נ', 'ג', 'ה', 'ש'];
  const LETTER_NAMES = ['Nun', 'Gimmel', 'Hey', 'Shin'];
  const LETTER_RANK = [1, 3, 2, 0];            // classic: gimmel (take all) > hey (take half) > nun (nothing) > shin (put one in)
  const MODES = Object.freeze({
    'dreidel-classic': { name: 'Dreidel Classic', icon: '🕎', rounds: 5, simultaneous: false, aim: false, animMs: 5200, turnMs: 30000 },
    'dreidel-battle': { name: 'Dreidel Battle', icon: '⚔️', rounds: 3, simultaneous: true, aim: true, animMs: 17000, turnMs: 40000 },
    'dreidel-target': { name: 'Dreidel Target', icon: '🎯', rounds: 5, simultaneous: true, aim: true, animMs: 5200, turnMs: 40000 },
    'dreidel-longest': { name: 'Longest Spin', icon: '⏱️', rounds: 3, simultaneous: true, aim: false, animMs: 14500, turnMs: 40000 },
    'dreidel-bowling': { name: 'Dreidel Bowling', icon: '🎳', rounds: 5, simultaneous: true, aim: true, animMs: 6500, turnMs: 40000 },
    'dreidel-gelt': { name: 'Gelt Grab', icon: '🪙', rounds: 3, simultaneous: true, aim: true, animMs: 3500, turnMs: 75000 },
    'dreidel-letter': { name: 'Letter Hunt', icon: '🔤', rounds: 6, simultaneous: true, aim: false, animMs: 3500, turnMs: 35000 },
  });
  const MODE_KEYS = Object.freeze(Object.keys(MODES));
  const isDreidel = key => Object.prototype.hasOwnProperty.call(MODES, key);
  const modeInfo = key => MODES[key] || null;

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const clamp01 = v => clamp(v, 0, 1);
  const r2 = v => Math.round(v * 100) / 100;
  const r3 = v => Math.round(v * 1000) / 1000;
  const asList = value => {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== 'object') return [];
    const out = [];
    for (const key of Object.keys(value).filter(k => /^\d+$/.test(k)).sort((a, b) => a - b)) out[Number(key)] = value[key];
    return out;
  };
  function mix() {
    let h = 2166136261;
    for (const part of arguments) {
      const text = String(part);
      for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      h = Math.imul(h ^ 0x9e37, 16777619);
    }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ── Spin strength ─────────────────────────────────────────────────────────────────────────────────────────────
  const spinSeconds = (power, steady) => 2.5 + 9.5 * clamp01(power) * (0.65 + 0.35 * clamp01(steady));
  function strengthLabel(power) {
    const p = Math.round(clamp01(power) * 100);
    return p >= 90 ? 'Amazing spin! 🌟' : p >= 75 ? 'Strong spin!' : p >= 50 ? 'Good spin' : p >= 25 ? 'Gentle spin — flick harder' : 'Weak spin — flick faster';
  }
  function sanitizeSpin(mode, move) {
    const info = MODES[mode];
    const power = Number(move && move.power), aim = Number(move && move.aim), steady = Number(move && move.steady);
    if (!Number.isFinite(power) || !Number.isFinite(steady)) throw new Error('Spin the dreidel with a flick or the power meter.');
    const out = { power: r3(clamp01(power)), aim: info.aim && Number.isFinite(aim) ? r3(clamp(aim, -1, 1)) : 0, steady: r3(clamp01(steady)) };
    if (mode === 'dreidel-letter') {
      const tapMs = Math.round(Number(move.tapMs));
      if (!Number.isFinite(tapMs)) throw new Error('Tap to stop the dreidel on the called letter.');
      out.tapMs = clamp(tapMs, 0, 20000);
    }
    if (mode === 'dreidel-gelt') {
      const steer = String(move.steer == null ? '' : move.steer);
      if (!/^[LSR]*$/.test(steer)) throw new Error('That steering could not be read.');
      out.steer = steer.slice(0, Math.floor(geltSeconds(out.power, out.steady) * 10) + 5);
    }
    return out;
  }

  // ── Round setups (the same for everyone in the room; derived from the room seed) ──────────────────────────────
  function letterSetup(seed, round) {
    const r = rng(mix(seed, 'letter', round));
    return { letter: Math.floor(r() * 4), omega: 110 + 28 * (round - 1), phase0: Math.floor(r() * 360) };
  }
  // The dreidel turns at a steady speed; angle 0, 90, 180, 270 face the player (נ, ג, ה, ש).
  function letterAt(setup, ms) {
    const angle = (setup.phase0 + Math.floor(setup.omega * ms / 1000)) % 360;
    const shifted = (angle + 45) % 360;
    return { angle, face: Math.floor(shifted / 90), offset: (shifted % 90) - 45 };
  }
  function targetSetup(seed, round) {
    const r = rng(mix(seed, 'target', round));
    return { tx: r2(-0.55 + r() * 1.1), ty: r2(0.1 + r() * 0.55), rings: [0.07, 0.15, 0.25, 0.35] };
  }
  const TARGET_START = Object.freeze({ x: 0, y: -0.9 });
  const targetDistance = power => 0.15 + 1.6 * clamp01(power);
  function bowlingSetup() {
    const pins = [];
    for (let row = 0; row < 4; row += 1) for (let col = 0; col <= row; col += 1) pins.push({ x: r3((col - row / 2) * 0.26), y: r3(1.8 + 0.22 * row) });
    return { pins };
  }
  const geltSeconds = (power, steady) => 8 + 10 * clamp01(power) * (0.7 + 0.3 * clamp01(steady));
  function geltSetup(seed, round) {
    const r = rng(mix(seed, 'gelt', round));
    const coins = [];
    for (let i = 0; i < 16; i += 1) coins.push({ x: r2(-0.85 + r() * 1.7), y: r2(-0.6 + r() * 1.5), v: i % 4 === 3 ? 3 : 1 });
    return { coins };
  }
  function roundSetup(mode, seed, round) {
    if (mode === 'dreidel-letter') return letterSetup(seed, round);
    if (mode === 'dreidel-target') return targetSetup(seed, round);
    if (mode === 'dreidel-bowling') return bowlingSetup();
    if (mode === 'dreidel-gelt') return geltSetup(seed, round);
    return {};
  }

  // ── Gelt grab: one dreidel crossing the table. The browser steps it live; the server replays the steering log. ──
  function geltStart(setup, input) {
    return { x: 0, y: -0.85, h: (input.aim || 0) * 0.7, t: 0, ticks: Math.floor(geltSeconds(input.power, input.steady) * 10),
      speed: 0.45 + 0.45 * input.power, got: [], score: 0, setup };
  }
  function geltTick(s, ch) {
    if (s.t >= s.ticks) return false;
    s.h += (ch === 'L' ? -1 : ch === 'R' ? 1 : 0) * 2.6 * 0.1;
    s.x = clamp(s.x + Math.sin(s.h) * s.speed * 0.1, -0.95, 0.95);
    s.y = clamp(s.y + Math.cos(s.h) * s.speed * 0.1, -0.95, 0.95);
    s.t += 1;
    s.setup.coins.forEach((coin, index) => {
      if (s.got.indexOf(index) === -1 && Math.hypot(coin.x - s.x, coin.y - s.y) < 0.12) { s.got.push(index); s.score += coin.v; }
    });
    return true;
  }
  function geltRun(setup, input) {
    const s = geltStart(setup, input), path = [];
    for (let i = 0; i < s.ticks; i += 1) {
      geltTick(s, input.steer ? input.steer[i] || 'S' : 'S');
      if (i % 5 === 0) path.push(r2(s.x), r2(s.y));
    }
    return { score: s.score, got: s.got.slice(), path: path.join(','), seconds: r2(s.ticks / 10) };
  }

  // ── Round resolvers ───────────────────────────────────────────────────────────────────────────────────────────
  const placePoints = (n, rank) => Math.max(1, n - rank);
  function rankBy(entries, valueOf) {
    // Highest value first; the order in the room breaks a tie.
    return entries.map((e, i) => ({ e, i, v: valueOf(e) })).sort((a, b) => b.v - a.v || a.i - b.i).map((x, rank) => ({ ...x, rank }));
  }
  function resolveLongest(seed, round, entries) {
    const r = rng(mix(seed, 'longest', round));
    const rolls = entries.map(() => r());
    const rows = entries.map((e, i) => ({ id: e.id, seconds: e.input ? r2(spinSeconds(e.input.power, e.input.steady) * (0.94 + 0.12 * rolls[i])) : 0, input: e.input }));
    const results = {};
    rankBy(rows, x => x.seconds).forEach(({ e, rank }) => {
      results[e.id] = { seconds: e.seconds, rank: rank + 1, points: e.seconds > 0 ? placePoints(rows.length, rank) : 0,
        power: e.input ? e.input.power : 0, steady: e.input ? e.input.steady : 0, tie: e.seconds };
    });
    return { results };
  }
  function resolveLetter(seed, round, entries) {
    const setup = letterSetup(seed, round), results = {};
    for (const e of entries) {
      if (!e.input) { results[e.id] = { points: 0, tapMs: -1, hit: false, tie: 0 }; continue; }
      const at = letterAt(setup, e.input.tapMs), hit = at.face === setup.letter;
      const precision = r2(1 - Math.abs(at.offset) / 45);
      results[e.id] = { tapMs: e.input.tapMs, face: at.face, hit, precision, points: hit ? 3 + Math.round(2 * precision) : 0, tie: hit ? precision : 0 };
    }
    return { results, setup };
  }
  function resolveTarget(seed, round, entries) {
    const setup = targetSetup(seed, round), r = rng(mix(seed, 'targetscatter', round)), results = {};
    for (const e of entries) {
      const a = r(), b = r();   // always draw, so one boy missing does not change another boy's scatter
      if (!e.input) { results[e.id] = { points: 0, off: true, lx: 0, ly: -0.9, dist: 9, tie: -9 }; continue; }
      const angle = e.input.aim * 0.61, dist = targetDistance(e.input.power), scatter = (1 - e.input.steady) * 0.2;
      const lx = TARGET_START.x + Math.sin(angle) * dist + (a - 0.5) * 2 * scatter;
      const ly = TARGET_START.y + Math.cos(angle) * dist + (b - 0.5) * 2 * scatter;
      const d = Math.hypot(lx - setup.tx, ly - setup.ty), off = Math.abs(lx) > 1 || ly > 1 || ly < -1;
      const ring = setup.rings.findIndex(limit => d < limit);
      const points = off ? 0 : ring === 0 ? 10 : ring === 1 ? 7 : ring === 2 ? 5 : ring === 3 ? 3 : d < 0.5 ? 1 : 0;
      results[e.id] = { lx: r2(lx), ly: r2(ly), dist: r2(d), off, points, power: e.input.power, aim: e.input.aim, tie: -d };
    }
    return { results, setup };
  }
  function resolveBowling(seed, round, entries) {
    const setup = bowlingSetup(), r = rng(mix(seed, 'bowling', round)), results = {};
    for (const e of entries) {
      const curveRoll = r() * 2 - 1, chain = [];
      for (let i = 0; i < 10; i += 1) chain.push(r());
      if (!e.input) { results[e.id] = { pins: '', n: 0, points: 0, reach: 0, slope: 0, curve: 0, tie: 0 }; continue; }
      const slope = Math.tan(e.input.aim * 0.3), reach = 0.5 + 2.5 * e.input.power, curve = (1 - e.input.steady) * 0.35 * curveRoll;
      const xAt = y => slope * y + curve * (y / 3) * (y / 3);
      const down = new Set();
      setup.pins.forEach((pin, i) => { if (pin.y <= reach + 0.05 && Math.abs(xAt(pin.y) - pin.x) < 0.15) down.add(i); });
      const queue = Array.from(down);
      while (queue.length) {
        const from = setup.pins[queue.shift()];
        setup.pins.forEach((pin, i) => {
          if (down.has(i) || Math.hypot(pin.x - from.x, pin.y - from.y) > 0.31) return;
          if (chain[i] < 0.4 + 0.5 * e.input.power) { down.add(i); queue.push(i); }
        });
      }
      const n = down.size;
      results[e.id] = { pins: Array.from(down).sort((a, b) => a - b).join(','), n, points: n + (n === 10 ? 5 : 0), reach: r2(reach), slope: r3(slope), curve: r3(curve), power: e.input.power, tie: n };
    }
    return { results, setup };
  }
  function resolveGelt(seed, round, entries) {
    const setup = geltSetup(seed, round), results = {};
    for (const e of entries) {
      if (!e.input) { results[e.id] = { score: 0, got: '', path: '', points: 0, seconds: 0, tie: 0 }; continue; }
      const run = geltRun(setup, e.input);
      results[e.id] = { score: run.score, got: run.got.join(','), path: run.path, seconds: run.seconds, points: run.score, tie: run.score, power: e.input.power, aim: e.input.aim };
    }
    return { results, setup };
  }

  // Battle: a bowl-shaped arena. Dreidels roll, bang into each other, lose spin when hit, and fall off the rim if pushed out.
  const ARENA = Object.freeze({ rim: 0.95, radius: 0.09, dt: 0.02, maxT: 24, friction: 0.5, pull: 1.1, frameEvery: 10 });
  function battleStarts(seed, round, n) {
    const base = (mix(seed, 'battle', round) % 3600) / 3600 * Math.PI * 2;
    return Array.from({ length: n }, (_, i) => base + (Math.PI * 2 * i) / n);
  }
  function resolveBattle(seed, round, entries) {
    const n = entries.length, starts = battleStarts(seed, round, n), K = ARENA;
    const ds = entries.map((e, i) => {
      const px = Math.cos(starts[i]) * 0.62, py = Math.sin(starts[i]) * 0.62, inward = Math.atan2(-py, -px);
      const input = e.input;
      const heading = inward + (input ? input.aim * 0.9 : 0), speed = input ? 0.5 + 1.6 * input.power : 0;
      return { id: e.id, x: px, y: py, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed,
        s: input ? 5 + 11 * input.power * (0.65 + 0.35 * input.steady) : 0, alive: !!input, out: input ? null : { t: 0, how: 'none' } };
    });
    const frames = ds.map(() => []);
    const hits = [];
    const snap = () => ds.forEach((d, i) => frames[i].push(r2(d.x), r2(d.y)));
    snap();
    let step = 0, t = 0;
    const aliveCount = () => ds.filter(d => d.alive).length;
    while (t < K.maxT && aliveCount() > 1) {
      step += 1; t = step * K.dt;
      for (const d of ds) {
        if (!d.alive) continue;
        d.vx -= (d.vx * K.friction + d.x * K.pull) * K.dt; d.vy -= (d.vy * K.friction + d.y * K.pull) * K.dt;
        d.x += d.vx * K.dt; d.y += d.vy * K.dt; d.s -= K.dt;
      }
      for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
        const a = ds[i], b = ds[j];
        if (!a.alive || !b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
        if (dist >= K.radius * 2 || dist === 0) continue;
        const nx = dx / dist, ny = dy / dist, rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        const push = (K.radius * 2 - dist) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        if (rel > 0) {
          a.vx -= rel * nx * 0.95; a.vy -= rel * ny * 0.95; b.vx += rel * nx * 0.95; b.vy += rel * ny * 0.95;
          const loss = 0.5 + 0.9 * rel; a.s -= loss; b.s -= loss;
          hits.push(r2(t) + ':' + i + ':' + j);
        }
      }
      for (const d of ds) {
        if (!d.alive) continue;
        if (Math.hypot(d.x, d.y) > K.rim) { d.alive = false; d.out = { t: r2(t), how: 'fell' }; }
        else if (d.s <= 0) { d.alive = false; d.out = { t: r2(t), how: 'stopped' }; }
      }
      if (step % K.frameEvery === 0) snap();
    }
    const end = r2(t);
    ds.forEach(d => { if (d.alive) { d.out = { t: end + 0.01, how: 'last' }; } });
    snap();
    const results = {};
    rankBy(ds, d => (d.out.how === 'none' ? -1 : d.out.t + (d.out.how === 'last' ? 100 : 0) + d.s * 0.0001)).forEach(({ e: d, i, rank }) => {
      results[d.id] = { out: d.out, rank: rank + 1, points: d.out.how === 'none' ? 0 : placePoints(n, rank) + (d.out.how === 'last' ? 1 : 0), frames: frames[i].join(','), tie: d.out.t };
    });
    return { results, hits: hits.slice(0, 60).join(';'), end, count: n };
  }

  const RESOLVERS = Object.freeze({
    'dreidel-longest': resolveLongest, 'dreidel-letter': resolveLetter, 'dreidel-target': resolveTarget,
    'dreidel-bowling': resolveBowling, 'dreidel-gelt': resolveGelt, 'dreidel-battle': resolveBattle,
  });

  // ── The computer opponent. Clearly beatable, but it plays the real game with a real (slightly shaky) spin. ────────
  function botInput(mode, state, botId, round) {
    const r = rng(mix(state.seed, 'bot', botId, round));
    const power = r2(0.5 + r() * 0.35), steady = r2(0.55 + r() * 0.35);
    const base = { type: 'spin', power, aim: 0, steady };
    if (mode === 'dreidel-battle') base.aim = r2((r() - 0.5) * 0.8);
    if (mode === 'dreidel-bowling') { base.power = r2(0.62 + r() * 0.3); base.aim = r2((r() - 0.5) * 0.14); }
    if (mode === 'dreidel-target') {
      const t = targetSetup(state.seed, round), dx = t.tx - TARGET_START.x, dy = t.ty - TARGET_START.y;
      const want = Math.hypot(dx, dy), err = (r() - 0.5) * 0.22;
      base.power = r2(clamp01((want - 0.15) / 1.6 + err * 0.3)); base.aim = r2(clamp(Math.atan2(dx, dy) / 0.61 + err, -1, 1)); base.steady = r2(0.55 + r() * 0.35);
    }
    if (mode === 'dreidel-letter') {
      const setup = letterSetup(state.seed, round);
      let tapMs = 1500;
      for (; tapMs < 12000; tapMs += 10) { const at = letterAt(setup, tapMs); if (at.face === setup.letter && Math.abs(at.offset) < 6) break; }
      const slack = 45 / setup.omega * 1000, wobble = (r() - 0.5) * 2 * slack * 0.9;
      base.tapMs = Math.round(clamp(tapMs + wobble, 0, 20000));
    }
    if (mode === 'dreidel-gelt') {
      const setup = geltSetup(state.seed, round);
      base.power = r2(0.55 + r() * 0.25); base.aim = 0; base.steady = r2(0.6 + r() * 0.3);
      const s = geltStart(setup, base); let steer = '';
      while (s.t < s.ticks) {
        let best = null, bestDist = 9;
        setup.coins.forEach((c, i) => { if (s.got.indexOf(i) === -1) { const d = Math.hypot(c.x - s.x, c.y - s.y) - c.v * 0.04; if (d < bestDist) { bestDist = d; best = c; } } });
        let ch = 'S';
        if (best && r() > 0.12) {
          let diff = Math.atan2(best.x - s.x, best.y - s.y) - s.h;
          diff = Math.atan2(Math.sin(diff), Math.cos(diff));
          ch = diff > 0.14 ? 'R' : diff < -0.14 ? 'L' : 'S';
        }
        steer += ch; geltTick(s, ch);
      }
      base.steer = steer;
    }
    return sanitizeSpin(mode, base);
  }

  // ── Game state ────────────────────────────────────────────────────────────────────────────────────────────────
  function createState(mode, ids, seed, now) {
    const info = MODES[mode];
    if (!info) throw new Error('Unknown Dreidel game.');
    const state = { mode, seed: Number(seed) || 1, rounds: info.rounds, round: 1, playersOrder: ids.slice(), turn: ids[0] || '', seat: 0,
      scores: {}, tie: {}, inputs: {}, last: null, lastSeq: 0, spinNo: 0, winner: null, draw: false, finished: false, moves: 0,
      roundEnds: 0, turnEnds: 0, gelt: {}, pot: 0 };
    ids.forEach(id => { state.scores[id] = 0; state.tie[id] = 0; });
    if (mode === 'dreidel-classic') {
      ids.forEach(id => { state.gelt[id] = 10; state.scores[id] = 10; });
      anteAll(state, ids);
      state.turnEnds = (now || 0) + info.turnMs;
    } else state.roundEnds = (now || 0) + info.turnMs + 4000;
    return state;
  }
  function hydrate(state) {
    state.playersOrder = asList(state.playersOrder);
    state.scores ||= {}; state.tie ||= {}; state.inputs ||= {}; state.gelt ||= {}; state.pot = Number(state.pot) || 0;
    if (state.last && state.last.order) state.last.order = asList(state.last.order);
    return state;
  }
  function anteAll(state, ids) {
    ids.forEach(id => { if ((state.gelt[id] || 0) > 0) { state.gelt[id] -= 1; state.pot += 1; state.scores[id] = state.gelt[id]; } });
  }
  function finish(state, ids) {
    state.finished = true; state.draw = false;
    const order = state.playersOrder.filter(Boolean);
    const rows = order.map((id, i) => ({ id, i, v: (state.scores[id] || 0) * 1e6 + (state.tie[id] || 0) }));
    rows.sort((a, b) => b.v - a.v || a.i - b.i);
    state.winner = rows.length ? rows[0].id : null;
    state.turn = '';
  }

  function classicSpin(state, playerId, input, ids, now) {
    const info = MODES[state.mode];
    const control = clamp01(0.55 * input.power + 0.45 * input.steady);
    const k = 1 + (control >= 0.4 ? 1 : 0) + (control >= 0.75 ? 1 : 0);
    const r = rng(mix(state.seed, 'classic', state.spinNo));
    const cands = [];
    for (let i = 0; i < k; i += 1) cands.push(Math.floor(r() * 4));
    const letter = cands.reduce((best, x) => (LETTER_RANK[x] > LETTER_RANK[best] ? x : best), cands[0]);
    let delta = 0;
    if (letter === 1) { delta = state.pot; state.gelt[playerId] += delta; state.pot = 0; }
    else if (letter === 2) { delta = Math.ceil(state.pot / 2); state.gelt[playerId] += delta; state.pot -= delta; }
    else if (letter === 3 && state.gelt[playerId] > 0) { state.gelt[playerId] -= 1; state.pot += 1; delta = -1; }
    if (state.pot === 0) anteAll(state, state.playersOrder.filter(id => ids.includes(id)));
    state.playersOrder.forEach(id => { state.scores[id] = state.gelt[id] || 0; });
    state.tie[playerId] = r3((state.tie[playerId] || 0) + input.power);
    state.spinNo += 1; state.lastSeq += 1; state.moves += 1;
    state.last = { kind: 'spin', seq: state.lastSeq, by: playerId, power: input.power, steady: input.steady, k, cands: cands.join(','), letter, delta, pot: state.pot, round: state.round };
    // A spin by a boy and the computer's answer can arrive together, so keep the last few spins for every screen to replay in order.
    state.recent = state.recent || {};
    state.recent['s' + state.lastSeq] = state.last;
    delete state.recent['s' + (state.lastSeq - 4)];
    advanceClassic(state, ids, now);
    state.turnEnds = now + info.animMs + info.turnMs;
  }
  function advanceClassic(state, ids, now) {
    const order = state.playersOrder.filter(Boolean);
    let seat = state.seat;
    for (let i = 0; i <= order.length; i += 1) {
      seat += 1;
      if (seat >= order.length) { seat = 0; state.round += 1; if (state.round > state.rounds) { finish(state, ids); return; } }
      if (ids.includes(order[seat])) { state.seat = seat; state.turn = order[seat]; state.turnEnds = now + MODES[state.mode].turnMs; return; }
    }
    finish(state, ids);
  }

  function resolveSimultaneous(state, ids, botIds, now, missingOk) {
    const info = MODES[state.mode], round = state.round;
    const order = state.playersOrder.filter(id => ids.includes(id));
    const entries = order.map(id => {
      let input = state.inputs[id];
      if (botIds.includes(id)) input = botInput(state.mode, state, id, round);
      else if (!input || input.none) input = null;
      return { id, input };
    });
    if (!missingOk && entries.some(e => !e.input && !botIds.includes(e.id))) return false;
    const outcome = RESOLVERS[state.mode](state.seed, round, entries);
    for (const e of entries) {
      const res = outcome.results[e.id];
      state.scores[e.id] = (state.scores[e.id] || 0) + (res.points || 0);
      state.tie[e.id] = r3((state.tie[e.id] || 0) + (res.tie || 0));
    }
    state.lastSeq += 1; state.moves += 1;
    state.last = { kind: 'round', round, order: order.slice(), results: outcome.results };
    if (outcome.hits !== undefined) { state.last.hits = outcome.hits; state.last.end = outcome.end; }
    state.inputs = {};
    state.round += 1;
    if (state.round > state.rounds) finish(state, ids);
    else state.roundEnds = now + info.animMs + info.turnMs;
    return true;
  }
  function humansReady(state, ids, botIds) {
    return ids.filter(id => !botIds.includes(id)).every(id => state.inputs[id]);
  }

  // ctx: { ids: the boys (and computer) still in the game, botIds: the computer players, now: milliseconds }
  function applyMove(mode, state, playerId, move, ctx) {
    const info = MODES[mode];
    if (!info) throw new Error('Unknown Dreidel game.');
    const ids = ctx.ids, botIds = ctx.botIds || [], now = ctx.now;
    if (state.finished) throw new Error('This game has finished.');
    const type = move && move.type;
    if (type === 'timeout') {
      if (!info.simultaneous) {
        if (now < state.turnEnds) throw new Error('Give your classmate a few more seconds to spin.');
        classicSpin(state, state.turn, { type: 'spin', power: 0.2, aim: 0, steady: 0.2 }, ids, now);
        return state;
      }
      if (now < state.roundEnds) throw new Error('Give your classmates a few more seconds to spin.');
      resolveSimultaneous(state, ids, botIds, now, true);
      return state;
    }
    if (type !== 'spin') throw new Error('Spin the dreidel!');
    const input = sanitizeSpin(mode, move);
    if (!info.simultaneous) {
      if (state.turn !== playerId) throw new Error('Wait for your turn.');
      classicSpin(state, playerId, input, ids, now);
      return state;
    }
    if (state.inputs[playerId]) throw new Error('You already spun this round. Wait for your classmates.');
    state.inputs[playerId] = input;
    if (humansReady(state, ids, botIds)) resolveSimultaneous(state, ids, botIds, now, false);
    return state;
  }
  // The classic bot spins when it is its turn.
  function botMove(mode, state, botId, now) {
    if (mode !== 'dreidel-classic' || state.turn !== botId) return null;
    const m = botInput(mode, state, botId, state.spinNo);
    return { type: 'spin', power: m.power, aim: 0, steady: m.steady };
  }
  // A boy left: do not leave the game waiting for him.
  function skipAbsent(mode, state, ids, botIds, now) {
    if (state.finished || !ids.length) return false;
    const info = MODES[mode];
    if (!info.simultaneous) {
      if (ids.includes(state.turn)) return false;
      advanceClassic(state, ids, now); return true;
    }
    if (humansReady(state, ids, botIds) && ids.some(id => !botIds.includes(id))) return resolveSimultaneous(state, ids, botIds, now, false);
    if (now >= state.roundEnds) return resolveSimultaneous(state, ids, botIds, now, true);
    return false;
  }
  function publicView(state) {
    return {
      mode: state.mode, seed: state.seed, turn: state.turn || '', round: state.round, rounds: state.rounds, turnEnds: state.turnEnds || 0, roundEnds: state.roundEnds || 0,
      submitted: Object.keys(state.inputs || {}), pot: state.pot || 0, gelt: Object.assign({}, state.gelt || {}), last: state.last || null,
      lastSeq: state.lastSeq || 0, recent: state.recent || null, scores: Object.assign({}, state.scores || {}), order: asList(state.playersOrder).slice(),
    };
  }

  return {
    LETTERS, LETTER_NAMES, LETTER_RANK, MODES, MODE_KEYS, ARENA, TARGET_START, isDreidel, modeInfo, spinSeconds, strengthLabel, sanitizeSpin,
    roundSetup, letterSetup, letterAt, targetSetup, targetDistance, bowlingSetup, geltSetup, geltSeconds, geltStart, geltTick, geltRun,
    battleStarts, createState, hydrate, applyMove, botMove, botInput, skipAbsent, publicView, rng, mix, asList,
  };
});
