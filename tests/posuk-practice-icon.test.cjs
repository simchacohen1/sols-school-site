'use strict';
// Regression test: Posuk Practice uses the owner's Sefer Torah picture (Dec 2026) in the default (Playful)
// Teacher Home icon set and in the small tool-list icons (assets/item-icons: What can the boys use?, Games & tools,
// Multiplayer Center), while the Clean and Bold sets keep their own pictures.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.join(__dirname, '..');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');

test('Posuk Practice icon is the Sefer Torah picture on Teacher Home (Playful) and the tool lists', () => {
  assert.equal(sha('assets/teacher-icons/posuk-practice-scroll.webp'), 'd11a37b74acc4aadd290b609d2cd35896223d088948ff8476e0c5e6e660278f6');
  assert.equal(sha('assets/item-icons/posuk-practice-scroll.webp'), 'e9a2ca60adb1e3d8dee9319fd045e2dcc08a80c147593be397fa71d5af668d3d');
});

test('Clean and Bold icon sets keep their own Posuk Practice pictures', () => {
  assert.equal(sha('assets/teacher-icons-clean/posuk-practice-scroll.webp'), 'e507b10f04a5ae005c035287c9ae3ffa0cc6eda94353ed7de9db582ae7167edf');
  assert.equal(sha('assets/teacher-icons-bold/posuk-practice-scroll.webp'), '56a57abeed24a32f8f40a9c028af17f42c2cebff780a6b12c04ea361d0f122cf');
});
