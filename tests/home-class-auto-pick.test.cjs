'use strict';
// Home page: no class dropdown. The lock check publishes the class in session; the home page moves a multi-class boy
// into it and shows only a small "Change class" link. Source-level checks (the browser behaviour is in e2e-staging).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const norm = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const home = norm('index.html'), lock = norm('student-lock.js');

test('the class dropdown is gone from the home page', () => {
  assert.doesNotMatch(home, /activeStudentClass/);
  assert.match(home, /id="changeClassLink"/);
});
test('the control is hidden unless the boy has two or more classes', () => {
  assert.match(home, /wrap\.classList\.toggle\("hidden",studentClassChoices\.length<2\|\|!!meets\)/);
});
test('the lock check publishes the current class and the home page follows it', () => {
  assert.match(lock, /window\.B3CurrentClassId = nowClass/);
  assert.match(lock, /new Event\('b3:current-class'\)/);
  assert.match(home, /addEventListener\("b3:current-class"/);
  assert.match(home, /studentClassChoices\.some\(c=>c\.id===now\)/);
});
test('a class he picks by hand is kept until the class in session changes (but never against a class of his that is meeting now)', () => {
  assert.match(home, /manualClassPick=true/);
  assert.match(home, /if\(!manualClassPick\|\|meets\)autoPickCurrentClass\(\)/);
  assert.match(home, /"b3:current-class",\(\)=>\{manualClassPick=false;/);
});
test('Switch student is untouched', () => {
  assert.match(home, /id="switchStudentBtn"[^>]*>Switch student</);
});
