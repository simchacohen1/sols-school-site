'use strict';
// Class-goal contributions can never take points without recording them, even if the server crashes partway.
// (2026-11-30: a Gimkit contribution threw "maxretry" after the points were taken and 428 points vanished.)
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const backend = fs.readFileSync('backend/functions/student-rewards-auto-award.js', 'utf8');
const stagingBackend = fs.readFileSync('backend/functions-staging/student-rewards-auto-award.js', 'utf8');
const core = require('../backend/functions/class-reward-charge-core.cjs');
const purchase = require('../backend/functions/rewards-purchase-core.cjs');

// A small in-memory Realtime Database: nested paths, get/set/update/transaction/push. Transactions first run on null
// (a cold cache), like the real SDK, then on the stored value.
function makeDb(initial, { roundThrows = false, roundCommitFalse = false } = {}) {
  const data = JSON.parse(JSON.stringify(initial));
  const parts = p => p.split('/').filter(Boolean);
  const read = p => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), data);
  const write = (p, v) => {
    const ks = parts(p); let o = data;
    for (const k of ks.slice(0, -1)) { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; }
    if (v === null || v === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
  };
  const snap = v => ({ val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))), exists: () => v != null });
  const db = {
    data, counts: { roundTx: 0 },
    ref: path => ({
      async get() { return snap(read(path)); },
      async set(v) { write(path, v); },
      async update(v) { for (const [k, x] of Object.entries(v)) write(path + '/' + k, x); },
      async transaction(fn) {
        if (/classRewardRounds\//.test(path)) {
          db.counts.roundTx++;
          if (roundThrows) throw new Error('maxretry');
          if (roundCommitFalse) return { committed: false, snapshot: snap(read(path)) };
        }
        const first = fn(null); if (first === undefined) return { committed: false, snapshot: snap(read(path)) };
        const cur = read(path);
        const next = fn(cur === undefined ? null : JSON.parse(JSON.stringify(cur)));
        if (next === undefined || next === null) return { committed: false, snapshot: snap(read(path)) };
        write(path, next); return { committed: true, snapshot: snap(read(path)) };
      },
      push() { const key = 'k' + Math.random().toString(36).slice(2); return { key, async set(v) { write(path + '/' + key, v); } }; }
    })
  };
  return db;
}
const store = db => ({ get: async p => (await db.ref(p).get()).val(), tx: (p, fn) => db.ref(p).transaction(fn), set: (p, v) => db.ref(p).set(v) });
const world = (balance = 100, opts) => makeDb({ studentRewards: { students: { child: { rewardBalance: balance, id: 'child' } }, classRewardCatalog: { prize: {} } } }, opts);

async function contribute(db, amount = 25, source = backend) {
  const goal = { available: true, modeVoting: false, remainingStudentCap: 1e9, remainingGoal: 1e9, studentCap: 1e9, goalPoints: 1000, perStudentCost: 10, name: 'Prize' };
  const ctx = {
    rtdb: db, SR_ROOT: 'studentRewards', chooseStudentClass: () => 'et', rewardsStore: { storeOpenFor: () => true, itemInStore: () => true },
    classRewardGoalFromRoot: () => goal, Date, DAY_MS: 86400000, console: { log() {}, warn() {}, error() {} },
    classRewardCharge: core, classRewardStore: store(db)
  };
  vm.runInNewContext(source.slice(source.indexOf('async function contributeToClassReward('), source.indexOf('async function mirrorChazaraPointStatus(')), ctx);
  return ctx.contributeToClassReward('child', 'prize', amount);
}
const bal = db => db.data.studentRewards.students.child.rewardBalance;
const markers = db => Object.keys(db.data.studentRewards.students.child.pendingCharges || {});
const history = db => Object.values(db.data.studentRewards.classRewardContributionsByStudent?.child || {});

