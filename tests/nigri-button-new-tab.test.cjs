'use strict';
// 28 Dec 2026: "Send marks to Nigri" was missing in Quiz Center. A teacher's sign-in belongs to one tab; in a NEW tab the page is signed
// out for a moment, until the saved sign-in is put back. The school check answered "signed-out" once and nobody listened to its later answer.
// These tests run the real files together: nigri-school-gate.js, school-scope.js, nigri-connect.js and nigri-quiz-marks.js. Only the
// sign-in, the database and the network are stand-ins. All names are fictional.
// The stand-in database has NO access rules. Who may read the school setting is tested in nigri-own-school-rules-emulator.test.cjs, and the
// whole page with real sign-ins in e2e-staging/quiz-nigri-button-real-gate.spec.ts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const Marks = require('../weekly-quiz/live-marks.js');
const Scope = require('../school-scope.js');

const FIVE = ['nigriMarksBtn', 'nigriMarksMoreBtn', 'resultsNigriTopBtn', 'resultsNigriMoreBtn', 'resultsNigriBtn'];
const WS = 'b3Games/workspaces/b3-2026/';
const TEACHER = { uid: 't1', email: 'fict.teacher@example.test', emailVerified: true };
const OWNER = { uid: 'o1', email: 'fict.owner@example.test', emailVerified: true };   // an active admin, like the owner
const invite = Scope.inviteKey(TEACHER.email);
const records = (over = {}) => ({
  ['b3Games/admins/o1']: { active: true },
  [WS + 'teachers/t1']: { active: true, inviteId: invite },
  [WS + 'teacherInvites/' + invite]: { active: true, email: TEACHER.email, schoolId: 'nigri_school' },
  [WS + 'schools/nigri_school']: { name: 'Nigri school', syncsToNigri: true },
  [WS + 'schools/other_school']: { name: 'Other school', syncsToNigri: false },
  ...over
});
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

// One Quiz Center page. signIn(user) is what Firebase reports; hold() keeps the database from answering until release().
async function page({ data = records(), host = 'sols.tools', classId = 'testing', label = 'Testing', failReads = 0, failOn = /teacherInvites/ } = {}) {
  const els = {}, byId = id => (els[id] = els[id] || { hidden: true, textContent: '', className: '' });
  const calls = [], alerts = [], timers = [];
  let onAuth, held = null, fails = failReads, current = null;
  const db = { ref: p => ({
    once: async () => { if (held) await held.promise; if (fails > 0 && failOn.test(p)) { fails--; throw new Error('offline'); } const flag = /^(.*\/schools\/[^/]+)\/syncsToNigri$/.exec(p); return { val: () => (flag ? data[flag[1]]?.syncsToNigri ?? null : p in data ? data[p] : null) }; },
    child: () => ({ transaction: async fn => ({ committed: fn(null) !== undefined }), remove: async () => {} }), update: async () => {}
  }) };
  const auth = { onAuthStateChanged: fn => { onAuth = fn; } };
  const firebase = { initializeApp() {}, auth: () => auth, database: () => db, apps: [1], app: () => ({ auth: () => auth, database: () => db }) };
  const root = { classId, createdAt: 1, started: true, quizSnapshot: { title: 'Fictional quiz', skillType: 'comprehension', questions: [{}, {}] } };
  const box = {
    console: { warn() {}, log() {}, error() {} }, URL, Date, Promise, setInterval() {}, setTimeout: (fn, ms) => { if (ms >= 3000) timers.push(fn); else setTimeout(fn, ms); return 1; }, clearTimeout() {},
    location: { hostname: host, href: 'https://' + host + '/weekly-quiz/teacher.html' },
    document: { readyState: 'complete', currentScript: { src: 'https://' + host + '/sync-to-nigri/nigri-school-gate.js', dataset: { mode: 'panel' } }, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: id => (id === 'fttNigriGate' ? null : byId(id)), documentElement: { classList: { add() {}, remove() {} } }, createElement: () => ({ style: {}, setAttribute() {} }) },
    fetch: async (url, init) => { calls.push({ url: String(url), method: init.method, headers: init.headers }); return { ok: true, status: 200, json: async () => (/nigri-login/.test(url) ? { saved: true, hint: '123' } : { status: 'success', test_id: '77', results: [] }) }; },
    alert: m => alerts.push(m), confirm: () => true, byId, db, QROOT: 'b3Quiz/classes/' + classId, TS: () => 0, WQMarks: Marks,
    activeLaunchId: 'L1', liveLaunch: root, allLaunches: { L1: root }, resultsLaunchId: 'L1', allResponses: {}, completions: { L1: { fict_a: true } },
    liveResponses: { fict_a: { 0: { points: 1, correct: true }, 1: { points: 1, correct: true } } }, liveQuestions: () => root.quizSnapshot.questions,
    classLabel: () => label, rosterRowsForLaunch: () => [{ id: 'fict_a', name: 'Alpha Fictional' }]
  };
  Object.assign(box, { firebase, B3SchoolScope: Scope, NigriAuth: { BASE: 'https://stand-in.test', getToken: async () => (current ? 'signed-in-token' : null) } });
  box.window = box;
  vm.createContext(box);
  for (const f of ['sync-to-nigri/nigri-school-gate.js', 'sync-to-nigri/nigri-connect.js', 'weekly-quiz/nigri-quiz-marks.js']) vm.runInContext(read(f), box);
  await tick();
  return {
    box, calls, alerts, els,
    signIn: async u => { current = u; onAuth(u); await tick(); },
    hold: () => { let release; held = { promise: new Promise(r => { release = r; }) }; return async () => { held = null; release(); await tick(); }; },
    runTimers: async () => { timers.splice(0).forEach(fn => fn()); await tick(); },
    hidden: () => FIVE.filter(id => byId(id).hidden !== false),
    writes: () => calls.filter(c => c.method === 'POST')
  };
}

