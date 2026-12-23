'use strict';
// Class Activities in Class Reports: what the server records (opens, time, finished, competition scores), who may read it, and what the report says.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const core = require('../backend/functions/class-activities-core.cjs'), C = require('../class-activities/report-core.js'), Use = require('../class-activities/use.js');
const Reports = require('../class-reports/core.js');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');

// ---- the server, on a small pretend database (fictional boys) ----
function world() {
  const data = { b3Games: { students: { s1: { profile: { name: 'Avi' } }, s2: { profile: { name: 'Ben' } } }, workspaces: { 'b3-2026': {
    teachers: { t1: { active: true, classIds: { c1: true } }, t2: { active: true, classIds: { c2: true } }, t3: { active: true, classIds: { c1: true } } },
    classes: { c1: { active: true, toolGrants: { 'class-activities': true }, members: { s1: { active: true }, s2: { active: true } } }, c2: { active: true, toolGrants: { 'class-activities': true }, members: { s3: { active: true } } } } } } } };
  const at = (p, make) => { const k = p.split('/').filter(Boolean), last = k.pop(); let n = data; for (const x of k) { if (n[x] == null || typeof n[x] !== 'object') { if (!make) return [null]; n[x] = {}; } n = n[x]; } return [n, last]; };
  const copy = v => v == null ? null : JSON.parse(JSON.stringify(v));
  const get = async p => { const [n, k] = at(p); return n ? copy(n[k]) : null; };
  const set = async (p, v) => { const [n, k] = at(p, true); if (v == null) delete n[k]; else n[k] = copy(v); };
  // Like the real database: the first try sees nothing, then the real value.
  const transaction = async (p, fn) => { const real = await get(p); if (real !== null) fn(null); const v = fn(real); if (v !== undefined) await set(p, v); };
  const files = new Map(), clock = { t: Date.parse('2026-12-23T15:00:00Z') };
  const store = { get, set, transaction, update: async u => { for (const [p, v] of Object.entries(u)) await set(p, v); }, remove: p => set(p, null), oldKeys: async () => [] };
  const bucket = { file: n => ({ save: async b => files.set(n, b), delete: async () => files.delete(n) }) };
  let r = 0;
  const run = (identity, body) => core.handle({ body, identity, store, bucket, host: 'https://apps.test', ownerEmail: '', stagingPassword: false, now: () => clock.t, random: n => Buffer.alloc(n, ++r) });
  return { data, run, clock, use: () => data.classActivityUse['b3-2026'] };
}
const teacher = uid => ({ uid, firebase: { sign_in_provider: 'google.com' } }), boy = (id, c = 'c1') => ({ uid: 'u' + id, b3StudentRole: 'student', b3StudentId: id, b3ClassId: c });
const HTML = '<html><body>x<script>parent.postMessage({type:"sols-done"},"*")</script></body></html>', PLAIN = '<html><body>x</body></html>';
async function given(html = HTML) { const w = world(); w.id = (await w.run(teacher('t1'), { action: 'upload', name: 'Sample', classIds: ['c1'], html })).id; return w; }
const report = async (w, who = 't1') => (await w.run(teacher(who), { action: 'report', classId: 'c1' })).activities;

