'use strict';
// Role-by-role comparison of TWO Realtime Database rule files over every rule node (read and delete), in the emulator.
// Used to prove the hardened rules do not take away access the live rules give (apart from public access), 2026-12-08.
//   firebase emulators:exec --config firebase.security-test.json --project demo-matrix --only database \
//     "node scripts/rules-role-matrix.cjs <live-rules.json> firebase-rules.hardened.json out.json"
//   node scripts/rules-role-matrix.cjs --report out.json [owner,admin,teacherA ...]   # real losses: live allowed the role, live denied the public, candidate denies
// Roles: owner, admin, teacherA (own class alpha), teacherB (class beta), studentA, studentB, signedInNoRole, anonymous.
// Writes are probed as a delete (set null) so only the .write rule decides, then the data is re-seeded.


const fs = require('fs'); const path = require('path');
const req = m => process.env.DEPS ? require(require.resolve(m, { paths: [process.env.DEPS] })) : require(m);
const { initializeTestEnvironment } = req('@firebase/rules-unit-testing');
const { get, ref, set } = req('firebase/database');
const { parse } = require('./rules-additive-check.cjs');
if (process.argv[2] === '--report') { reportMain(); } else {
const [A, B, OUT] = process.argv.slice(2);
const rulesOf = p => { const j = parse(fs.readFileSync(p, 'utf8')); return JSON.stringify({ rules: j.rules || j }); };
const treeOf = p => { const j = parse(fs.readFileSync(p, 'utf8')); return j.rules || j; };
const W = 'b3Games/workspaces/b3-2026';
const OWNER = { email: 'simcha5770@gmail.com', email_verified: true };
const roles = {
  owner:    c => c.authenticatedContext('owner-uid', OWNER),
  admin:    c => c.authenticatedContext('admin-uid', { email: 'admin@example.test', email_verified: true }),
  teacherA: c => c.authenticatedContext('tA', { email: 'ta@example.test', email_verified: true }),
  teacherB: c => c.authenticatedContext('tB', { email: 'tb@example.test', email_verified: true }),
  studentA: c => c.authenticatedContext('uSA', { b3StudentId: 's1', b3ClassId: 'alpha', b3StudentRole: 'student' }),
  studentB: c => c.authenticatedContext('uSB', { b3StudentId: 's2', b3ClassId: 'beta', b3StudentRole: 'student' }),
  signedInNoRole: c => c.authenticatedContext('uX', {}),
  anonymous: c => c.unauthenticatedContext(),
};
const seed = {
  'b3Games/admins/admin-uid': { active: true, email: 'admin@example.test' },
  'b3Games/students/s1/profile': { name: 'One', active: true },
  'b3Games/students/s2/profile': { name: 'Two', active: true },
  [W + '/teachers/owner-uid']: { active: true, role: 'owner', classIds: { alpha: true, beta: true } },
  [W + '/teachers/tA']: { active: true, role: 'teacher', classIds: { alpha: true } },
  [W + '/teachers/tB']: { active: true, role: 'teacher', classIds: { beta: true } },
  [W + '/teacherStudentIndex/tA/s1']: true, [W + '/teacherStudentIndex/tB/s2']: true,
  [W + '/classes/alpha']: { name: 'Alpha', active: true, teacherIds: { tA: true }, members: { s1: { active: true } }, toolGrants: { 'multiplayer-center': true, chazara: true, 'class-pointer': true, 'posuk-practice': true } },
  [W + '/classes/beta']: { name: 'Beta', active: true, teacherIds: { tB: true }, members: { s2: { active: true } }, toolGrants: { 'multiplayer-center': true } },
  'b3Games/siteSettings/games': { 'multiplayer-center': true },
  'multiplayerCenter/workspaces/b3-2026/lobbyLinks/l1/classes/alpha': true,
  'multiplayerCenter/workspaces/b3-2026/lobbies/l1': { hostClass: 'alpha', createdBy: 'tA' },
  'posukPractice/allowedStudents/s1': true,
};
const UIDW = new Set(['$uid', '$teacherUid', '$adminUid', '$teacherId', '$userId']);
const val = k => k === '$workspaceId' ? 'b3-2026' : k === '$classId' ? 'alpha' : (k === '$studentId' || k === '$sid') ? 's1' : UIDW.has(k) ? 'tA' : k === '$roomId' ? 'r1' : k === '$lobbyId' ? 'l1' : k === '$eventId' ? 'e1' : 'w1';
function nodes(t, p, out) { // every node that carries .read/.write, plus its parents' children
  if (!t || typeof t !== 'object') return;
  const has = ('.read' in t) || ('.write' in t);
  if (has) out.add(p.join('/'));
  for (const k of Object.keys(t)) if (!k.startsWith('.')) nodes(t[k], [...p, k.startsWith('$') ? val(k) : k], out);
}
(async () => {
  const paths = new Set(); nodes(treeOf(A), [], paths); nodes(treeOf(B), [], paths);
  // also the node a few levels in, for wildcard children that carry no rule of their own
  const list = [...paths].filter(Boolean).sort();
  const envs = {};
  for (const [name, file] of [['A', A], ['B', B]]) {
    const env = await initializeTestEnvironment({ projectId: 'demo-matrix-' + name.toLowerCase(), database: { host: '127.0.0.1', port: Number(process.env.PORT || 19100), rules: rulesOf(file) } });
    await env.clearDatabase();
    await env.withSecurityRulesDisabled(async c => { for (const [p, v] of Object.entries(seed)) await set(ref(c.database(), p), v); });
    env.__reseed = async () => { await env.clearDatabase(); await env.withSecurityRulesDisabled(async c => { for (const [p, v] of Object.entries(seed)) await set(ref(c.database(), p), v); }); };
    envs[name] = env;
  }
  const res = {};
  const probe = async (env, role, op, p) => {
    const db = roles[role](env).database();
    try { if (op === 'read') await get(ref(db, p)); else { await set(ref(db, p), null); await env.__reseed(); } return 1; }
    catch (e) { return /permission[ _]denied/i.test(String(e.message || e)) ? 0 : 'E:' + String(e.message || e).slice(0, 60); }
  };
  for (const p of list) for (const role of Object.keys(roles)) for (const op of ['read', 'write']) {
    const a = await probe(envs.A, role, op, p), b = await probe(envs.B, role, op, p);
    (res[p] = res[p] || {})[role + ':' + op] = [a, b];
  }
  fs.writeFileSync(OUT, JSON.stringify(res));
  console.log('probed', list.length, 'paths x', Object.keys(roles).length, 'roles x 2 ops');
  for (const e of Object.values(envs)) await e.cleanup();
})().catch(e => { console.error(e); process.exit(1); });

}
function reportMain() {
  const r = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')); const roles = (process.argv[4] || '').split(',').filter(Boolean);
  const out = [];
  for (const [p, m] of Object.entries(r)) for (const op of ['read', 'write']) {
    const anonLive = m['anonymous:' + op] && m['anonymous:' + op][0]; const lost = [];
    for (const role of ['owner', 'admin', 'teacherA', 'teacherB', 'studentA', 'studentB', 'signedInNoRole']) {
      if (roles.length && !roles.includes(role)) continue;
      const [a, b] = m[role + ':' + op] || [];
      if (a === 1 && b !== 1 && anonLive !== 1) lost.push(role);
    }
    if (lost.length) out.push(p + '  ' + op + '  <- ' + lost.join(' '));
  }
  console.log(out.join('\n')); console.error(out.length + ' lines');
}
