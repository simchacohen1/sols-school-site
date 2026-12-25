'use strict';
// Stability check 2026-12-09: pages showed two or three back links, and the weekly-marks banner showed inside Admin panels.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Word Bank teacher: the shared Back button is the only back link (no second one in the header)', () => {
  const h = read('word-bank/teacher.html');
  assert.match(h, /back-nav\.js/);
  assert.doesNotMatch(h, /<header><a href="\.\.\/teacher-home\.html">/);
});
test('the fallback "Fun Torah Tools" button is dropped once the page shows its own Teacher Home / home link', () => {
  const s = read('site-settings.js');
  assert.match(s, /u\.pathname !== home\.pathname \+ "teacher-home\.html"/, 'a link to Teacher Home counts as the page\'s own back link');
  assert.match(s, /a\.id === "b3BackHome"\) return false/, 'the fallback never counts itself');
  assert.match(s, /\[1500, 4000, 9000\]\.forEach\(function \(ms\)[^\n]*pageHasHomeLink\(\)\) row\.remove\(\)/, 'removed when the page\'s own link appears later (after sign-in)');
});
test('Chazara student page: one "Fun Torah Tools" link, not a second inside the sign-in panel', () => {
  const h = read('chazara/index.html');
  assert.equal((h.match(/← Fun Torah Tools/g) || []).length, 0, 'the shared Back and Home pair is the only way back');
});
test('Class Pointer dashboard menu no longer repeats Class Activities (the Teacher Tools card has it)', () => {
  assert.doesNotMatch(read('class-pointer-prototype/teacher-dashboard.js'), /menuItem\('Class Activities'/);
});
test('weekly-marks banner never shows inside an Admin panel (index.html?adminPage=1 or any frame)', () => {
  const s = read('owner-weekly-reminder.js');
  assert.match(s, /adminPage=1/);
  assert.match(s, /window\.self !== window\.top\) return;/);
  assert.ok(s.indexOf('adminPage=1') < s.indexOf("var today = nyDate()"), 'checked before anything is built');
  assert.match(read('admin.html'), /src="index\.html\?adminPage=1"/);
});
