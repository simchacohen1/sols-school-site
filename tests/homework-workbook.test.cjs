'use strict';
// Workbook activity on Create Assignment: the workbook and its exact pages, the class's list of workbook names, a photo or
// file for each page, and the check. Fictional students and classes only. Live and staging copies behave the same.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { seed, students, teachers, makeStore } = require('./fixtures/synthetic-class.cjs');
require('../assignment-center/homework-items.js');
const HI = globalThis.HomeworkItems;
const HW = require('../assignment-center/homework-workbook.js');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const cores = {
  live: require('../backend/functions/homework-core.cjs').homeworkApi,
  staging: require('../backend/functions/homework-staging/homework-core.cjs').homeworkApi
};
const JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(200, 7)]).toString('base64');
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%fake test pdf\n').toString('base64');
const BOOK = 'B3 Chayei Sarah Workbook 1';

for (const [name, homeworkApi] of Object.entries(cores)) {
  let n = 0;
  const newId = () => 'id' + (++n);
  const teacher = (store, who, classId, body, now = 1000) => homeworkApi(store, teachers[who], { classId, ...body }, now, newId);
  const student = (store, who, body, now = 1000) => homeworkApi(store, {}, { ...students[who], ...body }, now, newId);
  const give = (store, items) => teacher(store, 'a', 'synth-a', { action: 'create', title: 'Workbook: pages 31–33', items, autoDone: true, publishNow: true, studentIds: ['synthA1', 'synthA2'] });
  const boy = async (store, id) => (await student(store, 'a1', { action: 'studentList' }, 5000)).assignments.find(a => a.id === id);
  const row = async (store, id) => (await teacher(store, 'a', 'synth-a', { action: 'teacherList' }, 5000)).assignments.find(a => a.id === id);
  const send = (store, id, itemId, pages, now, dataURL = JPG) => student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'Page ' + pages, dataURL, itemId, pages }, now);

  test(name + ': the workbook and its pages are kept, sorted and checked', async () => {
    const store = makeStore(seed());
    const { id } = await give(store, [{ type: 'workbook', details: { workbook: ' ' + BOOK + ' ', pages: [33, 31, 32, 32] } }]);
    const item = (await boy(store, id)).items[0];
    assert.deepEqual(item.details, { workbook: BOOK, pages: [31, 32, 33] });
    await assert.rejects(give(store, [{ type: 'workbook', details: { workbook: '', pages: [1] } }]), /choose a workbook/);
    await assert.rejects(give(store, [{ type: 'workbook', details: { workbook: BOOK, pages: [] } }]), /workbook pages/);
    await assert.rejects(give(store, [{ type: 'workbook', details: { workbook: BOOK, pages: [0] } }]), /1 to 999/);
    await assert.rejects(give(store, [{ type: 'workbook', details: { workbook: BOOK, pages: Array.from({ length: 21 }, (_, i) => i + 1) } }]), /20 pages/);
    // An old "Workbook page" item had only a note: it still saves the same way.
    const old = await give(store, [{ type: 'workbook', details: {}, note: 'Page 12' }]);
    assert.deepEqual((await boy(store, old.id)).items[0].details, {});
  });

  test(name + ': a boy sends each page; his teacher sees which page is which and checks it', async () => {
    const store = makeStore(seed());
    const { id } = await give(store, [{ type: 'workbook', details: { workbook: BOOK, pages: [31, 32, 33] } }]);
    const itemId = (await boy(store, id)).items[0].id;
    const r = await send(store, id, itemId, [31], 2000);
    assert.deepEqual([r.file.name, r.file.itemId, r.file.pages], ['Page 31.jpg', itemId, [31]]);
    await send(store, id, itemId, [32, 33], 2001, PDF);
    const a = await row(store, id), s = a.students.synthA1;
    assert.deepEqual(s.files.map(f => f.pages), [[31], [32, 33]]);
    assert.deepEqual(HI.pagesSent(a.items, s.files), { sent: 3, total: 3 });
    assert.equal(a.counts.waiting, 1, 'his pages wait for the teacher');
    assert.equal(s.status, 'in_progress', 'pages never tick themselves done');
    await assert.rejects(student(store, 'a1', { action: 'itemDone', assignmentId: id, itemId }), /teacher will mark/);
    // Sent back, page 33 again, then done.
    await teacher(store, 'a', 'synth-a', { action: 'return', assignmentId: id, studentId: 'synthA1', feedback: 'Page 33 is blurry' }, 3000);
    await send(store, id, itemId, [33], 3001);
    const back = await boy(store, id), earlier = HW.earlierIds(back);
    assert.equal(back.status, 'returned');
    assert.deepEqual(HI.pageFiles(back.files, itemId, 33).map(f => !!earlier[f.id]), [false, true], 'the new page 33 comes first');
    await student(store, 'a1', { action: 'submit', assignmentId: id, answer: '' }, 3002);
    await teacher(store, 'a', 'synth-a', { action: 'markComplete', assignmentId: id, studentId: 'synthA1' }, 3003);
    assert.equal((await boy(store, id)).status, 'approved');
  });

  test(name + ': a page or workbook that is not in the homework is refused, and pages do not use up the 12 other files', async () => {
    const store = makeStore(seed());
    const pages = Array.from({ length: 14 }, (_, i) => i + 1);
    const { id } = await give(store, [{ type: 'workbook', details: { workbook: BOOK, pages } }, { type: 'other', details: {}, note: 'Read' }]);
    const items = (await boy(store, id)).items;
    await assert.rejects(send(store, id, items[0].id, [15], 2000), /not part of this homework/);
    await assert.rejects(send(store, id, items[0].id, [], 2000), /not part of this homework/);
    await assert.rejects(send(store, id, items[1].id, [1], 2000), /not part of this homework/);
    await assert.rejects(send(store, id, 'nope', [1], 2000), /not part of this homework/);
    for (const p of pages) await send(store, id, items[0].id, [p], 2000 + p);
    await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'other', dataURL: JPG }, 2100);
    assert.equal((await boy(store, id)).files.length, 15);
    await send(store, id, items[0].id, [1], 2200); await send(store, id, items[0].id, [1], 2201);
    await assert.rejects(send(store, id, items[0].id, [1], 2202), /3 files for page 1/);
  });

  test(name + ': each class keeps its own workbook names; only its teacher changes them', async () => {
    const store = makeStore(seed());
    const names = async () => (await teacher(store, 'a', 'synth-a', { action: 'teacherList' })).workbooks;
    assert.deepEqual(await names(), [BOOK]);
    assert.deepEqual((await teacher(store, 'a', 'synth-a', { action: 'workbookSave', add: '  B3  Vayeira <Workbook> 1 ' })).workbooks, [BOOK, 'B3 Vayeira Workbook 1']);
    assert.equal((await teacher(store, 'a', 'synth-a', { action: 'workbookSave', add: BOOK.toLowerCase() })).workbooks.length, 2, 'no doubles');
    await assert.rejects(teacher(store, 'a', 'synth-a', { action: 'workbookSave', add: '  ' }), /name of the workbook/);
    await assert.rejects(teacher(store, 'a', 'synth-a', { action: 'workbookSave' }), /name of the workbook/);
    await assert.rejects(teacher(store, 'b', 'synth-a', { action: 'workbookSave', add: 'Not mine' }), { code: 403 });
    await assert.rejects(student(store, 'a1', { action: 'workbookSave', add: 'Boy' }), { code: 401 });
    await teacher(store, 'a', 'synth-a', { action: 'workbookSave', remove: BOOK });
    await teacher(store, 'a', 'synth-a', { action: 'workbookSave', remove: 'B3 Vayeira Workbook 1' });
    assert.deepEqual(await names(), [], 'an emptied list stays empty');
    assert.equal((await teacher(store, 'a', 'synth-a', { action: 'teacherList' })).features.workbooks, true);
  });
}

