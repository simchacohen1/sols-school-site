'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { merge3 } = require('../scripts/hardened-rules-resync.cjs');

test('a rule live added since the snapshot is carried into the hardened file', () => {
  const base = { a: { '.read': true }, b: { '.read': false } };
  const ours = { a: { x: { '.read': 'auth != null' } }, b: { '.read': false } };       // hardened replaced the public read of a
  const live = { a: { '.read': true }, b: { '.read': false }, c: { '.read': 'auth != null' } };
  const { rules, conflicts } = merge3(base, ours, live);
  assert.deepEqual(rules.c, { '.read': 'auth != null' });
  assert.deepEqual(rules.a, ours.a);                // the hardened choice stays
  assert.equal(conflicts.length, 0);
});

test('a rule live changed that the hardened file also changed is a conflict and the hardened side is kept', () => {
  const base = { a: { '.write': 'auth != null' } };
  const ours = { a: { '.write': "auth.token.email == 'owner'" } };
  const live = { a: { '.write': "auth.uid == 'x'" } };
  const { rules, conflicts } = merge3(base, ours, live);
  assert.deepEqual(conflicts, ['/a/.write']);
  assert.equal(rules.a['.write'], ours.a['.write']);
});

test('a live change under a node the hardened file removed is reported, not silently re-opened', () => {
  const base = { a: { '.read': true } };
  const ours = { a: {} };                           // hardened removed the public read
  const live = { a: { '.read': 'auth != null' } };  // live tightened it differently
  const { rules, conflicts } = merge3(base, ours, live);
  assert.deepEqual(conflicts, ['/a/.read']);
  assert.equal(rules.a['.read'], undefined);
});
