'use strict';
// Teacher Labs "Follow me" (labFollow/<workspace>/<class>/<tool>), HIGH RISK rules:
//   state  { on, page, total, at }: only a teacher of THAT class (or the owner / admins) writes it, and only for a tool given
//          to that class; the class's active boys and its teachers read it; nobody else.
//   seen/<boy> { page, at }: each boy writes (or clears) only his own entry, only while an active member, only for a tool given
//          to his class; only the class's teachers (and the owner / admins) read the list. Boys never read other boys.
// The static check always runs. The real Realtime Database emulator part runs with B3_RUN_RTDB_EMULATOR_TESTS=1 (skipped otherwise).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const FILES = ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json'];
const TOOL = 'lb_abcdefgh12345678';
const OTHER_TOOL = 'lb_zzzzzzzz99999999';
const stateAt = (cls = 'alpha', tool = TOOL) => `labFollow/b3-2026/${cls}/${tool}/state`;
const seenAt = (sid, cls = 'alpha', tool = TOOL) => `labFollow/b3-2026/${cls}/${tool}/seen/${sid}`;

test('labFollow is in all three rules files: teacher-only writes, nothing open, boys never read the seen list', () => {
  for (const file of FILES) {
    const rules = JSON.parse(fs.readFileSync(file, 'utf8')).rules;
    const lf = rules.labFollow;
    assert.ok(lf, file + ': labFollow present');
    assert.equal(lf['.read'], undefined, file);
    assert.equal(lf['.write'], undefined, file);
    assert.equal(lf.$workspaceId['.read'], undefined, file);
    assert.equal(lf.$workspaceId.$classId['.read'], undefined, file);
    const tool = lf.$workspaceId.$classId.$toolId;
    assert.deepEqual(Object.keys(tool).sort(), ['seen', 'state'], file + ': only state and seen');
    assert.equal(tool['.read'], undefined, file);
    assert.equal(tool['.write'], undefined, file);
    const st = tool.state;
    assert.ok(st['.write'].startsWith('auth != null && auth.token.b3StudentId == null && '), file + ': no boy ever writes the state');
    assert.ok(st['.write'].includes("'/classIds/' + $classId).val() == true"), file + ': only a teacher of THIS class');
    assert.ok(st['.write'].includes("root.child('teacherLabs/byClass/' + $classId + '/' + $toolId).val() == true"), file + ': only a tool given to the class');
    assert.equal(st.$other['.validate'], false, file);
    assert.equal(tool.seen.$studentId.$other['.validate'], false, file);
    assert.ok(tool.seen['.read'].startsWith('auth != null && auth.token.b3StudentId == null && '), file + ': boys never read the seen list');
    assert.equal(tool.seen['.write'], undefined, file);
    assert.ok(tool.seen.$studentId['.write'].startsWith('auth != null && auth.token.b3StudentId == $studentId && auth.token.b3ClassId == $classId'), file);
    const text = JSON.stringify(lf);
    if (file.startsWith('staging/')) assert.ok(!/simcha5770|b3-games/.test(text) && text.includes('owner@funtorahtools-staging.test'), file + ': staging uses the fictional owner');
  }
});

