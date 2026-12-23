'use strict';
// Quiz Center marking. Regression tests, so a later session cannot undo them:
//  - a typed answer that is the same as the answer key marks itself correct; a close-but-different one waits for the teacher
//  - "Mark this question": every boy's answer to one question, one after another, jumping to the next boy left to mark
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const WQT = require('../weekly-quiz/question-types.js');
const M = require('../weekly-quiz/live-marks.js');
const FREE = { type: 'freetext', q: 'How many?', modelAnswer: 'one' };

/* ---------- the same as the key ---------- */
test('capital letters, extra spaces and a final period do not matter: the answer marks itself correct', () => {
  for (const text of ['one', 'One', 'ONE.', '  one  ', 'one .']) {
    const g = WQT.grade(FREE, { text });
    assert.equal(g.correct, true, JSON.stringify(text)); assert.equal(g.points, 1); assert.equal(g.autoMarked, true); assert.equal(g.pending, undefined);
  }
  assert.equal(WQT.sameTyped('he  loved\nchesed', 'He loved chesed.'), true);
  assert.equal(WQT.sameTyped('one', 'One.'), true);
});
test('close but different answers still wait for the teacher', () => {
  for (const text of ['ones', 'on', 'one!', 'one?', 'one, two', 'the one', '1', 'o ne', 'one..']) {
    const g = WQT.grade(FREE, { text });
    assert.equal(g.pending, true, JSON.stringify(text)); assert.equal(g.points, 0); assert.equal(g.autoMarked, undefined);
  }
});
test('a question with no answer key (or only a period) never marks itself', () => {
  for (const modelAnswer of [undefined, '', '  ', '.']) assert.equal(WQT.grade({ ...FREE, modelAnswer }, { text: '.' }).pending, true);
});

function fixture(settings, showScore) {
  const src = read('tests/weekly-quiz-student.test.cjs');
  const from = src.indexOf('function fixture(){'), to = src.indexOf('const action=');
  const fx = new Function('return ' + src.slice(from, to).replace(/^function fixture\(\)/, 'function ()'))()();
  fx.data['b3Quiz/classes/alpha/launches/quiz_free'] = { classId: 'alpha', started: true, mode: 'test', showScore, settings, quizSnapshot: { title: 'Free', questions: [FREE] } };
  return fx;
}
for (const dir of ['functions', 'functions-staging']) {
  const core = require('../backend/' + dir + '/weekly-quiz-student-core.cjs');
  const actor = fx => body => core.weeklyQuizStudentAction({ ...fx, decoded: { b3StudentRole: 'student', b3StudentId: 'student_a', b3ClassId: 'alpha' }, body: { launchId: 'quiz_free', ...body }, now: 1700000000000 });
  test(dir + ': an exact answer is saved correct, not waiting, and counts in the score', async () => {
    const fx = fixture({}, true), act = actor(fx);
    await act({ action: 'answer', questionIndex: 0, answer: { text: 'One.' } });
    const saved = await fx.get('b3Quiz/classes/alpha/responses/quiz_free/student_a/0');
    assert.equal(saved.pending, undefined); assert.equal(saved.points, 1); assert.equal(saved.correct, true); assert.equal(saved.autoMarked, true);
    assert.equal((await act({ action: 'complete' })).completion.correct, 1);
  });
  test(dir + ': while marks are hidden a boy cannot tell that he found the answer key', async () => {
    const seen = [];
    for (const text of ['one', 'two']) {
      const act = actor(fixture({ changeAnswers: 'finish' }, false));
      await act({ action: 'answer', questionIndex: 0, answer: { text } });
      const row = { ...(await act({ action: 'launch' })).responses[0] }; delete row.answer; seen.push(row);
    }
    assert.deepEqual(seen[0], seen[1]);
    assert.equal(seen[0].correct, undefined);
  });
}

