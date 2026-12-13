'use strict';
// Show to class regression tests: the teacher shows ONE boy (his live page / whiteboard) large on every other boy's page until the teacher stops it.
// Only the teacher starts or stops it; boys can only ask. The Live Screens stream is reused and only forwarded, never decoded, by the teacher's page.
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

test('only the teacher can start or stop: a boy\'s request just waits, it never starts anything',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni');
  t.P.fromStudent(a,{type:'present-request'});
  assert.equal(t.P.current(),null,'a request alone never shows anybody');
  assert.equal(t.P.requestOf('S1'),true);
  assert.ok(t.statuses.some(s=>/Avi wants to show the class/.test(s)),'the teacher is told');
  t.P.fromStudent(b,{type:'present-start',name:'Beni',self:false});
  t.P.fromStudent(b,{type:'present-stop'});
  assert.equal(t.P.current(),null,'a boy cannot send the start or stop messages himself');
  t.P.approve('S1');
  assert.equal(t.P.current().studentId,'S1');assert.equal(t.P.requestOf('S1'),false);
  t.P.fromStudent(b,{type:'present-stop'});assert.equal(t.P.current().studentId,'S1','a boy cannot stop the teacher\'s presentation');
});

test('decline tells only that boy; stop tells everybody and ends the presenter\'s stream',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni');
  t.P.fromStudent(a,{type:'present-request'});t.P.decline('S1');
  assert.equal(t.to('peer-a','present-declined').length,1);assert.equal(t.to('peer-b','present-declined').length,0);assert.equal(t.P.requestOf('S1'),false);
  t.P.start(a);t.sent.length=0;t.P.stop();
  assert.equal(t.P.current(),null);
  assert.equal(t.to('peer-a','present-stop').length,1);assert.equal(t.to('peer-b','present-stop').length,1);
  assert.ok(t.to('peer-a','mirror-ctl').some(x=>x.m.level==='off'),'his page stops recording when nobody needs it');
  t.sent.length=0;t.P.relay(a,{type:'mirror-data',c:0,d:'[]'});assert.equal(t.sent.length,0,'nothing is forwarded after Stop');
});

test('a boy that is not on the lesson connection cannot be shown, and the teacher is told why',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi',{presence:false});
  assert.equal(t.P.canPresent(a),false);
  assert.equal(t.P.start(a),false);assert.equal(t.P.current(),null);
  assert.ok(t.statuses.some(s=>/not connected/.test(s)));
});

test('the bar at the top of Student Screens lists the boy shown (with Stop) and each request (Approve / Not now)',()=>{
  const t=teacherContext();
  const a=t.add('a','S1','Avi'),b=t.add('b','S2','Beni');
  const bar=t.P.bar();
  t.P.start(a);t.P.fromStudent(b,{type:'present-request'});
  const texts=JSON.stringify(bar.children.map(r=>r.children.map(c=>c.textContent)));
  assert.match(texts,/Avi is showing the class/);assert.match(texts,/Stop showing/);assert.match(texts,/Beni wants to show the class/);assert.match(texts,/Approve/);assert.match(texts,/Not now/);
  assert.equal(bar.hidden,false);
});

// ---------- the boy's page ----------
function studentContext(opts={}){
  const calls=[],sent=[];
  const html=fakeEl('html'),head=fakeEl('head');
  const LM={attach:(m,host,big)=>calls.push(['attach',m,host,big]),fromStudent:(m,msg)=>calls.push(['from',m,msg]),forget:m=>calls.push(['forget',m]),ready:()=>false};
  const window={ClassPointerLiveMirror:LM,addEventListener(){}};
  const document={currentScript:{src:'https://sols.tools/class-pointer-prototype/student-present.js'},documentElement:html,head,createElement:fakeEl,querySelector:sel=>sel==='#myBoard:not([hidden]) .boards-bar'?(opts.bar&&!opts.bar.closed?opts.bar:null):null};
  const ticks=[];
  const ctx={window,document,URL,setTimeout,clearTimeout,setInterval:f=>{ticks.push(f);return ticks.length},clearInterval(){},Date,Number,String,Promise,Error,console,Array};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/student-present.js'),ctx);
  const api=window.ClassPointerPresentStudent;
  const find=id=>html.children.find(c=>c.id===id);
  return{api,calls,sent,html,head,find,tick:()=>ticks.forEach(f=>f()),send:m=>{sent.push(m);return true}};
}

