'use strict';
// The staging check of the mivtza, run here on the pretend school with the real server code: its steps really pass, and it removes exactly what it made.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { world, core } = require('./helpers/class-activities-owner-world.cjs'), lib = require('../scripts/staging-mivtza-lib.cjs');
const WS = 'b3Games/workspaces/b3-2026/', html = fs.readFileSync(path.join(__dirname, '../e2e-staging/fixtures/class-activity-approval.html'), 'utf8');
const who = { camp: 'tcamp', rebbi: 'treb', a1: 'test_student_alef', a2: 'test_student_alef2', b1: 'test_student_beis' };
async function staging() {
  const w = world('owner@example.test');
  await w.set(WS + 'classes/TEST-ALEF', { name: 'Test Class Alef', active: true, members: { [who.a1]: { active: true, name: 'A1' } } });
  for (const [t, c] of [['tcamp', 'TEST-BEIS'], ['treb', 'TEST-ALEF'], ['tprin', 'CUSTOM-PRINCIPAL']]) await w.set(WS + 'teachers/' + t, { active: true, classIds: { [c]: true } });
  for (const b of [who.a1, who.a2, who.b1]) await w.set(`b3Games/students/${b}`, { profile: { name: b }, memberships: { 'b3-2026_TEST-ALEF': { active: true, classId: 'TEST-ALEF', workspaceId: 'b3-2026' } } });
  const g = uid => ({ uid, email: uid + '@example.test', email_verified: true, firebase: { sign_in_provider: 'google.com' } }), boy = (b, c) => ({ uid: 'u' + b, b3StudentRole: 'student', b3StudentId: b, b3ClassId: c });
  const people = { camp: g('tcamp'), rebbi: g('treb'), principal: g('tprin'), owner: { ...g('own'), email: 'owner@example.test' } }, db = { get: w.get, patch: async up => { for (const [p, v] of Object.entries(up)) await w.set(p, v); } };
  const boys = ids => { const [a, b, off, far] = [lib.FIRST, lib.SECOND, lib.OFF, lib.FAR].map(i => ids[i]); Object.assign(people, { a1: boy(who.a1, a), a1two: boy(who.a1, b), a2: boy(who.a2, b), a2off: boy(who.a2, off), b1: boy(who.b1, far) }); };
  w.accounts['tprin@example.test'] = { uid: 'tprin', email: 'tprin@example.test', verified: true, google: true, claims: {} };
  const call = async (as, body) => { try { return { status: 200, data: await w.run(people[as], body) }; } catch (e) { if (!Number.isInteger(e.code)) throw e; return { status: e.code, data: { error: e.message } }; } };
  const serve = async url => { const u = new URL(url), r = await core.serve({ id: u.pathname.split('/')[2], token: u.searchParams.get('t'), store: w.store, bucket: w.bucket, now: Date.now, fetchDest: 'iframe' }); assert.equal(r.status, 200); return r.html; };
  return { w, db, who, mails: { principal: 'tprin@example.test' }, waitMs: 0, call, serve, boys, fileGone: async n => !w.files.has(n) };
}
// Empty branches do not exist in the real database.
const prune = v => { if (!v || typeof v !== 'object') return v; const o = {}; for (const k of Object.keys(v).sort()) { const x = prune(v[k]); if (x !== undefined && !(x && typeof x === 'object' && !Object.keys(x).length)) o[k] = x; } return o; };
const all = w => JSON.stringify(prune(w.data));

