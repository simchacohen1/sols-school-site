'use strict';
// HARDENED-FILE COPY of the open PR test (so this PR stays green before that PR merges). // Usage log (b3UsageLog): the database rules, run against the real Realtime Database emulator, on all three rules files.
// Runs in CI with B3_RUN_RTDB_EMULATOR_TESTS=1; skipped otherwise.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { get, ref, set, push, update, remove, serverTimestamp } = require('firebase/database');

const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const SUITES = [
  ['firebase-rules.hardened.json', 'simcha5770@gmail.com'],
];
const WS = 'b3-2026';
const log = (cls) => `b3UsageLog/${WS}/${cls}`;

for (const [rulesFile, ownerEmail] of SUITES) {
  const suite = emulatorEnabled ? test : test.skip;
  suite(`usage log rules: ${rulesFile}`, async (t) => {
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-usagelog', database: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(rulesFile, 'utf8') } });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database();
        const rows = {
          [`b3Games/workspaces/${WS}/teachers/t_alpha`]: { active: true, classIds: { alpha: true } },
          [`b3Games/workspaces/${WS}/teachers/t_beta`]: { active: true, classIds: { beta: true } },
          [`b3Games/workspaces/${WS}/teachers/t_off`]: { active: false, classIds: { alpha: true } },
          [`b3Games/workspaces/${WS}/teachers/p_one`]: { active: true, accountType: 'principal', classIds: { alpha: true } },
          'b3Games/admins/admin_one': { active: true },
          [`b3Games/workspaces/${WS}/classes/alpha`]: { active: true, members: { s_a: { active: true }, s_off: { active: false } } },
          [`b3Games/workspaces/${WS}/classes/beta`]: { active: true, members: { s_b: { active: true } } },
        };
        for (const [p, v] of Object.entries(rows)) await set(ref(db, p), v);
      });
      const dbOf = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database());
      const teacher = (uid) => dbOf(uid);
      const student = (sid, cls) => dbOf('stu_uid_' + sid, { b3StudentId: sid, b3ClassId: cls });
      const owner = dbOf('owner_uid', { email: ownerEmail, email_verified: true });
      const ev = (extra) => ({ at: serverTimestamp(), ...extra });

      await t.test('teacher of the class appends a Class Pointer lesson', async () => {
        await assertSucceeds(push(ref(teacher('t_alpha'), log('alpha')), ev({ tool: 'class-pointer', by: 't_alpha', s: 'abc123' })));
      });
      await t.test('teacher appends a Class Activities open', async () => {
        await assertSucceeds(push(ref(teacher('t_alpha'), log('alpha')), ev({ tool: 'class-activities', by: 't_alpha' })));
      });
      await t.test('teacher cannot log a game, or for another class, or as someone else', async () => {
        await assertFails(push(ref(teacher('t_alpha'), log('alpha')), ev({ tool: 'game', by: 't_alpha', game: 'game-show' })));
        await assertFails(push(ref(teacher('t_alpha'), log('beta')), ev({ tool: 'class-pointer', by: 't_alpha' })));
        await assertFails(push(ref(teacher('t_alpha'), log('alpha')), ev({ tool: 'class-pointer', by: 't_beta' })));
      });
      await t.test('inactive teacher, signed-out visitor and a student cannot log a lesson', async () => {
        await assertFails(push(ref(teacher('t_off'), log('alpha')), ev({ tool: 'class-pointer', by: 't_off' })));
        await assertFails(push(ref(dbOf(null), log('alpha')), ev({ tool: 'class-pointer', by: 'x' })));
        await assertFails(push(ref(student('s_a', 'alpha'), log('alpha')), ev({ tool: 'class-pointer', by: 's_a' })));
      });
      await t.test('student of the class appends a game and a Class Activities open', async () => {
        await assertSucceeds(push(ref(student('s_a', 'alpha'), log('alpha')), ev({ tool: 'game', by: 's_a', game: 'game-show' })));
        await assertSucceeds(push(ref(student('s_a', 'alpha'), log('alpha')), ev({ tool: 'class-activities', by: 's_a' })));
      });
      await t.test('student cannot log for another class, as another student, or when not an active member', async () => {
        await assertFails(push(ref(student('s_a', 'alpha'), log('beta')), ev({ tool: 'game', by: 's_a', game: 'gematria' })));
        await assertFails(push(ref(student('s_a', 'alpha'), log('alpha')), ev({ tool: 'game', by: 's_b', game: 'gematria' })));
        await assertFails(push(ref(student('s_off', 'alpha'), log('alpha')), ev({ tool: 'game', by: 's_off', game: 'gematria' })));
        await assertFails(push(ref(student('s_ghost', 'alpha'), log('alpha')), ev({ tool: 'game', by: 's_ghost', game: 'gematria' })));
      });
      await t.test('the record has only the allowed shape and a real server time', async () => {
        const db = student('s_a', 'alpha');
        await assertFails(push(ref(db, log('alpha')), { tool: 'game', by: 's_a', game: 'x', at: 123 }));
        await assertFails(push(ref(db, log('alpha')), ev({ tool: 'game', by: 's_a', game: 'x', name: 'Moshe Cohen' })));
        await assertFails(push(ref(db, log('alpha')), ev({ tool: 'quiz', by: 's_a' })));
        await assertFails(push(ref(db, log('alpha')), ev({ tool: 'game', by: 's_a', game: 'x'.repeat(41) })));
        await assertFails(push(ref(db, log('alpha')), { tool: 'game', by: 's_a', game: 'x' }));
      });
      await t.test('lesson end record: only the class teacher may save it, with a number of boys and feature codes only', async () => {
        const end = (extra) => ev(Object.assign({ tool: 'class-pointer-end', by: 't_alpha', s: 'room1', st: 1700000000000, n: 12, f: 'wb,po' }, extra));
        await assertSucceeds(push(ref(teacher('t_alpha'), log('alpha')), end({})));
        await assertFails(push(ref(teacher('t_alpha'), log('beta')), end({})), 'another class');
        await assertFails(push(ref(student('s_a', 'alpha'), log('alpha')), end({ by: 's_a' })), 'a boy cannot');
        await assertFails(push(ref(teacher('t_alpha'), log('alpha')), end({ n: 1000 })));
        await assertFails(push(ref(teacher('t_alpha'), log('alpha')), end({ f: 'Moshe Cohen' })), 'codes only, no names');
        await assertFails(push(ref(teacher('t_alpha'), log('alpha')), end({ name: 'Moshe' })));
      });
      let key;
      await t.test('append only: nobody can change or delete a record, not even the class teacher', async () => {
        const r = push(ref(teacher('t_alpha'), log('alpha')), ev({ tool: 'class-pointer', by: 't_alpha' }));
        await assertSucceeds(r);
        key = r.key;
        await assertFails(set(ref(teacher('t_alpha'), `${log('alpha')}/${key}`), ev({ tool: 'class-pointer', by: 't_alpha' })));
        await assertFails(remove(ref(teacher('t_alpha'), `${log('alpha')}/${key}`)));
        await assertFails(update(ref(student('s_a', 'alpha'), `${log('alpha')}/${key}`), { by: 's_a' }));
        await assertFails(remove(ref(student('s_a', 'alpha'), log('alpha'))));
        await assertFails(remove(ref(teacher('t_alpha'), log('alpha'))));
      });
      await t.test('reading: only the owner or admin, a principal (whole workspace) and the class teachers', async () => {
        await assertSucceeds(get(ref(owner, log('alpha'))));
        await assertSucceeds(get(ref(dbOf('admin_one'), log('alpha'))));
        await assertSucceeds(get(ref(dbOf('admin_one'), `b3UsageLog/${WS}`)));
        await assertSucceeds(get(ref(teacher('t_alpha'), log('alpha'))));
        await assertSucceeds(get(ref(dbOf('p_one'), `b3UsageLog/${WS}`)));
        await assertFails(get(ref(teacher('t_alpha'), log('beta'))));
        await assertFails(get(ref(teacher('t_alpha'), `b3UsageLog/${WS}`)));
        await assertFails(get(ref(teacher('t_off'), log('alpha'))));
        await assertFails(get(ref(student('s_a', 'alpha'), log('alpha'))));
        await assertFails(get(ref(dbOf(null), log('alpha'))));
        await assertFails(get(ref(dbOf(null), 'b3UsageLog')));
      });
      await t.test('the owner may append but not rewrite either', async () => {
        const r = push(ref(owner, log('alpha')), ev({ tool: 'class-pointer', by: 'owner_uid' }));
        await assertSucceeds(r);
        await assertFails(remove(ref(owner, `${log('alpha')}/${r.key}`)));
      });
    } finally {
      await env.cleanup();
    }
  });
}
