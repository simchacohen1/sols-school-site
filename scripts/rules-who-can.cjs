'use strict';
// Which sign-ins may read/write a path under the hardened rules? Synthetic data only.
//   firebase emulators:exec --config firebase.security-test.json --project demo-b3-security --only database "node scripts/rules-who-can.cjs path1 path2 ..."
const fs = require('node:fs');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { get, ref, set } = require('firebase/database');
const W = 'b3Games/workspaces/b3-2026';
(async () => {
  const rules = fs.readFileSync(process.env.RULES_FILE || 'firebase-rules.hardened.json', 'utf8');
  const env = await initializeTestEnvironment({ projectId: 'demo-who-can', database: { host: '127.0.0.1', port: 19100, rules } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.database();
    const d = {
      'b3Games/admins/admin_one': { active: true },
      'b3Games/students/synthetic_one/profile': { name: 'One', active: true, classId: 'alpha' },
      'b3Games/students/synthetic_one/memberships/b3-2026_alpha': { workspaceId: 'b3-2026', classId: 'alpha', active: true },
      [`${W}/classes/alpha`]: { name: 'Alpha', active: true, members: { synthetic_one: { active: true, name: 'One', studentId: 'synthetic_one' } }, toolGrants: { chazara: true, 'class-pointer': true } },
      [`${W}/classes/beta`]: { name: 'Beta', active: true, members: {} },
      [`${W}/teachers/teacher_alpha`]: { active: true, classIds: { alpha: true } },
    };
    for (const [p, v] of Object.entries(d)) await set(ref(db, p), v);
  });
  const who = {
    anonymous: env.unauthenticatedContext().database(),
    'student(alpha)': env.authenticatedContext('s1', { b3StudentId: 'synthetic_one', b3ClassId: 'alpha', b3StudentRole: 'student' }).database(),
    'teacher(alpha)': env.authenticatedContext('teacher_alpha', { email: 'ta@example.test', email_verified: true }).database(),
    admin: env.authenticatedContext('admin_one', { email: 'ad@example.test', email_verified: true }).database(),
    owner: env.authenticatedContext('owner', { email: 'simcha5770@gmail.com', email_verified: true }).database(),
  };
  for (const p of process.argv.slice(2)) {
    const row = [];
    for (const [n, db] of Object.entries(who)) {
      const r = await get(ref(db, p)).then(() => 'read', () => '--');
      const w = await set(ref(db, p + '/__probe'), { x: 1 }).then(() => 'WRITE', () => '--');
      row.push(`${n}:${r}/${w}`);
    }
    console.log(p.padEnd(62), row.join('  '));
  }
  await env.cleanup();
})();
