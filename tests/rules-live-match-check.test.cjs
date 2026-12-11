'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { compare, parse, PENDING_NOT_LIVE, FILE } = require('../scripts/rules-live-match-check.cjs');

const base = () => ({ b3Games: { siteSettings: { '.read': true }, workspaces: { '.read': 'auth != null' } }, classActivityProgress: { '.read': false } });
const pending = [{ path: ['teacherAddons'], why: 'test' }];

test('identical rules match', () => {
  assert.deepEqual(compare(base(), base(), []), []);
});
test('a changed rule is reported', () => {
  const m = base(); m.b3Games.workspaces['.read'] = true;
  assert.deepEqual(compare(base(), m, []), ['CHANGED  /b3Games/workspaces/.read']);
});
test('a node only in main (merged, not deployed) is reported', () => {
  const m = base(); m.somethingNew = { '.read': false };
  assert.deepEqual(compare(base(), m, []), ['ONLY IN MAIN  /somethingNew']);
});
test('a node only live (deployed, never saved to main) is reported', () => {
  const l = base(); l.deployedByHand = { '.read': false };
  assert.deepEqual(compare(l, base(), []), ['ONLY LIVE  /deployedByHand']);
});
test('a listed pending node may be only in main', () => {
  const m = base(); m.teacherAddons = { '.read': false };
  assert.deepEqual(compare(base(), m, pending), []);
});
test('a pending entry that is live now, or gone from main, is reported as stale', () => {
  const both = base(); both.teacherAddons = { '.read': false };
  assert.ok(compare(both, both, pending).some(p => p.startsWith('STALE PENDING ENTRY  /teacherAddons')));
  assert.ok(compare(base(), base(), pending).some(p => p.startsWith('STALE PENDING ENTRY')));
});
test('a pending node does not hide other differences', () => {
  const m = base(); m.teacherAddons = { '.read': false }; m.b3Games.siteSettings['.read'] = false;
  assert.deepEqual(compare(base(), m, pending), ['CHANGED  /b3Games/siteSettings/.read']);
});
test('the real file parses and the pending list names only nodes that exist in it', () => {
  const rules = parse(fs.readFileSync(FILE, 'utf8'));
  for (const p of PENDING_NOT_LIVE) assert.ok(p.path[0] in rules, p.path.join('/') + ' is pending but not in firebase-rules.json');
  assert.ok('classActivityProgress' in rules, 'the deployed Class Activities progress node is saved in main');
  // Hardened rules (live 2026-12-10, #1133): no list read of teachers; each teacher reads only his own record (owner and admins all).
  assert.equal(rules.b3Games.teachers['.read'], undefined, 'no list read of all teachers');
  assert.ok(rules.b3Games.teachers.$uid['.read'].includes('auth.uid == $uid'), 'a teacher reads his own record');
  assert.ok('teacherAddons' in rules, 'the deployed Teacher Add-ons node is saved in main');
});
