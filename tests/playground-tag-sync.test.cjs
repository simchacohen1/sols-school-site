'use strict';
// Regression for Playground Tag / Reverse Tag / Manhunt lag and missed tags (PR "smoother movement, fair tags"):
//  1. moving boys send their spot often (60 / 75 / 90 ms by room size), with speed, direction and send time;
//  2. other screens move a boy on from his last spot (at most 0.25 s ahead) and never draw him faster than he runs + 5.5,
//     so a slow, jittery connection makes him trail a little instead of hopping;
//  3. the catcher's screen claims a tag on its OWN node, and the caught boy's screen checks where he really was then;
//  4. the Internet dot in the game.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const js = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.html'), 'utf8');
function grab(name) {
  const m = new RegExp('function ' + name + '\\(').exec(js);
  assert.ok(m, name + ' exists');
  let i = js.indexOf('{', m.index), depth = 0, j = i;
  for (; j < js.length; j++) { if (js[j] === '{') depth++; else if (js[j] === '}') { depth--; if (!depth) break; } }
  return js.slice(m.index, j + 1);
}
function load(names, extra) {
  const ctx = Object.assign({ Math, Number, Infinity }, extra || {});
  vm.createContext(ctx);
  for (const n of names) vm.runInContext(grab(n), ctx);
  return ctx;
}

test('a moving boy sends his spot every 60 / 75 / 90 ms, never the old 140 ms', () => {
  const { sendGapMs } = load(['sendGapMs']);
  assert.equal(sendGapMs(2), 60); assert.equal(sendGapMs(4), 60);
  assert.equal(sendGapMs(5), 75); assert.equal(sendGapMs(8), 75);
  assert.equal(sendGapMs(9), 90); assert.equal(sendGapMs(12), 90);
  assert.doesNotMatch(js, /t - lastWrite > 140/, 'the old 140 ms send gap is back');
  assert.match(js, /vx: r2\(L\.vx\), vy: r2\(L\.vy\), st: Math\.round\(t\)/, 'spots carry speed, direction and send time');
});

test('other boys glide on from their last spot (0.25 s at most) and never move faster on screen than they run + 5.5', () => {
  const step = grab('step');
  assert.match(js, /var SEND_MIN_MS = 35, PREDICT_S = 0\.25, DRAW_CATCHUP = 5\.5;/);
  assert.match(step, /Math\.min\(PREDICT_S, Math\.max\(0, \(t - p\.st\) \/ 1000\)\)/, 'look-ahead from the send time, capped');
  assert.match(step, /p\.rx \+= p\.vx \* dt; p\.ry \+= p\.vy \* dt;/, 'keeps gliding at his speed between spots');
  assert.match(step, /cap = \(Math\.hypot\(p\.vx, p\.vy\) \+ DRAW_CATCHUP\) \* dt/, 'on-screen speed limit (no hops after a late turn)');
  assert.match(step, /if \(d > cap\) \{ p\.rx = ox \+ mx \/ d \* cap; p\.ry = oy \+ my \/ d \* cap; \}/);
  // A longer look-ahead was measured on staging and made hops worse: keep it out.
  assert.doesNotMatch(js, /predictAheadS|easeRate/);
});

test('the speed limit turns a late correction into a short glide', () => {
  // The same limit as step(), on one frame: he should be at 10, the screen still shows 6 (a turn reached it late).
  const limit = (ox, rx, v, dt) => { const d = Math.abs(rx - ox), cap = (v + 5.5) * dt; return d > cap ? ox + Math.sign(rx - ox) * cap : rx; };
  const frame = 1 / 60;
  let x = 6; const target = 10, speeds = [];
  for (let i = 0; i < 60 && Math.abs(target - x) > 0.01; i++) { const nx = limit(x, x + (target - x) * (1 - Math.exp(-14 * frame)), 0, frame); speeds.push(Math.abs(nx - x) / frame); x = nx; }
  assert.ok(Math.max(...speeds) <= 5.5 + 1e-9, 'never faster than the catch-up allowance when he stands still');
  assert.ok(Math.abs(target - x) < 0.05, 'and he still gets there within a second');
});

test('the catcher claims a tag on his own node only', () => {
  const src = grab('sendClaims');
  assert.match(src, /u\['cl\/' \+ p\.id\] = \{ r: L\.round, at: Math\.round\(t\), x: r2\(L\.x\), y: r2\(L\.y\) \}/);
  assert.match(src, /put\(ident\(u\)\)/, 'claims go through put() (his own node) and carry his name');
  assert.match(src, /HANDOFF\.tag\.safeMs/, 'IT cannot claim during his safe time');
  assert.match(src, /HANDOFF\.tag\.backMs/, 'no claim on the boy who just gave IT away');
  assert.match(grab('put'), /var ref = ownRef/);
});

test('the caught boy accepts a claim only if he really was that close then (2.0, up to 2.5 when late)', () => {
  const L = { hist: [[1000, 10, 10], [1100, 11, 10], [1200, 12, 10], [1300, 13, 10]] };
  const ctx = load(['nearestAt'], { L, dist: (a, b, c, d) => Math.hypot(a - c, b - d) });
  assert.equal(ctx.nearestAt(1100, 11, 10), 0);
  assert.equal(ctx.nearestAt(1150, 14, 10), 1);          // +-250 ms window: closest he came in that time
  assert.equal(ctx.nearestAt(5000, 13, 12), 2);          // nothing in the window: the nearest moment in time
  const take = grab('takeClaim');
  assert.match(take, /Math\.min\(CLAIM_MAX, CLAIM_DIST \+ SPEED \* 0\.25 \* Math\.max\(0, age \/ 1000 - 0\.15\)\)/);
  assert.match(js, /CLAIM_DIST = 2\.0, CLAIM_MAX = 2\.5/);
  assert.match(take, /HANDOFF\.tag\.backMs/, 'back-off time still applies');
  assert.match(take, /becomeIt\(t, p\.id\)/);
  assert.match(take, /caughtBy\(p, t\)/, 'Manhunt catches use the same check');
});

test('the game shows his own Internet dot', () => {
  assert.match(html, /id="pgNet"[^>]*class="pg-chip pg-net"|class="pg-chip pg-net"[^>]*id="pgNet"/);
  const draw = grab('drawNet');
  assert.match(draw, /good: 'Internet: good', slow: 'Internet: slow', bad: 'Internet: very slow', off: 'Internet: offline'/);
  assert.match(grab('hud'), /drawNet\(t\)/);
});

test('test-only slow-connection settings need ?pgdebug=1', () => {
  assert.match(js, /var DEBUG = params\.get\('pgdebug'\) === '1';/);
  assert.match(js, /var SIM_LAG = DEBUG \?/);
  assert.match(js, /var SIM_JIT = DEBUG \?/);
  assert.match(js, /if \(DEBUG\) \{\s*window\.__pgDebug/);
});
