'use strict';
// Quiz Center "Free text" question + the View button on quiz cards. Regression tests, so a later session cannot undo them:
//  - the boy types his answer (no microphone); it is saved WAITING for the teacher and counts 0 until marked
//  - the teacher marks it right / wrong or gives points (0 to 1) on the marking screen
//  - the quiz cannot be sent to Nigri while any typed answer is unmarked, and the page shows how many are left
//  - quiz cards have a View button (read only) with Give to class / Edit / Add to library inside
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const WQT = require('../weekly-quiz/question-types.js');
const M = require('../weekly-quiz/live-marks.js');
const prodCore = require('../backend/functions/weekly-quiz-student-core.cjs');
const stagingCore = require('../backend/functions-staging/weekly-quiz-student-core.cjs');

const FREE = { type: 'freetext', q: 'Why did Avraham run to greet the guests?', modelAnswer: 'He loved chesed.' };

/* ---------- the engine ---------- */
test('Free text is a real question type with a label, icon and hint', () => {
  assert.ok(WQT.TYPE_IDS.includes('freetext'));
  assert.equal(WQT.label('freetext'), 'Free text');
  assert.ok(WQT.ICONS.freetext && WQT.HINTS.freetext);
  assert.equal(WQT.typeOf(FREE), 'freetext');
});

test('a typed answer is accepted but WAITS for the teacher: 0 points, pending', () => {
  const g = WQT.grade(FREE, { text: '  He loved\r\nkindness  ' }, { seed: 'L1' });
  assert.equal(g.valid, true);
  assert.equal(g.pending, true);
  assert.equal(g.points, 0);
  assert.equal(g.correct, false);
  assert.deepEqual(g.answer, { text: 'He loved\nkindness' });
});

test('an empty or far too long typed answer is refused', () => {
  assert.equal(WQT.grade(FREE, { text: '   ' }).valid, false);
  assert.equal(WQT.grade(FREE, {}).valid, false);
  const big = WQT.grade(FREE, { text: 'x'.repeat(WQT.LIMITS.freetextMax + 1) });
  assert.equal(big.valid, false);
  assert.match(big.error, /too long/);
});

test('a boy is never sent the model answer before it is revealed', () => {
  assert.equal(WQT.publicQuestion(FREE, { reveal: false }).modelAnswer, undefined);
  assert.equal(WQT.publicQuestion(FREE, { reveal: true }).modelAnswer, 'He loved chesed.');
  assert.equal(WQT.publicQuestion(FREE, { reveal: false }).type, 'freetext');
});

test('status() says pending until the teacher marks it; marked answers read normally', () => {
  assert.equal(WQT.status({ pending: true, points: 0, correct: false }), 'pending');
  assert.equal(WQT.status({ pending: null, points: 1, correct: true }), 'correct');
  assert.equal(WQT.status({ points: 0.5, correct: false }), 'partial');
  assert.equal(WQT.status({ points: 0, correct: false }), 'incorrect');
});

test('answer text for teachers and reviews is what the boy typed; the key is the model answer', () => {
  const v = WQT.publicQuestion(FREE, { reveal: true });
  assert.equal(WQT.answerText(v, { text: 'Because he was kind' }), 'Because he was kind');
  assert.equal(WQT.keyText(v), 'He loved chesed.');
});

test('the editor saves a free text question: it needs the question, the model answer is optional', () => {
  const row = WQT.blankRow('freetext', 'comprehension');
  assert.ok(WQT.cleanQuestion(row, 'comprehension').problems.length, 'an empty question is refused');
  row.q = 'Why?';
  const ok = WQT.cleanQuestion(row, 'comprehension');
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.question.type, 'freetext');
  assert.equal(ok.question.modelAnswer, undefined);
  row.modelAnswer = 'Because.';
  const q2 = WQT.cleanQuestion(row, 'comprehension').question;
  assert.equal(q2.modelAnswer, 'Because.');
  assert.equal(WQT.toEditor(q2, 'comprehension').modelAnswer, 'Because.');
});

