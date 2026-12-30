// Quiz Center: "typed answers left to mark" must say WHERE they are (#1686). The answers that stop a send to Nigri can be in a
// make-up or a retake, while the page shows the original quiz. Runs the real nigri-quiz-marks.js with fake page parts; nothing talks to Nigri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const M = require('../weekly-quiz/live-marks.js');

const right = { correct: true, points: 1 }, waiting = { pending: true, points: 0, answer: { text: 'typed' } };
const QUIZ = { title: 'Fictional quiz', skillType: 'comprehension', questions: [{}, {}, {}] };
const BOYS = [{ id: 'boy_a', name: 'Test Boy A' }, { id: 'boy_b', name: 'Test Boy B' }];
function world({ launches = {}, responses = {}, completions = {}, live = '' }) {
  const L = Object.assign({ R1: { classId: 'et', quizSnapshot: QUIZ, createdAt: 100, endedAt: 1, started: false, attemptGroupId: 'R1' } }, launches);
  const els = {}, byId = id => (els[id] = els[id] || { id, textContent: '', title: '', hidden: false, disabled: false, className: '' });
  const alerts = [], sent = [], opened = [], made = [];
  const el = () => { const e = { style: {}, children: [], _t: '', get textContent() { return this._t; }, set textContent(v) { this._t = String(v); this.children = []; }, parent: null, setAttribute(k, v) { this[k] = v; }, addEventListener() {}, focus() {}, append(...a) { this.children.push(...a); }, appendChild(c) { this.children.push(c); return c; }, remove() { this.removed = true; } }; made.push(e); return e; };
  const sandbox = {
    window: { WEEKLY_NIGRI_ROSTER: null, B3NigriGate: { ready: Promise.resolve({ allowed: true }) }, B3QuizNigri: { nigriName: () => '', onList: () => true },
      NigriConnect: { ensureConnected: async () => '', sendMarks: async b => { sent.push(b); return { response: { ok: true, json: async () => ({ status: 'success', test_id: '1', results: [] }) } }; } }, NigriAuth: {} },
    document: { activeElement: null, addEventListener() {}, removeEventListener() {}, createElement: el, body: { appendChild(over) { if (over.id === 'fttNigriTopicDialog') made.filter(e => e.textContent === 'Use this subject').pop().onclick(); } } },   // (the B3 subject box of #1688 is answered)
    location: { hostname: 'sols.tools' }, activeLaunchId: live, liveLaunch: live ? L[live] : null, liveResponses: live ? responses[live] || {} : {}, liveQuestions: () => (live ? L[live].quizSnapshot.questions : []),
    allLaunches: L, allResponses: responses, completions, resultsLaunchId: 'R1', openAnswerModal: (...a) => opened.push(a),
    WQMarks: M, rosterRowsForLaunch: () => BOYS, classLabel: id => id, QROOT: 'b3Quiz', TS: () => 0, byId,
    db: { ref: () => ({ child: () => ({ transaction: async fn => ({ committed: fn(null) !== undefined }), remove: async () => {} }), update: async () => {} }) },
    alert: m => alerts.push(m), confirm: () => true, setInterval: () => {}, console, Date, Number, String, Object, Promise, Array, Set, RegExp, JSON,
  };
  vm.createContext(sandbox); vm.runInContext(read('weekly-quiz/nigri-quiz-marks.js'), sandbox);
  const w = sandbox.window, texts = () => { const out = [], walk = e => { if (e.textContent) out.push(e.textContent); e.children.forEach(walk); }; const box = made.filter(e => e.id === 'fttPendingAnswers' && !e.removed).pop(); if (box) walk(box); return out; };
  return { w, byId, alerts, sent, opened, made, texts, responses, completions, refresh: () => w.refreshNigriMarksButton(),
    list: () => JSON.parse(JSON.stringify(w.nigriPendingAnswers('R1'))).map(x => [x.studentId, x.launchId, x.i, x.attempt]) };
}
const tryOf = (kind, sid, at, n) => Object.assign({ classId: 'et', quizSnapshot: QUIZ, createdAt: at, targetStudents: { [sid]: true } }, kind === 'makeup' ? { makeupOf: 'R1', attemptGroupId: 'own-group' } : { retakeOf: 'R1', attemptGroupId: 'R1', attemptNumber: n || 2 });

