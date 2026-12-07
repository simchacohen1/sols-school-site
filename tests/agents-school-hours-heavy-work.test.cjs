'use strict';
// AGENTS.md must keep the rule that sessions on the owner's computer do no heavy local work during school hours.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const agents = fs.readFileSync(path.join(__dirname, '..', 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n');

test('AGENTS.md forbids heavy local work during school hours', () => {
  const m = agents.match(/## No heavy local work during school hours\n([\s\S]*?)\n## /);
  assert.ok(m, 'section is missing');
  const s = m[1];
  assert.match(s, /8:45 am – 3:35 pm/);
  assert.match(s, /Friday 8:45 am – 12:00 pm/);
  for (const w of ['npm install', 'full test suites', 'builds', 'emulators']) assert.ok(s.includes(w), w + ' not listed');
});
