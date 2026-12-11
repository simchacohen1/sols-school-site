'use strict';
// Hardened rules (PR #1133): two problems the staging proof (run 48611323389) found.
// (1) Game Show live game. The class's own teacher reads it, as do the class's boys and the owner;
// another teacher, a boy of another class and the public cannot. Regression: the boys' branch came first and built a path
// from auth.token.b3StudentId, which a teacher does not have; that error refused the whole read before the teachers' branch ran
// (staging proof run 48611323389: "teacherRead": PERMISSION_DENIED).
// (2) Student Rewards: the owner's Prize Store page reads (and its Undo history writes) dailyAwardLog, and it uses nigriNameMatches; neither
// had a rule of its own and the top of studentRewards is closed, so one refused read made the whole owner page fail to load. The owner and
// active admins now read and write those two; a teacher, a boy and the public do not. privateAuth stays server-only.
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config <emu.json> --project demo-b3-security --only database "node --test tests/hardened-staging-proof-fixes-emulator.test.cjs"
const test = require('node:test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { get, ref, set } = require('firebase/database');
const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const testEmulator = emulatorEnabled ? test : test.skip;
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const W = 'b3Games/workspaces/b3-2026';
const LIVE = 'questionSets/classes/alpha/live';
let env;
const ok = p => assert.doesNotReject(p);
const denied = p => assert.rejects(p, /permission[ _]denied/i);
const as = (uid, claims) => env.authenticatedContext(uid, claims).database();
const boyA = () => as('s_a', { b3StudentId: 'boy_a', b3ClassId: 'alpha', b3StudentRole: 'student', b3StudentName: 'Boy A' });
const boyB = () => as('s_b', { b3StudentId: 'boy_b', b3ClassId: 'beta', b3StudentRole: 'student' });
const tAlpha = () => as('teacher_alpha', { email: 'alpha@example.test', email_verified: true });
const tBeta = () => as('teacher_beta', { email: 'beta@example.test', email_verified: true });
const owner = () => as('owner', { email: 'simcha5770@gmail.com', email_verified: true });

test.before(async () => {
  if (!emulatorEnabled) return;
  env = await initializeTestEnvironment({ projectId: 'demo-b3-gshow', database: { host: '127.0.0.1', port, rules: fs.readFileSync('firebase-rules.hardened.json', 'utf8') } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    const data = {
      [`${W}/classes/alpha`]: { name: 'Alpha', active: true, members: { boy_a: { active: true } } },
      [`${W}/classes/beta`]: { name: 'Beta', active: true, members: { boy_b: { active: true } } },
      [`${W}/teachers/teacher_alpha`]: { active: true, role: 'teacher', classIds: { alpha: true } },
      [`${W}/teachers/teacher_beta`]: { active: true, role: 'teacher', classIds: { beta: true } },
      [LIVE]: { roundActive: true, qIndex: 0, scores: { 'Boy A': 0 } },
      'b3Games/admins/admin1': { active: true },
      'studentRewards/dailyAwardLog/boy_a/l1': { points: 5, by: 'owner' },
      'studentRewards/refundRequests/boy_a/k1': { status: 'pending', kind: 'purchase', itemKey: 'k1' },
      'questionSets/classes/alpha/set': { questions: { q1: { q: 'What is 1 + 1', a: 'SECRET' } } },
    };
    for (const [p, v] of Object.entries(data)) await set(ref(db, p), v);
  });
});
test.after(async () => { if (env) await env.cleanup(); });

testEmulator('Game Show live game: the class teacher reads it (and sees the scores); the class boy and the owner too; others cannot', async () => {
  await ok(get(ref(tAlpha(), LIVE)));
  assert.deepEqual((await get(ref(tAlpha(), `${LIVE}/scores`))).val(), { 'Boy A': 0 });
  await ok(get(ref(boyA(), LIVE)));
  await ok(get(ref(owner(), LIVE)));
  await denied(get(ref(tBeta(), LIVE)));
  await denied(get(ref(boyB(), LIVE)));
  await denied(get(ref(as('anon', {}), LIVE)));
  await denied(get(ref(env.unauthenticatedContext().database(), LIVE)));
});

testEmulator('Game Show: the answer key stays with the teacher; the boy cannot read it or write the live game', async () => {
  await ok(get(ref(tAlpha(), 'questionSets/classes/alpha/set')));
  await denied(get(ref(boyA(), 'questionSets/classes/alpha/set')));
  await denied(set(ref(boyA(), `${LIVE}/scores/Boy A`), 99));
  await ok(set(ref(tAlpha(), `${LIVE}/qIndex`), 1));
});

testEmulator('Student Rewards: the owner and an active admin read and write dailyAwardLog and nigriNameMatches (and read the rest of the owner page); a teacher, a boy and the public cannot', async () => {
  const admin = () => as('admin1', { email: 'admin@example.test', email_verified: true });
  for (const p of ['studentRewards/dailyAwardLog', 'studentRewards/nigriNameMatches', 'studentRewards/refundRequests', 'studentRewards/pointRequests', 'studentRewards/classRewardRounds']) {
    await ok(get(ref(owner(), p)));
    await ok(get(ref(admin(), p)));
  }
  await ok(set(ref(owner(), 'studentRewards/dailyAwardLog/boy_a/l2'), { points: 3, by: 'owner' }));
  await ok(set(ref(admin(), 'studentRewards/dailyAwardLog/boy_a/l3'), { points: 2, by: 'admin1' }));
  await denied(get(ref(tAlpha(), 'studentRewards/dailyAwardLog')));
  await denied(get(ref(boyA(), 'studentRewards/dailyAwardLog')));
  await denied(get(ref(as('anon', {}), 'studentRewards/dailyAwardLog')));
  await ok(set(ref(owner(), 'studentRewards/nigriNameMatches/boy_a'), { nigriId: 'n1' }));
  await denied(get(ref(tAlpha(), 'studentRewards/nigriNameMatches')));
  await denied(get(ref(env.unauthenticatedContext().database(), 'studentRewards/dailyAwardLog')));
  await denied(set(ref(owner(), 'studentRewards/privateAuth/x'), 1));   // server only, as before
  await denied(set(ref(tAlpha(), 'studentRewards/dailyAwardLog/boy_a/x'), { points: 99 }));
  await denied(set(ref(boyA(), 'studentRewards/dailyAwardLog/boy_a/x'), { points: 99 }));
  // an unverified address that looks like the owner gets nothing
  await denied(get(ref(as('fake', { email: 'simcha5770@gmail.com', email_verified: false }), 'studentRewards/dailyAwardLog')));
});