test('opens, time and finished are recorded for the boy who did it', async () => {
  const w = await given(), t0 = w.clock.t;
  await w.run(boy('s1'), { action: 'open', id: w.id });
  w.clock.t += 60000; await w.run(boy('s1'), { action: 'use', id: w.id, secs: 60 });
  w.clock.t += 30000; await w.run(boy('s1'), { action: 'use', id: w.id, secs: 30, done: true });
  const doneAt = w.clock.t;
  w.clock.t += 600000; await w.run(boy('s1'), { action: 'open', id: w.id });
  const [a] = await report(w), u = a.students.s1;
  assert.deepEqual([u.first, u.last, u.opens, u.secs, u.done], [t0, w.clock.t, 2, 90, doneAt]);
  assert.deepEqual(u.days, { '2026-12-23': 90 }); assert.equal(a.students.s2, undefined);
  assert.ok(a.tracked && a.tellsFinish); assert.equal(a.given, t0);
});
test('a refresh is not another open, and nobody gets more time than really passed', async () => {
  const w = await given();
  await w.run(boy('s1'), { action: 'open', id: w.id }); w.clock.t += 5000; await w.run(boy('s1'), { action: 'open', id: w.id });
  w.clock.t += 10000; await w.run(boy('s1'), { action: 'use', id: w.id, secs: 99999 });
  await w.run(boy('s1'), { action: 'use', id: w.id, secs: -50 }); await w.run(boy('s1'), { action: 'use', id: w.id, secs: 'x' });
  const u = (await report(w))[0].students.s1; assert.equal(u.opens, 1); assert.equal(u.secs, 15);
});
test('time for a boy who never opened it, or for another class, is refused', async () => {
  const w = await given();
  assert.deepEqual(await w.run(boy('s2'), { action: 'use', id: w.id, secs: 5 }), { saved: false });
  assert.equal((await report(w))[0].students.s2, undefined);
  await assert.rejects(w.run(boy('s3', 'c2'), { action: 'use', id: w.id, secs: 5 }), /not available/);
  await assert.rejects(w.run(teacher('t1'), { action: 'use', id: w.id, secs: 5 }), /Only a student/);
});
test('a teacher\'s preview is never recorded', async () => {
  const w = await given(); await w.run(teacher('t1'), { action: 'open', id: w.id, classId: 'c1' });
  assert.deepEqual((await report(w))[0].students, {});
});
test('only a teacher of the class reads the report and the answers', async () => {
  const w = await given();
  w.data.classActivityProgress = { 'b3-2026': { c1: { [w.id]: { s1: { state: '{"a":1}', size: 7, at: 5 } } } } };
  for (const body of [{ action: 'report', classId: 'c1' }, { action: 'answers', classId: 'c1', id: w.id, studentId: 's1' }, { action: 'keepGame', classId: 'c1', id: w.id }]) {
    await assert.rejects(w.run(teacher('t2'), body), /not assigned/); await assert.rejects(w.run(boy('s1'), body), /Only a teacher/); await assert.rejects(w.run(null, body), /Teacher sign-in/);
  }
  assert.deepEqual(await w.run(teacher('t3'), { action: 'answers', classId: 'c1', id: w.id, studentId: 's1' }), { state: '{"a":1}', savedAt: 5 });
  await assert.rejects(w.run(teacher('t1'), { action: 'answers', classId: 'c1', id: w.id, studentId: 's3' }));
  const [a] = await report(w, 't3'); assert.equal(a.students.s1.savedAt, 5); assert.ok(!JSON.stringify(a).includes('"state"'), 'the list never carries the answers themselves');
});
test('a competition shows while its board is up, and stays after the board is cleared', async () => {
  const w = await given(), start = w.clock.t;
  const board = { state: { on: true, running: false, round: 2, startAt: start, endedAt: start + 9 }, scores: { s1: { s: 20, r: 2, at: 1 }, s2: { s: 20, r: 2, at: 2 }, old: { s: 90, r: 1, at: 1 } } };
  w.data.liveScores = { 'b3-2026': { c1: { [w.id]: board } } };
  const want = [{ at: start, scores: { s1: { s: 20, p: 1 }, s2: { s: 20, p: 1 } } }];
  assert.deepEqual((await report(w))[0].games, want);
  assert.deepEqual(await w.run(teacher('t1'), { action: 'keepGame', classId: 'c1', id: w.id }), { kept: true });
  assert.deepEqual((await report(w))[0].games, want, 'not counted twice');
  w.data.liveScores = { 'b3-2026': { c1: { [w.id]: { state: { on: false, running: false, round: 2, startAt: 0 } } } } };
  assert.deepEqual((await report(w))[0].games, want);
  assert.deepEqual(await w.run(teacher('t1'), { action: 'keepGame', classId: 'c1', id: w.id }), { kept: false });
});
test('reset progress: he has not finished any more; delete removes everything', async () => {
  const w = await given();
  await w.run(boy('s1'), { action: 'open', id: w.id }); await w.run(boy('s1'), { action: 'use', id: w.id, secs: 1, done: true });
  await w.run(teacher('t1'), { action: 'resetProgress', id: w.id, classId: 'c1', studentId: 's1' });
  const u = (await report(w))[0].students.s1; assert.equal(u.done, 0); assert.ok(u.first);
  await w.run(boy('s1'), { action: 'use', id: w.id, done: true }); assert.ok((await report(w))[0].students.s1.done);
  await w.run(teacher('t1'), { action: 'upload', id: w.id, name: 'Sample', classIds: ['c1'], html: PLAIN, resetProgress: true });
  const [a] = await report(w); assert.equal(a.students.s1.done, 0); assert.equal(a.tellsFinish, false, 'the new file does not tell');
  await w.run(teacher('t1'), { action: 'delete', id: w.id });
  assert.equal(w.use().c1[w.id], undefined); assert.deepEqual(await report(w), []);
});
test('staging and live run the same server code, and both can record', () => {
  assert.equal(read('backend/functions/class-activities-core.cjs'), read('backend/functions-staging/class-activities-core.cjs'));
  for (const d of ['functions', 'functions-staging']) assert.match(read('backend/' + d + '/class-activities.js'), /transaction:\(path,fn\)=>db\.ref\(path\)\.transaction\(fn\)/);
});

