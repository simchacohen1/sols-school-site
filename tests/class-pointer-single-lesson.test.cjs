const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const directory=__dirname+'/../class-pointer-prototype/';
const source=name=>fs.readFileSync(directory+name,'utf8');
const mk=n=>'class-pointer-'+String(n).repeat(8)+'-1234-1234-1234-123456789abc';
const mine=mk(1),older=mk(2),newer=mk(3),stale=mk(4);
const SESSIONS='b3Games/workspaces/b3-2026/classes/one/classPointerSessions';

// A fake database holding the class's lesson list, plus recorded operations.
function fixture(initial){
  const rows=JSON.parse(JSON.stringify(initial||{})),ops=[],listeners={},events=[],pagehide=[];let auth;
  const node=()=>({children:[],style:{},textContent:'',append(){},appendChild(c){return c},setAttribute(){}});
  const ref=path=>({key:path.split('/').pop(),child:key=>ref(path+'/'+key),
    once:async()=>({val:()=>path===SESSIONS?JSON.parse(JSON.stringify(rows)):path.startsWith(SESSIONS+'/')&&!path.endsWith('/teacherOfflineAt')?rows[path.split('/').pop()]??null:path==='.info/serverTimeOffset'?0:({active:true,toolGrants:{'class-pointer':true}})}),
    onDisconnect:()=>({set:async()=>ops.push(['disconnect-set',path]),remove:async()=>{},cancel:async()=>ops.push(['disconnect-cancel',path])}),
    set:async v=>{ops.push(['set',path]);if(path.startsWith(SESSIONS+'/'))rows[path.split('/').pop()]={...v,createdAt:Date.now()}},
    update:async v=>{ops.push(['update',path]);},
    remove:async()=>{ops.push(['remove',path]);if(path.startsWith(SESSIONS+'/'))delete rows[path.split('/').pop()]},
    on:(e,cb)=>{(listeners[path]=listeners[path]||[]).push(cb)},off:(e,cb)=>{listeners[path]=(listeners[path]||[]).filter(x=>x!==cb)}});
  const database=()=>({ref});database.ServerValue={TIMESTAMP:{'.sv':'timestamp'}};
  const context=vm.createContext({
    window:{ClassPointerDashboardCore:(()=>{const c=vm.createContext({window:{}});vm.runInContext(source('dashboard-core.js'),c);return c.window.ClassPointerDashboardCore})(),
      B3_APP_CONTEXT:{workspaceId:'b3-2026'},B3SiteSettings:{onAuthStateChanged:cb=>{auth=cb}},addEventListener:(e,cb)=>{if(e==='pagehide')pagehide.push(cb)}},
    location:{href:'https://example.test/classroom.html?dashboard=teacher&class=one'},
    document:{body:node(),createElement:node,getElementById:()=>null,dispatchEvent:e=>{events.push(e.type||e)}},
    firebase:{database,auth:()=>({currentUser:{uid:'t1'},onAuthStateChanged(){}})},
    localStorage:{getItem:()=>'',setItem(){}},Event:function(type){this.type=type},CustomEvent:function(type,init){this.type=type;this.detail=init?.detail},setTimeout,clearTimeout,URL
  });
  vm.runInContext(source('dashboard-session.js'),context);
  return {rows,ops,listeners,events,pagehide,context,
    async open(room=mine){await auth({uid:'t1'},true,{authorized:true,role:'teacher',classIds:['one']});await context.window.ClassPointerDashboard.publish(room)},
    async openAs(access,room=mine){await auth({uid:'t1'},true,{authorized:true,classIds:['one'],...access});await context.window.ClassPointerDashboard.publish(room)},
    push(next){for(const cb of listeners[SESSIONS]||[])cb({val:()=>next})}};
}
const now=Date.now();
const live=(room,ageMs=1000,extra={})=>({roomId:room,teacherUid:'tx',createdAt:now-ageMs,studentScreenSharing:false,...extra});

test('opening a lesson removes dead leftovers but never another teacher’s live lesson',async()=>{
  const f=fixture({
    [older]:live(older,600000),                                   // live, other teacher: must stay
    [stale]:live(stale,600000,{teacherOfflineAt:now-600000}),     // teacher gone for 10 minutes
    [mk(5)]:{teacherOfflineAt:now-600000},                        // old stub left by a disconnect
    [mk(6)]:live(mk(6),15000000),                                 // older than 4 hours
    [mk(7)]:{teacherOfflineAt:now-1000}                           // fresh stub (could be a lesson reconnecting): keep for now
  });
  await f.open();
  const removed=f.ops.filter(([op,p])=>op==='remove'&&p.startsWith(SESSIONS+'/')).map(([,p])=>p.split('/').pop());
  assert.deepEqual(removed.sort(),[stale,mk(5),mk(6)].sort());
  assert.ok(f.rows[older]&&f.rows[mk(7)]&&f.rows[mine],'live lessons and fresh stubs stay');
});