for (const [label, source] of [['production copy', backend], ['staging copy', stagingBackend]]) {
  test(`${label}: a normal contribution takes the points once, records it, and clears the marker`, async () => {
    const db = world(100); const r = await contribute(db, 25, source);
    assert.equal(r.ok, true); assert.equal(bal(db), 75); assert.equal(markers(db).length, 0);
    assert.equal(history(db).length, 1); assert.equal(history(db)[0].amount, 25);
    const round = db.data.studentRewards.classRewardRounds.et.prize; assert.equal(round.totalContributed, 25);
    assert.ok(round.applied[history(db)[0].id], 'the round remembers the charge id');
  });
  test(`${label}: not enough points takes nothing and records nothing`, async () => {
    for (const actual of [0, 20]) {
      const db = world(actual); const r = await contribute(db, 25, source);
      assert.equal(r.ok, false); assert.equal(bal(db), actual); assert.equal(db.counts.roundTx, 0);
      assert.equal(history(db).length, 0); assert.equal(markers(db).length, 0);
    }
  });
  test(`${label}: FORCED CRASH, the class round update throws (the 30 Nov bug), points are given back`, async () => {
    const db = world(428, { roundThrows: true }); const r = await contribute(db, 428, source);
    assert.equal(r.ok, false); assert.equal(bal(db), 428, 'balance restored'); assert.equal(markers(db).length, 0);
    assert.equal(history(db).length, 0); assert.match(r.error, /returned/);
  });
  test(`${label}: the class round refuses the update, points are given back`, async () => {
    const db = world(100, { roundCommitFalse: true }); const r = await contribute(db, 25, source);
    assert.equal(r.ok, false); assert.equal(bal(db), 100); assert.equal(markers(db).length, 0); assert.equal(history(db).length, 0);
  });
}

test('FORCED KILL after the charge, before the round: a marker is left and repair refunds exactly once', async () => {
  const db = world(428); const s = store(db); const t0 = 1000000;
  const c = await core.charge(s, 'child', 'classreward_child_x', { classId: 'et', rewardId: 'prize', amount: 428, nowMs: t0 });
  assert.equal(c.ok, true); assert.equal(bal(db), 0); assert.deepEqual(markers(db), ['classreward_child_x']);
  assert.deepEqual(await core.repair(s, 'child', t0 + 60 * 1000), { cleared: 0, refunded: 0, rebuilt: 0 }, 'a charge that may still be running is left alone');
  assert.equal(bal(db), 0);
  const r = await core.repair(s, 'child', t0 + core.STALE_MS + 1); assert.equal(r.refunded, 428); assert.equal(bal(db), 428); assert.equal(markers(db).length, 0);
  const again = await core.repair(s, 'child', t0 + core.STALE_MS + 2); assert.equal(again.refunded, 0); assert.equal(bal(db), 428, 'never refunded twice');
});
test('FORCED KILL after the round took the points, before the history entry: repair rebuilds the entry and refunds nothing', async () => {
  const db = world(100); const s = store(db); const t0 = 2000000;
  await core.charge(s, 'child', 'classreward_child_y', { classId: 'et', rewardId: 'prize', amount: 40, modeIds: ['m1'], nowMs: t0 });
  await s.set('studentRewards/classRewardRounds/et/prize', { totalContributed: 40, applied: core.rememberApplied({}, 'classreward_child_y', t0) });
  const r = await core.repair(s, 'child', t0 + core.STALE_MS + 1);
  assert.equal(r.rebuilt, 1); assert.equal(r.refunded, 0); assert.equal(bal(db), 60); assert.equal(markers(db).length, 0);
  assert.equal(history(db).length, 1); assert.equal(history(db)[0].amount, 40);
});
test('the two repairs never touch each other\'s markers', async () => {
  const db = world(100); const s = store(db); const t0 = 3000000;
  await purchase.charge(s, 'child', 'shop_1', { rewardId: 'toy', cost: 10 }, t0);
  await core.charge(s, 'child', 'classreward_child_z', { classId: 'et', rewardId: 'prize', amount: 20, nowMs: t0 });
  assert.equal(bal(db), 70);
  await purchase.repair(s, 'child', t0 + core.STALE_MS + 1);
  assert.deepEqual(markers(db), ['classreward_child_z'], 'shop repair refunded only the shop marker');
  assert.equal(bal(db), 80);
  await core.repair(s, 'child', t0 + core.STALE_MS + 1);
  assert.deepEqual(markers(db), []); assert.equal(bal(db), 100);
});
test('the applied list is pruned so the round node does not grow forever', () => {
  let live = {}; for (let i = 0; i < 100; i++) live = { applied: core.rememberApplied(live, 'c' + i, i) };
  assert.equal(Object.keys(live.applied).length, 40); assert.ok(live.applied.c99 && !live.applied.c0);
});
test('staging copies of the new core files match production', () => {
  for (const f of ['class-reward-charge-core.cjs', 'rewards-purchase-core.cjs'])
    assert.equal(fs.readFileSync('backend/functions-staging/' + f, 'utf8'), fs.readFileSync('backend/functions/' + f, 'utf8'), f);
});
