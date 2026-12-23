'use strict';
// 17 Dec 2026, live: tiles in a Student Screens window stayed "Reconnecting… 4 min ago" / "On another tab or app" until the teacher refreshed.
// A browser slows a hidden tab's timers to once a minute. The window's list of boys was then a minute old, its own "silent for a minute"
// sweep dropped every boy, and the list could never put him back. These tests run the real teacher-tabs.js and the real sweep.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',f),'utf8');
const tabsSrc=read('teacher-tabs.js'),roomSrc=read('classroom.js');
const settle=()=>new Promise(r=>setTimeout(r,20));

// One computer with a clock the test moves by hand. Channel messages arrive at once, in order.
function computer(){
  const clock={now:1e12},channels=[];
  class FakeDate extends Date{static now(){return clock.now}}
  class Channel{constructor(name){this.name=name;channels.push(this)}postMessage(d){const copy=structuredClone(d);for(const c of channels)if(c!==this&&c.name===this.name&&!c.off)queueMicrotask(()=>c.onmessage?.({data:copy}))}}
  function tab(){
    const presence=new Map(),members=new Map(),status=[],gone=[],sent=[],mirror=[],timers=[],on={win:{},doc:{}};
    const listen=where=>(type,fn)=>{(on[where][type]=on[where][type]||[]).push(fn)};
    let started=false,mine;
    const document={hidden:false,dispatchEvent(){},addEventListener:listen('doc')};
    const window={B3_APP_CONTEXT:{workspaceId:'ws'},addEventListener:listen('win'),ClassPointerLiveMirror:{fromStudent:(p,m)=>mirror.push([p.id,m.type])},ClassPointerBoards:{lessonGone:on=>gone.push(on)}};
    window.ClassPointerBridge={started:()=>started||window.ClassPointerTeacherTabs.isCompanion(),status:t=>status.push(t),presence:()=>presence,members:()=>members,send:(c,m)=>sent.push([c.peer,m.type,m.level])};
    const ctx={window,document,location:{href:'https://sols.tools/class-pointer-prototype/classroom.html?class=C1'},URL,BroadcastChannel:function(n){return mine=new Channel(n)},
      setTimeout,clearTimeout,setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearInterval(id){if(timers[id-1])timers[id-1].off=true},
      CustomEvent:function(){},Event:function(){},structuredClone,Date:FakeDate};
    vm.createContext(ctx);vm.runInContext(tabsSrc,ctx);
    // The real sweep from classroom.js, on this tab's own lists.
    const a=roomSrc.indexOf('const SILENT_MS=60000;'),b=roomSrc.indexOf('},5000);',a)+8;assert.ok(a>0&&b>a);
    const peer={destroyed:false,disconnected:false,socket:{_socket:{readyState:1}}};let sweep=null;const links=[];
    new Function('isTeacher','window','presence','members','setInterval','Date','peer','dropPresence','removeMember','links','isStarted',
      "let lastSweepAt=Date.now(),sweepDrops=0;const started=true;const teacherWoke=()=>{if(!isStarted())return;for(const m of presence.values())m.lastPing=m.lastPing?Date.now():0};const teacherReconnectNow=f=>links.push(f);"+roomSrc.slice(a,b))
      (true,window,presence,members,fn=>{sweep=fn},FakeDate,peer,m=>presence.delete(m.id),m=>members.delete(m.id),links,()=>started);
    return{api:window.ClassPointerTeacherTabs,window,document,presence,status,gone,sent,mirror,peer,links,sweep:()=>sweep(),
      start(){started=true},stop(){started=false;mine.off=true},
      beat(){for(const t of timers)if(!t.off)t.fn()},
      fire(type,event={}){for(const fn of [...(on.win[type]||[]),...(on.doc[type]||[])])fn({type,...event})}};
  }
  return{clock,tab};
}
const boy=(id,now,extra={})=>({id,studentId:'s-'+id,name:'Boy '+id,admitted:true,presence:true,activity:'Halacha',connectedAt:now,lastPing:now,tabVisible:true,connection:{open:true,peer:id,send(){}},...extra});
async function twoTabs(){
  const pc=computer(),owner=pc.tab(),win=pc.tab();
  owner.start();for(const id of ['a','b'])owner.presence.set(id,boy(id,pc.clock.now));
  assert.equal(await win.api.probe(),true);win.api.becomeCompanion();await settle();
  assert.equal(win.presence.size,2);
  return{pc,owner,win};
}
const pings=(pc,owner)=>{for(const m of owner.presence.values())m.lastPing=pc.clock.now};

