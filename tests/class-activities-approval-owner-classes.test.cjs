'use strict';
// The owner's class picker (#1633) and Teacher approval (#1630) in one server function: neither may weaken the other. Fictional classes only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { world, owner, teacher, boy } = require('./helpers/class-activities-owner-world.cjs');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const HTML = read('e2e-staging/fixtures/class-activity-approval.html');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const code = (p, c) => assert.rejects(p, e => { assert.equal(e.code, c, e.message); return true; });
async function given(classIds = ['et', 'b4et']) { const w = world(); w.id = (await w.run(owner, { action: 'upload', name: 'Yud Shvat', classIds: classIds.slice(0, 1), html: HTML })).id; await w.run(owner, { action: 'assign', id: w.id, add: classIds.slice(1) }); return w; }
const send = (w, who, text = 'I helped') => w.run(who, { action: 'approvalSubmit', id: w.id, entry: { id: 'a1', date: today(), category: 'Helping', text } });
const list = async (w, who, classId) => (await w.run(who, { action: 'approvals', classId })).activities.find(a => a.id === w.id);
const decide = (w, who, classId, studentId, decision = 'approve') => w.run(who, { action: 'approvalDecide', classId, id: w.id, studentId, entryId: 'a1', rev: 1, decision });
const s1 = boy('s1', 'et'), s4 = boy('s4', 'b4et');

test('one activity in two grades: each class has its own approvals, and only its own teacher answers', async () => {
  const w = await given();
  await send(w, s1, 'East act'); await send(w, s4, 'Grade 4 act');
  const b4 = await list(w, teacher('tB4'), 'b4et');
  assert.deepEqual(b4.students.map(s => s.studentId), ['s4']); assert.ok(!JSON.stringify(b4).includes('East act'));
  await code(w.run(teacher('tB4'), { action: 'approvals', classId: 'et' }), 403);
  await code(decide(w, teacher('tB4'), 'et', 's1'), 403); await code(decide(w, teacher('tB5'), 'b4et', 's4'), 403);
  assert.equal((await decide(w, teacher('tB4'), 'b4et', 's4')).entry.status, 'approved');
  assert.deepEqual((await w.run(s1, { action: 'approvalState', id: w.id })).counts, { pending: 1, approved: 0, sentBack: 0 });
});

test('adding or removing a class changes no approval; a removed class keeps a read-only record that comes back', async () => {
  const w = await given(); await send(w, s1); await send(w, s4); await decide(w, teacher('tB4'), 'b4et', 's4');
  const saved = () => JSON.stringify(w.data.classActivityApprovals), before = saved();
  await w.run(owner, { action: 'assign', id: w.id, add: ['b2'] }); assert.equal(saved(), before);
  await w.run(owner, { action: 'assign', id: w.id, remove: ['b4et'] }); assert.equal(saved(), before);
  const record = await list(w, teacher('tB4'), 'b4et');
  assert.equal(record.live, false); assert.equal(record.counts.approved, 1);
  await code(decide(w, teacher('tB4'), 'b4et', 's4', 'undo'), 404); await code(w.run(s4, { action: 'approvalState', id: w.id }), 404);
  await w.run(owner, { action: 'assign', id: w.id, add: ['b4et'] });
  assert.equal((await list(w, teacher('tB4'), 'b4et')).live, true); assert.equal((await w.run(s4, { action: 'approvalState', id: w.id })).counts.approved, 1); assert.equal(saved(), before);
});

test('approving gives a teacher no wider choice of classes, and the class list shows nothing that was submitted', async () => {
  const w = await given(); await send(w, s4, 'Private words');
  await code(w.run(teacher('tB4'), { action: 'distribution' }), 403); await assert.rejects(w.run(teacher('tB4'), { action: 'assign', id: w.id, add: ['b5'] }));
  const mine = await w.run(teacher('tB4'), { action: 'mine' });
  assert.ok(!('owner' in mine) && !('otherClasses' in mine)); assert.deepEqual(mine.classes.map(c => c.id), ['b4et']);
  assert.ok(!JSON.stringify(await w.run(owner, { action: 'distribution' })).includes('Private words'));
});

test('the function accepts the actions of both features, and its two copies are the same', () => {
  const core = read('backend/functions/class-activities-core.cjs');
  for (const a of ['approvalState', 'approvalSubmit', 'approvals', 'approvalDecide', 'distribution', 'assign']) assert.match(core, new RegExp(`if\\(!\\[[^\\]]*'${a}'`));
  for (const f of ['class-activities-core.cjs', 'class-activities-approval.cjs']) assert.equal(read('backend/functions/' + f), read('backend/functions-staging/' + f));
});
