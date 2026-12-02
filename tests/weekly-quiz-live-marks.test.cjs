'use strict';
// Live marks: a boy's mark is worked out as he goes; pending answers count 0 until marked; final at Finish or when the quiz ends.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../weekly-quiz/live-marks.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('markOf counts every answer so far over all questions', () => {
  assert.deepEqual(M.markOf(4, {}), { points: 0, answered: 0, pending: 0, total: 4, pct: 0 });
  const m = M.markOf(4, { 0: { points: 1 }, 1: { points: 0.5 }, '2': { correct: false, points: 0 } });
  assert.equal(m.points, 1.5); assert.equal(m.answered, 3); assert.equal(m.pct, 38);
});
test('a pending answer counts 0 and is reported, then counts once marked', () => {
  const before = M.markOf(2, { 0: { points: 1 }, 1: { pending: true, points: 0 } });
  assert.equal(before.pending, 1); assert.equal(before.pct, 50); assert.equal(before.answered, 2);
  const after = M.markOf(2, { 0: { points: 1 }, 1: { points: 1, pending: null } });
  assert.equal(after.pending, 0); assert.equal(after.pct, 100);
  assert.equal(M.isPending({ pending: true }), true); assert.equal(M.isPending({ pending: null }), false);
});
test('teacher marking clears pending', () => {
  assert.match(read('weekly-quiz/teacher.html'), /points:afterPts,pending:null,adjusted:true/);
});
test('student page: Finish shows after the last question in every mode and nothing auto-completes', () => {
  const html = read('weekly-quiz/index.html');
  assert.match(html, /const show=allDone&&!teacherPreview;/);
  assert.doesNotMatch(html, /if\(allDone&&S\.changeAnswers==='no'\)\{\s*markCompletion\(\)/);
});
test('Nigri marks no longer wait for Finish', () => {
  const js = read('weekly-quiz/nigri-quiz-marks.js');
  assert.match(js, /WQMarks\.markOf\(/);
  assert.doesNotMatch(js, /if \(!done\) return null/);
});
test('an ended quiz is final for a boy who answered some questions', () => {
  assert.ok(read('student-report/quiz-history.js').includes("completedHow='quiz ended'"));
});
