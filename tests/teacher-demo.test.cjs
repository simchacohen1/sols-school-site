'use strict';
// Owner, 22 Dec 2026: teachers play every tool to show it to the class. The lock never blocks a teacher, and nothing he plays may
// ever reach a boy's progress, a report, Weekly marks or Student Rewards.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), Module = require('node:module');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

test('Shorashim demo store has every call the boys\' store has, and never touches the database', async () => {
  const S = {}; vm.runInNewContext(read('shorashim/revamp/store.js').replace("typeof window !== 'undefined' ? window : globalThis", 'root'), { root: S, Date, Promise, Object, Intl, console });
  const refuse = { ref() { throw new Error('the demo touched the database'); } };
  const real = S.ShorashimStore.forStudent({ ref: refuse.ref }, 'ws', 'c1', 'boy'), demo = S.ShorashimStore.forDemo();
  assert.deepEqual(Object.keys(demo).sort(), Object.keys(real).sort());
  for (const k of Object.keys(demo)) if (k !== 'paths') await demo[k]('a', {});
  assert.equal((await demo.load()).profile.start, 1, 'starts on the words, not on the placement test');
});

test('Shorashim: a signed-in teacher always gets the demo store, also when a boy\'s name is left in the tab', () => {
  const app = read('shorashim/revamp/app.js');
  assert.doesNotMatch(app, /Students use this page/);
  assert.match(app, /st\.demo = !!\(account && account\.user && account\.authorized && !acting\);\n\s*if \(st\.demo\) \{ studentId = '';/);
  assert.match(app, /st\.store = st\.demo \? S\.forDemo\(\) : S\.forStudent\(/);
  assert.equal((app.match(/S\.forStudent\(/g) || []).length, 1);
});

test('Homework demo answers from memory: hand in, notes, files and messages work, with no network at all', async () => {
  const src = read('assignment-center/homework-demo.js');
  assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|firebase|Storage\b/);
  const call = require('../assignment-center/homework-demo.js').create();
  const first = async () => (await call({ action: 'studentList' })).assignments[0];
  await assert.rejects(call({ action: 'submit', assignmentId: 'demo-1', answer: ' ' }), e => e.status === 400);
  await call({ action: 'save', assignmentId: 'demo-1', draft: 'half' }); assert.equal((await first()).draft, 'half');
  const f = (await call({ action: 'fileAdd', assignmentId: 'demo-1', name: 'p.png', dataURL: 'data:image/png;base64,AA==' })).file;
  assert.equal((await call({ action: 'fileRead', assignmentId: 'demo-1', fileId: f.id })).dataURL, 'data:image/png;base64,AA==');
  await call({ action: 'comment', assignmentId: 'demo-1', text: 'hi' });
  await call({ action: 'submit', assignmentId: 'demo-1', answer: 'done' });
  const a = await first(); assert.deepEqual([a.status, a.answer, a.files.length, a.messages.length], ['submitted', 'done', 1, 1]);
  await call({ action: 'dmSend', teacherId: 'demo-teacher', text: 'hello' });
  assert.equal((await call({ action: 'dmThread' })).messages.length, 1);
  assert.equal((await require('../assignment-center/homework-demo.js').create()({ action: 'studentList' })).assignments[0].status, 'assigned', 'a fresh page starts over');
});

test('Homework page: in the demo every request goes to the demo, none to the homework service', () => {
  const html = read('assignment-center/student.html');
  assert.match(html, /function call\(body\)\{return demo\?demo\(body\):H\.call\(/);
  assert.equal((html.match(/H\.call\(/g) || []).length, 1);
  // The page's own teacher check can answer before the sign-in is restored, so the lock's answer starts the demo too.
  assert.match(html, /addEventListener\('b3-teacher-demo',startDemo\)/);
  assert.match(read('game-gate.js'), /if \(demoTagTimer \|\| !isTeacherDemo\(\)\) return;[\s\S]{0,200}__B3_TEACHER_DEMO__ = true;[\s\S]{0,60}"b3-teacher-demo"/);
});

test('Game Show: a teacher\'s buzz stays on his screen and is never sent to the game', () => {
  const html = read('game-show/player.html'), buzz = html.slice(html.indexOf('function buzzIn()'), html.indexOf('let lockedUntil'));
  assert.ok(buzz.indexOf('if(teacherPreview){teacherDemoBuzz();return;}') > 0 && buzz.indexOf('teacherDemoBuzz') < buzz.indexOf('postGameShowAction('));
  const turn = read('game-show/team-modes.js'), send = turn.slice(turn.indexOf('function sendTurn(body)'), turn.indexOf('function updateChoices('));   // the answer choices after a buzz
  assert.ok(send.indexOf('teacherPreview){') > 0 && send.indexOf('teacherPreview){') < send.indexOf('postGameShowAction('));
  const app = read('shorashim/revamp/app.js');   // notes Shorashim keeps on this computer are never under a boy in the demo
  for (const k of ['shorashimRounds:', 'shorashimQuick:', 'shorashimMet:']) assert.ok(app.includes(`'${k}' + (st.demo ? 'teacher-demo' :`), k);
  const demo = html.slice(html.indexOf('let demoLive='), html.indexOf('async function postGameShowAction('));
  assert.ok(demo.length > 300);
  assert.doesNotMatch(demo, /fetch\(|\.set\(|\.update\(|\.transaction\(|\.push\(/);
});

test('Quiz: a teacher may try every question and his answers are only graded on screen', () => {
  const html = read('weekly-quiz/index.html');
  assert.match(html, /if\(mode==='test'\|\|teacherPreview\)return \{\.\.\.st,open:true\}/);
  const submit = html.slice(html.indexOf('async function submitAnswer()'), html.indexOf('async function markCompletion()'));
  assert.ok(submit.indexOf('if(teacherPreview)') > 0 && submit.indexOf('if(teacherPreview)') < submit.indexOf("callStudentQuiz('answer'"));
});

test('Class Activities: a teacher names the class, a boy never does, and a teacher\'s open activity saves nothing', () => {
  const html = read('class-activities/index.html');
  assert.match(html, /demo = !!\(teacherClass && t && !t\.claims\.b3StudentId\)/);
  assert.match(html, /demo \? \{ action: 'list', classId: teacherClass \} : \{ action: 'list' \}/);
  assert.match(read('class-activities/view.html'), /A teacher's preview never loads or saves anything/);
});

test('Student Rewards: the teacher preview reads the prizes with the teacher\'s own sign-in, not the boys\' separate one', () => {
  const js = read('student-rewards/student.js'), preview = js.slice(js.indexOf('async function openTeacherPreview()'), js.indexOf("Teacher preview: trial requests"));
  assert.match(preview, /own=C\.ensureFirebase\(\)\.db/);
  assert.doesNotMatch(preview, /[^.]\bdb\.ref\(/);
});

function serverModule(database) {
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const original = Module._load, file = require.resolve('../backend/functions/multiplayer-games.js');
  Module._load = function (request, ...rest) {
    if (request === 'firebase-admin') return { apps: [{}], initializeApp() {}, database: () => database };
    if (request === 'firebase-functions/v2/https') return { onCall: (_o, handler) => handler, HttpsError };
    return original.call(this, request, ...rest);
  };
  try { delete require.cache[file]; return require(file); } finally { Module._load = original; delete require.cache[file]; }
}
test('the game server lets teachers start any game and play the computer, and still awards points to boys only', () => {
  const live = read('backend/functions/multiplayer-games.js');
  assert.doesNotMatch(live, /Quick Play is for students/);
  assert.equal(live, read('backend/functions-staging/multiplayer-games.js'), 'the staging copy is the same');
  assert.ok(serverModule({})._test);
  const { completionResults } = require('../backend/functions/multiplayer-matchmaking-core.cjs');
  const room = winner => ({ state: 'finished', game: { finished: true, winner }, players: { teacher_t1: { name: 'Teacher', role: 'teacher', active: true }, avi: { name: 'Avi', role: 'student', active: true } } });
  assert.deepEqual(completionResults(room('teacher_t1')).map(r => [r.studentId, r.outcome]), [['avi', 'loss']]);
  assert.deepEqual(completionResults(room('avi')).map(r => [r.studentId, r.outcome]), [['avi', 'win']]);
});

test('the "Teacher demo" tag never floats over a page: it lives in the teacher bar or in a row of its own', () => {
  const gate = read('game-gate.js'), tag = gate.slice(gate.indexOf('var demoTag = null'), gate.indexOf('// ── Time left today'));
  assert.match(tag, /"Teacher demo"/);
  assert.doesNotMatch(tag, /position:(fixed|absolute)/);
  assert.match(tag, /getActingStudent\(\)\) return false/, 'not while signed in as a student');
});

test('Student Rewards: the points box (460 wide) has a column that grows to fit it, so it is never cut off at the right edge', () => {
  const css = read('student-rewards/styles.css');
  assert.match(css, /\.studentwelcome\{display:grid;grid-template-columns:auto 1fr auto;/);
});

test('Shorashim: the Shoresh games are open for a teacher at once; a boy still has to master his words first', () => {
  const E = require('../shorashim/revamp/engine.js');
  const bank = { entries: [{ id: 'a', he: 'a', en: 'a', root: 'r1' }, { id: 'b', he: 'b', en: 'b', root: 'r2' }], levels: [{ n: 1, ids: ['a'] }, { n: 2, ids: ['b'] }] };
  const line = /const shoreshNow = \(\) => ([\s\S]*?);\r?\n/.exec(read('shorashim/revamp/app.js'))[1].replace(/\/\/.*/g, '');
  const now = demo => vm.runInNewContext(line, { E, st: { demo, bank, words: {}, profile: { start: 1, completed: [] }, side: 'x' }, tabOfKey: () => 'path' });
  assert.equal(now(true).open, true); assert.deepEqual([...now(true).ids], ['a', 'b']);
  assert.equal(now(false).open, false);
});

test("a boy's sign-in left in the tab: the coloring page and the Word Bank never use it for a teacher", () => {
  const session = { getItem: k => (k === 'b3Games_studentId' ? 'boy1' : null) };
  const boyId = /const boyId=(\(\)=>.*?);\r?\n/.exec(read('sefer-hamitzvos/index.html'))[1];
  const who = demo => vm.runInNewContext('(' + boyId + ')()', { window: demo ? { __B3_TEACHER_DEMO__: true } : {}, sessionStorage: session });
  assert.equal(who(true), ''); assert.equal(who(false), 'boy1');
  const html = read('sefer-hamitzvos/index.html');
  assert.match(html, /const key=n=>\{const student=boyId\(\);/); assert.match(html, /function studentCardPath\(card\)\{const sid=boyId\(\);/);
  assert.match(html, /addEventListener\('b3-teacher-demo',\(\)=>load\(num\)\)/);
  assert.match(read('word-bank/bank-core.js'), /studentId = root\.__B3_TEACHER_DEMO__ === true \? '' :/);
});

test('Chayus Meter: a teacher demo sends nothing and is never told to sign in again', async () => {
  let sent = 0;
  const auth = () => ({ currentUser: { getIdToken: async () => 't' }, onAuthStateChanged: () => () => {} });
  const window = { __B3_TEACHER_DEMO__: true, firebase: { apps: [{ options: { projectId: 'p' } }], auth, app: () => ({ auth }) }, B3_FIREBASE_CONFIG: { projectId: 'p' }, addEventListener() {} };
  const document = { currentScript: null, head: { appendChild() {} }, createElement: () => ({}), querySelector: () => null };
  vm.runInNewContext(read('chayus-meter/points.js'), { window, document, location: { href: '' }, fetch: async () => { sent++; return { ok: true, json: async () => ({ ok: true }) }; }, setTimeout, clearTimeout, AbortController, URL, Promise, Object, Error, String, Number, Math, console, firebase: window.firebase });
  const r = await window.ChayusPoints.report(600);
  assert.equal(r.demo, true); assert.equal(sent, 0);
  assert.match(read('chayus-meter/panel.js'), /addEventListener\('b3-teacher-demo', \(\) => \{ signedOut = false; clearSaveProblem\(\); \}\)/);
});

test('a tool that took the teacher for the boy left in the tab is opened again as the teacher, at most twice', () => {
  const src = /function pageTookTeacherForBoy\(\) \{[\s\S]*?\r?\n  \}\r?\n/.exec(read('game-gate.js'))[0];
  const run = (asBoy, demo) => {
    const store = { b3Games_studentId: 'boy1', posukPractice_studentId: 'boy1' }; let reloads = 0;
    const window = {}, ctx = { window, isTeacherDemo: () => demo, Date, JSON, location: { pathname: '/x', reload() { reloads++; } },
      sessionStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } } };
    const ids = [];
    for (let i = 0; i < 4; i++) { window.__B3_PAGE_AS_BOY__ = asBoy; vm.runInNewContext(src + ';pageTookTeacherForBoy()', ctx); ids.push(store.b3Games_studentId); }
    return { reloads, ids };
  };
  assert.deepEqual(run(true, true), { reloads: 2, ids: ['boy1', undefined, undefined, undefined] });
  assert.equal(run(true, false).reloads, 0);   // a real boy, or a teacher looking at one boy's account: never
  assert.equal(run(false, true).reloads, 0);
  for (const f of ['rashi-letters/student.html', 'chazara/index.html', 'chazara-cycle/app.js', 'record_pesukim/student.html', 'record-mishnayos/student.html', 'student-rewards/student.js', 'teacher-account.js'])
    assert.match(read(f), /__B3_PAGE_AS_BOY__=true/, f);
});

test("Word Bank: words put away before the teacher was known are taken out of the boy's list again", () => {
  const local = {}, on = {};
  const root = { addEventListener: (n, f) => { on[n] = f; } };
  vm.runInNewContext(read('word-bank/bank-core.js'), { window: root, sessionStorage: { getItem: k => ({ b3Games_studentId: 'boy1', b3Games_studentClass: 'c1' })[k] ?? null },
    localStorage: { getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = String(v); }, removeItem: k => { delete local[k]; } },
    location: { search: '' }, setTimeout: () => 0, clearTimeout() {}, URLSearchParams, CustomEvent: class {}, console, AbortSignal });
  root.FTTWordBank.collect({ id: 'l1', title: 't' }, [{ id: 'w1', hebrew: 'אב', english: 'father' }]);
  assert.equal(Object.keys(local).length, 1);
  root.__B3_TEACHER_DEMO__ = true; on['b3-teacher-demo']();
  assert.deepEqual(local, {});
});
