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
    const row = x => ({ at: Date.now(), action: 'marks', section: 'B3 ET', date: '2026-12-25', boys: 3, failed: 1, result: 'partial', reason: 'some-boys', status: 200, testId: '12', ...x });
    const codes = /const REASONS = \[(.*?)\]/.exec(fs.readFileSync(require('node:path').join(__dirname, '../sync-to-nigri/nigri-auth.js'), 'utf8'))[1].replace(/'/g, '').split(', ');
    const owner = db('own', { email: ownerEmail, email_verified: true });
    const mine = await assertSucceeds(push(ref(db('t1'), P + 't1'), row())); assert.ok(mine.key);
    await assertSucceeds(push(ref(owner, P + 'own'), row()));
    await assertSucceeds(get(ref(db('t1'), P + 't1'))); await assertSucceeds(get(ref(owner, P)));
    await assertFails(get(ref(db('t2'), P + 't1'))); await assertFails(get(ref(db('t1'), P)));
    await assertFails(push(ref(db('t2'), P + 't1'), row())); await assertFails(push(ref(db('off'), P + 'off'), row())); await assertFails(push(ref(db(null), P + 'x'), row()));
    await assertFails(push(ref(db('stu', { b3StudentId: 's', b3ClassId: 'et' }), P + 'stu'), row()));
    await assertFails(set(ref(db('t1'), P + 't1/' + mine.key), row({ reason: 'other' }))); await assertFails(remove(ref(db('t1'), P + 't1/' + mine.key)));
    const add = x => push(ref(db('t1'), P + 't1'), x);
    // Every code the page can save is accepted, and so is a record with only the needed fields.
    for (const reason of codes) await assertSucceeds(add(row({ reason })));
    for (const action of ['marks', 'attendance', 'reports', 'classtime', 'marks-check']) await assertSucceeds(add(row({ action })));
    await assertSucceeds(add({ at: Date.now(), action: 'marks', result: 'unknown', reason: 'no-answer', boys: 0, status: 0 }));
    // Free text, names and extras are refused, field by field.
    for (const bad of [{ reason: 'Ploni Test: FAILED - No known childID' }, { reason: 'other Ploni' }, { reason: 5 }, { result: 'ok' }, { action: 'Marks' }, { action: 'marks for Ploni' }, { section: 'Ploni' }, { section: 'B3 ET Ploni' }, { date: 'Ploni' }, { testId: 'Ploni' }, { testId: 12 },
      { boys: 'Ploni' }, { boys: -1 }, { boys: 201 }, { boys: 1.5 }, { failed: 4 }, { failed: -1 }, { failed: 'Ploni' }, { status: 600 }, { status: 'Ploni' }, { at: 1 }, { at: Date.now() + 3600000 },
      { name: 'Parshas Test' }, { topic: 'T' }, { who: 'Test Teacher' }, { page: '/x' }, { marks: { a: 1 } }, { students: ['Ploni'] }, { reason: null }, { boys: null, failed: null }]) await assertFails(add(row(bad)));
    await assertFails(set(ref(db('t1'), P + 't1/Ploni'), row())); await assertFails(set(ref(db('t1'), P + 't1/' + mine.key + '/note'), 'Ploni'));
  } finally { await env.cleanup(); }
});
