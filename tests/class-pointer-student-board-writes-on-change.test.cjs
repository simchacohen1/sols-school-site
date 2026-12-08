'use strict';
// While a student draws, the board redraws every frame and calls ui(). Its page writes must happen only when a value
// changed, and the teacher grid's 700 ms housekeeping must skip hidden tabs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('class-pointer-prototype/student-boards.js', 'utf8');

test('ui() writes through change-only helpers, not straight assignments', () => {
  const body = src.slice(src.indexOf('function ui(){'), src.indexOf('const redraw=scheduler('));
  assert.match(src, /const setText=\(node,text\)=>\{if\(node\.textContent!==text\)node\.textContent=text\};/);
  assert.match(src, /const setHidden=\(node,hidden\)=>\{if\(node\.hidden!==hidden\)node\.hidden=hidden\};/);
  assert.doesNotMatch(body, /\.textContent=/, 'ui() assigns text directly again');
  assert.doesNotMatch(body, /\.hidden=/, 'ui() assigns hidden directly again');
  assert.doesNotMatch(body, /classList\.toggle/, 'ui() toggles a class unconditionally again');
});

test('fit() leaves the board size alone when it did not change', () => {
  assert.match(src, /if\(surface\.style\.width!==width\)surface\.style\.width=width;/);
  assert.match(src, /if\(surface\.style\.height!==height\)surface\.style\.height=height;/);
});

test('the 700 ms housekeeping skips hidden tabs and writes only on change', () => {
  // syncQuality() runs first on purpose: a hidden tab must still tell the students to pause their pictures.
  assert.match(src, /const housekeeping=\(\)=>\{\s*(?:syncQuality\(\);\s*)?(?:followTabs\(\);\s*)?if\(document\.hidden\)return;/);
  assert.match(src, /if\(toggle\.disabled!==off\)toggle\.disabled=off/);
  assert.match(src, /setInterval\(housekeeping,700\);/);
  assert.match(src, /document\.addEventListener\('visibilitychange',housekeeping\);/);
});