test('every step passes on the real code, and afterwards the database is exactly as before', async () => {
  const s = await staging(), was = all(s.w), made = await lib.seed({ ...s, run: 'unit01', html }); s.boys(made.ids);
  assert.equal(made.ids.length, 23); const x = { ...s, html, ...made }; await lib.before(x); x.id = await lib.upload(x); assert.deepEqual(await lib.after(x), { approved: 3, pending: 0, sentBack: 1 }); await lib.coordinator(x);
  const c = await lib.clean({ ...s, run: 'unit01', before: made.before }); assert.equal(c.file, 'gone'); assert.equal(all(s.w), was); assert.equal(s.w.files.size, 0);
  await lib.clean({ ...s, run: 'unit01' }); assert.equal(all(s.w), was, 'a second clean changes nothing');
});
test('the same steps pass with the one lock on, as on the live site', async () => {
  const s = await staging(); await s.w.set(WS + 'oneLockSwitch', { on: true, at: 1, by: 'x' }); const was = all(s.w), made = await lib.seed({ ...s, run: 'unit08', html, oneLock: true }); s.boys(made.ids);
  const x = { ...s, html, ...made, oneLock: true }; await lib.before(x); x.id = await lib.upload(x); assert.deepEqual(await lib.after(x), { approved: 3, pending: 0, sentBack: 1 }); await lib.coordinator(x);
  await s.w.set(WS + 'oneLock/' + made.ids[lib.FAR], null); assert.equal((await s.call('b1', { action: 'open', id: x.id })).status, 403, 'nobody opened it: closed, also with the class switch on');
  await lib.clean({ ...s, run: 'unit08', before: made.before }); assert.equal(all(s.w), was);
});
// The same steps with a file that has its own list of acts (also the private one: MIVTZA_FILE=<path>).
const ACTS = '<script type="application/json" id="mivtza-acts">' + JSON.stringify(Array.from({ length: 20 }, (_, i) => 'Kind act number ' + (i + 1))) + '</script>';
for (const [what, own] of [['a made-up list of acts', html.replace('</body>', () => ACTS + '</body>')], ...(process.env.MIVTZA_FILE ? [['the private file', fs.readFileSync(process.env.MIVTZA_FILE, 'utf8')]] : [])]) test('every step passes with ' + what, async () => {
  assert.ok(own.includes('id="mivtza-acts"')); const s = await staging(), was = all(s.w), made = await lib.seed({ ...s, run: 'unit09', html: own }); s.boys(made.ids); const x = { ...s, html: own, ...made };
  await lib.before(x); x.id = await lib.upload(x); assert.deepEqual(await lib.after(x), { approved: 3, pending: 0, sentBack: 1 }); await lib.coordinator(x); await lib.clean({ ...s, run: 'unit09', before: made.before }); assert.equal(all(s.w), was);
});
test('it also cleans up exactly after stopping anywhere: at every single call, or with only the file saved', async () => {
  for (let stop = 1, finished = false; !finished; stop += 1) {
    const s = await staging(), was = all(s.w), made = await lib.seed({ ...s, run: 'unit02', html }); s.boys(made.ids); let n = 0;
    const x = { ...s, html, ...made, call: (a, b) => { if (++n >= stop) throw new Error('cut off'); return s.call(a, b); } };
    try { await lib.before(x); x.id = await lib.upload(x); await lib.after(x); await lib.coordinator(x); finished = true; } catch (e) { assert.match(e.message, /cut off/); }
    await lib.clean({ ...s, run: 'unit02', before: made.before }); assert.equal(all(s.w), was, 'stopped at call ' + stop); assert.equal(s.w.files.size, 0);
  }
  const s = await staging(), was = all(s.w), made = await lib.seed({ ...s, run: 'unit03', html }), up = s.w.store.update; s.w.store.update = async () => { throw new Error('down'); };
  assert.equal((await s.call('camp', { action: 'campaignCreate', name: 'x', html })).status, 503); s.w.store.update = up; assert.equal(s.w.files.size, 1);
  await lib.clean({ ...s, run: 'unit03', before: made.before }); assert.equal(all(s.w), was); assert.equal(s.w.files.size, 0);
});
test('it refuses to start over somebody else\'s records, and never removes them', async () => {
  for (const p of ['campaign', 'campaignActivity', 'campaignHistory', 'campaignReader']) { const s = await staging(); await s.w.set('teacherAddons/' + p, { id: 'x', uid: 'other' }); const was = all(s.w); await assert.rejects(lib.seed({ ...s, run: 'unit04', html }), /not touched/); await lib.clean({ ...s, run: 'unit04' }); assert.equal(all(s.w), was); }
  const s = await staging(), id = lib.idsOf('unit05')[3]; await s.w.set(WS + 'classes/' + id, { name: 'B2', active: true }); await assert.rejects(lib.clean({ ...s, run: 'unit05' }), /not from this run/); assert.ok(await s.w.get(WS + 'classes/' + id));
  const t = await staging(); await t.w.set(WS + 'oneLockSwitch', { on: true }); await assert.rejects(lib.seed({ ...t, run: 'unit06', html }), /NOT VERIFIED/); assert.throws(() => lib.idsOf('../x'));
});
test('a broken server is noticed: the check is not a rubber stamp', async () => {
  const s = await staging(), made = await lib.seed({ ...s, run: 'unit07', html }); s.boys(made.ids); const x = { ...s, html, ...made, call: async (a, b) => a === 'rebbi' && b.action === 'campaignReport' ? { status: 200, data: {} } : s.call(a, b) };
  await assert.rejects(lib.before(x), /campaignReport by rebbi/); x.call = s.call; x.id = await lib.upload(x); x.serve = async () => '<html>other</html>'; await assert.rejects(lib.after(x), /not the uploaded one/);
});
test('staging only', () => {
  const code = ['scripts/staging-mivtza-lib.cjs', 'scripts/staging-mivtza-check.cjs', 'e2e-staging/class-activities-campaign.spec.ts'].map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
  assert.doesNotMatch(code, /b3-games|sols\.tools|negri|@gmail/i); assert.doesNotMatch(code, /firebase deploy|functions deploy/);
});
