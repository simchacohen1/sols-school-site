'use strict';
// Student Screens shows Class Activities: the sandboxed activity frame records itself (same recorder, added when the page is
// served) and passes its changes up to the boy's page by postMessage. The sandbox stays locked. Run: node tests/class-activities-student-tiles.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

test('the recorder is added to the served page, first thing in <head>, and the teacher\'s page is otherwise untouched',()=>{
  const {inject}=require('../backend/functions/class-activities-mirror.cjs');
  const page='<!doctype html><html lang="en"><head><title>Quiz</title></head><body><h1>Hi</h1></body></html>';
  const out=inject(Buffer.from(page));
  assert.ok(out.startsWith('<!doctype html><html lang="en"><head><script data-b3-mirror="1">'));
  assert.equal(out.replace(/<script data-b3-mirror="1">[\s\S]*?<\/script><script data-b3-mirror="2">[\s\S]*?<\/script>/,''),page);
  for(const bare of ['<html><body>x</body></html>','<!DOCTYPE html><p>x','<div>x</div>'])assert.match(inject(bare),/data-b3-mirror="2"/,bare);
});
test('the library never closes its own script tag early',()=>{
  const {snippet}=require('../backend/functions/class-activities-mirror.cjs');
  assert.equal((snippet().match(/<\/script/gi)||[]).length,2,'exactly the two closing tags we wrote');
});
test('the sandbox and the page policy are NOT loosened: no network, no same-origin, no new permission',()=>{
  const {pageHeaders}=require('../backend/functions/class-activities-core.cjs');
  const csp=pageHeaders(['https://sols.tools'])['Content-Security-Policy'];
  assert.match(csp,/sandbox allow-scripts allow-forms allow-modals$/);
  assert.match(csp,/connect-src 'none'/);assert.match(csp,/script-src 'unsafe-inline'/);assert.match(csp,/frame-src 'none'/);
  assert.doesNotMatch(csp,/allow-same-origin|allow-popups|allow-top-navigation/);
  assert.match(read('teacher-addons-core.js'),/var SANDBOX = 'allow-scripts allow-forms allow-modals';/,'the frame sandbox attribute is unchanged');
  assert.doesNotMatch(read('class-pointer-prototype/live-mirror-frame.js'),/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie/);
});
test('the live and staging copies, and the vendor copies, are byte for byte the same',()=>{
  for(const f of ['class-activities-mirror.cjs','class-activities-core.cjs','mirror-frame/rrweb.umd.min.js','mirror-frame/live-mirror-frame.js'])
    assert.equal(read('backend/functions/'+f),read('backend/functions-staging/'+f),f);
  assert.equal(read('backend/functions/mirror-frame/rrweb.umd.min.js'),read('class-pointer-prototype/vendor/rrweb.umd.min.js'));
  assert.equal(read('backend/functions/mirror-frame/live-mirror-frame.js'),read('class-pointer-prototype/live-mirror-frame.js'));
});
test('the frame uses exactly the same privacy settings as the boy\'s page',()=>{
  const a=read('class-pointer-prototype/live-mirror-student.js'),b=read('class-pointer-prototype/live-mirror-frame.js');
  for(const name of ['BLOCK','MASK_TEXT','SENSITIVE','MASK_ALL']){
    const line=src=>((src.match(new RegExp('(?:const|,)\\s*'+name+'=([^\\n]*)'))||[])[1]||'').trim();
    assert.ok(line(a),name+' found');assert.equal(line(b),line(a),name+' is the same in both');
  }
  const fn=src=>((src.match(/function sensitive\(el\)\{[\s\S]*?\n  \}/)||[''])[0]).replace(/\r/g,'');
  assert.equal(fn(a),fn(b),'sensitive() is the same');
});

