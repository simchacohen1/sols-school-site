'use strict';
// Marked work sent back to a boy: a NEW file of his own with a "Marked" badge; never written into his own worksheet file.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Core=require('../class-pointer-prototype/saved-work-core.js');
const M=require('../class-pointer-prototype/my-files-core.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',name),'utf8');

test('a marked file carries a marked flag through Storage details; others do not',()=>{
  const meta=Core.fileMetadata({name:'Marked: Chumash',kind:'whiteboard',fromTeacher:true,marked:true,savedAt:5});
  assert.equal(meta.marked,'1');assert.equal(meta.fromTeacher,'1');
  assert.equal(Core.fileFromMetadata({name:'m1.json',customMetadata:meta}).marked,true);
  const plain=Core.fileMetadata({name:'x',kind:'whiteboard'});
  assert.equal('marked' in plain,false);
  assert.equal(Core.fileFromMetadata({name:'p1.json',customMetadata:plain}).marked,false);
  assert.equal(Core.fileFromMetadata({name:'p1.json',customMetadata:{marked:'yes'}}).marked,false);
});

test('My files shows a marked copy as a normal whiteboard item with the marked flag',()=>{
  const file=Core.fileFromMetadata({name:'m1.json',customMetadata:Core.fileMetadata({name:'Marked: Chumash',kind:'whiteboard',fromTeacher:true,marked:true,savedAt:5})});
  const items=M.buildItems([file],[]);
  assert.equal(items.length,1);assert.equal(items[0].kind,'whiteboard');assert.equal(items[0].marked,true);assert.equal(items[0].fromTeacher,true);
});

test('the teacher sends the marked pages to one boy; he saves a new file and answers; his worksheet file is never written',()=>{
  const saved=read('saved-work.js'),boards=read('student-boards.js'),mine=read('my-files.js');
  assert.match(saved,/📨 Send back to student/);
  assert.match(saved,/boards\.sendMarkedTo\(context\.studentId,pages/);
  // The student saves with saveBoard (a new file: no id) and the Marked flag, not saveWorksheet and not over an existing file.
  const keep=saved.slice(saved.indexOf('async function keepMarkedCopy'),saved.indexOf('async function keepTeacherCopy'));
  assert.match(keep,/store\.saveBoard\(\{name:/);assert.doesNotMatch(keep,/saveBoard\(\{id/);assert.doesNotMatch(keep,/saveWorksheet/);assert.match(keep,/marked:true/);
  assert.match(keep,/pages\.length>20/);assert.match(keep,/jpeg;base64/);
  // Only the one boy's connection gets it, and only he can acknowledge it.
  assert.match(boards,/B\.send\(m\.connection,\{type:'board-marked'/);
  assert.match(boards,/wait&&wait\.member===m/);
  assert.match(boards,/if\(message\.type==='board-marked'\)\{void markedFromTeacher\(message\);return true\}/);
  assert.match(boards,/board-marked-ack/);
  assert.match(mine,/✔ Marked/);
});

test('a boy who is not in class gets it by the server, saved in his My files; he sees a notice once',()=>{
  const saved=read('saved-work.js'),mine=read('my-files.js');
  // Only when he is not in class (absent), never after a timeout (he may already have it, which would make a second copy).
  assert.match(saved,/result\.reason==='absent'/);
  assert.match(saved,/worksheetCall\(\{action:'deliver',studentId:context\.studentId,deliverId:newDeliverId\(\)/);
  assert.doesNotMatch(saved,/reason===.timeout.[^;]{0,40}deliver/);
  // The notice names the marked files once per computer, only recent ones.
  assert.match(mine,/function markedNotice\(\)/);assert.match(mine,/file\.marked&&Date\.now\(\)-\(file\.savedAt\|\|0\)<14\*24\*3600\*1000/);
  assert.match(mine,/seenMarked/);assert.match(mine,/markedNotice\(\);/);
});
