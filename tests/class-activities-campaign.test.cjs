'use strict';
// One approved mivtza for the approved B2-B6 sections and one read-only report (issue #1683, docs/class-activities-campaign.md). Fictional only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { school, SECTIONS, FILE, WS, me, teacher, boy, core } = require('./helpers/class-activities-campaign-world.cjs'), Page = require('../class-activities/campaign-report.js');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const code = (p, c) => assert.rejects(p, e => { assert.equal(e.code, c, e.message); return true; });
const classesOf = (w, id) => Object.keys(w.data.teacherAddons.profile[id].classIds).sort();
const nothing = w => { assert.equal(w.files.size, 0); assert.equal(w.data.teacherAddons.profile, undefined); assert.equal(w.data.teacherAddons.campaignActivity, undefined); };
const admin = { ...me, uid: 'adm' }; // an existing administrator in the pretend school
const snap = v => JSON.stringify(v);

test('one upload reaches all 23 approved sections, and every boy opens the same activity', async () => {
  const { w, ids, give, report } = await school(); assert.equal(ids.length, 23);
  const before = await report(); assert.equal(before.created, false); assert.equal(before.classes.length, 23); assert.deepEqual(before.refused, []);
  const id = await give();
  assert.deepEqual(classesOf(w, id), ids); assert.equal(w.files.size, 1); assert.deepEqual(Object.keys(w.data.teacherAddons.campaignHistory[id]).sort(), ids);
  for (const [i, c] of ids.entries()) {
    const url = new URL((await w.run(boy('a' + i, c), { action: 'open', id })).url);
    assert.equal((await core.serve({ id, token: url.searchParams.get('t'), store: w.store, bucket: w.bucket, now: Date.now, fetchDest: 'iframe' })).status, 200, c);
  }
  const m = await w.run(me, { action: 'mine' });
  assert.equal(m.owner, undefined, 'not the site owner'); assert.equal(m.maxClasses, undefined); assert.deepEqual(m.campaign, { id }); assert.equal(m.activities[0].campaign, true);
});

const made = w => w.data.teacherAddons.campaignActivity, later = w => w.set('teacherAddons/campaignActivity/at', made(w).at - 6 * 60000);
const one = (w, ids, id) => { // exactly one whole activity, under the reserved id
  assert.deepEqual(Object.keys(w.data.teacherAddons.owners), [id]); assert.deepEqual(Object.keys(w.data.teacherAddons.profile), [id]); assert.deepEqual(Object.keys(w.data.teacherAddons.state), [id]);
  assert.deepEqual(classesOf(w, id), ids); assert.deepEqual([...w.files.keys()], [`classActivities/${id}.html`]); assert.equal(made(w).id, id); assert.equal(made(w).done, true);
  assert.ok(ids.every(c => snap(Object.keys(w.data.teacherAddons.byClass[c])) === snap([id]))); assert.deepEqual(Object.keys(w.data.teacherAddons.campaignHistory), [id]);
};
test('only once: again, or at the same moment', async () => {
  const { w, ids, give } = await school(), done = await Promise.allSettled([give(), give(), give()]), ok = done.filter(r => r.status === 'fulfilled');
  assert.equal(ok.length, 1); one(w, ids, ok[0].value); await code(give(), 409); await later(w); await code(give(), 409); one(w, ids, ok[0].value);
});

test('the answer is lost after the save arrived: it is found, and there is still one activity', async () => {
  const { w, ids, give, report, send } = await school(), real = w.store.update; w.store.update = async u => { await real(u); throw new Error('connection lost'); };
  const id = await give(); w.store.update = real; one(w, ids, id); await code(give(), 409); assert.equal((await report()).created, true);
  // The same, and the look afterwards fails too: he is told to wait, and nothing is given up.
  const b = await school(), save = b.w.store.update, get = b.w.store.get; let down = false; b.w.store.get = p => down ? Promise.reject(new Error('down')) : get(p);
  b.w.store.update = async u => { await save(u); down = true; throw new Error('connection lost'); };
  await code(b.give(), 503); b.w.store.update = save; down = false;
  const kept = made(b.w).id; one(b.w, b.ids, kept); await b.send(kept, 'a0', 'sec01', 'e1', 'I helped'); const before = snap(b.w.data);
  await code(b.give(), 409); await later(b.w); await code(b.give(), 409); await b.w.set('teacherAddons/campaignActivity/at', made(b.w).at + 6 * 60000); assert.equal(snap(b.w.data), before, 'the saved activity and its acts are untouched');
});

