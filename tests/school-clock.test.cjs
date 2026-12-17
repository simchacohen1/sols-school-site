'use strict';
// Monday 14 Dec 2026 (ET): tools stayed "Closed right now" for boys after the teacher opened them. Opening and closing used the
// clock of the boy's own computer. It must use the real New York school time, from the server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClock } = require('../school-clock.js');
const policy = require('../arcade-open-policy.js');
const day = require('../class-day.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const HOUR = 3600000, REAL = Date.parse('2026-12-14T15:30:00Z'); // Monday 10:30 am in New York

// A computer whose clock is wrong by `wrong` ms; time moves with tick(ms).
function computer(wrong, opts = {}) {
  let t = 0, skew = wrong; const timers = [], changes = [];
  const env = { date: () => REAL + t + skew, perf: () => t, later: (fn, ms) => timers.push([t + ms, fn]), changed: ms => changes.push(ms),
    ask: opts.ask || (async () => Math.floor((REAL + t) / 1000) * 1000) };
  const clock = createClock(env);
  return { clock, changes, tick: ms => { t += ms; }, setClock: ms => { skew = ms; }, real: () => REAL + t, runTimers: () => timers.splice(0).forEach(x => x[1]()) };
}
const near = (a, b) => assert.ok(Math.abs(a - b) <= 2000, `${a} is not near ${b}`);

test('a computer whose clock is hours or days wrong still gets the real time', async () => {
  for (const wrong of [0, 3 * HOUR, -5 * HOUR, 400 * 24 * HOUR]) {
    const c = computer(wrong); await c.clock.ready;
    near(c.clock.now(), c.real()); c.tick(20 * 60000); near(c.clock.now(), c.real());
  }
});

test('REGRESSION: a tool the teacher opened for 30 minutes is open for a boy whose clock is an hour ahead', async () => {
  const c = computer(HOUR); await c.clock.ready;
  const state = { itemAccess: { openUntil: { chazara: REAL + 30 * 60000 } } };
  assert.equal(policy.evaluate(state, 'chazara', REAL + HOUR).open, false, 'with his own clock it looked closed');
  assert.equal(policy.evaluate(state, 'chazara', c.clock.now()).open, true);
  c.tick(31 * 60000);
  assert.equal(policy.evaluate(state, 'chazara', c.clock.now()).open, false, 'and it ends on time');
});

test('the class schedule follows New York school time, not his clock', async () => {
  const c = computer(-6 * HOUR); await c.clock.ready;
  const s = { enabled: true, days: { mon: [{ start: '10:00', end: '11:00' }] } };
  assert.equal(day.isOpen({ classId: 'c1', access: {}, schedule: s }, c.clock.now()), day.isOpen({ classId: 'c1', access: {}, schedule: s }, REAL));
});

test('changing the computer clock while the page is open changes nothing', async () => {
  const c = computer(0); await c.clock.ready;
  c.tick(60000); c.setClock(-3 * HOUR); near(c.clock.now(), c.real());
  await c.clock.sync(); c.tick(60000); near(c.clock.now(), c.real());
  assert.equal(c.changes.length, 0);
});

test('an answer that comes a minute late (the computer slept) does not move the time', async () => {
  const c = computer(HOUR); await c.clock.ready;
  const late = c.clock.sync(); c.tick(60000); assert.equal(await late, false); near(c.clock.now(), c.real());
});

test('no answer from the server: his own clock is used, and it asks again', async () => {
  let ok = false;
  const c = computer(HOUR, { ask: async () => { if (!ok) throw new Error('offline'); return REAL; } });
  c.runTimers(); await c.clock.ready;
  near(c.clock.now(), c.real() + HOUR);
  ok = true; await new Promise(r => setImmediate(r)); c.runTimers(); await new Promise(r => setImmediate(r)); await c.clock.sync();
  near(c.clock.now(), c.real()); assert.equal(c.changes.length, 1, 'open pages are told once');
});

test('no open or closed decision uses the computer clock any more', () => {
  const gate = read('game-gate.js');
  assert.match(gate, /schoolClockReady\(\)\.then\(async function \(\)/, 'the first decision waits for the school time');
  for (const bad of [/(evaluateFor|anyGameOpen|timeLeftSeconds|dayKey|allowedIds|status)\([^;\n]*Date\.now\(\)/, /openUntil\) ?> ?Date\.now\(\)/, /formatToParts\(new Date\(\)\)/]) {
    for (const f of ['game-gate.js', 'student-lock.js', 'multiplayer/center.js', 'games-tools-settings.js', 'index.html', 'boys-panel-status.js', 'class-choice.js']) assert.doesNotMatch(read(f), bad, f);
  }
  assert.doesNotMatch(read('class-lock-bar.js'), /setHours/, 'rest of today ends at New York midnight');
  for (const f of ['index.html', 'teacher-home.html', 'games-tools-settings.html']) assert.match(read(f), /school-clock\.js\?v=/, f);
});
