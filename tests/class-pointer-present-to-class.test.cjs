'use strict';
// Show to class regression tests: the teacher shows ONE boy (his live page / whiteboard) large on every other boy's page until the teacher stops it.
// Only the teacher starts or stops it. Boys cannot ask to be shown (owner, 2026-12-15: the "I want to show" button and the teacher's
// "wants to show the class – Approve / Not now" bar and tile badge were removed; these tests make sure they stay gone). The Live Screens stream is reused and only forwarded, never decoded, by the teacher's page.
// Run: node tests/class-pointer-present-to-class.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

function fakeEl(tag){
  const el={nodeType:1,tagName:String(tag).toUpperCase(),children:[],style:{},attrs:{},listeners:{},removed:false,textContent:'',hidden:false,disabled:false,className:'',classes:new Set(),get classList(){const c=this.classes;return{add:x=>c.add(x),remove:x=>c.delete(x),contains:x=>c.has(x)}},
    setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},
    addEventListener(t,f){(this.listeners[t]=this.listeners[t]||[]).push(f)},click(){for(const f of this.listeners.click||[])f({stopPropagation(){}})},
    appendChild(c){if(c.parent)c.parent.children=c.parent.children.filter(x=>x!==c);this.children.push(c);c.parent=this;c.parentNode=this;return c},insertBefore(c,ref){if(c.parent)c.parent.children=c.parent.children.filter(x=>x!==c);const i=ref?this.children.indexOf(ref):-1;if(i<0)this.children.push(c);else this.children.splice(i,0,c);c.parent=this;c.parentNode=this;return c},getClientRects(){return this.hidden?[]:[{}]},append(...c){for(const x of c)this.appendChild(x)},replaceChildren(...c){this.children=c},
    remove(){this.removed=true;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;this.parentNode=null}};
  return el;
}

// ---------- the teacher's page ----------
function teacherContext(){
  const sent=[],statuses=[];
  const entries=new Map();
  const add=(id,studentId,name,extra)=>{const p={id,studentId,name,admitted:true,presence:true,activity:'Home',connectedAt:1,connection:{open:true,dataChannel:{bufferedAmount:0},peer:'peer-'+id},...extra};entries.set(id,p);return p};
  const bridge={presence:()=>entries,send:(conn,m)=>{sent.push({to:conn.peer,m})},status:t=>statuses.push(t)};
  const window={ClassPointerBridge:bridge,addEventListener(){}};
  const document={createElement:fakeEl};
  const ctx={window,document,setInterval:()=>1,clearInterval(){},clearTimeout,setTimeout,console,Date,Math,Array,Map,Set,String,Number};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/teacher-present.js'),ctx);
  const to=(peer,type)=>sent.filter(x=>x.to===peer&&x.m.type===type);
  return{window,P:window.ClassPointerPresent,add,sent,statuses,entries,to};
}

test('the teacher starts a boy: every other boy is told, the boy himself is told "self", and only one boy is shown at a time',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni'),c=t.add('c','S3','Chaim');
  assert.equal(t.P.start(a),true);
  assert.equal(t.P.current().studentId,'S1');
  assert.equal(t.to('peer-b','present-start')[0].m.name,'Avi');assert.equal(t.to('peer-b','present-start')[0].m.self,false);
  assert.equal(t.to('peer-a','present-start')[0].m.self,true,'the presenter is not shown his own page (it would mirror itself)');
  assert.ok(t.to('peer-a','mirror-ctl').some(x=>x.m.level==='light'||x.m.level==='full'),'the presenter\'s page is asked to stream');
  t.P.start(b);
  assert.equal(t.P.current().studentId,'S2','starting another boy replaces the first: never two at once');
  assert.equal(t.P.isPresenter(a),false);assert.equal(t.P.isPresenter(b),true);
  assert.ok(t.to('peer-c','present-start').some(x=>x.m.name==='Beni'));
});

