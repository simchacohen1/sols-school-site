'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');

function fixture({teacher=false,profile={name:'Synthetic Student',active:true},pin='synthetic-pin',verifyError=null}={}){
  const start=html.indexOf('  async function restoreStudent(){');
  const end=html.indexOf('  async function switchStudent(',start);
  const saved=new Map([['b3Games_studentId','synthetic_student'],['b3Games_studentName','Synthetic Student'],['b3Games_studentClass','alpha'],['b3Games_classPin',pin]]);
  const calls=[],entered=[],messages=[];let reads=0,loginShown=0;
  const ctx={
    isAuthorizedTeacher:teacher,isStudentPreview:false,isGuest:()=>false,previewStudentId:'',settingsApi:{getActingStudent:()=>null},
    sessionStorage:{getItem:key=>saved.get(key)||null,removeItem:key=>saved.delete(key)},
    db:{ref:path=>({once:async()=>{reads++;return{exists:()=>!!profile,val:()=>profile};}})},
    studentAuthCall:async body=>{calls.push(body);if(verifyError)throw verifyError;if(body.action==='login')return{ok:true,id:'synthetic_student',name:'Synthetic Student',classId:'alpha',customToken:'synthetic-token',classChoices:[{id:'alpha',name:'Alpha'}]};return{ok:true};},
    studentClassChoices:[],resolvedStudentClass:async()=>'',enterStudent:async identity=>entered.push(identity),
    showChecking(){},showLogin(){loginShown++;},setLoginMsg:message=>messages.push(message),
    el:id=>({value:''}),console,setTimeout:()=>1,clearTimeout(){},document:{documentElement:{classList:{remove(){}}}}
  };
  vm.runInNewContext(html.slice(start,end)+';this.restore=restoreStudent;',ctx);
  return{run:()=>ctx.restore(),saved,calls,entered,messages,get reads(){return reads;},get loginShown(){return loginShown;}};
}

test('saved student session is verified server-side and restored into its active class',async()=>{
  const f=fixture();await f.run();
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)),[
    {action:'login',name:'synthetic_student',pin:'synthetic-pin',classId:'alpha'}
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(f.entered)),[{id:'synthetic_student',name:'Synthetic Student',classId:'alpha',customToken:'synthetic-token'}]);
  assert.equal(f.saved.get('b3Games_classPin'),'synthetic-pin');
});

test('expired saved passcode is cleared and never restores student access',async()=>{
  const f=fixture({verifyError:{status:401}});await f.run();
  assert.equal(f.saved.has('b3Games_classPin'),false);
  assert.equal(f.entered.length,0);
  assert.equal(f.loginShown,1);
  assert.match(f.messages.at(-1),/sign in once more/i);
});

test('blocked student profile is refused before class access is restored',async()=>{
  // The server does not let a switched-off boy in (student-auth-core.cjs); the page must not either.
  const f=fixture({verifyError:{status:403}});await f.run();
  assert.equal(f.entered.length,0);
  assert.equal(f.loginShown,1);
});

test('authorized teacher session does not restore an acting student from browser flags',async()=>{
  const f=fixture({teacher:true});await f.run();
  assert.equal(f.reads,0);
  assert.equal(f.calls.length,0);
  assert.equal(f.entered.length,0);
});