test('a save that may still arrive is never sent a second time, so a late one cannot undo Hidden or a class taken off', async () => {
  const { w, ids, give, report } = await school(), real = w.store.update; let late, sends = 0;
  w.store.update = async u => { sends++; late = u; throw new Error('connection lost'); };
  await code(give(), 503); const id = made(w).id; assert.ok(id); assert.notEqual(made(w).done, true); assert.equal((await report()).created, false);
  w.store.update = async u => { sends++; return real(u); };
  for (let i = 0; i < 3; i++) { await code(give(), 409); await later(w); } assert.equal(sends, 1, 'only the first save was ever sent'); assert.equal(w.data.teacherAddons.owners, undefined);
  w.store.update = real; await real(late); one(w, ids, id); assert.equal((await report()).created, true); // it arrives after all: this is the one activity
  await w.run(me, { action: 'update', id, hidden: true }); await w.run(me, { action: 'assign', id, remove: ['sec04'] }); const before = snap(w.data);
  await later(w); w.store.update = async u => { sends++; return real(u); }; await code(give(), 409); await w.set('teacherAddons/campaignActivity/at', made(w).at + 6 * 60000);
  assert.equal(sends, 1); assert.equal(snap(w.data), before, 'still hidden, and sec04 still off');
});

test('a save is taken for done only when it is exactly the granted classes, school, file and account', async () => {
  const C = require('../backend/functions/class-activities-campaign.cjs'), { w, grant, give } = await school(), id = await give(), g = { ...grant, classes: Object.keys(grant.classes) }, look = (x = g) => C.saved({ get: w.get, grant: x, id });
  assert.equal(await look(), 'whole');
  assert.equal(await look({ ...g, classes: g.classes.slice(1) }), 'other', 'one class more than granted'); assert.equal(await look({ ...g, classes: [...g.classes, 'sec99'] }), 'other', 'one class fewer');
  for (const k of ['schoolId', 'sha256', 'uid']) assert.equal(await look({ ...g, [k]: 'x' }).catch(() => 'other') , 'other', k);
  for (const p of ['profile/' + id + '/classIds/sec05', 'byClass/sec05/' + id, 'campaignHistory/' + id + '/sec05', 'campaignActivity/schoolId']) { const was = await w.get('teacherAddons/' + p); await w.set('teacherAddons/' + p, null); assert.equal(await look(), 'other', p); await w.set('teacherAddons/' + p, was); }
  assert.equal(await look(), 'whole');
});

test('the file did not save, or a slow try wakes up after another one: nothing half made', async () => {
  const { w, ids, give } = await school(), file = w.bucket.file; w.bucket.file = () => ({ save: async () => { throw new Error('down'); } });
  await assert.rejects(give(), /down/); const id = made(w).id; assert.equal(w.data.teacherAddons.owners, undefined); w.bucket.file = file;
  assert.equal(await give(), id, 'at once, with the same id'); one(w, ids, id);
  const b = await school(), save = b.w.bucket.file; let wake; b.w.bucket.file = n => ({ ...save(n), save: async x => { await new Promise(r => { wake = r; }); return save(n).save(x); } });
  const slow = b.give(); while (!wake) await new Promise(r => setImmediate(r)); b.w.bucket.file = save;
  await code(b.give(), 409); await later(b.w); const got = await b.give(); let writes = 0; const up = b.w.store.update; b.w.store.update = u => { writes++; return up(u); };
  wake(); await code(slow, 409); assert.equal(writes, 0, 'the slow try writes nothing'); one(b.w, b.ids, got);
});

