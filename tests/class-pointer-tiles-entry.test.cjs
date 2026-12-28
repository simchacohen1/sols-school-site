'use strict';
// Hebrew tiles from My Whiteboard (nothing reaches a student before Send), and the mouse arrow for each tool.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',name),'utf8');

test('My Whiteboard has its own Hebrew tiles button, only there, and it only opens the window',()=>{
  const d=read('teacher-dashboard.js');
  assert.match(d,/tilesBtn\.addEventListener\('click',\(\)=>window\.ClassPointerBoards\?\.pickWords\?\.\(\)\)/);
  assert.match(read('teacher-dashboard.css'),/body:has\(#boardsView:not\(\[hidden\]\)\) \.cp-tiles-btn\{display:none\}/,'never beside the Student Whiteboards button');
  assert.doesNotMatch(read('student-boards.css'),/:has\(~\.boards-tiles-activities/,'teacher-only rules stay off the students’ pages');
  assert.match(d,/tilesBtn\.hidden=!onTeach\|\|!window\.ClassPointerBoards\?\.pickWords/);
});

test('every way to send asks first when the student boards are not open',()=>{
  const s=read('student-boards.js'),p=read('board-source-picker.js');
  assert.equal((s.match(/await openToSend\(\)/g)||[]).length,4,'paste, activity, text, practice board');
  const ask=s.slice(s.indexOf('async function openToSend()'),s.indexOf('const markStyle='));
  assert.ok(ask.indexOf('confirm(')>0&&ask.indexOf('confirm(')<ask.indexOf("sendEveryone('boards')"));
  assert.doesNotMatch(p,/Open Student Whiteboards first/);
});

test('the mouse arrow follows the tool on a drawing board',()=>{
  const t=read('annotation-toolbar.js'),s=read('student-boards.js');
  assert.match(t,/\['select','pointer'\]\.includes\(st\.tool\)\?over\|\|'default':''/);
  assert.equal((s.match(/cursor:name=>\{canvas\.style\.cursor=tools\.tool==='move'\?'':name\}/g)||[]).length,2,'the boy’s board and the teacher’s large view');
  assert.match(read('activity-share.js'),/\(\{select:'default',text:'text',eraser:'cell'\}\)\[lessonTool\]\|\|'crosshair'/);
});
