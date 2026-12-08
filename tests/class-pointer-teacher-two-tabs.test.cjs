'use strict';
// Two teacher tabs at once: the first tab owns the lesson, a second tab for the same class is a Student Screens "companion"
// that must never open a second lesson (which used to take the first over and drop the boys). Run: node tests/class-pointer-teacher-two-tabs.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// One shared "computer": every channel with the same name hears the others (never itself), like BroadcastChannel.
function makeHub(){
  const all=[];
  return class FakeChannel{
    constructor(name){this.name=name;this.onmessage=null;all.push(this)}
    postMessage(data){const copy=structuredClone(data);for(const c of all)if(c!==this&&c.name===this.name)setTimeout(()=>c.onmessage&&c.onmessage({data:copy}),0)}
    close(){}
  };
}
function tabContext(Channel,url){
  const sent=[],dash=[],joined=[],left=[],mirror=[],boards=[],status=[];
  const presence=new Map(),members=new Map();
  const window={B3_APP_CONTEXT:{workspaceId:'ws1'},addEventListener(){},
    ClassPointerBoards:{studentJoined:p=>joined.push(p.id),studentLeft:p=>left.push(p.id),fromStudent:(p,m)=>boards.push([p.id,m.type])},
    ClassPointerLiveMirror:{fromStudent:(p,m)=>mirror.push([p.id,m.type])},
    ClassPointerDashboard:{setStudentScreenSharing:async v=>{dash.push(['setStudentScreenSharing',v])},requestScreenSharing:async()=>{dash.push(['requestScreenSharing'])},requestStudentDestination:async(d,p)=>{dash.push(['requestStudentDestination',d,p])},updateActivityPermissions:async p=>{dash.push(['updateActivityPermissions',p])},publish:async()=>{dash.push(['publish'])}}};
  let started=false;
  window.ClassPointerBridge={started:()=>started||window.ClassPointerTeacherTabs.isCompanion(),status:m=>status.push(m),presence:()=>presence,members:()=>members,send:(conn,msg)=>sent.push([conn.peer,msg])};
  const document={dispatchEvent(){}};
  const ctx={window,document,location:{href:url},URL,BroadcastChannel:Channel,setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},CustomEvent:function(){},Event:function(){},structuredClone,Date,Math,Array,Object,String,Number,Promise,Map,Set,JSON};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/teacher-tabs.js'),ctx);
  return{window,api:window.ClassPointerTeacherTabs,sent,dash,joined,left,mirror,boards,status,presence,members,start(){started=true}};
}
const URL1='https://sols.tools/class-pointer-prototype/classroom.html?class=CLS1';
const boy=(id,extra={})=>({id,studentId:'s-'+id,name:'Boy '+id,admitted:true,presence:true,activity:'Shorashim',connectedAt:1,connection:{open:true,peer:id,send(){}},...extra});

test('a second tab becomes a Student Screens window instead of opening a second lesson',async()=>{
  const Channel=makeHub(),owner=tabContext(Channel,URL1),second=tabContext(Channel,URL1);
  assert.equal(await second.api.probe(),false,'nobody is teaching yet, so a normal tab starts its own lesson');
  owner.start();
  assert.equal(await second.api.probe(),true,'the first tab is teaching, so the second joins it');
  second.api.becomeCompanion();
  assert.equal(second.api.isCompanion(),true);
  assert.equal(second.window.ClassPointerBridge.started(),true,'Student Screens treats the window as open');
  assert.equal(owner.api.isCompanion(),false,'the first tab stays the owner (it is never replaced)');
});

test('a tab of another class never joins this lesson',async()=>{
  const Channel=makeHub(),owner=tabContext(Channel,URL1),other=tabContext(Channel,URL1.replace('CLS1','CLS2'));
  owner.start();
  assert.equal(await other.api.probe(),false);
});

test('the companion sees the boys and what each boy streams, and the owner keeps its own boys',async()=>{
  const Channel=makeHub(),owner=tabContext(Channel,URL1),second=tabContext(Channel,URL1);
  owner.start();owner.presence.set('presence:a',boy('presence:a'));owner.presence.set('presence:b',boy('presence:b',{name:'Boy B'}));
  assert.equal(await second.api.probe(),true);second.api.becomeCompanion();await sleep(150);
  assert.equal(second.presence.size,2,'both boys appear in the second tab');
  assert.equal(JSON.stringify(second.joined.sort()),'["presence:a","presence:b"]','Student Screens is told about them');
  assert.equal(owner.presence.size,2);
  // Live Screens data and whiteboard messages pass through.
  owner.api.fromStudent(owner.presence.get('presence:a'),{type:'mirror-data',c:0,d:'[]'});
  owner.api.fromStudent(owner.presence.get('presence:a'),{type:'board-add',stroke:{}});
  owner.api.fromStudent(owner.presence.get('presence:a'),{type:'point',point:{}});
  await sleep(150);
  assert.equal(JSON.stringify(second.mirror),'[["presence:a","mirror-data"]]');
  assert.equal(JSON.stringify(second.boards),'[["presence:a","board-add"]]');
  // A boy leaves and another joins: the companion follows.
  owner.presence.delete('presence:b');owner.presence.set('presence:c',boy('presence:c'));owner.api.pushRoster();await sleep(300);
  assert.equal(JSON.stringify(Array.from(second.presence.keys()).sort()),'["presence:a","presence:c"]');
  assert.equal(JSON.stringify(second.left),'["presence:b"]');
});