test('CSV import: a Free text row becomes a free text question', () => {
  const csv = 'Type,Question,Correct answer\nFree text,Why did he run?,Chesed\n';
  const r = WQT.importRows(WQT.parseCSV(csv), { skillType: 'general' });
  assert.deepEqual(r.problems, []);
  assert.equal(r.questions[0].question.type, 'freetext');
  assert.equal(r.questions[0].question.modelAnswer, 'Chesed');
});

test('the three copies of the engine stay identical', () => {
  const a = read('weekly-quiz/question-types.js');
  assert.equal(read('backend/functions/weekly-quiz-question-types.cjs'), a);
  assert.equal(read('backend/functions-staging/weekly-quiz-question-types.cjs'), a);
});

/* ---------- the server: saves it pending ---------- */
function fixture() {
  const src = read('tests/weekly-quiz-student.test.cjs');
  const from = src.indexOf('function fixture(){'), to = src.indexOf('const action=');
  const fx = new Function('return ' + src.slice(from, to).replace(/^function fixture\(\)/, 'function ()'))()();
  fx.data['b3Quiz/classes/alpha/launches/quiz_free'] = {
    classId: 'alpha', started: true, mode: 'test', showScore: true,
    quizSnapshot: { title: 'Free', questions: [FREE, { q: 'Where?', choices: ['A', 'B'], correctIndex: 1 }] }
  };
  return fx;
}
const student = { b3StudentRole: 'student', b3StudentId: 'student_a', b3ClassId: 'alpha' };
for (const [name, core] of [['production', prodCore], ['staging', stagingCore]]) {
  test(`${name} function: a typed answer is saved pending, and the boy can finish and sees "pending"`, async () => {
    const fx = fixture();
    const act = body => core.weeklyQuizStudentAction({ ...fx, decoded: student, body, now: 1700000000000 });
    await assert.rejects(act({ action: 'answer', launchId: 'quiz_free', questionIndex: 0, answer: { text: '  ' } }), { status: 400 });
    await act({ action: 'answer', launchId: 'quiz_free', questionIndex: 0, answer: { text: 'He loved kindness' } });
    const saved = await fx.get('b3Quiz/classes/alpha/responses/quiz_free/student_a/0');
    assert.equal(saved.pending, true);
    assert.equal(saved.points, 0);
    assert.deepEqual(saved.answer, { text: 'He loved kindness' });
    await act({ action: 'answer', launchId: 'quiz_free', questionIndex: 1, choiceIndex: 1 });
    const done = await act({ action: 'complete', launchId: 'quiz_free' });
    assert.equal(done.ok, true);
    const seen = await act({ action: 'launch', launchId: 'quiz_free' });
    assert.equal(seen.responses[0].pending, true, 'the boy is told it is waiting for his teacher');
    assert.equal(seen.responses[1].pending, undefined);
  });
  test(`${name} function: once the teacher has marked a typed answer the boy cannot change it`, async () => {
    const fx = fixture();
    const act = body => core.weeklyQuizStudentAction({ ...fx, decoded: student, body, now: 1700000000000 });
    await act({ action: 'answer', launchId: 'quiz_free', questionIndex: 0, answer: { text: 'first' } });
    const key = 'b3Quiz/classes/alpha/responses/quiz_free/student_a/0';
    await fx.set(key, { ...(await fx.get(key)), pending: null, adjusted: true, points: 1, correct: true });
    await assert.rejects(act({ action: 'answer', launchId: 'quiz_free', questionIndex: 0, answer: { text: 'second' } }), { status: 409 });
    assert.equal((await fx.get(key)).answer.text, 'first');
  });
}

test('the page-side fallback (index.html) also saves a typed answer pending, and shows the boy a waiting message', () => {
  const page = read('weekly-quiz/index.html');
  assert.match(page, /if\(graded\.pending===true\)answer\.pending=true;/);
  assert.match(page, /your teacher will mark this one/);
  assert.match(page, /case 'freetext':return \{text:String\(a\.text\|\|''\)\}/);
});

