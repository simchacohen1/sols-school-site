'use strict';
// Weekly Quiz teacher dashboard: every tab count (Given, School Library) must be right on first load,
// without clicking a tab. Source-wiring checks, no browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher.html'), 'utf8');
const start = html.indexOf('function attachQuizListeners()');
const end = html.indexOf('// ---------- Built-in generator', start);
const attach = html.slice(start, end);

test('attachQuizListeners was found', () => { assert.ok(start > 0 && end > start); });

test('the School Library is loaded when the listeners start, not only when its tab is clicked', () => {
  assert.match(attach, /WQLibrary\.ensure\(\)/);
});

test('the quiz tabs are redrawn when launches arrive (Given count)', () => {
  const launches = attach.slice(attach.indexOf("QROOT+'/launches'"));
  assert.match(launches.slice(0, launches.indexOf("settings/activeLaunchByClass")), /renderQuizList\(\)/);
});

test('the library refreshes the tab counts when it finishes loading', () => {
  const lib = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'school-library.js'), 'utf8');
  assert.match(lib, /function refreshTabs\(\)\s*\{\s*if \(typeof renderQuizList === 'function'\) renderQuizList\(\)/);
  assert.match(lib, /\.then\(function \(\) \{ loading = null; refreshTabs\(\)/);
});
