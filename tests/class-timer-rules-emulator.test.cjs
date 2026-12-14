'use strict';
// Class timer (classTimer/<workspace>/<class>), HIGH RISK rules:
//   { state: running|paused, endsAt (running) | remainingMs (paused), durationMs, label?, runId, at, by }
//   Only a teacher of THAT class (or the owner / admins) writes or removes it; the class's active boys and its teachers read
//   it; nobody else. Boys never write it. Fixed fields, sane numbers, `by` is the writer.
// The static check always runs. The real Realtime Database emulator part runs with B3_RUN_RTDB_EMULATOR_TESTS=1 (skipped otherwise).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const FILES = ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json'];
const at = (cls = 'alpha') => `classTimer/b3-2026/${cls}`;

test('classTimer is in all three rules files: teacher-only writes, class-only reads, nothing open above it', () => {
  for (const file of FILES) {
    const rules = JSON.parse(fs.readFileSync(file, 'utf8')).rules;
    const ct = rules.classTimer;
    assert.ok(ct, file + ': classTimer present');
    assert.equal(ct['.read'], undefined, file);
    assert.equal(ct['.write'], undefined, file);
    assert.equal(ct.$workspaceId['.read'], undefined, file);
    assert.equal(ct.$workspaceId['.write'], undefined, file);
    const node = ct.$workspaceId.$classId;
    assert.ok(node['.write'].startsWith('auth != null && auth.token.b3StudentId == null && '), file + ': no boy ever writes the timer');
    assert.ok(node['.write'].endsWith("'/classIds/' + $classId).val() == true)"), file + ': only a teacher of THIS class (or owner/admins)');
    assert.ok(node['.read'].includes('auth.token.b3ClassId == $classId'), file + ': boys read only their own class');
    assert.ok(node['.read'].includes("'/members/' + auth.token.b3StudentId + '/active').val() == true"), file + ': only active members');
    assert.equal(node.$other['.validate'], false, file);
    assert.equal(node.by['.validate'], 'newData.isString() && newData.val() == auth.uid', file);
    // Same permission as the reviewed labFollow state (minus the lab-tool clause).
    const lf = rules.labFollow.$workspaceId.$classId.$toolId.state;
    assert.equal(node['.read'], lf['.read'], file);
    assert.ok(lf['.write'].startsWith(node['.write']), file);
    const text = JSON.stringify(ct);
    if (file.startsWith('staging/')) assert.ok(!/simcha5770|b3-games/.test(text) && text.includes('owner@funtorahtools-staging.test'), file + ': staging uses the fictional owner');
  }
  assert.equal(fs.readFileSync('firebase-rules.json', 'utf8'), fs.readFileSync('firebase-rules.hardened.json', 'utf8'));
});

test('the records the teacher page writes pass the rule shape (class-timer-core.js)', { skip: !fs.existsSync('class-timer-core.js') && 'class-timer-core.js comes with the feature PR' }, () => {
  const core = require('../class-timer-core.js');
  const now = Date.now();
  const recs = [core.start(5, 'Finish page 7', now, 'u'), core.start(120, '', now, 'u')];
  recs.push(core.pause(recs[0], now + 1000), core.resume(core.pause(recs[0], now + 1000), now + 5000), core.addMinute(recs[0], now));
  for (const r of recs) {
    assert.ok(['running', 'paused'].includes(r.state));
    assert.ok(r.state === 'running' ? 'endsAt' in r && !('remainingMs' in r) : 'remainingMs' in r && !('endsAt' in r));
    assert.ok(r.durationMs >= 1000 && r.durationMs <= 7200000);
    assert.ok(r.label.length <= 40);
    assert.match(r.runId, /^[a-z0-9]{6,20}$/);
    if (r.state === 'running') assert.ok(r.endsAt <= now + 7260000 + 5000);
    for (const k of Object.keys(r)) assert.ok(['state', 'endsAt', 'remainingMs', 'durationMs', 'label', 'runId', 'by'].includes(k), k);
  }
});

