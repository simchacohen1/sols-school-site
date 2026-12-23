'use strict';
// Fictional students and classes only. Photos and files a boy sends with his homework:
// he adds, sees and removes his own; his teacher opens them; limits on type, size and count;
// files go when the homework is deleted permanently. Live and staging copies behave the same.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { seed, students, teachers, makeStore } = require('./fixtures/synthetic-class.cjs');
const HF = require('../backend/functions/homework-files-core.cjs');
const root = path.join(__dirname, '..');
const cores = {
  live: require('../backend/functions/homework-core.cjs').homeworkApi,
  staging: require('../backend/functions/homework-staging/homework-core.cjs').homeworkApi
};
const base = c => 'assignmentCenter/workspaces/b3-2026/classes/' + c;
const JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(200, 7)]).toString('base64');
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(50, 1)]).toString('base64');
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%fake test pdf\n').toString('base64');

// The fixture store, with Cloud Storage the way homework.js gives it (contentType kept, deleteFile).
function storeWithFiles() {
  const store = makeStore(seed()), types = new Map();
  const put = store.putFile;
  store.putFile = async (p, buf, type) => { types.set(p, type); await put(p, buf); };
  store.getFile = async p => store.files.has(p) ? { data: store.files.get(p), contentType: types.get(p) } : null;
  store.deleteFile = async p => { store.files.delete(p); };
  return store;
}

