'use strict';
// Absent / Excused (the owner, 21 Dec 2026): a teacher marks a boy's Posuk Practice recording, a missed pasuk, a whole day, or a
// homework assignment as Absent or Excused with one tap. Such an item is NOT a 0 in Weekly marks -> Nigri: it does not count at
// all. It shows as "Absent" / "Excused" in the breakdown, the parents' PDF and the teacher's marking screens.
// A whole day drops that day's 0s; a recording he really made and was graded on still counts (the owner's choice).
// These tests lock the rules in so a later change cannot quietly turn an excused item back into a 0.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('../shared/weekly-practice-marks-core.js');
const review = require('../backend/functions/posuk-review-core.cjs');

const range = C.weekRange('2026-12-13');                    // Sun Dec 13 - Sat Dec 19
const at = (day, h) => C.nyMidnightMs(day) + (h || 10) * 3600000;
const key = (day, pasuk, extra) => Object.assign({ id: 'r' + day.slice(-2) + pasuk, status: 'scored', score: 8, submittedAt: at(day), posukKeys: ['ChayeiSarah_23_' + pasuk],
  sefer: 'Bereishis', perek: 23, startPosuk: pasuk, endPosuk: pasuk }, extra || {});
const missedOn = (day, pasuk) => ({ day, key: 'ChayeiSarah_23_' + pasuk, label: 'Bereishis · Perek 23 · Pasuk ' + pasuk });

// ---------- the mark ----------
test('an excused recording is left out (not a 0): the mark is the average of the rest', () => {
  const subs = { a: key('2026-12-14', 1, { score: 10 }), b: key('2026-12-15', 2, { score: 2, excused: { why: 'absent' } }) };
  const res = C.collectStudent({ submissions: subs }, range);
  assert.equal(res.posuk.mark, 100);
  assert.equal(res.posuk.n, 1);
  assert.equal(res.posuk.excused, 1);
  const row = res.details.posuk.find(d => d.excused);
  assert.equal(row.scoreText, 'Absent');
  assert.equal(row.score, null);
  assert.deepEqual(row.excuse, { sub: 'r152' });
});

test('a missed pasuk marked Excused is not a 0; another missed pasuk still is', () => {
  const ex = { '2026-12-16': { day: '', pesukim: { ChayeiSarah_23_3: 'excused' } } };
  const res = C.collectStudent({ submissions: { a: key('2026-12-15', 1, { score: 7 }) }, missed: [missedOn('2026-12-16', 3), missedOn('2026-12-16', 4)], excusals: ex }, range);
  assert.equal(res.posuk.missed, 1);
  assert.equal(res.posuk.excused, 1);
  assert.equal(res.posuk.mark, 35);                          // (70 + 0) / 2, the excused one is not counted
  const ex3 = res.details.posuk.find(d => d.excused);
  assert.match(ex3.item, /Pasuk 3: Missed/);
  assert.equal(ex3.scoreText, 'Excused');
  assert.deepEqual(ex3.excuse, { day: '2026-12-16', key: 'ChayeiSarah_23_3' });
  assert.deepEqual(res.details.posuk.find(d => d.missed).excuse, { day: '2026-12-16', key: 'ChayeiSarah_23_4' });
});

test('a whole day Absent: that day\'s 0s go (missed pesukim, redo not redone), his graded work that day still counts', () => {
  const subs = { a: key('2026-12-16', 1, { score: 9 }), r: key('2026-12-16', 2, { status: 'redo', score: undefined }) };
  const ex = { '2026-12-16': { day: 'absent', pesukim: {} } };
  const res = C.collectStudent({ submissions: subs, missed: [missedOn('2026-12-16', 3)], excusals: ex }, range);
  assert.equal(res.posuk.mark, 90);
  assert.equal(res.posuk.missed, 0);
  assert.equal(res.posuk.redoZero, 0);
  assert.equal(res.posuk.excused, 2);
  const day = res.details.posuk.find(d => d.dayRow);
  assert.deepEqual([day.item, day.scoreText, day.excuse], ['Whole day', 'Absent', { day: '2026-12-16' }]);
  assert.ok(res.details.posuk.filter(d => d.byDay).every(d => d.excused === 'absent'));
  // without the day mark the same week has two 0s
  const plain = C.collectStudent({ submissions: subs, missed: [missedOn('2026-12-16', 3)] }, range);
  assert.equal(plain.posuk.mark, 30);
});

