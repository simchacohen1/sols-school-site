'use strict';
// Principal watch-only view of Live Screens. SYNTHETIC data only, in memory. If one of these fails, a later change opened the view to
// somebody who must not have it, or let the watcher change something.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const core=require('../backend/functions/class-pointer-watch-core.cjs');
const page=require('../principal-watch/watch.js');
const W='b3Games/workspaces/b3-2026/',ROOM='class-pointer-12345678-1234-1234-1234-123456789abc',PEER='class-pointer-watch-0001';

function fixture(){
  const now=Date.now(),data={};
  const put=(p,v)=>{const k=p.split('/');let o=data;for(const x of k.slice(0,-1))o=o[x]=o[x]||{};if(v===null)delete o[k.at(-1)];else o[k.at(-1)]=v};
  const get=p=>p.split('/').reduce((o,k)=>o==null?undefined:o[k],data);
  const cls=(id,schoolId,teacher,grant=true)=>put(W+'classes/'+id,{name:'Class '+id,active:true,...(schoolId?{schoolId}:{}),toolGrants:grant?{'class-pointer':true}:{},classPointerSessions:{[ROOM]:{roomId:ROOM,teacherUid:teacher,createdAt:now,lastSeenAt:now}}});
  cls('mine','school-a','t1');cls('other','school-b','t2');cls('notassigned','school-a','t1');cls('noschool','','t1');cls('nopointer','school-a','t1',false);
  const ids={mine:true,other:true,noschool:true,nopointer:true};   // a supervised teacher who also teaches in another school brings 'other' along
  const person=(uid,type,schoolId,classIds)=>{put(W+'teachers/'+uid,{active:true,accountType:type,classIds,inviteId:'inv_'+uid});put(W+'teacherInvites/inv_'+uid,{active:true,accountType:type,claimedUid:uid,schoolId,classIds})};
  person('p1','principal','school-a',ids);person('p2','principal','',ids);
  person('t1','teacher','school-a',{mine:true,notassigned:true,noschool:true,nopointer:true});person('t2','teacher','school-b',{other:true});person('t3','teacher','school-a',{mine:true});
  const store={get:async p=>{const v=get(p);return v===undefined?null:structuredClone(v)},set:async(p,v)=>put(p,structuredClone(v)),
    transaction:async(p,fn)=>{const cur=get(p);let out=fn(null);if(out===undefined)return null;if(cur!==undefined){out=fn(structuredClone(cur));if(out===undefined)return null}if(out!==null)put(p,out);return out}};
  const call=(uid,body,extra)=>core.handle({store,identity:{uid,...extra},body}).then(r=>r,e=>({code:e.code,error:e.message}));
  return {data,put,get,call,issue:(uid='p1',classId='mine',peerId=PEER)=>call(uid,{action:'issue',classId,room:ROOM,peerId}),
    verify:(token,uid='t1',classId='mine',peerId=PEER)=>call(uid,{action:'verify',classId,room:ROOM,token,peerId})};
}

test('a principal gets a pass for his own class in his own school, and the lesson\'s teacher can verify it',async()=>{
  const f=fixture(),pass=await f.issue();assert.equal(pass.ok,true,JSON.stringify(pass));
  const v=await f.verify(pass.token);assert.equal(v.ok,true,JSON.stringify(v));assert.equal(v.viewer,core.viewerKey('p1'));
  assert.equal(JSON.stringify(f.data).includes(pass.token),false,'only the hash is stored');
  assert.deepEqual((await f.call('p1',{action:'list'})).classes.map(c=>c.id),['mine'],'the list has only his own school\'s assigned classes');
});

test('refused: another school, not assigned, no school set, no Class Pointer, a teacher, a student sign-in',async()=>{
  const f=fixture();
  for(const id of ['other','notassigned','noschool','nopointer','missing'])assert.equal((await f.issue('p1',id)).code,403,id);
  assert.equal((await f.issue('p2')).code,403,'a principal with no school');
  assert.equal((await f.issue('t3')).code,403,'a regular teacher of the very same class');
  assert.equal((await f.call('t1',{action:'list'})).code,403);
  assert.equal((await f.issue('nobody')).code,403);
  assert.equal((await f.call('p1',{action:'issue',classId:'mine',room:ROOM,peerId:PEER},{b3StudentId:'s1'})).code,403);
});

