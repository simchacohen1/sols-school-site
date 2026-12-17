'use strict';
// Live bug, 17 Dec 2026: the teacher shared from a Class Pointer tab that only watches. That tab has no lesson, so the whiteboard and the
// Interactive he opened there reached nobody ("0/9 see it"). The rule: the tab that shares runs the lesson, whichever was opened first; a tab
// that only watches Student Screens never takes it and never disturbs the boys. Run: node --test tests/class-pointer-teach-from-second-tab.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',f),'utf8').replace(/\r\n/g,'\n');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=3000)=>{const end=Date.now()+ms;while(!f()&&Date.now()<end)await sleep(10);assert.ok(f(),'in time: '+f)};
function makeHub(){
  const all=[];
  return class{constructor(name){this.name=name;all.push(this)}postMessage(data){const copy=structuredClone(data);for(const c of all)if(c!==this&&c.name===this.name)setTimeout(()=>c.onmessage?.({data:copy}),0)}};
}
function el(tag){
  const e={tag,children:[],style:{},attrs:{},on:{},setAttribute(k,v){e.attrs[k]=v},addEventListener(t,f){e.on[t]=f},append(...c){for(const x of c){x.parent=e;e.children.push(x)}},remove(){const p=e.parent;if(p)p.children.splice(p.children.indexOf(e),1)},focus(){}};
  return e;
}
const find=(e,f)=>{for(const c of e.children){if(f(c))return c;const x=find(c,f);if(x)return x}return null};
// A teacher tab with the real teacher-tabs.js and teach-here.js; the few lines of classroom.js that start and end a lesson are played here.
function tab(Channel,url,log,name){
  const on={win:{},doc:{}},body=el('body'),buttons={shareScreen:{disabled:true},openBrowserTab:{disabled:true}},sent=[],presence=new Map();let started=false,kind=null,boards=null;
  const add=where=>(t,f)=>{(on[where][t]=on[where][t]||[]).push(f)};
  const location={href:url},history={state:null,replaceState(_s,_t,u){location.href=u}};
  const document={body,createElement:el,getElementById:id=>buttons[id]||null,querySelector:()=>({click(){log.push(name+' leaves Student Screens');boards=null}}),addEventListener:add('doc'),dispatchEvent(e){for(const f of on.doc[e.type]||[])f(e)}};
  const window={B3_APP_CONTEXT:{workspaceId:'ws'},addEventListener:add('win'),ClassPointerDashboard:{setStudentScreenSharing:async()=>{log.push(name+' own record')}},
    ClassPointerBoards:{workspace:()=>boards,studentJoined(){},studentLeft(){}},FTTSavedWork:{auto:{flush:async()=>{log.push(name+' saved')}}}};
  window.ClassPointerBridge={started:()=>started||window.ClassPointerTeacherTabs.isCompanion(),status(){},presence:()=>presence,members:()=>new Map(),send:(c,m)=>sent.push(m.type+':'+(m.mode||m.on)),lessonKind:()=>kind};
  class CustomEvent{constructor(type,o){this.type=type;this.detail=o&&o.detail}}
  const ctx=vm.createContext({window,document,location,history,URL,BroadcastChannel:Channel,setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},CustomEvent,Event:CustomEvent});
  vm.runInContext(read('teach-here.js'),ctx);vm.runInContext(read('teacher-tabs.js'),ctx);
  const tabs=window.ClassPointerTeacherTabs;
  const start=async()=>{if(await tabs.probe()){tabs.becomeCompanion();log.push(name+' watches');return}started=true;log.push(name+' runs the lesson')};
  document.addEventListener('class-pointer-teach-here',()=>void start());
  document.addEventListener('class-pointer-taken-over',e=>{assert.equal(e.detail.quiet,true,'no "taken over" message in his own tab');started=false;kind=null;tabs.ownerEnded();e.detail.ended(sleep(30).then(()=>log.push(name+' ended')))});
  document.addEventListener('class-pointer-watch-only',e=>{assert.equal(e.detail.ok,true);void start()});
  return{window,tabs,document,location,buttons,sent,presence,start,shows(k){kind=k},boards(b){boards=b},owns:()=>started&&!tabs.isCompanion(),watches:()=>tabs.isCompanion(),
    click(what='whiteboard'){const b={matches:()=>what==='screen',click(){log.push(name+' opens '+what)}};const e={target:{closest:()=>what?b:null},stopped:false,preventDefault(){},stopImmediatePropagation(){e.stopped=true}};for(const f of on.win.click)f(e);return e.stopped},
    dialog:()=>body.children[0]||null,CustomEvent};
}
const A='https://sols.tools/class-pointer-prototype/classroom.html?dashboard=teacher&class=C1',B=A+'&view=screens';