test('what the companion sends to a boy goes through the owner, and only the short allowed list',async()=>{
  const Channel=makeHub(),owner=tabContext(Channel,URL1),second=tabContext(Channel,URL1);
  owner.start();owner.presence.set('presence:a',boy('presence:a'));
  await second.api.probe();second.api.becomeCompanion();await sleep(150);
  const proxy=second.presence.get('presence:a');
  proxy.connection.send({type:'mirror-ctl',level:'light'});
  proxy.connection.send({type:'board-mode',on:true,mode:'screens'});
  proxy.connection.send({type:'ended'});                       // never allowed
  proxy.connection.send({type:'lesson-marks',points:{}});      // never allowed
  await sleep(150);
  assert.equal(JSON.stringify(owner.sent.map(x=>[x[0],x[1].type])),'[["presence:a","mirror-ctl"],["presence:a","board-mode"]]');
  assert.equal(owner.api.companionWant('presence:a'),'light','the owner remembers the companion is watching him');
  // A message from some other tab that never attached is ignored.
  const stranger=tabContext(Channel,URL1);
  const before=owner.sent.length;
  stranger.window.ClassPointerTeacherTabs.becomeCompanion=stranger.api.becomeCompanion;
  stranger.api.state();
  assert.equal(owner.sent.length,before);
});

test('the companion\'s class-record changes are done by the owner; the companion never publishes a lesson',async()=>{
  const Channel=makeHub(),owner=tabContext(Channel,URL1),second=tabContext(Channel,URL1);
  owner.start();await second.api.probe();second.api.becomeCompanion();await sleep(150);
  await second.window.ClassPointerDashboard.setStudentScreenSharing(true);
  await second.window.ClassPointerDashboard.updateActivityPermissions({a:1});
  await second.window.ClassPointerDashboard.requestStudentDestination('screens',{x:1});
  await sleep(150);
  assert.equal(JSON.stringify(owner.dash),'[["setStudentScreenSharing",true],["updateActivityPermissions",{"a":1}],["requestStudentDestination","screens",{"x":1}]]','Student Screens button in a second tab asks the owner to send the class');
  assert.equal(second.dash.length,0,'nothing was written from the second tab');
  assert.ok(!owner.dash.some(d=>d[0]==='publish'));
});

test('a companion that went away stops being served, and a closed owner tells the companion',async()=>{
  const Channel=makeHub(),owner=tabContext(Channel,URL1),second=tabContext(Channel,URL1);
  owner.start();owner.presence.set('presence:a',boy('presence:a'));
  await second.api.probe();second.api.becomeCompanion();await sleep(150);
  second.presence.get('presence:a').connection.send({type:'mirror-ctl',level:'full'});await sleep(150);
  assert.equal(owner.api.companionWant('presence:a'),'full');
  second.api.leave();await sleep(150);
  assert.equal(owner.api.companionWant('presence:a'),'','after it leaves the owner no longer keeps its ask alive');
  const third=tabContext(Channel,URL1);await third.api.probe();third.api.becomeCompanion();await sleep(150);
  owner.api.ownerEnded();await sleep(150);
  assert.equal(third.presence.size,0,'the companion drops the boys when the owner closes');
  assert.ok(third.status.some(s=>/closed/.test(s)));
});

// ---------- wiring (source-level guards) ----------
test('wiring: startClass checks for an open lesson before it makes its own, and a companion never publishes or ends it',()=>{
  const src=read('class-pointer-prototype/classroom.js');
  const start=src.indexOf('async function startClass()');
  const probe=src.indexOf('ClassPointerTeacherTabs.probe()',start),make=src.indexOf("makePeer('class-pointer-'+crypto.randomUUID())",start);
  assert.ok(start>0&&probe>start&&make>probe,'probe happens before the teacher peer and lesson record are created');
  assert.match(src,/becomeCompanion\(\);return\}/);
  assert.match(src,/function endClass\(\)\{[^\n]*\n[^\n]*\n\s*if\(window\.ClassPointerTeacherTabs\?\.isCompanion\?\.\(\)\)\{window\.ClassPointerTeacherTabs\.leave\(\);return endPromise\}/,'closing a companion never ends the lesson');
  assert.match(src,/started:\(\)=>started\|\|window\.ClassPointerTeacherTabs\?\.isCompanion\?\.\(\)===true/);
  assert.match(src,/window\.ClassPointerTeacherTabs\?\.fromStudent\(member,message\)/,'boys\' data is passed to companions');
  assert.match(src,/window\.ClassPointerTeacherTabs\?\.pushRoster\(\)/);
  assert.match(read('class-pointer-prototype/classroom.html'),/teacher-tabs\.js\?v=[^"]*"><\/script><script defer src="classroom\.js/,'loaded before classroom.js');
  assert.match(read('class-pointer-prototype/student-boards.js'),/companionWant\?\.\(p\.id\)/,'the owner does not switch off what the companion asked for');
  const tabs=read('class-pointer-prototype/teacher-tabs.js');
  assert.doesNotMatch(tabs,/firebase|localStorage|sessionStorage|fetch\(/,'nothing leaves this computer and nothing is stored');
  assert.match(tabs,/SEND_OK=/);assert.match(tabs,/DASH_OK=/);
});
