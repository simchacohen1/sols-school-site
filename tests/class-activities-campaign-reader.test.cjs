'use strict';
// One coordinator may read the mivtza's report, and nothing else (issue #1705, docs/class-activities-campaign.md). Fictional only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { school, FILE, WS, me, teacher, boy } = require('./helpers/class-activities-campaign-world.cjs');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const code = (p, c) => assert.rejects(p, e => { assert.equal(e.code ?? 403, c, e.message); return true; });
const R = 'teacherAddons/campaignReader', coord = teacher('coord'), stranger = teacher('nobody'), EMAIL = coord.email;
const account = (who, more) => ({ uid: who.uid, email: who.email, verified: true, google: true, disabled: false, claims: {}, ...more });
const snap = w => JSON.stringify(w.data);

async function started() {
  const s = await school(), id = await s.give();
  await s.send(id, 'a0', 'sec01', 'e1', 'I helped'); await s.send(id, 'both', 'sec02', 'e2', 'I shared'); await s.send(id, 'a22', 'sec23', 'e3', 'I called');
  await s.decide(id, 'sec01', 'a0', 'e1', 'approve'); await s.decide(id, 'sec23', 'a22', 'e3', 'sendBack', 'r22', 1, 'Whom?');
  s.w.accounts[EMAIL] = account(coord);
  const add = (email = EMAIL, who = me) => s.w.run(who, { action: 'campaignReader', email }), remove = (who = me) => s.w.run(who, { action: 'campaignReader', remove: true });
  return { ...s, id, add, remove };
}

test('the coordinator reads the same report as the owner, with names and the whole spreadsheet, and nothing is written', async () => {
  const { w, report, add } = await started(); await code(report('', coord), 404);
  assert.equal((await report()).reader, null); const r = await add('  ' + EMAIL.toUpperCase()); assert.equal(r.reader.email, EMAIL); assert.deepEqual(Object.keys(r.reader).sort(), ['at', 'email']);
  const before = snap(w);
  for (const detail of ['', 'sec01', 'all']) {
    const { at, reader, ...his } = await report(detail), { at: _, viewOnly, ...theirs } = await report(detail, coord);
    assert.deepEqual(theirs, his); assert.equal(viewOnly, true); assert.equal(reader.email, EMAIL);
  }
  const all = await report('all', coord); assert.deepEqual(all.totals.approved + all.totals.pending + all.totals.sentBack, 3); assert.ok(all.entries.some(e => e.name || e.studentId === 'a22'));
  await code(report('b10', coord), 404); await code(report('../x', coord), 400); assert.equal(snap(w), before);
});

test('every other request by the coordinator is refused, and changes nothing', async () => {
  const { w, id, add, remove } = await started(); await add(); const before = snap(w), entry = { classId: 'sec01', studentId: 'a0', entryId: 'e1', rev: 1 };
  const asks = [
    { action: 'mine' }, { action: 'distribution' }, { action: 'distribution', campaign: true }, { action: 'campaignCreate', name: 'x', html: FILE }, { action: 'assign', id, add: ['sec01'] }, { action: 'assign', id, remove: ['sec01'] },
    { action: 'campaignReader', email: stranger.email }, { action: 'campaignReader', remove: true }, { action: 'upload', name: 'x', classIds: ['sec01'], html: FILE }, { action: 'update', id, name: 'x' }, { action: 'update', id, hidden: true }, { action: 'update', id, archived: true },
    { action: 'delete', id }, { action: 'resetProgress', id, classId: 'sec01' }, { action: 'progress', id, classId: 'sec01' }, { action: 'folderSave', name: 'x' }, { action: 'folderDelete', id: 'fd_abcdefgh' }, { action: 'preview', html: FILE },
    { action: 'list', classId: 'sec01' }, { action: 'open', id, classId: 'sec01' }, { action: 'check', id, classId: 'sec01' }, { action: 'use', id, classId: 'sec01' }, { action: 'keepGame', id, classId: 'sec01' }, { action: 'report', classId: 'sec01' }, { action: 'answers', id, classId: 'sec01', studentId: 'a0' },
    { action: 'approvals', classId: 'sec01' }, { action: 'approvalState', id }, { action: 'approvalSubmit', id, entry: { id: 'z1', date: '2026-12-31', category: '', text: 'x' } }, { action: 'approvalUndo', id, entryId: 'e1' }, ...['approve', 'sendBack', 'undo'].map(decision => ({ action: 'approvalDecide', id, ...entry, decision, note: 'x' }))
  ];
  for (const a of asks) await assert.rejects(w.run(coord, a), e => { assert.ok(e.code === undefined || e.code >= 400 && e.code < 500, `${a.action}: ${e.code} ${e.message}`); return true; }, JSON.stringify(a));
  assert.equal(snap(w), before);
  // Every action the server knows is in the list above (or is the report itself).
  const known = /if\(!\[([^\]]*'campaignReader'[^\]]*)\]/.exec(read('backend/functions/class-activities-core.cjs'))[1].match(/\w+/g);
  assert.deepEqual(known.filter(k => k !== 'campaignReport' && !asks.some(a => a.action === k)), []);
  await remove();
});