test('refused: a removed or switched-off principal, at once and also after his pass was given; and recheck drops him',async()=>{
  for(const [p,v] of [['teachers/p1/active',false],['teacherInvites/inv_p1/active',false],['teacherInvites/inv_p1/classIds/mine',null],['teachers/p1/classIds/mine',null],['teacherInvites/inv_p1/schoolId','school-b'],['teacherInvites/inv_p1',null],['teachers/p1/accountType','teacher'],['classes/mine/schoolId','school-b'],['classes/mine/active',false]]){
    const f=fixture(),pass=await f.issue();
    const recheck=()=>f.call('t1',{action:'recheck',classId:'mine',room:ROOM,viewers:[core.viewerKey('p1')]});
    assert.deepEqual((await recheck()).allowed,[core.viewerKey('p1')]);
    f.put(W+p,v);
    assert.equal((await f.issue()).code,403,p);assert.equal((await f.verify(pass.token)).code,403,p+' (pass given before)');
    assert.deepEqual((await recheck()).allowed,[],p+' (already watching)');
  }
});

test('a pass works only for its lesson\'s own teacher, class and connection, for 90 seconds, once',async()=>{
  const f=fixture(),{token}=await f.issue();
  assert.equal((await f.verify(token,'t3')).code,403,'another teacher of the class who does not own the lesson');
  assert.equal((await f.verify(token,'p1')).code,403,'the principal himself');
  assert.equal((await f.verify(token,'t2','other')).code,403,'another class');
  assert.equal((await f.verify(token,'t1','mine','class-pointer-watch-0002')).code,403,'another connection');
  assert.equal((await f.verify('0'.repeat(96))).code,403);assert.equal((await f.verify('x')).code,400);
  assert.equal((await f.verify(token)).ok,true);
  const at='b3Private/classPointerWatchPasses/'+core.viewerKey('p1');
  f.put(at+'/verifiedAt',Date.now()-31000);assert.equal((await f.verify(token)).code,403,'already used');
  const next=await f.issue();f.put(at+'/expiresAt',Date.now()-1);assert.equal((await f.verify(next.token)).code,403,'expired');
  f.put(W+'classes/mine/classPointerSessions/'+ROOM+'/lastSeenAt',Date.now()-200000);assert.equal((await f.issue()).code,409,'no live lesson');
});

test('live and staging run the same rules, both functions are registered, and the pass store is closed to every browser',()=>{
  assert.equal(read('backend/functions-staging/class-pointer-watch-core.cjs').replace(/\r/g,''),read('backend/functions/class-pointer-watch-core.cjs').replace(/\r/g,''));
  for(const d of ['functions','functions-staging'])assert.match(read('backend/'+d+'/index.js'),/exports\.classPointerWatchAuth = require\('\.\/class-pointer-watch-auth'\)\.classPointerWatchAuth;/);
  const rules=JSON.parse(read('firebase-rules.json')).rules.b3Private;
  assert.equal(rules['.read'],false);assert.equal(rules['.write'],false);assert.equal(rules.classPointerWatchPasses,undefined);
});

// ---------- the teacher's page ----------
function teacherPage(answers){
  const listeners={},entries=new Map(),calls=[];let tag=null;
  const after={after:x=>{tag=x}};
  const document={addEventListener:(t,f)=>{listeners[t]=f},getElementById:()=>({value:'https://x.test/?room='+ROOM}),querySelector:()=>after,createElement:()=>({style:{},setAttribute(){},remove(){tag=null}})};
  const conn=id=>({peer:id,open:true,sent:[],dataChannel:{bufferedAmount:0},send(m){this.sent.push(m)},close(){this.open=false}});
  const window={location:{search:'?dashboard=teacher&class=mine'},ClassPointerJoinGate:{required:true},ClassPointerBridge:{presence:()=>entries,started:()=>true},
    ClassPointerWatchAuth:{post:async b=>{calls.push(b);const a=answers[b.action];if(a instanceof Error)throw a;return a}}};
  const timers=[];
  const ctx={window,document,URL,URLSearchParams,Map,Set,Array,JSON,Date,Promise,String,console,setInterval:()=>1,clearInterval(){},setTimeout:(f,ms)=>{timers.push(f);return timers.length}};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/teacher-watch.js'),ctx);
  const boy=(id,sid)=>{const p={id,studentId:sid,name:'Boy '+sid,admitted:true,presence:true,connection:conn(id),connectedAt:1};entries.set(id,p);return p};
  return {api:window.ClassPointerWatchers,conn,boy,entries,calls,run:()=>{for(const f of timers.splice(0))f()},tag:()=>tag,window};
}
const PASS='a'.repeat(96);

