'use strict';
// The worlds of the Playground Games (Playground, Space, Desert, Underwater, City):
//  1. the original playground map is exactly what it was before the worlds came;
//  2. every world is a fair map at every size: nothing closed off, nobody starts inside something, enough to hide behind and in;
//  3. every screen builds the same map from the room (m/map + m/world), and an unknown world is the playground;
//  4. only the host picks, only between rounds, and the world never touches speeds or tag rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const worlds = require('../multiplayer/playground-worlds.js');
const js = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.js'), 'utf8').replace(/\r\n/g, '\n');
const html = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.html'), 'utf8');
function grab(name) {
  const m = new RegExp('function ' + name + '\\(').exec(js);
  assert.ok(m, name + ' exists');
  let i = js.indexOf('{', m.index), depth = 0, j = i;
  for (; j < js.length; j++) { if (js[j] === '{') depth++; else if (js[j] === '}') { depth--; if (!depth) break; } }
  return js.slice(m.index, j + 1);
}
// The page's own map builder, spawn points and collisions, run here.
function builder() {
  const code = 'var BASE_W = 54, BASE_H = 36, W = 54, H = 36, SC = 1, PR = 0.45;\n' + js.slice(js.indexOf('var WORLDS = window'), js.indexOf('  buildWorld(1);')) + '\n' + grab('resolve') + '\n' + grab('spawnPoint')
    + '\nreturn { buildWorld, resolve, spawnPoint, startSpot, get W() { return W; }, get H() { return H; }, get SOLIDS() { return SOLIDS; }, get BUSHES() { return BUSHES; }, get OBJECTS() { return OBJECTS; }, get SAND() { return SAND; }, get PAINT() { return PAINT; } };';
  return new Function('window', code)({ B3PlaygroundWorlds: worlds }); // the page's own code from this repo, not outside input
}
const SIZES = [1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.1, 2.2, 2.3, 2.4, 2.5]; // 2 to 12 boys (mapScaleFor)

test('the original playground is exactly the same map as before', () => {
  const c = builder();
  const before = { 1: '266f411178f9f16f', 1.5: '27b4267d4a75a355', 1.6: 'af81457f4ee29447', 2: 'fd6c4467e54f10c6', 2.5: 'd94354290646f3cd' };
  for (const [size, want] of Object.entries(before)) {
    c.buildWorld(Number(size), 'playground');
    const s = JSON.stringify({ W: c.W, H: c.H, S: c.SOLIDS, B: c.BUSHES.map(o => [o.x, o.y, o.r]), D: [c.SAND.x, c.SAND.y, c.SAND.w, c.SAND.d], O: c.OBJECTS.map(o => [o.k, o.x, o.y]) });
    assert.equal(crypto.createHash('sha256').update(s).digest('hex').slice(0, 16), want, 'map changed at size ' + size);
  }
});

test('there are five worlds, each with its own ground, sky, fence and things', () => {
  assert.deepEqual(worlds.list.map(w => w.id), ['playground', 'space', 'desert', 'underwater', 'city']);
  const own = worlds.list.filter(w => w.id !== 'playground');
  assert.equal(new Set(worlds.list.map(w => w.floor)).size, 5);
  for (const w of own) {
    assert.equal(typeof w.paint, 'function'); assert.equal(typeof w.horizon, 'function'); assert.equal(w.sky.length, 2);
    for (const o of [...w.objects, ...w.extras.map(e => e[0])]) assert.ok(o.slow || o.k === 'fence' || typeof w.draw[o.k] === 'function', w.id + ' has no picture for ' + o.k);
    assert.ok(Object.keys(w.draw).length >= 8, w.id + ' has its own obstacles');
  }
});

