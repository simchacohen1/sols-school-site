'use strict';
// Regression: "Make it big" must bring the teacher's lesson back to a full-window cover. It used to clear style.right and
// style.bottom right after style.inset='0', so the fixed overlay shrank to its content size and nothing looked bigger.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', 'activity-share.js'), 'utf8');
const fn = src.slice(src.indexOf('function applySmall(on,hide){'), src.indexOf('function setShareIdleOffer'));

// A style object that behaves like CSSStyleDeclaration for the 'inset' shorthand.
function makeStyle() {
  const data = {};
  return new Proxy(data, {
    get: (t, k) => t[k] ?? '',
    set: (t, k, v) => {
      if (k === 'inset') { for (const side of ['top', 'right', 'bottom', 'left']) t[side] = v === 'auto' ? '' : String(v); }
      t[k] = v; return true;
    }
  });
}

test('Make it small then Make it big leaves the overlay pinned to all four window edges', () => {
  const lessonOverlay = { style: makeStyle(), toggleAttribute() {} };
  const mk = () => ({ style: makeStyle() });
  const lessonToolbar = mk(), lessonStage = mk(), drawTools = mk(), lessonStatus = mk(), hitLayer = mk();
  const body = { firstChild: {}, insertBefore() {}, appendChild() {} };
  const run = new Function('lessonOverlay', 'lessonToolbar', 'lessonStage', 'drawTools', 'lessonStatus', 'hitLayer', 'lessonVideo', 'document', 'syncIdleButtons', 'redrawToolbar', 'hideShareBtn', 'lessonWaitTitle', 'lessonWaitNote', 'lessonWait', 'sideFits', 'sideStyles',
    'let smallMode=false,lessonHidden=false,sideMode=false;' + fn + ';return applySmall;');
  const applySmall = run(lessonOverlay, lessonToolbar, lessonStage, drawTools, lessonStatus, hitLayer, {}, { body }, () => {}, () => {}, mk(), mk(), mk(), mk(), () => false, () => {});
  applySmall(true);
  assert.equal(lessonOverlay.style.position, 'relative');
  assert.equal(lessonOverlay.style.height, '132px');
  applySmall(false);
  const s = lessonOverlay.style;
  assert.equal(s.position, 'fixed');
  for (const side of ['top', 'right', 'bottom', 'left']) assert.equal(s[side], '0', side + ' must stay 0 so the overlay covers the window');
  assert.equal(s.width, '');
  assert.equal(s.height, '');
});
