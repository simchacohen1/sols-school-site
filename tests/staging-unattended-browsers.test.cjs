const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
// Regression (2026-12-09): "Staging checks" failed 34 checks on every PR. playwright.staging.config.ts gained firefox and
// webkit projects, but this workflow installs only Chromium and ran every project, so each Firefox/WebKit test failed
// with "Executable doesn't exist". Every playwright run in the workflow must be pinned to the browser it installs.
test('unattended staging workflow runs only the browser it installs', () => {
  const wf = fs.readFileSync(path.join(root, '.github/workflows/staging-unattended.yml'), 'utf8');
  const installs = [...wf.matchAll(/playwright install[^\n]*/g)].map(m => m[0]);
  assert.ok(installs.length >= 1);
  assert.ok(installs.every(l => /\bchromium\b/.test(l) && !/firefox|webkit/.test(l)), 'installs chromium only: ' + installs.join(' | '));
  const runs = wf.split('\n').filter(l => /npx playwright test\b/.test(l) && !/^\s*3\. Locally:/.test(l) && !/--repro/.test(l));
  assert.ok(runs.length >= 2, 'finds the smoke and signed-in runs');
  runs.forEach(l => assert.match(l, /--project=chromium/, 'pinned to chromium: ' + l.trim()));
});
test('the shared staging config still lists firefox and webkit (they run only when asked with --project)', () => {
  const cfg = fs.readFileSync(path.join(root, 'playwright.staging.config.ts'), 'utf8');
  assert.match(cfg, /name: 'firefox'/); assert.match(cfg, /name: 'webkit'/);
});
