'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {decide}=require('../teacher-page-guard.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

test('guard: only a signed-in teacher or admin is let in; signed-in anyone else is denied',()=>{
  assert.equal(decide({uid:'t'},true,{role:'teacher'}),'allow');
  assert.equal(decide({uid:'a'},true,{role:'admin'}),'allow');
  assert.equal(decide(null,false,{},{signedOutShow:true}),'signin');   // dashboard only: it just offers the teacher sign-in button
  assert.equal(decide(null,false,{}),'deny');                           // lesson page: nobody signed in is sent home
  assert.equal(decide(null,false,{},{studentTab:true,signedOutShow:true}),'deny');   // student tab: no Firebase user is seen, still denied
  assert.equal(decide({uid:'t'},true,{role:'teacher'},{studentTab:true}),'deny');
  assert.equal(decide({uid:'s'},false,{authorized:false,role:'',classIds:[]}),'deny');          // student
  assert.equal(decide({uid:'s'},true,{role:''}),'deny');
  assert.equal(decide({uid:'t'},false,{actingAsStudent:'x'}),'deny');                           // teacher viewing as a student
  assert.equal(decide({uid:'t'},true,{role:'student'}),'deny');
  assert.equal(decide({uid:'t'},'true',{role:'teacher'}),'deny');                               // must be exactly true
  assert.equal(decide({uid:'t'},true,null),'deny');
});

test('both Class Pointer teacher entries (?dashboard=teacher on the lesson page, ?teacher=1 on the dashboard) carry the guard',()=>{
  const classroom=read('class-pointer-prototype/classroom.html');
  assert.match(classroom,/teacher-page-guard\.js[^>]*data-when="dashboard=teacher"/);
  assert.ok(classroom.indexOf('teacher-page-guard.js')<classroom.indexOf('classroom-gate.js'),'guard loads first');
  assert.match(read('class-pointer-prototype/dashboard.html'),/teacher-page-guard\.js[^>]*data-when="teacher=1" data-signed-out="show"/);
});

test('the lesson host refuses to open without a server-checked teacher session',()=>{
  const js=read('class-pointer-prototype/classroom.js');
  assert.match(js,/!window\.ClassPointerDashboard\|\|window\.B3TeacherGuard\?\.state==='denied'\)throw/);
  assert.doesNotMatch(js,/if\(window\.ClassPointerDashboard\)await window\.ClassPointerDashboard\.ready/);
});

test('the guard fails closed and is never silently skipped for a teacher page',()=>{
  const g=read('teacher-page-guard.js');
  assert.match(g,/visibility:hidden/);
  assert.match(g,/finish\('deny'\)/);
  assert.match(g,/location\.replace/);
});

test('a student tab (sessionStorage marker) is denied before any server answer',()=>{
  const g=read('teacher-page-guard.js');
  assert.match(g,/b3Games_studentId/);
  assert.ok(g.includes("if (studentTab()) { finish('deny'); return; }"));
});