/* ---------- the window ---------- */
function harness(answers, over = {}) {
  const els = {}, handlers = [];
  const el = id => (els[id] = els[id] || { id, textContent: '', value: '', disabled: false, className: '', cls: new Set(['hidden']), focus() {},
    classList: { add: c => el(id).cls.add(c), remove: c => el(id).cls.delete(c), toggle: (c, on) => (on ? el(id).cls.add(c) : el(id).cls.delete(c)) } });
  const names = { a: 'Avi', b: 'Beri', c: 'Chaim', d: 'Dovi' };
  const store = JSON.parse(JSON.stringify(answers)), saves = [], audits = [];
  const ctx = {
    byId: el, document: { addEventListener: (t, f) => handlers.push(f) }, console, WQTypes: WQT, WQMarks: M, QROOT: 'q', activeLaunchId: 'L1', resultsLaunchId: 'L1',
    allResponses: { L1: store }, asArray: v => v || [], Set,
    launchById: id => (id === 'L1' ? { quizSnapshot: { questions: [FREE, FREE] } } : null), responsesByLaunch: id => ctx.allResponses[id],
    rosterRowsForLaunch: () => Object.keys(names).map(id => ({ id, name: names[id] })), studentDisplayAttempt: id => ({ id }),
    responseFor: (s, i, by) => (by[s] || {})[i] || null, viewOf: q => WQT.publicQuestion(q, { reveal: true }), questionKeyText: q => q.modelAnswer || '',
    responseText: (q, r) => r.answer.text, cellClass: r => (M.isPending(r) ? 'pending' : WQT.status(r)),
    refreshQuizLaunch: async () => {}, syncCompletionScore: async (l, s) => { ctx.synced.push(s); }, synced: [],
    writeAudit: async (type, b, a, n, x, c) => { audits.push({ type, studentId: c.studentId }); },
    saveAnswerMark: async (c, mark, note) => { saves.push({ s: c.studentId, mark, note }); store[c.studentId][c.i] = { ...store[c.studentId][c.i], pending: null, adjusted: true, points: Number(mark), correct: Number(mark) >= 1 }; return 'saved'; },
    db: { ref: p => { const [, , , s, i] = p.split('/'); return {
      once: async () => ({ val: () => (ctx.serverRow ? ctx.serverRow(s, i) : store[s][i]) }),
      transaction: async fn => { fn(null); const out = fn(store[s][i]); if (out !== undefined) store[s][i] = out; return { committed: out !== undefined, snapshot: { exists: () => !!store[s][i] } }; } }; } },
    ...over
  };
  vm.createContext(ctx); vm.runInContext(read('weekly-quiz/teacher-marking.js'), ctx);
  const key = (k, tagName = 'DIV') => { let stopped = false; handlers.forEach(f => f({ key: k, target: { tagName }, preventDefault() { stopped = true; } })); return stopped; };
  return { ctx, els, el, key, saves, audits, store };
}
const wait = (text, at = 1) => ({ type: 'freetext', answer: { text }, pending: true, points: 0, correct: false, submittedAt: at });
const right = { type: 'freetext', answer: { text: 'one' }, points: 1, correct: true, autoMarked: true, submittedAt: 1 };
const class4 = () => ({ a: { 1: right }, b: { 1: wait('two') }, c: { 1: wait('won') } });   // Dovi has not answered

