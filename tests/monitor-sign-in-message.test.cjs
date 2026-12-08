'use strict';
// Regression: the live-site monitor must explain a test-student sign-in failure in plain words
// (a student with no active class is a data problem on the test account, not broken sign-in).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');

test('no active class: explained as a test-account problem with the fix, real students not affected', async () => {
  const { explainSignInMessage } = await import('../e2e-monitor/sign-in-message.ts');
  const why = explainSignInMessage('Choose an active class and sign in again.');
  assert.match(why, /NO ACTIVE CLASS/);
  assert.match(why, /Real students are not affected/);
  assert.match(why, /Owner Admin > Schools/);
  assert.match(why, /Monitor Testbot/);
  assert.match(explainSignInMessage('This student is not active in the selected class.'), /NO ACTIVE CLASS/);
});

test('wrong name or passcode is explained separately and never echoes a passcode', async () => {
  const { explainSignInMessage } = await import('../e2e-monitor/sign-in-message.ts');
  const why = explainSignInMessage('Check your name and passcode.');
  assert.match(why, /FTT_TEST_STUDENT_PASSCODE/);
  assert.doesNotMatch(why, /\b\d{4,}\b/);
});

test('unknown messages and empty text are left alone (the normal failure still shows)', async () => {
  const { explainSignInMessage } = await import('../e2e-monitor/sign-in-message.ts');
  assert.equal(explainSignInMessage('Something else went wrong'), null);
  assert.equal(explainSignInMessage(''), null);
  assert.equal(explainSignInMessage(undefined), null);
});

test('the monitor uses it, and only reads the visible message (no passcode, no writes)', () => {
  const spec = fs.readFileSync(path.join(ROOT, 'e2e-monitor/test-student.spec.ts'), 'utf8');
  assert.match(spec, /import \{ explainSignInMessage \} from '\.\/sign-in-message'/);
  assert.match(spec, /textContent\(\)/);
  assert.match(spec, /throw new Error\(reason\)/);
  // The explanation is built only after the passcode box is emptied.
  assert.ok(spec.indexOf('await wipePasscodeBox(page);\n  // If the tool map') >= 0 || spec.indexOf('await wipePasscodeBox(page);\r\n  // If the tool map') >= 0);
  const doc = fs.readFileSync(path.join(ROOT, 'docs/SITE-MONITOR.md'), 'utf8');
  assert.match(doc, /Choose an active class and sign in again/);
});