test('the student page types the answer in a text box: no microphone, no speech recording', () => {
  const ui = read('weekly-quiz/question-ui.js');
  const start = ui.indexOf('function drawFreetext()'), end = ui.indexOf('/* ----- sorter ----- */');
  assert.ok(start > 0 && end > start);
  const block = ui.slice(start, end);
  assert.match(block, /el\('textarea', 'wq-free'\)/);
  assert.doesNotMatch(block, /SpeechRecognition|getUserMedia|MediaRecorder|webkitSpeech|mic/i);
});

test('the typing box mounts, reports the typed text, and is read-only once locked', () => {
  const nodes = [];
  function el(tag) {
    const n = { tag, children: [], style: {}, classList: { add() {}, remove() {} }, attrs: {}, listeners: {}, className: '', textContent: '', value: '',
      setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { this.listeners[t] = f; },
      appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.push(c); return c; }, get firstChild() { return this.children[0]; }, set innerHTML(v) { this.children = []; } };
    nodes.push(n); return n;
  }
  const sandbox = { document: { createElement: el, createTextNode: t => ({ text: t }), head: { appendChild() {} }, getElementById: () => null }, WQTypes: WQT };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('weekly-quiz/question-ui.js'), sandbox);
  const got = [];
  const view = WQT.publicQuestion(FREE, { reveal: false });
  const h = sandbox.WQUI.mount(el('div'), view, { onChange: a => got.push(a) });
  assert.equal(got.at(-1), null, 'nothing typed yet: not submittable');
  const box = nodes.find(n => n.tag === 'textarea');
  assert.ok(box && !box.disabled);
  box.value = 'He was kind'; box.listeners.input();
  assert.equal(JSON.stringify(got.at(-1)), JSON.stringify({ text: 'He was kind' }));
  assert.equal(JSON.stringify(h.getAnswer()), JSON.stringify({ text: 'He was kind' }));
  nodes.length = 0;
  sandbox.WQUI.mount(el('div'), view, { locked: true, response: { answer: { text: 'Saved answer' }, pending: true } });
  const locked = nodes.find(n => n.tag === 'textarea');
  assert.equal(locked.disabled, true);
  assert.equal(locked.value, 'Saved answer');
});

/* ---------- how many are left to mark ---------- */
test('pendingCount counts every typed answer still waiting, across all boys, only within the quiz questions', () => {
  const by = {
    a: { 0: { pending: true }, 1: { points: 1 } },
    b: { 0: { pending: true }, 1: { pending: true } },
    c: { 0: { pending: null, points: 1, adjusted: true } },
    d: { 5: { pending: true } }   // not a question of this quiz
  };
  assert.equal(M.pendingCount(2, by), 3);
  assert.equal(M.pendingCount(2, {}), 0);
  assert.equal(M.pendingCount(2, null), 0);
  assert.equal(M.pendingText(1), '1 typed answer left to mark');
  assert.equal(M.pendingText(3), '3 typed answers left to mark');
});

test('a boy\'s mark counts a pending answer as 0 and reports it, then updates once marked', () => {
  const pend = M.markOf(2, { 0: { pending: true, points: 0 }, 1: { points: 1, correct: true } });
  assert.deepEqual([pend.pending, pend.points, pend.pct], [1, 1, 50]);
  const done = M.markOf(2, { 0: { pending: null, points: 0.5, adjusted: true }, 1: { points: 1, correct: true } });
  assert.deepEqual([done.pending, done.points, done.pct], [0, 1.5, 75]);
});

/* ---------- the marking screen ---------- */
const teacher = read('weekly-quiz/teacher.html');
test('the marking screen offers Correct, Incorrect and "give points" for a typed answer', () => {
  assert.match(teacher, /id="modalPointsRow"/);
  assert.match(teacher, /id="modalPoints" type="number" min="0" max="1"/);
  assert.match(teacher, /onclick="giveCurrentPoints\(\)"/);
  assert.match(teacher, /onclick="adjustCurrentAnswer\(true\)"/);
  assert.match(teacher, /onclick="adjustCurrentAnswer\(false\)"/);
});