test('taken away: refused at the very next request, and the owner still has everything', async () => {
  const { report, add, remove } = await started(); await add(); await report('all', coord); assert.deepEqual(await remove(), { reader: null });
  for (const d of ['', 'sec01', 'all']) await code(report(d, coord), 404);
  assert.equal((await report('all')).entries.length, 3); await remove(); await add(); await report('', coord);
});

test('only the account that holds the mivtza gives or takes it: not a rebbi, an administrator, a boy or a stranger', async () => {
  const { w, add, remove, report } = await started(), before = snap(w);
  for (const who of [teacher('r0'), { ...me, uid: 'adm' }, stranger, boy('a0', 'sec01'), { ...me, email_verified: false }, { ...me, firebase: { sign_in_provider: 'password' } }]) { await assert.rejects(add(EMAIL, who)); await assert.rejects(remove(who)); }
  assert.equal(snap(w), before); await add();
  for (const who of [teacher('r0'), { ...coord, uid: 'adm' }, stranger, boy('a0', 'sec01'), null, {}, { ...stranger, email: EMAIL }, { ...coord, email_verified: false }, { ...coord, firebase: { sign_in_provider: 'password' } }, { ...coord, b3StudentRole: 'student' }, { ...coord, b3StudentId: 'a0' }]) await assert.rejects(report('all', who));
});

test('one coordinator at a time, and only an account that really signed in with Google', async () => {
  const { w, add, remove, report } = await started(); w.accounts[stranger.email] = account(stranger); w.accounts[me.email] = account(me);
  for (const bad of ['', 'x', 'a b@c.d', 'a'.repeat(200) + '@example.test', 7]) await code(add(bad), 400);
  await code(add('new@example.test'), 404); await code(add(me.email), 400);
  for (const more of [{ google: false }, { verified: false }, { disabled: true }, { claims: { b3StudentRole: 'student' } }, { claims: { b3StudentId: 'a0' } }, { google: false, claims: { b3StagingAccount: true } }]) { w.accounts[EMAIL] = account(coord, more); await code(add(), 404); }
  assert.equal(w.data[R.split('/')[0]].campaignReader, undefined); w.accounts[EMAIL] = account(coord);
  await add(); await add(); await code(add(stranger.email), 409); await report('', coord); await code(report('', stranger), 404);
  await remove(); await add(stranger.email); await report('', stranger); await code(report('', coord), 404);
});

test('it is for this one mivtza and this school: anything that does not match is no access', async () => {
  const { w, id, add, report } = await started(); await add();
  for (const [p, v] of [[R + '/activity', 'ad_otherother'], [R + '/schoolId', 'other'], ['teacherAddons/campaignActivity/done', false], ['teacherAddons/campaignActivity/id', 'ad_otherother'], ['teacherAddons/campaign/uid', 'else'], ['teacherAddons/campaign/schoolId', 'other'], ['teacherAddons/campaign', null], [`teacherAddons/state/${id}/campaign`, null], [`teacherAddons/owners/${id}`, 'else'], [`teacherAddons/profile/${id}`, null]]) {
    const was = await w.get(p); await w.set(p, v); await code(report('all', coord), 404); await w.set(p, was); await report('', coord);
  }
  // A class that moved to another school, or that was never approved, is not shown to the coordinator.
  await w.set(WS + 'classes/sec01/schoolId', 'other'); await w.set(`teacherAddons/campaignHistory/${id}/b10`, 1);
  const r = await report('all', coord); assert.equal(r.classes.length, 22); assert.ok(r.entries.every(e => e.classId !== 'sec01')); await code(report('sec01', coord), 404); await code(report('b10', coord), 404);
  // Before the upload there is nothing to read, and the list of classes is not told.
  const fresh = await school(); fresh.w.accounts[EMAIL] = account(coord); await code(fresh.w.run(me, { action: 'campaignReader', email: EMAIL }), 404);
  await fresh.w.set(R, { uid: 'coord', email: EMAIL, activity: id, schoolId: 'main' }); await code(fresh.report('', coord), 404);
});

test('a coordinator who is also a rebbi keeps only his own class for everything else', async () => {
  const { w, id, report, decide } = await started(), r0 = teacher('r0'); w.accounts[r0.email] = account(r0); await w.run(me, { action: 'campaignReader', email: r0.email });
  assert.equal((await report('all', r0)).entries.length, 3); await assert.rejects(decide(id, 'sec02', 'both', 'e2', 'approve', 'r0')); await assert.rejects(w.run(r0, { action: 'approvals', classId: 'sec02' }));
});

test('the page: server-only record, no address in the code, and no way to change anything for the coordinator', () => {
  const html = read('class-activities/mivtza-report.html'), js = read('class-activities/campaign-report.js');
  assert.match(html, /data-direct/); assert.doesNotMatch(html, /teacher\.html|firebase-database|type="file"/); assert.match(html, /data-guest="block"/);
  assert.match(js, /data\.viewOnly \? \[\]/); assert.doesNotMatch(js, /innerHTML/);
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json']) assert.ok(!read(f).includes('campaignReader'));
  for (const d of ['functions', 'functions-staging']) { const s = read(`backend/${d}/class-activities.js`); assert.match(s, /getUserByEmail/); assert.match(s, /cache,findAccount,/); }
});
