'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'shorashim', 'app.js'), 'utf8');
const hardened = JSON.parse(fs.readFileSync(path.join(root, 'firebase-rules.hardened.json'), 'utf8')).rules;

// Under the hardened rules a boy may read only his own row of the shared match leaderboard, so the page must read the
// class leaderboard (classes/<classId>/leaderboards), which classmates may read, for every class including et and wt.
test('the student match leaderboard is read from the class path, never the whole shared node', () => {
  assert.match(app, /function matchBoardRoot\(\)/);
  const start = app.slice(app.indexOf('function startMatchLeaderboard'), app.indexOf('function startMatchLeaderboard') + 1400);
  assert.match(start, /cloudDb\.ref\(`\$\{matchBoardRoot\(\)\}\/leaderboards\/match\/\$\{key\}`\)/);
  assert.ok(!/cloudDb\.ref\(`\$\{CLOUD_ROOT\}\/leaderboards\/match\/\$\{key\}`\)/.test(start), 'no read of the whole shared pair node');
});

test('a new best is saved to the class path as well as the old shared path (teacher pages still read that)', () => {
  const save = app.slice(app.indexOf('function saveMatchBest'), app.indexOf('function saveMatchBest') + 1200);
  assert.match(save, /\$\{CLOUD_ROOT\}\/leaderboards\/match\/\$\{k\}\/\$\{cloudStudentId\}/);
  assert.match(save, /\$\{matchBoardRoot\(\)\}\/leaderboards\/match\/\$\{k\}\/\$\{cloudStudentId\}/);
});

test('hardened rules: classmates read their class leaderboard and write only their own row; other classes cannot', () => {
  const lb = hardened.posukPractice.shorashimLearning.classes.$classId.leaderboards;
  assert.match(lb['.read'], /auth\.token\.b3ClassId == \$classId/);
  // The page writes leaderboards/match/<pair count>/<boy>: three levels (one fewer refused every save after the 2026-12-10 switch).
  assert.equal(lb.$leaderboard.$studentId, undefined);
  assert.match(lb.$leaderboard.$pairCount.$studentId['.write'], /b3StudentId == \$studentId && auth\.token\.b3ClassId == \$classId/);
  const shared = hardened.posukPractice.shorashimLearning.leaderboards.match.$pairCount;
  assert.equal(shared['.read'], undefined, 'the whole shared pair node stays closed to students');
});