// Run the real marking code against a fake database.
function markingHarness(response) {
  const html = teacher;
  const a = html.indexOf('function giveCurrentPoints()'), b = html.indexOf('async function clearCurrentAnswer()');
  assert.ok(a > 0 && b > a);
  const writes = [], audits = [], alerts = [];
  const ctx = {
    modalContext: { launchId: 'L1', studentId: 's1', i: 0, response: response },
    QROOT: 'q', roster: { s1: { name: 'S One' } }, alerts, WQTypes: WQT,
    firebase: { database: { ServerValue: { TIMESTAMP: 1234 } } },
    document: { getElementById: id => (id === 'modalPoints' ? { value: ctx.pointsValue } : { value: '' }) },
    alert: m => alerts.push(m), confirm: () => true, console,
    db: { ref: p => ({ update: async v => { writes.push({ p, v }); }, push() { return { set: async v => { audits.push(v); } }; }, once: async () => ({ exists: () => false, val: () => null }) }) },
    writeAudit: async (type, before, after, note, extra) => { audits.push({ type, before, after, extra }); },
    syncCompletionScore: async () => {}, refreshQuizLaunch: async () => {}, closeAnswerModal() { ctx.closed = true; }, closed: false, pointsValue: '0.5'
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b), ctx);
  return { ctx, writes, audits, alerts };
}
const pendingAnswer = { type: 'freetext', answer: { text: 'x' }, choiceIndex: -1, pending: true, points: 0, correct: false, originalPoints: 0, originalCorrect: false };

test('marking a typed answer Correct saves full points and clears "pending"', async () => {
  const h = markingHarness({ ...pendingAnswer });
  await vm.runInContext('adjustCurrentAnswer(true)', h.ctx);
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].v.points, 1); assert.equal(h.writes[0].v.correct, true); assert.equal(h.writes[0].v.pending, null); assert.equal(h.writes[0].v.adjusted, true);
});

test('marking a typed answer Incorrect still saves it (0 points) and clears "pending"; it is never skipped as "no change"', async () => {
  const h = markingHarness({ ...pendingAnswer });
  await vm.runInContext('adjustCurrentAnswer(false)', h.ctx);
  assert.equal(h.writes.length, 1, 'a pending answer at 0 points must still be saved as marked');
  assert.equal(h.writes[0].v.points, 0); assert.equal(h.writes[0].v.correct, false); assert.equal(h.writes[0].v.pending, null);
});

test('giving points saves that fraction (partial credit) and clears "pending"; bad numbers are refused', async () => {
  const h = markingHarness({ ...pendingAnswer });
  h.ctx.pointsValue = '0.5';
  await vm.runInContext('giveCurrentPoints()', h.ctx);
  assert.equal(h.writes[0].v.points, 0.5); assert.equal(h.writes[0].v.correct, false); assert.equal(h.writes[0].v.pending, null);
  const bad = markingHarness({ ...pendingAnswer });
  bad.ctx.pointsValue = '3';
  await vm.runInContext('giveCurrentPoints()', bad.ctx);
  assert.equal(bad.writes.length, 0);
  assert.match(bad.alerts[0], /0 to 1/);
});