test('Student Screens was opened first: sharing from the second tab moves the lesson there with no question, and the first tab goes on watching',async()=>{
  const Hub=makeHub(),log=[],screens=tab(Hub,B,log,'screens'),share=tab(Hub,A,log,'share');
  await screens.start();screens.boards('screens');await share.start();log.length=0;
  assert.equal(share.click(),true,'not opened for nobody');
  await until(()=>share.owns()&&screens.watches());await until(()=>log.includes('share opens whiteboard'));
  assert.equal(share.dialog(),null,'no question: the first tab was not sharing');
  assert.ok(log.indexOf('screens saved')<log.indexOf('screens ended')&&log.indexOf('screens ended')<log.indexOf('share runs the lesson'),log.join(', '));
  assert.equal(log.filter(x=>/opens/.test(x)).length,1,'what he clicked opens once');
  await share.window.ClassPointerDashboard.setStudentScreenSharing(true);assert.ok(log.includes('share own record'),'it writes its own lesson record again');
});
test('the sharing tab stays in charge: the other tab must be told "yes", and Cancel changes nothing',async()=>{
  for(const busy of ['shows','boards']){
    const Hub=makeHub(),log=[],one=tab(Hub,A,log,'one'),two=tab(Hub,B,log,'two');
    await one.start();one[busy](busy==='shows'?'whiteboard':'boards');await two.start();log.length=0;
    two.click();await until(()=>two.dialog());
    find(two.dialog(),x=>x.textContent==='Cancel').on.click();await sleep(60);
    assert.equal(two.dialog(),null);assert.deepEqual(log,[]);assert.ok(one.owns()&&two.watches());
    two.click();await until(()=>two.dialog());find(two.dialog(),x=>x.id==='cpTeachHereYes').on.click();
    await until(()=>two.owns()&&one.watches());
    assert.equal(two.location.href,A,'a refresh opens it as the teaching tab');
  }
});
test('the lesson can go back and forth between the two tabs',async()=>{
  const Hub=makeHub(),log=[],one=tab(Hub,A,log,'one'),two=tab(Hub,A,log,'two');await one.start();await two.start();
  two.click();await until(()=>two.owns()&&one.watches());await sleep(50);
  one.click();await until(()=>one.owns()&&two.watches());
});
test('a tab that only watches never asks for the lesson, whatever it opens, closes or refreshes',async()=>{
  const Hub=makeHub(),log=[],share=tab(Hub,A,log,'share'),screens=tab(Hub,B,log,'screens');
  await share.start();share.shows('whiteboard');await screens.start();log.length=0;
  assert.equal(screens.click(''),false,'its other buttons work as before');screens.tabs.leave();
  const again=tab(Hub,B,log,'again');await again.start();
  assert.ok(share.owns()&&again.watches());assert.deepEqual(log,['again watches']);
  assert.equal(share.click(),false,'the sharing tab itself is never asked');
});
test('opening or closing Student Screens in the watching tab never takes the boys off their own whiteboards',async()=>{
  const Hub=makeHub(),share=tab(Hub,A,[],'share'),screens=tab(Hub,B,[],'screens');
  await share.start();share.presence.set('b',{id:'b',admitted:true,presence:true,name:'Boy',connection:{open:true,peer:'b'}});await screens.start();await until(()=>screens.presence.size===1);
  const boy=screens.presence.get('b').connection;share.boards('boards');
  boy.send({type:'board-mode',on:true,mode:'screens'});boy.send({type:'board-mode',on:false});boy.send({type:'mirror-ctl',level:'light',on:'x'});await sleep(60);
  assert.deepEqual(share.sent,['mirror-ctl:x'],'he still sees their screens');
  share.boards(null);boy.send({type:'board-mode',on:true,mode:'screens'});await sleep(60);assert.equal(share.sent.length,2);
});
test('sharing the whole screen waits for the lesson, and its button is usable in the second tab',async()=>{
  const Hub=makeHub(),log=[],one=tab(Hub,B,log,'one'),two=tab(Hub,A,log,'two');await one.start();await two.start();
  assert.equal(two.buttons.shareScreen.disabled,false);
  two.click('screen');await until(()=>log.includes('two opens screen'));assert.ok(log.indexOf('two runs the lesson')<log.indexOf('two opens screen'));
});
test('a board shown from the watching tab any other way moves the lesson too; closing one does not',async()=>{
  const Hub=makeHub(),one=tab(Hub,B,[],'one'),two=tab(Hub,A,[],'two');await one.start();await two.start();
  two.document.dispatchEvent(new two.CustomEvent('class-pointer-document-presentation',{detail:{stream:null}}));await sleep(60);assert.ok(one.owns());
  two.document.dispatchEvent(new two.CustomEvent('class-pointer-document-presentation',{detail:{stream:{}}}));await until(()=>two.owns()&&one.watches());
});
test('wiring: classroom.js starts, ends and watches on these events, and an Interactive opens once the lesson is here',()=>{
  const page=read('classroom.html'),js=read('classroom.js'),mode=read('interactive-mode.js');
  assert.match(page,/teach-here\.js\?v=/);
  assert.match(js,/'class-pointer-teach-here',\(\)=>\{if\(isTeacher\)void startClass\(\)\}/);
  assert.match(js,/const ended=endClass\(\);if\(event\?\.detail\?\.quiet!==true\)showTakenOver\(event&&event\.detail\);event\?\.detail\?\.ended\?\.\(ended\)/);
  assert.match(js,/'class-pointer-watch-only'[\s\S]{0,400}startClass\(\)\)\.then\(\(\)=>\{if\(window\.ClassPointerTeacherTabs\?\.isCompanion\?\.\(\)\)openStudentScreensTab\(\)/);
  assert.match(js,/startButton\.hidden=true;if\(new URL\(location\.href\)\.searchParams\.get\('view'\)==='screens'\)openStudentScreensTab\(\);/,'Teacher Home’s Student Screens button opens on Student Screens, also beside a lesson');
  for(const fn of ['async function openSaved(file){','async function open(opts){'])assert.match(mode.slice(mode.indexOf(fn),mode.indexOf(fn)+260),/ClassPointerTeachHere\?\.ask\(\(\)=>void open/,fn);
});

test('the tab that gave the lesson away really opens Student Screens, also when its button still looks selected from before',async()=>{
  const js=read('classroom.js'),fn=js.slice(js.indexOf('function openStudentScreensTab'),js.indexOf('async function requestEveryoneToShare'));
  let ready=false,open=null,clicks=0;const button={getAttribute:()=>'true',click(){clicks++;if(ready)open='screens'}};
  vm.runInNewContext(fn+';openStudentScreensTab()',{started:false,window:{ClassPointerTeacherTabs:{isCompanion:()=>true},ClassPointerBoards:{workspace:()=>open}},document:{querySelector:()=>button},setTimeout:f=>setTimeout(f,5)});
  await sleep(40);assert.equal(open,null);ready=true;await until(()=>open==='screens');
  await sleep(30);const at=clicks;await sleep(40);assert.equal(clicks,at,'and then it stops');
});

// ---------- "Not seeing it" named Shorashim and My Island although they were closed ----------
test('a boy behind the lock is named as behind the lock, not as if he was in the activity',()=>{
  const Core=require('../class-pointer-prototype/interactive-core.js');
  const boy=(id,o)=>({id,admitted:true,studentId:id,name:id,connection:{open:true},lookAt:1,...o});
  const text=m=>Core.seeSummary(Core.roster([m]),{},{},Date.now()).notYet[0].text;
  assert.equal(text(boy('a',{activity:'My Island',closed:true})),'on another page: My Island (closed, he sees the lock)');
  assert.equal(text(boy('b',{activity:'Shorashim',closed:false})),'on another page: Shorashim');
  assert.equal(text(boy('c',{activity:'Shorashim'})),'on another page: Shorashim','an older copy of his page does not say');
  assert.equal(Core.roster([boy('d',{activity:'Class Pointer',closed:true})])[0].page,undefined);
  assert.match(read('activity-share.js'),/type:'tab-state'[^\n]*closed:window\.B3GameGate\?\.isLocked\?\.\(\)===true/);
  assert.match(read('classroom.js'),/member\.closed=message\.closed===true/);
});
test('the teaching tab was closed and only the watching tab is left: sharing there starts the lesson at once, with no question',async()=>{
  // Live 17 Dec 2026, 11:19: the lesson's tab was closed, the one tab left kept watching, and what he shared there reached nobody.
  const Hub=makeHub(),log=[],one=tab(Hub,A,log,'one'),two=tab(Hub,A,log,'two');
  await one.start();one.shows('whiteboard');await two.start();await sleep(20);
  one.document.dispatchEvent({type:'class-pointer-taken-over',detail:{quiet:true,ended(){}}});   // the tab closes: its lesson ends
  await until(()=>two.tabs.ownerClosed());log.length=0;
  assert.ok(two.watches(),'it still only watches until he shares');
  const from=Date.now();two.click();
  await until(()=>two.owns()&&log.includes('two opens whiteboard'),4000);
  assert.ok(Date.now()-from<4000,'nobody is waited for');
  assert.equal(two.dialog(),null,'no question');
});
test('the teaching tab was only refreshed: the watching tab does not take over, and it is no longer "closed" once the lesson is back',async()=>{
  const Hub=makeHub(),log=[],one=tab(Hub,A,log,'one'),two=tab(Hub,B,log,'two');
  await one.start();await two.start();await sleep(20);one.tabs.ownerEnded();await until(()=>two.tabs.ownerClosed());
  assert.ok(two.watches());
  new Hub(two.tabs.channelName).postMessage({t:'roster',from:'lesson tab again',list:[]});
  await until(()=>!two.tabs.ownerClosed());assert.ok(two.watches());
});
