'use strict';
// HARDENED-FILE COPY of the open PR test (so this PR stays green before that PR merges). // Shorashim word pictures (shorashimPictures): boys read only what the owner approved; only the owner and admins write; proposals are owner-only.
// Real Realtime Database emulator, all three rules files. Runs with B3_RUN_RTDB_EMULATOR_TESTS=1; skipped otherwise.
const test = require('node:test');
const fs = require('node:fs');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { get, ref, set, remove } = require('firebase/database');

const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const SUITES = [
  ['firebase-rules.hardened.json', 'simcha5770@gmail.com'],
];
const pic = (extra) => ({ url: 'https://example.com/pictures/house.png', at: 1790000000000, ...extra });

for (const [rulesFile, ownerEmail] of SUITES) {
  const suite = emulatorEnabled ? test : test.skip;
  suite(`shorashimPictures rules: ${rulesFile}`, async (t) => {
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-shorashim-pictures', database: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(rulesFile, 'utf8') } });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database();
        await set(ref(db, 'b3Games/admins/admin_one'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_alpha'), { active: true, classIds: { alpha: true } });
        await set(ref(db, 'shorashimPictures/approved/cv-l1-001'), pic());
        await set(ref(db, 'shorashimPictures/proposed/cv-l1-002'), pic());
      });
      const dbOf = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database());
      const boy = dbOf('stu_uid_s_a', { b3StudentId: 's_a', b3ClassId: 'alpha' });
      const owner = dbOf('owner_uid', { email: ownerEmail, email_verified: true });
      const admin = dbOf('admin_one');
      const teacher = dbOf('t_alpha');

      await t.test('a signed-in boy reads approved pictures only', async () => {
        await assertSucceeds(get(ref(boy, 'shorashimPictures/approved')));
        await assertSucceeds(get(ref(boy, 'shorashimPictures/approved/cv-l1-001')));
        await assertFails(get(ref(boy, 'shorashimPictures/proposed')));
        await assertFails(get(ref(boy, 'shorashimPictures/proposed/cv-l1-002')));
        await assertFails(get(ref(dbOf(null), 'shorashimPictures/approved')));
      });
      await t.test('a boy and a teacher cannot write, approve or remove anything', async () => {
        for (const db of [boy, teacher, dbOf(null)]) {
          await assertFails(set(ref(db, 'shorashimPictures/approved/cv-l1-003'), pic()));
          await assertFails(set(ref(db, 'shorashimPictures/proposed/cv-l1-003'), pic()));
          await assertFails(remove(ref(db, 'shorashimPictures/approved/cv-l1-001')));
        }
        await assertFails(get(ref(teacher, 'shorashimPictures/proposed')));
      });
      await t.test('the owner and an admin propose, read proposals, approve and remove', async () => {
        await assertSucceeds(get(ref(owner, 'shorashimPictures/proposed')));
        await assertSucceeds(set(ref(owner, 'shorashimPictures/proposed/cv-l1-004'), pic()));
        await assertSucceeds(set(ref(owner, 'shorashimPictures/approved/cv-l1-004'), pic()));
        await assertSucceeds(remove(ref(owner, 'shorashimPictures/proposed/cv-l1-004')));
        await assertSucceeds(set(ref(admin, 'shorashimPictures/approved/cv-l1-005'), pic()));
        await assertSucceeds(remove(ref(admin, 'shorashimPictures/approved/cv-l1-005')));
      });
      await t.test('only a well-formed https picture is stored: no http, no script, no extra fields, no odd word ids', async () => {
        for (const bad of [pic({ url: 'http://example.com/a.png' }), pic({ url: 'javascript:alert(1)' }), pic({ url: 'data:image/png;base64,AAAA' }), pic({ url: 'https://' }), pic({ url: 'https://exa mple.com/a.png' }), pic({ extra: 1 }), pic({ at: 'now' }), { url: 'https://example.com/a.png' }, pic({ url: 'https://example.com/' + 'a'.repeat(300) })]) {
          await assertFails(set(ref(owner, 'shorashimPictures/approved/cv-l1-006'), bad));
        }
        await assertFails(set(ref(owner, 'shorashimPictures/approved/BAD_ID'), pic()));
        await assertFails(set(ref(owner, 'shorashimPictures/approved/ab'), pic()));
        await assertFails(set(ref(owner, 'shorashimPictures/other/cv-l1-006'), pic()));
      });
    } finally { await env.cleanup(); }
  });
}
