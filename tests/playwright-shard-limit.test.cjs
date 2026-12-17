'use strict';
// Shard 1 runs about 690 tests in 18 to 20 minutes when a change touches many pages. With a
// 20-minute limit it was cancelled with no failing test, which turned the required check red.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'playwright.yml'), 'utf8')
  .replace(/\r\n/g, '\n');

// The text of one job: from its two-space-indented key to the next one.
function job(name) {
  const found = workflow.match(new RegExp(`^  ${name}:\\n((?:    .*\\n|\\s*\\n|  #.*\\n)*)`, 'm'));
  assert.ok(found, `playwright.yml has a "${name}" job`);
  return found[1];
}

test('each Playwright shard may run for 30 minutes', () => {
  const limit = job('shard').match(/^    timeout-minutes: (\d+)$/m);
  assert.ok(limit, 'the shard job sets timeout-minutes');
  assert.equal(Number(limit[1]), 30);
});

test('the shard names and the required check "test" stay the same', () => {
  assert.match(job('shard'), /^    name: playwright-shard \(\$\{\{ matrix\.shard \}\}\/4\)$/m);
  assert.match(job('test'), /^    needs: \[select, shard\]$/m);
  assert.doesNotMatch(job('test'), /^    name:/m);
});