test('the presenter\'s Live Screens messages are forwarded untouched to every other boy, never back to him, and only his',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni'),c=t.add('c','S3','Chaim');
  t.P.start(a);t.sent.length=0;
  const packed={type:'mirror-data',c:1,d:new Uint8Array([1,2,3])};
  t.P.relay(a,packed);
  assert.equal(t.to('peer-b','present-data').length,1);assert.equal(t.to('peer-c','present-data').length,1);
  assert.equal(t.to('peer-a','present-data').length,0,'never sent back to the presenter');
  const got=t.to('peer-b','present-data')[0].m;
  assert.equal(got.d,packed.d,'the bytes are passed on as they are: the teacher\'s page does no decoding');assert.equal(got.c,1);assert.ok(Number.isInteger(got.epoch));
  t.P.relay(a,{type:'mirror-ptr',x:.5,y:.5,d:0});assert.equal(t.to('peer-b','present-ptr').length,1);
  t.P.relay(b,{type:'mirror-data',c:0,d:'[]'});
  assert.equal(t.to('peer-c','present-data').length,1,'a boy who is not the presenter is never forwarded');
});

test('a boy who falls behind is skipped (never a gap in the stream) and everybody gets a fresh picture instead',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni');
  t.P.start(a);t.sent.length=0;
  b.connection.dataChannel.bufferedAmount=5000000;
  t.P.relay(a,{type:'mirror-data',c:0,d:'[]'});
  assert.equal(t.to('peer-b','present-data').length,0,'nothing is piled onto a backed-up connection');
});

test('only the teacher can start or stop; a request from an old boy\'s page is ignored and the teacher is not told',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni');
  t.P.fromStudent(a,{type:'present-request'});t.P.fromStudent(a,{type:'present-cancel'});
  assert.equal(t.P.current(),null,'a request never shows anybody');
  assert.ok(!t.statuses.some(s=>/wants to show/.test(s)),'no "wants to show the class" notice for the teacher');
  for(const k of ['approve','decline','requestOf','pending'])assert.equal(t.P[k],undefined,'no '+k+': boys cannot ask');
  t.P.fromStudent(b,{type:'present-start',name:'Beni',self:false});
  t.P.fromStudent(b,{type:'present-stop'});
  assert.equal(t.P.current(),null,'a boy cannot send the start or stop messages himself');
  t.P.start(a);
  assert.equal(t.P.current().studentId,'S1');
  t.P.fromStudent(b,{type:'present-stop'});assert.equal(t.P.current().studentId,'S1','a boy cannot stop the teacher\'s presentation');
});

test('stop tells everybody and ends the presenter\'s stream; nobody is ever sent a "declined" message',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni');
  t.P.fromStudent(a,{type:'present-request'});
  t.P.start(a);t.sent.length=0;t.P.stop();
  assert.equal(t.P.current(),null);
  assert.equal(t.to('peer-a','present-stop').length,1);assert.equal(t.to('peer-b','present-stop').length,1);
  assert.ok(t.to('peer-a','mirror-ctl').some(x=>x.m.level==='off'),'his page stops recording when nobody needs it');
  t.sent.length=0;t.P.relay(a,{type:'mirror-data',c:0,d:'[]'});assert.equal(t.sent.length,0,'nothing is forwarded after Stop');
  assert.ok(!t.sent.some(x=>x.m.type==='present-declined'));
});

test('a boy that is not on the lesson connection cannot be shown, and the teacher is told why',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi',{presence:false});
  assert.equal(t.P.canPresent(a),false);
  assert.equal(t.P.start(a),false);assert.equal(t.P.current(),null);
  assert.ok(t.statuses.some(s=>/not connected/.test(s)));
});

test('the bar at the top of Student Screens shows only the boy being shown, with Stop: never a request row with Approve / Not now',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni');
  const bar=t.P.bar();
  t.P.start(a);t.P.fromStudent(b,{type:'present-request'});
  const texts=JSON.stringify(bar.children.map(r=>r.children.map(c=>c.textContent)));
  assert.match(texts,/Avi is showing the class/);assert.match(texts,/Stop showing/);
  assert.doesNotMatch(texts,/wants to show|Approve|Not now/);
  assert.equal(bar.children.length,1);assert.equal(bar.hidden,false);
  t.P.stop();assert.equal(bar.hidden,true,'nothing shown: the bar is gone');
  const src=read('class-pointer-prototype/teacher-present.js');
  assert.doesNotMatch(src,/wants to show|Approve|Not now|present-declined/);
});

