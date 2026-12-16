'use strict';
// A boy already inside a tool must not get the "Checking…" cover when one of the regular access refreshes
// (every 10 s) hits a brief network blip. Seen on staging (Davening, boy 2). The page keeps the last good decision instead;
// a boy who was never let in still gets the message (fail closed).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const src=fs.readFileSync('game-gate.js','utf8').replace(/\r\n/g,'\n');
const m=src.match(/\n  function checkNow\(\) \{[\s\S]*?\n  \}\n/);
assert.ok(m,'checkNow exists');

function makeGate(){
  const log=[];
  const ctx={
    Promise,URLSearchParams,console:{warn(){}},
    location:{search:''},sessionStorage:{getItem(){return '';}},
    window:{B3StudentTools:{},FTTFollowStudent:{allowsLockedActivity:async()=>false}},
    setTimeout(){return 1;},clearTimeout(){},
    schoolClockReady:async()=>{},isGuestPreview:()=>false,storedTeacherBypass:()=>false,verifiedTeacherAccess:null,
    loadOneScript:async()=>{},startFollowTeacherListener:()=>{},getStoredStudentId:()=>'boy1',
    databaseUrl:()=>'https://db',SETTINGS_PATH:'s',gameId:'davening',
    requestInFlight:false,refreshRequested:false,followActivityOpen:false,recheckPending:false,
    lastSettings:null,studentActive:false,studentClassId:'',assignedClass:null,failedCheckRetryTimer:0,FAILED_CHECK_RETRY_MS:4000,
    net:'ok',
    decide(s){ctx.lastSettings=s;log.push('decide:'+(ctx.studentActive?ctx.studentClassId:'none'));},
    showClosed(t){log.push('closed:'+t);},showWaiting(){log.push('waiting');},signInSetupFailed:false,lastCheckRefused:false,watchTeacherAccess(){},showOpen(){log.push('open');},
  };
  ctx.fetchJson=async()=>{if(ctx.net!=='ok')throw new Error('Access check timed out');return {};};
  // Like the real one: reset first, then read (a read can fail part way).
  ctx.resolveStudentClass=async()=>{ctx.studentActive=false;ctx.assignedClass=null;ctx.studentClassId='';
    await ctx.fetchJson('profile');ctx.studentClassId='et';ctx.assignedClass={active:true};ctx.studentActive=true;return 'et';};
  vm.createContext(ctx);
  vm.runInContext(m[0]+';globalThis.checkNow=checkNow;',ctx);
  const run=async()=>{ctx.checkNow();for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));};
  return {ctx,log,run};
}

test('a failed refresh keeps a boy who was already let in on the page',async()=>{
  const {ctx,log,run}=makeGate();
  await run();
  assert.deepEqual(log,['decide:et']);
  ctx.net='blip';
  await run();
  assert.deepEqual(log,['decide:et','decide:et'],'no "Checking…" cover for a brief blip');
  assert.equal(ctx.studentActive,true);
  assert.equal(ctx.studentClassId,'et');
  assert.deepEqual(ctx.assignedClass,{active:true});
});

test('a boy never let in still sees the message when the first check fails',async()=>{
  const {ctx,log,run}=makeGate();
  ctx.net='blip';
  await run();
  assert.deepEqual(log,['waiting']);
});

test('right after Back/Forward a failed read still keeps the cover (no stale decision)',async()=>{
  const {ctx,log,run}=makeGate();
  await run();
  ctx.net='blip';ctx.recheckPending=true;
  await run();
  assert.deepEqual(log,['decide:et','waiting']);
});