for (const w of worlds.list) test(`${w.name}: a fair map for 2 to 12 boys`, () => {
  const c = builder();
  for (const size of SIZES) {
    c.buildWorld(size, w.id);
    const at = `${w.id} at ${size}`;
    const sight = c.SOLIDS.filter(s => s.los).length, area = size * size;
    assert.ok(c.BUSHES.length >= 12 * area && c.BUSHES.length <= 17 * area, `${at}: ${c.BUSHES.length} hiding spots`);
    assert.ok(sight >= 14 * area, `${at}: ${sight} things to hide behind`);
    assert.ok(c.SAND, at + ': one slow patch');
    // Walk the whole map on a fine grid: every free spot must be reachable from every other one.
    const G = 0.35, nx = Math.floor(c.W / G), ny = Math.floor(c.H / G), free = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = i * G, y = j * G, r = c.resolve(x, y); free[j * nx + i] = Math.abs(r.x - x) + Math.abs(r.y - y) < 1e-9 ? 1 : 0; }
    const cell = p => Math.round(p.y / G) * nx + Math.round(p.x / G);
    const near = p => { const k = cell(p); for (const d of [0, 1, -1, nx, -nx, nx + 1, nx - 1, -nx + 1, -nx - 1]) if (free[k + d]) return k + d; return -1; };
    const total = free.reduce((a, b) => a + b, 0), start = near(c.spawnPoint(0, 12)), seen = new Uint8Array(nx * ny), q = [start];
    assert.ok(start >= 0, at + ': start spot is free'); seen[start] = 1; let n = 0;
    while (q.length) { const k = q.pop(); n++; for (const d of [1, -1, nx, -nx]) if (free[k + d] && !seen[k + d]) { seen[k + d] = 1; q.push(k + d); } }
    assert.ok(n >= total * 0.998, `${at}: ${total - n} of ${total} free spots are closed off`);
    for (let i = 0; i < 12; i++) {
      const p = c.spawnPoint(i, 12), r = c.resolve(p.x, p.y);
      assert.ok(Math.hypot(r.x - p.x, r.y - p.y) < 1e-6, `${at}: start spot ${i} is inside something`);
      assert.ok(seen[near(p)], `${at}: start spot ${i} is closed off`);
    }
    for (const b of c.BUSHES) assert.ok(c.SOLIDS.every(s => s.c ? Math.hypot(s.x - b.x, s.y - b.y) > s.r + 0.3 : Math.abs(s.x - b.x) > s.w / 2 || Math.abs(s.y - b.y) > s.d / 2), `${at}: hiding spot at ${b.x},${b.y} is inside something`);
  }
});

test('new worlds: no boy starts pressed against something, for 2 to 12 boys', () => {
  const c = builder();
  for (const w of worlds.list.filter(x => x.id !== 'playground')) for (let n = 2; n <= 12; n++) {
    c.buildWorld(Math.min(2.5, 1.5 + (n - 2) / 10), w.id);
    for (let i = 0; i < n; i++) { const s = c.startSpot(i, n), p = c.spawnPoint(i, n); assert.ok(Math.hypot(p.x - s.x, p.y - s.y) < 1e-6, `${w.id}, ${n} boys: start spot ${i} is on something`); }
  }
});

test('City: no tree, hedge or building stands on a street, at any size', () => {
  const c = builder(), city = worlds.get('city'), half = 2.3; // the street itself, as painted
  for (const size of SIZES) {
    c.buildWorld(size, 'city');
    for (const o of c.OBJECTS) {
      if (['car', 'bus', 'fence'].includes(o.k)) continue;
      const w = o.w ? o.w / 2 : o.r, d = o.d ? o.d / 2 : o.r, at = `${o.k} at ${o.x.toFixed(1)},${o.y.toFixed(1)} (size ${size})`;
      for (const r of [4, 32]) assert.ok(o.y + d <= r * size - half || o.y - d >= r * size + half, at + ' is on a street');
      assert.ok(Math.abs(o.x - 27 * size) - w >= half || o.y - d > 17 * size || o.y + d < 4 * size, at + ' is on the middle street');
      if (o.k === 'streettree' || o.k === 'hedge') assert.ok(!city.keepOff(o, o.x, o.y, size), at + ' has its picture over a street');
    }
  }
});

test('every screen builds the identical map, and an unknown world is the playground', () => {
  const a = builder(), b = builder();
  for (const w of worlds.list) { a.buildWorld(1.7, w.id); b.buildWorld(2.5, 'city'); b.buildWorld(1.7, w.id); assert.equal(JSON.stringify([a.OBJECTS, a.PAINT]), JSON.stringify([b.OBJECTS, b.PAINT])); }
  for (const id of [undefined, null, '', 'moon', 'constructor', '__proto__']) assert.equal(worlds.get(id).id, 'playground');
});

test('the world is saved in the room by the host only, between rounds, and starts every round', () => {
  assert.match(grab('changeRoomWorld'), /hostId !== me\.id \|\| S !== 'lobby'/);
  assert.match(grab('createRoom'), /world: pickedWorld/);
  assert.match(grab('hostStart'), /'m\/world': WORLDS\.get\(M\.world\)\.id/);
  assert.match(grab('beginRound'), /buildWorld\(M\.map \|\| 1, M\.world\)/);
  assert.match(html, /playground-worlds\.js\?v=[^"]+"><\/script>\s*<script defer src="playground\.js/, 'the worlds load before the game');
});

test('a world never changes speeds or tag rules', () => {
  for (const fn of ['step', 'tagRules', 'manhuntRules', 'sendClaims', 'takeClaim', 'canSee', 'finishRound']) assert.doesNotMatch(grab(fn), /WORLD/, fn + ' must not depend on the world');
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground-worlds.js'), 'utf8'), /SPEED|TAG_DIST|firebase/);
});