test('the reported case: three typed answers wait in a make-up, the original shows none, and the page now says exactly where they are', async () => {
  const w = world({ launches: { M1: tryOf('makeup', 'boy_b', 200) }, completions: { R1: { boy_a: {} }, M1: { boy_b: {} } },
    responses: { R1: { boy_a: { 0: right, 1: right, 2: right } }, M1: { boy_b: { 0: waiting, 1: waiting, 2: waiting } } } });
  // What the page counted for the quiz on screen (the bug): none, while the send was stopped by three.
  assert.equal(M.pendingCount(3, w.responses.R1), 0);
  await new Promise(r => setImmediate(r)); w.refresh();
  assert.equal(w.byId('resultsNigriBtn').disabled, true, 'the send stays stopped');
  assert.match(w.byId('resultsNigriBtn').title, /3 typed answers left to mark/);
  assert.deepEqual(w.list(), [['boy_b', 'M1', 0, 'Make-Up'], ['boy_b', 'M1', 1, 'Make-Up'], ['boy_b', 'M1', 2, 'Make-Up']]);
  assert.equal(w.byId('resultsNigriPending').hidden, false); assert.equal(w.byId('resultsNigriPending').textContent, 'Show the 3 typed answers to mark');
  w.w.openPendingAnswers('R1');
  assert.ok(w.texts().some(t => /Test Boy B/.test(t)) && w.texts().some(t => /Make-Up/.test(t) && /Question 1/.test(t)), w.texts().join(' | '));
  w.made.filter(e => e.textContent === 'Mark it' && e.onclick)[1].onclick();
  assert.deepEqual(w.opened.map(a => [...a]), [['boy_b', 1, 'results', 'M1']], 'opens that very answer, in that very try');
  await w.w.sendQuizMarksToNigri('R1', 'resultsNigriStatus');
  assert.equal(w.sent.length, 0);
});

test('original, retake and make-up: only the try that counts is listed, with its own question numbers', () => {
  const both = { launches: { T2: tryOf('retake', 'boy_a', 200), M1: tryOf('makeup', 'boy_b', 300) },
    responses: { R1: { boy_a: { 0: waiting, 1: right, 2: right }, boy_b: { 0: right } }, T2: { boy_a: { 0: right, 1: right, 2: waiting } }, M1: { boy_b: { 0: right, 1: waiting, 2: right } } } };
  const done = world(Object.assign({}, both, { completions: { R1: { boy_a: {} }, T2: { boy_a: {} }, M1: { boy_b: {} } } }));
  assert.deepEqual(done.list(), [['boy_a', 'T2', 2, 'Retake 2'], ['boy_b', 'M1', 1, 'Make-Up']]);
  // The retake was only started: his finished original still counts, so its waiting answer is the one listed.
  const open = world(Object.assign({}, both, { completions: { R1: { boy_a: {} }, M1: { boy_b: {} } } }));
  assert.deepEqual(open.list(), [['boy_a', 'R1', 0, 'Original'], ['boy_b', 'M1', 1, 'Make-Up']]);
});

test('the list is always the same number the send is stopped by, from any try the teacher has open', async () => {
  const w = world({ launches: { M1: tryOf('makeup', 'boy_b', 200) }, completions: { M1: { boy_b: {} } }, responses: { R1: { boy_a: { 0: waiting } }, M1: { boy_b: { 2: waiting } } } });
  assert.equal(w.w.nigriPendingAnswers('R1').length, 2); assert.equal(w.w.nigriPendingAnswers('M1').length, 2);
  await w.w.sendQuizMarksToNigri('M1', 'resultsNigriStatus');
  assert.match(w.alerts[0], /Nothing was sent\. 2 typed answers left to mark/); assert.equal(w.sent.length, 0);
});

test('marking the last one empties the list and lets the send go; the page itself never marks anything', async () => {
  const w = world({ launches: { M1: tryOf('makeup', 'boy_b', 200) }, completions: { M1: { boy_b: {} } }, responses: { R1: {}, M1: { boy_b: { 0: right, 1: right, 2: waiting } } } });
  w.w.openPendingAnswers('R1');
  assert.equal(w.responses.M1.boy_b[2].pending, true);
  w.responses.M1.boy_b[2] = { points: 0, correct: false, adjusted: true }; w.refresh();
  assert.ok(w.texts().some(t => /Every typed answer is marked/.test(t)));
  assert.equal(w.byId('resultsNigriPending').hidden, true); assert.equal(w.byId('resultsNigriBtn').disabled, false);
  await w.w.sendQuizMarksToNigri('R1', 'resultsNigriStatus');
  assert.equal(w.sent[0].students[0].mark, 67);
});

test('page wiring: a button in the live bar and in Results, and the Results banner counts the same answers', () => {
  const t = read('weekly-quiz/teacher.html');
  assert.match(t, /id="nigriPending"[^>]*onclick="openPendingAnswers\(activeLaunchId\)"/);
  assert.match(t, /id="resultsNigriPending"[^>]*onclick="openPendingAnswers\(resultsLaunchId\)"/);
  assert.match(t, /nigriPendingAnswers\(resultsLaunchId\)/);
});