test('pages can be typed the ways a teacher writes them', () => {
  for (const t of ['31-33', '31–33', '31 - 33', 'pages 31 to 33', '33, 31, 32', '31-32 & 33', '31,32 and 33']) assert.deepEqual(HI.parsePages(t), [31, 32, 33], t);
  assert.deepEqual(HI.parsePages('p. 5'.replace('p. ', '')), [5]);
  for (const t of ['', '33-31', 'abc', '0', '1-50']) assert.throws(() => HI.parsePages(t), undefined, t);
  assert.equal(HI.pagesText([31, 32, 33, 35]), '31–33, 35');
});

test('the name fills in by itself and the instructions say which workbook', () => {
  const item = { id: 'i1', type: 'workbook', details: { workbook: BOOK, pages: [31, 32, 33] } };
  const t = HI.autoText([item], 'Neatly please');
  assert.equal(t.title, 'Workbook: pages 31–33');
  assert.equal(t.details, '• Workbook: pages 31–33 (' + BOOK + ')\n\nNeatly please');
  assert.equal(HI.autoText([{ type: 'workbook', details: { workbook: BOOK, pages: [7] } }], '').title, 'Workbook: page 7');
  assert.ok(HI.describe(item).includes(BOOK) && HI.describe(item).includes('pages 31–33'));
  assert.equal(HI.itemUrl({ id: 'a' }, item), '', 'there is no page to open');
});

test('files of a page the teacher took out are not lost', () => {
  const items = [{ id: 'i1', type: 'workbook', details: { workbook: BOOK, pages: [31] } }];
  const files = [{ id: 'a', itemId: 'i1', pages: [31] }, { id: 'b', itemId: 'i1', pages: [40] }, { id: 'c' }];
  assert.deepEqual(HW.otherFiles(items, files).map(f => f.id), ['b', 'c']);
});

test('the pages are wired in: picker, boy tiles, teacher view, and the two server copies match', () => {
  const js = read('assignment-center/homework-items.js'), te = read('assignment-center/teacher.html'), st = read('assignment-center/student.html');
  assert.match(js, /ORDER = \['posuk', 'mishnayos', 'workbook'/);
  assert.ok(te.includes("type!=='workbook'||!!(state.data&&state.data.features&&state.data.features.workbooks)"), 'hidden until the server knows it');
  assert.ok(te.includes('HW.pagesView({') && te.includes("action:'workbookSave'"));
  assert.ok(st.includes('HW.pagesBox({'));
  assert.ok(st.indexOf('HW.pagesBox({') < st.indexOf('c.append(H.recordings({'), 'the boy sees his pages before the microphone');
  for (const f of ['homework-items-core.cjs', 'homework-files-core.cjs']) assert.equal(read('backend/functions/' + f), read('backend/functions/homework-staging/' + f), f);
});
