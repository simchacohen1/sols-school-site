'use strict';
// AGENTS.md and CLAUDE.md must keep the rule: staging browser tests run on GitHub Actions by default (any time),
// local browser tests stay outside school hours.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

for (const file of ['AGENTS.md', 'CLAUDE.md']) {
  test(`${file}: staging browser tests run on GitHub Actions, local ones wait until after school`, () => {
    const text = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\s+/g, ' ');
    const m = text.match(/### Browser tests (?:run on|go to) GitHub Actions(.*?)### Playwright run rules/);
    assert.ok(m, 'section is missing');
    assert.match(m[1], /default/);
    assert.match(m[1], /label `staging-browser-tests`/);
    assert.match(m[1], /D: drive/);
    assert.match(m[1], /may (?:run during school hours|go at any time, school hours included)/);
    assert.match(m[1], /Local browser tests stay outside school hours/);
    assert.match(text, /Never run \*\*local\*\* browser \(Playwright\) tests during school hours/);
  });
}
