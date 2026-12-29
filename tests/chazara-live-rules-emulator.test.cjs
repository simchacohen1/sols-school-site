'use strict';
// Chazara "Live now" mic status, class-scoped (owner approved for staging, 27 Dec 2026; docs/CHAZARA-LIVE-ROSTER-PRIVACY.md):
//   b3Games/workspaces/<w>/chazaraLive/<classId>/<boy>/<tab> = { s, v, at }
// Only the teachers of THAT class (plus the owner and active admins) read it; only the boy writes, only under the class he
// signed in to, only while he is an active member; only s/v/at with server time. A teacher of the boy's OTHER class is refused.
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config firebase.security-test.json --project demo-ftt-security --only database "node --test tests/chazara-live-rules-emulator.test.cjs"
// Prints the full role-by-role matrix (who / action / path / expected / got) for each rules file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const enabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const FILES = ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json'];
const W = 'b3Games/workspaces/b3-2026';
const L = (c, s, t) => `${W}/chazaraLive/${c}${s ? '/' + s : ''}${t ? '/' + t : ''}`;
const TAB = 'tabc123def45';

for (const file of FILES) {
  (enabled ? test : test.skip)(`chazaraLive class-scoped rules: ${file}`, async () => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { get, ref, set, serverTimestamp } = require('firebase/database');
    const env = await initializeTestEnvironment({ projectId: 'demo-chazara-live-' + FILES.indexOf(file), database: { host: '127.0.0.1', port, rules: fs.readFileSync(file, 'utf8') } });
    const ownerEmail = file.startsWith('staging/') ? 'owner@funtorahtools-staging.test' : 'simcha5770@gmail.com';
    const rows = [];
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database(), on = { active: true };
        const seed = {
          'b3Games/admins/admin': on,
          'b3Games/admins/oldAdmin': { active: false },
          [`${W}/teachers/tA`]: { active: true, classIds: { alpha: true } },        // teacher of alpha
          [`${W}/teachers/tB`]: { active: true, classIds: { beta: true } },         // teacher of beta: s1 is in both classes
          [`${W}/teachers/tC`]: { active: true, classIds: { gamma: true } },        // unrelated teacher
          [`${W}/teachers/tOld`]: { active: false, classIds: { alpha: true } },     // inactive teacher of alpha
          [`${W}/teacherStudentIndex/tA/s1`]: true, [`${W}/teacherStudentIndex/tB/s1`]: true,
          [`${W}/classes/alpha`]: { active: true, members: { s1: on, s2: on, s3: { active: false } } },
          [`${W}/classes/beta`]: { active: true, members: { s1: on } },
          [`${W}/classes/closed`]: { active: false, members: { s4: on } },
          [L('alpha', 's2', TAB)]: { s: 'on', v: true, at: 1 },
          [L('beta', 's1', TAB)]: { s: 'on', v: true, at: 1 },
        };
        for (const [p, v] of Object.entries(seed)) await set(ref(db, p), v);
      });
      const who = {
        owner: env.authenticatedContext('owner', { email: ownerEmail, email_verified: true }),
        admin: env.authenticatedContext('admin', { email: 'admin@example.test', email_verified: true }),
        inactiveAdmin: env.authenticatedContext('oldAdmin', { email: 'old@example.test', email_verified: true }),
        teacherA: env.authenticatedContext('tA', { email: 'ta@example.test', email_verified: true }),
        teacherB_otherClassOfSameBoy: env.authenticatedContext('tB', { email: 'tb@example.test', email_verified: true }),
        teacherC_unrelated: env.authenticatedContext('tC', { email: 'tc@example.test', email_verified: true }),
        inactiveTeacherA: env.authenticatedContext('tOld', { email: 'old-t@example.test', email_verified: true }),
        boy_s1_inAlpha: env.authenticatedContext('u1', { b3StudentId: 's1', b3ClassId: 'alpha', b3StudentRole: 'student' }),
        boy_s1_inBeta: env.authenticatedContext('u1b', { b3StudentId: 's1', b3ClassId: 'beta', b3StudentRole: 'student' }),
        boy_s2_inAlpha: env.authenticatedContext('u2', { b3StudentId: 's2', b3ClassId: 'alpha', b3StudentRole: 'student' }),
        boy_s3_inactiveMember: env.authenticatedContext('u3', { b3StudentId: 's3', b3ClassId: 'alpha', b3StudentRole: 'student' }),
        boy_s4_closedClass: env.authenticatedContext('u4', { b3StudentId: 's4', b3ClassId: 'closed', b3StudentRole: 'student' }),
        signedInNoRole: env.authenticatedContext('nobody', {}),
        anonymous: env.unauthenticatedContext(),
      };
      const good = () => ({ s: 'on', v: true, at: serverTimestamp() });
      async function check(role, action, path, expectAllowed, value) {
        const db = who[role].database();
        const op = action === 'read' ? get(ref(db, path)) : set(ref(db, path), value);
        let got;
        try { await (expectAllowed ? assertSucceeds(op) : assertFails(op)); got = expectAllowed; }
        catch (e) { got = !expectAllowed; rows.push({ role, action, path: path.replace(W + '/', ''), expected: expectAllowed ? 'ALLOW' : 'DENY', got: got ? 'ALLOW' : 'DENY' }); throw new Error(`${file}: ${role} ${action} ${path}: expected ${expectAllowed ? 'allowed' : 'denied'} (${e.message})`); }
        rows.push({ role, action, path: path.replace(W + '/', ''), expected: expectAllowed ? 'ALLOW' : 'DENY', got: got ? 'ALLOW' : 'DENY' });
      }

      // ---- Reads: only alpha's own teachers, the owner and active admins read alpha.
      await check('teacherA', 'read', L('alpha'), true);
      await check('teacherA', 'read', L('alpha', 's2'), true);
      await check('teacherA', 'read', L('beta'), false);                       // s1's status in his other class
      await check('teacherA', 'read', L('beta', 's1'), false);
      await check('teacherB_otherClassOfSameBoy', 'read', L('beta'), true);
      await check('teacherB_otherClassOfSameBoy', 'read', L('alpha'), false);  // teaches s1, but not in alpha
      await check('teacherB_otherClassOfSameBoy', 'read', L('alpha', 's1'), false);
      await check('teacherC_unrelated', 'read', L('alpha'), false);
      await check('inactiveTeacherA', 'read', L('alpha'), false);
      await check('owner', 'read', L('alpha'), true);
      await check('owner', 'read', `${W}/chazaraLive`, true);
      await check('admin', 'read', L('alpha'), true);
      await check('inactiveAdmin', 'read', L('alpha'), false);
      await check('teacherA', 'read', `${W}/chazaraLive`, false);              // no read of every class
      for (const r of ['boy_s1_inAlpha', 'boy_s2_inAlpha', 'signedInNoRole', 'anonymous']) {
        await check(r, 'read', L('alpha'), false);
        await check(r, 'read', L('alpha', 's2'), false);
      }
      await check('boy_s2_inAlpha', 'read', L('alpha', 's2', TAB), false);     // not even his own (nothing to read back)

      // ---- Writes: the boy, his own folder, the class he signed in to, active member of an active class.
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), true, good());
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', 'tzz9yy8xx7'), true, { s: 'paused', v: false, at: serverTimestamp() });   // a second tab
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), true, null);                          // removes his own entry
      await check('boy_s1_inAlpha', 'write', L('beta', 's1', TAB), false, good());                        // wrong class for this sign-in
      await check('boy_s1_inBeta', 'write', L('beta', 's1', TAB), true, good());                          // same boy, signed in to beta
      await check('boy_s1_inAlpha', 'write', L('alpha', 's2', TAB), false, good());                       // another boy's folder
      await check('boy_s1_inAlpha', 'write', L('alpha', 's2', TAB), false, null);                         // nor delete it
      await check('boy_s3_inactiveMember', 'write', L('alpha', 's3', TAB), false, good());
      await check('boy_s4_closedClass', 'write', L('closed', 's4', TAB), false, good());
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), false, { s: 'on', v: true, at: 1234 });                   // fake time
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), false, { s: 'on', v: true, at: serverTimestamp(), c: 'alpha' }); // extra field
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), false, { s: 'on', v: true, at: serverTimestamp(), audio: 'x' }); // no audio/samples
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), false, { s: 'on', at: serverTimestamp() });               // missing v
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), false, { s: 'shouting', v: true, at: serverTimestamp() }); // bad state
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', TAB), false, { s: 'on', v: 'yes', at: serverTimestamp() });    // v not true/false
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1', 'Bad/Id'.replace('/', '_')), false, good());                   // tab id pattern
      await check('boy_s1_inAlpha', 'write', L('alpha', 's1'), false, { [TAB]: { s: 'on', v: true, at: serverTimestamp() } });  // whole folder at once
      await check('boy_s1_inAlpha', 'write', L('alpha'), false, null);
      // Teachers never write it; nor anyone without a boy's sign-in.
      for (const r of ['teacherA', 'teacherB_otherClassOfSameBoy', 'teacherC_unrelated', 'signedInNoRole', 'anonymous']) {
        await check(r, 'write', L('alpha', 's2', TAB), false, good());
        await check(r, 'write', L('alpha', 's2', TAB), false, null);
      }
      // The owner and active admins may clear it (like daveningLive), e.g. to tidy up.
      await check('admin', 'write', L('alpha', 's2', TAB), true, null);
      await check('owner', 'write', L('beta'), true, null);
    } finally {
      console.log(`\nchazaraLive role matrix — ${file}\n` + rows.map(r => `${r.got === r.expected ? 'ok ' : 'BAD'} ${r.expected.padEnd(5)} ${r.role.padEnd(29)} ${r.action.padEnd(5)} ${r.path}`).join('\n'));
      await env.cleanup();
    }
  });
}

// Static part: runs everywhere, without the emulator.
test('chazaraLive is in all three rules files and the drift baseline, and grants nothing above it', () => {
  const reviewed = JSON.parse(fs.readFileSync('security/reviewed-permission-expressions.json', 'utf8')).permissions.map(p => p.path + '|' + p.permission);
  for (const p of ['/b3Games/workspaces/$workspaceId/chazaraLive|.write', '/b3Games/workspaces/$workspaceId/chazaraLive/$classId|.read', '/b3Games/workspaces/$workspaceId/chazaraLive/$classId/$studentId/$tab|.write']) assert.ok(reviewed.includes(p), p);
  for (const f of FILES) {
    const r = JSON.parse(fs.readFileSync(f, 'utf8')).rules;
    assert.equal(r.b3Games.workspaces['.read'], undefined, f);
    assert.equal(r.b3Games.workspaces.$workspaceId['.read'], undefined, f);
    assert.equal(r.b3Games.workspaces.$workspaceId['.write'], undefined, f);
    assert.ok(r.b3Games.workspaces.$workspaceId.chazaraLive, f);
  }
});
