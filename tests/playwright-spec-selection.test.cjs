'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { select, listSpecs } = require('../scripts/ci/select-playwright-specs.cjs');

const specs = [
  { file: 'e2e/poll.spec.cjs', text: "read('class-pointer-prototype/poll.js'); goto('/poll.js')" },
  { file: 'e2e/quiz.spec.ts', text: "goto('/weekly-quiz/index.html'); readFileSync(ROOT,'site-settings.js')" },
  { file: 'e2e/tiles.spec.ts', text: "goto(`${origin}/teacher-home.html`); '/index.html'" },
];

test('a changed spec runs itself', () => {
  assert.deepEqual(select(['e2e/quiz.spec.ts'], specs).specs, ['e2e/quiz.spec.ts']);
});

test('a source file selects the specs that mention it', () => {
  assert.deepEqual(select(['class-pointer-prototype/poll.js'], specs).specs, ['e2e/poll.spec.cjs']);
  assert.deepEqual(select(['site-settings.js'], specs).specs, ['e2e/quiz.spec.ts']);
});

test('a generic page name only matches through its folder', () => {
  assert.deepEqual(select(['weekly-quiz/index.html'], specs).specs, ['e2e/quiz.spec.ts']);
  assert.equal(select(['some-other-tool/index.html'], specs).mode, 'none');
});

test('shared test infrastructure runs everything', () => {
  for (const f of ['playwright.config.ts', 'e2e/helpers/synthetic-firebase.ts', 'package-lock.json', '.github/workflows/playwright.yml']) {
    const r = select([f], specs);
    assert.equal(r.mode, 'all', f);
    assert.equal(r.specs.length, specs.length);
  }
});

test('docs and unrelated files select nothing', () => {
  assert.equal(select(['README.md', 'docs/x.md', 'tests/foo.test.cjs', '.github/workflows/other.yml'], specs).mode, 'none');
});

test('the real e2e folder is readable', () => {
  assert.ok(listSpecs().length > 10);
});
