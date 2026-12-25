'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const core=require('../backend/functions/class-activities-core.cjs');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');

// ---- a tiny fake database + bucket ----
function makeDb(seed){
  const data=JSON.parse(JSON.stringify(seed));
  const walk=(p,create)=>{const parts=p.split('/').filter(Boolean);let node=data;for(const k of parts.slice(0,-1)){if(node[k]==null||typeof node[k]!=='object'){if(!create)return[null,null];node[k]={}}node=node[k]}return[node,parts[parts.length-1]]};
  const get=async p=>{const [n,k]=walk(p,false);if(!n)return null;const v=k===undefined?data:n[k];return v===undefined?null:JSON.parse(JSON.stringify(v))};
  const set=async(p,v)=>{const [n,k]=walk(p,true);if(v===null)delete n[k];else n[k]=JSON.parse(JSON.stringify(v))};
  return{data,store:{get,set,take:async p=>{const [n,k]=walk(p,false);if(!n||n[k]===undefined)return null;const v=JSON.parse(JSON.stringify(n[k]));delete n[k];return v},update:async u=>{for(const [p,v] of Object.entries(u))await set(p,v)},remove:p=>set(p,null),
    oldKeys:async(p,cutoff,limit)=>{const [n,k]=walk(p,false);const obj=n&&n[k]||{};return Object.keys(obj).filter(x=>x<=cutoff+'').slice(0,limit)}}};
}
function makeBucket(){const files=new Map();return{files,file:name=>({save:async b=>{files.set(name,Buffer.from(b))},download:async()=>{if(!files.has(name))throw new Error('nf');return[files.get(name)]},delete:async()=>{files.delete(name)}})}}
const WSB='b3Games/workspaces/b3-2026/';
const seed=()=>({b3Games:{workspaces:{'b3-2026':{
  teachers:{t1:{active:true,classIds:{c1:true,c2:true}},t2:{active:true,classIds:{c3:true}}},
  classes:{c1:{name:'Alef',active:true,toolGrants:{'class-activities':true},members:{s1:{active:true},s2:{active:true}}},c2:{name:'Beis',active:true,toolGrants:{'class-activities':true},members:{s3:{active:true}}},c3:{name:'Gimel',active:true,toolGrants:{'class-activities':true},members:{s4:{active:true}}}}}},siteSettings:{}}});
const teacher=uid=>({uid,firebase:{sign_in_provider:'google.com'}});
const student=(id,cls)=>({uid:'u_'+id,b3StudentRole:'student',b3StudentId:id,b3ClassId:cls});
const HTML='<!doctype html><html><body><h1>Hi</h1><script>1</script></body></html>';
const ctx=(db,bucket,extra={})=>({store:db.store,bucket,host:'https://apps.test',ownerEmail:'',stagingPassword:false,now:()=>1_000_000_000_000,random:(n)=>Buffer.alloc(n,7),...extra});
const run=(c,identity,body)=>core.handle({...c,identity,body});

test('a teacher uploads, students see it, hide/show/rename/delete work',async()=>{
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  const up=await run(c,teacher('t1'),{action:'upload',name:'  Crossword <b>',classIds:['c1'],html:HTML});
  assert.match(up.id,/^ad_[a-z0-9]{16}$/);assert.equal(up.version,1);
  assert.ok(bucket.files.has(`classActivities/${up.id}.html`));
  const sees=await run(c,student('s1','c1'),{action:'list'});
  assert.equal(sees.activities.length,1);assert.equal(sees.activities[0].name,'Crossword b');assert.equal(sees.activities[0].hidden,undefined,'students never get teacher fields');
  assert.equal((await run(c,student('s3','c2'),{action:'list'})).activities.length,0,'another class sees nothing');
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:true});
  assert.equal((await run(c,student('s1','c1'),{action:'list'})).activities.length,0,'hidden');
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/hidden/);
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:false,name:'Renamed'});
  assert.equal((await run(c,student('s1','c1'),{action:'list'})).activities[0].name,'Renamed');
  const mine=await run(c,teacher('t1'),{action:'mine'});
  assert.equal(mine.activities.length,1);assert.deepEqual(mine.classes.map(x=>x.id),['c1','c2']);
  await run(c,teacher('t1'),{action:'delete',id:up.id});
  assert.equal(bucket.files.size,0);assert.equal((await run(c,student('s1','c1'),{action:'list'})).activities.length,0);
  assert.deepEqual(db.data.teacherAddons.owners,{});assert.deepEqual(db.data.teacherAddons.profile,{});
});