test('everything excused: no mark is sent for him (nothing to average), and an excused waiting recording is not "ungraded"', () => {
  const res = C.collectStudent({ submissions: { a: key('2026-12-14', 1, { excused: { why: 'excused' } }), p: key('2026-12-15', 2, { status: 'pending', score: undefined, excused: { why: 'absent' } }) } }, range);
  assert.equal(res.posuk.mark, null);
  assert.equal(res.ungraded, 0);
  const bodies = C.nigriBodies([{ sid: 'x', id: 'x', result: res }], range, 'B3 ET', { x: 'Boy X' });
  assert.equal(bodies.find(b => b.kind === 'posuk'), undefined);
});

test('an unknown "why" is ignored (counts as usual)', () => {
  const res = C.collectStudent({ submissions: { a: key('2026-12-14', 1, { score: 4, excused: { why: 'sick' } }) }, excusals: { '2026-12-14': { day: 'holiday' } } }, range);
  assert.equal(res.posuk.mark, 40);
  assert.equal(res.posuk.excused, undefined);
});

test('with PR 1471 (missed by pasuk): a boy marked off for the day does not count toward "half the class recorded it"', () => {
  const P = { '2026-12-15': 'present' };
  const did = { a: key('2026-12-15', 1) };
  // A recorded 23:1; B and C did not. B is marked Absent for the day. Without that: 1 of 3 recorded, not the class's pasuk.
  const without = C.missedPesukim({ A: did, B: {}, C: {} }, { A: P, B: P, C: P }, range);
  assert.equal(without.classPesukim['2026-12-15'], undefined);
  // With B off: 1 of 2 = half, so it is the class's pasuk; C missed it, and B's is listed so it can show as Absent.
  const withOff = C.missedPesukim({ A: did, B: {}, C: {} }, { A: P, B: P, C: P }, range, C.excusedDaysOf({ B: { '2026-12-15': { day: 'absent' } } }));
  assert.deepEqual(withOff.classPesukim['2026-12-15'].map(x => x.key), ['ChayeiSarah_23_1']);
  assert.deepEqual(withOff.byBoy.C.map(x => x.key), ['ChayeiSarah_23_1']);
  const b = C.collectStudent({ missed: withOff.byBoy.B, excusals: { '2026-12-15': { day: 'absent' } } }, range);
  assert.equal(b.posuk.mark, null);
  assert.equal(b.posuk.excused, 1);
});

test('the Nigri comment and the parents\' PDF say Absent / Excused and that they do not count', () => {
  const res = C.collectStudent({ submissions: { a: key('2026-12-14', 1, { score: 8 }), b: key('2026-12-15', 2, { excused: { why: 'absent' } }) }, missed: [missedOn('2026-12-16', 3)] }, range);
  assert.equal(C.markComment('posuk', res.posuk), "Did 1 of 2 recordings, which scored 80%. The 1 missed recording counts as 0, so this week's mark is 40%. 1 item marked Absent or Excused does not count.");
  const rep = C.parentReport({ kind: 'posuk', result: res.posuk, details: res.details.posuk, range, name: 'Boy X' });
  const row = rep.rows.find(r => r.excused);
  assert.equal(row.score, 'Absent');
  assert.ok(rep.summary.some(l => /Absent or Excused/.test(l) && /not a 0/.test(l)));
  const only = C.collectStudent({ submissions: { a: key('2026-12-14', 1, { score: 6 }), b: key('2026-12-15', 2, { excused: { why: 'excused' } }) } }, range);
  assert.equal(C.markComment('posuk', only.posuk), '1 graded posuk averaged. 1 item marked Absent or Excused does not count.');
});

// ---------- the server (studentRewardsAutoAward: posuk-excuse, posuk-excuse-missed, posuk-excusals) ----------
function fakeDb(initial = {}) {
  const root = JSON.parse(JSON.stringify(initial));
  const parts = p => p.split('/').filter(Boolean);
  const read = p => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root);
  const write = (p, v) => {
    const ks = parts(p); let o = root;
    ks.slice(0, -1).forEach(k => { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    if (v === null || v === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
  };
  const snap = v => ({ val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))) });
  return { root, ref(p) { return {
    async get() { return snap(read(p)); }, async set(v) { write(p, v); }, async remove() { write(p, null); },
    async transaction(fn) { const cur = read(p); const next = fn(cur === undefined ? null : JSON.parse(JSON.stringify(cur))); if (next === undefined) return { committed: false }; write(p, next); return { committed: true }; }
  }; } };
}
const scope = { students: { stu1: { classId: 'et', classIds: ['et'] } }, selected: 'et' };
function server(extra) {
  const db = fakeDb({ posukPractice: { submissions: { stu1: { r1: { id: 'r1', status: 'scored', score: 6, classId: 'et', pointsAwarded: 6 }, d1: { id: 'd1', status: 'deleted', classId: 'et' } }, stu9: { r9: { id: 'r9', status: 'scored', classId: 'wt' } } } }, ...(extra || {}) });
  return { db, r: review.createPosukReview({ rtdb: db, now: () => 5000 }) };
}

