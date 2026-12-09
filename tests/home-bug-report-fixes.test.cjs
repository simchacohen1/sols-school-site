'use strict';
// Bug reports Dec 7-8 (home page). Source checks so a later edit cannot silently undo these.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const home = read('index.html');
const grades = read('grade-alerts.js');

test('wrong name or passcode (401) always shows the plain message', () => {
  assert.match(home, /const WRONG_SIGNIN_MESSAGE="Name or passcode is wrong\. Ask your teacher\.";/);
  const block = /if\(!r\.ok\)\{[\s\S]*?setLoginMsg\(message\);/.exec(home.slice(home.indexOf('async function studentSignIn')))[0];
  assert.match(block, /if\(r\.status===401\)\{[\s\S]*?message=WRONG_SIGNIN_MESSAGE;/);
  assert.match(block, /Please stop guessing/, 'the too-many-tries message must still win after 5 wrong tries');
});

test('tapping a closed tile says why, inside the tile', () => {
  assert.match(home, /const CLOSED_TILE_MESSAGE="Your teacher has closed this for now";/);
  const click = /gameCards\.forEach\(card=>card\.addEventListener\("click"[\s\S]*?\}\)\);/.exec(home)[0];
  assert.match(click, /activity-closed/);
  assert.match(click, /tellClosedTile\(card\)/);
  assert.match(home, /function tellClosedTile\(card\)[\s\S]*?setTimeout\(\(\)=>\{note\.remove\(\);\},4000\)/, 'the note goes away by itself');
  assert.match(home, /\.activity-closed-note\{display:block/, 'in the tile flow, never floating over anything');
});

test('the Rashi grades call only happens for a class that has a usable Rashi tile (no pointless 403)', () => {
  assert.doesNotMatch(grades, /Promise\.all\(\[postukItems\(\)[\s\S]{0,200}rashiItems\(\)/, 'rashiItems must not be called unconditionally');
  const calls = grades.split('rashiItems().catch').length - 1;
  assert.equal(calls, 1, 'exactly one call, inside addRashi');
  assert.match(grades, /async function addRashi\(\) \{\s*if \(!tileUsable\('rashi'\)\) \{ state\.rashiSkipped = true; return; \}/);
  assert.match(grades, /if \(state\.rashiSkipped\) await addRashi\(\)/, 'tiles that open later still get their grades');
});
