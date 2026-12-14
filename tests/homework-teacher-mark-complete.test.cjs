'use strict';
// Teacher "Mark done" for a whole assignment (a boy handed it in another way, e.g. on paper), with an optional note.
// It is stored as Done (status approved), so every place that counts Done counts it; Undo puts him back.
const test = require('node:test');
const assert = require('node:assert/strict');
const live = require('../backend/functions/homework-core.cjs');
const staging = require('../backend/functions/homework-staging/homework-core.cjs');

function makeStore(seed) {
  const data = JSON.parse(JSON.stringify(seed));
  const parts = p => p.split('/');
  const get = async p => { let n = data; for (const k of parts(p)) { if (n == null) return null; n = n[k]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); };
  const set = async (p, v) => { const k = parts(p); let n = data; for (const s of k.slice(0, -1)) n = n[s] = n[s] || {}; if (v === null) delete n[k[k.length - 1]]; else n[k[k.length - 1]] = JSON.parse(JSON.stringify(v)); };
  const tx = async (p, fn) => { const cur = await get(p); const out = fn(cur); if (out === undefined) return { committed: false }; await set(p, out); return { committed: true }; };
  return { get, set, tx, data };
}
const seed = () => ({
  b3Games: {
    admins: {},
    workspaces: { 'b3-2026': {
      classes: { et: { name: 'ET', toolGrants: { homework: true }, members: { s1: { active: true }, s2: { active: true }, s3: { active: true } } } },
      teachers: { t1: { active: true, classIds: { et: true } }, t2: { active: true, classIds: { wt: true } } }
    } },
    students: {
      s1: { profile: { name: 'Sam One' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } },
      s2: { profile: { name: 'Dan Two' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } },
      s3: { profile: { name: 'Avi Three' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } }
    }
  },
  b3Private: { passcodes: { s1: { passcode: '1111' }, s2: { passcode: '2222' }, s3: { passcode: '3333' } } }
});
const idOf = (uid, provider) => ({ identity: { uid, email: uid + '@x.org', email_verified: true, firebase: { sign_in_provider: provider } } });
const S1 = { studentId: 's1', studentName: 'Sam One', pin: '1111', classId: 'et' };
const S2 = { studentId: 's2', studentName: 'Dan Two', pin: '2222', classId: 'et' };
let n = 0; const newId = () => 'm' + (++n);
const OTHER = [{ type: 'other', details: {}, note: 'Workbook page 12' }];

