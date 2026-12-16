'use strict';
// Teacher "My files" cards: the whole card opens the file (no Open button), ⋯ is a small corner button, bigger pictures,
// and tick boxes pick several files for Delete (asks first), Move to folder and Send to class.
// Browser checks: e2e-staging/teacher-my-files-pick.spec.ts.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const files = read('class-pointer-prototype/teacher-files.js');
const lib = read('class-pointer-prototype/pdf-library.js');
const classroom = read('class-pointer-prototype/classroom.html');

test('no Open / Use button on a card; the card itself opens the file', () => {
  assert.doesNotMatch(files, /btn\([^)]*'Open'/);
  assert.doesNotMatch(files, /tf-open/);
  assert.match(files, /node\.addEventListener\('click',event=>\{\s*if\(event\.target\.closest\('\.tf-check,\.tf-more'\)\)return;/);
  assert.match(files, /node\.tabIndex=0;node\.setAttribute\('aria-label',verb\+item\.name\)/);
  assert.match(files, /if\(event\.key==='Enter'\|\|event\.key===' '\)\{event\.preventDefault\(\);void openAndClose\(item\)\}/);
  // A double click must not open the file twice.
  assert.match(files, /if\(opening\)return;/);
});

test('⋯ is a small corner button: hidden until hover, always shown on touch, in the flow in List view', () => {
  assert.match(files, /\.tf-dialog button\.tf-more\{position:absolute;top:12px;right:12px;[^}]*opacity:0/);
  assert.match(files, /@media \(hover:none\),\(pointer:coarse\)\{\.tf-check,\.tf-dialog button\.tf-more\{opacity:1\}\}/);
  assert.match(files, /\.tf-dialog \.tf-list button\.tf-more\{position:static;[^}]*opacity:1/);
  assert.match(files, /\.tf-list \.tf-check\{position:static;[^}]*opacity:1/);
});

test('pictures are bigger than before at every size', () => {
  const sizes = [...files.matchAll(/\.tf-z(\d)\{--tf-tile:\d+px;--tf-thumb:(\d+)px\}/g)].map(m => [Number(m[1]), Number(m[2])]);
  const before = [70, 96, 125, 170, 235];
  assert.equal(sizes.length, 5);
  for (const [zoom, thumb] of sizes) assert.ok(thumb > before[zoom], 'zoom ' + zoom + ' thumbnail ' + thumb + 'px is not bigger than ' + before[zoom] + 'px');
});

test('picking several files: tick box, Shift range, Select all / Clear, the N selected bar', () => {
  assert.match(files, /box\.addEventListener\('click',event=>\{event\.stopPropagation\(\);pick\(item\.key,box\.checked,event\.shiftKey\)\}\)/);
  assert.match(files, /order\.slice\(Math\.min\(from,to\),Math\.max\(from,to\)\+1\)/);
  assert.match(files, /els\.selCount\.textContent=count\+' selected'/);
  for (const label of ["'Move to folder…'", "'Send to class…'", "'Delete'", "'Clear'", "'☑ Select all'"]) assert.ok(files.includes(label), label);
  // Only the teacher's own whiteboards and PDFs can be picked (not starter templates or "Sent to this class").
  assert.match(files, /const selectable=item=>item\.source==='board'\|\|item\.source==='pdf';/);
});

test('Delete of picked files asks first; Send uses one question for all the PDFs', () => {
  const del = files.slice(files.indexOf('async function deletePicked'), files.indexOf('async function movePicked'));
  assert.ok(del.indexOf("SW().ask(") > -1 && del.indexOf("SW().ask(") < del.indexOf('.remove('), 'Delete must ask before removing anything');
  assert.match(del, /if\(!sure\)return;/);
  assert.match(lib, /async function doSendMany\(list\)/);
  assert.match(lib, /sendMany:doSendMany/);
  assert.equal((lib.slice(lib.indexOf('async function doSendMany'), lib.indexOf('async function storeWorksheet')).match(/askSend\(/g) || []).length, 1);
});

test('classroom.html loads the new versions', () => {
  // pick1 + Interactive (PR 1321) share one file, so it carries a newer version.
  assert.match(classroom, /teacher-files\.js\?v=(20261212-own1|20261215-stopall1)/);
  assert.match(classroom, /pdf-library\.js\?v=20261215-sendpdf/);
});
