'use strict';
// One lock, step 2: the new place for a class's time slots, b3Games/workspaces/<w>/oneLock/<classId>.
// Boys read only their own classes, teachers only theirs, and nobody writes from a browser (only the server will, in step 3).
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config firebase.security-test.json --project demo-ftt-security --only database "node --test tests/one-lock-rules-emulator.test.cjs"
// The static part at the bottom runs everywhere, without the emulator.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const enabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const FILES = ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json'];
const W = 'b3Games/workspaces/b3-2026';
const at = (c) => `${W}/oneLock/${c}`;
// The record shape shared/one-lock.js reads (see docs/ONE-LOCK-PLAN.md).
const slots = {
  class: { every: { s1: { start: '10:15', end: '10:30', open: { recess: { on: true, at: 1, by: 'T' } }, items: { chess: { on: false, at: 1, by: 'T' } } } } },
  free: { every: { s1: { start: '16:00', end: '24:00', open: { learning: { on: true, at: 1, by: 'T' } } } } },
  groups: { chess: 'recess' },
  now: { n1: { who: 'boys', boys: { both: true }, items: { chess: true }, at: 1, until: 2, by: 'T' } },
};

for (const file of FILES) {
  (enabled ? test : test.skip)(`one-lock slots rules: ${file}`, async (t) => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { get, ref, set, update, remove } = require('firebase/database');
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-one-lock', database: { host: '127.0.0.1', port, rules: fs.readFileSync(file, 'utf8') } });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database(), on = { active: true };
        const data = {
          [`${W}/classes/am`]: { name: 'Am', active: true, teacherIds: { t_am: true, t_co: true }, members: { both: on, left: { active: false }, dropped: on } },
          [`${W}/classes/pm`]: { name: 'Pm', active: true, teacherIds: { t_pm: true }, members: { both: on, pmonly: on, left: on, dropped: on } },
          [`${W}/classes/old`]: { name: 'Old', active: false, teacherIds: { t_am: true }, members: { both: on } },
          [`${W}/teachers/t_am`]: { active: true, role: 'teacher', classIds: { am: true, old: true } },
          [`${W}/teachers/t_co`]: { active: true, role: 'teacher', classIds: { am: true } },
          [`${W}/teachers/t_pm`]: { active: true, role: 'teacher', classIds: { pm: true } },
          [`${W}/teachers/t_off`]: { active: false, role: 'teacher', classIds: { am: true } },
          [`${W}/teachers/t_named`]: { active: true, role: 'teacher', classIds: { am: true } }, // listed on his side only, not in the class's teacherIds
          'b3Games/admins/boss': { active: true }, 'b3Games/admins/exboss': { active: false },
          'b3Games/students/both/memberships': { 'b3-2026_am': on, 'b3-2026_pm': on, 'b3-2026_old': on },
          'b3Games/students/pmonly/memberships': { 'b3-2026_pm': on },
          'b3Games/students/left/memberships': { 'b3-2026_am': on, 'b3-2026_pm': on },
          'b3Games/students/dropped/memberships': { 'b3-2026_am': { active: false }, 'b3-2026_pm': on },
          [at('am')]: slots, [at('pm')]: slots, [at('old')]: slots,
        };
        for (const [p, v] of Object.entries(data)) await set(ref(db, p), v);
      });
      const as = (uid, claims) => env.authenticatedContext(uid, claims || {}).database();
      const boy = (id, cls = 'pm') => as('u_' + id, { b3StudentId: id, b3ClassId: cls, b3StudentRole: 'student' });
      const visitor = env.unauthenticatedContext().database();

      await t.test('a boy reads the slots of every class he is in, from whichever class he signed in to', async () => {
        for (const signedIn of ['am', 'pm']) for (const c of ['am', 'pm']) await assertSucceeds(get(ref(boy('both', signedIn), at(c))));
        await assertSucceeds(get(ref(boy('pmonly'), at('pm'))));
        await assertSucceeds(get(ref(boy('both'), at('am') + '/now')));
      });
      await t.test('a boy never reads a class he is not in, has left or that is switched off, nor the list of all classes', async () => {
        await assertFails(get(ref(boy('pmonly'), at('am'))));
        await assertFails(get(ref(boy('left'), at('am'))));
        await assertFails(get(ref(boy('dropped'), at('am'))));
        await assertFails(get(ref(boy('both'), at('old'))));
        await assertFails(get(ref(boy('both'), `${W}/oneLock`)));
        await assertFails(get(ref(as('u_x', { b3StudentId: 'pmonly', b3ClassId: 'am', b3StudentRole: 'student' }), at('am'))));
        await assertFails(get(ref(visitor, at('am'))));
        await assertFails(get(ref(as('nobody'), at('am'))));
      });
      await t.test('a teacher (and a co-teacher) reads his own classes only', async () => {
        for (const who of ['t_am', 't_co']) await assertSucceeds(get(ref(as(who), at('am'))));
        await assertSucceeds(get(ref(as('t_pm'), at('pm'))));
        await assertFails(get(ref(as('t_am'), at('pm'))));
        await assertFails(get(ref(as('t_am'), at('old'))));
        await assertFails(get(ref(as('t_off'), at('am'))));
        await assertFails(get(ref(as('t_named'), at('am'))));
        await assertFails(get(ref(as('t_am'), `${W}/oneLock`)));
      });
      // Admins read through the blanket b3Games read of the live rules. The repo's staging file is out of date and lacks it
      // (PR 1134 brings it up to date), so this one check runs on the live and hardened files only.
      await t.test('admins read every class; a switched-off admin cannot', { skip: file.startsWith('staging/') && 'staging file lacks the live admin read' }, async () => {
        await assertSucceeds(get(ref(as('boss'), `${W}/oneLock`)));
        await assertFails(get(ref(as('exboss'), at('am'))));
      });
      await t.test('nobody writes from a browser: not a boy, not a teacher, not an admin (only the server will)', async () => {
        const who = [boy('both', 'am'), boy('both'), as('t_am'), as('t_co'), as('t_pm'), as('boss'), as('exboss'), visitor];
        for (const db of who) {
          await assertFails(set(ref(db, at('am')), slots));
          await assertFails(set(ref(db, at('new')), slots));
          await assertFails(update(ref(db, at('am') + '/now/n2'), { who: 'class', items: { chess: true }, at: 1, until: 2, by: 'T' }));
          await assertFails(set(ref(db, at('am') + '/class/every/s1/open/recess/on'), false));
          await assertFails(remove(ref(db, at('am'))));
          await assertFails(set(ref(db, `${W}/oneLock`), null));
        }
      });
      await t.test('the slots still there after all those refused writes', async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          const snap = await get(ref(ctx.database(), at('am')));
          assert.deepEqual(snap.val(), slots);
        });
      });
    } finally { await env.cleanup(); }
  });
}