test('only the owning teacher (and only for classes they teach) can upload or change',async()=>{
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c3'],html:HTML}),/not assigned/);
  const up=await run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML});
  for(const body of [{action:'update',id:up.id,name:'hack'},{action:'delete',id:up.id},{action:'upload',id:up.id,name:'x',classIds:['c3'],html:HTML}])
    await assert.rejects(run(c,teacher('t2'),body),/only|assigned/i);
  await assert.rejects(run(c,student('s1','c1'),{action:'upload',name:'x',classIds:['c1'],html:HTML}),/Only a teacher/);
  await assert.rejects(run(c,student('s1','c1'),{action:'delete',id:up.id}),/Only a teacher/);
  await assert.rejects(run(c,{uid:'z',firebase:{sign_in_provider:'google.com'}},{action:'mine'}),/Teacher sign-in/);
});

test('size and type limits',async()=>{
  const db=makeDb(seed()),c=ctx(db,makeBucket());
  const big='<html>'+'a'.repeat(25*1024*1024);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:big}),/That file is 25.0 MB, which is bigger than the 25 MB limit/);
  await run(c,teacher('t1'),{action:'upload',name:'ok',classIds:['c1'],html:'<html>'+'a'.repeat(25*1024*1024-10)});
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:'PK\u0003\u0004 not html'}),/does not look like/);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:''}),/Choose an .html file/);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'  ',classIds:['c1'],html:HTML}),/title/);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:[],html:HTML}),/at least one/);
});

test('open gives a short pass; serve checks it, hidden and the off switch every time',async()=>{
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  const up=await run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML});
  const opened=await run(c,student('s1','c1'),{action:'open',id:up.id});
  const m=/^https:\/\/apps\.test\/a\/(ad_[a-z0-9]{16})\/\?t=(.+)$/.exec(opened.url);assert.ok(m);
  const token=m[2],serve=()=>core.serve({id:up.id,token,store:db.store,bucket,now:c.now});
  assert.equal(opened.expiresInSeconds,300,'a pass lasts 5 minutes');
  assert.equal((await core.serve({id:up.id,token:'x'.repeat(40),store:db.store,bucket,now:c.now})).status,404,'unknown pass');
  assert.equal((await core.serve({id:'ad_other00000000000',token,store:db.store,bucket,now:c.now})).status,404,'pass for another activity');
  assert.equal((await core.serve({id:up.id,token,store:db.store,bucket,now:()=>c.now()+301*1000})).status,404,'pass expired');
  // Each check below uses a fresh pass: a pass works once.
  const fresh=async()=>{const o=await run(c,student('s1','c1'),{action:'open',id:up.id});return /t=(.+)$/.exec(o.url)[1]};
  const serveFresh=async()=>core.serve({id:up.id,token:await fresh(),store:db.store,bucket,now:c.now});
  assert.equal((await serve()).status,200);assert.equal((await serve()).status,404,'the same address cannot be used twice');
  const again=await serveFresh();assert.equal(again.status,200);assert.equal(again.html.toString().replace(/<script data-b3-mirror="1">[\s\S]*?<\/script><script data-b3-mirror="2">[\s\S]*?<\/script>/,''),HTML,'only the Student Screens recorder is added');
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:true});
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/hidden/);
  const beforeHide=await fresh2();
  async function fresh2(){await run(c,teacher('t1'),{action:'update',id:up.id,hidden:false});const t=await fresh();await run(c,teacher('t1'),{action:'update',id:up.id,hidden:true});return t}
  assert.equal((await core.serve({id:up.id,token:beforeHide,store:db.store,bucket,now:c.now})).status,404,'hidden takes effect on the next load, even with a pass made before');
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:false});
  const beforeOff=await fresh();
  db.data.teacherAddons.admin={[up.id]:{disabled:true}};
  assert.equal((await core.serve({id:up.id,token:beforeOff,store:db.store,bucket,now:c.now})).status,404,'owner off switch');
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/not available/);
  assert.deepEqual((await run(c,student('s1','c1'),{action:'list'})).activities,[]);
});

test('a student of another class cannot open it',async()=>{
  const db=makeDb(seed()),c=ctx(db,makeBucket());
  const up=await run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML});
  await assert.rejects(run(c,student('s3','c2'),{action:'open',id:up.id}),/not available/);
  await assert.rejects(run(c,student('s9','c1'),{action:'list'}),/not in this class/);
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:'../x'}),/valid activity/);
  const t=await run(c,teacher('t1'),{action:'open',classId:'c1',id:up.id});assert.ok(t.url);
  await assert.rejects(run(c,teacher('t2'),{action:'open',classId:'c1',id:up.id}),/not assigned/);
});