test('new tab: "signed out" first, then the saved sign-in: the owner and a Nigri-school teacher both get all five buttons', async () => {
  for (const user of [OWNER, TEACHER]) {
    const p = await page();
    await p.signIn(null);
    assert.deepEqual(p.hidden(), FIVE, 'hidden while signed out');
    assert.equal((await p.box.B3NigriGate.ready).reason, 'signed-out', 'the first answer stays what it was');
    await p.signIn(user);
    assert.deepEqual(p.hidden(), [], user.uid);
    assert.deepEqual(p.writes(), [], 'showing the buttons never sends');
  }
});

test('the tab he signed in on works as before', async () => {
  for (const user of [OWNER, TEACHER]) { const p = await page(); await p.signIn(user); assert.deepEqual(p.hidden(), []); }
});

test('new tab: a teacher can really send, with his own sign-in and never a shared key', async () => {
  const p = await page({ host: 'localhost' });
  await p.signIn(null); await p.signIn(TEACHER);
  await p.box.sendQuizMarksToNigri(); await tick();
  assert.equal(p.writes().length, 1, p.alerts.join(' | '));
  assert.equal(p.writes()[0].headers.Authorization, 'Bearer signed-in-token');
  assert.ok(!Object.keys(p.writes()[0].headers).some(h => /sync-key/i.test(h)));
});

test('nobody new is let in: school off, no school, no invitation, someone else\'s invitation, principal, switched-off teacher', async () => {
  const inv = WS + 'teacherInvites/' + invite, base = records()[inv];
  const cases = {
    'school-off': { [inv]: { ...base, schoolId: 'other_school' } },
    'no-school': { [inv]: { ...base, schoolId: '' } },
    'no-invite': { [inv]: null },
    'no-invite (other email)': { [inv]: { ...base, email: 'someone.else@example.test' } },
    principal: { [inv]: { ...base, accountType: 'principal' } },
    'no-invite (switched off)': { [WS + 'teachers/t1']: { active: false, inviteId: invite } }
  };
  for (const [name, over] of Object.entries(cases)) {
    const p = await page({ data: records(over) });
    await p.signIn(null); await p.signIn(TEACHER); await p.runTimers();
    assert.deepEqual(p.hidden(), FIVE, name);
    assert.equal(p.box.B3NigriGate.result.reason, name.split(' ')[0]);
    assert.match(await p.box.NigriConnect.ensureConnected(), /not turned on/, name);
    assert.deepEqual(p.calls, [], name + ': nothing reaches the Nigri service');
  }
});

test('signing out hides the buttons again, and a slow check that ends after the sign-out cannot bring them back', async () => {
  const p = await page();
  await p.signIn(OWNER); assert.deepEqual(p.hidden(), []);
  await p.signIn(null); assert.deepEqual(p.hidden(), FIVE);
  const release = p.hold();
  await p.signIn(OWNER); await p.signIn(null);
  await release();
  assert.deepEqual(p.hidden(), FIVE);
  assert.equal(p.box.B3NigriGate.result.reason, 'signed-out');
});

test('a read that failed is asked again a few times; it never counts as a yes', async () => {
  const p = await page({ failReads: 1 });
  await p.signIn(TEACHER);
  assert.equal(p.box.B3NigriGate.result.reason, 'check-failed'); assert.deepEqual(p.hidden(), FIVE);
  await p.runTimers();
  assert.deepEqual(p.hidden(), []);
  const q = await page({ failReads: 99 });
  await q.signIn(TEACHER);
  for (let i = 0; i < 12; i++) await q.runTimers();
  assert.deepEqual(q.hidden(), FIVE);
});

test('live site, a class with no Nigri class ("Testing"): the button shows, and pressing it explains and sends nothing', async () => {
  const p = await page({ host: 'sols.tools' });
  await p.signIn(null); await p.signIn(OWNER);
  assert.deepEqual(p.hidden(), []);
  await p.box.sendQuizMarksToNigri();
  assert.match(p.alerts[0], /Nothing was sent\..*not linked to a Nigri class yet/);
  assert.deepEqual(p.calls, []);
});

test('a teacher\'s very first sign-in: the rules refuse until his invitation is linked, then the buttons show without a refresh', async () => {
  const p = await page({ failReads: 1, failOn: /syncsToNigri$/ });
  await p.signIn(TEACHER);
  assert.equal(p.box.B3NigriGate.result.reason, 'check-failed'); assert.deepEqual(p.hidden(), FIVE);
  await p.runTimers();
  assert.deepEqual(p.hidden(), []);
});

test('a slow first sign-in: the invitation is linked only after the first 5 tries, and the buttons still show without a refresh', async () => {
  const p = await page({ failReads: 5, failOn: /syncsToNigri$/ });
  await p.signIn(TEACHER);
  for (let i = 0; i < 4; i++) { await p.runTimers(); assert.deepEqual(p.hidden(), FIVE); }
  await p.runTimers();
  assert.deepEqual(p.hidden(), []);
});
