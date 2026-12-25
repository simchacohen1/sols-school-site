'use strict';
// Teacher "Send back": work that waits for a check goes back to the boy with a note, he hands it in again, it waits again,
// and the teacher can still see every hand-in with the note that went with it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const live = require('../backend/functions/homework-core.cjs');
const staging = require('../backend/functions/homework-staging/homework-core.cjs');

function makeStore(seed) {
  const data = JSON.parse(JSON.stringify(seed)), blobs = new Map();
  const get = async p => { let n = data; for (const k of p.split('/')) { if (n == null) return null; n = n[k]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); };
  const set = async (p, v) => { const k = p.split('/'); let n = data; for (const s of k.slice(0, -1)) n = n[s] = n[s] || {}; if (v === null) delete n[k[k.length - 1]]; else n[k[k.length - 1]] = JSON.parse(JSON.stringify(v)); };
  // Like the real database: empty lists are not stored.
  const prune = v => { if (Array.isArray(v)) return v.length ? v.map(prune) : undefined; if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) { const y = prune(x); if (y !== undefined && y !== null) o[k] = y; } return o; } return v; };
  const tx = async (p, fn) => { const cur = await get(p); const out = fn(cur); if (out === undefined) return { committed: false }; await set(p, prune(out)); return { committed: true }; };
  return { get, set, tx, data, blobs,
    putFile: async (p, d, t) => { blobs.set(p, { data: Buffer.from(d), contentType: t }); },
    getFile: async p => blobs.get(p) || null, deleteFile: async p => { blobs.delete(p); } };
}
const seed = () => ({
  b3Games: {
    admins: {},
    workspaces: { 'b3-2026': {
      classes: { et: { name: 'ET', toolGrants: { homework: true }, members: { s1: { active: true }, s2: { active: true } } } },
      teachers: { t1: { active: true, classIds: { et: true } }, t2: { active: true, classIds: { wt: true } } }
    } },
    students: {
      s1: { profile: { name: 'Sam One' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } },
      s2: { profile: { name: 'Dan Two' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } }
    }
  },
  b3Private: { passcodes: { s1: { passcode: '1111' }, s2: { passcode: '2222' } } }
});
const idOf = (uid, provider) => ({ identity: { uid, email: uid + '@x.org', email_verified: true, firebase: { sign_in_provider: provider } } });
const S1 = { studentId: 's1', studentName: 'Sam One', pin: '1111', classId: 'et' };
let n = 0; const newId = () => 'm' + (++n);
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('x')]).toString('base64');
const VOICE = 'data:audio/webm;base64,' + Buffer.from('1a45dfa3aabb', 'hex').toString('base64');
const OTHER = [{ type: 'other', details: {}, note: 'Workbook page 12' }];