test('class locks: Class Access (locked mode, scheduled lock, switch) and the teacher locks stop students opening',async()=>{
  const db=makeDb(seed()),c=ctx(db,makeBucket());
  const up=await run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML});
  await run(c,student('s1','c1'),{action:'open',id:up.id});
  db.data.b3Games.workspaces['b3-2026'].classes.c1.access={mode:'locked'};
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/locked/);
  assert.equal((await run(c,student('s1','c1'),{action:'list'})).locked,true);
  db.data.b3Games.workspaces['b3-2026'].classes.c1.access={mode:'locked',openUntil:c.now()+60000};
  await run(c,student('s1','c1'),{action:'open',id:up.id}); // a timed unlock opens it
  delete db.data.b3Games.workspaces['b3-2026'].classes.c1.access;
  db.data.b3Games.siteSettings={games:{'class-activities':false}};
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/locked/);
  db.data.b3Games.siteSettings={siteEnabled:false};
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/locked/);
  db.data.b3Games.siteSettings={};
  db.data.b3Games.workspaces['b3-2026'].classes.c1.siteEnabled=false;
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/locked/);
});

test('a class without the Class Access grant for this tool cannot open it',async()=>{
  const db=makeDb(seed()),c=ctx(db,makeBucket());
  const up=await run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML});
  delete db.data.b3Games.workspaces['b3-2026'].classes.c1.toolGrants;
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/locked/);
});

test('the page is served with a strict policy: no network, sandboxed, no cookies',()=>{
  const h=core.pageHeaders(['https://sols.tools']);
  const csp=h['Content-Security-Policy'];
  for(const part of ["default-src 'none'","connect-src 'none'","frame-src 'none'","object-src 'none'","base-uri 'none'","form-action 'none'","frame-ancestors https://sols.tools"])assert.ok(csp.includes(part),part);
  assert.match(csp,/sandbox allow-scripts allow-forms allow-modals$/);
  assert.doesNotMatch(csp,/allow-same-origin|allow-top-navigation|allow-popups/);
  assert.doesNotMatch(csp,/script-src[^;]*(https?:|\*|unsafe-eval)/);
  assert.equal(h['X-Content-Type-Options'],'nosniff');assert.equal(h['Cache-Control'],'no-store');
  assert.equal(Object.keys(h).filter(k=>/cookie/i.test(k)).length,0);
});

test('the live and staging copies match, functions are exported, hosting routes /a/** to the serving function',()=>{
  assert.equal(read('backend/functions/class-activities-core.cjs'),read('backend/functions-staging/class-activities-core.cjs'));
  assert.equal(read('backend/functions/multiplayer-lock-policy.cjs'),read('backend/functions-staging/multiplayer-lock-policy.cjs'));
  for(const f of ['backend/functions/index.js','backend/functions-staging/index.js']){
    assert.match(read(f),/exports\.classActivities\s*=\s*require\('\.\/class-activities'\)\.classActivities;/);
    assert.match(read(f),/exports\.classActivityServe\s*=\s*require\('\.\/class-activity-serve'\).classActivityServe;/);
  }
  for(const f of ['firebase.apps-staging.json','firebase.apps-live.json']){
    const j=JSON.parse(read(f));
    // Hosting headers would override the serving function's own stricter ones, so they must not cover /a/<id>/.
    for(const h of j.hosting.headers)assert.ok(['/','/index.html','/a/ad_selftest01/**'].includes(h.source),'header source '+h.source);
    assert.deepEqual(j.hosting.rewrites,[{source:'/a/**',function:{functionId:'classActivityServe',region:'us-central1'}}]);
  }
  const live=read('backend/functions/class-activities.js'),stg=read('backend/functions-staging/class-activities.js');
  assert.match(live,/BUCKET='b3-games\.firebasestorage\.app'/);assert.match(live,/HOST='https:\/\/apps\.sols\.tools'/);
  assert.match(stg,/BUCKET='fun-torah-tools-staging\.firebasestorage\.app'/);assert.match(stg,/assertNoProductionFirebaseTarget/);
  assert.doesNotMatch(stg,/b3-games|sols\.tools/);
});

