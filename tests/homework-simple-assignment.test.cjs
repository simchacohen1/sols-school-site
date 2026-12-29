'use strict';
// Simple Create Assignment: one-step Send, automatic Done, teacher-marked "Other" parts, new activity types.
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
      classes: { et: { name: 'ET', toolGrants: { homework: true }, members: { s1: { active: true }, s2: { active: true } } } },
      teachers: { t1: { active: true, classIds: { et: true } } }
    } },
    students: {
      s1: { profile: { name: 'Sam One' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } },
      s2: { profile: { name: 'Dan Two' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } }
    }
  },
  b3Private: { passcodes: { s1: { passcode: '1111' }, s2: { passcode: '2222' } } }
});
const T = { identity: { uid: 't1', email: 't1@x.org', email_verified: true, firebase: { sign_in_provider: 'google.com' } } };
const TS = { identity: { uid: 't1', email: 't1@x.org', email_verified: true, firebase: { sign_in_provider: 'password' } } };
const S1 = { studentId: 's1', studentName: 'Sam One', pin: '1111', classId: 'et' };
let n = 0; const newId = () => 'y' + (++n);
const ITEMS = [
  { type: 'posuk', details: { sefer: 'Bereishis', perek: 18, from: 1, to: 5, skills: ['reading'] } },
  { type: 'mishnayos', details: { masechta: 'Berachos', perek: 2, from: 1, to: 3 } },
  { type: 'weeklyQuiz', details: { quizId: 'q_1', quizTitle: 'Vayeira quiz' } },
  { type: 'other', details: {}, note: 'Page 12 in the workbook' }
];

// #1574: a Posuk part is ticked only from his saved work, so the tests save a (fictional) sent recording first.
const sentRecording = (store, at) => { store.data.posukPractice = { submissions: { s1: { r1: { classId: 'et', sefer: 'Bereishis', perek: 18, startPosuk: 1, endPosuk: 5, status: 'pending', submittedAt: at } } } }; };

for (const [name, api, auth] of [['live', live, T], ['staging', staging, TS]]) {
  test(name + ': one-step Send publishes to the whole class with new parts kept', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, auth, { action: 'create', classId: 'et', title: 'Posuk Practice: Vayeira 18:1–5', details: '', items: ITEMS, autoDone: true, publishNow: true }, 1000, newId);
    const list = await api.homeworkApi(store, auth, { action: 'teacherList', classId: 'et' }, 1001, newId);
    const row = list.assignments.find(a => a.id === id);
    assert.equal(row.publicationState, 'published');
    assert.equal(row.autoDone, true);
    assert.deepEqual(row.items[1].details, { masechta: 'Berachos', perek: 2, from: 1, to: 3 });
    assert.deepEqual(row.items[2].details, { quizId: 'q_1', quizTitle: 'Vayeira quiz' });
    assert.deepEqual(Object.keys(row.students).sort(), ['s1', 's2']);
    const mine = await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 1002, newId);
    assert.equal(mine.assignments.length, 1);
    assert.equal(mine.assignments[0].autoDone, true);
  });

  test(name + ': finishing every part marks a boy Done by itself; Other is ticked by the teacher only', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, auth, { action: 'create', classId: 'et', title: 'Mixed', details: '', items: [ITEMS[0], ITEMS[3]], autoDone: true, publishNow: true }, 1000, newId);
    let a = (await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 1001, newId)).assignments[0];
    const [posuk, other] = a.items;
    const done = r => api.homeworkApi(store, {}, { action: 'itemDone', ...S1, assignmentId: id, itemId: r }, 1002, newId);
    await assert.rejects(done(other.id), { code: 403 });
    sentRecording(store, 1001);
    let r = await done(posuk.id);
    assert.equal(r.allDone, false);
    a = (await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 1003, newId)).assignments[0];
    assert.equal(a.status, 'in_progress');
    // The teacher ticks the Other part: now he is Done with no hand-in and no check.
    await api.homeworkApi(store, auth, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId: other.id }, 1004, newId);
    a = (await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 1005, newId)).assignments[0];
    assert.equal(a.status, 'approved');
    assert.ok(a.completedAt);
    // Un-ticking sends him back to Started.
    await api.homeworkApi(store, auth, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId: other.id, done: false }, 1006, newId);
    a = (await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 1007, newId)).assignments[0];
    assert.equal(a.status, 'in_progress');
    // The other boy never started.
    const list = await api.homeworkApi(store, auth, { action: 'teacherList', classId: 'et' }, 1008, newId);
    assert.equal(list.assignments[0].students.s2.status, 'assigned');
  });

  test(name + ': older assignments (no autoDone) still need hand-in and the teacher check', async () => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, auth, { action: 'create', classId: 'et', title: 'Old style', details: '', items: [ITEMS[0]] }, 1000, newId);
    await api.homeworkApi(store, auth, { action: 'publish', classId: 'et', assignmentId: id }, 1001, newId);
    const a = (await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 1002, newId)).assignments[0];
    assert.equal(a.autoDone, false);
    sentRecording(store, 1002);
    await api.homeworkApi(store, {}, { action: 'itemDone', ...S1, assignmentId: id, itemId: a.items[0].id }, 1003, newId);
    const after = (await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 1004, newId)).assignments[0];
    assert.equal(after.status, 'in_progress');
  });
}

test('mishnayos and quiz parts are validated', async () => {
  const store = makeStore(seed());
  const create = items => live.homeworkApi(store, T, { action: 'create', classId: 'et', title: 'x', items }, 1, newId);
  await assert.rejects(create([{ type: 'mishnayos', details: { masechta: '', perek: 1, from: 1 } }]), /masechta/);
  await assert.rejects(create([{ type: 'mishnayos', details: { masechta: 'Berachos', perek: 2, from: 4, to: 2 } }]), /last mishna/);
  await assert.rejects(create([{ type: 'other', details: {} }, { type: 'nope' }]), /choose an activity/);
});
