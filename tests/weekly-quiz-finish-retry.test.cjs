'use strict';
// Regression: pressing "Finish quiz" must never fail silently. A failed save shows a retry message,
// an "already saved/completed" reply counts as success, and a second press never sends a second submit.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'..','weekly-quiz','index.html'),'utf8');
function grab(name){
  const m=new RegExp('(?:async )?function '+name+'\\(').exec(html);
  assert.ok(m,name+' exists');
  let i=html.indexOf('{',m.index),depth=0,j=i;
  for(;j<html.length;j++){if(html[j]==='{')depth++;else if(html[j]==='}'){depth--;if(!depth)break;}}
  return html.slice(m.index,j+1);
}

function harness(callImpl,{preview=false}={}){
  const calls=[];
  const ctx={
    teacherPreview:preview,markingComplete:false,activeLaunchId:'L1',myStudentId:'s1',allCompletions:{},
    finishFailed:false,finishFailedMessage:'',console:{warn(){},error(){}},renders:0,
    callStudentQuiz:async(a,p)=>{calls.push([a,p]);return callImpl(calls.length);},
    refreshActiveLaunch:async()=>{},renderAssigned(){},listenForHistory:async()=>{},
    document:{getElementById:()=>null},render(){ctx.renders++;}
  };
  vm.createContext(ctx);
  vm.runInContext(grab('markCompletion')+'\n'+grab('finishQuiz')+'\n'+grab('finishRetryText'),ctx);
  return {ctx,calls};
}
const err=(status,message)=>Object.assign(new Error(message),{status});

test('a failed save shows the retry message and the next press tries again',async()=>{
  const {ctx,calls}=harness(n=>{if(n===1)throw err(503,'The quiz could not connect. Check your internet and try again.');return {ok:true,completion:{pct:90}};});
  await ctx.finishQuiz();
  assert.equal(ctx.finishFailed,true);
  assert.match(ctx.finishRetryText(),/didn't finish saving/);
  assert.match(ctx.finishRetryText(),/could not connect/);
  assert.match(ctx.finishRetryText(),/Press Finish quiz again/);
  await ctx.finishQuiz();
  assert.equal(ctx.finishFailed,false,'retry succeeds and clears the message');
  assert.equal(calls.length,2);
  assert.deepEqual(ctx.allCompletions.L1.s1,{pct:90});
});

test('"already saved/completed" counts as success, not a failure',async()=>{
  for(const msg of ['This quiz has already been completed.','An answer is already saved for this question.']){
    const {ctx}=harness(()=>{throw err(409,msg);});
    await ctx.finishQuiz();
    assert.equal(ctx.finishFailed,false,msg);
  }
  const {ctx}=harness(()=>({ok:true,alreadyCompleted:true,completion:{pct:50}}));
  await ctx.finishQuiz();
  assert.equal(ctx.finishFailed,false);
});

test('other 409/400 errors are still failures',async()=>{
  const {ctx}=harness(()=>{throw err(409,'Answer every question before finishing.');});
  await ctx.finishQuiz();
  assert.equal(ctx.finishFailed,true);
});

test('a double press sends only one complete request (no duplicate attempt)',async()=>{
  let release;const gate=new Promise(r=>{release=r;});
  const {ctx,calls}=harness(async()=>{await gate;return {ok:true,completion:{pct:100}};});
  const a=ctx.finishQuiz(),b=ctx.finishQuiz();
  release();await Promise.all([a,b]);
  assert.equal(calls.length,1);
  assert.equal(ctx.finishFailed,false,'the second press is not reported as a failure');
});

test('the page keeps the retry message through re-renders and leaves the button usable',()=>{
  const rf=grab('renderFinish');
  assert.match(rf,/finishFailed\?finishRetryText\(\)/);
  assert.match(rf,/classList\.toggle\('bad',finishFailed\)/);
  assert.match(html,/#finishNote\.bad\{/);
  assert.doesNotMatch(grab('markCompletion'),/catch\(e\)\{console\.warn\(e\);\}/,'the old silent catch is gone');
});