// ---- the boy's page: time on screen ----
function page() {
  let t = 0, tick; const on = {}, sent = [], doc = { visibilityState: 'visible', addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {} }, frame = { contentWindow: {} };
  const win = { document: doc, addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {} }, p = { fail: false };
  const use = Use.attach({ frame, win, now: () => t, setTimer: f => { tick = f; return 1; }, clearTimer() {}, send: async m => { if (p.fail) throw new Error('offline'); sent.push(m); } });
  return Object.assign(p, { use, sent, on, doc, frame, pass: ms => { t += ms; }, tick: () => tick() });
}
test('time counts only while the activity is on the screen', async () => {
  const p = page();
  p.pass(60000); await p.tick(); p.pass(10000); p.doc.visibilityState = 'hidden'; p.on.visibilitychange();
  p.pass(500000); await p.tick(); p.doc.visibilityState = 'visible'; p.on.visibilitychange(); p.pass(7000); await p.use.detach(); p.pass(9000); await p.use.flush();
  assert.deepEqual(p.sent, [{ secs: 60 }, { secs: 10 }, { secs: 7 }]);
});
test('time that could not be sent goes with the next one; finished is heard only from the activity and sent once', async () => {
  const p = page();
  p.fail = true; p.pass(20000); await p.tick(); p.fail = false; p.pass(5000);
  p.on.message({ source: {}, data: { type: 'sols-done' } }); assert.equal(p.sent.length, 0);
  p.on.message({ source: p.frame.contentWindow, data: { type: 'sols-done' } }); p.on.message({ source: p.frame.contentWindow, data: { type: 'sols-done' } }); await p.use.flush();
  assert.deepEqual(p.sent, [{ secs: 25, done: true }]);
});

// ---- what the report says ----
const NOW = Date.parse('2026-12-23T17:00:00Z'), OLD = Date.parse('2026-12-01T17:00:00Z'), roster = { a: 'Avi', b: 'Ben', c: 'Chaim' };
const R = x => { const f = Object.assign({ boys: null, problems: false, item: '', roster, from: '', to: '' }, x), inDay = d => (!f.from || d >= f.from) && (!f.to || d <= f.to);
  return { filters: () => f, keep: id => !f.boys || f.boys.includes(id), hasRange: () => !!(f.from || f.to), inDay, inRange: ms => inDay(Reports.dayOf(ms)), hasItem: t => t.toLowerCase().includes(f.item.toLowerCase()) }; };
