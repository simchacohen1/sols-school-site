'use strict';
// "Make it small" on the teacher's lesson must be a row in the page's flow (pushes the page down), never a floating
// window that sits on the student's name card / My files. Source guard; the real-browser proof is
// e2e-staging/lesson-bar-never-covers-page.spec.ts.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', 'activity-share.js'), 'utf8');
const body = src.slice(src.indexOf('function applySmall(on,hide){'), src.indexOf('function setShareIdleOffer'));
test('small mode is an in-flow row at the top of the page', () => {
  assert.match(body, /s\.position='relative'/);
  assert.match(body, /insertBefore\(lessonOverlay,document\.body\.firstChild\)/);
  assert.doesNotMatch(body, /s\.right='14px'|s\.bottom='14px'/);
});
test('big mode is the full-window cover again', () => {
  assert.match(body, /s\.position='fixed';s\.inset='0'/);
});