test('server: a teacher marks a recording Absent and undoes it; grade and points never change', async () => {
  const { db, r } = server();
  assert.deepEqual(await r.excuse({ teacherEmail: 't@x.test', scope, studentId: 'stu1', submissionId: 'r1', why: 'absent' }), { ok: true, excused: { why: 'absent', at: 5000 } });
  assert.deepEqual(db.root.posukPractice.submissions.stu1.r1.excused, { why: 'absent', at: 5000, by: 't@x.test' });
  assert.equal(db.root.posukPractice.submissions.stu1.r1.score, 6);
  assert.equal(db.root.posukPractice.submissions.stu1.r1.pointsAwarded, 6);
  await r.excuse({ teacherEmail: 't@x.test', scope, studentId: 'stu1', submissionId: 'r1', why: '' });
  assert.equal(db.root.posukPractice.submissions.stu1.r1.excused, undefined);
});

test('server: refuses a boy outside the teacher\'s class, a deleted recording and an unknown reason', async () => {
  const { r } = server();
  await assert.rejects(r.excuse({ scope, studentId: 'stu9', submissionId: 'r9', why: 'absent' }), e => e.code === 403);
  await assert.rejects(r.excuse({ scope, studentId: 'stu1', submissionId: 'd1', why: 'absent' }), e => e.code === 409);
  await assert.rejects(r.excuse({ scope, studentId: 'stu1', submissionId: 'r1', why: 'sick' }), /Absent or Excused/);
  await assert.rejects(r.excuseMissed({ scope, studentId: 'stu9', day: '2026-12-15', why: 'absent' }), e => e.code === 403);
  await assert.rejects(r.excuseMissed({ scope, studentId: 'stu1', day: '15-12-2026', why: 'absent' }), /Choose a day/);
  await assert.rejects(r.excuseMissed({ scope, studentId: 'stu1', day: '2026-12-15', posukKey: 'Bereishis Perek 1.2', why: 'absent' }), /cannot be marked/);
});

test('server: a missed pasuk and a whole day are saved, listed for the week only, and undone', async () => {
  const { db, r } = server();
  await r.excuseMissed({ teacherEmail: 't@x.test', scope, studentId: 'stu1', day: '2026-12-15', posukKey: 'ChayeiSarah_23_3', why: 'excused' });
  await r.excuseMissed({ teacherEmail: 't@x.test', scope, studentId: 'stu1', day: '2026-12-16', why: 'absent' });
  await r.excuseMissed({ teacherEmail: 't@x.test', scope, studentId: 'stu1', day: '2026-12-02', why: 'absent' });   // another week
  assert.deepEqual(db.root.posukPractice.excusals.stu1['2026-12-15'].pesukim.ChayeiSarah_23_3, { why: 'excused', at: 5000, by: 't@x.test' });
  const list = await r.listExcusals({ scope, studentIds: ['stu1', 'stu9'], from: '2026-12-13', to: '2026-12-19' });
  assert.deepEqual(list, { ok: true, students: { stu1: { '2026-12-15': { day: '', pesukim: { ChayeiSarah_23_3: 'excused' } }, '2026-12-16': { day: 'absent', pesukim: {} } } } });
  await r.excuseMissed({ scope, studentId: 'stu1', day: '2026-12-16', why: '' });
  assert.equal((db.root.posukPractice.excusals.stu1['2026-12-16'] || {}).day, undefined);
  await assert.rejects(r.listExcusals({ scope, studentIds: ['stu1'], from: '2026-12-01', to: '2026-12-19' }), /one-week/);
});

test('server: both copies of the grading function route the three actions for teachers', () => {
  for (const f of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']) {
    const src = fs.readFileSync(f, 'utf8');
    for (const a of ['posuk-excuse', 'posuk-excuse-missed', 'posuk-excusals']) {
      assert.ok(src.includes("'" + a + "'"), f + ': ' + a + ' is a teacher action');
      assert.ok(src.includes('action==="' + a + '"'), f + ': ' + a + ' is handled');
    }
  }
  assert.equal(fs.readFileSync('backend/functions/posuk-review-core.cjs', 'utf8'), fs.readFileSync('backend/functions-staging/posuk-review-core.cjs', 'utf8'), 'live and staging review core are the same');
});

