'use strict';
// Checks a School Library JSON file (from classtime-to-school-library.py) with the real Weekly Quiz
// engine: every question that is not flagged needsAnswer must survive a round trip through the editor
// rules unchanged, every flagged one must be refused for its missing answer, points must add up.
// Usage: node scripts/validate-school-library-json.cjs library.json
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const WQT = require('../weekly-quiz/question-types.js');

function validate(data) {
  const errors = [], stats = { quizzes: 0, questions: 0, flagged: 0, points: 0 };
  Object.entries(data).forEach(([id, quiz]) => {
    stats.quizzes++;
    ['title', 'grade', 'classTag', 'subject', 'week', 'addedByUid'].forEach(k => { if (quiz[k] === undefined || quiz[k] === '') errors.push(id + ': missing ' + k); });
    let points = 0;
    (quiz.questions || []).forEach((q, i) => {
      stats.questions++; points += Number(q.points) || 0;
      const where = id + ' Q' + (i + 1);
      const res = WQT.cleanQuestion(WQT.toEditor(q, quiz.skillType), quiz.skillType);
      if (q.needsAnswer) {
        stats.flagged++;
        if (res.question) errors.push(where + ': flagged needsAnswer but the editor accepts it');
        return;
      }
      if (!res.question) { errors.push(where + ': ' + res.problems.join(' ')); return; }
      const a = JSON.parse(JSON.stringify(res.question)), b = JSON.parse(JSON.stringify(q));
      delete b.needsAnswer;
      if (!isDeepStrictEqual(a, b)) errors.push(where + ': changes when cleaned\n  ' + JSON.stringify(b) + '\n  ' + JSON.stringify(a));
      const view = WQT.publicQuestion(q, { seed: id });
      if (view.answers || view.correctIndex !== undefined) errors.push(where + ': student view leaks the answer');
    });
    stats.points += points;
    if (points !== quiz.totalPoints) errors.push(id + ': points ' + points + ' != totalPoints ' + quiz.totalPoints);
    if ((quiz.questions || []).length !== quiz.questionCount) errors.push(id + ': question count mismatch');
    if ((quiz.questions || []).filter(q => q.needsAnswer).length !== quiz.needsAnswerCount) errors.push(id + ': needsAnswerCount mismatch');
  });
  return { errors, stats };
}
module.exports = { validate };
if (require.main === module) {
  const data = JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), 'utf8'));
  const { errors, stats } = validate(data);
  console.log(JSON.stringify(stats));
  errors.slice(0, 40).forEach(e => console.log('ERROR', e));
  process.exit(errors.length ? 1 : 0);
}