test('the window was in the background for minutes: no boy is dropped, and every tile is current again without a refresh',async()=>{
  const{pc,owner,win}=await twoTabs();win.document.hidden=true;
  for(let minute=0;minute<5;minute++){
    pc.clock.now+=64000;pings(pc,owner);owner.beat();
    win.sweep();                                    // its list is now over a minute old
    assert.equal(win.presence.size,2,'minute '+minute+': the window must not drop the boys');
    win.beat();await settle();
  }
  pc.clock.now+=64000;pings(pc,owner);owner.beat();win.sweep();
  win.document.hidden=false;win.fire('visibilitychange');await settle();
  assert.equal(win.presence.size,2);
  for(const m of win.presence.values())assert.equal(m.lastPing,pc.clock.now,'the list is fresh the moment the teacher looks');
});

test('a boy the window lost for any reason comes back with the next list',async()=>{
  const{win}=await twoTabs();
  win.presence.delete('a');win.beat();await settle();
  assert.deepEqual(Array.from(win.presence.keys()).sort(),['a','b']);
});

test('a boy who turns to another page is followed: hidden in the old one, visible in the new one',async()=>{
  const{pc,owner,win}=await twoTabs();
  Object.assign(owner.presence.get('a'),{tabVisible:false,lookAt:0});
  owner.presence.set('a2',boy('a2',pc.clock.now,{studentId:'s-a'}));win.beat();await settle();
  assert.equal(win.presence.get('a').tabVisible,false);assert.equal(win.presence.get('a2').tabVisible,true);
});

test('the lesson tab is refreshed: the window joins the new lesson by itself',async()=>{
  const{pc,owner,win}=await twoTabs();
  owner.api.ownerEnded();owner.stop();await settle();
  assert.equal(win.presence.size,0);assert.match(win.status.at(-1),/reconnects by itself/);
  const again=pc.tab();assert.equal(await again.api.probe(),false,'the window never claims to be teaching');
  again.start();again.presence.set('n',boy('n',pc.clock.now));
  win.beat();await settle();
  assert.deepEqual(Array.from(win.presence.keys()),['n']);assert.match(win.status.at(-1),/connected to your lesson again/);
});

test('a lesson tab that vanished without a word is noticed, said, and rejoined',async()=>{
  const{pc,owner,win}=await twoTabs();owner.stop();
  pc.clock.now+=16000;win.beat();await settle();assert.match(win.status.at(-1),/Reconnecting by itself/);
  const n=win.status.length;pc.clock.now+=3000;win.beat();assert.equal(win.status.length,n,'said once, not every 3 seconds');
  const again=pc.tab();again.start();again.presence.set('n',boy('n',pc.clock.now));win.beat();await settle();
  assert.deepEqual(Array.from(win.presence.keys()),['n']);
});

test('after a quiet spell the window gets whole pictures again, not only changes',async()=>{
  const{pc,owner,win}=await twoTabs();owner.presence.get('a').mirrorLevel='light';
  const ask=async()=>{owner.sent.length=0;win.presence.get('a').connection.send({type:'mirror-ctl',level:'light'});await settle();return owner.sent.map(x=>x[2])};
  assert.deepEqual(await ask(),['off','light']);assert.deepEqual(await ask(),['light']);
  pc.clock.now+=20000;pings(pc,owner);owner.beat();win.beat();await settle();
  assert.deepEqual(await ask(),['off','light'],'off and on makes his page send a whole picture');
});