// ---------- the pages ----------
test('pages: the grade card, the Weekly marks breakdown and the homework panel have the one-tap buttons', () => {
  const t = fs.readFileSync('record_pesukim/teacher.html', 'utf8');
  assert.match(t, /data-excuse="\$\{w\}"/);
  assert.match(t, /action:'posuk-excuse'/);
  const w = fs.readFileSync('record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(w, /action: 'posuk-excusals'/);
  assert.match(w, /C\.missedPesukim\(bySub, attendance\.presence, range, C\.excusedDaysOf\(excusals\.byStudent\)\)/);
  assert.match(w, /excusals: excusals\.byStudent\[p\.id\]/);
  assert.match(w, /k === 'posuk' && s\.excusalsError/, 'Posuk Practice cannot be sent when the marks could not be loaded');
  const h = fs.readFileSync('assignment-center/teacher.html', 'utf8');
  assert.match(h, /action:'markExcused'/);
  assert.match(fs.readFileSync('shared/weekly-marks-report-pdf.js', 'utf8'), /r\.excused/);
});

// ---------- homework (homeworkPortal: markExcused) ----------
const hwLive = require('../backend/functions/homework-core.cjs');
const hwStaging = require('../backend/functions/homework-staging/homework-core.cjs');
function hwStore(seed) {
  const data = JSON.parse(JSON.stringify(seed));
  const parts = p => p.split('/');
  const get = async p => { let n = data; for (const k of parts(p)) { if (n == null) return null; n = n[k]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); };
  const set = async (p, v) => { const k = parts(p); let n = data; for (const s of k.slice(0, -1)) n = n[s] = n[s] || {}; if (v === null) delete n[k[k.length - 1]]; else n[k[k.length - 1]] = JSON.parse(JSON.stringify(v)); };
  const tx = async (p, fn) => { const cur = await get(p); const out = fn(cur); if (out === undefined) return { committed: false }; await set(p, out); return { committed: true }; };
  return { get, set, tx, data };
}
const hwSeed = () => ({ b3Games: { admins: {}, workspaces: { 'b3-2026': {
  classes: { et: { name: 'ET', toolGrants: { homework: true }, members: { s1: { active: true }, s2: { active: true } } } },
  teachers: { t1: { active: true, classIds: { et: true } } } } },
  students: { s1: { profile: { name: 'Sam One' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } }, s2: { profile: { name: 'Dan Two' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } } } },
  b3Private: { passcodes: { s1: { passcode: '1111' }, s2: { passcode: '2222' } } } });
let hwN = 0; const hwId = () => 'h' + (++hwN);
for (const [name, api, provider] of [['live', hwLive, 'google.com'], ['staging', hwStaging, 'password']]) {
  const T = { identity: { uid: 't1', email: 't1@x.org', email_verified: true, firebase: { sign_in_provider: provider } } };
  test('homework ' + name + ': Absent / Excused for one boy: not missing, not late, counted apart; tap again undoes it', async () => {
    const store = hwStore(hwSeed());
    const { id } = await api.homeworkApi(store, T, { action: 'create', classId: 'et', type: 'other', title: 'Write', details: 'Two lines', assignedAt: 1000, dueAt: 2000, publishNow: true }, 1000, hwId);
    await api.homeworkApi(store, T, { action: 'publish', classId: 'et', assignmentId: id }, 1001, hwId).catch(() => {});
    const list = async () => (await api.homeworkApi(store, T, { action: 'teacherList', classId: 'et' }, 5000, hwId)).assignments[0];
    let row = await list();
    assert.equal(row.students.s1.late, true);
    assert.equal(row.counts.missing, 2);
    assert.deepEqual(await api.homeworkApi(store, T, { action: 'markExcused', classId: 'et', assignmentId: id, studentId: 's1', why: 'absent' }, 3000, hwId), { ok: true, excused: 'absent' });
    row = await list();
    assert.equal(row.students.s1.excused, 'absent');
    assert.equal(row.students.s1.late, false);
    assert.equal(row.counts.missing, 1);
    assert.equal(row.counts.excused, 1);
    const mine = (await api.homeworkApi(store, {}, { action: 'studentList', studentId: 's1', studentName: 'Sam One', pin: '1111', classId: 'et' }, 5000, hwId)).assignments[0];
    assert.equal(mine.late, false, 'the boy is not shown as late either');
    await assert.rejects(api.homeworkApi(store, T, { action: 'markExcused', classId: 'et', assignmentId: id, studentId: 's1', why: 'sick' }, 3100, hwId), /Absent or Excused/);
    await api.homeworkApi(store, T, { action: 'markExcused', classId: 'et', assignmentId: id, studentId: 's1', why: '' }, 3200, hwId);
    row = await list();
    assert.equal(row.students.s1.excused, null);
    assert.equal(row.students.s1.late, true);
  });
}
