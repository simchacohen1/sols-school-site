'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const teamSource = fs.readFileSync(path.join(root, 'game-show/team-modes.js'), 'utf8');
const teacherSource = fs.readFileSync(path.join(root, 'game-show/teacher.html'), 'utf8');

function loadTeamLogic() {
  const window = {};
  const context = {
    window,
    location: { pathname: '/teacher.html' },
    document: {
      querySelector: selector => selector === '#tabSetup .setup-grid' ? { querySelectorAll: () => [] } : null,
      createElement: () => ({
        style: {}, setAttribute() {}, appendChild() {}, replaceChildren() {}, hidden: false
      }),
      head: { appendChild() {} },
      getElementById: () => null
    },
    gameRef: { on: () => {} }
  };
  vm.runInNewContext(teamSource, context, { filename: 'team-modes.js' });
  return window.GameShowTeamModeLogic;
}

test('two simulated students are assigned to opposite teams and can both compete', () => {
  const logic = loadTeamLogic();
  const data = { scores: { 'Student One': 0, 'Student Two': 0 } };
  const teams = JSON.parse(JSON.stringify(logic.teamsFor(data)));
  assert.deepEqual(teams, { A: ['Student One'], B: ['Student Two'] });
  assert.deepEqual(JSON.parse(JSON.stringify(logic.contestantsFor(data, 0))), {
    A: 'Student One', B: 'Student Two'
  });
});

test('balanced teams rotate every student through a turn before repeating', () => {
  const logic = loadTeamLogic();
  const data = { scores: Object.fromEntries(['Ari', 'Benny', 'Chaim', 'Dovid', 'Eli', 'Feivel'].map(name => [name, 0])) };
  const teams = JSON.parse(JSON.stringify(logic.teamsFor(data)));
  assert.equal(Math.abs(teams.A.length - teams.B.length), 0);
  const rounds = Array.from({ length: 3 }, (_, i) => logic.contestantsFor(data, i));
  const seen = rounds.flatMap(round => [round.A, round.B]);
  assert.equal(new Set(seen).size, 6);
  assert.deepEqual(JSON.parse(JSON.stringify(logic.contestantsFor(data, 3))), {
    A: rounds[0].A, B: rounds[0].B
  });
});

test('answer eligibility handles all four game modes and blocks non-selected students', () => {
  const canAnswer = loadTeamLogic().canAnswerChoice;
  assert.equal(canAnswer({ roundActive: true, teamMode: false, multipleChoice: false, buzzedBy: 'Ari' }, 'Ari'), false);
  assert.equal(canAnswer({ roundActive: true, teamMode: false, multipleChoice: true, buzzedBy: 'Ari' }, 'Ari'), true);
  assert.equal(canAnswer({ roundActive: true, teamMode: false, multipleChoice: true, buzzedBy: 'Ari' }, 'Benny'), false);
  assert.equal(canAnswer({ roundActive: true, teamMode: true, multipleChoice: false, buzzedBy: 'Ari' }, 'Ari'), false);
  assert.equal(canAnswer({ roundActive: true, teamMode: true, multipleChoice: true, buzzedBy: 'Ari' }, 'Ari'), true);
  assert.equal(canAnswer({ roundActive: true, teamMode: true, multipleChoice: true, buzzedBy: 'Ari', helperName: 'Chaim' }, 'Chaim'), true);
  assert.equal(canAnswer({ roundActive: true, teamMode: true, multipleChoice: true, buzzedBy: 'Ari', helperName: 'Chaim' }, 'Ari'), false);
  assert.equal(canAnswer({ roundActive: false, teamMode: false, multipleChoice: true, buzzedBy: 'Ari' }, 'Ari'), false);
});

test('Team Mode and Multiple Choice are separately persisted switches', () => {
  assert.match(teamSource, /id="teamModeToggle"/);
  assert.match(teamSource, /id="multipleChoiceToggle"/);
  assert.match(teamSource, /teamMode:\s*document\.getElementById\("teamModeToggle"\)\.checked/);
  assert.match(teamSource, /multipleChoice:\s*document\.getElementById\("multipleChoiceToggle"\)\.checked/);
});


test('teacher announces four stable colors in order without revealing the answer key', () => {
  const logic = loadTeamLogic();
  const palette = Array.from(logic.choiceColors, c => c.label);
  assert.deepEqual(palette, ['Red', 'Blue', 'Green', 'Yellow']);
  const spoken = logic.spokenQuestion({
    q: 'Who came to the tent?',
    ans: 'Do not say this secret answer',
    correctIndex: 2,
    choices: ['Avrohom', 'Lot', 'Three malochim', 'Eliezer']
  });
  assert.match(spoken, /Question: Who came to the tent/);
  assert.doesNotMatch(spoken, /Avrohom|Red/, 'the question is read without its choices');
  const choices = logic.spokenChoices({ choices: ['Avrohom', 'Lot', 'Three malochim', 'Eliezer'], correctIndex: 2 });
  assert.match(choices, /Red: Avrohom.*Blue: Lot.*Green: Three malochim.*Yellow: Eliezer/);
  assert.doesNotMatch(spoken + choices, /Do not say this secret answer|correct|right answer/i);
});

test('narration lock blocks selections until teacher explicitly opens buzzer', () => {
  const { canAnswerChoice } = loadTeamLogic();
  const locked = {
    teamMode: false, multipleChoice: true, roundActive: true,
    buzzedBy: 'Ari', narrationLocked: true, scores: { Ari: 0 }
  };
  assert.equal(canAnswerChoice(locked, 'Ari'), false);
  const open = { ...locked, narrationLocked: false };
  assert.equal(canAnswerChoice(open, 'Ari'), true);
});

