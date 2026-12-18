'use strict';
// staging/database.rules.json is the live rules (firebase-rules.json, the same as the hardened file) with only the owner's e-mail
// swapped for the staging owner (staging/prepare-rules.cjs). It had drifted into the old open rules (anyone signed in could read
// every class), so staging tests could not show what live really allows. Regenerate with: node staging/prepare-rules.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepareRules } = require('../staging/prepare-rules.cjs');

test('the staging rules file is the live rules with only the staging owner swapped in', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stg-rules-')), 'r.json');
  prepareRules('firebase-rules.hardened.json', out);
  const want = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(JSON.parse(fs.readFileSync('staging/database.rules.json', 'utf8')), want, 'Run: node staging/prepare-rules.cjs');
  assert.deepEqual(JSON.parse(fs.readFileSync('firebase-rules.hardened.json', 'utf8')), JSON.parse(fs.readFileSync('firebase-rules.json', 'utf8')));
});
test('the staging rules never name the production project or owner, and keep the closed root', () => {
  const text = fs.readFileSync('staging/database.rules.json', 'utf8');
  assert.ok(!/b3-games|simcha5770@gmail\.com/i.test(text));
  const rules = JSON.parse(text).rules;
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
  assert.equal(rules.b3Games.workspaces['.read'], undefined, 'no blanket read of every class');
});