test('a window restored by the browser (back button) starts asking again; a closed one stays quiet',async()=>{
  const{owner,win}=await twoTabs();win.fire('pagehide');await settle();assert.equal(owner.api.state().companions,0);
  win.beat();win.fire('focus');await settle();assert.equal(owner.api.state().companions,0);
  win.fire('pageshow',{persisted:true});await settle();assert.equal(owner.api.state().companions,1);
});

test('the lesson tab itself still drops a boy who is silent for a minute',async()=>{
  const{pc,owner}=await twoTabs();owner.sweep();
  for(let i=0;i<13;i++){pc.clock.now+=5000;owner.presence.get('b').lastPing=pc.clock.now;owner.sweep()}
  assert.deepEqual(Array.from(owner.presence.keys()),['b']);
});

test('the lesson tab repairs a dead link by itself, but leaves one that is being rebuilt alone',async()=>{
  const{owner}=await twoTabs(),s=owner.peer.socket._socket;
  owner.sweep();owner.sweep();assert.equal(owner.links.length,0,'healthy');
  s.readyState=0;owner.sweep();owner.sweep();assert.equal(owner.links.length,0,'connecting');
  s.readyState=3;owner.sweep();assert.equal(owner.links.length,0,'one look is not enough');owner.sweep();assert.deepEqual(owner.links,[false]);
  s.readyState=1;owner.peer.disconnected=true;owner.sweep();owner.sweep();assert.equal(owner.links.length,2);
});

// 23 Dec 2026, live: a lesson ended while a second window showed Student Screens. The window kept its boys ("11 of 13 connected") and every tile
// said "Reconnecting… 2-23 min ago" until the teacher refreshed it.
test('the lesson ends while the window is in the background: it is told, and its old tiles go',async()=>{
  const{pc,owner,win}=await twoTabs();win.document.hidden=true;
  pc.clock.now+=20000;pings(pc,owner);owner.beat();assert.equal(owner.api.state().companions,0,'a window that went quiet is no longer counted');
  owner.api.ownerEnded();owner.stop();await settle();
  assert.equal(win.presence.size,0,'no boy of the ended lesson is left');assert.deepEqual(win.gone,[]);
  pc.clock.now+=60000;win.document.hidden=false;win.fire('visibilitychange');await settle();
  assert.deepEqual(win.gone,[true],'the old pictures go the moment he looks');
  const again=pc.tab();again.start();again.presence.set('n',boy('n',pc.clock.now));win.beat();await settle();
  assert.deepEqual(Array.from(win.presence.keys()),['n']);assert.deepEqual(win.gone,[true,false]);
});

test('the lesson tab crashed: after 15 quiet seconds no boy is called connected any more',async()=>{
  const{pc,owner,win}=await twoTabs();owner.stop();
  pc.clock.now+=14000;win.beat();assert.equal(win.presence.size,2);
  pc.clock.now+=2000;win.beat();await settle();
  assert.equal(win.presence.size,0);assert.deepEqual(win.gone,[true]);
});

test('a quick refresh of the lesson tab keeps the last pictures on show',async()=>{
  const{pc,owner,win}=await twoTabs();owner.api.ownerEnded();owner.stop();await settle();
  pc.clock.now+=6000;win.beat();const again=pc.tab();again.start();again.presence.set('n',boy('n',pc.clock.now));win.beat();await settle();
  assert.deepEqual(win.gone,[]);assert.deepEqual(Array.from(win.presence.keys()),['n']);
});

test('a tab that runs no lesson cannot tell the window that the lesson is gone',async()=>{
  const{pc,win}=await twoTabs();const stray=pc.tab();stray.api.ownerEnded();await settle();
  assert.equal(win.presence.size,2);
});

test('Student Screens takes the pictures away and says why',()=>{
  const src=read('student-boards.js');
  assert.match(src,/lessonGone\(gone\)\{[^}]*noLesson=!!gone;\s*if\(noLesson\)for\(const t of tiles\.values\(\)\)t\.gone=true;\s*if\(on\)syncTiles\(\)/);
  assert.match(src,/empty\.textContent=noLesson\?NO_LESSON:/);
  assert.match(src,/view\.hidden\|\|noLesson\)\{/,'and the "N of N connected" bar is not shown');
});
