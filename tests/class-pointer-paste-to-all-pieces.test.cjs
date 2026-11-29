'use strict';
// A picture or words pasted straight to every student whiteboard arrive as separate pieces (selectable, movable,
// resizable), the same as sending a whole whiteboard. Only the teacher's "locked picture" box keeps them stuck to the page.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../class-pointer-prototype/student-boards.js'),'utf8');

test('pasted pictures and words go through sendPieces unless the teacher locks them',()=>{
  const commit=src.slice(src.indexOf('async function commitPaste()'),src.indexOf('// The gallery of all boards'));
  assert.match(commit,/!item\.pieces&&!locked&&\(item\.kind==='image'\|\|item\.kind==='word'\)/);
  assert.match(commit,/pastedImagePieces\(item\.file\)/);
  assert.match(commit,/pastedWordPieces\(item\.text\)/);
  assert.ok(commit.indexOf('sendPieces(made')<commit.indexOf("sendImageFile(item.file"),'pieces are tried before the locked-picture fallback');
});

test('the locked-picture choice is offered for a pasted picture too',()=>{
  assert.match(src,/if\(value\.pieces\|\|value\.kind==='image'\)\{\s*const lock=/);
});

test('a pasted picture becomes one picture mark that fits the board',()=>{
  const fn=src.slice(src.indexOf('async function pastedImagePieces'),src.indexOf('function pastedWordPieces'));
  assert.match(fn,/tool:'picture'/);
  assert.match(fn,/placeImage\(picture\.width,picture\.height,\{aspect:ASPECT,max:\.9,boardWidth:picture\.width\}\)/);
});
