'use strict';
// A student's slim top bar matches the teacher's clean design, and a picture the teacher sends (a worksheet) keeps its shape and fills the board.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', f), 'utf8');
const boards = read('student-boards.js');
function grab(source, start) {
  const i = source.indexOf(start); assert.ok(i >= 0, start);
  let depth = 0;
  for (let k = source.indexOf('{', i); k < source.length; k++) { const c = source[k]; if (c === '{') depth++; else if (c === '}' && !--depth) return source.slice(i, k + 1); }
  assert.fail('unbalanced ' + start);
}
const sandbox = { ASPECT: 16 / 9, round: v => Math.round(v * 1e4) / 1e4 };
vm.createContext(sandbox);
vm.runInContext(grab(boards, 'function cleanBox(raw)') + ';' + grab(boards, 'function fitBox(width,height)') + ';this.fitBox=fitBox;', sandbox);
const fitBox = (w, h) => sandbox.fitBox(w, h);

test('a tall worksheet is fitted to the full height of the board, centered, keeping its shape', () => {
  const box = fitBox(850, 1100); // US letter, portrait
  assert.equal(box.h, 1); assert.equal(box.y, 0);
  assert.ok(Math.abs(box.w * 16 / 9 / box.h - 850 / 1100) < .01, 'same shape as the page');
  assert.ok(Math.abs(box.x - (1 - box.w) / 2) < .001, 'centered');
});

test('a wide picture is fitted to the full width, centered; a 16:9 picture simply fills the board', () => {
  const wide = fitBox(2000, 600);
  assert.equal(wide.w, 1); assert.equal(wide.x, 0);
  assert.ok(Math.abs(wide.y - (1 - wide.h) / 2) < .001);
  assert.equal(fitBox(1600, 900), null);
  assert.equal(fitBox(1920, 1080), null);
});

test('a picture is sent at its own shape (no empty sides) with its box, as a class picture and as pages', () => {
  assert.match(boards, /resolve\(data\.length<=most\?\{data,box:fitted\}:null\)/);
  assert.match(boards, /const scale=Math\.min\(width\/img\.width,height\/img\.height\);\s*c\.width=Math\.max\(1,Math\.round\(img\.width\*scale\)\)/);
  assert.match(boards, /sendActivity\(\{kind:'image',data:made\.data,box:made\.box,/);
  assert.match(boards, /pages\.push\(\{id:Pages\.newId\(\),bg:made\.data,\.\.\.\(made\.box\?\{box:made\.box\}:\{\}\)\}\)/);
  assert.match(boards, /clean\.push\(\{id:page\.id,bg,\.\.\.\(box\?\{box\}:\{\}\)\}\)/);
});

test('every student board starts with the picture in that box, and the box is kept in the saved copy', () => {
  assert.match(boards, /box:activity\?\.kind==='image'&&activity\.box\?\{\.\.\.activity\.box\}:null\}\}/);
  assert.match(boards, /page\.box=cleanBox\(rawBox\)\|\|page\.box;/);
  assert.match(boards, /const page=newPage\(p\.id,p\.bg(?:,p\.act)?\);if\(p\.box\)page\.box=\{\.\.\.p\.box\};/);
  assert.match(boards, /const box=cleanBox\(raw\.box\);\s*return\{kind:'image',data:raw\.data,\.\.\.\(box\?\{box\}:\{\}\)/);
  const saved = read('saved-work.js');
  assert.match(saved, /bg:p\.bg,\.\.\.\(p\.box&&typeof p\.box==='object'\?\{box:p\.box\}:\{\}\)/);
  assert.match(saved, /activity:\{kind:'image',data:activity\.data,\.\.\.\(activity\.box&&typeof activity\.box==='object'\?\{box:activity\.box\}:\{\}\)\}/);
  assert.match(boards, /\.\.\.\(page\.bg&&page\.box\?\{box:\{\.\.\.page\.box\}\}:\{\}\)/);
  assert.match(boards, /page\.bg=bg;page\.box=cleanBox\(raw\.box\)\|\|page\.box/);
});

test('student-boards.js still compiles', () => {
  assert.doesNotThrow(() => new vm.Script(boards, { filename: 'student-boards.js' }));
});
