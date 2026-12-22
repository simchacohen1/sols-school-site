'use strict';
// Student Screens stay close to real time (owner, 22 Dec 2026): no queue of old changes on a slow line, a second try for a lost connection
// with the same pass, and tiles that say when they are behind. Run: node tests/student-screens-latency.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',f),'utf8').replace(/\r\n/g,'\n');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cut=(src,from,to)=>{const a=src.indexOf(from),b=src.indexOf(to,a);assert.ok(a>=0&&b>a,from);return src.slice(a,b)};
const el=()=>({style:{},setAttribute(){},appendChild(){},remove(){},closest(){return null}});
function boy(){
  const recs=[],record=o=>{recs.push(o);return()=>{}},window={rrweb:{record},addEventListener(){}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-student.js'},documentElement:el(),head:el(),createElement:el,querySelectorAll:()=>[],addEventListener(){},removeEventListener(){}};
  const ctx={window,document,URL,JSON,Blob,Response,CompressionStream,setTimeout,clearTimeout,setInterval,clearInterval,Promise,Uint8Array,Date,Array,Set};
  vm.createContext(ctx);vm.runInContext(read('live-mirror-student.js'),ctx);
  return{recs,api:window.ClassPointerLiveMirrorStudent};
}
const pic=(i,u,fr=0)=>({type:5,timestamp:1,data:{tag:'b3-canvas',payload:{fr,pics:[{i,w:1,h:1,u}]}}});
const events=m=>JSON.parse(m.d);

test('a slow line: nothing is added to the queue, and only the newest picture, scroll and mouse move are sent; page changes are all kept',async()=>{
  const p=boy(),sent=[],asked=[];let free=false;
  await p.api.ask('full',m=>sent.push(m),max=>{asked.push(max);return free});
  const emit=p.recs[0].emit;
  emit({type:3,timestamp:1,data:{source:0,texts:[1]}});emit(pic(0,'old'));emit(pic(1,'other canvas'));emit(pic(0,'frame',1));
  emit({type:3,timestamp:1,data:{source:3,id:5,y:10}});emit({type:3,timestamp:1,data:{source:0,texts:[2]}});emit({type:3,timestamp:1,data:{source:3,id:5,y:90}});emit({type:3,timestamp:1,data:{source:3,id:6,y:1}});emit(pic(0,'new'));
  await sleep(300);assert.equal(sent.length,0,'the line is full: he waits');assert.ok(asked.every(m=>m<=64000),'only a little may wait on the line');
  free=true;await sleep(200);
  assert.equal(sent.length,1);const list=events(sent[0]);
  assert.deepEqual(list.filter(e=>e.type===5).map(e=>e.data.payload.pics[0].u),['other canvas','frame','new']);
  assert.deepEqual(list.filter(e=>e.data.source===0).map(e=>e.data.texts[0]),[1,2]);
  assert.deepEqual(list.filter(e=>e.data.source===3).map(e=>[e.data.id,e.data.y]),[[5,90],[6,1]]);
  assert.ok(sent[0].q>=250,'it says how long the oldest change waited');assert.ok(Number.isFinite(sent[0].t));
  await p.api.ask('off');
});
test('a new page\'s first picture is sent at once, not half a second later',async()=>{
  const p=boy(),sent=[];await p.api.ask('light',m=>sent.push(m));
  p.recs[0].emit({type:4,timestamp:1,data:{}});p.recs[0].emit({type:2,timestamp:1,data:{}});await sleep(150);
  assert.equal(sent.length,1);assert.deepEqual(events(sent[0]).map(e=>e.type),[4,2]);await p.api.ask('off');
  assert.match(read('live-mirror-teacher.js'),/s\.awaitFull&&lastFull\(s\.pending\)>=0\)\{clearTimeout\(s\.timer\);s\.timer=0;flush\(s\)\}/);
});
test('while another boy is open large, a tile that is not on show sends every 3 seconds; it is quick again at once afterwards',async()=>{
  const p=boy(),sent=[];const send=m=>sent.push(m);
  await p.api.ask('light',send,null,true);
  p.recs[0].emit({type:3,timestamp:1,data:{source:0}});
  await sleep(1200);assert.equal(sent.length,0);
  await p.api.ask('light',send,null,false);await sleep(800);
  assert.equal(sent.length,1);assert.equal(p.recs.length,1,'the recording did not start over');
  await p.api.ask('off');
});
test('the teacher\'s page knows how many seconds behind a picture is, whatever the boy\'s clock says',()=>{
  let now=1e12;const src=read('live-mirror-teacher.js');
  const s={lag:0},f=new Function('D','S',"const Date={now:()=>D()},num=(v,lo,hi)=>Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):0,sessionOf=()=>S;"+cut(src,'  const LAG_FRESH_MS','  function fromStudent(m,message){')+'return{noteLag,lagMs}')(()=>now,s);
  const m={id:'a',rtt:0},his=now-3600000;   // his clock is an hour slow
  f.noteLag(s,m,{t:his,q:100});assert.equal(f.lagMs(m),100);
  now+=9000;f.noteLag(s,m,{t:his+1000,q:0});assert.equal(f.lagMs(m),8000,'sent 1 s later, came 9 s later');
  now+=15000;assert.equal(f.lagMs(m),0,'nothing came lately: not known');
  f.noteLag(s,{id:'b',rtt:0},{t:now+5000,q:0});assert.equal(f.lagMs({id:'b'}),0,'a new page starts fresh');
  assert.equal(f.lagMs(m),0);f.noteLag(s,{id:'b',rtt:0},{q:1});
});
const age=(()=>{
  const env={window:{ClassPointerLiveMirror:{pictureFrom:()=>env.from,lagMs:()=>env.lag}},isBlocked:()=>false,excluded:()=>false,streamOf:()=>null,STALE_PING_MS:12000,lag:0};
  const fn=new Function('env','with(env){'+cut(read('student-boards.js'),'  const agoText=','  function showAges()')+';return pictureAge}')(env);
  return(from,lag,tile,m,now)=>{env.from=from;env.lag=lag;return fn(tile,m,now)};
})();
test('a tile says when it is behind, and when he is opening his next page',()=>{
  const now=1e12,m={id:'a',lastPing:now,tabVisible:true},tile={goodAt:now,heldAt:0};
  assert.equal(age('a',2900,tile,m,now),'');assert.equal(age('a',7600,tile,m,now),'⏳ 8 sec behind');
  const left={...m,leavingAt:now-500},held={goodAt:now,heldAt:now};
  assert.equal(age('a',0,held,left,now+2000),'➡️ Opening next page…');
  assert.match(age('a',0,held,left,now+9000),/^🔄 Reconnecting/,'he did not come: it is not called a page change for ever');
  assert.match(age('a',0,held,m,now+2000),/^🔄 Reconnecting/,'a lost line is not called a page change');
});
test('a connection that does not open gets a second try next to it, with the same pass',()=>{
  const share=read('activity-share.js'),body=cut(share,'async function connectPresence(){','function followSession(next)');
  assert.equal(body.split("action:'joinIssue'").length,2,'one place asks for a pass');
  assert.match(body,/early=presenceFailures\?null:askPass\(\)/,'after a failure no pass is asked for until the connection service answers');
  const spare=cut(body,'later(()=>{\n          if(presencePeer!==own||presenceConn!==first','jittered(SECOND_TRY_MS)');
  const run=(firstOpens,spareOpens)=>{
    const mk=n=>({n,open:false,h:{},on(k,f){(this.h[k]=this.h[k]||[]).push(f)},close(){this.closed=true;this.open=false},fire(){this.open=true;for(const f of this.h.open||[])f()}});
    const env={first:mk('first'),spare:mk('spare'),room:'r',secondTry:false,wired:[]};env.presenceConn=env.first;env.own={connect:()=>env.spare,destroyed:false,disconnected:false};env.presencePeer=env.own;env.wire=c=>env.wired.push(c);env.later=f=>f();env.jittered=x=>x;env.SECOND_TRY_MS=1;
    if(firstOpens==='before')env.first.open=true;
    new Function('env','with(env){'+spare+'jittered(SECOND_TRY_MS))}')(env);
    if(firstOpens==='after')env.first.fire();
    if(spareOpens)env.spare.fire();
    return env;
  };
  let e=run('before',false);assert.equal(e.wired.length,0,'a normal connection never gets a second one');
  e=run(null,true);assert.equal(e.presenceConn,e.spare);assert.equal(e.first.closed,true);
  e=run('after',true);assert.equal(e.presenceConn,e.first);assert.equal(e.spare.closed,true,'the late one is closed');
});
test('wiring: the next page is asked for its picture at once; leaving and slow reach a second teacher tab',()=>{
  assert.match(read('student-boards.js'),/syncTiles\(\);syncMirror\(\)\}\},/);
  assert.match(read('classroom.js'),/noteTabLook\(member,message\);window\.ClassPointerBoards\?\.looked\?\.\(\);return/);
  assert.match(read('classroom.js'),/message\.type==='leaving'\)\{member\.leavingAt=Date\.now\(\)/);
  assert.match(read('activity-share.js'),/'beforeunload',\(\)=>\{try\{if\(admitted&&presenceConn\?\.open\)presenceConn\.send\(\{type:'leaving'\}\)/);
  const tabs=read('teacher-tabs.js');assert.match(tabs,/leavingAt:m\.leavingAt/);assert.match(tabs,/leavingAt:row\.leavingAt/);assert.match(tabs,/companionSlow=id=>/);
});