for (const [name, homeworkApi] of Object.entries(cores)) {
  let n = 0;
  const newId = () => 'id' + (++n);
  const teacher = (store, who, classId, body, now = 1000) => homeworkApi(store, teachers[who], { classId, ...body }, now, newId);
  const student = (store, who, body, now = 1000) => homeworkApi(store, {}, { ...students[who], ...body }, now, newId);
  async function published(store) {
    const { id } = await teacher(store, 'a', 'synth-a', { action: 'create', type: 'other', title: 'Workbook photos', details: 'Send images of workbook', studentIds: ['synthA1', 'synthA2'], assignedAt: 1000, dueAt: 9000 });
    await teacher(store, 'a', 'synth-a', { action: 'publish', assignmentId: id }, 2000);
    return id;
  }

  test(name + ': a boy sends photos and a PDF; he and his teacher see the list and open them', async () => {
    const store = storeWithFiles();
    const id = await published(store);
    const a = await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'page 12.HEIC', dataURL: JPG }, 3000);
    assert.equal(a.file.name, 'page 12.jpg');
    assert.equal(a.file.type, 'image/jpeg');
    await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'scan.pdf', dataURL: PDF }, 3001);
    await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: '', dataURL: PNG }, 3002);
    const list = (await student(store, 'a1', { action: 'studentList' }, 3100)).assignments.find(x => x.id === id);
    assert.deepEqual(list.files.map(f => f.name), ['page 12.jpg', 'scan.pdf', 'Photo 3.png']);
    assert.equal(list.status, 'in_progress', 'sending a photo starts the homework');
    const own = await student(store, 'a1', { action: 'fileRead', assignmentId: id, fileId: a.file.id });
    assert.equal(own.dataURL, JPG);
    const rows = (await teacher(store, 'a', 'synth-a', { action: 'teacherList' })).assignments;
    const boy = rows.find(r => r.id === id).students.synthA1;
    assert.equal(boy.files.length, 3);
    assert.equal(rows.find(r => r.id === id).students.synthA2.files.length, 0);
    const big = await teacher(store, 'a', 'synth-a', { action: 'fileRead', assignmentId: id, studentId: 'synthA1', fileId: boy.files[1].id });
    assert.equal(big.dataURL, PDF);
    assert.equal(big.type, 'application/pdf');
    // the bytes are in Storage, never in the database record
    assert.equal(JSON.stringify(await store.get(base('synth-a') + '/students/synthA1/assignments/' + id)).includes('base64'), false);
    assert.ok(store.files.has('homeworkFiles/synth-a/synthA1/' + id + '/' + a.file.id));
  });

  test(name + ': other boys, other classes and other teachers cannot open his files', async () => {
    const store = storeWithFiles();
    const id = await published(store);
    const { file } = await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'p.jpg', dataURL: JPG });
    await assert.rejects(student(store, 'a2', { action: 'fileRead', assignmentId: id, fileId: file.id }), { code: 404 });
    await assert.rejects(student(store, 'a2', { action: 'fileRemove', assignmentId: id, fileId: file.id }), { code: 404 });
    await assert.rejects(teacher(store, 'b', 'synth-a', { action: 'fileRead', assignmentId: id, studentId: 'synthA1', fileId: file.id }), { code: 403 });
    await assert.rejects(teacher(store, 'a', 'synth-a', { action: 'fileRead', assignmentId: id, studentId: 'synthA2', fileId: file.id }), { code: 404 });
    await assert.rejects(homeworkApi(store, {}, { action: 'fileRead', classId: 'synth-a', assignmentId: id, studentId: 'synthA1', fileId: file.id }, 1, newId));
    assert.ok(store.files.has('homeworkFiles/synth-a/synthA1/' + id + '/' + file.id));
  });

  test(name + ': only photos and PDFs, up to 4 MB each, 12 per homework; a disguised file is refused', async () => {
    const store = storeWithFiles();
    const id = await published(store);
    const add = dataURL => student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'x', dataURL });
    await assert.rejects(add('data:text/html;base64,' + Buffer.from('<b>hi</b>').toString('base64')), { code: 400 });
    await assert.rejects(add('data:application/zip;base64,UEsDBA=='), { code: 400 });
    await assert.rejects(add('data:image/jpeg;base64,' + Buffer.from('%PDF-not a jpeg').toString('base64')), { code: 400 });
    await assert.rejects(add('data:application/pdf;base64,' + Buffer.from('MZ fake exe').toString('base64')), { code: 400 });
    await assert.rejects(add(''), { code: 400 });
    const tooBig = Buffer.concat([Buffer.from('ffd8ff', 'hex'), Buffer.alloc(HF.FILE_MAX_BYTES, 1)]);
    await assert.rejects(add('data:image/jpeg;base64,' + tooBig.toString('base64')), { code: 413 });
    for (let i = 0; i < HF.FILES_MAX; i++) await add(JPG);
    await assert.rejects(add(JPG), { code: 429 });
    assert.equal(store.files.size, HF.FILES_MAX, 'a refused file is not left in Storage');
  });

  test(name + ': he removes one of his files; once the homework is finished he cannot take files away', async () => {
    const store = storeWithFiles();
    const id = await published(store);
    const one = (await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'a.jpg', dataURL: JPG })).file;
    const two = (await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'b.jpg', dataURL: JPG })).file;
    await student(store, 'a1', { action: 'fileRemove', assignmentId: id, fileId: one.id });
    const list = (await student(store, 'a1', { action: 'studentList' })).assignments.find(x => x.id === id);
    assert.deepEqual(list.files.map(f => f.id), [two.id]);
    assert.equal(store.files.has('homeworkFiles/synth-a/synthA1/' + id + '/' + one.id), false);
    await student(store, 'a1', { action: 'submit', assignmentId: id, answer: '📎 I sent my photos/files.' }, 4000);
    await teacher(store, 'a', 'synth-a', { action: 'approve', assignmentId: id, studentId: 'synthA1' }, 5000);
    await assert.rejects(student(store, 'a1', { action: 'fileRemove', assignmentId: id, fileId: two.id }), { code: 409 });
    assert.equal(store.files.size, 1);
  });

  // Monday 14 Dec 2026: once the teacher had checked the first photo, a boy could not send another one.
  test(name + ': he can send another photo after he was marked done; he stays done and the teacher sees it waiting', async () => {
    const store = storeWithFiles();
    const id = await published(store);
    const row = async () => (await teacher(store, 'a', 'synth-a', { action: 'teacherList' }, 9500)).assignments.find(x => x.id === id);
    const add = (n, now) => student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: n, dataURL: JPG }, now);
    await add('first.jpg', 3000);
    await teacher(store, 'a', 'synth-a', { action: 'markComplete', assignmentId: id, studentId: 'synthA1', note: 'Nice' }, 4000);
    assert.equal((await row()).students.synthA1.newFiles, false, 'the photo he was checked on is not new');
    assert.equal((await row()).counts.waiting, 0);
    await add('second.jpg', 5000);
    let r = await row();
    assert.equal(r.students.synthA1.status, 'approved', 'he stays done');
    assert.equal(r.students.synthA1.files.length, 2);
    assert.equal(r.students.synthA1.newFiles, true);
    assert.equal(r.counts.waiting, 1);
    await teacher(store, 'a', 'synth-a', { action: 'markComplete', assignmentId: id, studentId: 'synthA1' }, 6000);
    r = await row();
    assert.equal(r.students.synthA1.newFiles, false, 'seen');
    assert.equal(r.counts.waiting, 0);
    assert.equal(r.students.synthA1.status, 'approved');
    assert.equal(r.students.synthA1.teacherDone.note, 'Nice', 'the earlier note is kept');
    await add('third.jpg', 7000);
    assert.equal((await row()).counts.waiting, 1, 'and again');
  });

  test(name + ': a photo after a homework that was checked with stars also comes through, and the stars stay', async () => {
    const store = storeWithFiles();
    const id = await published(store);
    await student(store, 'a1', { action: 'submit', assignmentId: id, answer: 'done' }, 3000);
    await teacher(store, 'a', 'synth-a', { action: 'approve', assignmentId: id, studentId: 'synthA1', stars: 5 }, 4000);
    await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'late.jpg', dataURL: JPG }, 5000);
    const s = (await teacher(store, 'a', 'synth-a', { action: 'teacherList' }, 6000)).assignments.find(x => x.id === id).students.synthA1;
    assert.equal(s.newFiles, true); assert.equal(s.status, 'approved'); assert.equal(s.stars, 5);
  });

  test(name + ': deleting the homework permanently also deletes the boys\' files', async () => {
    const store = storeWithFiles();
    const id = await published(store);
    await student(store, 'a1', { action: 'fileAdd', assignmentId: id, name: 'a.jpg', dataURL: JPG });
    await student(store, 'a2', { action: 'fileAdd', assignmentId: id, name: 'b.pdf', dataURL: PDF });
    assert.equal(store.files.size, 2);
    await teacher(store, 'a', 'synth-a', { action: 'deletePermanently', assignmentId: id, confirm: true }, 6000);
    assert.equal(store.files.size, 0);
  });

  test(name + ': the teacher list says this server supports files', async () => {
    const store = storeWithFiles();
    assert.equal((await teacher(store, 'a', 'synth-a', { action: 'teacherList' })).features.files, true);
  });
}

