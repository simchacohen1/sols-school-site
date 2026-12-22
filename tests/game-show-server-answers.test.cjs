'use strict';
// Boys cannot write the live game (database rules), so answers and helpers are saved by the server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { answerChoice, chooseHelper, recordBuzz, settleBuzz } = require('../backend/functions/game-show-student-questions-core.cjs');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const tap = choice => ({ choice, qIndex: 0, roundToken: 'r1' });
const solo = extra => ({ roundActive: true, multipleChoice: true, qIndex: 0, roundToken: 'r1', buzzedBy: 'Ari', scores: { Ari: 0, Benny: 0, Chaim: 0 }, ...extra });
const team = extra => solo({ teamMode: true, contestants: { A: 'Ari', B: 'Benny' }, teamScores: { A: 0, B: 0 }, ...extra }); // A = Ari + Chaim, B = Benny

test('a right answer gives 10 points and shows the answer; a wrong one takes 5', () => {
  const right = answerChoice(solo(), 'Ari', tap(1), 1, 100);
  assert.equal(right.scores.Ari, 10);
  assert.equal(right.answerState.outcome, 'correct');
  assert.equal(right.revealed, true);
  const wrong = answerChoice(solo(), 'Ari', tap(0), 1, 100);
  assert.equal(wrong.scores.Ari, -5);
  assert.equal(wrong.revealed, true);
  assert.equal(answerChoice(right, 'Ari', tap(1), 1, 101), undefined, 'one answer only');
});

test('only the boy whose turn it is can answer, and only this round', () => {
  assert.equal(answerChoice(solo(), 'Benny', tap(1), 1, 1), undefined);
  assert.equal(answerChoice(solo({ buzzedBy: null }), 'Ari', tap(1), 1, 1), undefined);
  assert.equal(answerChoice(solo({ narrationLocked: true }), 'Ari', tap(1), 1, 1), undefined);
  assert.equal(answerChoice(solo({ roundActive: false }), 'Ari', tap(1), 1, 1), undefined);
  assert.equal(answerChoice(solo({ multipleChoice: false }), 'Ari', tap(1), 1, 1), undefined);
  assert.equal(answerChoice(solo({ qIndex: 1 }), 'Ari', tap(1), 1, 1), undefined);
  assert.equal(answerChoice(solo({ roundToken: 'r2' }), 'Ari', tap(1), 1, 1), undefined);
});

test('a team miss opens one steal; the other team buzzes and scores', () => {
  const g = answerChoice(team(), 'Ari', tap(0), 1, 100);
  assert.equal(g.teamScores.A, -5);
  assert.equal(g.stealTeam, 'B');
  assert.equal(g.buzzedBy, null);
  assert.equal(g.answerState, null);
  assert.equal(g.lastAnswerState.outcome, 'incorrect');
  assert.equal(answerChoice(g, 'Ari', tap(1), 1, 101), undefined);
  assert.equal(recordBuzz(g, 'Ari', 101, 101), undefined);
  settleBuzz(recordBuzz(g, 'Benny', 102, 102));
  assert.equal(g.buzzedBy, 'Benny');
  answerChoice(g, 'Benny', tap(1), 1, 103);
  assert.equal(g.teamScores.B, 10);
  assert.equal(g.stealTeam, null);
  assert.equal(g.revealed, true);
});

test('a missed steal ends the round, it does not open another', () => {
  const g = answerChoice(team({ buzzedBy: 'Benny', stealTeam: 'B', stealUsed: true }), 'Benny', tap(0), 1, 100);
  assert.equal(g.answerState.outcome, 'incorrect');
  assert.equal(g.revealed, true);
  assert.equal(g.stealTeam, null);
});

test('helper: only the boy who buzzed picks, once, and only his own teammate; then only the helper answers', () => {
  const pick = (helper, who = 'Ari', extra) => chooseHelper(team(extra), who, { helper, qIndex: 0, roundToken: 'r1' });
  assert.equal(pick('Benny'), undefined, 'other team');
  assert.equal(pick('Ari'), undefined, 'himself');
  assert.equal(pick('Nobody'), undefined);
  assert.equal(pick('Ari', 'Chaim'), undefined, 'he did not buzz');
  assert.equal(pick('Chaim', 'Ari', { teamMode: false }), undefined);
  const g = pick('Chaim');
  assert.equal(g.helperName, 'Chaim');
  assert.equal(answerChoice(g, 'Ari', tap(1), 1, 1), undefined);
  assert.equal(answerChoice(g, 'Chaim', tap(1), 1, 1).teamScores.A, 10);
});

test('the boys\' page never writes the game or reads the answer key itself', () => {
  const file = read('game-show/team-modes.js');
  const boys = file.slice(file.indexOf('area.id="answerChoiceArea"'));
  assert.doesNotMatch(boys, /\.transaction\(|correctIndex/);
  assert.match(boys, /sendTurn\(\{action:"answer",choice:index\}\)/);
  assert.match(boys, /sendTurn\(\{action:"helper",helper\}\)/);
});
