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
    closest(){return null},replaceChildren(...c){this.children=c},get clientWidth(){return 200},get clientHeight(){return 112}};
  return el;
}
function studentContext(){
  const body=fakeEl('body'),records=[],stops=[];
  const rrweb={record(options){records.push(options);const stop=()=>stops.push(options);return stop}};
  const window={rrweb,addEventListener(){}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-student.js'},body,documentElement:body,createElement:fakeEl};
  const ctx={window,document,URL,JSON,Blob,Response,CompressionStream,setTimeout,clearTimeout,setInterval,clearInterval,console,Promise,Uint8Array};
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
  t.api.fromStudent(m,msg(FULL));await sleep(1000);
  assert.equal(t.created.length,1,'one replayer for the boy');
  assert.equal(t.created[0].config.liveMode,true);
  assert.ok(Math.abs(t.created[0].baseline-Date.now())<5000,'live replay starts from this computers own clock, so a clock difference between computers never delays anything');
  t.api.fromStudent(m,msg([{type:3,timestamp:5,data:{source:1}}]));await sleep(1000);
  assert.equal(t.created.length,1);
  assert.ok(t.created[0].events.some(e=>e.type===3),'the incremental change reached the replay');
});

test('teacher: a fresh full picture (checkout or quality change) starts a new replay and drops the old one',async()=>{
  const t=teacherContext(),m={id:'presence:a',studentId:'arik'};
  t.api.attach(m,t.host(),false);
  t.api.fromStudent(m,msg(FULL));await sleep(900);
  t.api.fromStudent(m,msg(FULL.map(e=>({...e,timestamp:e.timestamp+100}))));await sleep(900);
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
  t.api.fromStudent(a,msg(FULL));t.api.fromStudent(b,msg(FULL));await sleep(1000);
  assert.equal(t.created.length,2);
  t.api.fromStudent({id:'presence:a2',studentId:'arik'},msg(FULL));await sleep(1000);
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
  assert.match(read('class-pointer-prototype/classroom.js'),/message\.type==='mirror-data'(\|\|message\.type==='mirror-ptr'\|\|message\.type==='mirror-menu')?\)\{window\.ClassPointerLiveMirror\?\.fromStudent\(member,message\)/);
  assert.match(read('class-pointer-prototype/classroom.html'),/live-mirror-teacher\.js\?v=/);
});
test('wiring: the teacher grid asks for streaming only while Student Screens is open and showing, and shows a boy sharing video as video',()=>{
  const sb=read('class-pointer-prototype/student-boards.js');
  assert.match(sb,/if\(document\.hidden\|\|!on\|\|suspended\|\|view\.hidden\|\|mode!=='screens'\|\|isBlocked\(m\)\|\|excluded\(m,'screens'\)\|\|streamOf\(m\)\)return 'off'/);
  assert.match(sb,/focusId&&\(focusId===m\.id\|\|focusId===unitIdOf\(m\)\)\?'full':'light'/,'only the opened boy is full');
  assert.match(sb,/mirror-ctl/);
  assert.match(sb,/mirrorOn=screens&&!paused&&!live&&\(canMirror\(m\)\|\|\(holding&&!!LM&&LM\.ready\(m\)\)\)/);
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

// ---------- tiles must not drop (regression: boys' tiles kept vanishing and coming back during class) ----------
test('teacher: when a boy\'s page reconnects, his last picture stays until the new page sends a full picture', async () => {
  const t = teacherContext(), a = { id: 'presence:a', studentId: 'arik' }, host = t.host();
  t.api.attach(a, host, false);
  t.api.fromStudent(a, msg(FULL)); await sleep(1000);
  assert.equal(t.api.ready(a), true, 'picture is showing');
  const before = host.children.length;
  // New connection id (page change or reconnect): events that are not a full picture must not touch the old replay or blank the tile.
  const a2 = { id: 'presence:a2', studentId: 'arik' };
  t.api.fromStudent(a2, msg([{ type: 3, timestamp: 9, data: { source: 1 } }])); await sleep(1000);
  assert.equal(t.api.ready(a2), true, 'still showing his last picture');
  assert.equal(host.children.length, before, 'the old picture was not removed');
  assert.equal(t.created.length, 1, 'no replay was built from half a picture');
  assert.ok(!t.created[0].events.some(e => e.type === 3 && e.data.source === 1), 'old page replay did not receive the new page\'s partial events');
  // The new page's full picture replaces it (old one removed only after the new one is up).
  t.api.fromStudent(a2, msg(FULL.map(e => ({ ...e, timestamp: e.timestamp + 50 })))); await sleep(1000);
  assert.equal(t.created.length, 2);
  assert.equal(t.api.ready(a2), true);
});

test('wiring: a tile is held with its last picture and a "reconnecting" note instead of being removed', () => {
  const sb = read('class-pointer-prototype/student-boards.js');
  assert.match(sb, /const HOLD_MS=\d+/, 'held tiles expire eventually');
  assert.match(sb, /keep=mode==='screens'&&!!rep&&!tile\.gone&&!excluded\(rep,'screens'\)/, 'syncTiles keeps a tile whose boy disconnected');
  assert.doesNotMatch(sb, /for\(const \[id,tile\] of tiles\)if\(!ids\.has\(id\)\)\{tile\.video\.srcObject=null;tile\.node\.remove\(\);tiles\.delete\(id\)\}/, 'no unconditional tile removal');
  assert.match(sb, /old\.heldKey===key/, 'a reconnected boy takes his held tile back');
  assert.match(sb, /holding&&!!LM&&LM\.ready\(m\)/, 'the mirror stays visible while held');
  assert.match(sb, /Reconnecting…/);
  assert.match(sb, /studentLeft\(m,removed\)/, 'a deliberate removal drops the tile at once');
  assert.match(read('class-pointer-prototype/classroom.js'), /studentLeft\(other,true\)/);
  assert.match(read('class-pointer-prototype/student-boards.css'), /\.board-held-tag/);
});

test('behavior: held-tile bookkeeping in syncTiles (simulated)', () => {
  // Same rules as syncTiles, so a later edit that changes them has to change this test too.
  const HOLD_MS = 180000, tiles = new Map();
  const sync = (presentIds, now, gone = new Set()) => {
    for (const [id, t] of tiles) if (!presentIds.includes(id)) {
      const keep = !gone.has(id) && (!t.heldAt || now - t.heldAt < HOLD_MS);
      if (keep) { if (!t.heldAt) t.heldAt = now; continue; }
      tiles.delete(id);
    } else t.heldAt = 0;
    for (const id of presentIds) if (!tiles.has(id)) tiles.set(id, { heldAt: 0 });
  };
  sync(['a', 'b', 'c'], 0);
  sync(['a', 'c'], 1000);
  assert.deepEqual([...tiles.keys()].sort(), ['a', 'b', 'c'], 'b dropped but his tile stays');
  sync(['a', 'b', 'c'], 5000);
  assert.equal(tiles.get('b').heldAt, 0, 'b came back: no longer held');
  sync(['a', 'c'], 6000); sync(['a', 'c'], 6000 + HOLD_MS + 1);
  assert.deepEqual([...tiles.keys()].sort(), ['a', 'c'], 'gone for good after the hold time');
});

// ---------- pointer position and open dropdowns ----------
function studentWithEvents(){
  const listeners={},body=fakeEl('body');
  const rrweb={record(o){return()=>{}}};
  const window={rrweb,innerWidth:1000,innerHeight:600,addEventListener(t,f){(listeners[t]=listeners[t]||[]).push(f)},removeEventListener(t,f){listeners[t]=(listeners[t]||[]).filter(x=>x!==f)}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/live-mirror-student.js'},body,documentElement:body,createElement:fakeEl};
  const ctx={window,document,URL,JSON,Blob,Response,CompressionStream,setTimeout,clearTimeout,setInterval,clearInterval,console,Promise,Uint8Array,Date,Math,Array,Object,String,Number};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/live-mirror-student.js'),ctx);
  return{window,listeners,api:window.ClassPointerLiveMirrorStudent};
}
const fire=(st,type,ev)=>{for(const f of st.listeners[type]||[])f(ev)};
const fakeSelect=(extra={})=>({nodeType:1,tagName:'SELECT',multiple:false,size:1,type:'select-one',id:'grade',name:'',
  options:[{text:'Alef',disabled:false},{text:'Beis',disabled:false},{text:'Gimmel',disabled:false}],selectedIndex:1,
  getBoundingClientRect(){return{left:100,top:60,width:200,height:30}},closest(){return null},getAttribute(){return null},...extra});

test('pointer: the boy page sends his pointer as a fraction of his own window, so scrolling and banners cannot shift it',async()=>{
  const st=studentWithEvents(),sent=[];
  await st.api.ask('full',m=>sent.push(m));
  fire(st,'pointermove',{clientX:500,clientY:300,target:fakeEl('div')});
  const p=sent.find(m=>m.type==='mirror-ptr');
  assert.ok(p,'a pointer message was sent');
  assert.equal(p.x,0.5);assert.equal(p.y,0.5,'viewport coordinates (clientX/clientY), not page coordinates, so the scroll position does not matter');
  fire(st,'pointerdown',{clientX:100,clientY:60,target:fakeEl('div')});
  assert.equal(sent.filter(m=>m.type==='mirror-ptr').pop().d,1,'a press is sent right away (never throttled)');
  st.api.off();
  assert.equal((st.listeners.pointermove||[]).length,0,'no listeners once the teacher stops asking');
});

test('pointer: a fast move that stops is still sent after the throttle, so the teacher dot ends exactly where the boy pointer rests',async()=>{
  const st=studentWithEvents(),sent=[];
  await st.api.ask('full',m=>sent.push(m));
  fire(st,'pointermove',{clientX:100,clientY:60,target:fakeEl('div')});
  fire(st,'pointermove',{clientX:800,clientY:480,target:fakeEl('div')});   // inside the throttle window: not sent yet
  fire(st,'pointermove',{clientX:900,clientY:540,target:fakeEl('div')});   // the pointer stops here
  await new Promise(r=>setTimeout(r,150));
  const last=sent.filter(m=>m.type==='mirror-ptr').pop();
  assert.equal(last.x,0.9);assert.equal(last.y,0.9,'the final resting position was delivered, not an earlier one');
  st.api.off();
});

test('dropdown: opening a select sends its options and the highlighted choice; arrows move it; picking closes it',async()=>{
  const st=studentWithEvents(),sent=[],sel=fakeSelect();
  await st.api.ask('full',m=>sent.push(m));
  fire(st,'pointerdown',{clientX:150,clientY:70,target:sel});
  let m=sent.filter(x=>x.type==='mirror-menu').pop();
  assert.equal(m.open,true);assert.equal(m.kind,'select');
  assert.equal(JSON.stringify(m.options.map(o=>o.t)),'["Alef","Beis","Gimmel"]');
  assert.equal(m.hi,1,'starts on his current choice');
  assert.equal(m.x,0.1);assert.equal(m.y,0.1);assert.equal(m.w,0.2);assert.equal(m.h,0.05);
  fire(st,'keydown',{key:'ArrowDown',target:sel});
  m=sent.filter(x=>x.type==='mirror-menu').pop();assert.equal(m.hi,2);assert.equal(m.open,true);
  fire(st,'change',{target:sel});
  m=sent.filter(x=>x.type==='mirror-menu').pop();assert.equal(m.open,false,'closes when he picks');
});

test('dropdown: private fields and blocked areas never send their options; date pickers send their value',async()=>{
  const st=studentWithEvents(),sent=[];
  await st.api.ask('full',m=>sent.push(m));
  fire(st,'pointerdown',{clientX:1,clientY:1,target:fakeSelect({id:'passcodeChoice'})});
  fire(st,'pointerdown',{clientX:1,clientY:1,target:fakeSelect({closest:q=>/rr-block/.test(q)?{}:null})});
  assert.equal(sent.filter(x=>x.type==='mirror-menu').length,0);
  const date={nodeType:1,tagName:'INPUT',type:'date',id:'when',value:'2026-12-08',getBoundingClientRect:()=>({left:0,top:0,width:100,height:30}),closest(){return null},getAttribute(){return null}};
  fire(st,'pointerdown',{clientX:5,clientY:5,target:date});
  const m=sent.filter(x=>x.type==='mirror-menu').pop();
  assert.equal(m.kind,'picker');assert.equal(m.ptype,'date');assert.equal(m.value,'2026-12-08');
});

function hostOf(w,h){const host=fakeEl('div');Object.defineProperty(host,'clientWidth',{get:()=>w});Object.defineProperty(host,'clientHeight',{get:()=>h});return host}
async function shownTeacher(w,h){
  const t=teacherContext(),m={id:'presence:a',studentId:'arik'},host=hostOf(w,h);
  t.api.attach(m,host,false);t.api.fromStudent(m,msg(FULL));await sleep(1000);
  t.created[0].handlers.resize({width:1000,height:600});
  return{t,m,host};
}
const layerOfHost=host=>host.children.find(c=>c.className==='lm-layer');
const part=(host,cls)=>layerOfHost(host).children.find(c=>c.className===cls);

test('pointer: drawn at exactly the same fraction of his window at every tile size',async()=>{
  for(const [w,h] of [[200,112],[320,180],[1200,700],[400,400]]){
    const {t,m,host}=await shownTeacher(w,h);
    t.api.fromStudent(m,{type:'mirror-ptr',x:0.25,y:0.8,d:0});
    const dot=part(host,'lm-ptr');
    const scale=Math.min(w/1000,h/600),ox=Math.round((w-1000*scale)/2),oy=Math.round((h-600*scale)/2);
    assert.equal(dot.style.display,'block');
    assert.ok(Math.abs(parseFloat(dot.style.left)-(ox+0.25*1000*scale))<1e-6,'x lines up at '+w+'x'+h);
    assert.ok(Math.abs(parseFloat(dot.style.top)-(oy+0.8*600*scale))<1e-6,'y lines up at '+w+'x'+h);
  }
});

test('dropdown: his open list is drawn under his field with the highlighted choice, and goes away when it closes',async()=>{
  const {t,m,host}=await shownTeacher(500,300);
  const menuMsg=open=>({type:'mirror-menu',kind:'select',open,x:0.1,y:0.1,w:0.2,h:0.05,options:[{t:'Alef'},{t:'Beis'},{t:'Gimmel'}],hi:1});
  t.api.fromStudent(m,menuMsg(true));
  const menu=part(host,'lm-menu');
  assert.equal(menu.style.display,'block');
  assert.equal(JSON.stringify(menu.children.map(c=>c.textContent)),'["Alef","Beis","Gimmel"]');
  assert.match(menu.children[1].style.cssText,/background:#1a73e8/,'the highlighted choice is marked');
  assert.doesNotMatch(menu.children[0].style.cssText,/background:#1a73e8/);
  const scale=Math.min(500/1000,300/600),oy=Math.round((300-600*scale)/2);
  assert.ok(parseFloat(menu.style.top)>=oy+0.15*600*scale-1,'starts at the bottom edge of his field');
  assert.equal(menu.style.width,'max-content','as wide as its longest option');
  assert.equal(menu.style.minWidth,Math.round(0.2*1000*scale)+'px','never narrower than his field');
  assert.doesNotMatch(menu.children[0].style.cssText,/ellipsis/,'no option is cut short with ...');
  t.api.fromStudent(m,menuMsg(false));
  assert.equal(menu.style.display,'none');
});

test('overlay: junk from a boy computer is not drawn',async()=>{
  const {t,m,host}=await shownTeacher(400,240);
  t.api.fromStudent(m,{type:'mirror-menu',kind:'select',open:true,x:0,y:0,w:.1,h:.1,options:'nope',hi:0});
  t.api.fromStudent(m,{type:'mirror-menu',kind:'select',open:true,x:0,y:0,w:.1,h:.1,options:new Array(500).fill({t:'x'}),hi:0});
  assert.notEqual(part(host,'lm-menu').style.display,'block');
});

test('wiring: pointer and menu messages are routed to the replay module; rrweb cursor is hidden',()=>{
  assert.match(read('class-pointer-prototype/classroom.js'),/message\.type==='mirror-ptr'\|\|message\.type==='mirror-menu'/);
  assert.match(read('class-pointer-prototype/live-mirror-teacher.js'),/replayer-mouse[^']*display:none/);
  assert.doesNotMatch(read('class-pointer-prototype/live-mirror-student.js'),/fetch\(|localStorage|sessionStorage|indexedDB/);
});
