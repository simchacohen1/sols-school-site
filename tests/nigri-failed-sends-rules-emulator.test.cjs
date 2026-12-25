'use strict';
// b3Quiz/nigriFailedSends against the real Realtime Database emulator. Runs in CI with B3_RUN_RTDB_EMULATOR_TESTS=1; skipped otherwise.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const on = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1', port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
for (const [file, ownerEmail] of [['firebase-rules.json', 'simcha5770@gmail.com'], ['staging/database.rules.json', 'owner@funtorahtools-staging.test']]) (on ? test : test.skip)('failed sends rules: ' + file, async () => {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
  const { get, ref, set, push, remove } = require('firebase/database');
  const env = await initializeTestEnvironment({ projectId: 'demo-b3-nigrifailed', database: { host: '127.0.0.1', port, rules: fs.readFileSync(file, 'utf8') } });
  try {
    await env.clearDatabase();
    await env.withSecurityRulesDisabled(async c => { for (const [u, active] of [['t1', true], ['t2', true], ['off', false]]) await set(ref(c.database(), 'b3Games/workspaces/b3-2026/teachers/' + u), { active }); });
    const db = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}) : env.unauthenticatedContext()).database(), P = 'b3Quiz/nigriFailedSends/';
    const row = x => ({ at: Date.now(), action: 'Marks', page: '/x', section: 'B3 ET', topic: 'T', name: 'N', date: '2026-12-25', boys: 3, result: 'refused', reason: 'why', status: 500, testId: '', who: 'T', ...x });
    const owner = db('own', { email: ownerEmail, email_verified: true });
    const mine = await assertSucceeds(push(ref(db('t1'), P + 't1'), row())); assert.ok(mine.key);
    await assertSucceeds(push(ref(owner, P + 'own'), row()));
    await assertSucceeds(get(ref(db('t1'), P + 't1'))); await assertSucceeds(get(ref(owner, P)));
    await assertFails(get(ref(db('t2'), P + 't1'))); await assertFails(get(ref(db('t1'), P)));
    await assertFails(push(ref(db('t2'), P + 't1'), row())); await assertFails(push(ref(db('off'), P + 'off'), row())); await assertFails(push(ref(db(null), P + 'x'), row()));
    await assertFails(push(ref(db('stu', { b3StudentId: 's', b3ClassId: 'et' }), P + 'stu'), row()));
    await assertFails(set(ref(db('t1'), P + 't1/' + mine.key), row({ reason: 'changed' }))); await assertFails(remove(ref(db('t1'), P + 't1/' + mine.key)));
    await assertFails(push(ref(db('t1'), P + 't1'), row({ marks: { a: 1 } }))); await assertFails(push(ref(db('t1'), P + 't1'), row({ reason: 'x'.repeat(601) }))); await assertFails(push(ref(db('t1'), P + 't1'), row({ result: 'ok' })));
  } finally { await env.cleanup(); }
});