for (const [name, api, provider] of [['live', live, 'google.com'], ['staging', staging, 'password']]) {
  const T = idOf('t1', provider);
  const list = async (store, at) => (await api.homeworkApi(store, T, { action: 'teacherList', classId: 'et' }, at, newId)).assignments[0];
  const mine = async (store, who, at) => (await api.homeworkApi(store, {}, { action: 'studentList', ...who }, at, newId)).assignments[0];
  const mark = (store, body, at) => api.homeworkApi(store, T, { action: 'markComplete', classId: 'et', ...body }, at, newId);

  test(name + ': teacher marks a boy done with a note; it counts as Done for the teacher, Teacher Home and the boy', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', title: 'Workbook', details: '', items: OTHER, autoDone: true, publishNow: true }, 1000, newId);
    const r = await mark(store, { assignmentId: id, studentId: 's1', note: ' Handed in on paper ' }, 1100);
    assert.equal(r.status, 'approved');
    const row = await list(store, 1200);
    assert.equal(row.students.s1.status, 'approved');
    assert.deepEqual(row.students.s1.teacherDone, { at: 1100, note: 'Handed in on paper' });
    assert.equal(row.students.s1.completedAt, 1100);
    assert.equal(row.counts.approved, 1, 'Teacher Home and reports count him as done');
    assert.equal(row.students.s2.teacherDone, null);
    assert.equal((await mine(store, S1, 1300)).status, 'approved', 'the boy sees it as finished');
    assert.equal((await mine(store, S2, 1300)).status, 'assigned');
  });

  test(name + ': marking a boy whose work is waiting clears it from the waiting count; Undo puts it back', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', type: 'other', title: 'Write', details: 'Write two lines' }, 1000, newId);
    await api.homeworkApi(store, T, { action: 'publish', classId: 'et', assignmentId: id }, 1001, newId);
    await api.homeworkApi(store, {}, { action: 'submit', ...S1, assignmentId: id, answer: 'My two lines' }, 1100, newId);
    assert.equal((await list(store, 1150)).counts.submitted, 1);
    await mark(store, { assignmentId: id, studentId: 's1' }, 1200);
    let row = await list(store, 1250);
    assert.equal(row.counts.submitted, 0);
    assert.equal(row.students.s1.status, 'approved');
    assert.equal(row.students.s1.answer, 'My two lines', 'his work is kept');
    await mark(store, { assignmentId: id, studentId: 's1', done: false }, 1300);
    row = await list(store, 1350);
    assert.equal(row.students.s1.status, 'submitted');
    assert.equal(row.students.s1.teacherDone, null);
    assert.equal(row.counts.submitted, 1);
  });

  test(name + ': a boy who never opened it can be marked done and undone back to Not started', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', title: 'Workbook', details: '', items: OTHER, autoDone: true, publishNow: true }, 1000, newId);
    await mark(store, { assignmentId: id, studentId: 's3' }, 1100);
    assert.equal((await list(store, 1150)).students.s3.status, 'approved');
    await mark(store, { assignmentId: id, studentId: 's3', done: false }, 1200);
    const s3 = (await list(store, 1250)).students.s3;
    assert.equal(s3.status, 'assigned');
    assert.equal(s3.completedAt, null);
  });

  test(name + ': refusals: already done on his own, undo without a Mark done, drafts, boys not assigned, other teachers', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', title: 'Workbook', details: '', items: OTHER, autoDone: true, publishNow: true, studentIds: ['s1', 's2'] }, 1000, newId);
    const other = (await mine(store, S1, 1001)).items[0];
    await api.homeworkApi(store, T, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId: other.id }, 1002, newId);
    await assert.rejects(mark(store, { assignmentId: id, studentId: 's1' }, 1100), { code: 409 });
    await assert.rejects(mark(store, { assignmentId: id, studentId: 's2', done: false }, 1100), { code: 409 });
    await assert.rejects(mark(store, { assignmentId: id, studentId: 's3' }, 1100), { code: 404 });
    const draft = await api.homeworkApi(store, T, { action: 'create', classId: 'et', type: 'other', title: 'Later', details: 'x' }, 1003, newId);
    await assert.rejects(mark(store, { assignmentId: draft.id, studentId: 's1' }, 1100), { code: 409 });
    await assert.rejects(api.homeworkApi(store, idOf('t2', provider), { action: 'markComplete', classId: 'et', assignmentId: id, studentId: 's2' }, 1100, newId), { code: 403 });
    await assert.rejects(api.homeworkApi(store, {}, { action: 'markComplete', ...S2, assignmentId: id, studentId: 's2' }, 1100, newId), e => e.code === 401 || e.code === 400 || e.code === 403);
    assert.equal((await list(store, 1200)).students.s2.status, 'assigned');
  });

  test(name + ': the note is cut to 200 letters and has no markup', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', title: 'Workbook', details: '', items: OTHER, autoDone: true, publishNow: true }, 1000, newId);
    await mark(store, { assignmentId: id, studentId: 's2', note: '<b>' + 'x'.repeat(300) }, 1100);
    const note = (await list(store, 1200)).students.s2.teacherDone.note;
    assert.equal(note.length, 200);
    assert.ok(!/[<>]/.test(note));
  });

  test(name + ': waiting count: handed in, or photos/recording sent on a simple assignment; never drafts, never Done', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', title: 'Workbook', details: '', items: OTHER, autoDone: true, publishNow: true }, 1000, newId);
    const recs = store.data.assignmentCenter.workspaces['b3-2026'].classes.et.students;
    // s1 sent a photo, s2 sent a voice recording, s3 only typed a note to the teacher (not work).
    recs.s1.assignments[id] = { ...recs.s1.assignments[id], status: 'in_progress', files: [{ id: 'f1', name: 'p.jpg', type: 'image/jpeg', size: 10, createdAt: 1100 }] };
    recs.s2.assignments[id] = { ...recs.s2.assignments[id], messages: [{ id: 'v1', role: 'student', text: '', voice: true, createdAt: 1100 }] };
    recs.s3.assignments[id] = { ...recs.s3.assignments[id], messages: [{ id: 't1', role: 'student', text: 'hi', voice: false, createdAt: 1100 }] };
    let row = await list(store, 1200);
    assert.equal(row.counts.waiting, 2);
    assert.equal(row.counts.submitted, 0, 'status itself is unchanged');
    // Marking s1 done takes him off the waiting count.
    await mark(store, { assignmentId: id, studentId: 's1' }, 1300);
    row = await list(store, 1400);
    assert.equal(row.counts.waiting, 1);
    // Older hand-in homework counts handed-in work only.
    const old = await api.homeworkApi(store, T, { action: 'create', classId: 'et', type: 'other', title: 'Write', details: 'x' }, 1500, newId);
    await api.homeworkApi(store, T, { action: 'publish', classId: 'et', assignmentId: old.id }, 1501, newId);
    await api.homeworkApi(store, {}, { action: 'submit', ...S1, assignmentId: old.id, answer: 'done' }, 1600, newId);
    const rows = (await api.homeworkApi(store, T, { action: 'teacherList', classId: 'et' }, 1700, newId)).assignments;
    assert.equal(rows.find(a => a.id === old.id).counts.waiting, 1);
    // Unpublished again (a draft): boys cannot see it, so it does not count.
    await api.homeworkApi(store, T, { action: 'unpublish', classId: 'et', assignmentId: old.id }, 1800, newId);
    const again = (await api.homeworkApi(store, T, { action: 'teacherList', classId: 'et' }, 1900, newId)).assignments;
    assert.equal(again.find(a => a.id === old.id).counts.waiting, 0);
  });
}
