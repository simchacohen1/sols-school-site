'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'weekly-quiz', 'teacher.html'), 'utf8');

// /b3Games/workspaces is readable only when signed in (live since the 2026-12-08 rules deploy), so a
// listener started before sign-in is refused and never retried: the roster and Results stayed empty.
test('Quiz Center starts its class listener only after the teacher is verified', () => {
  const start = html.indexOf('function startClassListener()');
  assert.ok(start > 0, 'listener is wrapped in a function');
  const body = html.slice(start, html.indexOf('const lockError=', start));
  assert.match(body, /classes\/'\+WQ_CLASS\)\.on\('value'/);
  const outside = html.slice(0, start) + html.slice(start + body.length);
  assert.doesNotMatch(outside, /db\.ref\('b3Games\/workspaces\/b3-2026\/classes\/'\+WQ_CLASS\)\.on\(/, 'no listener outside the function');
  const auth = html.slice(html.indexOf('onAuthStateChanged(async'));
  assert.ok(auth.indexOf('startClassListener();') > auth.indexOf("toolGrants['weekly-quiz']"), 'called after the access checks');
});
