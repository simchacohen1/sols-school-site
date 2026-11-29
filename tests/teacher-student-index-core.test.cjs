'use strict';
// Unit tests for the teacher-to-student index (no emulator needed). Synthetic data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const idx = require('../backend/functions/teacher-student-index-core.cjs');

const R = 'b3Games/workspaces/b3-2026';
// Tiny in-memory store with the same shape as the real one: get(path), update({path: value|null}).
function memStore(data) {
  const tree = JSON.parse(JSON.stringify(data));
  const walk = (p, create) => {
    let n = tree;
    for (const k of p.split('/').filter(Boolean)) { if (n == null || typeof n !== 'object') return [null, null]; if (!(k in n) && create) n[k] = {}; n = n[k]; }
    return n;
  };
  const setAt = (p, v) => {
    const keys = p.split('/').filter(Boolean), last = keys.pop();
    let n = tree;
    for (const k of keys) { if (n[k] == null || typeof n[k] !== 'object') { if (v == null) return; n[k] = {}; } n = n[k]; }
    if (v == null) delete n[last]; else n[last] = v;
  };
  return { tree, get: async p => { const v = walk(p); return v === undefined ? null : v; }, update: async u => { for (const [p, v] of Object.entries(u)) setAt(p, v); } };
}
const seed = () => ({ b3Games: { workspaces: { 'b3-2026': {
  teachers: {
    t_alpha: { active: true, classIds: { alpha: true } },
    t_beta: { active: true, classIds: { beta: true } },
    t_both: { active: true, classIds: { alpha: true, beta: true, '*': true } },
    t_off: { active: false, classIds: { alpha: true } },
  },
  classes: {
    alpha: { members: { s1: { active: true }, s2: { active: true }, s_archived: { active: false }, 'bad.key': { active: true } } },
    beta: { members: { s2: { active: true }, s3: { active: true } } },
  },
} } } });
const row = (store, uid) => Object.keys(store.tree.b3Games.workspaces['b3-2026'].teacherStudentIndex?.[uid] || {}).sort();

test('full plan links every active member of every class of an active teacher, including multi-class students', async () => {
  const store = memStore(seed());
  const { updates, summary } = await idx.planFullIndex(store);
  await store.update(updates);
  assert.deepEqual(row(store, 't_alpha'), ['s1', 's2']);
  assert.deepEqual(row(store, 't_beta'), ['s2', 's3']);
  assert.deepEqual(row(store, 't_both'), ['s1', 's2', 's3']);
  assert.deepEqual(row(store, 't_off'), []);
  assert.equal(summary.multiClassStudents, 1);
  assert.equal(summary.studentsLinked, 3);
  assert.equal(summary.linksToAdd, 7);
});

test('full plan is idempotent and removes links that no longer hold, including for deleted teachers', async () => {
  const data = seed();
  data.b3Games.workspaces['b3-2026'].teacherStudentIndex = { t_alpha: { s1: true, s3: true }, ghost: { s1: true } };
  const store = memStore(data);
  const first = await idx.planFullIndex(store);
  assert.equal(first.updates[`${R}/teacherStudentIndex/t_alpha/s3`], null);
  assert.equal(first.updates[`${R}/teacherStudentIndex/ghost/s1`], null);
  await store.update(first.updates);
  const second = await idx.planFullIndex(store);
  assert.deepEqual(second.updates, {});
});

test('a member change only affects teachers of that class, and keeps a student linked through another shared class', async () => {
  const store = memStore(seed());
  await store.update((await idx.planFullIndex(store)).updates);
  // s2 leaves alpha but stays in beta: t_alpha loses them, t_beta and t_both keep them.
  await store.update({ [`${R}/classes/alpha/members/s2/active`]: false });
  assert.deepEqual(await idx.reconcileStudent(store, 'alpha', 's2'), { changed: 1 });
  assert.deepEqual(row(store, 't_alpha'), ['s1']);
  assert.deepEqual(row(store, 't_beta'), ['s2', 's3']);
  assert.deepEqual(row(store, 't_both'), ['s1', 's2', 's3']);
  // s2 also leaves beta: now t_both loses them too.
  await store.update({ [`${R}/classes/beta/members/s2`]: null });
  await idx.reconcileStudent(store, 'beta', 's2');
  assert.deepEqual(row(store, 't_both'), ['s1', 's3']);
  assert.deepEqual(row(store, 't_beta'), ['s3']);
  // A brand-new member appears.
  await store.update({ [`${R}/classes/beta/members/s9`]: { active: true } });
  await idx.reconcileStudent(store, 'beta', 's9');
  assert.deepEqual(row(store, 't_beta'), ['s3', 's9']);
  assert.deepEqual(row(store, 't_alpha'), ['s1']);
});

test('teacher changes rebuild that teacher: class added, class removed, deactivated, deleted', async () => {
  const store = memStore(seed());
  await store.update((await idx.planFullIndex(store)).updates);
  await store.update({ [`${R}/teachers/t_alpha/classIds/beta`]: true });
  await idx.reconcileTeacher(store, 't_alpha');
  assert.deepEqual(row(store, 't_alpha'), ['s1', 's2', 's3']);
  await store.update({ [`${R}/teachers/t_alpha/classIds/alpha`]: null });
  await idx.reconcileTeacher(store, 't_alpha');
  assert.deepEqual(row(store, 't_alpha'), ['s2', 's3']);
  await store.update({ [`${R}/teachers/t_alpha/active`]: false });
  await idx.reconcileTeacher(store, 't_alpha');
  assert.deepEqual(row(store, 't_alpha'), []);
  await store.update({ [`${R}/teachers/t_beta`]: null });
  await idx.reconcileTeacher(store, 't_beta');
  assert.deepEqual(row(store, 't_beta'), []);
  // Re-activated (Owner Admin "assign" sets active true again).
  await store.update({ [`${R}/teachers/t_alpha`]: { active: true, classIds: { alpha: true } } });
  await idx.reconcileTeacher(store, 't_alpha');
  assert.deepEqual(row(store, 't_alpha'), ['s1', 's2']);
});

test('invalid ids and an inactive teacher are never written', async () => {
  const store = memStore(seed());
  assert.deepEqual(await idx.reconcileTeacher(store, 'bad.uid'), { changed: 0 });
  assert.deepEqual(await idx.reconcileStudent(store, 'alpha', 'bad/id'), { changed: 0 });
  await idx.reconcileTeacher(store, 't_off');
  assert.deepEqual(row(store, 't_off'), []);
  await idx.reconcileTeacher(store, 't_alpha');
  assert.ok(!row(store, 't_alpha').includes('bad.key'));
});
