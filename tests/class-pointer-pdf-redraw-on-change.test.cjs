'use strict';
// The PDF picture sent to the class used to be redrawn 8 times a second even when nothing had changed.
// It must now redraw only when the page position/size or a page picture changed, plus a slow refresh for late joiners.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('class-pointer-prototype/pdf-mode.js', 'utf8');

test('PDF presentation timer repaints only when its signature changed or the slow refresh is due', () => {
  assert.doesNotMatch(src, /setInterval\(\(\)=>paintPdfPresentation\(canvas\),125\)/, 'unconditional 125 ms repaint is back');
  assert.match(src, /const PDF_PICTURE_REFRESH_MS=1000;/);
  assert.match(src, /if\(signature===lastSignature&&now-lastPaint<PDF_PICTURE_REFRESH_MS\)return;/);
});

test('signature covers scroll, size, zoom and every visible page picture', () => {
  const body = src.slice(src.indexOf('function pdfPresentationSignature()'), src.indexOf('const PDF_PICTURE_REFRESH_MS'));
  for (const needle of ['scroller.clientWidth', 'scroller.scrollLeft', 'scroller.scrollTop', 'Math.round(W)', 'pictureId(picture)', 'picture.width']) {
    assert.ok(body.includes(needle), 'signature must include ' + needle);
  }
});

test('the whiteboard presentation is unchanged (still repainted on its own timer)', () => {
  assert.match(src, /setInterval\(\(\)=>paintBoardPresentation\(canvas\),125\)/);
});
