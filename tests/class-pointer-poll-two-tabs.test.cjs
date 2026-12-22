'use strict';
// Live 22 Dec 2026 (B3 ET): a poll sent from the teacher's second Class Pointer tab (Student Screens) reached no boy, and nothing said so.
// Here the real poll.js and teacher-tabs.js run in two tabs. Run: node --test tests/class-pointer-poll-two-tabs.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dir=path.join(__dirname,'..','class-pointer-prototype'),Core=require(path.join(dir,'poll-core.js'));
const read=f=>fs.readFileSync(path.join(dir,f),'utf8'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
function makeHub(){const all=[];return class{constructor(name){this.name=name;all.push(this)}postMessage(d){const copy=structuredClone(d);for(const c of all)if(c!==this&&c.name===this.name)setTimeout(()=>c.onmessage?.({data:copy}),0)}}}
function node(tag){
  const n={tagName:String(tag).toUpperCase(),children:[],parentElement:null,style:{},dataset:{},nodeType:1,text:'',open:false,
    classList:{add(){},remove(){},toggle(){},contains:()=>false},
    append(...c){for(const x of c)if(x&&typeof x==='object'){x.parentElement=n;n.children.push(x)}},replaceChildren(...c){n.children=[];n.append(...c)},
    value:'',setAttribute(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],focus(){},remove(){},
    showModal(){n.open=true},show(){n.open=true},close(){n.open=false},
    set textContent(v){n.text=v},get textContent(){return n.text+n.children.map(c=>c.textContent).join(' ')}};
  return n;
}
let ids=0;const made=[];
function teacherTab(Channel){
  const heard={},on=(t,f)=>(heard[t]||(heard[t]=[])).push(f),fire=t=>(heard[t]||[]).forEach(f=>f({type:t}));
  const body=node('body'),presence=new Map(),marks=[];let started=false;
  const document={body,head:node('head'),fullscreenElement:null,currentScript:{src:'https://x/poll.js'},createElement:node,createTextNode:t=>({textContent:t,children:[]}),getElementById:()=>null,addEventListener:on,dispatchEvent:e=>fire(e.type)};
  const Ev=function(type){this.type=type};
  const timers=[],window={B3_APP_CONTEXT:{workspaceId:'w'},ClassPointerPollCore:Core,addEventListener:(t,f)=>on('w:'+t,f),B3UsageLog:{mark:c=>marks.push(c)},
    ClassPointerDashboard:{students:async()=>[{id:'s1',name:'Boy One'},{id:'s2',name:'Boy Two'}]}};
  window.ClassPointerBridge={isTeacher:true,presence:()=>presence,members:()=>new Map(),status(){},send:(c,m)=>c.send(m),started:()=>started||window.ClassPointerTeacherTabs.isCompanion()};
  const ctx={window,document,location:{href:'https://x/classroom.html?class=C'},URL,BroadcastChannel:Channel,setTimeout:(f,ms)=>{const t=setTimeout(f,ms);timers.push(t);return t},clearTimeout,setInterval:()=>0,clearInterval(){},CustomEvent:Ev,Event:Ev,crypto:{randomUUID:()=>'poll-'+(++ids)},console};
  vm.createContext(ctx);vm.runInContext(read('teacher-tabs.js'),ctx);vm.runInContext(read('poll.js'),ctx);
  const find=(n,f)=>{if(f(n))return n;for(const c of n.children||[]){const r=find(c,f);if(r)return r}return null};
  const dialog=()=>find(body,n=>n.tagName==='DIALOG'),press=text=>find(dialog(),n=>n.tagName==='BUTTON'&&n.text===text).onclick();
  const t={window,presence,marks,tabs:window.ClassPointerTeacherTabs,poll:window.ClassPointerPoll,dialog,press,close:()=>fire('w:pagehide'),roster:()=>fire('classpointer:roster'),
    start(){started=true},async send(){t.poll.open();await press('Send');await sleep(40)},stop:()=>timers.forEach(clearTimeout)};
  made.push(t);return t;
}
test.afterEach(()=>made.splice(0).forEach(t=>t.stop()));
async function lesson(){
  const Channel=makeHub(),teach=teacherTab(Channel),screens=teacherTab(Channel);teach.start();
  const boy=i=>{const b={got:[]},m={id:'p'+i,studentId:'s'+i,name:i===1?'Boy One':'Boy Two',admitted:true,presence:true,activity:'Home',connection:{open:true,peer:'p'+i,send:x=>b.got.push(structuredClone(x))}};
    teach.presence.set(m.id,m);b.last=()=>b.got.filter(x=>x.type==='poll-state').at(-1);
    // As classroom.js does with every message of a boy: the other tabs hear it, then this tab's own poll.
    b.vote=async choice=>{const v={type:'poll-vote',id:b.last().id,choice};teach.tabs.fromStudent(m,v);teach.poll.fromStudent(m,v);await sleep(60)};return b};
  const boys=[boy(1),boy(2)];
  assert.equal(await screens.tabs.probe(),true);screens.tabs.becomeCompanion();await sleep(60);
  return{teach,screens,boys};
}

test('a poll sent from the Student Screens tab reaches every boy, and the answers come back to it',async()=>{
  const {teach,screens,boys}=await lesson();
  await screens.send();
  for(const b of boys)assert.equal(b.last()?.open,true,'the boy has the poll');
  await boys[0].vote(0);await boys[1].vote(1);
  assert.equal(boys[0].last().choice,0,'his answer is confirmed');assert.equal(boys[1].last().choice,1);
  assert.match(screens.dialog().textContent,/2 of 2 answered/);
  assert.deepEqual(teach.marks,['po'],'the lesson record knows a poll was used');
  screens.press('End poll');await sleep(40);
  for(const b of boys)assert.equal(b.last().open,false,'ending it closes it for the boys');
});
test('a poll from the teaching tab works as before with a second tab open',async()=>{
  const {teach,screens,boys}=await lesson();
  await teach.send();await boys[0].vote(1);
  assert.equal(boys[0].last().choice,1);assert.match(teach.dialog().textContent,/1 of 2 answered/);assert.equal(screens.dialog().open,false);
});
test('a new poll in one tab ends the one in the other, which never comes back over it',async()=>{
  for(const [a,b] of [['teach','screens'],['screens','teach']]){
    const l=await lesson();
    await l[a].send();const old=l.boys[0].last().id;
    await l[b].send();const now=l.boys[0].last().id;assert.notEqual(now,old);
    assert.equal(l[a].dialog().open,false,'the old results box closes');
    l[a].roster();await sleep(40);
    assert.equal(l.boys[0].last().id,now,a+' does not send its old poll again');
    await l.boys[0].vote(0);assert.equal(l.boys[0].last().choice,0);
  }
});
test('closing the tab with the poll ends it for the boys',async()=>{
  const {screens,boys}=await lesson();
  await screens.send();screens.close();await sleep(60);
  assert.equal(boys[0].last().open,false);
});
test('teaching tab closed: the teacher is told, instead of a poll nobody gets',async()=>{
  const {teach,screens}=await lesson();
  teach.tabs.ownerEnded();await sleep(40);
  await screens.send();
  assert.match(screens.dialog().textContent,/teaching is closed/);
});