test('the boy sees "I want to show"; tapping sends a request to the teacher, tapping again cancels it',()=>{
  const s=studentContext();
  assert.equal(s.find('fttPresentAsk'),undefined,'no button before he is connected to the lesson');
  s.api.connect(s.send);
  const pill=s.find('fttPresentAsk');
  assert.ok(pill&&/I want to show/.test(pill.textContent));assert.match(pill.className,/(^| )rr-block( |$)/,'the button is kept out of the Live Screens picture');assert.match(pill.className,/(^| )ftt-mirror-hide( |$)/,'and hidden outright where it is replayed');
  pill.click();assert.deepEqual(s.sent.map(m=>m.type),['present-request']);assert.match(pill.textContent,/Asked your teacher/);
  pill.click();assert.deepEqual(s.sent.map(m=>m.type),['present-request','present-cancel']);assert.match(pill.textContent,/I want to show/);
  assert.ok(s.head.children.some(c=>c.id==='fttPresentReserve'),'the button has its own strip, so it never covers the page');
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
  assert.equal(s.find('fttPresentAsk'),undefined,'the button is out of the way while somebody is shown');
  const bytes=new Uint8Array([9]);
  s.api.message({type:'present-data',c:1,d:bytes,epoch:3},s.send);
  const from=s.calls.find(c=>c[0]==='from');
  assert.ok(from&&from[2].type==='mirror-data'&&from[2].d===bytes,'the stream is replayed by the same Live Screens code');
  assert.equal(from[1].id,'p3');
  s.api.message({type:'present-data',c:0,d:'[]',epoch:4},s.send);
  assert.equal(s.calls.filter(c=>c[0]==='from').pop()[1].id,'p4','a new epoch (a fresh full picture) starts the replay over');
  s.api.message({type:'present-stop'},s.send);
  assert.equal(overlay.removed,true);assert.ok(s.calls.some(c=>c[0]==='forget'),'the replay is thrown away');
  assert.ok(s.find('fttPresentAsk'),'the button comes back');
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

test('while the boy\'s whiteboard is open, the button sits in the whiteboard\'s top bar (before Back to Activity), and goes back to its strip when it closes',async()=>{
  // Staging 2026-12-13: the whiteboard is a full-screen layer above the page, so the button in its bottom strip was hidden under it:
  // a boy on his whiteboard could not ask, and the boy being shown could not see "You are showing the class".
  const bar=fakeEl('div');const save=fakeEl('button');save.textContent='Save';const back=fakeEl('button');back.textContent='↩ Back to Activity';bar.append(save,back);
  const s=studentContext({bar});
  s.api.connect(s.send);
  const pill=s.find('fttPresentAsk')||bar.children.find(c=>c.id==='fttPresentAsk');
  assert.ok(pill,'the button exists');
  assert.equal(pill.parentNode,bar,'inside the whiteboard bar');
  assert.deepEqual(bar.children.map(c=>c.id||c.textContent),['Save','fttPresentAsk','↩ Back to Activity'],'just before Back to Activity');
  assert.match(pill.style.cssText,/position:static/);
  assert.ok(!s.head.children.some(c=>c.id==='fttPresentReserve'),'no bottom strip needed while it is in the bar');
  s.api.message({type:'present-start',name:'Me',self:true,epoch:1},s.send);
  await wait(10);
  assert.match(pill.textContent,/You are showing the class/,'the boy being shown sees it on his whiteboard');
  bar.closed=true;s.tick();
  assert.equal(pill.parentNode,s.html,'back on the page when the whiteboard closes');
  assert.match(pill.style.cssText,/position:fixed/);
  assert.ok(s.head.children.some(c=>c.id==='fttPresentReserve'),'with its own strip again');
});

test('the boy who is being shown does not see his own page replayed, and cannot press the button',async()=>{
  const s=studentContext();
  s.api.connect(s.send);
  s.api.message({type:'present-start',name:'Avi',self:true,epoch:1},s.send);
  await wait(10);
  assert.equal(s.find('fttPresentOverlay'),undefined);
  const pill=s.find('fttPresentAsk');assert.match(pill.textContent,/You are showing the class/);assert.equal(pill.disabled,true);
  s.api.message({type:'present-data',c:0,d:'[]',epoch:1},s.send);
  assert.equal(s.calls.filter(c=>c[0]==='from').length,0);
});

test('a declined request says so for a few seconds; leaving the lesson removes everything',async()=>{
  const s=studentContext();
  s.api.connect(s.send);s.find('fttPresentAsk').click();
  s.api.message({type:'present-declined'},s.send);
  assert.match(s.find('fttPresentAsk').textContent,/not now/i);assert.equal(s.api.state().asked,false);
  s.api.message({type:'present-start',name:'Avi',self:false,epoch:1},s.send);await wait(10);
  s.api.disconnect();
  assert.equal(s.find('fttPresentOverlay'),undefined);assert.equal(s.find('fttPresentAsk'),undefined);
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
  assert.match(room,/present-request/);assert.match(share,/student-present\.js\?v=20261213-hidepill1/);assert.match(share,/ClassPointerPresentStudent\?\.disconnect/);
  assert.match(html,/teacher-present\.js[^>]*><\/script><script defer src="student-boards\.js/,'teacher-present.js loads before student-boards.js');
  const shareSrc=share.toString();
  assert.doesNotMatch(shareSrc,/type:'present-start'/,'the boy\'s page never sends the start message: only the teacher can start it');
  assert.doesNotMatch(read('class-pointer-prototype/student-present.js'),/type:'present-(start|stop)'/);
});

test('the shown boy\'s own button is hidden outright in every replay (no dark empty box on the watching boys\' screens)',()=>{
  // Owner, 2026-12-13: on the watching boy's screen the "You are showing the class" button showed as a plain dark box.
  const lm=read('class-pointer-prototype/live-mirror-teacher.js');
  assert.match(lm,/new window\.rrweb\.Replayer\(\[\],\{[^}]*insertStyleRules:\['\.ftt-mirror-hide\{display:none!important\}'\]/);
  assert.match(read('class-pointer-prototype/student-present.js'),/pill\.className='rr-block ftt-mirror-hide'/);
  assert.match(read('class-pointer-prototype/student-present.js'),/live-mirror-teacher\.js\?v=20261213-hidepill1/);
  assert.match(read('class-pointer-prototype/classroom.html'),/live-mirror-teacher\.js\?v=20261213-hidepill1/);
});
