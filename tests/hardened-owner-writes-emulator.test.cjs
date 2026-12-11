'use strict';
// Hardened rules (PR #1133), found after the 2026-12-10 live switch: two owner actions the old rules allowed through a broad
// owner grant had no rule of their own in the hardened file, so they were refused.
// (1) Owner Admin: deleting a class (one update that clears classes/<id> and contentGrants/<id>) and the Yiddish story switch
//     (contentGrants/<id>/yiddishWineMerchant). The owner and active admins write contentGrants; a teacher, a boy and the public do not.
// (2) Class Dashboard saved messages (studentRewards/privateClassDashboardTemplates/<uid>): owner only, as before.
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config <emu.json> --project demo-b3-security --only database "node --test tests/hardened-owner-writes-emulator.test.cjs"
const test = require('node:test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { get, ref, set, update } = require('firebase/database');
const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const testEmulator = emulatorEnabled ? test : test.skip;
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const W = 'b3Games/workspaces/b3-2026';
const STORY = `${W}/contentGrants/alpha/yiddishWineMerchant`;
const TPL = 'studentRewards/privateClassDashboardTemplates';
let env;
const ok = p => assert.doesNotReject(p);
const denied = p => assert.rejects(p, /permission[ _]denied/i);
const as = (uid, claims) => env.authenticatedContext(uid, claims).database();
const boyA = () => as('s_a', { b3StudentId: 'boy_a', b3ClassId: 'alpha', b3StudentRole: 'student' });
const tAlpha = () => as('teacher_alpha', { email: 'alpha@example.test', email_verified: true });
const owner = () => as('owner', { email: 'simcha5770@gmail.com', email_verified: true });
const admin = () => as('admin1', { email: 'admin@example.test', email_verified: true });

test.before(async () => {
  if (!emulatorEnabled) return;
  env = await initializeTestEnvironment({ projectId: 'demo-b3-owner-writes', database: { host: '127.0.0.1', port, rules: fs.readFileSync('firebase-rules.hardened.json', 'utf8') } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    const data = {
      [`${W}/classes/alpha`]: { name: 'Alpha', active: true, members: { boy_a: { active: true } } },
      [`${W}/classes/gone`]: { name: 'Gone', active: true },
      [`${W}/contentGrants/gone/yiddishWineMerchant`]: true,
      [`${W}/teachers/teacher_alpha`]: { active: true, role: 'teacher', classIds: { alpha: true } },
      'b3Games/admins/admin1': { active: true },
      [`${TPL}/owner`]: { t1: { name: 'Hi', text: 'Hello' } },
    };
    for (const [p, v] of Object.entries(data)) await set(ref(db, p), v);
  });
});
test.after(async () => { if (env) await env.cleanup(); });

testEmulator('Owner Admin: the owner and an active admin switch the Yiddish story for a class; a teacher, a boy and the public cannot', async () => {
  await ok(set(ref(owner(), STORY), true));
  await ok(set(ref(admin(), STORY), false));
  await denied(set(ref(tAlpha(), STORY), true));
  await denied(set(ref(boyA(), STORY), true));
  await denied(set(ref(as('anon', {}), STORY), true));
});

testEmulator('Owner Admin: deleting a class clears the class and its content grants in one update', async () => {
  await denied(update(ref(tAlpha(), W), { 'classes/gone': null, 'contentGrants/gone': null }));
  await ok(update(ref(owner(), W), { 'classes/gone': null, 'contentGrants/gone': null }));
});

testEmulator('Class Dashboard saved messages: only the owner reads and writes them', async () => {
  await ok(get(ref(owner(), `${TPL}/owner`)));
  await ok(set(ref(owner(), `${TPL}/owner/t2`), { name: 'Bye', text: 'Goodbye' }));
  await denied(get(ref(tAlpha(), `${TPL}/teacher_alpha`)));
  await denied(set(ref(tAlpha(), `${TPL}/teacher_alpha/t1`), { name: 'x', text: 'y' }));
  await denied(get(ref(boyA(), `${TPL}/owner`)));
  await denied(get(ref(as('anon', {}), `${TPL}/owner`)));
});

testEmulator('contentGrants stays server-read for boys and teachers (no new read grant)', async () => {
  await denied(get(ref(boyA(), `${W}/contentGrants/alpha`)));
  await denied(get(ref(tAlpha(), `${W}/contentGrants/alpha`)));
});