test('the pages: the viewer frame is sandboxed without same-origin/top-navigation, the pages never use innerHTML',()=>{
  const view=read('class-activities/view.html');
  assert.match(view,/setAttribute\('sandbox', core\.SANDBOX\)/);
  const core2=require('../teacher-addons-core.js');
  assert.doesNotMatch(core2.SANDBOX,/allow-same-origin|allow-top-navigation|allow-popups/);
  for(const f of ['class-activities/index.html','class-activities/view.html','class-activities/teacher.html','class-activities/common.js'])assert.doesNotMatch(read(f),/innerHTML|document\.write\(\s*[a-z]/,f+' must show text only');
  assert.match(read('class-activities/index.html'),/data-game-id="class-activities"/);
  assert.match(read('class-activities/view.html'),/data-feature="class-activities"/);
  assert.match(read('shared/home-tool-registry.js'),/id:"class-activities"/);
});

test('the upload page can be reached by clicking: Teacher Tools card, owner sidebar, Teacher Home tile for every teacher',()=>{
  const R={};require('../shared/home-tool-registry.js');const reg=globalThis.B3HomeToolRegistry;
  const card=reg.teacherTools.find(t=>t.id==='class-activities');
  assert.ok(card,'Teacher Tools card');
  assert.equal(card.href,'class-activities/teacher.html');
  assert.ok(!card.grant,'the card does not depend on a class grant');
  assert.ok(card.audiences.includes('teacher')&&card.audiences.includes('admin'));
  const html=reg.renderTeacherTools({audience:'teacher',classId:'X1',isOn:()=>false,preview:false,previewHref:()=>'#'});
  assert.match(html,/href="class-activities\/teacher\.html\?class=X1"/);
  const sidebar=require('../owner-sidebar.js');
  assert.ok(sidebar.items(reg,'').some(i=>i.title==='Class Activities'&&i.href==='class-activities/teacher.html'),'owner sidebar item');
  assert.doesNotMatch(read('class-pointer-prototype/teacher-dashboard.js'),/menuItem\('Class Activities'/,'one Class Activities entry on the Class Pointer dashboard: the Teacher Tools card, not a second one in its menu');
  assert.match(read('teacher-home.html'),/isOn=tool=>tool==="class-activities"\|\|on\.has\(tool\)/);
});

// ---- security: a link works once, only inside the frame, for the student it was made for ----
const tokenOf=o=>/t=(.+)$/.exec(o.url)[1];
test('a link works once, is refused when opened directly, and is tied to the student and class it was made for',async()=>{
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  const up=await run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML});
  const open=async(who=student('s1','c1'))=>tokenOf(await run(c,who,{action:'open',id:up.id}));
  const serve=(token,extra={})=>core.serve({id:up.id,token,store:db.store,bucket,now:c.now,...extra});
  const wsb=db.data.b3Games.workspaces['b3-2026'];
  const t=await open();
  const rec=db.data.teacherAddons.tokens[t];
  assert.equal(rec.studentId,'s1');assert.equal(rec.classId,'c1');assert.equal(rec.uid,'u_s1');assert.equal(rec.exp-Math.floor(c.now()/1000),300);
  // typed or pasted into the address bar: refused, and the real frame can still use it afterwards
  assert.equal((await serve(t,{fetchDest:'document'})).status,404,'a direct visit is refused');
  assert.equal((await serve(t,{fetchDest:'iframe'})).status,200,'the frame still gets it');
  assert.equal((await serve(t,{fetchDest:'iframe'})).status,404,'a saved copy of the address does not work again');
  // two requests at the same moment: only one wins
  const t2=await open();
  const [a,b]=await Promise.all([serve(t2),serve(t2)]);
  assert.deepEqual([a.status,b.status].sort(),[200,404]);
  // a pass made for a student who then leaves the class, or whose class gets locked, is refused
  const t3=await open();wsb.classes.c1.members.s1.active=false;
  assert.equal((await serve(t3)).status,404,'student removed');
  wsb.classes.c1.members.s1.active=true;
  const t4=await open();wsb.classes.c1.access={mode:'locked'};
  assert.equal((await serve(t4)).status,404,'class locked after opening');
  delete wsb.classes.c1.access;
  // a pass that does not name a student (or names another class) is refused
  const t5=await open();delete db.data.teacherAddons.tokens[t5].studentId;
  assert.equal((await serve(t5)).status,404,'no student on the pass');
  const t6=await open();db.data.teacherAddons.tokens[t6].classId='c2';
  assert.equal((await serve(t6)).status,404,'pass for a class the activity is not in');
  // a teacher's preview pass still works once, even for a hidden activity
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:true});
  const tp=tokenOf(await run(c,teacher('t1'),{action:'open',classId:'c1',id:up.id}));
  assert.equal(db.data.teacherAddons.tokens[tp].preview,true);
  assert.equal((await serve(tp)).status,200);assert.equal((await serve(tp)).status,404);
});

