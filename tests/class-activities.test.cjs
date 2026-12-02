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
  return{data,store:{get,set,update:async u=>{for(const [p,v] of Object.entries(u))await set(p,v)},remove:p=>set(p,null),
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
  assert.equal((await serve()).status,200);assert.equal((await serve()).html.toString(),HTML);
  assert.equal((await core.serve({id:up.id,token:'x'.repeat(40),store:db.store,bucket,now:c.now})).status,404,'unknown pass');
  assert.equal((await core.serve({id:'ad_other00000000000',token,store:db.store,bucket,now:c.now})).status,404,'pass for another activity');
  assert.equal((await core.serve({id:up.id,token,store:db.store,bucket,now:()=>c.now()+16*60*1000})).status,404,'pass expired');
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:true});
  assert.equal((await serve()).status,404,'hidden takes effect on the next load');
  await run(c,teacher('t1'),{action:'update',id:up.id,hidden:false});
  db.data.teacherAddons.admin={[up.id]:{disabled:true}};
  assert.equal((await serve()).status,404,'owner off switch');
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
    assert.match(read(f),/exports\.classActivityServe\s*=\s*require\('\.\/class-activities'\)\.classActivityServe;/);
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

test('the upload page can be reached by clicking: Teacher Tools card, owner sidebar, Class Pointer menu, Teacher Home tile for every teacher',()=>{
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
  assert.match(read('class-pointer-prototype/teacher-dashboard.js'),/menuItem\('Class Activities'[^\n]*class-activities\/teacher\.html/);
  assert.match(read('teacher-home.html'),/isOn=tool=>tool==="class-activities"\|\|on\.has\(tool\)/);
});