test('a lesson is taken over when a newer live lesson appears: event fires once, nothing recreates it',async()=>{
  const f=fixture({});await f.open();
  const t=Date.now();
  // Alone, or only older / offline / stale competitors: still live.
  f.push({[mine]:live(mine,5000),[older]:live(older,9000)});
  f.push({[mine]:live(mine,5000),[newer]:live(newer,1000,{teacherOfflineAt:t-300000})});
  f.push({[mine]:live(mine,5000),[newer]:live(newer,1000,{createdAt:t-15000000})});
  assert.deepEqual(f.events,[]);
  // A newer live lesson from another teacher: taken over, exactly once.
  f.push({[mine]:live(mine,5000),[newer]:live(newer,1000)});
  f.push({[mine]:live(mine,5000),[newer]:live(newer,500)});
  assert.deepEqual(f.events,['class-pointer-taken-over']);
});

test('two lessons with the same start time resolve the same way on both sides (higher room id wins)',async()=>{
  const f=fixture({});await f.open();
  const t=Date.now()-1000;
  f.push({[mine]:{...live(mine),createdAt:t},[newer]:{...live(newer),createdAt:t}});
  assert.deepEqual(f.events,['class-pointer-taken-over'],'newer id > mine id, so mine yields');
  const g=fixture({});await g.open(newer);
  g.push({[newer]:{...live(newer),createdAt:t},[mine]:{...live(mine),createdAt:t}});
  assert.deepEqual(g.events,[],'the higher id keeps the class');
});

test('closing the teacher page cancels the offline stamp first, so no stub is left behind',async()=>{
  const f=fixture({});await f.open();f.ops.length=0;
  f.pagehide[0]({persisted:false});
  const order=f.ops.map(([op,p])=>op+':'+p.split('/').pop());
  assert.ok(order.indexOf('disconnect-cancel:teacherOfflineAt')>=0&&order.indexOf('disconnect-cancel:teacherOfflineAt')<order.findIndex(x=>x==='remove:'+mine));
});

test('the teacher window shows "This lesson was taken over" and the student page follows a new lesson without a refresh',()=>{
  const room=source('classroom.js'),share=source('activity-share.js');
  assert.match(room,/class-pointer-taken-over/);assert.match(room,/This lesson was taken over/);assert.match(room,/Take this class back/);
  assert.match(share,/next\.roomId!==presenceTarget\)\{presenceTarget=next\.roomId;presenceDelay=0;presenceFailures=0;admitted=false;/);
});

const adminAccess={role:'admin',classIds:['*']},principalAccess={role:'teacher',accountType:'principal'};

test('a principal cannot start a lesson in a class whose own teacher is live, and gets a clear message',async()=>{
  const f=fixture({[older]:live(older,60000)});
  await assert.rejects(()=>f.openAs(principalAccess),/own teacher is already teaching it/);
  assert.ok(!f.rows[mine],'nothing was written for the visitor');
  assert.ok(f.rows[older],'the teacher lesson is untouched');
});

test('the administrator is asked before taking over another account’s live lesson; cancelling leaves everything as it was',async()=>{
  const f=fixture({[older]:live(older,60000)});
  const asked=[];f.context.window.ClassPointerAskTakeover=info=>{asked.push(info);return false};
  await assert.rejects(()=>f.openAs(adminAccess),/Not opened/);
  assert.equal(asked.length,1);assert.equal(asked[0].own,false);
  assert.ok(!f.rows[mine]&&f.rows[older],'nothing written, the other lesson untouched');
  const g=fixture({[older]:live(older,60000)});
  g.context.window.ClassPointerAskTakeover=()=>true;
  await g.openAs(adminAccess);
  assert.equal(g.rows[mine].leadTeacher,true,'taken over as the class’s lead lesson');
});

test('your OWN lesson left open in another tab never locks you out: you are asked, and continuing here makes the other tab end itself',async()=>{
  for(const access of [principalAccess,adminAccess]){
    const f=fixture({[older]:live(older,3600000,{teacherUid:'t1',leadTeacher:true})});
    const asked=[];f.context.window.ClassPointerAskTakeover=info=>{asked.push(info);return true};
    await f.openAs(access);
    assert.equal(asked.length,1);assert.equal(asked[0].own,true);
    assert.equal(f.rows[mine].leadTeacher,true);
    // The older tab sees this newer same-rank lesson and ends itself ("taken over").
    const g=fixture({});await g.open(older);
    g.push({[older]:live(older,3600000,{leadTeacher:true,teacherUid:'t1'}),[mine]:live(mine,500,{leadTeacher:true,teacherUid:'t1'})});
    assert.deepEqual(g.events,['class-pointer-taken-over']);
  }
});

test('answering "Cancel" to your own other lesson opens nothing',async()=>{
  const f=fixture({[older]:live(older,60000,{teacherUid:'t1',leadTeacher:true})});
  f.context.window.ClassPointerAskTakeover=()=>false;
  await assert.rejects(()=>f.openAs(principalAccess),/Not opened/);
  assert.ok(!f.rows[mine]);
});