test('check: an open copy must close when hidden, deleted, switched off, locked, or the student has left',async()=>{
  const db=makeDb(seed()),c=ctx(db,makeBucket());
  const up=await run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML});
  const chk=(who=student('s1','c1'))=>run(c,who,{action:'check',id:up.id,...(who.b3StudentRole?{}:{classId:'c1'})});
  const wsb=db.data.b3Games.workspaces['b3-2026'];
  assert.deepEqual(await chk(),{open:true});
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:true});
  assert.deepEqual(await chk(),{open:false},'hidden');
  assert.deepEqual(await chk(teacher('t1')),{open:true},'the teacher can still look at a hidden one');
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:false});
  assert.deepEqual(await chk(),{open:true});
  wsb.classes.c1.access={mode:'locked'};assert.deepEqual(await chk(),{open:false},'class locked');delete wsb.classes.c1.access;
  db.data.b3Games.siteSettings={games:{'class-activities':false}};assert.deepEqual(await chk(),{open:false},'Class Activities turned off');
  db.data.b3Games.siteSettings={siteEnabled:false};assert.deepEqual(await chk(),{open:false},'site locked');
  db.data.b3Games.siteSettings={};
  delete wsb.classes.c1.toolGrants;assert.deepEqual(await chk(),{open:false},'Class Access grant removed');
  wsb.classes.c1.toolGrants={'class-activities':true};
  db.data.teacherAddons.admin={[up.id]:{disabled:true}};assert.deepEqual(await chk(),{open:false},'owner off switch');
  delete db.data.teacherAddons.admin;
  wsb.classes.c1.members.s1.active=false;await assert.rejects(chk(),/not in this class/,'student removed: an error the viewer treats as closed');
  wsb.classes.c1.members.s1.active=true;
  assert.deepEqual(await run(c,student('s3','c2'),{action:'check',id:up.id}),{open:false},'a student of another class');
  await run(c,teacher('t1'),{action:'delete',id:up.id});
  assert.deepEqual(await chk(),{open:false},'deleted');
  const logs=[];await run({...c,log:e=>logs.push(e)},student('s1','c1'),{action:'check',id:up.id});assert.equal(logs.length,0,'checks are not logged');
});

// ---- Redesign: folders, archive, preview picture (all written by the server only; no database rule involved) ----
const PIC='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
test('folders: create, rename, move an activity in, delete the folder (activity survives, back in Unsorted)',async()=>{
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  const up=await run(c,teacher('t1'),{action:'upload',name:'Quiz',classIds:['c1'],html:HTML});
  const f=await run(c,teacher('t1'),{action:'folderSave',name:' Chanukah <i>'});
  assert.match(f.id,core.FOLDER_ID);assert.equal(f.name,'Chanukah i');
  await assert.rejects(run(c,teacher('t1'),{action:'folderSave',name:'chanukah i'}),/already have a folder/);
  await run(c,teacher('t1'),{action:'folderSave',id:f.id,name:'Chanukah'});
  await run(c,teacher('t1'),{action:'update',id:up.id,folder:f.id});
  let mine=await run(c,teacher('t1'),{action:'mine'});
  assert.equal(mine.folders[0].name,'Chanukah');assert.equal(mine.activities[0].folder,f.id);
  // another teacher can neither use nor see it
  await assert.rejects(run(c,teacher('t2'),{action:'update',id:up.id,folder:f.id}),/only change your own/);
  await assert.rejects(run(c,teacher('t1'),{action:'update',id:up.id,folder:'fd_doesnotexist1'}),/does not exist/);
  assert.deepEqual((await run(c,teacher('t2'),{action:'mine'})).folders,[]);
  await run(c,teacher('t1'),{action:'folderDelete',id:f.id});
  mine=await run(c,teacher('t1'),{action:'mine'});
  assert.equal(mine.folders.length,0);assert.equal(mine.activities.length,1,'deleting a folder never deletes an activity');assert.equal(mine.activities[0].folder,'');
  await assert.rejects(run(c,student('s1','c1'),{action:'folderSave',name:'x'}),/Only a teacher/);
});