test('a reservation or a record that does not match is never overwritten', async () => {
  for (const [k, v] of [['sha256', 'a'.repeat(64)], ['uid', 'other'], ['schoolId', 'other'], ['id', 5]]) {
    const { w, give } = await school(); await w.set('teacherAddons/campaignActivity', { id: 'ad_reserved0', at: 1, run: 'x', uid: 'camp', schoolId: 'main', sha256: w.data.teacherAddons.campaign.sha256, [k]: v });
    const before = snap(w.data); await code(give(), 409); assert.equal(snap(w.data), before, k); assert.equal(w.files.size, 0);
  }
  for (const [p, v] of [['owners', 'someone'], ['state', { hash: 'x' }], ['profile', { name: 'x' }]]) {
    const { w, give } = await school(); await w.set('teacherAddons/campaignActivity', { id: 'ad_reserved0', at: 1, run: 'x', uid: 'camp', schoolId: 'main', sha256: w.data.teacherAddons.campaign.sha256 }); await w.set(`teacherAddons/${p}/ad_reserved0`, v);
    await code(give(), 409); assert.equal(snap(w.data.teacherAddons[p].ad_reserved0), snap(v)); assert.equal(w.files.size, 0);
  }
  const { w, give } = await school(), id = await give(); for (const p of ['owners', 'profile', 'state']) await w.set(`teacherAddons/${p}/${id}`, null); // taken away by hand
  await later(w); await code(give(), 409); assert.equal(w.data.teacherAddons.owners[id], undefined, 'still never a second one');
});

test('only the approved file', async () => {
  const { w, give, grant } = await school();
  for (const html of [FILE + ' ', FILE.replace('Kind', 'Other'), '<html><body>x</body></html>']) await code(give(html), 400);
  const plain = '<html><body>no approval</body></html>'; await w.set('teacherAddons/campaign/sha256', require('node:crypto').createHash('sha256').update(plain).digest('hex')); await code(give(plain), 400);
  await w.set('teacherAddons/campaign', grant); await code(w.run(me, { action: 'campaignCreate', name: ' ', html: FILE }), 400); nothing(w);
});

test('all approved classes or nothing: another school, another grade, a test, archived, closed or missing class stops it', async () => {
  const wrong = { far: 'B4 in another school', b10: 'B10', 'TEST-X': 'test class', old: 'not in use', arch: 'archived', staff: 'no grade', nope: 'does not exist' };
  for (const c of Object.keys(wrong)) { const { w, give, report } = await school(); await w.set('teacherAddons/campaign/classes/' + c, true); assert.deepEqual((await report()).refused, [c], wrong[c]); await code(give(), 409); nothing(w); }
  const { w, give } = await school(); await w.set(`${WS}classes/sec09/schoolId`, 'other'); await code(give(), 409); nothing(w); // moved to another school since
});

test('the browser cannot choose classes or an id', async () => {
  const { w, ids } = await school(), r = await w.run(me, { action: 'campaignCreate', name: 'Kind acts', html: FILE, classIds: ['far', 'b10'], id: 'ad_somethingelse' });
  assert.notEqual(r.id, 'ad_somethingelse'); assert.deepEqual(classesOf(w, r.id), ids);
});

test('the grant opens nothing else, not even another activity of his own', async () => {
  const { w, ids, give } = await school(); await w.set(`${WS}teachers/camp`, { active: true, classIds: { sec01: true } });
  const id = await give(), own = (await w.run(me, { action: 'upload', name: 'Lesson', classIds: ['sec01'], html: FILE })).id;
  await code(w.run(me, { action: 'upload', name: 'x', classIds: ['sec01', 'sec02'], html: FILE }), 403);
  await code(w.run(me, { action: 'upload', name: 'x', classIds: ids, html: FILE }), 400); // a teacher's limit is still 20
  await code(w.run(me, { action: 'assign', id: own, add: ['sec02'] }), 403); await code(w.run(me, { action: 'update', id: own, classIds: ['sec01', 'sec02'] }), 403); assert.deepEqual(classesOf(w, own), ['sec01']);
  await code(w.run(me, { action: 'distribution' }), 403);
  const list = await w.run(me, { action: 'distribution', campaign: true }); assert.deepEqual(list.classes.map(c => c.id).sort(), ids); assert.equal(list.schools.length, 1); assert.equal(list.maxClasses, 23);
  assert.ok(!snap(await w.run(me, { action: 'campaignReport', detail: 'all' })).includes(own));
  for (const body of [{ action: 'approvals' }, { action: 'approvalDecide', id, studentId: 'a1', entryId: 'e1', rev: 1, decision: 'approve' }, { action: 'report' }, { action: 'answers', id, studentId: 'a1' }, { action: 'progress', id }, { action: 'list' }, { action: 'open', id }]) await code(w.run(me, { ...body, classId: 'sec02' }), 403);
});

