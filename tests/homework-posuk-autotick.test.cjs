'use strict';
// #1574: Posuk Practice homework ticks by itself from the boy's saved work, checked by the homework server against the
// assignment itself (never the address the page was opened with), also when he practiced straight from Posuk Practice.
// Fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const live = require('../backend/functions/homework-core.cjs');
const staging = require('../backend/functions/homework-staging/homework-core.cjs');
const TE = require('../backend/functions/homework-tool-evidence.cjs');

function makeStore(seed) {
  const data = JSON.parse(JSON.stringify(seed));
  const parts = p => p.split('/');
  const get = async p => { let n = data; for (const k of parts(p)) { if (n == null) return null; n = n[k]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); };
  const set = async (p, v) => { const k = parts(p); let n = data; for (const s of k.slice(0, -1)) n = n[s] = n[s] || {}; if (v === null) delete n[k[k.length - 1]]; else n[k[k.length - 1]] = JSON.parse(JSON.stringify(v)); };
  const tx = async (p, fn) => { const cur = await get(p); const out = fn(cur); if (out === undefined) return { committed: false }; await set(p, out); return { committed: true }; };
  const reads = [];
  return { get: async p => { reads.push(p); return get(p); }, set, tx, data, reads };
}
const seed = () => ({
  b3Games: {
    admins: {},
    workspaces: { 'b3-2026': {
      classes: { et: { name: 'ET', toolGrants: { homework: true }, members: { s1: { active: true }, s2: { active: true } } },
        wt: { name: 'WT', toolGrants: { homework: true }, members: { s1: { active: true } } } },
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
let n = 0; const newId = () => 'z' + (++n);
const posuk = (from, to, skills = ['reading'], extra = {}) => ({ type: 'posuk', details: { sefer: 'Bereishis', perek: 23, from, to, skills, ...extra } });
// A sent recording, as posuk-review-core writes it when the boy really sends it.
const sent = (start, end, at, extra = {}) => ({ id: 'r' + at, studentId: 's1', classId: 'et', sefer: 'Bereishis', perek: 23, startPosuk: start, endPosuk: end, status: 'pending', submittedAt: at, ...extra });
const tryRec = (start, end, at, extra = {}) => ({ timestamp: at, sefer: 'Bereishis', perek: 23, posukStart: start, posukEnd: end, ...extra });

for (const [name, api, auth] of [['live', live, T], ['staging', staging, TS]]) {
  const setup = async (items, { autoDone = true, publishNow = true } = {}) => {
    const store = makeStore(seed());
    const { id } = await api.homeworkApi(store, auth, { action: 'create', classId: 'et', title: 'Chayei Sarah 23', details: '', items, autoDone, publishNow }, 1000, newId);
    return { store, id };
  };
  const list = async store => (await api.homeworkApi(store, {}, { action: 'studentList', ...S1 }, 5000, newId)).assignments;
  const addSent = (store, sub) => { store.data.posukPractice = store.data.posukPractice || {}; (store.data.posukPractice.submissions = store.data.posukPractice.submissions || {}).s1 = { ...(store.data.posukPractice.submissions?.s1 || {}), [sub.id]: sub }; };
  const addTry = (store, key, id, a) => { store.data.posukPractice = store.data.posukPractice || {}; const att = store.data.posukPractice.attempts = store.data.posukPractice.attempts || {}; ((att.s1 = att.s1 || {})[key] = att.s1[key] || {})[id] = a; };

  test(name + ': a recording sent straight from Posuk Practice (no homework link) ticks the part and finishes the homework', async () => {
    const { store, id } = await setup([posuk(1, 3)]);
    addSent(store, sent(1, 3, 2000));
    const a = (await list(store)).find(x => x.id === id);
    assert.equal(a.status, 'approved');
    assert.ok(a.itemsDone[Object.keys(a.itemsDone)[0]]);
    const rec = store.data.assignmentCenter.workspaces['b3-2026'].classes.et.students.s1.assignments[id];
    assert.ok(rec.autoCompleted && Object.keys(rec.itemsAuto).length === 1, 'marked as ticked by the site');
  });

  test(name + ': syncTools from Posuk Practice ticks it even if he never opened his homework, so the teacher sees it at once', async () => {
    const { store, id } = await setup([posuk(1, 2)]);
    addSent(store, sent(1, 2, 2000));
    const r = await api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 2100, newId);
    assert.deepEqual(r.done, [id]);
    const t = await api.homeworkApi(store, auth, { action: 'teacherList', classId: 'et' }, 2200, newId);
    const row = t.assignments.find(x => x.id === id);
    assert.equal(row.students.s1.status, 'approved');
    assert.equal(row.students.s2.status, 'assigned', 'the other boy is untouched');
  });

  test(name + ': a saved but unsent recording (draft) never counts, even if the try says submitted', async () => {
    const { store, id } = await setup([posuk(1, 3)]);
    addTry(store, 'ChayeiSarah_23_1-3', 'd1', tryRec(1, 3, 2000, { combinedAudioStoragePath: 'x', combinedSubmitted: true }));
    const a = (await list(store)).find(x => x.id === id);
    assert.equal(a.status, 'assigned');
    assert.deepEqual(a.itemsDone, {});
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 0/3');
  });

  test(name + ': old work, another class, another perek or sefer, a deleted recording or Mishnayos do not count', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    addSent(store, sent(1, 1, 900));                                  // before the homework was given
    addSent(store, sent(1, 1, 2001, { classId: 'wt' }));              // sent while signed in to another class
    addSent(store, sent(1, 1, 2002, { perek: 24 }));
    addSent(store, sent(1, 1, 2003, { sefer: 'Shemos' }));
    addSent(store, sent(1, 1, 2004, { status: 'deleted' }));
    addSent(store, sent(1, 1, 2005, { unit: 'mishnah' }));
    const a = (await list(store)).find(x => x.id === id);
    assert.equal(a.status, 'assigned');
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 0/1');
  });

  test(name + ': part of the pesukim shows exactly what is left; the rest later finishes it (several recordings add up)', async () => {
    const { store, id } = await setup([posuk(1, 3)]);
    addSent(store, sent(1, 2, 2000));
    let a = (await list(store)).find(x => x.id === id);
    assert.equal(a.status, 'assigned');
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 2/3');
    addSent(store, sent(3, 3, 3000));
    a = (await list(store)).find(x => x.id === id);
    assert.equal(a.status, 'approved');
  });

  test(name + ': every required skill must be met (Understand from Chumash Chidon), Translate from a recording or translation practice', async () => {
    const { store, id } = await setup([posuk(1, 1, ['reading', 'translate', 'understand'])]);
    addSent(store, sent(1, 1, 2000));
    let a = (await list(store)).find(x => x.id === id);
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 1/1 · Translate 1/1 · Understand (Chumash Chidon) 0/1');
    addTry(store, 'ChayeiSarah_23_1', 'q1', tryRec(1, 1, 2500, { questionResults: { 0: { verdict: 'correct' } }, questionTotal: 1, questionScore: '100%' }));
    a = (await list(store)).find(x => x.id === id);
    assert.equal(a.status, 'approved');
    const { store: s2, id: id2 } = await setup([posuk(1, 1, ['translate'])]);
    addTry(s2, 'ChayeiSarah_23_1', 't1', tryRec(1, 1, 2500, { translationChunkResults: { 0: { correct: true } }, translationScore: '80%' }));
    assert.equal((await list(s2)).find(x => x.id === id2).status, 'approved');
  });

  test(name + ': sent back, excused, handed in or Done work is left exactly as it is', async () => {
    for (const rec of [{ status: 'returned' }, { status: 'submitted' }, { status: 'approved' }, { status: 'assigned', excused: { why: 'absent', at: 1500, by: 't1' } }]) {
      const { store, id } = await setup([posuk(1, 1)]);
      await list(store);
      const p = store.data.assignmentCenter.workspaces['b3-2026'].classes.et.students.s1.assignments;
      p[id] = { ...p[id], ...rec };
      const before = JSON.stringify(p[id]);
      addSent(store, sent(1, 1, 2000));
      await list(store);
      await api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 6000, newId);
      assert.equal(JSON.stringify(p[id]), before, JSON.stringify(rec));
    }
  });

  test(name + ': a part the teacher un-ticked is not ticked again by older work, only by work saved after that', async () => {
    const { store, id } = await setup([posuk(1, 1), { type: 'other', details: {}, note: 'Read to a parent' }]);
    addSent(store, sent(1, 1, 2000));
    let a = (await list(store)).find(x => x.id === id);
    const itemId = Object.keys(a.itemsDone)[0];
    await api.homeworkApi(store, auth, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId, done: false }, 7000, newId);
    a = (await list(store)).find(x => x.id === id);
    assert.deepEqual(a.itemsDone, {}, 'stays un-ticked');
    addSent(store, sent(1, 1, 8000));
    const r = await api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 8100, newId);
    assert.ok(r.ok);
    a = (await list(store)).find(x => x.id === id);
    assert.ok(a.itemsDone[itemId], 'new work ticks it');
    assert.equal(a.status, 'in_progress', 'the teacher-marked part still waits for the teacher');
  });

  test(name + ': itemDone from a page no longer ticks a Posuk part without saved work', async () => {
    const { store, id } = await setup([posuk(1, 2)]);
    const a = (await list(store)).find(x => x.id === id);
    const itemId = a.items[0].id;
    await assert.rejects(api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6000, newId), /Not finished yet: Reading 0\/2/);
    addSent(store, sent(1, 2, 5500));
    const r = await api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6100, newId);
    assert.equal(r.allDone, true);
  });

  test(name + ': repeating or reloading never counts twice or moves the tick time; a draft homework is never ticked', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    addSent(store, sent(1, 1, 2000));
    const first = (await list(store)).find(x => x.id === id).itemsDone;
    await api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 9000, newId);
    assert.deepEqual((await list(store)).find(x => x.id === id).itemsDone, first);
    const { store: d } = await setup([posuk(1, 1)], { publishNow: false });
    addSent(d, sent(1, 1, 2000));
    assert.equal((await list(d)).length, 0);
    assert.deepEqual(d.data.assignmentCenter.workspaces['b3-2026'].classes.et.students || {}, {});
  });

  test(name + ': only his own records are read, and his practice tries only when sent recordings are not enough', async () => {
    const { store } = await setup([posuk(1, 1)]);
    addSent(store, sent(1, 1, 2000));
    store.reads.length = 0;
    await list(store);
    assert.ok(store.reads.includes('posukPractice/submissions/s1'));
    assert.ok(!store.reads.some(p => p.startsWith('posukPractice/attempts')), 'tries not read when the recording is enough');
    assert.ok(!store.reads.some(p => /posukPractice\/(submissions|attempts)\/(?!s1$)/.test(p)), 'no other boy');
    assert.ok(!store.reads.includes('posukPractice/submissions') && !store.reads.includes('posukPractice'), 'no whole-tree read');
  });

  // ---- review on #1576: stale measurements, shared boys, untrusted practice tries ----
  // A store whose next save of a homework record first lets "someone else" act (the teacher), as if at the same moment.
  const raceBefore = (store, act) => { const tx = store.tx; let fired = false;
    store.tx = async (p, fn) => { if (!fired && /\/assignments\//.test(p)) { fired = true; await act(); } return tx(p, fn); }; };
  const recOf = (store, id) => store.data.assignmentCenter.workspaces['b3-2026'].classes.et.students.s1.assignments[id];
  const defOf = (store, id) => store.data.assignmentCenter.workspaces['b3-2026'].classes.et.definitions[id];

  test(name + ': a teacher un-tick landing while the site is checking is not undone by the older work', async () => {
    const { store, id } = await setup([posuk(1, 1), { type: 'other', details: {}, note: 'Ask a parent' }]);
    addSent(store, sent(1, 1, 2000));
    let a = (await list(store)).find(x => x.id === id);
    const itemId = a.items[0].id;
    await api.homeworkApi(store, auth, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId, done: false }, 7000, newId);
    // Pretend a check started before the un-tick: it measured with no cut-off, then the un-tick lands, then it saves.
    const rec = recOf(store, id); delete rec.itemsUnmarked;
    raceBefore(store, () => { recOf(store, id).itemsUnmarked = { [itemId]: 7000 }; });
    await api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 7100, newId);
    assert.equal(recOf(store, id).itemsDone?.[itemId], undefined, 'the un-tick wins');
  });

  test(name + ': itemDone measured before a teacher un-tick does not tick with the older work', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    await list(store);
    addSent(store, sent(1, 1, 2000));
    const itemId = defOf(store, id).items[0].id;
    raceBefore(store, () => { recOf(store, id).itemsUnmarked = { [itemId]: 6050 }; });
    await assert.rejects(api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6100, newId), /Not finished yet|try again/i);
    assert.equal(recOf(store, id).itemsDone?.[itemId], undefined);
  });

  // Review 8135613993: itemDone found the part already ticked (so it measured nothing), then the teacher un-ticked it before the
  // save. The save must not tick it again with no evidence: it asks him to try again, and the retry measures afresh.
  test(name + ': itemDone that saw the part ticked, then the teacher un-ticks before the save, does not re-tick it without work', async () => {
    const { store, id } = await setup([posuk(1, 1), { type: 'other', details: {}, note: 'Ask a parent' }]);
    await list(store);
    const itemId = defOf(store, id).items[0].id;
    await api.homeworkApi(store, auth, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId, done: true }, 5500, newId);
    assert.ok(recOf(store, id).itemsDone[itemId], 'ticked by the teacher at first');
    raceBefore(store, () => api.homeworkApi(store, auth, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId, done: false }, 6050, newId));
    await assert.rejects(api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6100, newId), /try again/i);
    assert.equal(recOf(store, id).itemsDone?.[itemId], undefined, 'the un-tick wins; no tick without saved work');
    assert.equal(recOf(store, id).itemsAuto?.[itemId], undefined);
    // The retry measures: no work yet, so still not done; work sent after the un-tick then ticks it.
    await assert.rejects(api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6200, newId), /Not finished yet: Reading 0\/1/);
    addSent(store, sent(1, 1, 6300));
    const r = await api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6400, newId);
    assert.ok(r.itemsDone[itemId]);
  });

  test(name + ': itemDone on a part still ticked changes nothing and is not an error', async () => {
    const { store, id } = await setup([posuk(1, 1), { type: 'other', details: {}, note: 'Ask a parent' }]);
    addSent(store, sent(1, 1, 2000));
    const a = (await list(store)).find(x => x.id === id);
    const itemId = a.items[0].id, at = recOf(store, id).itemsDone[itemId];
    const r = await api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6100, newId);
    assert.equal(r.itemsDone[itemId], at, 'tick time unchanged');
  });

  // Review 8135613993: when his classes cannot be read, older work without a class must not count (fail closed). The homework
  // server already refuses him unless his membership list shows this class, so nothing is measured or ticked at all.
  for (const [what, memberships] of [['missing', undefined], ['empty', {}], ['inactive only', { m: { workspaceId: 'b3-2026', classId: 'et', active: false } }],
    ['another year only', { m: { workspaceId: 'b3-2025', classId: 'et' } }], ['only another class', { m: { workspaceId: 'b3-2026', classId: 'wt' } }]]) {
    test(name + ': his membership list is ' + what + ': no automatic tick from any work; the teacher can still tick', async () => {
      const { store, id } = await setup([posuk(1, 1)]);
      if (memberships === undefined) delete store.data.b3Games.students.s1.memberships; else store.data.b3Games.students.s1.memberships = memberships;
      addSent(store, sent(1, 1, 2000, { classId: undefined }));
      addSent(store, sent(1, 1, 2001));
      await assert.rejects(list(store));
      await assert.rejects(api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 6000, newId));
      const itemId = defOf(store, id).items[0].id;
      await assert.rejects(api.homeworkApi(store, {}, { action: 'itemDone', assignmentId: id, itemId, ...S1 }, 6000, newId));
      const untouched = recOf(store, id);
      assert.deepEqual([untouched.status, untouched.itemsDone || {}, untouched.itemsAuto || {}], ['assigned', {}, {}], 'nothing ticked');
      await api.homeworkApi(store, auth, { action: 'markDone', classId: 'et', assignmentId: id, studentId: 's1', itemId, done: true }, 6100, newId);
      assert.ok(recOf(store, id).itemsDone[itemId], 'manual teacher tick still works');
      assert.equal(recOf(store, id).itemsAuto?.[itemId], undefined, 'and is not marked as automatic');
    });
  }

  test(name + ': this class plus an inactive or other-year entry still counts as one class for older work', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    Object.assign(store.data.b3Games.students.s1.memberships, { old: { workspaceId: 'b3-2025', classId: 'wt' }, gone: { workspaceId: 'b3-2026', classId: 'wt', active: false } });
    addSent(store, sent(1, 1, 2000, { classId: undefined }));
    assert.equal((await list(store)).find(x => x.id === id).status, 'approved');
  });

  // #1589 (queued): a grade a teacher enters ("Heard by teacher") or a recording a teacher attaches is not the boy's submission.
  test(name + ': a teacher-entered grade or teacher-attached recording never ticks homework by itself', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    addSent(store, sent(1, 1, 2000, { id: 'h1', source: 'teacher_heard' }));
    addSent(store, sent(1, 1, 2001, { id: 'h2', source: 'teacher_upload' }));
    addSent(store, sent(1, 1, 2002, { id: 'h3', enteredBy: 't1' }));
    addSent(store, sent(1, 1, 2003, { id: 'h4', uploadedBy: 't1' }));
    const a = (await list(store)).find(x => x.id === id);
    assert.notEqual(a.status, 'approved');
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 0/1');
    addSent(store, sent(1, 1, 2100, { id: 'own', source: 'student' }));
    assert.equal((await list(store)).find(x => x.id === id).status, 'approved', 'his own send still counts');
  });

  test(name + ': the teacher widening the pesukim while the site is checking does not leave a tick for the old range', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    await list(store);
    addSent(store, sent(1, 1, 2000));
    raceBefore(store, () => { const d = defOf(store, id); d.items[0].details.to = 3; d.editedAt = 6050; });
    await api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 6100, newId);
    const rec = recOf(store, id);
    assert.deepEqual(rec.itemsDone || {}, {}, 'tick for 1:1 undone once 1:1–3 is asked');
    assert.notEqual(rec.status, 'approved');
    const a = (await list(store)).find(x => x.id === id);
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 1/3');
  });

  test(name + ': the homework withdrawn while the site is checking is not ticked', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    await list(store);
    addSent(store, sent(1, 1, 2000));
    raceBefore(store, () => { const d = defOf(store, id); d.audience = ['s2']; });
    await api.homeworkApi(store, {}, { action: 'syncTools', ...S1 }, 6100, newId);
    assert.deepEqual(recOf(store, id).itemsDone || {}, {});
  });

  test(name + ': a boy in two classes: work without a class counts for neither; work sent in this class counts', async () => {
    const { store, id } = await setup([posuk(1, 1, ['reading', 'understand'])]);
    store.data.b3Games.students.s1.memberships.m2 = { workspaceId: 'b3-2026', classId: 'wt' };
    addSent(store, sent(1, 1, 2000, { classId: undefined }));
    addTry(store, 'ChayeiSarah_23_1', 'q1', tryRec(1, 1, 2100, { questionResults: { 0: {} }, questionTotal: 1 }));
    let a = (await list(store)).find(x => x.id === id);
    assert.match(Object.values(a.itemsLeft)[0].left, /^Reading 0\/1 · Understand \(Chumash Chidon\) 0\/1 · some older work has no class/);
    addSent(store, sent(1, 1, 3000));
    addTry(store, 'ChayeiSarah_23_1', 'q2', tryRec(1, 1, 3100, { questionResults: { 0: {} }, questionTotal: 1, classId: 'et' }));
    a = (await list(store)).find(x => x.id === id);
    assert.equal(a.status, 'approved');
  });

  test(name + ': a boy in one class keeps his older work without a class (unchanged)', async () => {
    const { store, id } = await setup([posuk(1, 1)]);
    addSent(store, sent(1, 1, 2000, { classId: undefined }));
    assert.equal((await list(store)).find(x => x.id === id).status, 'approved');
  });

  test(name + ': practice tries never give Reading, and only a whole Translate or every Understand question counts', async () => {
    const { store, id } = await setup([posuk(1, 1, ['reading', 'translate', 'understand'])]);
    addTry(store, 'ChayeiSarah_23_1', 'a', tryRec(1, 1, 2000, { hebrewFinalScore: 100, hebrewScore: 100 }));           // Reading only from a sent recording
    addTry(store, 'ChayeiSarah_23_1', 'b', tryRec(1, 1, 2001, { translationScore: '0%' }));                           // a score alone, not finished
    addTry(store, 'ChayeiSarah_23_1', 'c', tryRec(1, 1, 2002, { questionResults: { 0: {} }, questionTotal: 4, questionScore: '25%' })); // 1 of 4
    addTry(store, 'ChayeiSarah_23_1', 'd', tryRec(1, 1, 2003, { comprehensionScore: 100 }));                          // old field
    addTry(store, 'ChayeiSarah_23_1', 'e', tryRec(1, 1, 99999999, { questionResults: { 0: {}, 1: {} }, questionTotal: 2 })); // dated in the future
    let a = (await list(store)).find(x => x.id === id);
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 0/1 · Translate 0/1 · Understand (Chumash Chidon) 0/1');
    addTry(store, 'ChayeiSarah_23_1', 'f', tryRec(1, 1, 2100, { translationChunkResults: { 0: { correct: true } }, translationScore: '100%' }));
    addTry(store, 'ChayeiSarah_23_1', 'g', tryRec(1, 1, 2200, { questionResults: { 0: {}, 1: {}, 2: {}, 3: {} }, questionTotal: 4 }));
    a = (await list(store)).find(x => x.id === id);
    assert.equal(Object.values(a.itemsLeft)[0].left, 'Reading 0/1 · Translate 1/1 · Understand (Chumash Chidon) 1/1');
  });

  test(name + ': syncTools needs his own passcode and only touches his own class', async () => {
    const { store } = await setup([posuk(1, 1)]);
    await assert.rejects(api.homeworkApi(store, {}, { action: 'syncTools', ...S1, pin: '9999' }, 6000, newId));
    await assert.rejects(api.homeworkApi(store, {}, { action: 'syncTools', ...S1, classId: 'wt' }, 6000, newId));
  });
}