test('it opens on the first boy left to mark, with the question, the key, his answer and "1 of 3 marked"', () => {
  const h = harness(class4()); h.ctx.openMarkQuestion(1, 'live');
  assert.equal(h.el('markQTitle').textContent, 'Mark question 2');
  assert.equal(h.el('markQCount').textContent, '1 of 3 marked');
  assert.equal(h.el('markQMissing').textContent, '1 boy has not answered');
  assert.equal(h.el('markQBoy').textContent, 'Beri'); assert.equal(h.el('markQPlace').textContent, 'Boy 2 of 3');
  assert.equal(h.el('markQQuestion').textContent, 'How many?'); assert.equal(h.el('markQKey').textContent, 'one'); assert.equal(h.el('markQAnswer').textContent, 'two');
  assert.equal(h.el('markQResult').textContent, 'Waiting for you to mark it');
});
test('the arrow keys and the arrow buttons move between boys and stop at the ends; typing in a box keeps its arrows', () => {
  const h = harness(class4()); h.ctx.openMarkQuestion(1, 'live');
  assert.equal(h.key('ArrowLeft'), true); assert.equal(h.el('markQBoy').textContent, 'Avi');
  assert.equal(h.el('markQResult').textContent, '✓ Correct (same as the answer key)');
  assert.equal(h.el('markQPrev').disabled, true); h.key('ArrowLeft'); assert.equal(h.el('markQBoy').textContent, 'Avi');
  h.ctx.stepMarkQuestion(1); h.key('ArrowRight'); assert.equal(h.el('markQBoy').textContent, 'Chaim'); assert.equal(h.el('markQNext').disabled, true);
  assert.equal(h.key('ArrowLeft', 'INPUT'), false); assert.equal(h.el('markQBoy').textContent, 'Chaim');
  h.key('Escape'); assert.ok(h.el('markQuestionModal').cls.has('hidden'));
});
test('after marking it jumps to the next boy left to mark (going back to the top), and says when all are marked', async () => {
  const h = harness({ a: { 1: wait('uno') }, b: { 1: right }, c: { 1: wait('won') }, d: { 1: wait('two') } });
  h.ctx.openMarkQuestion(1, 'live'); h.ctx.stepMarkQuestion(1); h.ctx.stepMarkQuestion(1);
  await h.ctx.markQuestionAnswer(true); assert.equal(h.el('markQBoy').textContent, 'Dovi'); assert.equal(h.el('markQCount').textContent, '2 of 4 marked');
  await h.ctx.markQuestionAnswer(false); assert.equal(h.el('markQBoy').textContent, 'Avi', 'wraps to the boy still waiting, skipping the marked one');
  h.el('markQPoints').value = '0.5'; await h.ctx.giveMarkQuestionPoints();
  assert.equal(h.el('markQCount').textContent, '4 of 4 marked'); assert.match(h.el('markQStatus').textContent, /Every answer to this question is marked/);
  assert.deepEqual(h.saves.map(x => [x.s, x.mark]), [['c', true], ['d', false], ['a', 0.5]]);
});
test('bad points are refused, and nothing is saved', async () => {
  const h = harness(class4()); h.ctx.openMarkQuestion(1, 'live');
  for (const v of ['3', '-1', '']) { h.el('markQPoints').value = v; await h.ctx.giveMarkQuestionPoints(); }
  assert.equal(h.saves.length, 0); assert.match(h.el('markQStatus').textContent, /0 to 1/);
});
test('an answer the boy changed a moment ago is not marked: the teacher is told to look again', async () => {
  const h = harness(class4(), { serverRow: () => wait('new answer', 99) }); h.ctx.openMarkQuestion(1, 'live');
  await h.ctx.markQuestionAnswer(true);
  assert.equal(h.saves.length, 0); assert.match(h.el('markQStatus').textContent, /just changed his answer/); assert.equal(h.el('markQBoy').textContent, 'Beri');
});
test('a failed save stays on the same boy and says so', async () => {
  const h = harness(class4(), { saveAnswerMark: async () => 'failed' }); h.ctx.openMarkQuestion(1, 'live');
  await h.ctx.markQuestionAnswer(true); assert.equal(h.el('markQBoy').textContent, 'Beri'); assert.match(h.el('markQStatus').textContent, /Could not save/);
});
test('an answer arriving while the window is open keeps the note being typed', () => {
  const h = harness(class4()); h.ctx.openMarkQuestion(1, 'live'); h.el('markQNote').value = 'nice try';
  h.store.d = { 1: wait('one two') }; h.ctx.renderMarkQuestion();
  assert.equal(h.el('markQCount').textContent, '1 of 4 marked'); assert.equal(h.el('markQNote').value, 'nice try');
});