test('the teacher\'s page sends nothing to a watcher the server did not accept',async()=>{
  const t=teacherPage({verify:new Error('no')});const a=t.boy('b1','s1'),w=t.conn('w');
  assert.equal(await t.api.admit(w,PASS),false);assert.equal(await t.api.admit(w,'short'),false);
  t.api.relay(a,{type:'mirror-data',d:'x'});t.api.fromWatcher(w,{type:'watch-view',visible:true,focus:'s1'});t.run();
  assert.equal(w.sent.length,0);assert.equal(a.connection.sent.length,0);assert.equal(t.tag(),null);
});

test('an accepted watcher gets the boys and their stream untouched, the teacher sees the tag, and it goes when he leaves or looks away',async()=>{
  const t=teacherPage({verify:{ok:true,viewer:'k1'}});const a=t.boy('b1','s1'),b=t.boy('b2','s2'),w=t.conn('w');
  assert.equal(await t.api.admit(w,PASS),true);t.run();
  assert.equal(t.tag().textContent,'👁 Principal is viewing');
  assert.deepEqual(w.sent.find(m=>m.type==='watch-roster').list.map(x=>x.sid),['s1','s2']);
  assert.deepEqual(a.connection.sent.map(m=>m.type+':'+m.level),['mirror-ctl:off','mirror-ctl:light'],'a fresh full picture is asked for, even with the teacher\'s grid closed');
  const bytes=new Uint8Array([1,2]);t.api.relay(a,{type:'mirror-data',c:1,d:bytes});
  const got=w.sent.at(-1);assert.equal(got.type,'watch-data');assert.equal(got.sid,'s1');assert.equal(got.m.d,bytes);
  assert.equal(t.api.want('b2'),'light');t.api.fromWatcher(w,{type:'watch-view',visible:true,focus:'s2'});assert.equal(t.api.want('b2'),'full');
  t.api.fromWatcher(w,{type:'watch-view',visible:false,focus:''});assert.equal(t.tag(),null);assert.equal(t.api.want('b1'),'');
  const n=w.sent.length;t.api.relay(a,{type:'mirror-data',d:'x'});assert.equal(w.sent.length,n,'nothing is sent while he is not looking');
  t.api.fromWatcher(w,{type:'watch-view',visible:true,focus:''});assert.ok(t.tag());t.api.left(w);assert.equal(t.tag(),null);assert.equal(t.api.count(),0);
});

test('watch only: whatever else his page sends is dropped, and he never becomes a member of the lesson',async()=>{
  const t=teacherPage({verify:{ok:true,viewer:'k1'}});const a=t.boy('b1','s1'),w=t.conn('w');await t.api.admit(w,PASS);t.run();
  const before=a.connection.sent.length,size=t.entries.size;
  for(const type of ['board-clear','mirror-ctl','highlight','point','join','poll-vote','removed','present-start','ia-tap'])t.api.fromWatcher(w,{type,level:'full',studentId:'s1'});
  assert.equal(a.connection.sent.length,before);assert.equal(t.entries.size,size);
  const c=read('class-pointer-prototype/classroom.js');
  const at=c.indexOf("if(watching){window.ClassPointerWatchers?.fromWatcher(connection,message);return}");
  assert.ok(at>0&&at<c.indexOf("if(message.type==='ping')")&&at<c.indexOf("if(message.type==='join'&&!member)"),'a watcher is handled before any lesson message');
  assert.match(c,/if\(member\|\|joinPending\|\|!window\.ClassPointerWatchers\)\{connection\.close\(\);return\}/,'a boy\'s connection cannot turn into a watcher');
});