for (const rulesFile of FILES) {
  const suite = emulatorEnabled ? test : test.skip;
  suite(`classTimer rules: ${rulesFile}`, async (t) => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { get, ref, set, remove, serverTimestamp } = require('firebase/database');
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-class-timer', database: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(rulesFile, 'utf8') } });
    const running = (uid, extra) => ({ state: 'running', endsAt: Date.now() + 300000, durationMs: 300000, label: 'Finish page 7', runId: 'abc123def456', at: serverTimestamp(), by: uid, ...extra });
    const paused = (uid, extra) => ({ state: 'paused', remainingMs: 90000, durationMs: 300000, label: '', runId: 'abc123def456', at: serverTimestamp(), by: uid, ...extra });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database();
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_a'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/alpha/members/s_gone'), { active: false });
        await set(ref(db, 'b3Games/workspaces/b3-2026/classes/beta/members/s_c'), { active: true });
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_alpha'), { active: true, classIds: { alpha: true } });
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_beta'), { active: true, classIds: { beta: true } });
        await set(ref(db, 'b3Games/workspaces/b3-2026/teachers/t_off'), { active: false, classIds: { alpha: true } });
        await set(ref(db, 'b3Games/admins/admin_one'), { active: true });
      });
      const dbOf = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database());
      const teacher = dbOf('t_alpha');
      const boyA = dbOf('u_a', { b3StudentId: 's_a', b3ClassId: 'alpha' });
      const boyC = dbOf('u_c', { b3StudentId: 's_c', b3ClassId: 'beta' });
      const gone = dbOf('u_gone', { b3StudentId: 's_gone', b3ClassId: 'alpha' });
      const mixed = dbOf('t_alpha', { b3StudentId: 's_a', b3ClassId: 'alpha' });

      await t.test('the class teacher starts, pauses, resumes and stops; admins may too', async () => {
        await assertSucceeds(set(ref(teacher, at()), running('t_alpha')));
        await assertSucceeds(set(ref(teacher, at()), paused('t_alpha')));
        const { label, ...noLabel } = running('t_alpha');
        await assertSucceeds(set(ref(teacher, at()), noLabel));
        await assertSucceeds(remove(ref(teacher, at())));
        await assertSucceeds(set(ref(dbOf('admin_one'), at()), running('admin_one')));
      });
      await t.test('the record must have the right shape', async () => {
        await assertFails(set(ref(teacher, at()), running('t_alpha', { state: 'done' })));
        await assertFails(set(ref(teacher, at()), running('t_alpha', { remainingMs: 1000 })));
        await assertFails(set(ref(teacher, at()), paused('t_alpha', { endsAt: Date.now() })));
        await assertFails(set(ref(teacher, at()), running('t_alpha', { endsAt: Date.now() + 3 * 3600000 })));
        await assertFails(set(ref(teacher, at()), running('t_alpha', { durationMs: 8 * 3600000 })));
        await assertFails(set(ref(teacher, at()), paused('t_alpha', { remainingMs: -5 })));
        await assertFails(set(ref(teacher, at()), running('t_alpha', { label: 'x'.repeat(41) })));
        await assertFails(set(ref(teacher, at()), running('t_alpha', { runId: 'BAD ID!' })));
        await assertFails(set(ref(teacher, at()), running('t_alpha', { at: Date.now() + 3600000 })));
        await assertFails(set(ref(teacher, at()), running('someone_else')));
        await assertFails(set(ref(teacher, at()), running('t_alpha', { url: 'https://example.com' })));
        // Changing one field keeps a valid record, so the class teacher may (a boy never may: next test); with no timer there, a lone field is refused.
        await assertSucceeds(set(ref(teacher, at() + '/label'), 'changed'));
        await assertFails(set(ref(teacher, at() + '/label'), 'x'.repeat(41)));
        await assertSucceeds(remove(ref(teacher, at())));
        await assertFails(set(ref(teacher, at() + '/label'), 'changed'));
      });
      await t.test('boys, other teachers, switched-off teachers and visitors can never change the timer', async () => {
        await assertSucceeds(set(ref(teacher, at()), running('t_alpha')));
        for (const [db, uid] of [[boyA, 'u_a'], [boyC, 'u_c'], [gone, 'u_gone'], [mixed, 't_alpha'], [dbOf('t_beta'), 't_beta'], [dbOf('t_off'), 't_off'], [dbOf(null), ''], [dbOf('nobody'), 'nobody']]) {
          await assertFails(set(ref(db, at()), running(uid || 'x')));
          await assertFails(remove(ref(db, at())));
        }
      });
      await t.test('the class\'s active boys and teachers read it; nobody else does', async () => {
        await assertSucceeds(get(ref(boyA, at())));
        await assertSucceeds(get(ref(teacher, at())));
        await assertSucceeds(get(ref(dbOf('admin_one'), at())));
        for (const db of [boyC, gone, dbOf('t_beta'), dbOf('t_off'), dbOf(null), dbOf('nobody')]) await assertFails(get(ref(db, at())));
        await assertFails(get(ref(boyA, 'classTimer/b3-2026')));
        await assertFails(get(ref(teacher, 'classTimer/b3-2026')));
        await assertFails(get(ref(boyA, at('beta'))));
      });
    } finally {
      await env.cleanup();
    }
  });
}