/* ---------- answers already waiting ---------- */
test('answers already waiting that are the same as the key are marked once; others and teacher marks are never touched', async () => {
  const teacher = { ...wait('one'), pending: null, adjusted: true, points: 0 };
  const h = harness({ a: { 0: wait('One.') }, b: { 0: wait('won') }, c: { 0: teacher } });
  assert.equal(await h.ctx.autoMarkWaiting(), 1);
  assert.equal(h.store.a[0].points, 1); assert.equal(h.store.a[0].pending, null); assert.equal(h.store.a[0].correct, true); assert.equal(h.store.a[0].autoMarked, true);
  assert.equal(h.store.b[0].pending, true); assert.equal(h.store.c[0].points, 0);
  assert.deepEqual(h.audits, [{ type: 'auto_marked', studentId: 'a' }]); assert.equal(h.ctx.synced.join(), 'a', 'his saved score is updated');
  h.store.a[0] = wait('One.'); assert.equal(await h.ctx.autoMarkWaiting(), 0, 'tried once per visit');
});

/* ---------- wired in ---------- */
test('both question columns lead to it, and the single-answer window is still there', () => {
  const html = read('weekly-quiz/teacher.html'), live = read('weekly-quiz/teacher-live.js'), control = read('weekly-quiz/teacher-control.js');
  assert.match(html, /onclick="openMarkQuestion\('\+i\+',\\'results\\'\)"/);
  assert.match(live, /id="markQuestionBtn"[^\n]*openMarkQuestion\(/);
  assert.match(control, /renderMarkQuestion\(\); autoMarkWaiting\(\[id\]\)/);
  assert.match(html, /id="answerModal"/); assert.match(html, /<h2>Review answer<\/h2>/);
  assert.match(html, /teacher-marking\.js\?v=/); assert.match(html, /teacher-marking\.css\?v=/);
});

test('the marking window starts below the class bar, which stays on screen above every window', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../weekly-quiz/teacher-marking.css'), 'utf8');
  assert.match(css, /#markQuestionModal\{padding:80px 16px 10px\}/);
  assert.match(css, /\.mq-box\{[^}]*max-height:100%/);
});

test('question results: a typed answer still waiting for the teacher counts as waiting, not as wrong', () => {
  const src = read('weekly-quiz/teacher-live.js'), from = src.indexOf('function questionTally(i)'), h = harness({});
  const rows = { a: right, b: wait('two'), c: { type: 'freetext', answer: { text: 'ten' }, points: 0, correct: false, adjusted: true } };   // Dovi has not answered
  const ctx = { ...h.ctx, liveQuestions: () => [FREE], qState: () => ({}), responseFor: s => rows[s] || null, esc: String, markQuestionItems: () => ['b'].map(k => ({ r: rows[k] })) };
  vm.createContext(ctx); vm.runInContext(src.slice(from, src.indexOf('// Quiz control fits the window', from)), ctx);
  const t = ctx.questionTally(0);
  assert.deepEqual([t.right, t.wrong, t.waiting, t.none, t.topWrong.text], [1, 1, 1, 1, 'ten']);
  ctx.openQuestionResults(0); assert.match(h.el('qResultsBody').innerHTML, /<b>1<\/b>waiting for you \(33%\)/);
  delete rows.c; ctx.openQuestionResults(0); assert.match(h.el('qResultsBody').innerHTML, /<b>0<\/b>wrong \(0%\)[\s\S]*No answer is marked wrong so far\./);
  rows.b = right; ctx.openQuestionResults(0); assert.doesNotMatch(h.el('qResultsBody').innerHTML, /waiting for you/); assert.match(h.el('qResultsBody').innerHTML, /Nobody got it wrong\./);
});
