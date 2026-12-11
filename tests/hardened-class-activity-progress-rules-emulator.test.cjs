'use strict';
// HARDENED-FILE COPY of the open PR test (so this PR stays green before that PR merges). // Class Activities saved progress (classActivityProgress/<workspace>/<class>/<activity>/<student>):
// a boy reads and writes ONLY his own node, only while he is an active member of that class; nobody else (other boys, teachers,
// signed-out) can read or write it from a browser (the server uses the admin SDK for resets and deletes).
// The static check always runs. The real Realtime Database emulator part runs with B3_RUN_RTDB_EMULATOR_TESTS=1 (skipped otherwise).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const FILES = ['firebase-rules.hardened.json'];
const ACT = 'ad_abcdefgh12345678';
const node = (cls, sid, act = ACT) => `classActivityProgress/b3-2026/${cls}/${act}/${sid}`;
const rec = (extra) => ({ state: JSON.stringify({ level: 3 }), size: 13, at: 1790000000000, ...extra });

test('the classActivityProgress node is in all three rules files, student-only, no teacher or public access', () => {
  for (const file of FILES) {
    const rules = JSON.parse(fs.readFileSync(file, 'utf8')).rules;
    const n = rules.classActivityProgress.$workspaceId.$classId.$activityId.$studentId;
    assert.ok(n['.read'].includes('auth.token.b3StudentId == $studentId'), file);
    assert.ok(n['.write'].includes('auth.token.b3StudentId == $studentId') && n['.write'].includes('newData.exists()'), file);
    assert.ok(n['.read'] !== true && n['.read'].startsWith('auth != null') && !n['.read'].includes('teachers/') && !n['.read'].includes('admins/'), file + ': no teacher or open read');
    assert.equal(n.$other['.validate'], false, file);
    assert.match(n.state['.validate'], /<= 102400/, file);
    assert.equal(rules.classActivityProgress['.read'], undefined, file + ': no read higher up the tree');
    assert.equal(rules.classActivityProgress.$workspaceId['.read'], undefined, file);
  }
});

for (const rulesFile of FILES) {
  const suite = emulatorEnabled ? test : test.skip;
  suite(`classActivityProgress rules: ${rulesFile}`, async (t) => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { get, ref, set, remove } = require('firebase/database');
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-activity-progress', database: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(rulesFile, 'utf8') } });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database();
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_a'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_b'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_gone'), { active: false });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/beta/members/s_c'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_alpha'), { active: true, classIds: { alpha: true } });
        await set(ref(db, 'b3Games/admins/admin_one'), { active: true });
        await set(ref(db, node('alpha', 's_b')), rec());
      });
      const dbOf = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database());
      const boyA = dbOf('u_a', { b3StudentId: 's_a', b3ClassId: 'alpha' });
      const boyC = dbOf('u_c', { b3StudentId: 's_c', b3ClassId: 'beta' });
      const gone = dbOf('u_gone', { b3StudentId: 's_gone', b3ClassId: 'alpha' });

      await t.test('a boy saves and reads back his own progress', async () => {
        await assertSucceeds(set(ref(boyA, node('alpha', 's_a')), rec()));
        const snap = await assertSucceeds(get(ref(boyA, node('alpha', 's_a'))));
        assert.deepEqual(JSON.parse(snap.val().state), { level: 3 });
        await assertSucceeds(set(ref(boyA, node('alpha', 's_a')), rec({ state: JSON.stringify({ level: 4 }) })));
      });
      await t.test('a boy cannot read or write another boy, nor claim another class', async () => {
        await assertFails(get(ref(boyA, node('alpha', 's_b'))));
        await assertFails(set(ref(boyA, node('alpha', 's_b')), rec()));
        await assertFails(set(ref(boyC, node('alpha', 's_c')), rec()));
        await assertFails(get(ref(boyA, 'classActivityProgress/b3-2026/alpha')));
        await assertFails(get(ref(boyA, `classActivityProgress/b3-2026/alpha/${ACT}`)));
      });
      await t.test('a boy who left the class (inactive) can neither read nor write', async () => {
        await assertFails(set(ref(gone, node('alpha', 's_gone')), rec()));
        await assertFails(get(ref(gone, node('alpha', 's_gone'))));
      });
      await t.test('teachers, admins and signed-out users have no browser access (the server resets with the admin SDK)', async () => {
        for (const db of [dbOf('t_alpha'), dbOf('admin_one'), dbOf(null)]) {
          await assertFails(get(ref(db, node('alpha', 's_b'))));
          await assertFails(set(ref(db, node('alpha', 's_b')), rec()));
          await assertFails(remove(ref(db, node('alpha', 's_b'))));
        }
      });
      await t.test('a boy cannot delete his progress, and the shape is enforced (size limit, no extra fields, valid activity id)', async () => {
        await assertFails(remove(ref(boyA, node('alpha', 's_a'))));
        await assertFails(set(ref(boyA, node('alpha', 's_a')), rec({ state: 'x'.repeat(102401) })));
        await assertSucceeds(set(ref(boyA, node('alpha', 's_a')), rec({ state: 'x'.repeat(102400) })));
        await assertFails(set(ref(boyA, node('alpha', 's_a')), rec({ extra: 1 })));
        await assertFails(set(ref(boyA, node('alpha', 's_a')), { state: 'x' }));
        await assertFails(set(ref(boyA, node('alpha', 's_a')), rec({ size: 'big' })));
        await assertFails(set(ref(boyA, node('alpha', 's_a', 'not-an-activity')), rec()));
      });
    } finally {
      await env.cleanup();
    }
  });
}
