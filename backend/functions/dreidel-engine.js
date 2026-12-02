'use strict';
// Dreidel arcade engine: the rules of all Dreidel modes, the dreidel types, and the Championship.
// One file (plus dreidel-physics.js), two homes: the Cloud Function settles every round with it (so a boy cannot make up a score), and the
// browser loads the same files to draw each round's setup (target, letter, pins, gelt), to show every dreidel's bars and to steer live.
// Pure functions only: no database, no clock (the caller passes `now`).
//
// Skill input (the same for every mode): { type:'spin', power 0..1, aim -1..1, steady 0..1 }
//   power  = the power bar's level the moment the boy let go
//   aim    = where he pointed (-1 far left .. 1 far right)
//   steady = 1 if he let go in the golden zone of the bar, else 0.7
// Letter Hunt adds tapMs (when he stopped the dreidel); Gelt Grab adds steer (a string of L / S / R per 0.1 second);
// the Championship adds slot (which of his three dreidels he plays this round).
// The dreidel itself is not part of the input: it was chosen before the game (see `picks`), so a boy cannot swap in a better one.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dreidel-physics.js'));
  else root.FTT_DREIDEL = factory(root.FTT_DREIDEL_PHYSICS);
})(typeof self !== 'undefined' ? self : this, function (PH) {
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
    'dreidel-distance': { name: 'Dreidel Distance', icon: '📏', rounds: 4, simultaneous: true, aim: true, animMs: 7500, turnMs: 40000 },
    'dreidel-championship': { name: 'Dreidel Championship', icon: '🏆', rounds: 0, simultaneous: true, aim: true, animMs: 7500, turnMs: 45000, championship: true },
  });
  const MODE_KEYS = Object.freeze(Object.keys(MODES));
  const CHAMP_KEY = 'dreidel-championship';
  const isDreidel = key => Object.prototype.hasOwnProperty.call(MODES, key);
  const modeInfo = key => MODES[key] || null;
  // The modes a Championship goes through (each boy's dreidel plays one round of each, then it starts over in a new order).
  const CHAMP_MODES = Object.freeze(['dreidel-target', 'dreidel-longest', 'dreidel-distance', 'dreidel-bowling', 'dreidel-battle', 'dreidel-gelt', 'dreidel-letter']);
  const CHAMP_ROUNDS_MAX = 21;

  const clamp = PH.clamp, clamp01 = PH.clamp01, r2 = PH.r2, r3 = PH.r3, UNIT = PH.UNIT;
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

  // ── The dreidels ─────────────────────────────────────────────────────────────────────────────────────────────
  // Real properties: m = mass (kg), R = half-width of the body (m), rt = radius of the tip (m), e = how far the centre of mass is off the axis (m).
  // The four bars are measured from the physics (see `dreidelBars`), not written down: no dreidel is best at everything.
  const DREIDELS = Object.freeze([
    { id: 'classic', name: 'Classic Wood', color: '#c98d4b', tip: 'medium', blurb: 'The honest all-rounder: nothing fancy, nothing wrong.', m: 0.028, R: 0.020, rt: 0.0016, e: 0.0006 },
    { id: 'pixie', name: 'Pixie', color: '#f472b6', tip: 'sharp', blurb: 'Tiny and light: off the mark in a flash, but a feather in a fight.', m: 0.014, R: 0.014, rt: 0.0007, e: 0.0008 },
    { id: 'anvil', name: 'Iron Anvil', color: '#64748b', tip: 'medium', blurb: 'Small but dense: hits like a truck. Its casting is a bit lopsided and it tires fast.', m: 0.047, R: 0.017, rt: 0.0018, e: 0.0009 },
    { id: 'needle', name: 'Needle', color: '#22d3ee', tip: 'sharp', blurb: 'A razor tip: spins on and on and glides far, but a light hitter.', m: 0.016, R: 0.015, rt: 0.0006, e: 0.0011 },
    { id: 'puck', name: 'Hockey Puck', color: '#f97316', tip: 'wide', blurb: 'A wide tip digs in: it stays put and hits hard, but spins briefly.', m: 0.036, R: 0.026, rt: 0.0034, e: 0.0003 },
    { id: 'wobbler', name: 'Wobbly Wally', color: '#a3e635', tip: 'medium', blurb: 'Off-balance and wild: quick and fun, but who knows where it lands?', m: 0.026, R: 0.021, rt: 0.0012, e: 0.0026 },
    { id: 'tank', name: 'Big Bertha', color: '#8b5cf6', tip: 'wide', blurb: 'A huge, heavy, perfectly balanced bruiser: shoves everyone around, but runs out of spin.', m: 0.064, R: 0.024, rt: 0.0026, e: 0.0002 },
    { id: 'comet', name: 'Comet', color: '#60a5fa', tip: 'sharp', blurb: 'Perfectly balanced: goes exactly where you point, if you can stay on target.', m: 0.017, R: 0.015, rt: 0.0009, e: 0.0005 },
  ]);
  const DREIDEL_BY_ID = Object.freeze(Object.fromEntries(DREIDELS.map(d => [d.id, d])));
  const DREIDEL_IDS = Object.freeze(DREIDELS.map(d => d.id));
  const DEFAULT_DREIDEL = 'classic';
  const dreidelOf = id => DREIDEL_BY_ID[id] || DREIDEL_BY_ID[DEFAULT_DREIDEL];
  const validDreidel = id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(DREIDEL_BY_ID, id);

  // The bars: each one is measured by the physics under the same standard test, then shown on a 15..100 scale across the catalog.
  //   Spin  = how long it spins upright after a standard spin (s)       Power = how hard it knocks a 30 g target after sliding 0.3 m (kg·m/s)
  //   Aim   = 1 / how far off line a standard throw lands at 1 m (m)    Speed = how far a standard throw slides on the felt (m)
  let barsCache = null;
  function dreidelFacts(d) {
    const b = PH.body(d), L = PH.launch(d, { power: 0.8, steady: 1 }, 1), spin = PH.spinTime(d, L.w0);
    const vHit = Math.sqrt(Math.max(0, L.v0 * L.v0 - 2 * b.mu * PH.G * 0.3));
    const knock = (1 + PH.P.restitution) * b.m * vHit / (b.m + 0.03);
    const slide = PH.shot(d, { power: 0.8, steady: 1, aim: 0 }, { vScale: 1, start: { x: 0, y: 0 }, heading: 0 });
    const lateral = Math.hypot(PH.headingError(b, 1) * 1.0, 0.5 * PH.P.wander * (b.e / b.h) * PH.G * 0.04);
    return { spin: spin.T, power: knock, aim: 1 / lateral, speed: slide.y * UNIT, wobble: spin.wobble };
  }
  function computeBars(list) {
    const facts = {}; list.forEach(d => { facts[d.id] = dreidelFacts(d); });
    const keys = ['spin', 'power', 'aim', 'speed'], bars = {};
    list.forEach(d => { bars[d.id] = {}; });
    keys.forEach(k => {
      const vals = list.map(d => facts[d.id][k]), lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
      list.forEach(d => { bars[d.id][k] = Math.round(15 + 85 * (facts[d.id][k] - lo) / (hi - lo || 1)); });
    });
    return bars;
  }
  function dreidelBars() {
    if (!barsCache) barsCache = Object.freeze(computeBars(DREIDELS));
    return barsCache;
  }
  // What a boy reads about a dreidel: its real size, plus the four bars.
  function dreidelCard(id) {
    const d = dreidelOf(id), f = dreidelFacts(d);
    return { id: d.id, name: d.name, blurb: d.blurb, color: d.color, tip: d.tip, grams: Math.round(d.m * 1000), mm: Math.round(d.R * 2000), tipMm: r2(d.rt * 1000), offMm: r2(d.e * 1000),
      spinSeconds: r2(f.spin), bars: dreidelBars()[d.id] };
  }
  const dreidelCatalog = () => DREIDELS.map(d => dreidelCard(d.id));
  // Which bars matter for each mode (used by the computer to choose, and to tell a boy what to look for).
  const MODE_WANTS = Object.freeze({
    'dreidel-target': { aim: 1, speed: 0.4, spin: 0.1, power: 0 }, 'dreidel-longest': { spin: 1, aim: 0, speed: 0, power: 0 },
    'dreidel-distance': { speed: 1, aim: 0.5, spin: 0.15, power: 0 }, 'dreidel-bowling': { power: 1, aim: 0.7, speed: 0.2, spin: 0.1 },
    'dreidel-battle': { power: 1, spin: 0.7, aim: 0.3, speed: 0.1 }, 'dreidel-gelt': { speed: 0.6, spin: 1, aim: 0.4, power: 0 },
    'dreidel-letter': { spin: 0.2, aim: 0.5, speed: 0, power: 0 }, 'dreidel-classic': { aim: 0.5, spin: 0.3, speed: 0, power: 0 },
  });
  const fitScore = (id, mode) => { const w = MODE_WANTS[mode] || {}, b = dreidelBars()[id]; return (w.spin || 0) * b.spin + (w.power || 0) * b.power + (w.aim || 0) * b.aim + (w.speed || 0) * b.speed; };

  // ── Spin and strength ────────────────────────────────────────────────────────────────────────────────────────
  const spinSeconds = (power, steady, dr) => {
    const d = dr || dreidelOf(DEFAULT_DREIDEL);
    return PH.spinTime(d, PH.launch(d, { power, steady }, 1).w0).T;
  };
  function strengthLabel(power) {
    const p = Math.round(clamp01(power) * 100);
    return p >= 90 ? 'Amazing spin! 🌟' : p >= 75 ? 'Strong spin!' : p >= 50 ? 'Good spin' : p >= 25 ? 'Gentle spin: let the bar rise higher' : 'Weak spin: hold longer before you let go';
  }
  function sanitizeSpin(mode, move) {
    const info = MODES[mode];
    const power = Number(move && move.power), aim = Number(move && move.aim), steady = Number(move && move.steady);
    if (!Number.isFinite(power) || !Number.isFinite(steady)) throw new Error('Spin the dreidel: aim, hold the bar and let go.');
    const out = { power: r3(clamp01(power)), aim: info.aim && Number.isFinite(aim) ? r3(clamp(aim, -1, 1)) : 0, steady: r3(clamp01(steady)) };
    if (mode === 'dreidel-letter') {
      const tapMs = Math.round(Number(move.tapMs));
      if (!Number.isFinite(tapMs)) throw new Error('Tap to stop the dreidel on the called letter.');
      out.tapMs = clamp(tapMs, 0, 20000);
    }
    if (mode === 'dreidel-gelt') {
      const steer = String(move.steer == null ? '' : move.steer);
      if (!/^[LSR]*$/.test(steer)) throw new Error('That steering could not be read.');
      out.steer = steer.slice(0, 205);
    }
    return out;
  }

  // ── Round setups (the same for everyone in the room; derived from the room seed) ──────────────────────────────
  function letterSetup(seed, round) {
    const r = rng(mix(seed, 'letter', round));
    return { letter: Math.floor(r() * 4), omega: 110 + 28 * (round - 1), phase0: Math.floor(r() * 360) };
  }
  // The dreidel turns at a steady speed: heavy, big ones turn slower, and they slow down by themselves as their spin runs out.
  // Angle 0, 90, 180, 270 face the player (נ, ג, ה, ש).
  const letterRateCache = {};
  function letterRate(dr) {
    const d = dr || dreidelOf(DEFAULT_DREIDEL);
    if (letterRateCache[d.id]) return letterRateCache[d.id];
    const L = PH.launch(d, { power: 0.8, steady: 1 }, 1), ref = PH.launch(dreidelOf(DEFAULT_DREIDEL), { power: 0.8, steady: 1 }, 1);
    return (letterRateCache[d.id] = { k: clamp(Math.pow(L.w0 / ref.w0, 0.6), 0.7, 1.4), T: Math.max(2, PH.spinTime(d, L.w0).T) });
  }
  function letterAt(setup, ms, dr) {
    const { k, T } = letterRate(dr), t = Math.max(0, ms) / 1000;
    const turned = t <= T ? t - 0.45 * t * t / (2 * T) : T - 0.45 * T / 2 + 0.55 * (t - T);
    const angle = Math.floor(((setup.phase0 + setup.omega * k * turned) % 360 + 360) % 360);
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
  const DIST = Object.freeze({ start: { x: 0, y: -1 }, runway: 6.4, aimRad: 0.3 });
  const geltSeconds = (power, steady, dr) => clamp(2 + 1.3 * spinSeconds(power, steady, dr), 6, 20);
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
    if (mode === 'dreidel-distance') return { start: DIST.start, runway: DIST.runway };
    return {};
  }

  // ── Gelt grab: one dreidel crossing the table. The browser steps it live; the server replays the steering log. ──
  // Its speed is the launch speed (less what the felt drags away), it runs while it keeps spinning, and a sharp tip turns tighter.
  function geltStart(setup, input, dr) {
    const d = dr || dreidelOf(DEFAULT_DREIDEL), b = PH.body(d), L = PH.launch(d, input, 1);
    const speed = (0.25 + 0.6 * clamp(L.v0 / PH.P.vMax, 0, 1)) * Math.pow(0.11 / b.mu, 0.3);
    return { x: 0, y: -0.85, h: (input.aim || 0) * 0.7, t: 0, ticks: Math.floor(geltSeconds(input.power, input.steady, d) * 10),
      speed: r3(speed), turn: r3(2.6 * clamp(Math.pow(PH.P.refTip / d.rt, 0.2), 0.8, 1.3)), got: [], score: 0, setup };
  }
  function geltTick(s, ch) {
    if (s.t >= s.ticks) return false;
    s.h += (ch === 'L' ? -1 : ch === 'R' ? 1 : 0) * (s.turn || 2.6) * 0.1;
    s.x = clamp(s.x + Math.sin(s.h) * s.speed * 0.1, -0.95, 0.95);
    s.y = clamp(s.y + Math.cos(s.h) * s.speed * 0.1, -0.95, 0.95);
    s.t += 1;
    s.setup.coins.forEach((coin, index) => {
      if (s.got.indexOf(index) === -1 && Math.hypot(coin.x - s.x, coin.y - s.y) < 0.12) { s.got.push(index); s.score += coin.v; }
    });
    return true;
  }
  function geltRun(setup, input, dr) {
    const s = geltStart(setup, input, dr), path = [];
    for (let i = 0; i < s.ticks; i += 1) {
      geltTick(s, input.steer ? input.steer[i] || 'S' : 'S');
      if (i % 5 === 0) path.push(r2(s.x), r2(s.y));
    }
    return { score: s.score, got: s.got.slice(), path: path.join(','), seconds: r2(s.ticks / 10) };
  }

  // ── Round resolvers (each entry: { id, input, dr }) ───────────────────────────────────────────────────────────
  const placePoints = (n, rank) => Math.max(1, n - rank);
  function rankBy(entries, valueOf) {
    // Highest value first; the order in the room breaks a tie.
    return entries.map((e, i) => ({ e, i, v: valueOf(e) })).sort((a, b) => b.v - a.v || a.i - b.i).map((x, rank) => ({ ...x, rank }));
  }
  const rolls3 = r => [r(), r(), r()];
  function resolveLongest(seed, round, entries) {
    const r = rng(mix(seed, 'longest', round));
    const rolls = entries.map(() => r());
    const rows = entries.map((e, i) => {
      const sp = e.input ? PH.spinTime(e.dr, PH.launch(e.dr, e.input, 1).w0) : null;
      return { id: e.id, seconds: sp ? r2(sp.T * (0.97 + 0.06 * rolls[i])) : 0, wobble: sp ? sp.wobble : 0, input: e.input, dreidel: e.dr.id };
    });
    const results = {};
    rankBy(rows, x => x.seconds).forEach(({ e, rank }) => {
      results[e.id] = { seconds: e.seconds, rank: rank + 1, points: e.seconds > 0 ? placePoints(rows.length, rank) : 0, wobble: e.wobble, dreidel: e.dreidel,
        power: e.input ? e.input.power : 0, steady: e.input ? e.input.steady : 0, tie: e.seconds };
    });
    return { results };
  }
  function resolveLetter(seed, round, entries) {
    const setup = letterSetup(seed, round), results = {};
    for (const e of entries) {
      if (!e.input) { results[e.id] = { points: 0, tapMs: -1, hit: false, tie: 0, dreidel: e.dr.id }; continue; }
      const at = letterAt(setup, e.input.tapMs, e.dr), hit = at.face === setup.letter;
      const precision = r2(1 - Math.abs(at.offset) / 45);
      results[e.id] = { tapMs: e.input.tapMs, face: at.face, hit, precision, points: hit ? 3 + Math.round(2 * precision) : 0, tie: hit ? precision : 0, dreidel: e.dr.id };
    }
    return { results, setup };
  }
  function resolveTarget(seed, round, entries) {
    const setup = targetSetup(seed, round), r = rng(mix(seed, 'targetscatter', round)), results = {};
    for (const e of entries) {
      const roll = rolls3(r);   // always draw, so one boy missing does not change another boy's scatter
      if (!e.input) { results[e.id] = { points: 0, off: true, lx: 0, ly: -0.9, dist: 9, tie: -9, dreidel: e.dr.id }; continue; }
      const s = PH.shot(e.dr, e.input, { vScale: 1, start: TARGET_START, heading: e.input.aim * 0.61, roll, maxT: 8, stopAt: (x, y) => Math.abs(x) > 1.3 || y > 1.3 });
      const lx = s.x, ly = s.y, d = Math.hypot(lx - setup.tx, ly - setup.ty), off = Math.abs(lx) > 1 || ly > 1 || ly < -1;
      const ring = setup.rings.findIndex(limit => d < limit);
      const points = off ? 0 : ring === 0 ? 10 : ring === 1 ? 7 : ring === 2 ? 5 : ring === 3 ? 3 : d < 0.5 ? 1 : 0;
      results[e.id] = { lx: r2(lx), ly: r2(ly), dist: r2(d), off, points, power: e.input.power, aim: e.input.aim, wobble: s.wobble, dreidel: e.dr.id, tie: -d };
    }
    return { results, setup };
  }
  // Distance: a long runway. The throw is measured where the dreidel stops sliding, or where it stops spinning upright if that comes first.
  function resolveDistance(seed, round, entries) {
    const r = rng(mix(seed, 'distance', round)), rows = [];
    for (const e of entries) {
      const roll = rolls3(r);
      if (!e.input) { rows.push({ id: e.id, meters: 0, none: true, dreidel: e.dr.id }); continue; }
      const s = PH.shot(e.dr, e.input, { vScale: 1, start: DIST.start, heading: e.input.aim * DIST.aimRad, roll, maxT: 14, pathEvery: 0.2 });
      const first = s.spinEnd < s.slideStop ? s.spinEndPos : s.slideStopPos, end = first || { x: s.x, y: s.y };
      const meters = r2(Math.hypot(end.x - DIST.start.x, end.y - DIST.start.y) * UNIT);
      rows.push({ id: e.id, meters, lx: r2(end.x), ly: r2(end.y), path: s.path.map(v => r2(v)).join(','), seconds: r2(Math.min(s.slideStop, s.spinEnd)), fellFirst: s.spinEnd < s.slideStop,
        wobble: s.wobble, power: e.input.power, aim: e.input.aim, dreidel: e.dr.id });
    }
    const results = {};
    rankBy(rows, x => x.meters).forEach(({ e, rank }) => {
      results[e.id] = { ...e, rank: rank + 1, points: e.none ? 0 : placePoints(rows.length, rank), tie: e.meters };
    });
    return { results, setup: { start: DIST.start, runway: DIST.runway } };
  }
  // Bowling: the dreidel crosses a slick lane and meets ten pins. Pins are 20 g discs: a pin goes down if it is knocked at 0.08 m/s or more,
  // and a pin that is hit passes the knock on to the pins around it.
  const LANE = Object.freeze({ surface: 0.45, pinMass: 0.02, pinR: 0.035, pinMu: 0.15, vFall: 0.08 });
  function resolveBowling(seed, round, entries) {
    const setup = bowlingSetup(), r = rng(mix(seed, 'bowling', round)), results = {};
    for (const e of entries) {
      const roll = rolls3(r);
      if (!e.input) { results[e.id] = { pins: '', n: 0, points: 0, reach: 0, slope: 0, curve: 0, tie: 0, dreidel: e.dr.id }; continue; }
      const heading = e.input.aim * 0.3;
      // The free path (no pins in the way) gives the lane line the picture follows: x(y) = slope·y + curve·(y/3)².
      const free = PH.shot(e.dr, e.input, { vScale: 1, surface: LANE.surface, start: { x: 0, y: 0 }, heading, roll, maxT: 8, stopAt: (x, y) => y > 3.2 });
      const at = yy => { for (let i = 0; i + 3 < free.path.length; i += 2) if (free.path[i + 3] >= yy) { const y0 = free.path[i + 1], y1 = free.path[i + 3], k = (yy - y0) / Math.max(1e-6, y1 - y0); return free.path[i] + k * (free.path[i + 2] - free.path[i]); } return free.x; };
      const slope = Math.tan(free.heading), curve = r3(at(3) - slope * 3);
      const s = PH.makeBody(e.dr, e.input, { vScale: 1, start: { x: 0, y: 0 }, heading, roll });
      const pins = setup.pins.map(p => ({ x: p.x * UNIT, y: p.y * UNIT, vx: 0, vy: 0, m: LANE.pinMass, down: false, hit: false }));
      const dt = 0.005; let reach = 0, t = 0;
      while (t < 5) {
        PH.stepBody(s, dt, LANE.surface); t += dt; reach = Math.max(reach, s.y / UNIT);
        for (const p of pins) {
          if (p.vx || p.vy) { const sp = Math.hypot(p.vx, p.vy), k = Math.max(0, sp - LANE.pinMu * PH.G * dt) / sp; p.vx *= k; p.vy *= k; }
          p.x += p.vx * dt; p.y += p.vy * dt;
        }
        for (const p of pins) {
          const dx = p.x - s.x, dy = p.y - s.y;
          if (Math.hypot(dx, dy) < LANE.pinR + s.b.rc * 0.6) knock(s, p, 0.5);
        }
        for (let i = 0; i < pins.length; i += 1) for (let j = i + 1; j < pins.length; j += 1) {
          if (Math.hypot(pins[i].x - pins[j].x, pins[i].y - pins[j].y) < LANE.pinR * 2) knockPins(pins[i], pins[j], 0.85);
        }
        if (pins.every(p => Math.hypot(p.vx, p.vy) < 0.01) && Math.hypot(s.vx, s.vy) < 0.01 && t > 0.5) break;
      }
      const down = pins.map((p, i) => (p.down ? i : -1)).filter(i => i >= 0), n = down.length;
      results[e.id] = { pins: down.join(','), n, points: n + (n === 10 ? 5 : 0), reach: r2(reach), slope: r3(slope), curve, power: e.input.power, dreidel: e.dr.id, tie: n };
    }
    return { results, setup };
    function knock(dreidelBody, pin, e2) {
      const dx = pin.x - dreidelBody.x, dy = pin.y - dreidelBody.y, dist = Math.hypot(dx, dy) || 1e-6, nx = dx / dist, ny = dy / dist;
      const rel = (dreidelBody.vx - pin.vx) * nx + (dreidelBody.vy - pin.vy) * ny;
      if (rel <= 0) return;
      const jj = (1 + e2) * rel / (1 / dreidelBody.m + 1 / pin.m);
      dreidelBody.vx -= jj / dreidelBody.m * nx; dreidelBody.vy -= jj / dreidelBody.m * ny;
      pin.vx += jj / pin.m * nx; pin.vy += jj / pin.m * ny;
      pin.hit = true; if (Math.hypot(pin.vx, pin.vy) >= LANE.vFall) pin.down = true;
      const push = (LANE.pinR + dreidelBody.b.rc * 0.6 - dist); if (push > 0) { pin.x += nx * push; pin.y += ny * push; }
    }
    function knockPins(a, b2, e2) {
      const dx = b2.x - a.x, dy = b2.y - a.y, dist = Math.hypot(dx, dy) || 1e-6, nx = dx / dist, ny = dy / dist;
      const rel = (a.vx - b2.vx) * nx + (a.vy - b2.vy) * ny;
      if (rel <= 0) return;
      const jj = (1 + e2) * rel / (1 / a.m + 1 / b2.m);
      a.vx -= jj / a.m * nx; a.vy -= jj / a.m * ny; b2.vx += jj / b2.m * nx; b2.vy += jj / b2.m * ny;
      if (Math.hypot(b2.vx, b2.vy) >= LANE.vFall) b2.down = true;
      if (Math.hypot(a.vx, a.vy) >= LANE.vFall && a.hit) a.down = true;
      const push = (LANE.pinR * 2 - dist) / 2; if (push > 0) { a.x -= nx * push; a.y -= ny * push; b2.x += nx * push; b2.y += ny * push; }
    }
  }
  function resolveGelt(seed, round, entries) {
    const setup = geltSetup(seed, round), results = {};
    for (const e of entries) {
      if (!e.input) { results[e.id] = { score: 0, got: '', path: '', points: 0, seconds: 0, tie: 0, dreidel: e.dr.id }; continue; }
      const run = geltRun(setup, e.input, e.dr);
      results[e.id] = { score: run.score, got: run.got.join(','), path: run.path, seconds: run.seconds, points: run.score, tie: run.score, power: e.input.power, aim: e.input.aim, dreidel: e.dr.id };
    }
    return { results, setup };
  }

  // Battle: a bowl-shaped arena. Dreidels roll, bang into each other (momentum is shared by mass; every hit drains some spin), and fall off
  // the rim if pushed out. One that runs out of spin falls over and is out too.
  const ARENA = Object.freeze({ rim: 0.95, dt: 0.02, maxT: 24, drag: 0.15, pull: 6, surface: 0.25, frameEvery: 10, vScale: 0.55 });
  function battleStarts(seed, round, n) {
    const base = (mix(seed, 'battle', round) % 3600) / 3600 * Math.PI * 2;
    return Array.from({ length: n }, (_, i) => base + (Math.PI * 2 * i) / n);
  }
  function resolveBattle(seed, round, entries) {
    const n = entries.length, starts = battleStarts(seed, round, n), K = ARENA, r = rng(mix(seed, 'battlerolls', round));
    const ds = entries.map((e, i) => {
      const roll = rolls3(r), px = Math.cos(starts[i]) * 0.62, py = Math.sin(starts[i]) * 0.62, inward = Math.atan2(-py, -px);
      if (!e.input) return { id: e.id, dr: e.dr, s: null, alive: false, out: { t: 0, how: 'none' }, x: px, y: py };
      // Heading in table terms is measured from +y towards +x; the arena uses the angle from +x towards +y.
      const h = inward + e.input.aim * 0.9, s = PH.makeBody(e.dr, e.input, { vScale: K.vScale, start: { x: px, y: py }, heading: Math.PI / 2 - h, roll });
      return { id: e.id, dr: e.dr, s, alive: true, out: null, x: px, y: py };
    });
    const frames = ds.map(() => []), hits = [];
    const posOf = d => (d.s ? { x: d.s.x / UNIT, y: d.s.y / UNIT } : { x: d.x, y: d.y });
    const snap = () => ds.forEach((d, i) => { const p = posOf(d); frames[i].push(r2(p.x), r2(p.y)); });
    snap();
    let step = 0, t = 0;
    const aliveCount = () => ds.filter(d => d.alive).length;
    while (t < K.maxT && aliveCount() > 1) {
      step += 1; t = step * K.dt;
      for (const d of ds) if (d.alive) PH.stepBody(d.s, K.dt, K.surface, { pull: K.pull, drag: K.drag });
      for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
        const A = ds[i], B = ds[j];
        if (!A.alive || !B.alive) continue;
        const a = A.s, b = B.s, dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy), reach = a.b.rc + b.b.rc;
        if (dist >= reach || dist === 0) continue;
        const nx = dx / dist, ny = dy / dist, push = (reach - dist) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const j2 = PH.collide(a, b, PH.P.restitution);
        if (j2 > 0) {
          a.w -= 2 * PH.P.hitDrain * j2 / (a.m * a.b.R); b.w -= 2 * PH.P.hitDrain * j2 / (b.m * b.b.R);
          hits.push(r2(t) + ':' + i + ':' + j);
        }
      }
      for (const d of ds) {
        if (!d.alive) continue;
        if (Math.hypot(d.s.x, d.s.y) / UNIT > K.rim) { d.alive = false; d.out = { t: r2(t), how: 'fell' }; }
        else if (d.s.w <= d.s.b.wCrit) { d.alive = false; d.out = { t: r2(t), how: 'stopped' }; }
      }
      if (step % K.frameEvery === 0) snap();
    }
    const end = r2(t);
    ds.forEach(d => { if (d.alive) { d.out = { t: end + 0.01, how: 'last' }; } });
    snap();
    const results = {};
    rankBy(ds, d => (d.out.how === 'none' ? -1 : d.out.t + (d.out.how === 'last' ? 100 : 0) + (d.s ? d.s.w * 1e-5 : 0))).forEach(({ e: d, i, rank }) => {
      results[d.id] = { out: d.out, rank: rank + 1, points: d.out.how === 'none' ? 0 : placePoints(n, rank) + (d.out.how === 'last' ? 1 : 0), frames: frames[i].join(','), dreidel: d.dr.id,
        wobble: d.s ? r3(Math.min(1, d.s.wob)) : 0, tie: d.out.t };
    });
    return { results, hits: hits.slice(0, 60).join(';'), end, count: n };
  }

  const RESOLVERS = Object.freeze({
    'dreidel-longest': resolveLongest, 'dreidel-letter': resolveLetter, 'dreidel-target': resolveTarget, 'dreidel-bowling': resolveBowling,
    'dreidel-gelt': resolveGelt, 'dreidel-battle': resolveBattle, 'dreidel-distance': resolveDistance,
  });

  // ── The computer opponent. Clearly beatable, but it plays the real game with a real (slightly shaky) spin. ────────
  // The power a throw needs to slide `units` table units on `surface` (what a careful player works out by feel).
  function powerForReach(dr, units, vScale, surface) {
    const b = PH.body(dr), v = Math.sqrt(2 * (surface || 1) * b.mu * PH.G * units * UNIT);
    return clamp01(((v / ((vScale || 1) * PH.P.vMax)) - 0.12) / 0.88);
  }
  function botInput(mode, state, botId, round, drArg) {
    const dr = drArg || dreidelOf((state.dreidels || {})[botId]);
    const r = rng(mix(state.seed, 'bot', botId, round));
    const power = r2(0.5 + r() * 0.35), steady = r2(0.55 + r() * 0.35);
    const base = { type: 'spin', power, aim: 0, steady };
    if (mode === 'dreidel-battle') { base.aim = r2((r() - 0.5) * 0.8); base.power = r2(0.55 + r() * 0.4); }
    if (mode === 'dreidel-longest') { base.power = r2(0.7 + r() * 0.25); base.steady = r2(0.75 + r() * 0.25); }
    if (mode === 'dreidel-bowling') { base.power = r2(clamp01(powerForReach(dr, 3.6, 1, LANE.surface) + (r() - 0.3) * 0.15)); base.aim = r2((r() - 0.5) * 0.14); }
    if (mode === 'dreidel-distance') { base.power = r2(0.82 + r() * 0.16); base.steady = r2(0.75 + r() * 0.25); base.aim = r2((r() - 0.5) * 0.1); }
    if (mode === 'dreidel-target') {
      const t = targetSetup(state.seed, round), dx = t.tx - TARGET_START.x, dy = t.ty - TARGET_START.y;
      const want = Math.hypot(dx, dy), err = (r() - 0.5) * 0.22;
      base.power = r2(clamp01(powerForReach(dr, want, 1, 1) + err * 0.3)); base.aim = r2(clamp(Math.atan2(dx, dy) / 0.61 + err, -1, 1)); base.steady = r2(0.55 + r() * 0.35);
    }
    if (mode === 'dreidel-letter') {
      const setup = letterSetup(state.seed, round);
      let tapMs = 1500;
      for (; tapMs < 12000; tapMs += 10) { const at = letterAt(setup, tapMs, dr); if (at.face === setup.letter && Math.abs(at.offset) < 6) break; }
      const slack = 45 / (setup.omega * letterRate(dr).k) * 1000, wobble = (r() - 0.5) * 2 * slack * 0.9;
      base.tapMs = Math.round(clamp(tapMs + wobble, 0, 20000));
    }
    if (mode === 'dreidel-gelt') {
      const setup = geltSetup(state.seed, round);
      base.power = r2(0.55 + r() * 0.25); base.aim = 0; base.steady = r2(0.6 + r() * 0.3);
      const s = geltStart(setup, base, dr); let steer = '';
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

  // ── Picks: which dreidel each boy plays (regular games: one; the Championship: three). ────────────────────────
  function cleanPicks(value, count) {
    const list = asList(value).map(String);
    return list.length === count && list.every(validDreidel) ? list : null;
  }
  // The computer picks like a boy would: some variety, seeded so it is the same on every screen.
  function botPicks(seed, id, count) {
    const r = rng(mix(seed, 'botpick', id)), out = [];
    for (let i = 0; i < count; i += 1) out.push(DREIDEL_IDS[Math.floor(r() * DREIDEL_IDS.length)]);
    return out;
  }
  function picksFor(mode, seed, ids, botIds, given) {
    const count = mode === CHAMP_KEY ? 3 : 1, out = {};
    (ids || []).forEach(id => {
      const ok = cleanPicks(given && given[id], count);
      out[id] = ok || ((botIds || []).includes(id) ? botPicks(seed, id, count) : new Array(count).fill(DEFAULT_DREIDEL));
    });
    return out;
  }
  // Called in a lobby: a boy chooses his dreidel(s). Returns the cleaned list.
  function setPick(mode, state, id, list) {
    const count = mode === CHAMP_KEY ? 3 : 1, ok = cleanPicks(list, count);
    if (!ok) throw new Error(count === 1 ? 'Choose one of the dreidels.' : 'Choose three dreidels (you may choose the same one more than once).');
    state.picks = state.picks || {}; state.picks[id] = ok;
    state.picked = state.picked || {}; state.picked[id] = true;      // he chose on purpose (not a default)
    return ok;
  }

  // ── Game state ────────────────────────────────────────────────────────────────────────────────────────────────
  function champSequence(seed) {
    const seq = [];
    for (let c = 0; seq.length < CHAMP_ROUNDS_MAX; c += 1) {
      const r = rng(mix(seed, 'champ', c)), list = CHAMP_MODES.slice();
      for (let i = list.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      seq.push(...list);
    }
    return seq.slice(0, CHAMP_ROUNDS_MAX);
  }
  function createState(mode, ids, seed, now, opts) {
    const info = MODES[mode];
    if (!info) throw new Error('Unknown Dreidel game.');
    const o = opts || {}, botIds = o.botIds || ids.filter(id => /^computer_/.test(id));
    const state = { mode, seed: Number(seed) || 1, rounds: info.rounds, round: 1, playersOrder: ids.slice(), turn: ids[0] || '', seat: 0,
      scores: {}, tie: {}, inputs: {}, last: null, lastSeq: 0, spinNo: 0, winner: null, draw: false, finished: false, moves: 0,
      roundEnds: 0, turnEnds: 0, gelt: {}, pot: 0 };
    ids.forEach(id => { state.scores[id] = 0; state.tie[id] = 0; });
    state.picks = picksFor(mode, state.seed, ids, botIds, o.picks);
    if (mode === CHAMP_KEY) {
      const seq = champSequence(state.seed);
      state.champ = { seq, idx: 0, alive: {}, outRound: {} };
      ids.forEach(id => { state.champ.alive[id] = [true, true, true]; state.champ.outRound[id] = 0; state.scores[id] = 3; });
      state.roundEnds = (now || 0) + MODES[seq[0]].turnMs + 4000;
      return state;
    }
    state.dreidels = Object.fromEntries(ids.map(id => [id, state.picks[id][0]]));
    if (mode === 'dreidel-classic') {
      ids.forEach(id => { state.gelt[id] = 10; state.scores[id] = 10; });
      anteAll(state, ids);
      state.turnEnds = (now || 0) + info.turnMs;
    } else state.roundEnds = (now || 0) + info.turnMs + 4000;
    return state;
  }
  function hydrate(state) {
    state.playersOrder = asList(state.playersOrder);
    state.scores ||= {}; state.tie ||= {}; state.inputs ||= {}; state.gelt ||= {}; state.pot = Number(state.pot) || 0; state.picks ||= {}; state.picked ||= {}; state.dreidels ||= {};
    Object.keys(state.picks).forEach(id => { state.picks[id] = asList(state.picks[id]); });
    if (state.last && state.last.order) state.last.order = asList(state.last.order);
    if (state.champ) {
      state.champ.seq = asList(state.champ.seq); state.champ.alive ||= {}; state.champ.outRound ||= {};
      Object.keys(state.champ.alive).forEach(id => { const a = asList(state.champ.alive[id]); state.champ.alive[id] = [a[0] !== false, a[1] !== false, a[2] !== false]; });
    }
    return state;
  }
  function anteAll(state, ids) {
    ids.forEach(id => { if ((state.gelt[id] || 0) > 0) { state.gelt[id] -= 1; state.pot += 1; state.scores[id] = state.gelt[id]; } });
  }
  function finish(state) {
    state.finished = true; state.draw = false;
    const order = state.playersOrder.filter(Boolean);
    const rows = order.map((id, i) => ({ id, i, v: (state.scores[id] || 0) * 1e6 + (state.tie[id] || 0) }));
    rows.sort((a, b) => b.v - a.v || a.i - b.i);
    state.winner = rows.length ? rows[0].id : null;
    state.turn = '';
  }

  // Classic: the dreidel's balance and the spin the boy gives it decide how many faces he gets to see.
  function classicSpin(state, playerId, input, ids, now) {
    const info = MODES[state.mode], dr = dreidelOf(state.dreidels[playerId]);
    const balance = 1 - clamp(dr.e / 0.003, 0, 1);
    const control = clamp01(0.45 * input.power + 0.35 * input.steady + 0.2 * balance);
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
    state.last = { kind: 'spin', seq: state.lastSeq, by: playerId, power: input.power, steady: input.steady, k, cands: cands.join(','), letter, delta, pot: state.pot, round: state.round, dreidel: dr.id };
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
      if (seat >= order.length) { seat = 0; state.round += 1; if (state.round > state.rounds) { finish(state); return; } }
      if (ids.includes(order[seat])) { state.seat = seat; state.turn = order[seat]; state.turnEnds = now + MODES[state.mode].turnMs; return; }
    }
    finish(state);
  }

  function resolveSimultaneous(state, ids, botIds, now, missingOk) {
    const info = MODES[state.mode], round = state.round;
    const order = state.playersOrder.filter(id => ids.includes(id));
    const entries = order.map(id => {
      let input = state.inputs[id];
      if (botIds.includes(id)) input = botInput(state.mode, state, id, round);
      else if (!input || input.none) input = null;
      return { id, input, dr: dreidelOf(state.dreidels[id]) };
    });
    if (!missingOk && entries.some(e => !e.input && !botIds.includes(e.id))) return false;
    const outcome = RESOLVERS[state.mode](state.seed, round, entries);
    for (const e of entries) {
      const res = outcome.results[e.id];
      state.scores[e.id] = (state.scores[e.id] || 0) + (res.points || 0);
      state.tie[e.id] = r3((state.tie[e.id] || 0) + (res.tie || 0));
    }
    state.lastSeq += 1; state.moves += 1;
    state.last = { kind: 'round', round, mode: state.mode, order: order.slice(), results: outcome.results };
    if (outcome.hits !== undefined) { state.last.hits = outcome.hits; state.last.end = outcome.end; }
    state.inputs = {};
    state.round += 1;
    if (state.round > state.rounds) finish(state);
    else state.roundEnds = now + info.animMs + info.turnMs;
    return true;
  }
  function humansReady(state, ids, botIds) {
    return ids.filter(id => !botIds.includes(id)).every(id => state.inputs[id]);
  }

  // ── The Championship ─────────────────────────────────────────────────────────────────────────────────────────
  // Every boy brings three dreidels. Each round is one mode; every boy still in plays one of his remaining dreidels. The dreidels that finish
  // last (the bottom half of the field, at least one) are out. A boy with no dreidel left is out. The last boy with a dreidel wins.
  const champRoundMode = state => state.champ.seq[Math.min(state.champ.idx, state.champ.seq.length - 1)];
  const champAliveSlots = (state, id) => (state.champ.alive[id] || []).map((a, i) => (a ? i : -1)).filter(i => i >= 0);
  const champBoys = (state, ids) => state.playersOrder.filter(id => ids.includes(id) && champAliveSlots(state, id).length > 0);
  const champHumansReady = (state, ids, botIds) => champBoys(state, ids).filter(id => !botIds.includes(id)).every(id => state.inputs[id]);
  function champBotSlot(state, id, mode) {
    const slots = champAliveSlots(state, id);
    return slots.reduce((best, s) => (fitScore(state.picks[id][s], mode) > fitScore(state.picks[id][best], mode) ? s : best), slots[0]);
  }
  function champFinishIfDone(state, ids) {
    const boys = champBoys(state, ids);
    if (boys.length > 1 && state.champ.idx < CHAMP_ROUNDS_MAX) return false;
    state.finished = true; state.draw = false; state.turn = '';
    // The winner is the last boy with a dreidel; if the round limit came first, the boy with the most dreidels (then the order in the room).
    const rows = state.playersOrder.filter(id => ids.includes(id)).map((id, i) => ({ id, i, alive: champAliveSlots(state, id).length, out: state.champ.outRound[id] || 0 }));
    rows.sort((a, b) => b.alive - a.alive || b.out - a.out || a.i - b.i);
    state.winner = rows.length ? rows[0].id : null;
    return true;
  }
  function champResolve(state, ids, botIds, now, missingOk) {
    const mode = champRoundMode(state), round = state.champ.idx + 1, boys = champBoys(state, ids);
    const entries = boys.map(id => {
      let input = state.inputs[id], slot = 0;
      if (botIds.includes(id)) { slot = champBotSlot(state, id, mode); const dr0 = dreidelOf(state.picks[id][slot]); input = botInput(mode, state, id, round, dr0); }
      else if (!input || input.none) { input = null; slot = champAliveSlots(state, id)[0]; }
      else slot = input.slot;
      return { id, input, dr: dreidelOf(state.picks[id][slot]), slot };
    });
    if (!missingOk && entries.some(e => !e.input && !botIds.includes(e.id))) return false;
    const outcome = RESOLVERS[mode](state.seed, round, entries);
    // Rank this round's boys; the worst finishers lose the dreidel they played.
    const ranked = entries.map((e, i) => ({ e, i, p: outcome.results[e.id].points || 0, t: outcome.results[e.id].tie || 0 }))
      .sort((a, b) => b.p - a.p || b.t - a.t || a.i - b.i);
    const losers = Math.max(1, Math.floor(entries.length / 2));
    const out = ranked.slice(entries.length - losers).map(x => ({ id: x.e.id, slot: x.e.slot, dreidel: x.e.dr.id }));
    out.forEach(o => { state.champ.alive[o.id][o.slot] = false; });
    // Each result says which of the boy's dreidels played; the elimination list sits on the round record (`eliminated`).
    entries.forEach(e => { outcome.results[e.id].slot = e.slot; });
    state.champ.idx += 1;
    boys.forEach(id => {
      const left = champAliveSlots(state, id).length;
      state.scores[id] = left; state.tie[id] = r3((state.tie[id] || 0) + (outcome.results[id].tie || 0));
      if (left === 0 && !state.champ.outRound[id]) state.champ.outRound[id] = round;
    });
    state.lastSeq += 1; state.moves += 1; state.inputs = {};
    state.last = { kind: 'round', round, mode, order: boys.slice(), results: outcome.results, eliminated: out, champ: true };
    if (outcome.hits !== undefined) { state.last.hits = outcome.hits; state.last.end = outcome.end; }
    state.round = state.champ.idx + 1;
    if (!champFinishIfDone(state, ids)) state.roundEnds = now + MODES[mode].animMs + MODES[champRoundMode(state)].turnMs;
    return true;
  }
  // A boy who left is out: all his dreidels.
  function champDropAbsent(state, ids) {
    const gone = Object.keys(state.champ.alive).filter(id => !ids.includes(id) && champAliveSlots(state, id).length);
    gone.forEach(id => { state.champ.alive[id] = [false, false, false]; state.scores[id] = 0; state.champ.outRound[id] = state.champ.idx; });
    return gone.length > 0;
  }

  // ctx: { ids: the boys (and computer) still in the game, botIds: the computer players, now: milliseconds }
  function applyMove(mode, state, playerId, move, ctx) {
    const info = MODES[mode];
    if (!info) throw new Error('Unknown Dreidel game.');
    const ids = ctx.ids, botIds = ctx.botIds || [], now = ctx.now;
    if (state.finished) throw new Error('This game has finished.');
    const type = move && move.type;
    if (mode === CHAMP_KEY) {
      hydrate(state); champDropAbsent(state, ids);
      if (type === 'timeout') {
        if (now < state.roundEnds) throw new Error('Give your classmates a few more seconds to spin.');
        champResolve(state, ids, botIds, now, true); return state;
      }
      if (type !== 'spin') throw new Error('Spin the dreidel!');
      const alive = champAliveSlots(state, playerId);
      if (!alive.length) throw new Error('You are out of the Championship. Watch the rest!');
      const input = sanitizeSpin(champRoundMode(state), move), slot = Math.round(Number(move.slot));
      if (!alive.includes(slot)) throw new Error('Choose one of your dreidels that is still in.');
      if (state.inputs[playerId]) throw new Error('You already spun this round. Wait for your classmates.');
      state.inputs[playerId] = { ...input, slot };
      if (champHumansReady(state, ids, botIds)) champResolve(state, ids, botIds, now, false);
      return state;
    }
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
    if (mode === CHAMP_KEY) {
      hydrate(state);
      const dropped = champDropAbsent(state, ids);
      if (champFinishIfDone(state, ids)) return true;
      if (champBoys(state, ids).some(id => !botIds.includes(id)) && champHumansReady(state, ids, botIds)) return champResolve(state, ids, botIds, now, false) || dropped;
      if (now >= state.roundEnds) return champResolve(state, ids, botIds, now, true);
      return dropped;
    }
    if (!info.simultaneous) {
      if (ids.includes(state.turn)) return false;
      advanceClassic(state, ids, now); return true;
    }
    if (humansReady(state, ids, botIds) && ids.some(id => !botIds.includes(id))) return resolveSimultaneous(state, ids, botIds, now, false);
    if (now >= state.roundEnds) return resolveSimultaneous(state, ids, botIds, now, true);
    return false;
  }
  function publicView(state) {
    const view = {
      mode: state.mode, seed: state.seed, turn: state.turn || '', round: state.round, rounds: state.rounds, turnEnds: state.turnEnds || 0, roundEnds: state.roundEnds || 0,
      submitted: Object.keys(state.inputs || {}), pot: state.pot || 0, gelt: Object.assign({}, state.gelt || {}), last: state.last || null,
      lastSeq: state.lastSeq || 0, recent: state.recent || null, scores: Object.assign({}, state.scores || {}), order: asList(state.playersOrder).slice(),
      picks: Object.fromEntries(Object.keys(state.picks || {}).map(id => [id, asList(state.picks[id]).slice()])), picked: Object.keys(state.picked || {}),
    };
    if (state.mode === CHAMP_KEY && state.champ) {
      const c = state.champ;
      view.champ = { seq: asList(c.seq).slice(), idx: c.idx, roundMode: champRoundMode(state), alive: Object.fromEntries(Object.keys(c.alive).map(id => [id, asList(c.alive[id]).slice()])),
        outRound: Object.assign({}, c.outRound) };
      view.roundMode = view.champ.roundMode;
    }
    return view;
  }

  return {
    LETTERS, LETTER_NAMES, LETTER_RANK, MODES, MODE_KEYS, CHAMP_KEY, CHAMP_MODES, CHAMP_ROUNDS_MAX, ARENA, LANE, DIST, TARGET_START, isDreidel, modeInfo, spinSeconds, strengthLabel, sanitizeSpin,
    DREIDELS, DREIDEL_IDS, DEFAULT_DREIDEL, dreidelOf, validDreidel, dreidelBars, computeBars, dreidelFacts, dreidelCard, dreidelCatalog, fitScore, PH,
    roundSetup, letterSetup, letterAt, letterRate, targetSetup, targetDistance, bowlingSetup, geltSetup, geltSeconds, geltStart, geltTick, geltRun,
    battleStarts, champSequence, setPick, picksFor, createState, hydrate, applyMove, botMove, botInput, skipAbsent, publicView, rng, mix, asList,
  };
});
