'use strict';
// Class Activities: the site owner gives one activity to classes of several grades; nobody else can (issue #1633). Fictional classes only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { world, owner, teacher, boy, OWNER } = require('./helpers/class-activities-owner-world.cjs'), Share = require('../class-activities/share-picker.js');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const HTML = '<html><body>x</body></html>';
const upload = async (w, who, classIds) => (await w.run(who, { action: 'upload', name: 'Yud Shvat', classIds, html: HTML })).id;
const code = (p, c) => assert.rejects(p, e => { assert.equal(e.code, c, e.message); return true; });
const inClasses = (w, id) => Object.keys(w.data.teacherAddons.profile[id].classIds).sort();

test('the owner sees every active class by school and grade, by name only', async () => {
  const w = world(), d = await w.run(owner, { action: 'distribution' });
  assert.deepEqual(d.schools.map(s => s.name), ['Main School', 'Second School']);
  assert.deepEqual(d.classes.map(c => c.id).sort(), ['TEST-X', 'b10', 'b2', 'b4et', 'b4wt', 'b5', 'et', 'far', 'staff', 'wt'], 'not the switched-off or archived ones');
  assert.deepEqual(Object.keys(d.classes[0]).sort(), ['grade', 'id', 'name', 'on', 'schoolId', 'test']);
  assert.ok(!/Boy|SECRET|members|teacher/i.test(JSON.stringify(d)));
  assert.ok(!w.reads.some(p => /\/classes$|\/classes\/[^/]+$|members|classPin/.test(p)), 'the boys and passcodes are never even read');
  const by = Object.fromEntries(d.classes.map(c => [c.id, c]));
  assert.deepEqual([by.et.grade, by.b4et.grade, by.b5.grade, by.b10.grade, by.staff.grade], ['B3', 'B4', 'B5', 'B10', '']);
  assert.equal(by.b5.on, false); assert.equal(by['TEST-X'].test, true);
  const g = Share.groups(d, ['et', 'wt']);
  assert.deepEqual(g.map(x => x.name), ['Main School', 'Second School', 'Test classes']); assert.deepEqual(g[0].grades.map(x => x.grade), ['B2', 'B3', 'B4', 'B5', 'B10', '']);
  assert.ok(!JSON.stringify(g.slice(0, 2)).includes('TEST-X'));
});

test('nobody else gets the list or the wider choice', async () => {
  const w = world(), id = await upload(w, owner, ['et']);
  const almost = [teacher('tB4'), teacher('adm'), boy('s1', 'et'), { ...owner, email_verified: false }, { ...owner, email: 'x' + OWNER }, { ...owner, b3StudentRole: 'student' }, {}, null];
  for (const who of almost) { await assert.rejects(w.run(who, { action: 'distribution' })); await assert.rejects(w.run(who, { action: 'assign', id, add: ['b4et'] })); }
  assert.deepEqual(inClasses(w, id), ['et']);
  const mine = await upload(w, teacher('tB4'), ['b4et']), T = teacher('tB4');
  await code(w.run(T, { action: 'upload', name: 'x', classIds: ['b4et', 'b5'], html: HTML }), 403);
  await code(w.run(T, { action: 'update', id: mine, classIds: ['b4et', 'b5'] }), 403);
  await code(w.run(T, { action: 'assign', id: mine, add: ['b5'] }), 403);
  const m = await w.run(T, { action: 'mine' });
  assert.deepEqual(Object.keys(m).sort(), ['activities', 'classes', 'folders', 'maxBytes'], 'a teacher\'s answer is as before'); assert.deepEqual(m.classes.map(c => c.id), ['b4et']);
  assert.equal((await w.run(teacher('adm'), { action: 'mine' })).owner, undefined);
});

test('until the owner is set in the function\'s settings, nobody is the owner', async () => {
  const w = world('');
  for (const who of [owner, { ...owner, email: '' }, { ...owner, email: undefined }]) await assert.rejects(w.run(who, { action: 'distribution' }));
});

test('one activity for two grades: one address, and each boy keeps his own progress', async () => {
  const w = world(), id = await upload(w, owner, ['b2', 'b4et']);
  assert.equal(w.files.size, 1);
  for (const [b, c] of [['s3', 'b2'], ['s4', 'b4et']]) { assert.match((await w.run(boy(b, c), { action: 'open', id })).url, new RegExp('/a/' + id + '/')); await w.set(`classActivityProgress/b3-2026/${c}/${id}/${b}`, { state: '"' + b + '"', size: 4, at: 1 }); }
  await assert.rejects(w.run(boy('s6', 'b5'), { action: 'open', id }));
  assert.equal((await w.run(teacher('tB4'), { action: 'answers', classId: 'b4et', id, studentId: 's4' })).state, '"s4"');
  await code(w.run(teacher('tB4'), { action: 'answers', classId: 'b2', id, studentId: 's3' }), 403);
  const m = await w.run(owner, { action: 'mine' });
  assert.equal(m.owner, true); assert.deepEqual(m.classes.map(c => c.id), ['et', 'wt'], 'his own classes stay the default'); assert.deepEqual(m.otherClasses.map(c => c.name).sort(), ['B2', 'B4 ET']);
});

