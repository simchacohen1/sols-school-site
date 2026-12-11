'use strict';
// Teacher Labs saved work (labWork/<workspace>/<class>/<tool>/<boy>/<key>), HIGH RISK rules:
//   • a boy READS only his own records, only while an active member of that class;
//   • nobody writes from a browser: saves go through the teacherLabs server function, which applies the save limits per boy per
//     tool (one every 2 seconds, 500 a day, 100 KB each) and writes with the admin SDK (owner request 2026-12-11);
//   • a teacher of the class (and the owner / admins) reads the class's lab work, never writes it;
//   • another teacher, another boy and signed-out visitors get nothing.
// The static check always runs. The real Realtime Database emulator part runs with B3_RUN_RTDB_EMULATOR_TESTS=1 (skipped otherwise).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const FILES = ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json'];
const TOOL = 'lb_abcdefgh12345678';
const OTHER_TOOL = 'lb_zzzzzzzz99999999';
const node = (cls, sid, key = 'score', tool = TOOL) => `labWork/b3-2026/${cls}/${tool}/${sid}/${key}`;
const rec = (extra) => ({ v: JSON.stringify({ n: 3 }), at: 1790000000000, ...extra });

test('labWork is in all three rules files: boy reads his own, class teacher reads, no browser writes, nothing open', () => {
  for (const file of FILES) {
    const rules = JSON.parse(fs.readFileSync(file, 'utf8')).rules;
    const cls = rules.labWork.$workspaceId.$classId;
    const boy = cls.$toolId.$studentId;
    assert.equal(rules.labWork['.read'], undefined, file + ': no read at the top');
    assert.equal(rules.labWork['.write'], undefined, file);
    assert.equal(rules.labWork.$workspaceId['.read'], undefined, file);
    assert.equal(cls['.write'], undefined, file + ': teachers never write');
    assert.ok(cls['.read'].startsWith('auth != null && auth.token.b3StudentId == null && '), file);
    assert.ok(cls['.read'].includes("'/classIds/' + $classId).val() == true"), file + ': only a teacher of THIS class');
    assert.ok(boy['.read'].includes('auth.token.b3StudentId == $studentId') && boy['.read'].includes('auth.token.b3ClassId == $classId'), file);
    // No browser write anywhere under labWork (the save limits live in the server function).
    assert.doesNotMatch(JSON.stringify(rules.labWork), /"\.write"/, file + ': saves go only through the server');
    assert.deepEqual(Object.keys(boy), ['.read'], file);
    assert.equal(rules.teacherLabs, undefined, file + ': teacherLabs records stay server-only (no browser rule at all)');
    const text = JSON.stringify(rules.labWork);
    if (file.startsWith('staging/')) assert.ok(!/simcha5770|b3-games/.test(text) && text.includes('owner@funtorahtools-staging.test'), file + ': staging uses the fictional owner, never the real one');
  }
});

for (const rulesFile of FILES) {
  const suite = emulatorEnabled ? test : test.skip;
  suite(`labWork rules: ${rulesFile}`, async (t) => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { get, ref, set, remove } = require('firebase/database');
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-lab-work', database: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(rulesFile, 'utf8') } });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database();
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_a'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_b'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_gone'), { active: false });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/beta/members/s_c'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_alpha'), { active: true, classIds: { alpha: true } });
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_beta'), { active: true, classIds: { beta: true } });
        await set(ref(db, 'b3Games/admins/admin_one'), { active: true });
        await set(ref(db, `teacherLabs/byClass/alpha/${TOOL}`), true);
        await set(ref(db, `teacherLabs/byClass/beta/${TOOL}`), true);
        await set(ref(db, node('alpha', 's_b')), rec());
      });
      const dbOf = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database());
      const boyA = dbOf('u_a', { b3StudentId: 's_a', b3ClassId: 'alpha' });
      const boyC = dbOf('u_c', { b3StudentId: 's_c', b3ClassId: 'beta' });
      const gone = dbOf('u_gone', { b3StudentId: 's_gone', b3ClassId: 'alpha' });

      await t.test('a boy reads back his own work (saved by the server), and cannot write it himself', async () => {
        await env.withSecurityRulesDisabled(async (ctx) => { await set(ref(ctx.database(), node('alpha', 's_a')), rec()); });
        await assertFails(set(ref(boyA, node('alpha', 's_a')), rec()));
        await assertFails(set(ref(boyA, node('alpha', 's_a', 'other')), rec()));
        const snap = await assertSucceeds(get(ref(boyA, node('alpha', 's_a'))));
        assert.deepEqual(JSON.parse(snap.val().v), { n: 3 });
        await assertSucceeds(get(ref(boyA, `labWork/b3-2026/alpha/${TOOL}/s_a`)));
      });
      await t.test('not for a tool that is not given to his class', async () => {
        await assertFails(set(ref(boyA, node('alpha', 's_a', 'score', OTHER_TOOL)), rec()));
      });
      await t.test('a boy cannot read or write another boy, the whole class, or another class', async () => {
        await assertFails(get(ref(boyA, node('alpha', 's_b'))));
        await assertFails(set(ref(boyA, node('alpha', 's_b')), rec()));
        await assertFails(set(ref(boyC, node('alpha', 's_c')), rec()));
        await assertFails(get(ref(boyA, 'labWork/b3-2026/alpha')));
        await assertFails(get(ref(boyA, `labWork/b3-2026/alpha/${TOOL}`)));
      });
      await t.test('a boy who left the class can neither read nor write', async () => {
        await assertFails(set(ref(gone, node('alpha', 's_gone')), rec()));
        await assertFails(get(ref(gone, node('alpha', 's_gone'))));
      });
      await t.test('the class teacher and admins read the class lab work but never write it', async () => {
        for (const db of [dbOf('t_alpha'), dbOf('admin_one')]) {
          await assertSucceeds(get(ref(db, 'labWork/b3-2026/alpha')));
          await assertSucceeds(get(ref(db, `labWork/b3-2026/alpha/${TOOL}`)));
          await assertFails(set(ref(db, node('alpha', 's_b')), rec()));
          await assertFails(remove(ref(db, node('alpha', 's_b'))));
        }
      });
      await t.test('another class\'s teacher and signed-out visitors get nothing', async () => {
        for (const db of [dbOf('t_beta'), dbOf(null), dbOf('nobody')]) {
          await assertFails(get(ref(db, 'labWork/b3-2026/alpha')));
          await assertFails(get(ref(db, node('alpha', 's_b'))));
          await assertFails(set(ref(db, node('alpha', 's_b')), rec()));
        }
        await assertFails(get(ref(dbOf('t_alpha'), 'labWork/b3-2026')));
      });
      await t.test('no browser writes or deletes of any size or shape', async () => {
        await assertFails(remove(ref(boyA, node('alpha', 's_a'))));
        await assertFails(set(ref(boyA, node('alpha', 's_a')), rec({ v: 'x' })));
        await assertFails(set(ref(boyA, `labWork/b3-2026/alpha/${TOOL}/s_a`), { score: rec() }));
      });
      await t.test('the teacherLabs records stay server-only', async () => {
        for (const db of [boyA, dbOf('t_alpha'), dbOf(null)]) {
          await assertFails(get(ref(db, 'teacherLabs/byClass/alpha')));
          await assertFails(set(ref(db, `teacherLabs/byClass/alpha/${OTHER_TOOL}`), true));
        }
      });
    } finally {
      await env.cleanup();
    }
  });
}