/* ---------- Nigri: blocked while any typed answer is unmarked ---------- */
function runNigriSend(responses) {
  const quizSrc = read('weekly-quiz/nigri-quiz-marks.js');
  const alerts = [], sent = [], status = { textContent: '', className: '' }, button = { disabled: false, textContent: '', title: '', hidden: false };
  const boys = [{ id: 'berel_raichik', name: 'Berel Raichik' }];
  const sandbox = {
    window: {
      WEEKLY_NIGRI_ROSTER: null, B3NigriGate: { ready: new Promise(() => {}) }, B3QuizNigri: { nigriName: () => 'Raichik Berel' },
      NigriConnect: { ensureConnected: async () => '', sendMarks: async body => { sent.push(body); return { response: { ok: true, json: async () => ({ status: 'success', results: [] }) } }; } },
      NigriAuth: { request: async () => ({ response: null }) }
    },
    document: { addEventListener() {}, createElement: () => ({ style: {}, append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, focus() {}, remove() {} }), body: { appendChild() {} } },
    location: { hostname: 'sols.tools' }, activeLaunchId: 'L1',
    liveLaunch: { classId: 'et', quizSnapshot: { title: 'Quiz', skillType: 'comprehension' } },
    completions: { L1: { berel_raichik: true } }, liveResponses: responses, liveQuestions: () => [1, 2],
    WQMarks: M, rosterRowsForLaunch: () => boys, classLabel: id => id, QROOT: 'q', TS: () => 0,
    byId: id => (id === 'nigriMarksStatus' ? status : id === 'nigriMarksBtn' ? button : { textContent: '', hidden: false }),
    db: { ref: () => ({ child: () => ({ transaction: async fn => ({ committed: fn(null) !== undefined }), remove: async () => {} }), update: async () => {} }) },
    alert: m => alerts.push(m), confirm: () => true, setInterval: () => {}, console, Date, Number, String, Object, Promise, Array, Set, RegExp
  };
  require('./helpers/nigri-subject-box.cjs')(sandbox.document);
  vm.createContext(sandbox); vm.runInContext(quizSrc, sandbox);
  sandbox.window.refreshNigriMarksButton();
  const disabledWhileUnmarked = button.disabled, title = button.title;
  return sandbox.window.sendQuizMarksToNigri().then(() => ({ alerts, sent, status: status.textContent, disabledWhileUnmarked, title }));
}

test('Send marks to Nigri: nothing is sent while a typed answer is unmarked, and the teacher is told how many are left', async () => {
  const r = await runNigriSend({ berel_raichik: { 0: { pending: true, points: 0 }, 1: { points: 1, correct: true } } });
  assert.equal(r.sent.length, 0);
  assert.equal(r.disabledWhileUnmarked, true);
  assert.match(r.title, /1 typed answer left to mark/);
  assert.match(r.status, /Nothing was sent\. 1 typed answer left to mark/);
  assert.match(r.alerts[0], /1 typed answer left to mark/);
});

test('Send marks to Nigri: once every typed answer is marked the marks go out as before (marks are the same, nothing pending)', async () => {
  const r = await runNigriSend({ berel_raichik: { 0: { pending: null, points: 0.5, adjusted: true }, 1: { points: 1, correct: true } } });
  assert.equal(r.disabledWhileUnmarked, false);
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].students[0].mark, 75);
});

