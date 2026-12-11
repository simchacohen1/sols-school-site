'use strict';
// Hardened rules (PR #1133), found after the 2026-12-10 live switch: the Shorashim Match class leaderboard rule was one level short
// (leaderboards/$leaderboard/$studentId) while the page writes leaderboards/match/<pair count>/<boy>, so every save of a new best
// time to the class board was refused. Now: a boy writes only his own row of his own class's board; classmates and the class teacher
// read it; another class's boy cannot read or write it. The old shared board: a boy writes and reads only his own row.
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config <emu.json> --project demo-b3-security --only database "node --test tests/hardened-shorashim-match-leaderboard-emulator.test.cjs"
const test = require('node:test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { get, ref, set } = require('firebase/database');
const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const testEmulator = emulatorEnabled ? test : test.skip;
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const SL = 'posukPractice/shorashimLearning';
const W = 'b3Games/workspaces/b3-2026';
let env;
const ok = p => assert.doesNotReject(p);
const denied = p => assert.rejects(p, /permission[ _]denied/i);
const as = (uid, claims) => env.authenticatedContext(uid, claims).database();
const boy = (id, cls) => as('s_' + id, { b3StudentId: id, b3ClassId: cls, b3StudentRole: 'student' });
const row = t => ({ name: 'Boy', time: t, updatedAt: 1 });

test.before(async () => {
  if (!emulatorEnabled) return;
  env = await initializeTestEnvironment({ projectId: 'demo-b3-match-board', database: { host: '127.0.0.1', port, rules: fs.readFileSync('firebase-rules.hardened.json', 'utf8') } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    await set(ref(ctx.database(), `${W}/teachers/teacher_alpha`), { active: true, role: 'teacher', classIds: { alpha: true } });
  });
});
test.after(async () => { if (env) await env.cleanup(); });

testEmulator('class board: a boy saves his own best for a pair count; classmates and the class teacher read the board', async () => {
  for (const cls of ['alpha', 'et']) {
    const board = `${SL}/classes/${cls}/leaderboards/match/8`;
    await ok(set(ref(boy('a1', cls), `${board}/a1`), row(1200)));
    await ok(get(ref(boy('a2', cls), board)));
  }
  await ok(get(ref(as('teacher_alpha', { email: 'alpha@example.test', email_verified: true }), `${SL}/classes/alpha/leaderboards/match/8`)));
});

testEmulator('class board: no one writes another boy\'s row, and another class can neither read nor write it', async () => {
  const board = `${SL}/classes/alpha/leaderboards/match/8`;
  await denied(set(ref(boy('a2', 'alpha'), `${board}/a1`), row(1)));
  await denied(set(ref(boy('b1', 'beta'), `${board}/b1`), row(1)));
  await denied(get(ref(boy('b1', 'beta'), board)));
  await denied(get(ref(as('anon', {}), board)));
});

testEmulator('shared board: a boy writes and reads only his own row', async () => {
  await ok(set(ref(boy('e1', 'et'), `${SL}/leaderboards/match/8/e1`), row(900)));
  await ok(get(ref(boy('e1', 'et'), `${SL}/leaderboards/match/8/e1`)));
  await denied(get(ref(boy('e1', 'et'), `${SL}/leaderboards/match/8`)));
  await denied(set(ref(boy('e1', 'et'), `${SL}/leaderboards/match/8/e2`), row(1)));
});