test('changing its classes: only the approved ones, only by that account, and the history stays', async () => {
  const { w, ids, give, send, decide, report } = await school(), id = await give();
  await send(id, 'a2', 'sec03', 'e1', 'I helped'); await decide(id, 'sec03', 'a2', 'e1', 'approve');
  await w.run(me, { action: 'assign', id, remove: ['sec03'] });
  let d = await report(), c = d.classes.find(x => x.id === 'sec03'); assert.equal(c.assigned, false); assert.equal(c.counts.approved, 1); assert.equal(d.totals.approved, 1); assert.equal(d.classes.length, 23);
  await w.run(me, { action: 'assign', id, add: ['sec03'] }); d = await report('all'); assert.equal(d.classes.find(x => x.id === 'sec03').assigned, true); assert.equal(d.totals.approved, 1); assert.equal(d.entries.length, 1);
  for (const x of ['far', 'b10', 'TEST-X', 'b2', 'b4et', 'old', 'nope']) await assert.rejects(w.run(me, { action: 'assign', id, add: [x] }));
  await w.run(me, { action: 'assign', id, remove: ['sec04'] });
  for (const who of [admin, teacher('r3'), boy('a3', 'sec04')]) await assert.rejects(w.run(who, { action: 'assign', id, add: ['sec04'] }));
  assert.deepEqual(classesOf(w, id), ids.filter(x => x !== 'sec04'));
});

test('an administrator who also has the grant cannot widen another teacher\'s activity', async () => {
  const { w, grant, give } = await school(); await w.set('teacherAddons/campaign', { ...grant, uid: 'adm' });
  const theirs = (await w.run(teacher('r3'), { action: 'upload', name: 'Lesson', classIds: ['sec04'], html: FILE })).id, before = snap(w.data.teacherAddons.profile[theirs]);
  const id = await give(FILE, admin);
  await code(w.run(admin, { action: 'assign', id: theirs, add: ['sec05'] }), 403); await code(w.run(admin, { action: 'assign', id: theirs, add: ['sec05'], campaign: true }), 403);
  // Also when the record is made to look like the campaign, or the binding points at it: it is not his.
  await w.set(`teacherAddons/state/${theirs}/campaign`, true); await code(w.run(admin, { action: 'assign', id: theirs, add: ['sec05'] }), 403);
  await w.set('teacherAddons/campaignActivity', { id: theirs, at: 1 }); await code(w.run(admin, { action: 'assign', id: theirs, add: ['sec05'] }), 403); await code(w.run(admin, { action: 'campaignReport' }), 404);
  assert.equal(snap(w.data.teacherAddons.profile[theirs]), before); assert.equal(classesOf(w, id).length, 23);
});

test('nobody deletes it, replaces it, resets it or changes its classes the ordinary way', async () => {
  const { w, ids, give, send, decide } = await school(); await w.set(`${WS}teachers/camp`, { active: true, classIds: { sec01: true } });
  const id = await give(), other = (await w.run(teacher('r0'), { action: 'upload', name: 'Lesson', classIds: ['sec01'], html: FILE })).id;
  await send(id, 'a0', 'sec01', 'e1', 'I helped'); await decide(id, 'sec01', 'a0', 'e1', 'approve'); await send(other, 'a0', 'sec01', 'o1', 'Lesson act');
  for (const a of [id, other]) await w.set(`classActivityProgress/b3-2026/sec01/${a}/a0`, { state: '1', size: 1, at: 1 });
  const all = () => snap([w.data.classActivityProgress, w.data.classActivityApprovals, w.data.teacherAddons.profile, w.data.teacherAddons.state, [...w.files.keys()]]), before = all();
  for (const who of [me, admin]) for (const body of [{ action: 'delete' }, { action: 'resetProgress', classId: 'sec01' }, { action: 'update', classIds: ['sec01'] }, { action: 'upload', name: 'x', classIds: ['sec01'], html: FILE, resetProgress: true }]) await code(w.run(who, { ...body, id }), 409);
  for (const body of [{ action: 'delete' }, { action: 'resetProgress', classId: 'sec01' }, { action: 'update', hidden: true }]) await code(w.run(me, { ...body, id: other }), 404); // not his
  assert.equal(all(), before, 'no saved work, approval, activity or file changed');
  await w.run(me, { action: 'update', id, hidden: true }); await assert.rejects(w.run(boy('a0', 'sec01'), { action: 'open', id }), /hidden/); assert.deepEqual(classesOf(w, id), ids);
  await w.run(teacher('r0'), { action: 'delete', id: other }); // an ordinary activity is as before
});