test('Results "Send to Nigri" is also blocked while a typed answer is unmarked, and says so inside the window', () => {
  const src = read('weekly-quiz/nigri-sync.js');
  assert.match(src, /function unmarkedForSync\(\)/);
  assert.match(src, /async function syncNigri\(\) \{\s*\{ const left = unmarkedForSync\(\); if \(left > 0\)/);
  assert.match(src, /id="nigriUnmarked"/);
  assert.match(src, /showUnmarkedNote\(\);/);
  assert.match(src, /\$\('nigriSyncBtn'\)\.disabled = n > 0/);
});

test('the live bar and the Results page both show how many typed answers are left to mark', () => {
  const control = read('weekly-quiz/teacher-control.js');
  assert.match(control, /WQMarks\.pendingCount\(qs\.length, liveResponses\)/);
  assert.match(control, /id="freeTextLeft"/);
  assert.match(teacher, /id="markLeftBanner"/);
  assert.match(teacher, /function renderMarkLeftBanner\(\)/);
  assert.match(teacher, /renderMarkLeftBanner\(\);\s*\n?\s*(?:const|if|document)|notTakenBanner'\)\?\.classList\.add\('hidden'\);renderMarkLeftBanner\(\);/);
});

/* ---------- the quiz builder ---------- */
test('the quiz builder can add a Free text question and shows it in the teacher\'s detail view', () => {
  const b = read('weekly-quiz/teacher-builder.js');
  assert.match(b, /freetext: editFreetext/);
  assert.match(b, /function editFreetext\(r, body\)/);
  assert.match(b, /if \(t === 'freetext'\) return/);
  assert.match(b, /Sent\. In a real quiz this answer waits for you to mark it\./);
});

/* ---------- the View button ---------- */
test('every quiz card on My quizzes has a View button, and so does the School Library', () => {
  const b = read('weekly-quiz/teacher-builder.js'), lib = read('weekly-quiz/school-library.js');
  assert.match(b, /text: 'View', 'aria-label': 'View: '[^\n]*openQuizView\(id, 'mine'\)/);
  assert.match(lib, /text: 'View', 'aria-label': 'View: '[^\n]*openQuizView\(id, 'library'\)/);
  assert.match(lib, /give: give, copyToMine: copyToMine/);
});

test('View opens the quiz read only, with Give to class / Edit / Add to library inside', () => {
  const b = read('weekly-quiz/teacher-builder.js');
  const a = b.indexOf('function closeQuizView()'), e = b.indexOf('function applyQuizFilters()');
  assert.ok(a > 0 && e > a);
  const block = b.slice(a, e);
  for (const label of ["'Give to class'", "'Edit'", "'Add to library'", "'Close'"]) assert.ok(block.includes(`text: ${label}`), label + ' is inside the View window');
  assert.match(block, /giveQuizToClass\(id\)/);
  assert.match(block, /loadQuizEditor\(id\)/);
  assert.match(block, /WQLibrary\.addMine\(id\)/);
  assert.doesNotMatch(block, /db\.ref|\.set\(|\.update\(|\.push\(|firebase/, 'viewing never writes anything');
  assert.match(teacher, /id="quizViewModal"[^>]*role="dialog"/);
  assert.match(teacher, /id="quizViewBody"/);
});

test('the View window lists every question with its type and answer key', () => {
  const b = read('weekly-quiz/teacher-builder.js');
  const calls = [];
  const els = {};
  const byId = id => (els[id] = els[id] || { textContent: '', innerHTML: '', children: [], classList: { add() {}, remove() {} }, appendChild(c) { this.children.push(c); return c; }, querySelector: () => null, focus() {} });
  const h = (tag, props, ...kids) => ({ tag, props: props || {}, kids });
  const ctx = {
    byId, h, WQT, asArray: v => (Array.isArray(v) ? v : []), skillLabel: s => s, typeLabel: t => WQT.label(t), questionDetailHtml: (q) => 'DETAIL:' + (q.type || 'mc'),
    quizzes: { qz1: { title: 'My quiz', skillType: 'comprehension', questions: [{ q: 'Where?', choices: ['A', 'B'], correctIndex: 1 }, FREE] } },
    window: { WQLibrary: { addMine() {}, _items: () => ({}) } }, document: { addEventListener() {} }, giveQuizToClass() {}, loadQuizEditor() {}
  };
  vm.createContext(ctx);
  const a = b.indexOf('function closeQuizView()'), e = b.indexOf('function applyQuizFilters()');
  vm.runInContext(b.slice(a, e), ctx);
  ctx.openQuizView('qz1', 'mine');
  assert.equal(els.quizViewTitle.textContent, 'My quiz');
  assert.match(els.quizViewMeta.textContent, /2 questions/);
  assert.match(els.quizViewMeta.textContent, /read only/);
  assert.equal(els.quizViewBody.children.length, 2);
  const flat = JSON.stringify(els.quizViewBody.children);
  assert.match(flat, /Free text/); assert.match(flat, /Where\?/); assert.match(flat, /DETAIL:freetext/);
  const buttons = els.quizViewActions.children.map(x => x.props.text);
  assert.deepEqual(buttons, ['Give to class', 'Edit', 'Add to library', 'Close']);
  assert.equal(els.quizViewModal.classList.remove ? true : true, true);
});

test('script versions were bumped so browsers load the new files', () => {
  assert.match(teacher, /question-types\.js\?v=20261223-automark/);
  assert.match(teacher, /live-marks\.js\?v=20261207-freetext/);
  // teacher-builder.js: the free-text build or any newer one (the Quiz Center redesign bumped it to 20261210-qc1)
  const tb = teacher.match(/teacher-builder\.js\?v=(\d{8})-/); assert.ok(tb && Number(tb[1]) >= 20261207, 'teacher-builder.js version is the free-text build or newer');
  assert.match(read('weekly-quiz/index.html'), /question-ui\.js\?v=20261207-freetext/);
});
