'use strict';
// Regression: a Chayus save that times out (slow school network, stuck connection) is retried quietly and never
// counts time or pays a point twice. Live logs on 2026-12-08 showed the server answering in under a second, so the
// "signal timed out" warning came from the browser giving up after ONE 15 second try with no retry.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../backend/functions/chayus-points-core.cjs');

const pointsSrc = fs.readFileSync(path.join(__dirname, '..', 'chayus-meter', 'points.js'), 'utf8');
const panelSrc = fs.readFileSync(path.join(__dirname, '..', 'chayus-meter', 'panel.js'), 'utf8');

// Loads the real points.js in a fake browser. `fetchImpl(url, init)` plays the network.
function loadPoints(fetchImpl, tuning = { attemptMs: 40, delaysMs: [5, 5], attempts: 3 }) {
  const user = { getIdToken: async () => 'token' };
  const window = {
    __CHAYUS_POINTS_TUNING: tuning,
    B3_FIREBASE_CONFIG: { projectId: 'b3-games' },
    firebase: { apps: [{ options: { projectId: 'b3-games' } }], auth: () => ({ currentUser: user }) }
  };
  const ctx = { window, document: {}, fetch: fetchImpl, location: {}, URL, AbortController, setTimeout, clearTimeout, console, Promise };
  vm.runInNewContext(pointsSrc, ctx);
  return window.ChayusPoints;
}
const hangUntilAborted = (url, init) => new Promise((_, reject) => {
  init.signal.addEventListener('abort', () => reject(new Error('signal timed out')));
});
const okResponse = body => ({ ok: true, status: 200, json: async () => body });

test('a save that times out is retried and then succeeds, with no warning result', async () => {
  let calls = 0;
  const points = loadPoints((url, init) => ++calls < 3 ? hangUntilAborted(url, init) : Promise.resolve(okResponse({ ok: true, countedSeconds: 60 })));
  const result = await points.report(60);
  assert.equal(result.ok, true);
  assert.equal(calls, 3);
});

test('every retry sends the same running total, never an add-on', async () => {
  const bodies = [];
  let calls = 0;
  const points = loadPoints((url, init) => { bodies.push(init.body); return ++calls < 2 ? hangUntilAborted(url, init) : Promise.resolve(okResponse({ ok: true })); });
  await points.report(123.4);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  assert.deepEqual(JSON.parse(bodies[0]), { action: 'chayus-report', countedSeconds: 123.4 });
});

test('after all tries fail the result is marked transient (a slow connection, not a refusal)', async () => {
  const points = loadPoints(hangUntilAborted);
  const result = await points.report(30);
  assert.equal(result.ok, false);
  assert.equal(result.transient, true);
  assert.doesNotMatch(result.error, /signal timed out/);
});

test('a refused login (401) or other 4xx is NOT retried', async () => {
  let calls = 0;
  const points = loadPoints(async () => { calls++; return { ok: false, status: 401, json: async () => ({ error: 'no' }) }; });
  const result = await points.report(30);
  assert.equal(result.needsSignIn, true);
  assert.equal(calls, 1);
});

test('a server 503 is retried', async () => {
  let calls = 0;
  const points = loadPoints(async () => ++calls < 2 ? { ok: false, status: 503, json: async () => ({}) } : okResponse({ ok: true }));
  assert.equal((await points.report(30)).ok, true);
  assert.equal(calls, 2);
});

test('the server counts a retried report once: the same total twice adds nothing and pays nothing twice', async () => {
  const data = {};
  const store = {
    get: async p => (p in data ? JSON.parse(JSON.stringify(data[p])) : null),
    tx: async (p, fn) => { const next = fn(p in data ? JSON.parse(JSON.stringify(data[p])) : null); data[p] = next; return { committed: true }; }
  };
  const paid = [];
  const award = async ({ requestId }) => { const dup = paid.includes(requestId); if (!dup) paid.push(requestId); return { ok: true, newlyAwarded: !dup }; };
  const t0 = Date.parse('2026-12-08T14:00:00Z');
  const first = await core.report({ store, award, studentId: 'kid', reportedSeconds: 70, nowMs: t0 });
  const retry = await core.report({ store, award, studentId: 'kid', reportedSeconds: 70, nowMs: t0 + 12000 });
  assert.equal(first.countedSeconds, 70);
  assert.equal(retry.countedSeconds, 70);
  assert.equal(retry.acceptedGainSeconds, 0);
  assert.deepEqual(paid, ['chayus_kid_2026-12-08_L1']);
});

test('the panel shows the warning only after repeated failures, retries soon, and sends a stop that arrives mid-save', () => {
  assert.match(panelSrc, /WARN_AFTER_FAILURES/);
  assert.match(panelSrc, /scheduleRetry/);
  assert.match(panelSrc, /if \(reporting\) \{ dirty = true; return; \}/);
  assert.match(panelSrc, /addEventListener\('online'/);
  assert.match(panelSrc, /NOT being saved/); // a real, lasting failure is still never silent
});

test('points.js no longer gives up after one 15 second try', () => {
  assert.doesNotMatch(pointsSrc, /AbortSignal\.timeout\(15000\)/);
  assert.match(pointsSrc, /attempts: 3/);
});
