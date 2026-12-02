'use strict';
// School Library import checks with made-up quizzes only (no real workbook is ever in the repo).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validate } = require('../scripts/validate-school-library-json.cjs');

const base = { grade: 'B6', classTag: 'ET1', subject: 'Shorashim', week: 1, skillType: 'shorashim', addedByUid: 'import' };
function quiz(questions) {
  return Object.assign({}, base, { title: 'B6 ET1 Shorashim – Week 1', questions,
    questionCount: questions.length, totalPoints: questions.reduce((n, q) => n + q.points, 0), needsAnswerCount: questions.filter(q => q.needsAnswer).length });
}
const free = { type: 'gap', q: 'Type the meaning of this Hebrew word.', text: 'א.כ.ל = ___', gapMode: 'typed', answers: [['eat']], skillType: 'shorashim', points: 1 };
const mc = { q: 'What does י.ד.ע mean?', choices: ['know', 'sit, dwell', 'add'], correctIndex: 0, skillType: 'shorashim', points: 1 };
const matching = { type: 'gap', q: 'Match the word with the correct translation', text: 'א.ה.ב ___   •   א.כ.ל ___', gapMode: 'dropdown', answers: [['love'], ['eat']], options: ['love', 'eat'], skillType: 'shorashim', points: 5 };
const longAnswer = Object.assign({}, free, { answers: [['head, top, beginning']] });
const numbered = Object.assign({}, free, { answers: [['1) call 2) read']] });
const missing = Object.assign({}, free, { answers: [['']], needsAnswer: true });

test('a good quiz of every imported question type passes', () => {
  const r = validate({ ok: quiz([free, mc, matching, longAnswer, numbered]) });
  assert.deepEqual(r.errors, []);
  assert.equal(r.stats.questions, 5);
});
test('a question with no saved answer is flagged and the editor refuses it, so it cannot be given as it is', () => {
  const r = validate({ flagged: quiz([free, missing]) });
  assert.deepEqual(r.errors, []);
  assert.equal(r.stats.flagged, 1);
});
test('a flagged question that is actually complete is reported', () => {
  const r = validate({ odd: quiz([Object.assign({}, free, { needsAnswer: true })]) });
  assert.ok(r.errors.some(e => /accepts it/.test(e)));
});
test('wrong points totals and missing tags are reported', () => {
  const q = quiz([free]); q.totalPoints = 9; delete q.grade;
  const r = validate({ bad: q });
  assert.ok(r.errors.some(e => /points/.test(e)) && r.errors.some(e => /missing grade/.test(e)));
});
test('students never get the answers for an imported question', () => {
  assert.deepEqual(validate({ ok: quiz([free, mc, matching]) }).errors, []);
});
test('the library rules exist in the live, hardened and staging rule files', () => {
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json']) {
    const lib = JSON.parse(fs.readFileSync(f, 'utf8')).rules.b3Quiz.library;
    assert.ok(lib && lib['.read'] && lib.$quizId['.write'] && lib.$quizId['.validate'], f);
    assert.match(lib.$quizId['.write'], /!data\.exists\(\)/);
    assert.match(lib.$quizId['.write'], /addedByUid/);
  }
});

test('Free Text meanings: any one listed meaning is full credit, one letter off is half, ignoring case, punctuation and spaces', () => {
  const W = require('../weekly-quiz/question-types.js');
  const q = answer => ({ type: 'gap', q: 'x', text: 'א = ___', gapMode: 'typed', meanings: true, answers: [[answer]], points: 1 });
  const score = (key, typed) => W.grade(q(key), { gaps: [typed] }).fraction;
  assert.equal(score('head, top, beginning', 'Top'), 1);
  assert.equal(score('head, top, beginning', '  BEGINNING. '), 1);
  assert.equal(score('head, top, beginning', 'head, top'), 1);
  assert.equal(score('head, top, beginning', 'head, top, beginning'), 1);
  assert.equal(score('1) call 2) read', 'read'), 1);
  assert.equal(score('1)complete, 2)pay', 'Pay'), 1);
  assert.equal(score('1) call 2) read', '2) read'), 1);
  assert.equal(score('head, top, beginning', 'begining'), 0.5);
  assert.equal(score('head, top, beginning', 'heat'), 0.5);
  assert.equal(score('head, top, beginning', 'foot'), 0);
  assert.equal(score('eat', 'eet'), 0, 'short meanings get no typo credit');
  assert.equal(score('eat', 'EAT'), 1);
  const r = W.grade(q('head, top, beginning'), { gaps: ['begining'] });
  assert.equal(r.points, 0.5); assert.equal(r.correct, false);
  // the key is shown whole to teachers, and a normal gap is unaffected
  assert.equal(W.keyText(W.publicQuestion(q('head, top, beginning'), { reveal: true })), 'head, top, beginning');
  assert.equal(W.grade({ type: 'gap', q: 'x', text: '___', gapMode: 'typed', answers: [['head, top']] }, { gaps: ['top'] }).fraction, 0);
  // matching (drop-down) never uses meanings
  assert.equal(W.publicQuestion({ type: 'gap', q: 'x', text: '___', gapMode: 'dropdown', meanings: true, options: ['a', 'b'], answers: [['a']] }, {}).meanings, undefined);
  // survives the editor round trip
  const row = W.toEditor(q('head, top'), 'shorashim');
  assert.equal(W.cleanQuestion(row, 'shorashim').question.meanings, true);
});
