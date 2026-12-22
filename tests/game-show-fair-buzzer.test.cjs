'use strict';
// The Game Show buzzer goes to the boy who PRESSED first, not to the fastest internet connection.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { creditedPressTime, recordBuzz, settleBuzz, BUZZ_WINDOW_MS } = require('../backend/functions/game-show-student-questions-core.cjs');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const T = 1_000_000;
const round = extra => ({ roundActive: true, buzzUnlockAt: T, buzzOpenAt: T, qIndex: 0, scores: { Ari: 0, Benny: 0, Chaim: 0, Dovid: 0 }, ...extra });

test('the earlier press wins although it arrives later', () => {
  const g = round();
  assert.ok(recordBuzz(g, 'Ari', T + 500, T + 530));    // fast internet
  assert.equal(g.buzzedBy, undefined, 'nobody wins before the window ends');
  assert.ok(recordBuzz(g, 'Benny', T + 400, T + 780));  // slow internet, pressed first
  assert.equal(settleBuzz(g).buzzedBy, 'Benny');
  assert.equal(g.selectedPlayer, 'Benny');
  assert.equal(g.answeredPlayers.Benny, true);
  assert.equal(g.buzzWindow, null);
  assert.equal(settleBuzz(g), undefined, 'settled once only');
  assert.equal(recordBuzz(g, 'Chaim', T + 100, T + 900), undefined, 'too late once there is a winner');
  assert.equal(BUZZ_WINDOW_MS, 300);
});

test('press times before the buzzer opened, in the future, or not a time are refused', () => {
  const now = T + 1000;
  assert.equal(recordBuzz(round(), 'Ari', T - 1, now), undefined);
  assert.equal(recordBuzz(round(), 'Ari', now + 5000, now), undefined);
  for (const bad of ['1000500', NaN, Infinity, {}, true]) assert.equal(creditedPressTime(round(), bad, now), null);
  assert.equal(creditedPressTime(round(), now + 40, now), now, 'a clock a hair ahead gets no advantage');
  assert.equal(creditedPressTime(round(), undefined, now), now, 'a page loaded before this change still works');
});

test('a made-up old press time is credited as at most two seconds old', () => {
  assert.equal(creditedPressTime(round(), T, T + 60000), T + 58000);
});

test('pressing again cannot change the first press', () => {
  const g = round();
  recordBuzz(g, 'Ari', T + 500, T + 520);
  recordBuzz(g, 'Ari', T + 1, T + 540);
  assert.equal(g.buzzWindow.presses.Ari, T + 500);
});

test('read-aloud lock and countdown still refuse a buzz', () => {
  assert.equal(recordBuzz(round({ narrationLocked: true }), 'Ari', T + 5, T + 10), undefined);
  assert.equal(recordBuzz(round({ buzzUnlockAt: T + 100 }), 'Ari', T + 5, T + 10), undefined);
});

test('team rules: only this round\'s contestants, and only the stealing team on a steal', () => {
  const team = extra => round({ teamMode: true, revealDelayOn: true, contestants: { A: 'Ari', B: 'Benny' }, helperName: 'Chaim', ...extra });
  assert.equal(recordBuzz(team(), 'Chaim', T + 5, T + 10), undefined);
  assert.equal(recordBuzz(team({ stealTeam: 'B' }), 'Ari', T + 5, T + 10), undefined);
  const g = team({ stealTeam: 'B' });
  assert.ok(recordBuzz(g, 'Benny', T + 5, T + 10));
  assert.equal(g.buzzPool, undefined, 'team buzzes never go to the random pool');
  assert.equal(settleBuzz(g).buzzedBy, 'Benny');
  assert.equal(g.helperName, null);
});

test('a window left from an earlier question never decides the next one', () => {
  const g = round({ roundToken: 'one' });
  recordBuzz(g, 'Ari', T + 1, T + 10);
  g.roundToken = 'two';
  assert.equal(settleBuzz(g), undefined);
  recordBuzz(g, 'Benny', T + 50, T + 60);
  assert.deepEqual(Object.keys(g.buzzWindow.presses), ['Benny']);
});

test('pool mode keeps press times, so the teacher screen picks by press time too', () => {
  const g = round({ revealDelayOn: true });
  recordBuzz(g, 'Ari', T + 500, T + 530);
  recordBuzz(g, 'Benny', T + 400, T + 780);
  assert.deepEqual(g.buzzPool, { Ari: T + 500, Benny: T + 400 });
  assert.match(read('game-show/teacher.html'), /poolFirstSeenAt \+ MIN_COLLECT_MS - Date\.now\(\)/);
});

test('the boy\'s page takes the press time first and sends it; staging runs the same rules', () => {
  const player = read('game-show/player.html');
  assert.match(player, /function buzzIn\(\) \{\s*const pressedAt = serverNow\(\);/);
  assert.match(player, /action:'buzz',pressedAt/);
  assert.equal(read('backend/functions/game-show-student-questions-core.cjs'), read('backend/functions-staging/game-show-student-questions-core.cjs'));
});

test('both Game Show pages reuse Firebase when a shared script already started it', () => {
  // Starting it twice with different settings throws and leaves the page blank.
  for (const f of ['teacher', 'player']) {
    const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'game-show', f + '.html'), 'utf8');
    assert.match(html, /if \(!firebase\.apps\.length\) firebase\.initializeApp\(firebaseConfig\);/);
  }
});

test('the teacher screen shows a picked winner only after the server has it', () => {
  // Shown sooner, its own selectedPlayer write cancelled the pick and the winner flashed twice.
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'game-show', 'teacher.html'), 'utf8');
  const pick = html.slice(html.indexOf('function pickRandomWinner'), html.indexOf('let currentSelectedPlayer'));
  assert.match(pick, /pickRandomWinner\(qIndexAtSchedule\), 400\);[\s\S]*\}, false\);/);
});