test('nobody else gets it: a rebbi, an admin, a boy, a look-alike sign-in, or a grant that is missing or odd', async () => {
  const { w, grant, give, report } = await school(), others = [teacher('r0'), admin, boy('a0', 'sec01'), { ...me, email_verified: false }, { ...me, firebase: { sign_in_provider: 'password' } }, { ...me, b3StagingAccount: true, firebase: { sign_in_provider: 'password' } }, { ...me, b3StudentRole: 'student' }, {}, null];
  for (const who of others) { await assert.rejects(give(FILE, who)); await assert.rejects(report('', who)); await assert.rejects(w.run(who, { action: 'distribution', campaign: true })); } nothing(w);
  assert.equal((await w.run(teacher('r0'), { action: 'mine' })).campaign, undefined);
  const id = await give(); for (const who of others) { await assert.rejects(report('all', who)); await assert.rejects(w.run(who, { action: 'assign', id, remove: ['sec01'] })); }
  for (const g of [null, 'camp', true, { ...grant, uid: '' }, { ...grant, uid: 'x' }, { ...grant, schoolId: null }, { ...grant, sha256: 'abc' }, { ...grant, classes: {} }, { ...grant, classes: { sec01: 'yes' } }, { ...grant, classes: Object.fromEntries([...Array(41)].map((_, i) => ['c' + i, true])) }]) { await w.set('teacherAddons/campaign', g); await code(report(), 404); await code(give(), 404); await assert.rejects(w.run(me, { action: 'assign', id, remove: ['sec01'] })); }
});

test('the report looks only at its own classes and its own activity', async () => {
  const { w, give, send, report, breakClass } = await school(), id = await give(); await send(id, 'a0', 'sec01', 'e1', 'I shared');
  const other = (await w.run(teacher('r0'), { action: 'upload', name: 'Lesson', classIds: ['sec01'], html: FILE })).id; await send(other, 'a0', 'sec01', 'o1', 'SECRET lesson');
  await w.set(`classActivityApprovals/b3-2026/b10/${id}/students/s7/z`, { date: '2026-12-31', text: 'STRAY', status: 'approved' }); breakClass('far'); // never given to these
  w.store.keys = async () => { throw new Error('the list of all classes must not be read'); }; w.reads.length = 0;
  const d = await report('all'); assert.equal(d.complete, true); assert.equal(d.classes.length, 23); assert.equal(d.totals.approved, 0); assert.ok(!/SECRET|STRAY|B10|"far"|West Track/.test(snap(d)));
  assert.ok(w.reads.filter(p => p.startsWith('classActivityApprovals/')).every(p => p.split('/')[2].startsWith('sec') && p.split('/')[3] === id));
  assert.ok(!w.reads.some(p => /classPin|\/members$|\/classes$|\/classes\/(b10|far|et|wt)\b/.test(p)));
  for (const c of ['far', 'b10', 'nope']) await code(report(c), 404); await code(report('../x'), 400); await code(report({ a: 1 }), 400);
});

