'use strict';
// Home page stuck on "Loading…" (reported by 11 boys, 14-15 Dec 2026). A boy already signed in in this tab went through three
// server sign-in calls in a row, some steps had no time limit, and any hiccup showed him the sign-in form or nothing at all.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../index.html','utf8').replace(/\r\n/g,'\n');
const block=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>0&&j>i,a);return html.slice(i,j);};
const TOKEN='synthetic-token';
function fixture({auth,enter,pin='synthetic-pin'}={}){
  const saved=new Map([['b3Games_studentId','boy_one'],['b3Games_studentName','Boy One'],['b3Games_studentClass','alpha'],...(pin?[['b3Games_classPin',pin]]:[])]);
  const calls=[],entered=[],timers=[],nodes=new Map();let pending=true,dbReads=0;
  const el=id=>{if(!nodes.has(id)){const c=new Set(),h={textContent:''};nodes.set(id,{value:'',textContent:'',kids:[],appendChild(k){this.kids.push(k)},h,classList:{add:x=>c.add(x),remove:x=>c.delete(x),contains:x=>c.has(x)},querySelector:()=>h});}return nodes.get(id);};
  const ctx=vm.createContext({isAuthorizedTeacher:false,isStudentPreview:false,previewStudentId:'',myStudentId:'',myClassId:'',studentAccessRevoked:false,workspaceId:'b3-2026',studentClassChoices:[],
    isGuest:()=>false,settingsApi:{getActingStudent:()=>null},el,console:{warn(){}},renderStudentAccess(){},
    sessionStorage:{getItem:k=>saved.get(k)||null,removeItem:k=>saved.delete(k)},
    document:{querySelectorAll:()=>[],createElement:()=>({}),documentElement:{classList:{remove:()=>{pending=false;}}}},
    db:{ref:()=>({once:()=>{dbReads++;return new Promise(()=>{});}})},
    setTimeout:(fn,ms)=>{const t={fn,ms,on:true};timers.push(t);return t;},clearTimeout:t=>{if(t)t.on=false;},
    studentAuthCall:async(body,ms)=>{calls.push(body);assert.ok(ms<=15000,'has a short time limit');return (auth||(()=>({ok:true,id:'boy_one',name:'Boy One',classId:body.classId||'beta',classChoices:[{id:'alpha',name:'Alpha'}],customToken:TOKEN})))(body,calls.length);},
    enterStudent:async r=>{if(enter)await enter(entered.length);entered.push(r);}});
  vm.runInContext(block('  function setLoginMsg(','  function studentHasOverride(')+block('  async function restoreStudent(){','  async function switchStudent('),ctx);
  return{ctx,saved,calls,entered,timers,el,restore:()=>vm.runInContext('restoreStudent()',ctx),get pending(){return pending},get dbReads(){return dbReads}};
}
const fail=(status,message='x')=>()=>{throw Object.assign(new Error(message),{status});};

test('one server call opens a saved sign-in, its token is reused, and no database read can hold it up',async()=>{
  const f=fixture();await f.restore();
  assert.equal(f.calls.length,1);
  assert.deepEqual({...f.calls[0]},{action:'login',name:'boy_one',pin:'synthetic-pin',classId:'alpha'});
  assert.equal(f.entered[0].customToken,TOKEN);assert.equal(f.entered[0].classId,'alpha');assert.equal(f.dbReads,0);
  assert.equal(f.ctx.__b3RestoringStudent,false);
});
test('a connection failure says so, keeps the passcode, and tries again by itself',async()=>{
  const f=fixture({auth:(b,n)=>{if(n===1)throw new Error('slow');return{ok:true,id:'boy_one',name:'Boy One',classId:'alpha',classChoices:[],customToken:TOKEN};}});
  await f.restore();
  assert.equal(f.el('loginCard').h.textContent,"Can't reach the server");assert.match(f.el('loginMsg').textContent,/do not need to sign in again/);
  assert.equal(f.el('loginMsg').kids[0].textContent,'Try again');assert.equal(f.pending,false);assert.ok(f.saved.has('b3Games_classPin'));
  assert.equal(f.ctx.__b3RestoringStudent,true,'the sign-in form stays away while it keeps trying');
  const retry=f.timers.filter(t=>t.on);assert.equal(retry.length,1);retry[0].fn();await new Promise(r=>setImmediate(r));
  assert.equal(f.entered.length,1);assert.equal(f.ctx.__b3RestoringStudent,false);assert.equal(f.timers.filter(t=>t.on).length,0);
});
test('a class that could not be read is a connection failure too, never a sign-in form',async()=>{
  const f=fixture({enter:fail(undefined)});await f.restore();
  assert.equal(f.el('loginCard').h.textContent,"Can't reach the server");assert.ok(f.saved.has('b3Games_classPin'));
});
test('after 5 seconds the boy is told his internet is slow',async()=>{
  let go;const f=fixture({auth:()=>new Promise(r=>go=()=>r({ok:true,id:'boy_one',classId:'alpha',classChoices:[],customToken:TOKEN}))});
  const p=f.restore();const t=f.timers.find(x=>x.ms===5000);assert.ok(f.pending);t.fn();
  assert.equal(f.pending,false);assert.match(f.el('loginMsg').textContent,/internet is slow/);go();await p;assert.equal(f.entered.length,1);
});
test('only a real refusal asks for the passcode again',async()=>{
  for(const status of [401,403]){const f=fixture({auth:fail(status)});await f.restore();assert.equal(f.saved.has('b3Games_classPin'),false);assert.equal(f.entered.length,0);assert.match(f.el('loginMsg').textContent,/sign in once more/i);}
  for(const status of [429,500,undefined]){const f=fixture({auth:fail(status)});await f.restore();assert.ok(f.saved.has('b3Games_classPin'));}
});
test('a boy moved out of his saved class starts in one he is still in',async()=>{
  const f=fixture({auth:b=>{if(b.classId)throw Object.assign(new Error('x'),{status:403});return{ok:true,id:'boy_one',classId:'beta',classChoices:[{id:'beta',name:'Beta'}],customToken:TOKEN};}});
  await f.restore();assert.equal(f.entered[0].classId,'beta');
});
test('an answer for a different student never opens the page',async()=>{
  const f=fixture({auth:()=>({ok:true,id:'boy_two',classId:'alpha',customToken:TOKEN})});await f.restore();assert.equal(f.entered.length,0);
});
test('the page keeps the sign-in form away during a restore, and reads the class before changing the page',()=>{
  assert.match(html,/if\(!myStudentId&&globalThis\.__b3RestoringStudent\)return;\n\s*if\(studentAccessRevoked/);
  const enter=block('  async function enterStudent(r){','  function wrongPasscodeAttemptsKey(');
  assert.ok(enter.indexOf('readOnce(classPath')<enter.indexOf('myStudentId=r.id'));assert.doesNotMatch(enter,/myClassRecord=null/);
});
