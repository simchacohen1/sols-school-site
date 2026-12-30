'use strict';
// The wide Hebrew Tiles window: Pesukim → Activity → Destination, with the real boards shown before anything is sent.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',name),'utf8');
const p=read('board-source-picker.js'),s=read('student-boards.js'),part=(from,to)=>{const i=p.indexOf(from);assert.ok(i>0,from);const j=p.indexOf(to,i);assert.ok(j>i,to);return p.slice(i,j)};

test('three steps, in this order, with the approved activities only',()=>{
  assert.match(p,/STEPS=\['Pesukim','Activity','Destination'\]/);
  assert.match(p,/ACTS=\{text:'Show Text',meaning:'Match the Meaning',shoresh:'Find the Shoresh'\}/);
  assert.doesNotMatch(p+s,/Build the Word|Break Down the Word/,'the eight-word pilot is not shown before it is approved');
});

test('choosing never sends: only the last button of step 3, or of the Board List, does',()=>{
  for(const [from,to] of [['function drawActivity(','function drawSide('],['function drawDestination(','async function finish(']])assert.doesNotMatch(part(from,to),/toStudents|sendEveryone|send\(/,from);
  assert.match(part('function drawDestination(','async function finish('),/list:'Add to Board List'\}\[st\.dest\],finish/);
  assert.match(p,/dest:'mine'/,'the private whiteboard is chosen first');
});

test('the preview is the very board that is sent, not another shuffle',()=>{
  assert.match(s,/const got=more\.quiet\?kept\(kind\):plan\(kind,rows\);/);
  assert.match(s,/got=known>1\?kept\(kind\):null/);
});

test('chapter and pasuk numbers on the screen are Hebrew letters',()=>{
  assert.match(p,/' • פרק '\+hebNum\(st\.perek\)/);
  assert.match(p,/button\(hebNum\(n\),hebrew\+hebNum\(n\)/);
  assert.match(p,/button\(hebNum\(i\+1\),'פרק '\+hebNum\(i\+1\)/);
});

// 29 Dec 2026: with every word of a pasuk on the board (20 tiles and 20 boxes), the last row was cut off at 1366 wide and words stuck out
// of their tiles at 1024 wide. (whiteboard-word-list.spec.ts measures it in a real browser.)
test('a whole pasuk of tiles: when equal columns do not fit, each tile is as wide as its word, before anything may scroll',()=>{
  const fit=part('function fitSide(','new ResizeObserver(');
  assert.match(fit,/scrollHeight<=node\.clientHeight&&/,'no pixel of slack: one pixel already shows a scroll bar');
  assert.ok(fit.indexOf('[26,24,22,20,18].some(size=>set(size,0,true))')<fit.indexOf('set(20,0,true);'));
  const css=read('teacher-dashboard.css');
  assert.match(css,/\.flow \.ht-row\{display:flex;flex-wrap:wrap/);assert.match(css,/\.flow \.ht-row li\{flex:0 0 auto;[^}]*white-space:nowrap/,'a last word alone does not stretch over the whole row');
});