test('changing the classes touches only the ones he names: hidden, progress and the rest stay', async () => {
  const w = world(), id = await upload(w, owner, ['et', 'b2', 'b4et']);
  await w.run(owner, { action: 'update', id, hidden: true });
  await w.set(`classActivityProgress/b3-2026/b2/${id}/s3`, { state: '1', size: 1, at: 1 });
  await w.set('b3Games/workspaces/b3-2026/classes/b4et/active', false); // in use before, switched off now
  const state = JSON.stringify(w.data.teacherAddons.state[id]);
  const r = await w.run(owner, { action: 'assign', id, add: ['b4wt', 'et'], remove: ['b2', 'b10'] });
  assert.deepEqual([r.added, r.removed], [1, 1]); assert.deepEqual(inClasses(w, id), ['b4et', 'b4wt', 'et']);
  assert.equal(JSON.stringify(w.data.teacherAddons.state[id]), state, 'still hidden'); assert.equal(w.data.teacherAddons.byClass.b2[id], undefined);
  await assert.rejects(w.run(boy('s5', 'b4wt'), { action: 'open', id }), /hidden/); await assert.rejects(w.run(boy('s3', 'b2'), { action: 'open', id }));
  assert.equal(w.data.classActivityProgress['b3-2026'].b2[id].s3.state, '1', 'kept for when it is given back');
  await w.run(owner, { action: 'assign', id, add: ['b2'] }); await w.run(owner, { action: 'update', id, hidden: false });
  assert.ok((await w.run(boy('s3', 'b2'), { action: 'open', id })).url);
  assert.equal((await w.run(owner, { action: 'assign', id, add: ['b2'] })).added, 0);
});

test('a class that is off, archived, made up or locked is refused, and one class must stay', async () => {
  const w = world(), id = await upload(w, owner, ['et']);
  for (const c of ['old', 'arch', 'nope', '../x', '__proto__', 5]) { await assert.rejects(w.run(owner, { action: 'assign', id, add: [c] })); await assert.rejects(w.run(owner, { action: 'upload', name: 'x', classIds: [c], html: HTML })); }
  await code(w.run(owner, { action: 'assign', id, remove: ['et'] }), 400);
  assert.deepEqual(inClasses(w, id), ['et']);
  await w.run(owner, { action: 'assign', id, add: ['b5'] });
  await assert.rejects(w.run(boy('s6', 'b5'), { action: 'open', id }), /locked/); // Class Activities is off there: giving the activity does not turn it on
  for (let i = 0; i < 20; i++) await w.set('b3Games/workspaces/b3-2026/classes/c' + i, { name: 'B2 ' + i, active: true });
  await code(w.run(owner, { action: 'assign', id, add: [...Array(20)].map((_, i) => 'c' + i) }), 400);
});

test('the page: what a save would change, and the parts that are only for the owner', () => {
  const list = { classes: ['a', 'b', 'c'].map(id => ({ id })) };
  assert.deepEqual(Share.changes(list, ['a', 'b', 'gone'], ['b', 'c', 'gone']), { add: ['c'], remove: ['a'], stay: ['b'], unseen: ['gone'] });
  assert.deepEqual(Share.changes(list, ['a', 'gone'], ['a']).remove, [], 'a class that is not listed is never taken away');
  const page = read('class-activities/teacher.html');
  assert.match(page, /if \(owner\) \{ shareDialog\(a\); return; \}/); assert.match(page, /if \(owner\) box\.appendChild\(btn\(/); assert.match(page, /owner = d\.owner === true/);
  assert.doesNotMatch(read('class-activities/share-picker.js'), /innerHTML|document\.write/);
  assert.equal(read('backend/functions/class-activities-core.cjs'), read('backend/functions-staging/class-activities-core.cjs'));
  for (const d of ['functions', 'functions-staging']) assert.match(read(`backend/${d}/class-activities.js`), /keys:async path=>/);
  assert.match(read('backend/functions/class-activities.js'), /OWNER_EMAIL=String\(process\.env\.CLASS_ACTIVITIES_OWNER_EMAIL\|\|''\)/, 'the address is a setting, not in the code');
});