test('a lesson whose page stopped responding (no lastSeenAt stamp for 3 minutes) is dead: swept when a lesson opens, and never blocks',async()=>{
  const t=Date.now();
  const f=fixture({[older]:live(older,600000,{lastSeenAt:t-400000,leadTeacher:true}),[newer]:live(newer,600000,{lastSeenAt:t-5000,leadTeacher:false})});
  await f.openAs(principalAccess);   // the stale lead lesson does not block; the recently seen one is another teacher’s but not lead
  const removed=f.ops.filter(([op,p])=>op==='remove'&&p.startsWith(SESSIONS+'/')).map(([,p])=>p.split('/').pop());
  assert.deepEqual(removed,[older]);
  assert.ok(f.rows[newer],'a lesson stamped moments ago is alive and stays');
  // A lesson without any stamp (older page copy) is judged only by the old rules.
  const g=fixture({[older]:live(older,600000)});await g.open();assert.ok(g.rows[older]);
});

test('the open lesson stamps lastSeenAt and tabId when it opens, and a heartbeat keeps stamping it',()=>{
  const f=fixture({});
  return f.open().then(()=>{
    assert.ok(f.rows[mine].lastSeenAt&&f.rows[mine].tabId);
    const code=source('dashboard-session.js');
    assert.match(code,/const HEARTBEAT_MS=20000,STALE_MS=180000/);
    assert.match(code,/ref\.child\('lastSeenAt'\)\.set\(firebase\.database\.ServerValue\.TIMESTAMP\)/);
    assert.doesNotMatch(source('activity-share.js').match(/const teacherGone=.*/)[0],/lastSeenAt/, 'a lesson is never ended by the stamp (a sleeping teacher tab must not end boys’ shares); it only ranks competing lessons');
  });
});

test('an administrator can open a class whose teacher is not live (old, offline, or absent)',async()=>{
  const f=fixture({[older]:live(older,60000,{teacherOfflineAt:now-600000}),[newer]:live(newer,15000000)});
  await f.openAs(adminAccess);
  assert.equal(f.rows[mine].leadTeacher,false);
  const g=fixture({});await g.openAs(adminAccess);assert.equal(g.rows[mine].leadTeacher,false);
});

test('the class teacher’s lesson is marked lead, and takes over a newer administrator lesson',async()=>{
  const f=fixture({});await f.openAs({role:'teacher',accountType:'teacher'});
  assert.equal(f.rows[mine].leadTeacher,true);
  // A newer administrator lesson (race or old page) never takes the teacher's lesson over.
  f.push({[mine]:live(mine,5000,{leadTeacher:true}),[newer]:live(newer,500,{leadTeacher:false})});
  assert.deepEqual(f.events,[]);
  // The administrator's lesson, though newer, ends when it sees the teacher's older one; the notice says why.
  const g=fixture({});await g.openAs(adminAccess);
  g.push({[mine]:live(mine,500,{leadTeacher:false}),[older]:live(older,60000,{leadTeacher:true})});
  assert.deepEqual(g.events,['class-pointer-taken-over']);
});

test('a teacher opening after an administrator takes the class; two administrators or two teachers stay newest-wins',async()=>{
  const f=fixture({});await f.openAs(adminAccess);
  f.push({[mine]:live(mine,5000,{leadTeacher:false}),[newer]:live(newer,500,{leadTeacher:true})});
  assert.deepEqual(f.events,['class-pointer-taken-over']);
  const g=fixture({});await g.openAs(adminAccess);
  g.push({[mine]:live(mine,5000,{leadTeacher:false}),[newer]:live(newer,500,{leadTeacher:false})});
  assert.deepEqual(g.events,['class-pointer-taken-over']);
  const h=fixture({});await h.openAs({role:'teacher'});
  h.push({[mine]:live(mine,500,{leadTeacher:true}),[older]:live(older,5000,{leadTeacher:true})});
  assert.deepEqual(h.events,[]);
});

test('students prefer the class teacher’s lesson over an administrator’s, whichever is newer',()=>{
  const src=source('activity-share.js');
  assert.match(src,/\(b\[1\]\.leadTeacher!==false\)-\(a\[1\]\.leadTeacher!==false\)/);
  assert.match(source('classroom.js'),/own teacher/);
});

test('the teacher’s lesson record says which connection service he is on (peerSide), so boys go straight there',async()=>{
  const f=fixture({});f.context.window.ClassPointerPeerSide=()=>'ours';
  await f.open();
  assert.equal(f.rows[mine].peerSide,'ours');
  const g=fixture({});g.context.window.ClassPointerPeerSide=()=>'public';await g.open();
  assert.equal(g.rows[mine].peerSide,'public');
  // No peer-config on the page (older page copy / unknown): nothing is written, boys fall back to their own choice and the flip.
  const h=fixture({});await h.open();
  assert.equal('peerSide' in h.rows[mine],false);
  const share=source('activity-share.js');
  assert.match(share,/peerOptions\(session\.peerSide\)/);
  assert.match(share,/peerOptions\(lesson\?\.peerSide\)/);
  assert.match(share,/window\.ClassPointerPeerUseSide\?\.\(teacherSide\)/);
});
