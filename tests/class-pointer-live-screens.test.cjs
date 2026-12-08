'use strict';
// Live Screens regression tests: the boy's page streams its own changes (rrweb), only while the teacher asks,
// with private fields masked, and the teacher replays them. Run: node tests/class-pointer-live-screens.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function fakeEl(tag){
  const el={nodeType:1,tagName:tag,children:[],style:{},attrs:{},removed:false,
    setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},
    appendChild(c){this.children.push(c);c.parent=this;return c},append(...c){for(const x of c)this.appendChild(x)},
    remove(){this.removed=true;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)},
    closest(){return null},get clientWidth(){return 200},get clientHeight(){return 112}};
  return el;
}
function studentContext(){
  const body=fakeEl('body'),records=[],stops=[];
  const rrweb={record(options){records.push(options);const stop=()=>stops.push(options);return stop}};
  const window={rrweb,addEventListener(){}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-student.js'},body,documentElement:body,createElement:fakeEl};
  const ctx={window,document,URL,JSON,Blob,Response,CompressionStream,setTimeout,clearTimeout,console,Promise,Uint8Array};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-student.js'),ctx);
  return{window,body,records,stops,api:window.ClassPointerLiveMirrorStudent};
}

test('the boy\'s page records nothing and shows no note until the teacher asks',()=>{
  const s=studentContext();
  assert.equal(JSON.stringify(s.api.state()),JSON.stringify({level:'off',recording:false}));
  assert.equal(s.records.length,0);assert.equal(s.body.children.length,0);
});

test('when the teacher asks, the page records with private things masked and shows the note; off stops it all',async()=>{
  const s=studentContext(),sent=[];
  await s.api.ask('light',m=>sent.push(m));
  assert.equal(s.records.length,1);
  const o=s.records[0];
  assert.equal(o.maskInputOptions.password,true,'password fields are always masked');
  assert.equal(o.maskInputOptions.text,true,'every text field goes through the private-field check');
  assert.match(o.blockSelector,/#passcodeInput/);assert.match(o.blockSelector,/#classPinInput/);assert.match(o.blockSelector,/#loginCard/);
  assert.equal(o.recordCrossOriginIframes,false,'only sols.tools content, never other sites');
  assert.equal(o.recordCanvas,true,'canvas games are mirrored too');
  assert.ok(o.sampling.canvas<=2,'small tiles: few canvas pictures per second');
  const note=s.body.children.find(n=>n.id==='cpMirrorNote');
  assert.ok(note&&/Your teacher can see your sols.tools screen/.test(note.textContent),'the boy sees the small note');
  await s.api.ask('off');
  assert.equal(s.stops.length,1,'recording stopped');
  assert.equal(note.removed,true,'the note goes away');
  assert.equal(JSON.stringify(s.api.state()),JSON.stringify({level:'off',recording:false}));
});

test('changing light to full restarts the recorder with smoother canvas sampling',async()=>{
  const s=studentContext();
  await s.api.ask('light',()=>{});await s.api.ask('full',()=>{});
  assert.equal(s.records.length,2);assert.ok(s.records[1].sampling.canvas>s.records[0].sampling.canvas);
  await s.api.ask('off');
});

test('passwords, passcodes, PINs, e-mail and phone fields are masked; ordinary answers are not',async()=>{
  const s=studentContext();await s.api.ask('light',()=>{});
  const fn=s.records[0].maskInputFn;
  const field=(attrs,type)=>Object.assign(fakeEl('input'),{type,id:attrs.id||'',name:attrs.name||'',attrs:{autocomplete:attrs.autocomplete,placeholder:attrs.placeholder}});
  assert.match(fn('hunter2',field({},'password')),/^•+$/);
  assert.match(fn('1234',field({id:'passcodeInput'},'text')),/^•+$/);
  assert.match(fn('1234',field({name:'studentPin'},'text')),/^•+$/);
  assert.match(fn('a@b.c',field({},'email')),/^•+$/);
  assert.match(fn('555',field({placeholder:'Phone number'},'text')),/^•+$/);
  assert.equal(fn('Moshe',field({id:'answer'},'text')),'Moshe');
  await s.api.ask('off');
});

test('the page switches itself off when the teacher stops asking',async()=>{
  const s=studentContext();
  await s.api.ask('light',()=>{});
  assert.equal(s.api.state().recording,true);
  // the same page cannot be started by anything but the teacher: an unknown level means off
  await s.api.ask('bogus',()=>{});
  assert.equal(s.api.state().recording,false);
});

test('events are sent in batches over the lesson connection, compressed when large',async()=>{
  const s=studentContext(),sent=[];
  await s.api.ask('full',m=>sent.push(m));
  const emit=s.records[0].emit;
  emit({type:4,timestamp:1,data:{}});emit({type:2,timestamp:2,data:{node:'x'.repeat(5000)}});
  await sleep(250);
  assert.ok(sent.length>=1);assert.equal(sent[0].type,'mirror-data');
  assert.equal(sent[0].c,1,'a large first picture is compressed');
  await s.api.ask('off');
});

// ---------- teacher ----------
function teacherContext(){
  const created=[],body=fakeEl('body');
  class Replayer{constructor(events,config){this.events=[];this.config=config;this.wrapper={style:{}};this.handlers={};created.push(this)}
    startLive(b){this.baseline=b}addEvent(e){this.events.push(e)}on(n,fn){this.handlers[n]=fn}}
  const window={rrweb:{Replayer}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-teacher.js'},createElement:fakeEl,head:body,hidden:false,dispatchEvent(){}};
  const ctx={window,document,URL,JSON,Blob,Response,Event:function(){},setTimeout,clearTimeout,console,Promise,Uint8Array,Number,Array,DecompressionStream,CompressionStream,ResizeObserver:class{observe(){}disconnect(){}}};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-teacher.js'),ctx);
  return{api:window.ClassPointerLiveMirror,created,host:()=>Object.assign(fakeEl('div'),{})};
}
const msg=events=>({type:'mirror-data',c:0,d:JSON.stringify(events)});
const FULL=[{type:4,timestamp:1,data:{href:'x',width:1000,height:600}},{type:2,timestamp:2,data:{}}];

test('teacher: a boy\'s first picture builds a replay in his tile; later changes are added to it',async()=>{
  const t=teacherContext(),m={id:'presence:a',studentId:'arik'},host=t.host();
  t.api.attach(m,host,false);
  t.api.fromStudent(m,msg(FULL));await sleep(500);
  assert.equal(t.created.length,1,'one replayer for the boy');
  assert.equal(t.created[0].config.liveMode,true);
  assert.ok(Math.abs(t.created[0].baseline-Date.now())<5000,'live replay starts from this computers own clock, so a clock difference between computers never delays anything');
  t.api.fromStudent(m,msg([{type:3,timestamp:5,data:{source:1}}]));await sleep(500);
  assert.equal(t.created.length,1);
  assert.ok(t.created[0].events.some(e=>e.type===3),'the incremental change reached the replay');
});

test('teacher: a fresh full picture (checkout or quality change) starts a new replay and drops the old one',async()=>{
  const t=teacherContext(),m={id:'presence:a',studentId:'arik'};
  t.api.attach(m,t.host(),false);
  t.api.fromStudent(m,msg(FULL));await sleep(450);
  t.api.fromStudent(m,msg(FULL.map(e=>({...e,timestamp:e.timestamp+100}))));await sleep(450);
  assert.equal(t.created.length,2);
});

test('teacher: events are applied in the order they arrived, even when some are compressed',async()=>{
  const t=teacherContext(),m={id:'presence:a',studentId:'arik'};
  t.api.attach(m,t.host(),true);
  const gz=async events=>{const text=JSON.stringify(events);const buf=await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();return{type:'mirror-data',c:1,d:new Uint8Array(buf)}};
  t.api.fromStudent(m,await gz(FULL));
  t.api.fromStudent(m,msg([{type:3,timestamp:10,data:{n:1}}]));
  t.api.fromStudent(m,await gz([{type:3,timestamp:11,data:{n:2}}]));
  await sleep(300);
  const order=t.created[0].events.filter(e=>e.type===3).map(e=>e.data.n);
  assert.equal(JSON.stringify(order),'[1,2]');
});

test('teacher: nothing but plain event objects is accepted from a boy\'s computer',async()=>{
  const t=teacherContext(),m={id:'presence:a',studentId:'arik'};
  t.api.attach(m,t.host(),true);
  t.api.fromStudent(m,{type:'mirror-data',c:0,d:'not json'});
  t.api.fromStudent(m,msg(['str',null,{type:99,timestamp:1},{type:2}]));
  t.api.fromStudent(m,{type:'mirror-data',c:0,d:'x'.repeat(7000000)});
  await sleep(400);
  assert.equal(t.created.length,0);
});

test('teacher: each boy has his own replay and a boy who reconnects starts clean',async()=>{
  const t=teacherContext(),a={id:'presence:a',studentId:'arik'},b={id:'presence:b',studentId:'dovid'};
  t.api.attach(a,t.host(),false);t.api.attach(b,t.host(),false);
  t.api.fromStudent(a,msg(FULL));t.api.fromStudent(b,msg(FULL));await sleep(500);
  assert.equal(t.created.length,2);
  t.api.fromStudent({id:'presence:a2',studentId:'arik'},msg(FULL));await sleep(500);
  assert.equal(t.created.length,3,'arik\'s new page got a new replay');
});

// ---------- wiring (source-level guards so a later change cannot silently undo these) ----------
test('wiring: the boy\'s page only follows mirror-ctl from his admitted lesson connection, and stops with the lesson connection',()=>{
  const share=read('class-pointer-prototype/activity-share.js');
  assert.match(share,/message\.type==='mirror-ctl'\)\{if\(admitted\)void liveMirror\(/);
  assert.match(share,/ClassPointerLiveMirrorStudent\?\.off\(\)/,'stopPresence switches the mirror off');
  assert.match(share,/if\(persistentShareWindow\|\|presentationView\|\|!conn\)return/,'never in the sharing window or the presentation view');
  assert.match(share,/live-mirror-student\.js\?v=/);
  assert.doesNotMatch(share,/rrweb/,'the library loads only from live-mirror-student.js, only when asked');
});
test('wiring: the teacher page routes mirror data from admitted presence connections and loads the replay module',()=>{
  assert.match(read('class-pointer-prototype/classroom.js'),/message\.type==='mirror-data'\)\{window\.ClassPointerLiveMirror\?\.fromStudent\(member,message\)/);
  assert.match(read('class-pointer-prototype/classroom.html'),/live-mirror-teacher\.js\?v=/);
});
test('wiring: the teacher grid asks for streaming only while Student Screens is open and showing, and shows a boy sharing video as video',()=>{
  const sb=read('class-pointer-prototype/student-boards.js');
  assert.match(sb,/if\(document\.hidden\|\|!on\|\|suspended\|\|view\.hidden\|\|mode!=='screens'\|\|isBlocked\(m\)\|\|excluded\(m,'screens'\)\|\|streamOf\(m\)\)return 'off'/);
  assert.match(sb,/focusId&&\(focusId===m\.id\|\|focusId===unitIdOf\(m\)\)\?'full':'light'/,'only the opened boy is full');
  assert.match(sb,/mirror-ctl/);
  assert.match(sb,/mirrorOn=screens&&!paused&&!live&&canMirror\(m\)/);
});
test('wiring: the vendor library and its license are in the repo',()=>{
  for(const f of ['vendor/rrweb.umd.min.js','vendor/rrweb.min.css','vendor/rrweb-LICENSE'])assert.ok(fs.existsSync(path.join(root,'class-pointer-prototype',f)),f);
});
test('no database rules, functions or storage were touched by Live Screens',()=>{
  // Live Screens only uses the existing PeerJS lesson connection; nothing is stored.
  for(const f of ['live-mirror-student.js','live-mirror-teacher.js']){
    const src=read('class-pointer-prototype/'+f);
    assert.doesNotMatch(src,/firebase|localStorage|sessionStorage|indexedDB|fetch\(/,f+' stores and fetches nothing');
  }
});

test('the tile drops its "Connecting to their page…" words as soon as the page appears', () => {
  const boards = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'class-pointer-prototype', 'student-boards.js'), 'utf8');
  const teacher = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'class-pointer-prototype', 'live-mirror-teacher.js'), 'utf8');
  assert.match(teacher, /classpointer:mirror-ready/);
  assert.match(boards, /addEventListener\('classpointer:mirror-ready',\(\)=>\{if\(on\)dirtyAll\(\)\}\)/);
});