function frameContext(){
  const records=[],stops=[],listeners={},parent={posted:[]};
  const window={rrweb:{record(o){records.push(o);return()=>stops.push(o)}},parent,addEventListener(t,f){listeners[t]=f}};
  const ctx={window,setTimeout,clearTimeout,console,Math,String,Array,RegExp};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-frame.js'),ctx);
  const ask=(data,source=parent)=>listeners.message({data,source});
  return{window,records,stops,ask,parent,listeners};
}
test('the frame records nothing until its page asks, only listens to its own parent, and stops on off',()=>{
  const f=frameContext();
  assert.equal(f.records.length,0);
  f.ask({type:'b3-mirror-ask',level:'light'},{});                 // not the parent
  f.ask({type:'something-else',level:'light'});
  f.ask({type:'b3-mirror-ask',level:'bogus'});
  assert.equal(f.records.length,0);
  f.ask({type:'b3-mirror-ask',level:'light'});
  assert.equal(f.records.length,1);
  const o=f.records[0];
  assert.equal(o.recordCrossOriginIframes,true,'changes go up to the parent page');
  assert.equal(o.maskInputOptions.password,true);assert.match(o.blockSelector,/#passcodeInput/);
  assert.equal(o.maskInputFn('abc',{nodeType:1,type:'password'}),'•••');assert.equal(o.maskInputFn('abc',{nodeType:1,type:'text',id:'answer',getAttribute:()=>null}),'abc');
  f.ask({type:'b3-mirror-ask',level:'light'});assert.equal(f.records.length,1,'asking again does not start a second recorder');
  f.ask({type:'b3-mirror-ask',level:'light',restart:true});assert.equal(f.records.length,2,'restart gives a fresh full picture');assert.equal(f.stops.length,1);
  f.ask({type:'b3-mirror-ask',level:'full'});assert.equal(f.records.length,3);
  f.ask({type:'b3-mirror-ask',level:'off'});assert.equal(f.stops.length,3);
});
test('a page that is not in a frame never records',()=>{
  const win={rrweb:{record(){throw new Error('no')}},addEventListener(){throw new Error('no')}};win.parent=win;
  vm.runInNewContext(read('class-pointer-prototype/live-mirror-frame.js'),{window:win,setTimeout,clearTimeout});
});

function parentContext(frames){
  const records=[],stops=[],docListeners={};
  const window={rrweb:{record(o){records.push(o);return()=>stops.push(o)}},addEventListener(){}};window.parent=window;
  const body={nodeType:1,children:[],style:{},appendChild(c){return c},append(){},remove(){},setAttribute(){},getAttribute(){}};
  const el=()=>({nodeType:1,style:{},appendChild(){},remove(){},setAttribute(){},getAttribute(){}});
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-student.js'},body,documentElement:body,head:body,createElement:el,
    querySelectorAll:()=>frames,addEventListener(t,f){docListeners[t]=f},removeEventListener(t){delete docListeners[t]}};
  const ctx={window,document,URL,JSON,Blob,Response,CompressionStream,setTimeout,clearTimeout,setInterval,clearInterval,console,Promise,Uint8Array};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-student.js'),ctx);
  return{ctx,window,records,stops,api:window.ClassPointerLiveMirrorStudent,docListeners};
}
test('the boy\'s page records cross-origin frames, asks every frame to record, and tells them to stop',async()=>{
  const got=[],frame={contentWindow:{postMessage:(m,origin)=>got.push({m,origin})}};
  const p=parentContext([frame]);
  await p.api.ask('light',()=>{});
  assert.equal(p.records.length,1);assert.equal(p.records[0].recordCrossOriginIframes,true,'a sandboxed activity frame can pass its changes up');
  assert.equal(JSON.stringify(got.map(x=>x.m)),JSON.stringify([{type:'b3-mirror-ask',level:'light',restart:true}]));
  assert.equal(got[0].origin,'*','a sandboxed frame has no origin to name');
  assert.equal(typeof p.docListeners.load,'function','a frame that loads (or reloads) later is asked too');
  p.docListeners.load({target:{tagName:'IFRAME'}});await sleep(10);
  assert.equal(got.length,2);assert.equal(got[1].m.restart,true);
  p.docListeners.load({target:{tagName:'IMG'}});await sleep(10);assert.equal(got.length,2,'only frames are asked');
  await p.api.ask('full',()=>{});                       // only the pace changes; the frame starts over by itself on a new level
  assert.equal(p.records.length,1);assert.equal(got.at(-1).m.level,'full');
  const before=got.length;p.api.off();
  assert.equal(got.at(-1).m.level,'off','frames are told to stop');assert.ok(got.length>before);
  assert.equal(p.docListeners.load,undefined);
});
test('the boy\'s page is not changed for an in-frame page whose parent is not the top page',()=>{
  assert.match(read('class-pointer-prototype/live-mirror-student.js'),/recordCrossOriginIframes:window\.parent===window/);
});