test('homework-files-core.cjs is copied unchanged into homework-staging/', () => {
  const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(read('backend/functions/homework-files-core.cjs'), read('backend/functions/homework-staging/homework-files-core.cjs'));
});

test('both endpoints accept a 4 MB file only on fileAdd, other requests keep their small limits', () => {
  for (const p of ['backend/functions/homework.js', 'backend/functions/homework-staging/homework.js']) {
    const src = fs.readFileSync(path.join(root, p), 'utf8');
    assert.match(src, /const fileUpload=req\.body\?\.action==='fileAdd'&&typeof req\.body\?\.dataURL==='string';/);
    assert.match(src, /fileUpload\?5500000:voiceMessage\?4200000:voiceComment\?320000:20000/);
  }
});

test('the boy page has the upload button on every homework and the teacher page shows the files', () => {
  const js = fs.readFileSync(path.join(root, 'assignment-center/homework-files.js'), 'utf8');
  assert.ok(js.includes("'📎 Upload photos/files'"));
  assert.ok(js.includes("input.multiple = true"));
  assert.ok(js.includes("var ACCEPT = 'image/*,application/pdf,.pdf';"));
  assert.ok(js.includes("'Check before sending · '"), 'he sees them before sending');
  assert.ok(js.includes("data-files-unpick"), 'he can take one out before sending');
  const st = fs.readFileSync(path.join(root, 'assignment-center/student.html'), 'utf8');
  assert.ok(st.includes('HF.uploader({key:a.id,files:loose,') && st.includes('loose=HW.otherFiles(a.items,now.files)'), 'everything that is not a workbook page');
  assert.ok(st.includes("canChange:true,handedIn:a.status==='submitted'||a.status==='approved',canRemove:a.status!=='approved'"), 'he can always send another photo');
  assert.ok(st.includes('!HF.busy()&&!HW.busy())refresh()'), 'the list does not redraw away photos he has not sent yet');
  const te = fs.readFileSync(path.join(root, 'assignment-center/teacher.html'), 'utf8');
  assert.equal(te.split('HF.gallery({studentName:s.name').length - 1, 1);
  assert.equal(te.split('sentFiles(a,s,').length - 1, 3, 'boy panel and Check Assignments both show files (one function, used twice)');
});