for (const [name, api, provider] of [['live', live, 'google.com'], ['staging', staging, 'password']]) {
  const T = idOf('t1', provider);
  const setup = async (over = {}) => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', title: 'Workbook', details: '', items: OTHER, autoDone: true, publishNow: true, ...over }, 1000, newId);
    const teach = (body, at) => api.homeworkApi(store, T, { classId: 'et', assignmentId: id, studentId: 's1', ...body }, at, newId);
    const boy = (body, at) => api.homeworkApi(store, {}, { ...S1, assignmentId: id, ...body }, at, newId);
    const row = async at => (await teach({ action: 'teacherList' }, at)).assignments[0];
    const mine = async at => (await boy({ action: 'studentList' }, at)).assignments[0];
    return { store, id, teach, boy, row, mine };
  };

  test(name + ': photo homework: hand in, send back with a note, hand in again, done; the history is kept', async () => {
    const h = await setup();
    const f1 = (await h.boy({ action: 'fileAdd', name: 'one', dataURL: PNG }, 1100)).file.id;
    assert.equal((await h.row(1150)).counts.waiting, 1);
    await h.teach({ action: 'return', feedback: 'Missing pages. Page 13 too, please.' }, 1200);
    let r = await h.row(1250);
    assert.equal(r.students.s1.status, 'returned');
    assert.equal(r.counts.returned, 1);
    assert.equal(r.counts.waiting, 0, 'sent-back work is not waiting for the teacher');
    let a = await h.mine(1260);
    assert.equal(a.status, 'returned');
    assert.equal(a.feedback, 'Missing pages. Page 13 too, please.');
    assert.deepEqual(a.handIns, [{ at: 1100, answer: '', fileIds: [f1], voiceIds: [], returnedAt: 1200, note: 'Missing pages. Page 13 too, please.', noteVoiceId: null }]);
    assert.equal(h.store.data.assignmentCenter.workspaces['b3-2026'].classes.et.students.s1.assignments[h.id].handIns[0].by, 't1');
    // The first photo stays for the teacher; handing in with nothing new needs at least a note.
    await assert.rejects(h.boy({ action: 'fileRemove', fileId: f1 }, 1270), { code: 409 });
    await assert.rejects(h.boy({ action: 'submit', answer: '' }, 1280), { code: 400 });
    const f2 = (await h.boy({ action: 'fileAdd', name: 'two', dataURL: PNG }, 1300)).file.id;
    assert.equal((await h.row(1310)).counts.waiting, 1, 'new photos alone already wait, also when he forgets the button');
    await h.boy({ action: 'submit', answer: '' }, 1320);
    r = await h.row(1350);
    assert.equal(r.students.s1.status, 'submitted');
    assert.equal(r.counts.waiting, 1);
    assert.deepEqual(r.students.s1.files.map(f => f.id), [f1, f2]);
    assert.equal(r.students.s1.handIns.length, 1);
    await h.teach({ action: 'markComplete' }, 1400);
    r = await h.row(1450);
    assert.equal(r.students.s1.status, 'approved');
    assert.equal(r.counts.waiting, 0);
    assert.equal(r.students.s1.handIns[0].note, 'Missing pages. Page 13 too, please.', 'the history stays after it is done');
    await h.teach({ action: 'markComplete', done: false }, 1500);
    assert.equal((await h.row(1550)).students.s1.status, 'submitted', 'Undo puts him back to waiting, not to done');
  });

  test(name + ': sent back twice: two earlier hand-ins, each with its own note and its own files', async () => {
    const h = await setup();
    const f1 = (await h.boy({ action: 'fileAdd', dataURL: PNG }, 1100)).file.id;
    await h.teach({ action: 'return', feedback: 'Not neat enough' }, 1200);
    await h.boy({ action: 'submit', answer: 'I wrote it again' }, 1300);
    await h.teach({ action: 'return', feedback: 'Incomplete' }, 1400);
    const f2 = (await h.boy({ action: 'fileAdd', dataURL: PNG }, 1500)).file.id;
    await h.teach({ action: 'return', feedback: 'Almost' }, 1600); // he had not pressed the button yet
    const list = (await h.row(1700)).students.s1.handIns;
    assert.deepEqual(list.map(x => [x.note, x.answer, x.fileIds]), [['Not neat enough', '', [f1]], ['Incomplete', 'I wrote it again', []], ['Almost', '', [f2]]]);
  });

  test(name + ': typed hand-in homework works the same way and keeps the first answer', async () => {
    const h = await setup({ autoDone: false });
    await h.boy({ action: 'submit', answer: 'First try' }, 1100);
    await h.teach({ action: 'return', feedback: 'Please add the second part' }, 1200);
    await h.boy({ action: 'submit', answer: 'Second try' }, 1300);
    const s = (await h.row(1350)).students.s1;
    assert.equal(s.answer, 'Second try'); assert.equal(s.status, 'submitted');
    assert.deepEqual(s.handIns.map(x => [x.at, x.answer, x.note]), [[1100, 'First try', 'Please add the second part']]);
    await h.teach({ action: 'approve', feedback: 'Good', stars: 5 }, 1400);
    assert.equal((await h.row(1450)).students.s1.status, 'approved');
  });

  test(name + ': a voice note can go with it; the boy hears it, and it is not mixed into the notes thread', async () => {
    const h = await setup();
    await h.boy({ action: 'fileAdd', dataURL: PNG }, 1100);
    await h.teach({ action: 'return', voiceDataURL: VOICE }, 1200);
    const a = await h.mine(1250), id = a.handIns[0].noteVoiceId;
    assert.ok(id);
    assert.deepEqual(a.messages, []);
    assert.equal((await h.boy({ action: 'voiceRead', messageId: id }, 1260)).voiceDataURL, VOICE);
    assert.equal((await h.teach({ action: 'voiceRead', messageId: id }, 1260)).voiceDataURL, VOICE);
    assert.equal((await h.row(1270)).counts.waiting, 0);
  });

  test(name + ': finishing the missing part of sent-back work hands it in for a check, never straight to done', async () => {
    const h = await setup({ items: [{ type: 'shorashim', details: {} }] });
    const item = (await h.mine(1050)).items[0].id;
    await h.boy({ action: 'fileAdd', dataURL: PNG }, 1100);
    await h.teach({ action: 'return', feedback: 'Incomplete' }, 1200);
    await h.boy({ action: 'itemDone', itemId: item }, 1300);
    assert.equal((await h.row(1350)).students.s1.status, 'submitted');
    await h.boy({ action: 'itemDone', itemId: item }, 1360);
    assert.equal((await h.row(1370)).students.s1.status, 'submitted');
  });

  test(name + ': new photos after he was done can go back too; he is not done any more', async () => {
    const h = await setup();
    await h.teach({ action: 'markComplete' }, 1100);
    await h.boy({ action: 'fileAdd', dataURL: PNG }, 1200);
    await h.teach({ action: 'return', feedback: 'Not neat enough' }, 1300);
    const s = (await h.row(1350)).students.s1;
    assert.equal(s.status, 'returned'); assert.equal(s.teacherDone, null); assert.equal(s.completedAt, null); assert.equal(s.newFiles, false);
  });

  test(name + ': refusals: no note, nothing handed in, already sent back, another teacher, a boy', async () => {
    const h = await setup();
    await assert.rejects(h.teach({ action: 'return', feedback: 'x' }, 1050), { code: 409 });
    await h.boy({ action: 'fileAdd', dataURL: PNG }, 1100);
    await assert.rejects(h.teach({ action: 'return', feedback: '  ' }, 1150), { code: 400 });
    await assert.rejects(api.homeworkApi(h.store, idOf('t2', provider), { action: 'return', classId: 'et', assignmentId: h.id, studentId: 's1', feedback: 'x' }, 1150, newId), { code: 403 });
    await assert.rejects(api.homeworkApi(h.store, {}, { ...S1, action: 'return', assignmentId: h.id, feedback: 'x' }, 1150, newId), { code: 401 });
    await h.teach({ action: 'return', feedback: 'x' }, 1200);
    await assert.rejects(h.teach({ action: 'return', feedback: 'x' }, 1250), { code: 409 });
  });

  test(name + ': each round has its own room for 12 photos', async () => {
    const h = await setup();
    for (let i = 0; i < 12; i++) await h.boy({ action: 'fileAdd', dataURL: PNG }, 1100 + i);
    await assert.rejects(h.boy({ action: 'fileAdd', dataURL: PNG }, 1150), { code: 429 });
    await h.teach({ action: 'return', feedback: 'Not neat enough' }, 1200);
    const f = (await h.boy({ action: 'fileAdd', dataURL: PNG }, 1300)).file.id;
    await h.boy({ action: 'fileRemove', fileId: f }, 1310); // this round's photo can be taken out
    assert.equal((await h.mine(1350)).files.length, 12);
    await h.teach({ action: 'deletePermanently', confirm: true }, 1400);
    assert.equal(h.store.blobs.size, 0, 'deleting the homework removes the photos of every hand-in');
  });
}

test('the pages: Send back with quick picks, the orange state, its legend and the boy’s label', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', 'assignment-center', f), 'utf8');
  const t = read('teacher.html'), s = read('student.html');
  for (const pick of ['Missing pages', 'Not neat enough', 'Incomplete']) assert.ok(t.includes("'" + pick + "'"), pick);
  assert.match(t, /\['k-returned','Sent back/);
  assert.match(t, /\.track-tile\.k-returned\{/);
  assert.ok(s.includes('Sent back by your teacher'));
});

test('the boy’s page: a sent-back homework opens as one screen (note beside Hand In Again), one at a time', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'assignment-center', 'student.html'), 'utf8');
  assert.ok(s.includes("'fold-note'));twoSides(body)}"));
  assert.match(s, /\.home-fold\.sent-back\[open\] \.fold-body\{display:grid;[^}]*height:calc\(100vh/);
  assert.ok(s.includes('onlyOne(d)'));
  assert.ok(s.includes('<header><span data-b3-nav></span>'), 'the header link is the way home, so no extra row makes the page taller');
});
