'use strict';
// A small pretend database with two fictional classes, for the real Class Activities server code. Used by the unit and the browser test.
const core = require('../../backend/functions/class-activities-core.cjs');
function world() {
  const grant = { 'class-activities': true };
  const data = { b3Games: { students: { s1: { profile: { name: 'Avi' } }, s2: { profile: { name: 'Ben' } }, s3: { profile: { name: 'Chaim' } } }, workspaces: { 'b3-2026': {
    teachers: { tA: { active: true, classIds: { cA: true } }, tB: { active: true, classIds: { cB: true } }, both: { active: true, classIds: { cA: true, cB: true } } },
    classes: { cA: { active: true, toolGrants: grant, members: { s1: { active: true }, s2: { active: true } } }, cB: { active: true, toolGrants: grant, members: { s3: { active: true } } }, cC: { active: true, toolGrants: grant, members: { s4: { active: true } } } } } } } };
  const at = (p, make) => { const k = p.split('/').filter(Boolean), last = k.pop(); let n = data; for (const x of k) { if (n[x] == null || typeof n[x] !== 'object') { if (!make) return [null]; n[x] = {}; } n = n[x]; } return [n, last]; };
  const copy = v => v == null ? null : JSON.parse(JSON.stringify(v));
  const get = async p => { const [n, k] = at(p); return n ? copy(n[k]) : null; };
  const set = async (p, v) => { const [n, k] = at(p, true); if (v == null) delete n[k]; else n[k] = copy(v); };
  // Like the real database: the first try sees nothing, then the real value.
  const transaction = async (p, fn) => { const real = await get(p); if (real !== null) fn(null); const v = fn(real); if (v !== undefined) await set(p, v); };
  const clock = { t: Date.parse('2027-01-13T15:00:00Z') };
  const store = { get, set, transaction, update: async u => { for (const [p, v] of Object.entries(u)) await set(p, v); }, remove: p => set(p, null), take: async p => { const v = await get(p); await set(p, null); return v; }, oldKeys: async () => [] };
  const files = new Map(), bucket = { file: n => ({ save: async b => { files.set(n, b); }, download: async () => [files.get(n)], delete: async () => { files.delete(n); } }) };
  let r = 0;
  const run = (identity, body) => core.handle({ body, identity, store, bucket, host: 'https://apps.sols.tools', ownerEmail: '', stagingPassword: false, now: () => clock.t, random: n => Buffer.alloc(n, ++r) });
  return { data, run, clock, set, store, bucket, node: () => data.classActivityApprovals && data.classActivityApprovals['b3-2026'] };
}
const teacher = uid => ({ uid, firebase: { sign_in_provider: 'google.com' } }), boy = (id, c = 'cA') => ({ uid: 'u' + id, b3StudentRole: 'student', b3StudentId: id, b3ClassId: c });
module.exports = { world, teacher, boy, core };
