'use strict';
// Exact check (8 Dec 2026): the Chayus time a boy has saved must never be MORE than the real time his meter was on.
// A staging run showed 129 s saved "after a 120 s run". The 120 s was measured from the first save, not from when the
// meter was switched on, so it was a measuring slip; these tests pin the real rule so nothing can ever count a second
// twice: not loud voices, not slow or bursty timers, not retried or repeated saves.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMeter } = require('../chayus-meter/core.js');
const points = require('../backend/functions/chayus-points-core.cjs');

function memoryStore() {
  const data = {};
  return {
    data,
    get: async p => (p in data ? JSON.parse(JSON.stringify(data[p])) : null),
    tx: async (p, fn) => { const next = fn(p in data ? JSON.parse(JSON.stringify(data[p])) : null); if (next !== undefined) data[p] = next; return { committed: true }; }
  };
}
const noPay = async () => ({ ok: true, newlyAwarded: false });

for (const level of [0.012, 0.04, 0.2, 0.9]) {
  test(`a voice at level ${level} counts at most the real time the meter was on (never more)`, () => {
    const m = createMeter({ calibrationMs: 0 });
    m.start(0);
    let t = 0;
    for (; t <= 600000; t += 200) m.sample((t / 200) % 6 === 0 ? 0.002 : level, t);
    assert.ok(m.snapshot().countedSeconds <= t / 1000, `counted ${m.snapshot().countedSeconds} of ${t / 1000} real seconds`);
  });
}

test('slow, bursty and duplicated timer ticks never add time: the count is capped by the real clock', () => {
  const m = createMeter({ calibrationMs: 0 });
  m.start(0);
  let t = 0;
  // Ticks arrive at odd gaps (a busy computer), twice at the same instant, and with one long freeze.
  const gaps = [50, 50, 0, 200, 0, 700, 2000, 30, 30, 0, 5000, 200, 200];
  for (let i = 0; i < 4000; i++) {
    t += gaps[i % gaps.length];
    m.sample(0.3, t);
    m.sample(0.3, t); // the same tick delivered twice
  }
  assert.ok(m.snapshot().countedSeconds <= t / 1000, `counted ${m.snapshot().countedSeconds} of ${t / 1000} real seconds`);
});

test('pausing and restarting the meter never counts the paused time', () => {
  const m = createMeter({ calibrationMs: 0 });
  m.start(0);
  let t = 0;
  for (; t <= 10000; t += 200) m.sample(0.2, t);
  m.pause(t);
  m.start(t + 300000);
  let on = 10000;
  for (let u = t + 300000; u <= t + 300000 + 10000; u += 200) { m.sample(0.2, u); on += 200; }
  assert.ok(m.snapshot().countedSeconds <= on / 1000 + 0.3, `counted ${m.snapshot().countedSeconds} of ${on / 1000} seconds on`);
});

test('the day total saved on the server is never more than what the meter reported, however often a save is retried', async () => {
  const store = memoryStore();
  const t0 = Date.parse('2026-12-08T14:00:00Z');
  // The meter's honest running total grows by one second per second; each report is sent 1 to 4 times (retries).
  let reported = 0, now = t0;
  for (let i = 0; i < 60; i++) {
    now += 30000; reported += 30;
    for (let attempt = 0; attempt < 1 + (i % 4); attempt++) {
      await points.report({ store, award: noPay, studentId: 'kid', reportedSeconds: reported, nowMs: now + attempt * 10000 });
    }
    const saved = store.data['studentRewards/chayusDaily/kid/2026-12-08'].countedSeconds;
    assert.ok(saved <= reported + 0.05, `saved ${saved} but the meter reported ${reported}`);
    assert.ok(saved <= (now - t0) / 1000 + 90, `saved ${saved} is more than real time ${(now - t0) / 1000}`); // 90 = first-report allowance
  }
});

test('a lower or repeated report never raises the saved total', async () => {
  const store = memoryStore();
  const t0 = Date.parse('2026-12-08T14:00:00Z');
  await points.report({ store, award: noPay, studentId: 'kid', reportedSeconds: 50, nowMs: t0 });
  for (const claim of [50, 50, 49, 10, 0, 50]) {
    const r = await points.report({ store, award: noPay, studentId: 'kid', reportedSeconds: claim, nowMs: t0 + 5000 });
    assert.equal(r.countedSeconds, 50);
  }
});