test('archive hides from students without deleting; saved progress stays; restoring brings it back as hidden',async()=>{
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  const up=await run(c,teacher('t1'),{action:'upload',name:'Old',classIds:['c1'],html:HTML});
  await db.store.set(`classActivityProgress/b3-2026/c1/${up.id}/s1`,{state:'{"a":1}',size:7,at:5});
  await run(c,teacher('t1'),{action:'update',id:up.id,archived:true});
  assert.equal((await run(c,student('s1','c1'),{action:'list'})).activities.length,0);
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/hidden/);
  let mine=await run(c,teacher('t1'),{action:'mine'});
  assert.equal(mine.activities[0].archived,true);assert.equal(mine.activities[0].hidden,true);
  assert.ok(bucket.files.has(`classActivities/${up.id}.html`),'file kept');
  assert.ok(await db.store.get(`classActivityProgress/b3-2026/c1/${up.id}/s1`),'progress kept');
  // replacing the file keeps it archived
  await run(c,teacher('t1'),{action:'upload',id:up.id,name:'Old',classIds:['c1'],html:HTML});
  assert.equal((await run(c,teacher('t1'),{action:'mine'})).activities[0].archived,true);
  await run(c,teacher('t1'),{action:'update',id:up.id,archived:false});
  mine=await run(c,teacher('t1'),{action:'mine'});
  assert.equal(mine.activities[0].archived,false);assert.equal(mine.activities[0].hidden,true,'restored, still hidden until the teacher shows it');
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:false});
  assert.equal((await run(c,student('s1','c1'),{action:'list'})).activities.length,1);
});

test('preview picture: saved for the owner, cleared when the file is replaced, rejected if not a small image, removed on delete',async()=>{
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  const up=await run(c,teacher('t1'),{action:'upload',name:'Pic',classIds:['c1'],html:HTML});
  await run(c,teacher('t1'),{action:'preview',id:up.id,image:PIC});
  assert.equal((await run(c,teacher('t1'),{action:'mine'})).activities[0].preview,PIC);
  assert.equal((await run(c,student('s1','c1'),{action:'list'})).activities[0].preview,undefined,'students never get it');
  await assert.rejects(run(c,teacher('t2'),{action:'preview',id:up.id,image:PIC}),/only change your own/);
  await assert.rejects(run(c,teacher('t1'),{action:'preview',id:up.id,image:'data:text/html;base64,AAAA'}),/not usable/);
  await assert.rejects(run(c,teacher('t1'),{action:'preview',id:up.id,image:'data:image/jpeg;base64,'+'A'.repeat(90000)}),/not usable/);
  await run(c,teacher('t1'),{action:'upload',id:up.id,name:'Pic',classIds:['c1'],html:HTML});
  assert.equal((await run(c,teacher('t1'),{action:'mine'})).activities[0].preview,undefined,'old picture is gone after a replace');
  await run(c,teacher('t1'),{action:'preview',id:up.id,image:PIC});
  await run(c,teacher('t1'),{action:'delete',id:up.id});
  assert.equal(await db.store.get('teacherAddons/preview/'+up.id),null);
});

test('moving to a folder or archiving does not move the activity up the students\' list',async()=>{
  const db=makeDb(seed()),bucket=makeBucket();let t=1_000_000_000_000;const c=ctx(db,bucket,{now:()=>t});
  const up=await run(c,teacher('t1'),{action:'upload',name:'A',classIds:['c1'],html:HTML});
  const f=await run(c,teacher('t1'),{action:'folderSave',name:'F'});
  t+=5000;await run(c,teacher('t1'),{action:'update',id:up.id,folder:f.id});
  assert.equal((await run(c,student('s1','c1'),{action:'list'})).activities[0].updatedAt,1_000_000_000_000);
});

test('the redesigned teacher page keeps every old feature and the picture maker is sandboxed',()=>{
  const page=read('class-activities/teacher.html'),pv=read('class-activities/teacher-preview.js');
  for(const word of ['Rename','Replace file','Move to folder','Which classes','Saved progress','Reset progress','Archive','Delete','Upload activity','New folder','Unsorted','Hide from students','Show to students','Reset the whole class','How to make an activity save progress'])assert.ok(page.includes(word),'missing '+word);
  for(const id of ['title','file','classes','upload','uploadErr','list','replaceFile'])assert.ok(page.includes(`id="${id}"`)||page.includes(`id: '${id}'`),'missing #'+id);
  assert.match(page,/draggable/);assert.match(page,/class="seg"/);
  assert.match(pv,/sandbox', 'allow-scripts'\)/,'the picture maker runs in a locked box');
  assert.ok(!/allow-same-origin/.test(pv));
});
