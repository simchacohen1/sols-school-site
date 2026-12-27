'use strict';
// Student Screens: a tile always shows the page and tab the boy is on now, or says how old its picture is (owner, 16 Dec 2026: tiles kept
// showing Davening after the boys moved on). Run: node tests/student-screens-follow-boy.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cut=(src,from,to)=>{const a=src.indexOf(from),b=src.indexOf(to,a);assert.ok(a>=0&&b>a,from);return src.slice(a,b)};
const el=()=>({style:{},setAttribute(){},appendChild(){},remove(){},closest(){return null}});

function boyPage(){
  const recs=[],full=[];
  const record=o=>{recs.push(o);return()=>{}};record.takeFullSnapshot=()=>full.push(1);
  const window={rrweb:{record},addEventListener(){}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-student.js'},documentElement:el(),head:el(),createElement:el,querySelectorAll:()=>[],addEventListener(){},removeEventListener(){}};
  const ctx={window,document,URL,JSON,Blob,Response,CompressionStream,setTimeout,clearTimeout,setInterval,clearInterval,Promise,Uint8Array,Date,Array};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-student.js'),ctx);
  return{recs,full,api:window.ClassPointerLiveMirrorStudent};
}
const unpack=async m=>JSON.parse(m.c?await new Response(new Blob([m.d]).stream().pipeThrough(new DecompressionStream('gzip'))).text():m.d);

test('a very big page (Halacha, about 6 MB) sends its picture once, instead of starting over for ever',async()=>{
  const p=boyPage(),sent=[];
  await p.api.ask('light',m=>sent.push(m));
  const emit=p.recs[0].emit;
  emit({type:4,timestamp:1,data:{}});emit({type:2,timestamp:2,data:{node:'x'.repeat(6000000)}});
  await sleep(1500);
  assert.equal(p.recs.length,1,'the recording was not restarted');
  assert.equal(sent.length,1);
  assert.deepEqual((await unpack(sent[0])).map(e=>e.type),[4,2]);
  emit({type:3,timestamp:3,data:{source:0}});await sleep(800);
  assert.equal(sent.length,2,'and later changes follow it');
  await p.api.ask('off');
});
test('a full picture replaces the changes still waiting before it, and keeps the canvas pictures',async()=>{
  const p=boyPage(),sent=[];
  await p.api.ask('light',m=>sent.push(m));
  const emit=p.recs[0].emit;
  emit({type:3,timestamp:1,data:{source:0}});emit({type:5,timestamp:2,data:{tag:'b3-canvas'}});emit({type:4,timestamp:3,data:{}});emit({type:2,timestamp:4,data:{}});
  await sleep(800);
  assert.deepEqual((await unpack(sent[0])).map(e=>e.type),[4,2,5]);
  await p.api.ask('off');
});

const boards=read('class-pointer-prototype/student-boards.js');
const order=new Function(cut(boards,'  const STALE_PING_MS','  const admitted=()=>')+';return repOrder')();
const best=list=>[...list].sort(order)[0].id;
test('the tile follows the tab he turned to last; a hidden tab that joins again never takes it',()=>{
  const now=Date.now(),base={activity:'',lastPing:now,lookExact:true};
  const work={...base,id:'work',lookAt:now-60000,connectedAt:now-70000,lookedAt:now};
  const davening={...base,id:'davening',lookAt:0,lookedAt:now-60000,connectedAt:now-500};
  assert.equal(best([davening,work]),'work');
  assert.equal(best([{...davening,lookAt:now-1000},work]),'davening','he turned back to Davening');
  assert.equal(best([{...davening,lookAt:now-300000},work]),'work','two windows side by side: the one he clicked last, even when the other reconnects');
  assert.equal(best([{...davening},{...work,lookAt:0,lookedAt:now-5000}]),'work','all his tabs hidden: the last one he was on');
});
test('the teacher\'s page works out from his page when he turned to a tab and when he left it',()=>{
  const ctx={Date,Number,Math,window:{}};vm.createContext(ctx);
  vm.runInContext(cut(read('class-pointer-prototype/classroom.js'),'function noteTabLook','function cleanActivity'),ctx);
  const m={lookAt:Date.now()},near=(a,b)=>assert.ok(Math.abs(a-b)<1000,a+' vs '+b);
  ctx.noteTabLook(m,{visible:true,focused:true,ago:60000,left:null});near(m.lookAt,Date.now()-60000);assert.equal(m.lookExact,true);assert.equal(m.tabVisible,true);
  m.lookAt=0;ctx.noteTabLook(m,{visible:false,focused:false,ago:90000,left:30000});assert.equal(m.lookAt,0);near(m.lookedAt,Date.now()-30000);assert.equal(m.tabVisible,false);
});

const age=(()=>{
  const env={LM:{},window:{},isBlocked:()=>false,excluded:()=>false,streamOf:()=>null,STALE_PING_MS:12000};
  env.window.ClassPointerLiveMirror={pictureFrom:()=>env.from};
  const fn=new Function('env','with(env){'+cut(boards,'  const agoText=','  function showAges()')+';return pictureAge}')(env);
  return(from,tile,m,now)=>{env.from=from;return fn(tile,m,now)};
})();
test('an old picture says how old it is; a current one says nothing',()=>{
  const now=1e12,m={id:'new',lastPing:now,tabVisible:true},tile={goodAt:0,heldAt:0};
  assert.equal(age('new',tile,m,now),'');assert.equal(tile.goodAt,now);
  // He went to another page, and its picture has not come.
  assert.equal(age('old',tile,m,now+500),'');assert.equal(age('old',tile,m,now+2000),'➡️ Opening next page…','a normal page change is not called old, and not shown as live either');
  assert.equal(age('old',tile,{...m,lastPing:now+20000},now+20000),'🕒 Old picture · 20 sec ago');
  assert.equal(age('old',tile,{...m,lastPing:now+125000},now+125000),'🕒 Old picture · 2 min ago');
  assert.equal(age('new',tile,{...m,lastPing:now+130000},now+130000),'','the new page came');
  assert.equal(age('new',tile,{...m,lastPing:now+250000,tabVisible:false,lookedAt:now+130000},now+250000),'👀 Left sols.tools · 2 min ago');
  // His page is in the background and pings only now and then: he left, his connection is not lost (23 Dec 2026).
  assert.equal(age('new',tile,{...m,lastPing:now+210000,tabVisible:false,lookedAt:now+130000},now+250000),'👀 Left sols.tools · 2 min ago');
  assert.match(age('new',tile,{...m,lastPing:now+210000},now+250000),/^🔄 Reconnecting…/,'a page he is on that went silent');
  assert.match(age('new',{...tile,heldAt:now+130000},m,now+190000),/^🔄 Reconnecting… · 1 min ago$/);
});

test('opening a tile large draws his last picture again (a moved frame is emptied by the browser)',async()=>{
  const made=[],node=()=>({style:{},children:[],appendChild(c){c.parent=this;this.children.push(c)},remove(){},setAttribute(){},clientWidth:200,clientHeight:112});
  class Replayer{constructor(){this.events=[];this.wrapper={style:{}};made.push(this)}startLive(){}on(){}addEvent(e){this.events.push(e.type)}}
  const window={rrweb:{Replayer}},document={currentScript:{src:'https://sols.tools/a.js'},createElement:node,head:node(),hidden:false,dispatchEvent(){}};
  const ctx={window,document,URL,JSON,Event:function(){},setTimeout,clearTimeout,Promise,Uint8Array,Number,Array,Date,Math};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-teacher.js'),ctx);
  const LM=window.ClassPointerLiveMirror,m={id:'p1',studentId:'a'},tile=node(),large=node();
  LM.attach(m,tile,false);
  LM.fromStudent(m,{type:'mirror-data',c:0,d:JSON.stringify([{type:4,timestamp:1,data:{}},{type:2,timestamp:2,data:{}}])});await sleep(600);
  LM.fromStudent(m,{type:'mirror-data',c:0,d:JSON.stringify([{type:3,timestamp:3,data:{source:0}}])});await sleep(600);
  LM.attach({id:'p2',studentId:'a'},large,true);
  assert.equal(made.length,2);assert.deepEqual(made[1].events,[4,2,3]);
  assert.equal(LM.pictureFrom(m),'p1','it is still known to be the old page\'s picture');
});
test('opened large and a fresh picture right after: no old picture is left behind under the new one',async()=>{
  const node=()=>({style:{},className:'',children:[],appendChild(c){if(c.parent)c.parent.children=c.parent.children.filter(x=>x!==c);c.parent=this;this.children.push(c)},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null},setAttribute(){},clientWidth:200,clientHeight:112});
  class Replayer{constructor(){this.wrapper={style:{}}}startLive(){}on(){}addEvent(){}}
  const window={rrweb:{Replayer}},document={currentScript:{src:'https://sols.tools/a.js'},createElement:node,head:node(),hidden:false,dispatchEvent(){}};
  const ctx={window,document,URL,JSON,Event:function(){},setTimeout,clearTimeout,Promise,Uint8Array,Number,Array,Date,Math};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-teacher.js'),ctx);
  const LM=window.ClassPointerLiveMirror,m={id:'p1',studentId:'a'},tile=node(),large=node(),roots=h=>h.children.filter(c=>c.className==='lm-root').length;
  const fresh=()=>LM.fromStudent(m,{type:'mirror-data',c:0,d:JSON.stringify([{type:4,timestamp:1,data:{}},{type:2,timestamp:2,data:{}}])});
  LM.attach(m,tile,false);fresh();await sleep(600);
  LM.attach(m,large,true);fresh();await sleep(600);
  assert.equal(roots(large),1);assert.equal(roots(tile),0);
});
test('a second teacher tab is told which tab each boy is looking at',()=>{
  const tabs=read('class-pointer-prototype/teacher-tabs.js');
  for(const k of ['lookAt','lookedAt','lookExact','tabVisible','lastPing']){assert.match(tabs,new RegExp(k+':m\\.'+k),'sent: '+k);assert.match(tabs,new RegExp(k+':row\\.'+k),'kept: '+k)}
  assert.match(tabs,/m\.t==='hb'\)\{companions\.set\(m\.from,Date\.now\(\)\);pushRoster\(true\)/,'refreshed with every heartbeat');
});
test('a second teacher tab that starts watching a boy who is already streaming gets a whole picture first, once',async()=>{
  const all=[];
  class Channel{constructor(){all.push(this)}postMessage(d){const c=structuredClone(d);for(const x of all)if(x!==this)x.onmessage?.({data:c})}}
  const sent=[],entry={id:'presence:a',studentId:'a',name:'A',admitted:true,mirrorLevel:'light',connection:{open:true}};
  const window={addEventListener(){},ClassPointerBridge:{started:()=>true,presence:()=>new Map([[entry.id,entry]]),members:()=>new Map(),send:(c,m)=>sent.push(m.level)}};
  const ctx={window,document:{dispatchEvent(){}},location:{href:'https://sols.tools/x?class=C1'},URL,BroadcastChannel:Channel,setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},CustomEvent:function(){},Event:function(){},Date,Math,Map,Set,JSON,Array,Object,String,Number,Promise};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/teacher-tabs.js'),ctx);
  const tab=new Channel(),ask=level=>tab.postMessage({t:'send',from:'t2',id:entry.id,msg:{type:'mirror-ctl',level}});
  tab.postMessage({t:'attach',from:'t2'});
  ask('light');assert.deepEqual(sent,['off','light']);
  ask('light');assert.deepEqual(sent,['off','light','light'],'the repeated ask does not start him over');
  ask('off');ask('light');assert.deepEqual(sent.slice(3),['off','off','light'],'watching again: a fresh picture again');
});
test('his page repeats which tab he is looking at with every heartbeat',()=>{
  const share=read('class-pointer-prototype/activity-share.js');
  assert.match(cut(share,'function startHeartbeat(conn){','function clearLesson'),/sendTabState\(\);\n\s*pingTimer=later\(tick,4000\)/);
  assert.match(share,/addEventListener\?\.\('visibilitychange',looked\)/);
});
test('every page a boy opens from his home page connects to the class (the Chayus Meter page did not)',()=>{
  const reg=read('shared/home-tool-registry.js'),student=reg.slice(0,reg.indexOf('act-as-student'));
  const pages=new Set(Array.from(student.matchAll(/[^a-zA-Z]href:"([^"?]+\.html)/g),m=>m[1]));
  assert.ok(pages.size>15&&pages.has('chayus-meter/index.html'));
  const linked=[...pages].filter(p=>fs.existsSync(path.join(root,p))&&!/activity-share\.js/.test(read(p)));
  assert.deepEqual(linked,[],'these pages never show on the teacher\'s tile');
});