for (const rulesFile of FILES) {
  const suite = emulatorEnabled ? test : test.skip;
  suite(`labFollow rules: ${rulesFile}`, async (t) => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { get, ref, set, remove, serverTimestamp } = require('firebase/database');
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-lab-follow', database: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(rulesFile, 'utf8') } });
    const state = (extra) => ({ on: true, page: 2, total: 4, at: serverTimestamp(), ...extra });
    const seen = (extra) => ({ page: 2, at: serverTimestamp(), ...extra });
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
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_off'), { active: false, classIds: { alpha: true } });
        await set(ref(db, 'b3Games/admins/admin_one'), { active: true });
        await set(ref(db, `teacherLabs/byClass/alpha/${TOOL}`), true);
        await set(ref(db, `teacherLabs/byClass/beta/${TOOL}`), true);
      });
      const dbOf = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database());
      const teacher = dbOf('t_alpha');
      const boyA = dbOf('u_a', { b3StudentId: 's_a', b3ClassId: 'alpha' });
      const boyB = dbOf('u_b', { b3StudentId: 's_b', b3ClassId: 'alpha' });
      const boyC = dbOf('u_c', { b3StudentId: 's_c', b3ClassId: 'beta' });
      const gone = dbOf('u_gone', { b3StudentId: 's_gone', b3ClassId: 'alpha' });
      // A teacher account that also carries a boy claim is treated as a boy (never as a teacher).
      const mixed = dbOf('t_alpha', { b3StudentId: 's_a', b3ClassId: 'alpha' });

      await t.test('the class teacher turns Follow me on, changes the page and turns it off', async () => {
        await assertSucceeds(set(ref(teacher, stateAt()), state()));
        await assertSucceeds(set(ref(teacher, stateAt()), state({ page: 3 })));
        await assertSucceeds(set(ref(teacher, stateAt()), state({ on: false })));
        await assertSucceeds(set(ref(dbOf('admin_one'), stateAt()), state()));
      });
      await t.test('the state must have the right shape', async () => {
        await assertFails(set(ref(teacher, stateAt()), { on: true, page: 2 }));
        await assertFails(set(ref(teacher, stateAt()), state({ page: 0 })));
        await assertFails(set(ref(teacher, stateAt()), state({ page: 501 })));
        await assertFails(set(ref(teacher, stateAt()), state({ on: 'yes' })));
        await assertFails(set(ref(teacher, stateAt()), state({ at: Date.now() + 3600000 })));
        await assertFails(set(ref(teacher, stateAt()), state({ url: 'https://example.com' })));
        await assertFails(set(ref(teacher, 'labFollow/b3-2026/alpha/not-a-tool/state'), state()));
      });
      await t.test('not for a tool that is not given to the class', async () => {
        await assertFails(set(ref(teacher, stateAt('alpha', OTHER_TOOL)), state()));
      });
      await t.test('boys, other teachers, switched-off teachers and visitors can never change the state', async () => {
        for (const db of [boyA, boyC, gone, mixed, dbOf('t_beta'), dbOf('t_off'), dbOf(null), dbOf('nobody')]) {
          await assertFails(set(ref(db, stateAt()), state({ on: false })));
          await assertFails(remove(ref(db, stateAt())));
        }
      });
      await t.test('the class\'s active boys and teachers read the state; nobody else does', async () => {
        await assertSucceeds(get(ref(boyA, stateAt())));
        await assertSucceeds(get(ref(boyB, stateAt())));
        await assertSucceeds(get(ref(teacher, stateAt())));
        for (const db of [boyC, gone, dbOf('t_beta'), dbOf(null), dbOf('nobody')]) await assertFails(get(ref(db, stateAt())));
        await assertFails(get(ref(boyA, `labFollow/b3-2026/alpha/${TOOL}`)));
        await assertFails(get(ref(boyA, 'labFollow/b3-2026/alpha')));
      });
      await t.test('a boy writes and clears only his own page entry', async () => {
        await assertSucceeds(set(ref(boyA, seenAt('s_a')), seen()));
        await assertSucceeds(set(ref(boyA, seenAt('s_a')), seen({ page: 0 })));
        await assertSucceeds(remove(ref(boyA, seenAt('s_a'))));
        await assertFails(set(ref(boyA, seenAt('s_b')), seen()));
        await assertFails(set(ref(boyC, seenAt('s_c')), seen()));
        await assertFails(set(ref(gone, seenAt('s_gone')), seen()));
        await assertFails(set(ref(boyA, seenAt('s_a', 'alpha', OTHER_TOOL)), seen()));
        await assertFails(set(ref(boyA, seenAt('s_a')), seen({ page: 999 })));
        await assertFails(set(ref(boyA, seenAt('s_a')), seen({ name: 'x' })));
        await assertFails(set(ref(boyA, seenAt('s_a')), seen({ at: Date.now() + 3600000 })));
      });
      await t.test('only the class teacher (and admins) read who is on which page; boys never do', async () => {
        await assertSucceeds(set(ref(boyB, seenAt('s_b')), seen()));
        await assertSucceeds(get(ref(teacher, `labFollow/b3-2026/alpha/${TOOL}/seen`)));
        await assertSucceeds(get(ref(dbOf('admin_one'), `labFollow/b3-2026/alpha/${TOOL}/seen`)));
        for (const db of [boyA, boyB, mixed, dbOf('t_beta'), dbOf(null)]) {
          await assertFails(get(ref(db, `labFollow/b3-2026/alpha/${TOOL}/seen`)));
          await assertFails(get(ref(db, seenAt('s_b'))));
        }
        await assertFails(set(ref(teacher, seenAt('s_b')), seen()));
        await assertFails(remove(ref(teacher, seenAt('s_b'))));
      });
    } finally {
      await env.cleanup();
    }
  });
}