const act = x => Object.assign({ id: 'x', name: 'Sample', given: NOW, tracked: true, tellsFinish: true, hidden: false, games: [], students: { a: { first: NOW, done: NOW }, b: { first: NOW } } }, x);
const status = (a, x) => Object.fromEntries((C.build([a], R(x))[0] || { rows: [] }).rows.map(r => [r.boy, r.status]));

test('status: did not open, not finished, finished; and honest when we cannot know', () => {
  assert.deepEqual(status(act()), { a: 'done', b: 'part', c: 'none' });
  assert.deepEqual(status(act({ tellsFinish: false })), { a: 'done', b: 'opened', c: 'none' });
  assert.deepEqual(status(act({ tracked: false, tellsFinish: false, students: { a: { savedAt: OLD } } })), { a: 'opened', b: 'unknown', c: 'unknown' });
});
test('only problems: did not open or did not finish', () => {
  assert.deepEqual(status(act(), { problems: true }), { b: 'part', c: 'none' });
  assert.deepEqual(status(act({ tellsFinish: false }), { problems: true }), { c: 'none' });
  assert.deepEqual(C.build([act({ students: { a: { done: 1 }, b: { done: 1 }, c: { done: 1 } } })], R({ problems: true })), []);
});
test('dates: given then, or worked on then; boys and names too', () => {
  const week = { from: '2026-12-20', to: '2026-12-26' };
  assert.equal(C.build([act({ given: OLD, students: {} })], R(week)).length, 0);
  assert.equal(C.build([act({ given: OLD, students: { a: { first: OLD, last: OLD, days: { '2026-12-22': 5 } } } })], R(week)).length, 1);
  assert.equal(C.build([act({ given: OLD, students: {}, games: [{ at: NOW, scores: {} }] })], R(week)).length, 1);
  assert.equal(C.build([act()], R({ item: 'zzz' })).length, 0);
  assert.deepEqual(status(act(), { boys: ['b'] }), { b: 'part' });
  assert.equal(C.build([act({ hidden: true, students: {} })], R()).length, 0, 'hidden and never used: it was not given');
});
test('time, places and answers in plain words', () => {
  assert.deepEqual([0, 20, 90, 3700].map(C.time), ['–', 'under 1 min', '2 min', '1 hr 2 min']);
  assert.deepEqual([1, 2, 3, 4, 11, 22].map(C.place), ['1st', '2nd', '3rd', '4th', '11th', '22nd']);
  assert.equal(C.title('currentQuestion'), 'Current question'); assert.equal(C.title('page_no'), 'Page no');
  const v = C.view({ page: 2, answers: [{ question: 'מי?', correct: true }, { question: 'What?', correct: false }] });
  assert.deepEqual(v.pairs[0], ['Page', { text: '2' }]);
  assert.deepEqual(v.pairs[1][1].heads, ['#', 'Question', 'Correct']);
  assert.deepEqual(v.pairs[1][1].table[1], [{ text: '2' }, { text: 'What?' }, { text: '✗ No' }]);
  assert.deepEqual(C.view(null), { text: '–' }); assert.deepEqual(C.view([]), { text: '–' });
});
test('the pages are wired, and show answers as text only', () => {
  const html = read('class-activities/report.html'), view = read('class-activities/view.html');
  assert.doesNotMatch(html, /innerHTML|insertAdjacentHTML/);
  assert.match(view, /use\.js\?v=/); assert.match(view, /if \(!teacherClass && window\.ClassActivitiesUse\)/); assert.match(view, /action: 'keepGame'/);
  assert.match(read('class-activities/teacher.html'), /type: "sols-done"/);
  assert.ok(Reports.toolsFor({}, 'et').some(t => t.id === 'activities')); assert.ok(!Reports.toolsFor({}, 'other').some(t => t.id === 'activities'));
});