test('the evidence module is the same in live and staging', () => {
  const a = fs.readFileSync(path.join(__dirname, '../backend/functions/homework-tool-evidence.cjs'), 'utf8');
  const b = fs.readFileSync(path.join(__dirname, '../backend/functions/homework-staging/homework-tool-evidence.cjs'), 'utf8');
  assert.equal(a.replace(/\r\n/g, '\n'), b.replace(/\r\n/g, '\n'));
});

test('posukProgress: overlapping ranges, ranges beyond the part, and no double counting', () => {
  const item = posuk(2, 4);
  const r = TE.posukProgress({ item, since: 0, classId: 'et', submissions: { a: sent(1, 3, 10), b: sent(3, 3, 11), c: sent(4, 9, 12) } });
  assert.equal(r.complete, true);
  assert.deepEqual(r.skills.reading, { done: 3, total: 3 });
  assert.equal(TE.tracked({ type: 'other', details: {} }), false);
  assert.equal(TE.tracked(posuk(1, 1)), true);
  const old = { a: sent(2, 4, 10, { classId: undefined }) };
  assert.equal(TE.posukProgress({ item, since: 0, classId: 'et', submissions: old }).complete, false, 'unknown classes: older work not counted');
  assert.equal(TE.posukProgress({ item, since: 0, classId: 'et', soleClass: 'wt', submissions: old }).complete, false, 'his only class is another one');
  assert.equal(TE.posukProgress({ item, since: 0, classId: 'et', soleClass: 'et', submissions: old }).complete, true, 'his only class is this one');
});

test('Posuk Practice asks Homework to look after it saves work, on the normal page too', () => {
  const page = fs.readFileSync(path.join(__dirname, '../record_pesukim/student.html'), 'utf8');
  const mode = fs.readFileSync(path.join(__dirname, '../assignment-center/homework-mode.js'), 'utf8');
  assert.match(page, /function markTaskSaved\(task\)\{\s*attemptSaved\[task\] = true;\s*homeworkSync\(\);/);
  assert.equal((page.match(/combinedSubmitted:true, submittedAt:Date\.now\(\) \}\)\.catch\(\(\) => \{\}\);\s*homeworkSync\(\);/g) || []).length, 2);
  assert.match(mode, /syncTools: function \(\) \{ return syncTools\(\); \}[\s\S]*if \(!active\) return;/);
  assert.match(mode, /action: 'syncTools'/);
  // New practice tries say which class they were for (Reading, Understand, Translate saves), so a boy in two classes is credited once.
  assert.equal((page.match(/classId: \(await studentClassIdForHelp\(\)\) \|\| null,/g) || []).length, 5);
});