test('teacher mode includes optional speaking and per-round narration lock', () => {
  assert.match(teamSource, /id="readChoicesToggle"/);
  assert.match(teamSource, /narrationLocked:narrate/);
  assert.match(teamSource, /window\.startGameShow=function/);
  assert.match(teamSource, /window\.goToQuestion=function/);
  assert.match(teamSource, /current\.roundToken !== token/);
  assert.match(teamSource, /Stop reading and open buzzers/);
});

test('question-generator uses category-matched distractors and shows no duplicate loader', () => {
  const generator = fs.readFileSync(path.join(root, 'game-show/question-generator-grade3-v4.js'), 'utf8');
  const player = fs.readFileSync(path.join(root, 'game-show/player.html'), 'utf8');
  assert.match(generator, /function plausibleOptions\(/);
  assert.match(generator, /choiceKind\(other\.q, other\.answer\) !== kind/);
  assert.match(generator, /return rows\.length === 4 \? rows : \[\]/);
  assert.match(generator, /correctIndex: shuffledOptions\.findIndex\(row => row\.correct\)/);
  assert.equal((teacherSource.match(/src="question-generator-grade3-v4\.js/g) || []).length, 1);
  assert.match(player, /lastData\.narrationLocked \|\| serverNow\(\) < \(lastData\.buzzUnlockAt/);
  assert.match(player, /fetch\(GAME_SHOW_ACTION_URL/);
  const studentActions = fs.readFileSync(path.join(root, 'backend/functions/game-show-student-questions.js'), 'utf8');
  assert.match(studentActions, /recordBuzz\(current,name,req\.body\.pressedAt,now\)/);
  const studentActionCore = fs.readFileSync(path.join(root, 'backend/functions/game-show-student-questions-core.cjs'), 'utf8');
  assert.match(studentActionCore, /current\.narrationLocked!==true/);
});

test('choices open only after a buzz, and stay open for a steal', () => {
  const { choicesOpen } = loadTeamLogic();
  const round = { roundActive: true, multipleChoice: true };
  assert.equal(choicesOpen(round), false);
  assert.equal(choicesOpen({ ...round, buzzedBy: 'Ari' }), true);
  assert.equal(choicesOpen({ ...round, teamMode: true, stealTeam: 'B' }), true);
  assert.equal(choicesOpen({ ...round, multipleChoice: false, buzzedBy: 'Ari' }), false);
  assert.equal(choicesOpen({ ...round, roundActive: false, buzzedBy: 'Ari' }), false);
  assert.equal((teamSource.match(/choicesOpen\(data\)/g) || []).length >= 3, true, 'teacher board, boys and reader all use it');
});

/* Owner 2026-12-23: boys did not know whose turn it was, some thought the buzzer was missing, and a right answer gave 15. */
test('every boy is told his team, who is up, and when his own turn comes', () => {
  const L = loadTeamLogic(), names = ['Ari', 'Benny', 'Chaim', 'Dovid', 'Eli', 'Feivel'];
  const base = { teamMode: true, roundActive: true, teamRoundCount: 1, scores: Object.fromEntries(names.map(n => [n, 0])), contestants: { A: 'Ari', B: 'Benny' } };
  const say = (n, more) => JSON.parse(JSON.stringify(L.turnInfo({ ...base, ...more }, n)));
  assert.deepEqual(say('Ari'), { team: 'A', up: true, line: 'Your turn! You are on Team A. You play against Benny.', why: '' });
  assert.deepEqual(say('Chaim'), { team: 'A', up: false, line: 'You are on Team A. This round: Ari (Team A) vs Benny (Team B).', why: 'Only Ari and Benny can buzz now. You are next!' });
  assert.match(say('Feivel').why, /Your turn is in 2 rounds\./);
  assert.match(say('Ari', { stealTeam: 'B' }).why, /Only Benny can buzz now/); assert.equal(say('Benny', { stealTeam: 'B' }).up, true);
  assert.match(say('Eli', { roundActive: false }).line, /Team A\. Waiting for the next question/);
  assert.equal(L.turnInfo({ ...base, teamMode: false }, 'Ari'), null);
  for (const n of names) for (const more of [{}, { stealTeam: 'A' }, { stealTeam: 'B' }]) { const i = say(n, more); assert.ok(i.up || i.why, n + ' cannot buzz and is told why'); }
});
test('the waiting boy really is up in the round he was told', () => {
  const L = loadTeamLogic(), names = ['Ari', 'Benny', 'Chaim', 'Dovid', 'Eli'], scores = Object.fromEntries(names.map(n => [n, 0]));
  for (let round = 0; round < 12; round++) { const c = L.contestantsFor({ scores }, round), data = { teamMode: true, roundActive: true, scores, contestants: c, teamRoundCount: round + 1 };
    for (const n of names) { const i = L.turnInfo(data, n); if (i.up) continue; const k = /next!/.test(i.why) ? 1 : Number((/in (\d+) rounds/.exec(i.why) || [])[1]); assert.ok(k >= 1, n + ': ' + i.why); const then = L.contestantsFor({ scores }, round + k); assert.ok(then.A === n || then.B === n, n + ' round ' + round); } }
});
test('an answer the server scored is never scored again without asking the teacher', () => {
  const L = loadTeamLogic(), mc = { teamMode: true, multipleChoice: true };
  assert.equal(L.alreadyScored({ ...mc, answerState: { outcome: 'correct' } }), true); assert.equal(L.alreadyScored({ ...mc, lastAnswerState: { outcome: 'incorrect' } }), true);
  assert.equal(L.alreadyScored(mc), false); assert.equal(L.alreadyScored({ teamMode: true, answerState: {} }), false);
  assert.match(teamSource, /if\(alreadyScored\(data\)&&!confirm\(/);
});