test('wiring: the Class Activities page, and My files (worksheets, PDFs, whiteboard files), run the mirror; a fresh version is requested',()=>{
  assert.match(read('class-activities/view.html'),/activity-share\.js\?v=20261215-parts1/);
  assert.match(read('class-pointer-prototype/activity-share.js'),/live-mirror-student\.js\?v=20261224-\w+/);
  assert.match(read('class-pointer-prototype/my-files.html'),/<script defer src="activity-share\.js\?v=[^"]+"><\/script>/,'My files joins the lesson so its tile shows');
  assert.match(read('class-pointer-prototype/student-view.html'),/activity-share\.js/);
});
test('wiring: canvas pages (whiteboards, PDF pages drawn to canvas) are recorded as pictures; lesson webpage frames are same-origin',()=>{
  const src=read('class-pointer-prototype/live-mirror-student.js');
  assert.match(src,/recordCanvas:false/);assert.match(src,/addCustomEvent\('b3-canvas'/);
  assert.match(read('class-pointer-prototype/pdf-mode.js'),/setAttribute\('sandbox','allow-same-origin'\)/,'same-origin frames are recorded by rrweb directly');
});

test('rrweb keeps the one-condition patch that accepts messages from a sandboxed (origin "null") activity frame',()=>{
  const lib=read('class-pointer-prototype/vendor/rrweb.umd.min.js');
  assert.ok(lib.includes('t.data.type!=="rrweb"||t.origin!==t.data.origin&&t.origin!=="null"||!e.source'),'patched origin check is present');
  assert.ok(!lib.includes('t.origin!==t.data.origin||!e.source'),'the strict original check is gone');
  assert.ok(fs.existsSync(path.join(root,'class-pointer-prototype/vendor/rrweb-PATCH.md')),'the patch is documented');
  assert.match(read('class-pointer-prototype/live-mirror-student.js'),/rrweb\.umd\.min\.js\?v=20261208-tiles1/,'a fresh copy is requested');
});

test('teacher: the replay of a Class Activity frame is not sandboxed shut, so the boy\'s activity shows in his tile',async()=>{
  const seen=[];
  class Replayer{constructor(events){seen.push(...events)}startLive(){}addEvent(e){seen.push(e)}on(){}}
  const el=()=>({nodeType:1,style:{},children:[],setAttribute(){},appendChild(c){this.children.push(c);return c},append(){},remove(){},closest(){return null},get clientWidth(){return 200},get clientHeight(){return 112}});
  const window={rrweb:{Replayer}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-teacher.js'},createElement:el,head:el(),hidden:false,dispatchEvent(){}};
  const ctx={window,document,URL,JSON,Blob,Response,Event:function(){},setTimeout,clearTimeout,console,Promise,Uint8Array,Number,Array,DecompressionStream,CompressionStream,ResizeObserver:class{observe(){}disconnect(){}}};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-teacher.js'),ctx);
  const frameNode=()=>({type:2,tagName:'iframe',attributes:{sandbox:'allow-scripts allow-forms allow-modals',title:'Quiz'},childNodes:[],id:9});
  const full=[{type:4,timestamp:1,data:{href:'x',width:1000,height:600}},{type:2,timestamp:2,data:{node:{type:0,childNodes:[{type:2,tagName:'html',attributes:{},childNodes:[{type:2,tagName:'body',attributes:{},childNodes:[frameNode()]}]}]},initialOffset:{left:0,top:0}}}];
  const later=[{type:3,timestamp:3,data:{source:0,adds:[{parentId:5,nextId:null,node:frameNode()}],removes:[],texts:[],attributes:[]}}];
  const m={id:'presence:a',studentId:'arik'};
  window.ClassPointerLiveMirror.attach(m,Object.assign(el(),{}),false);
  window.ClassPointerLiveMirror.fromStudent(m,{type:'mirror-data',c:0,d:JSON.stringify(full)});await sleep(500);
  window.ClassPointerLiveMirror.fromStudent(m,{type:'mirror-data',c:0,d:JSON.stringify(later)});await sleep(500);
  const text=JSON.stringify(seen);
  assert.ok(text.includes('"tagName":"iframe"'),'the frames reached the replay');
  assert.doesNotMatch(text,/allow-scripts|allow-forms|allow-modals/,'the recorded sandbox (no same-origin) is not kept in the replay');
  assert.equal((text.match(/"sandbox":"allow-same-origin"/g)||[]).length,2,'both the first picture and a later added frame get the one permission a static replay needs');
  assert.match(text,/"title":"Quiz"/,'nothing else about the frame changed');
});
test('a fresh picture of the boy\'s page asks the activity for its own picture again, and both are sent together (24 Dec 2026: white tiles)',async()=>{
  const got=[],frame={contentDocument:null,contentWindow:{postMessage:m=>got.push(m)}};
  const p=parentContext([frame]),sent=[];let clock=1e12,full=0;
  p.ctx.Date={now:()=>clock};
  const page=()=>{p.records[0].emit({type:4,timestamp:1,data:{}});p.records[0].emit({type:2,timestamp:1,data:{node:{}}})};
  const game=u=>p.records[0].emit({type:5,timestamp:1,data:{tag:'b3-canvas',payload:{fr:1,pics:[{i:0,w:1,h:1,u}]}}});
  p.window.rrweb.record.takeFullSnapshot=()=>{full++;page()};
  await p.api.ask('light',m=>sent.push(m));
  page();await sleep(120);
  assert.equal(sent.length,1,'the first picture is still sent at once');
  got.length=0;clock+=46000;p.records[0].emit({type:3,timestamp:1,data:{source:0}});await sleep(100);
  assert.equal(full,1,'the page took a fresh picture');
  assert.equal(JSON.stringify(got),JSON.stringify([{type:'b3-mirror-ask',level:'light',restart:true}]),'the activity must send its picture again');
  game('older');await sleep(100);
  assert.equal(sent.length,1,'the picture with the empty activity is not sent alone');
  p.records[0].emit({type:3,timestamp:1,data:{source:0,isAttachIframe:true}});game('new');await sleep(120);
  assert.equal(sent.length,2);assert.deepEqual(JSON.parse(sent[1].d).map(e=>e.type),[4,2,3,5]);
  // An activity without a canvas never sends a game picture: the page's picture goes after a moment all the same.
  clock+=46000;p.records[0].emit({type:3,timestamp:1,data:{source:0}});await sleep(1000);
  assert.equal(full,2);assert.equal(sent.length,3,'it does not wait for ever');
  p.api.off();
});
test('teacher: a game canvas in a replayed activity gets its own size back (a page without scripts lays it out 0 wide), as weakly as possible',()=>{
  const src=read('class-pointer-prototype/live-mirror-teacher.js').replace(/\r\n/g,'\n');
  const a=src.indexOf('  function roomFor(c){'),b=src.indexOf('  function applyPics(s){');assert.ok(a>0&&b>a);
  const roomFor=new Function(src.slice(a,b)+';return roomFor')(),styles=[],attrs={};
  const doc={head:{firstChild:null,insertBefore:x=>styles.push(x.textContent)},createElement:()=>({})},c={ownerDocument:doc,width:600,height:300,setAttribute:(k,v)=>{attrs[k]=v}};
  roomFor(c);roomFor(c);
  assert.deepEqual(styles,[':where(canvas[data-b3-canvas="600x300"]){display:inline-block;width:600px;height:auto;aspect-ratio:600/300}'],'once for each size');
  assert.equal(attrs['data-b3-canvas'],'600x300');
  assert.match(src,/if\(fr===1\)roomFor\(c\)/);
  assert.match(src,/attributes\.sandbox='allow-same-origin'/,'scripts stay off in the replay');
});
