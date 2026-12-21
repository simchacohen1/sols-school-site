'use strict';
// Bug reports Dec 14-17 (B3, boys' home page): the 👋 reminder bubble floated above its tile and covered the tile or the
// place heading above it ("Chumash Cheder", the Mishnayos tiles). Source checks so a later edit cannot put it back.
// The real-screen check is e2e-staging/home-island-overlap.spec.ts (1366x768 and 1920x1080).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const home = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');

test('the reminder is never positioned over the page', () => {
  const rule = /\n  \.student-nudge\{([\s\S]*?)\n  \}/.exec(home);
  assert.ok(rule, '.student-nudge rule found');
  assert.doesNotMatch(rule[1], /position:\s*(absolute|fixed)/, 'it takes part in the heading row layout');
  assert.doesNotMatch(home, /\.student-nudge::after/, 'no arrow sticking out of it');
});

test('the reminder goes into its place heading row, and its tile gets the glow ring', () => {
  const show = /const showNext=\(\)=>\{[\s\S]*?showNext\(\);/.exec(home)[0];
  assert.match(show, /closest\("\.game-group"\)\?\.querySelector\("\.game-group-head"\)/);
  assert.match(show, /head\.appendChild\(bubble\)/);
  assert.doesNotMatch(show, /game\.element\.appendChild\(bubble\)/, 'never inside or over a tile');
  assert.match(show, /classList\.add\("nudge-target"\)/);
  assert.match(home, /\.game-card\.nudge-target\{outline:3px solid #93c5fd;outline-offset:3px/);
});

test('every place that removes the reminder also removes the glow ring', () => {
  assert.match(home, /function clearStudentNudges\(\)\{[\s\S]*?\.student-nudge[\s\S]*?nudge-target[\s\S]*?\}/);
  const raw = home.match(/querySelectorAll\("\.student-nudge"\)\.forEach\(n=>n\.remove\(\)\)/g) || [];
  assert.equal(raw.length, 1, 'only clearStudentNudges removes reminders directly');
});
