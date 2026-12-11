'use strict';
// Regression test: the owner's Sefer Torah picture for Posuk Practice (Dec 2026, #1327) is a Bold-style icon, so it
// lives in the Bold Teacher Home icon set only. Playful (assets/teacher-icons) and the small tool-list icons
// (assets/item-icons) keep their original pictures from before #1327, and the Clean set is unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.join(__dirname, '..');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');

test('Bold icon set has the Sefer Torah picture for Posuk Practice', () => {
  assert.equal(sha('assets/teacher-icons-bold/posuk-practice-scroll.webp'), 'd11a37b74acc4aadd290b609d2cd35896223d088948ff8476e0c5e6e660278f6');
});

test('Playful and the tool lists keep the original Posuk Practice picture; Clean is unchanged', () => {
  assert.equal(sha('assets/teacher-icons/posuk-practice-scroll.webp'), '79e4bb7426f29eb8d3aa8ac1872a4ce4a33c6b1b87aa73f324315736f0956eba');
  assert.equal(sha('assets/item-icons/posuk-practice-scroll.webp'), 'd2b1f2f785be10a351e4abe6deb7c643bacdac6939c83a0a3e7e7f81a4b28cff');
  assert.equal(sha('assets/teacher-icons-clean/posuk-practice-scroll.webp'), 'e507b10f04a5ae005c035287c9ae3ffa0cc6eda94353ed7de9db582ae7167edf');
});