// ---------- the boy's page ----------
function studentContext(opts={}){
  const calls=[],sent=[];
  const html=fakeEl('html'),head=fakeEl('head'),body=fakeEl('body');body.nudges=0;const append=body.appendChild.bind(body);body.appendChild=c=>{if(c.comment)body.nudges++;return append(c)};
  const LM={attach:(m,host,big)=>calls.push(['attach',m,host,big]),fromStudent:(m,msg)=>calls.push(['from',m,msg]),forget:m=>calls.push(['forget',m]),ready:()=>false};
  const window={ClassPointerLiveMirror:LM,addEventListener(){}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/student-present.js'},documentElement:html,head,body,createElement:fakeEl,createComment:t=>Object.assign(fakeEl('#comment'),{comment:t}),querySelector:sel=>sel==='#myBoard:not([hidden]) .boards-bar'?(opts.bar&&!opts.bar.closed?opts.bar:null):null};
  const ticks=[];
  const ctx={window,document,URL,setTimeout,clearTimeout,setInterval:f=>{ticks.push(f);return ticks.length},clearInterval(){},Date,Number,String,Promise,Error,console,Array};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/student-present.js'),ctx);
  const api=window.ClassPointerPresentStudent;
  const find=id=>html.children.find(c=>c.id===id);
  return{api,calls,sent,html,head,body,find,tick:()=>ticks.forEach(f=>f()),send:m=>{sent.push(m);return true}};
}

test('the boy has no "I want to show" button and never sends a request',()=>{
  const s=studentContext();
  s.api.connect(s.send);
  assert.equal(s.find('fttPresentAsk'),undefined,'no ask button');
  assert.equal(s.find('fttPresentSelf'),undefined,'nothing at all while he is not being shown');
  assert.ok(!s.head.children.some(c=>c.id==='fttPresentReserve'),'no strip reserved at the bottom of his page');
  assert.equal(s.sent.length,0);
  const src=read('class-pointer-prototype/student-present.js');
  assert.doesNotMatch(src,/I want to show|present-request|present-cancel|Asked your teacher|fttPresentAsk/);
});

test('the boy the teacher shows is drawn large on the other boy\'s page with his name on top; stop removes it',async()=>{
  const s=studentContext();
  s.api.connect(s.send);
  s.api.message({type:'present-start',name:'Avi',self:false,epoch:3},s.send);
  await wait(10);
  const overlay=s.find('fttPresentOverlay');
  assert.ok(overlay,'full-page view appears');assert.equal(overlay.className,'rr-block','not recorded into this boy\'s own Live Screens picture (no mirror inside a mirror)');
  assert.match(JSON.stringify(overlay.children.map(c=>c.textContent)),/Avi is showing the class/);
  assert.ok(s.calls.some(c=>c[0]==='attach'&&c[3]===false),'replayed at the light rate to keep the CPU low');
  assert.equal(s.find('fttPresentSelf'),undefined,'a watching boy gets no tag');
  const bytes=new Uint8Array([9]);
  s.api.message({type:'present-data',c:1,d:bytes,epoch:3},s.send);
  const from=s.calls.find(c=>c[0]==='from');
  assert.ok(from&&from[2].type==='mirror-data'&&from[2].d===bytes,'the stream is replayed by the same Live Screens code');
  assert.equal(from[1].id,'p3');
  s.api.message({type:'present-data',c:0,d:'[]',epoch:4},s.send);
  assert.equal(s.calls.filter(c=>c[0]==='from').pop()[1].id,'p4','a new epoch (a fresh full picture) starts the replay over');
  s.api.message({type:'present-stop'},s.send);
  assert.equal(overlay.removed,true);assert.ok(s.calls.some(c=>c[0]==='forget'),'the replay is thrown away');
  assert.equal(s.find('fttPresentSelf'),undefined,'and still nothing to press after Stop');
});

test('while he watches a classmate, the boy\'s own page (draw toolbar, Saved tag, banners) is hidden under the view, and comes back on Stop',async()=>{
  // Staging 2026-12-13: the watching boy's own whiteboard toolbar and "Saved" tag sat on top of the classmate he was watching.
  const s=studentContext();
  s.api.connect(s.send);
  s.api.message({type:'present-start',name:'Avi',self:false,epoch:1},s.send);
  await wait(10);
  assert.equal(s.html.classList.contains('ftt-present-watching'),true,'his own page is marked hidden');
  const style=s.head.children.find(c=>c.id==='fttPresentHideOwn');
  assert.ok(style&&!style.removed,'the hiding style is in place');
  assert.match(style.textContent,/body \*\{?|body \*,/);assert.match(style.textContent,/visibility:hidden!important/);
  assert.match(style.textContent,/:not\(#fttPresentOverlay\)/,'the view itself stays visible');
  s.api.message({type:'present-stop'},s.send);
  assert.equal(s.html.classList.contains('ftt-present-watching'),false,'his page is back after Stop');
  assert.ok(!s.head.children.some(c=>c.id==='fttPresentHideOwn'),'the hiding style is gone');
});

test('the boy who is being shown does not see his own page hidden',async()=>{
  const s=studentContext();
  s.api.connect(s.send);
  s.api.message({type:'present-start',name:'Avi',self:true,epoch:1},s.send);
  await wait(10);
  assert.equal(s.html.classList.contains('ftt-present-watching'),false);
});

test('the boy being shown sees "You are showing the class" (a tag, not a button) in its own bottom strip, or in his whiteboard\'s top bar',async()=>{
  const bar=fakeEl('div');const save=fakeEl('button');save.textContent='Save';const back=fakeEl('button');back.textContent='↩ Back to Activity';bar.append(save,back);
  const s=studentContext({bar});
  s.api.connect(s.send);
  assert.equal(bar.children.length,2,'nothing added to the whiteboard bar while he is not shown');
  s.api.message({type:'present-start',name:'Me',self:true,epoch:1},s.send);
  await wait(10);
  const tag=bar.children.find(c=>c.id==='fttPresentSelf');
  assert.ok(tag,'the tag exists, inside the whiteboard bar');assert.equal(tag.tagName,'SPAN','not a button');
  assert.match(tag.textContent,/You are showing the class/);
  assert.deepEqual(bar.children.map(c=>c.id||c.textContent),['Save','fttPresentSelf','↩ Back to Activity'],'just before Back to Activity');
  assert.ok(!s.head.children.some(c=>c.id==='fttPresentReserve'),'no bottom strip needed while it is in the bar');
  bar.closed=true;s.tick();
  assert.equal(tag.parentNode,s.html,'back on the page when the whiteboard closes');
  assert.match(tag.style.cssText,/position:fixed/);
  assert.ok(s.head.children.some(c=>c.id==='fttPresentReserve'),'with its own strip, so it never covers the page');
  const before=s.body.nudges;assert.ok(before>=2,'the Report a bug button is told to look again when the tag appears and moves');
  assert.equal(s.body.children.length,0,'the nudge leaves nothing behind in the page');
  s.api.message({type:'present-stop'},s.send);
  assert.equal(tag.removed,true,'gone when the teacher stops');
  assert.ok(s.body.nudges>before,'and again when it goes');
  assert.ok(!s.head.children.some(c=>c.id==='fttPresentReserve'),'and the strip is given back');
});

test('the boy who is being shown does not see his own page replayed',async()=>{
  const s=studentContext();
  s.api.connect(s.send);
  s.api.message({type:'present-start',name:'Avi',self:true,epoch:1},s.send);
  await wait(10);
  assert.equal(s.find('fttPresentOverlay'),undefined);
  assert.match(s.find('fttPresentSelf').textContent,/You are showing the class/);
  s.api.message({type:'present-data',c:0,d:'[]',epoch:1},s.send);
  assert.equal(s.calls.filter(c=>c[0]==='from').length,0);
});

test('leaving the lesson removes everything',async()=>{
  const s=studentContext();
  s.api.connect(s.send);
  s.api.message({type:'present-declined'},s.send);
  assert.equal(s.find('fttPresentSelf'),undefined,'an old "declined" message shows nothing');
  s.api.message({type:'present-start',name:'Avi',self:false,epoch:1},s.send);await wait(10);
  s.api.disconnect();
  assert.equal(s.find('fttPresentOverlay'),undefined);assert.equal(s.find('fttPresentSelf'),undefined);
});

test('junk from the network is ignored',()=>{
  const s=studentContext();s.api.connect(s.send);
  for(const m of [null,'x',{type:'present-data',c:0,d:'[]',epoch:1},{type:'present-bogus'}])s.api.message(m,s.send);
  assert.equal(s.find('fttPresentOverlay'),undefined);
});

// ---------- wiring (so a later edit cannot silently undo it) ----------
test('wiring: tile button, relay before replay, boy-side loader, bump of every page that loads activity-share.js',()=>{
  const boards=read('class-pointer-prototype/student-boards.js'),room=read('class-pointer-prototype/classroom.js'),share=read('class-pointer-prototype/activity-share.js'),html=read('class-pointer-prototype/classroom.html');
  assert.match(boards,/board-show/);assert.match(boards,/Show '\+unit\.name\+' to the whole class/);
  assert.match(boards,/renderShow\(tile\.show,m,!paused&&!tile\.unit\.group\)/,'the button is on every boy\'s tile, in Student Screens and in Student Whiteboards');
  assert.match(boards,/ClassPointerPresent\?\.isPresenter\(m\)\)return focusId/,'the shown boy is always streamed');
  assert.ok(room.indexOf('ClassPointerPresent?.relay')>0&&room.indexOf('ClassPointerPresent?.relay')<room.indexOf('ClassPointerLiveMirror?.fromStudent(member,message)'));
  assert.match(room,/if\(message\.type==='present-request'\|\|message\.type==='present-cancel'\)return;/,'an old page\'s request is dropped');
  assert.doesNotMatch(boards,/requestOf|\.approve\(|✋ Approve|wants to show/,'no Approve badge on the tiles');
  assert.match(share,/student-present\.js\?v=20261215-noask1/);assert.match(share,/ClassPointerPresentStudent\?\.disconnect/);
  assert.match(html,/teacher-present\.js[^>]*><\/script><script defer src="student-boards\.js/,'teacher-present.js loads before student-boards.js');
  const shareSrc=share.toString();
  assert.doesNotMatch(shareSrc,/type:'present-start'/,'the boy\'s page never sends the start message: only the teacher can start it');
  assert.doesNotMatch(read('class-pointer-prototype/student-present.js'),/type:'present-(start|stop)'/);
});

test('the shown boy\'s own button is hidden outright in every replay (no dark empty box on the watching boys\' screens)',()=>{
  // Owner, 2026-12-13: on the watching boy's screen the "You are showing the class" button showed as a plain dark box.
  const lm=read('class-pointer-prototype/live-mirror-teacher.js');
  assert.match(lm,/new window\.rrweb\.Replayer\(\[\],\{[^}]*insertStyleRules:\['\.ftt-mirror-hide\{display:none!important\}'\]/);
  assert.match(read('class-pointer-prototype/student-present.js'),/pill\.className='rr-block ftt-mirror-hide'/);   // the "You are showing the class" tag
  assert.match(read('class-pointer-prototype/student-present.js'),/live-mirror-teacher\.js\?v=20261213-hidepill1/);
  assert.match(read('class-pointer-prototype/classroom.html'),/live-mirror-teacher\.js\?v=20261213-hidepill1/);
});