// Static checks: no emulator needed.
const rules = (f) => JSON.parse(fs.readFileSync(f, 'utf8')).rules;
const node = (f) => rules(f).b3Games.workspaces.$workspaceId.oneLock;
test('oneLock is in the live, hardened and staging rules, the same in each, and only the server writes it', () => {
  const live = node('firebase-rules.json');
  for (const f of FILES) {
    const n = node(f);
    assert.deepEqual(Object.keys(n), ['$classId'], f);
    assert.deepEqual(Object.keys(n.$classId).sort(), ['.read', '.write'], f);
    assert.equal(n.$classId['.write'], false, f);
    assert.equal(n.$classId['.read'], live.$classId['.read'], f);
  }
});
test('oneLock is outside the class record, so whole-class reads never download it', () => {
  for (const f of FILES) assert.equal(rules(f).b3Games.workspaces.$workspaceId.classes.$classId.oneLock, undefined, f);
});
test('the read rule needs a real class: boys by membership, teachers by both teacher lists', () => {
  const r = node('firebase-rules.json').$classId['.read'];
  for (const piece of [
    "auth.token.b3ClassId == $classId",
    "'/members/' + auth.token.b3StudentId + '/active').val() != false",
    "'/memberships/' + $workspaceId + '_' + $classId + '/active').val() == true",
    "'/classIds/' + $classId).val() == true",
    "'/teacherIds/' + auth.uid).val() == true",
    "'/classes/' + $classId + '/active').val() != false",
  ]) assert.ok(r.includes(piece), piece);
  assert.ok(!/\btrue\s*$|^\s*true\b|auth != null\s*\)?\s*$/.test(r), 'no open read');
});
// Step 5: the server's lock checks read it too, through one-lock-server.cjs, and only while the switch is on (tests/one-lock-server.test.cjs).
test('only the teacher\'s settings page, its save and the server lock checks (switch on) use the new place; nothing a boy uses (switch day must change this test on purpose)', () => {
  const { spawnSync } = require('node:child_process');
  const r = spawnSync('git', ['grep', '-l', '-e', 'oneLock/', '-e', '/oneLock', '--', '*.js', '*.cjs', '*.html', '*.mjs'], { encoding: 'utf8' });
  assert.ok(r.status === 0 || r.status === 1, 'git grep failed: ' + r.stderr);
  const hits = r.stdout.split('\n').filter(Boolean).filter(p => !p.startsWith('tests/'));
  // Step 6: a boy's pages only watch the "changed" mark of his own classes (shared/one-lock-client.js) to ask the server again at once.
  assert.deepEqual(hits.sort(), ['backend/functions-staging/one-lock-save-core.cjs', 'backend/functions-staging/one-lock-server.cjs', 'backend/functions-staging/one-lock-status-core.cjs', 'backend/functions/one-lock-save-core.cjs', 'backend/functions/one-lock-server.cjs', 'backend/functions/one-lock-status-core.cjs', 'one-lock-editor.js',
    'scripts/staging-mivtza-lib.cjs', // a staging-only check script: it sets the lock of its own made-up classes; no page loads it
    'shared/one-lock-client.js']);
});
