'use strict';
// A small pretend database with several fictional grades, for the real Class Activities server code (issue #1633). Unit and browser test.
const core = require('../../backend/functions/class-activities-core.cjs');
const OWNER = 'owner@example.test', grant = { 'class-activities': true };
function world(ownerEmail = OWNER) {
  const cls = (name, boys, more) => ({ name, active: true, schoolId: 'main', toolGrants: grant, classPin: 'SECRET-PIN', members: Object.fromEntries(boys.map(b => [b, { active: true, name: 'Boy ' + b }])), ...more });
  const data = { b3Games: { admins: { adm: { active: true } }, students: {}, workspaces: { 'b3-2026': {
    schools: { main: { name: 'Main School' }, other: { name: 'Second School' } },
    teachers: { tB4: { active: true, classIds: { b4et: true } }, tB5: { active: true, classIds: { b5: true } } },
    classes: { et: cls('East Track', ['s1']), wt: cls('West Track', ['s2']), b2: cls('B2', ['s3']), b4et: cls('B4 ET', ['s4']), b4wt: cls('B4 WT', ['s5']), b5: cls('B5 ET Morning', ['s6'], { toolGrants: {} }), b10: cls('B10', ['s7']),
      far: cls('B4', ['s8'], { schoolId: 'other' }), old: cls('B6 last year', ['s9'], { active: false }), arch: cls('B6 archive', ['s10'], { archived: true }), 'TEST-X': cls('Temp Test X', ['s11']), staff: cls('Staff', []) } } } } };
  const at = (p, make) => { const k = p.split('/').filter(Boolean), last = k.pop(); let n = data; for (const x of k) { if (n[x] == null || typeof n[x] !== 'object') { if (!make) return [null]; n[x] = {}; } n = n[x]; } return [n, last]; };
  const copy = v => v == null ? null : JSON.parse(JSON.stringify(v)), reads = [];
  const get = async p => { reads.push(p); const [n, k] = at(p); return n ? copy(n[k]) : null; };
  const set = async (p, v) => { const [n, k] = at(p, true); if (v == null) delete n[k]; else n[k] = copy(v); };
  const transaction = async (p, fn) => { reads.push(p); await null; const [n, k] = at(p, true), real = copy(n[k]); if (real !== null) fn(null); const v = fn(real); if (v == null) { if (v === null) delete n[k]; } else n[k] = copy(v); }; // nothing can come between, as in the real one
  const store = { get, set, transaction, keys: async p => { const [n, k] = at(p); return Object.keys(n && n[k] || {}); }, update: async u => { for (const [p, v] of Object.entries(u)) await set(p, v); }, remove: p => set(p, null), take: async p => { const v = await get(p); await set(p, null); return v; }, oldKeys: async () => [] };
  const files = new Map(), bucket = { file: n => ({ save: async b => { files.set(n, b); }, download: async () => [files.get(n)], delete: async () => { files.delete(n); } }) };
  const accounts = {}; // what the sign-in service knows, by address
  let r = 0, t = Date.now();
  const run = (identity, body) => core.handle({ body, identity, store, bucket, host: 'https://apps.sols.tools', ownerEmail, stagingPassword: false, now: () => ++t, random: n => Buffer.alloc(n, ++r), findAccount: async e => accounts[e] || null });
  return { data, accounts, run, set, get, reads, files, store, bucket };
}
const google = { firebase: { sign_in_provider: 'google.com' } };
const owner = { uid: 'own', email: OWNER, email_verified: true, ...google }, teacher = uid => ({ uid, email: uid + '@example.test', email_verified: true, ...google });
const boy = (id, c) => ({ uid: 'u' + id, b3StudentRole: 'student', b3StudentId: id, b3ClassId: c });
module.exports = { world, owner, teacher, boy, core, OWNER };