test('the minute check disconnects a principal who lost access, a network blip does not, and ending the class disconnects him',async()=>{
  const answers={verify:{ok:true,viewer:'k1'},recheck:new Error('offline')};
  const t=teacherPage(answers);t.boy('b1','s1');const w=t.conn('w');await t.api.admit(w,PASS);
  await t.api._recheck();assert.equal(t.api.count(),1);
  answers.recheck={ok:true,allowed:['k1']};await t.api._recheck();assert.equal(t.api.count(),1);
  answers.recheck={ok:true,allowed:[]};await t.api._recheck();assert.equal(t.api.count(),0);assert.equal(w.sent.at(-1).reason,'removed');
  const w2=t.conn('w2');await t.api.admit(w2,PASS);t.api.endClass();assert.equal(w2.open,false);assert.equal(t.tag(),null);
  assert.match(read('class-pointer-prototype/classroom.js'),/ClassPointerWatchers\?\.endClass\(\)/);
});

test('a watcher on a slow connection gets a fresh picture instead of a gap, and the teacher\'s own large view is never turned down',async()=>{
  const t=teacherPage({verify:{ok:true,viewer:'k1'}});const a=t.boy('b1','s1'),w=t.conn('w');await t.api.admit(w,PASS);t.run();
  w.dataChannel.bufferedAmount=9e6;const n=w.sent.length;t.api.relay(a,{type:'mirror-data',d:'x'});
  w.dataChannel.bufferedAmount=0;t.api.relay(a,{type:'mirror-data',d:'y'});assert.equal(w.sent.length,n,'nothing more until a full picture was asked for');
  a.mirrorLevel='full';a.mirrorSentAt=Date.now();const k=a.connection.sent.length;t.api._tick();assert.equal(a.connection.sent.length,k,'asked a moment ago, and the teacher has him large');
});

// ---------- the principal's page ----------
test('the lesson shown is the one the boys are in; dead lessons are not offered; the tiles always fit',()=>{
  const now=1e12,id=n=>'class-pointer-'+String(n).repeat(8)+'-1234-1234-1234-123456789abc',row=(n,x)=>({roomId:id(n),createdAt:now-n*1000,...x});
  const rows={[id(1)]:row(1,{leadTeacher:false}),[id(2)]:row(2),[id(3)]:row(3,{lastSeenAt:now-200000}),[id(4)]:row(4,{teacherOfflineAt:now-130000})};
  assert.equal(page.pickLesson(rows,now).roomId,id(2));assert.equal(page.pickLesson({[id(3)]:rows[id(3)]},now),null);assert.equal(page.pickLesson(null,now),null);
  for(const n of [1,2,5,12,20,25]){const b=page.layout(n,1334,600),r=Math.ceil(n/b.cols);assert.ok(b.w*b.cols+10*(b.cols-1)<=1334&&b.h*r+10*(r-1)<=600,n+' tiles fit')}
});

test('the page and its tile: principals only, not in view-as, writes nothing; the boys\' note names the principal',()=>{
  const js=read('principal-watch/watch.js'),html=read('principal-watch/index.html'),home=read('teacher-home.html');
  assert.match(js,/access\.accountType==='principal'/);assert.doesNotMatch(js,/\.(set|update|push|remove|transaction)\(\{|\.ref\([^)]*\)\.(set|update|push|remove)\(/);
  assert.match(html,/teacher-page-guard\.js/);
  const player=s=>s.match(/live-mirror-teacher\.js\?v=[\w-]+/)[0];
  assert.equal(player(html),player(read('class-pointer-prototype/classroom.html')),'the principal gets the same picture player version as the teacher');
  assert.match(html,/__fttGlobalTeacherControls=true/,'no lock, timer or pointer buttons on a watch-only page');
  const tw=read('class-pointer-prototype/teacher-watch.js');
  assert.equal((tw.match(/refit\(\)/g)||[]).length,3,'the top bar is measured again when the tag comes and when it goes');
  assert.match(read('class-pointer-prototype/classroom-annotate.js'),/addEventListener\('resize',\(\)=>\{topFitKey=''/,'a resize event measures the top bar again');
  assert.match(home,/previewActive\?'<span class="ph-tile off" id="phWatch" aria-disabled="true">/);assert.match(home,/<a class="ph-tile" id="phWatch" href="principal-watch\/index\.html">/);
  assert.match(read('class-pointer-prototype/live-mirror-student.js'),/Your teacher or principal can see your sols\.tools screen/);
});