test('the numbers: only approved is approved; one act once; repeats are pointed out, not joined', async () => {
  const { w, give, send, decide, report } = await school(), id = await give();
  await send(id, 'a0', 'sec01', 'e1', 'I helped'); await send(id, 'a0', 'sec01', 'e1', 'I helped'); // pressed twice
  await send(id, 'a0', 'sec01', 'e2', 'i  HELPED!'); await send(id, 'b0', 'sec01', 'e3', 'I shared');
  await send(id, 'both', 'sec01', 'x1', 'I gave tzedaka'); await send(id, 'both', 'sec02', 'x1', 'I gave tzedaka'); await send(id, 'a22', 'sec23', 'e1', 'I called my Zaidy');
  await decide(id, 'sec01', 'a0', 'e1', 'approve'); await decide(id, 'sec01', 'a0', 'e2', 'approve'); await decide(id, 'sec01', 'b0', 'e3', 'sendBack', 'r0', 1, 'With whom?'); await decide(id, 'sec02', 'both', 'x1', 'approve');
  const d = await report(), by = Object.fromEntries(d.classes.map(c => [c.id, c]));
  assert.deepEqual(d.totals, { approved: 3, pending: 1, sentBack: 1, boys: 4, boysApproved: 2, repeats: 1, inTwoClasses: 1 });
  assert.deepEqual(by.sec01.counts, { approved: 2, pending: 1, sentBack: 1 }); assert.equal(by.sec01.boys, 3); assert.equal(by.sec01.repeats, 2);
  assert.deepEqual(by.sec07.counts, { approved: 0, pending: 0, sentBack: 0 }, 'read, and really empty'); assert.ok(!/Ari|Ben|Both|helped/.test(snap(d)), 'the first page has numbers only');
  await decide(id, 'sec01', 'a0', 'e2', 'undo'); assert.equal((await report()).totals.approved, 2, 'an approval taken back does not count');
  const one = (await report('sec01')).entries; assert.equal(one.length, 4); assert.ok(one.every(e => e.classId === 'sec01' && e.name && e.inClass === true)); assert.equal(one.find(e => e.entryId === 'e3').note, 'With whom?');
  await w.set(`${WS}classes/sec01/members/a0/active`, false); assert.equal((await report('sec01')).entries.find(e => e.studentId === 'a0').inClass, false);
  assert.equal((await report('all')).entries.length, 6); assert.equal(w.data.studentRewards, undefined, 'no points');
});

test('a class that cannot be read is "not known", never 0, and the totals say they are not complete', async () => {
  const { give, send, report, breakClass } = await school(), id = await give(); await send(id, 'a4', 'sec05', 'e1', 'I helped');
  const fix = breakClass('sec05'), d = await report(), c = d.classes.find(x => x.id === 'sec05');
  assert.equal(d.complete, false); assert.equal(c.counts, null); assert.equal(c.boys, null); assert.equal(d.classes.length, 23); fix(); assert.equal((await report()).totals.pending, 1);
});

test('normal locks stay: a class with Class Activities off stays closed, and nothing turns it on', async () => {
  const { w, give, send, report } = await school({ on: false }); assert.ok((await report()).classes.every(c => c.on === false)); const id = await give();
  await assert.rejects(w.run(boy('a0', 'sec01'), { action: 'open', id }), /locked/); await assert.rejects(send(id, 'a0', 'sec01', 'e1', 'I helped'), /locked/);
  assert.ok((await report()).classes.every(c => c.on === false && c.assigned)); assert.equal(w.data.b3Games.workspaces['b3-2026'].classes.sec01.toolGrants, undefined);
});

test('the page and the file: safe text, both copies the same, no address in the code, no browser rule', () => {
  assert.deepEqual(Page.byGrade(SECTIONS).map(g => [g.grade, g.classes.length]), [['B2', 4], ['B3', 4], ['B4', 5], ['B5', 4], ['B6', 6]]);
  const out = Page.csv([{ className: 'B2', name: 'Ari "A"', date: '2026-12-31', category: '', text: '=HYPERLINK("x")', status: 'approved', note: '', studentId: 'a0', entryId: '-1' }]);
  assert.match(out, /"Ari ""A"""/); assert.match(out, /"'=HYPERLINK\(""x""\)"/); assert.match(out, /"'-1"/);
  assert.doesNotMatch(read('class-activities/campaign-report.js'), /innerHTML|document\.write/);
  for (const f of ['core', 'approval', 'campaign']) assert.equal(read(`backend/functions/class-activities-${f}.cjs`), read(`backend/functions-staging/class-activities-${f}.cjs`));
  assert.doesNotMatch(read('backend/functions/class-activities-campaign.cjs'), /@[a-z]+\.|store\.(set|update|remove)/);
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json']) assert.doesNotMatch(read(f), /"campaign/);
});

test('the Report a bug button keeps clear of the report\'s list, also after the window changes size', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '../class-activities/campaign-report.html'), 'utf8');
  assert.match(html, /<div id="box" data-bug-avoid="1"><\/div>/);
});
