'use strict';
// Teacher Labs server logic (backend/functions/teacher-labs-core.cjs): builders, upload/replace/delete of own tools only,
// only his classes see them, closed by default (🔒 panel item "lab-<id>"), single-use frame links, owner off switch.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const labs=require('../backend/functions/teacher-labs-core.cjs');
const arcade=require('../arcade-open-policy.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');

function makeDb(seed){
  const data=JSON.parse(JSON.stringify(seed));
  const walk=(p,create)=>{const parts=p.split('/').filter(Boolean);let node=data;for(const k of parts.slice(0,-1)){if(node[k]==null||typeof node[k]!=='object'){if(!create)return[null,null];node[k]={}}node=node[k]}return[node,parts[parts.length-1]]};
  const get=async p=>{const [n,k]=walk(p,false);if(!n)return null;const v=n[k];return v===undefined?null:JSON.parse(JSON.stringify(v))};
  const set=async(p,v)=>{const [n,k]=walk(p,true);if(v===null)delete n[k];else n[k]=JSON.parse(JSON.stringify(v))};
  return{data,store:{get,set,take:async p=>{const [n,k]=walk(p,false);if(!n||n[k]===undefined)return null;const v=JSON.parse(JSON.stringify(n[k]));delete n[k];return v},update:async u=>{for(const [p,v] of Object.entries(u))await set(p,v)},transaction:async(p,fn)=>{const cur=await get(p);const next=fn(cur);if(next===undefined)return{committed:false,value:cur};await set(p,next);return{committed:true,value:JSON.parse(JSON.stringify(next))}},remove:p=>set(p,null),
    oldKeys:async(p,cutoff,limit)=>{const [n,k]=walk(p,false);const obj=n&&n[k]||{};return Object.keys(obj).filter(x=>x<=cutoff+'').slice(0,limit)}}};
}
function makeBucket(){const files=new Map();return{files,file:name=>({save:async b=>{files.set(name,Buffer.from(b))},download:async()=>{if(!files.has(name))throw new Error('nf');return[files.get(name)]},delete:async()=>{files.delete(name)}})}}
const NOW=1_800_000_000_000;
const seed=()=>({b3Games:{admins:{boss:{active:true}},workspaces:{'b3-2026':{
  teachers:{t1:{active:true,name:'Rabbi Levi',classIds:{c1:true,c2:true}},t2:{active:true,name:'Rabbi Cohen',classIds:{c3:true}},t3:{active:true,name:'Rabbi Katz',classIds:{c1:true}}},
  classes:{c1:{name:'Alef',active:true,members:{s1:{active:true},s2:{active:true}}},c2:{name:'Beis',active:true,members:{s3:{active:true}}},c3:{name:'Gimel',active:true,members:{s4:{active:true}}}}}},
  students:{s1:{profile:{name:'Moshe Gold'}},s2:{profile:{name:'Dovid Stein'}},s3:{profile:{name:'Yossi K'}},s4:{profile:{name:'Eli R'}}},siteSettings:{}}});
const teacher=uid=>({uid,name:'T',firebase:{sign_in_provider:'google.com'}});
const student=(id,cls)=>({uid:'u_'+id,b3StudentRole:'student',b3StudentId:id,b3ClassId:cls});
const HTML='<!doctype html><html><body><h1>Lab</h1><script>1</script></body></html>';
const ctx=(db,bucket)=>({store:db.store,bucket,host:'https://apps.test',ownerEmail:'',stagingPassword:false,now:()=>NOW,random:n=>{const b=Buffer.alloc(n);for(let i=0;i<n;i++)b[i]=Math.floor(Math.random()*256);return b}});
const run=(c,identity,body)=>labs.handle({...c,identity,body});
const openFor=(db,classId,item)=>{const ia=((((db.data.multiplayerCenter||={}).workspaces||={})['b3-2026']||={}).classes||={});(ia[classId]||={}).itemAccess=Object.assign(ia[classId].itemAccess||{},{openUntil:{[item]:NOW+60000}})};
async function withBuilder(){
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  await run(c,teacher('boss'),{action:'setBuilder',uid:'t1',lab:'B5',on:true});
  return{db,bucket,c};
}

test('only the owner / an admin turns a teacher into a builder, and lab names are unique',async()=>{
  const db=makeDb(seed()),c=ctx(db,makeBucket());
  await assert.rejects(run(c,teacher('t1'),{action:'setBuilder',uid:'t1',lab:'b5',on:true}),/Only the office/);
  await assert.rejects(run(c,student('s1','c1'),{action:'setBuilder',uid:'t1',lab:'b5',on:true}),/Only the office/);
  await assert.rejects(run(c,teacher('boss'),{action:'setBuilder',uid:'t1',lab:'manage',on:true}),/lab name/);
  await assert.rejects(run(c,teacher('boss'),{action:'setBuilder',uid:'t1',lab:'b 5',on:true}),/lab name/);
  assert.deepEqual(await run(c,teacher('boss'),{action:'setBuilder',uid:'t1',lab:'B5',on:true}),{on:true,lab:'b5'});
  assert.equal(db.data.teacherLabs.slugs.b5,'t1');
  await assert.rejects(run(c,teacher('boss'),{action:'setBuilder',uid:'t2',lab:'b5',on:true}),/already has/);
  assert.deepEqual((await run(c,teacher('boss'),{action:'builders'})).builders,{t1:{lab:'b5',name:'Rabbi Levi'}});
  assert.equal((await run(c,teacher('t1'),{action:'me'})).builder.lab,'b5');
  assert.equal((await run(c,teacher('t2'),{action:'me'})).builder,null);
});

test('a builder uploads, replaces and deletes only his own tools, only for his classes',async()=>{
  const {db,bucket,c}=await withBuilder();
  await run(c,teacher('boss'),{action:'setBuilder',uid:'t2',lab:'g7',on:true});
  await assert.rejects(run(c,teacher('t3'),{action:'upload',name:'x',classIds:['c1'],html:HTML}),/not set up as a lab builder/);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c3'],html:HTML}),/not assigned/);
  const up=await run(c,teacher('t1'),{action:'upload',name:'Word <b>match',icon:'🔤',classIds:['c1'],html:HTML});
  assert.match(up.id,/^lb_[a-z0-9]{16}$/);assert.equal(up.item,'lab-'+up.id.slice(3));
  assert.ok(arcade.isLabItem(up.item));
  assert.ok(bucket.files.has(`teacherLabs/${up.id}.html`));
  assert.equal(db.data.teacherLabs.tools[up.id].name,'Word b match');
  assert.equal(db.data.teacherLabs.tools[up.id].lab,'b5');
  for(const body of [{action:'update',id:up.id,name:'hack'},{action:'delete',id:up.id},{action:'upload',id:up.id,name:'x',classIds:['c3'],html:HTML}])
    await assert.rejects(run(c,teacher('t2'),body),/own|assigned/i);
  await assert.rejects(run(c,teacher('t3'),{action:'delete',id:up.id}),/own/);
  const again=await run(c,teacher('t1'),{action:'upload',id:up.id,name:'Word match 2',classIds:['c2'],html:HTML.replace('Lab','Lab 2')});
  assert.equal(again.version,2);assert.equal(again.replaced,true);
  assert.equal((db.data.teacherLabs.byClass.c1||{})[up.id],undefined,'moved off the old class');assert.equal(db.data.teacherLabs.byClass.c2[up.id],true);
  const mine=await run(c,teacher('t1'),{action:'mine'});
  assert.equal(mine.lab,'b5');assert.equal(mine.tools.length,1);assert.deepEqual(mine.classes.map(x=>x.id),['c1','c2']);
  // The office (an admin; the owner the same) may remove any lab tool on purpose, but cannot replace it with its own upload.
  await assert.rejects(run(c,teacher('boss'),{action:'upload',id:up.id,name:'x',classIds:['c2'],html:HTML}),/lab builder|Teacher sign-in/);
  await run(c,teacher('boss'),{action:'delete',id:up.id});
  assert.equal(bucket.files.size,0);assert.deepEqual(db.data.teacherLabs.tools,{});
  const up2=await run(c,teacher('t1'),{action:'upload',name:'Again',classIds:['c1'],html:HTML});
  await run(c,teacher('t1'),{action:'delete',id:up2.id});
  assert.equal(bucket.files.size,0);assert.deepEqual(db.data.teacherLabs.tools,{});
  await assert.rejects(run(c,student('s1','c1'),{action:'upload',name:'x',classIds:['c1'],html:HTML}),/Only a teacher/);
});

test('only his classes see his tools, and each tool is closed until the teacher opens it',async()=>{
  const {db,c}=await withBuilder();
  const up=await run(c,teacher('t1'),{action:'upload',name:'Quiz',classIds:['c1'],html:HTML});
  const s1=await run(c,student('s1','c1'),{action:'forClass'});
  assert.equal(s1.tools.length,1);assert.equal(s1.tools[0].open,false,'closed by default');
  assert.equal((await run(c,student('s3','c2'),{action:'forClass'})).tools.length,0,'another class of his sees nothing');
  assert.equal((await run(c,student('s4','c3'),{action:'forClass'})).tools.length,0,'another teacher\'s class sees nothing');
  await assert.rejects(run(c,student('s4','c3'),{action:'lab',lab:'b5'}),/no tools for your class/);
  await assert.rejects(run(c,student('s4','c3'),{action:'open',id:up.id}),/not available/);
  await assert.rejects(run(c,student('s1','c1'),{action:'open',id:up.id}),/not opened this tool/);
  assert.equal((await run(c,student('s1','c1'),{action:'check',id:up.id})).open,false);
  openFor(db,'c1',up.item);
  const lab=await run(c,student('s1','c1'),{action:'lab',lab:'b5'});
  assert.equal(lab.tools[0].open,true);assert.equal(lab.teacher,'Rabbi Levi');
  const o=await run(c,student('s1','c1'),{action:'open',id:up.id});
  assert.match(o.url,new RegExp('^https://apps\\.test/a/'+up.id+'/\\?t=[0-9a-z]{9}[A-Za-z0-9_-]{20,64}$'));
  assert.deepEqual(o.me,{role:'student',firstName:'Moshe',classId:'c1',className:'Alef'});
  // a class teacher who is not the builder sees it in his class's panel list, and can preview it
  assert.equal((await run(c,teacher('t3'),{action:'forClass',classId:'c1'})).tools.length,1);
  assert.equal((await run(c,teacher('t3'),{action:'open',id:up.id,classId:'c1'})).me.role,'teacher');
  await assert.rejects(run(c,teacher('t2'),{action:'open',id:up.id,classId:'c3'}),/not available/);
  await assert.rejects(run(c,teacher('t2'),{action:'forClass',classId:'c1'}),/not assigned/);
  // the site lock closes it again
  db.data.b3Games.siteSettings.siteEnabled=false;
  assert.equal((await run(c,student('s1','c1'),{action:'check',id:up.id})).open,false);
});

test('the frame link works once, only in a frame, and is checked again when served',async()=>{
  const {db,c}=await withBuilder();
  const up=await run(c,teacher('t1'),{action:'upload',name:'Quiz',classIds:['c1'],html:HTML});
  openFor(db,'c1',up.item);
  const tokenOf=url=>new URL(url).searchParams.get('t');
  const serve=(t,dest='iframe')=>labs.serve({id:up.id,token:t,store:db.store,bucket:c.bucket,now:()=>NOW,fetchDest:dest});
  let t=tokenOf((await run(c,student('s1','c1'),{action:'open',id:up.id})).url);
  assert.equal((await serve(t,'document')).status,404,'typed into the address bar');
  const ok=await serve(t);assert.equal(ok.status,200);assert.match(ok.html,/<h1>Lab<\/h1>/);
  assert.equal((await serve(t)).status,404,'single use');
  t=tokenOf((await run(c,student('s1','c1'),{action:'open',id:up.id})).url);
  db.data.multiplayerCenter.workspaces['b3-2026'].classes.c1.itemAccess={};
  assert.equal((await serve(t)).status,404,'closed in the meantime');
  // the owner's off switch and switching the builder off both close it
  openFor(db,'c1',up.item);
  t=tokenOf((await run(c,student('s1','c1'),{action:'open',id:up.id})).url);
  await assert.rejects(run(c,teacher('t1'),{action:'switchOff',id:up.id,off:true}),/Only the office/);
  await run(c,teacher('boss'),{action:'switchOff',id:up.id,off:true});
  assert.equal((await serve(t)).status,404);
  assert.equal((await run(c,student('s1','c1'),{action:'forClass'})).tools.length,0);
  await run(c,teacher('boss'),{action:'switchOff',id:up.id,off:false});
  assert.equal((await run(c,student('s1','c1'),{action:'forClass'})).tools.length,1);
  await run(c,teacher('boss'),{action:'setBuilder',uid:'t1',on:false});
  assert.equal((await run(c,student('s1','c1'),{action:'forClass'})).tools.length,0);
  await assert.rejects(run(c,student('s1','c1'),{action:'lab',lab:'b5'}),/not open/);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:HTML}),/not set up/);
});

test('class list for the tool helper: only the teacher\'s own classes and boys',async()=>{
  const {c}=await withBuilder();
  const list=await run(c,teacher('t1'),{action:'classList'});
  assert.deepEqual(list.classes.map(x=>x.id),['c1','c2']);
  assert.deepEqual(list.classes[0].students.map(s=>s.name),['Dovid Stein','Moshe Gold']);
  assert.ok(!JSON.stringify(list).includes('Eli R'),'never another teacher\'s boys');
  await assert.rejects(run(c,student('s1','c1'),{action:'classList'}),/Only a teacher/);
});

test('size limit and unknown actions',async()=>{
  const {c}=await withBuilder();
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:'<html>'+'a'.repeat(5*1024*1024)}),/bigger than 5 MB/);
  await assert.rejects(run(c,teacher('t1'),{action:'upload',name:'x',classIds:['c1'],html:'not a page'}),/does not look like/);
  await assert.rejects(run(c,teacher('t1'),{action:'drop'}),/Unknown/);
});

test('live and staging copies of the core are the same, and the apps host serves lab ids',()=>{
  assert.equal(read('backend/functions/teacher-labs-core.cjs'),read('backend/functions-staging/teacher-labs-core.cjs'));
  for(const d of ['functions','functions-staging']){
    const w=read(`backend/${d}/class-activities.js`);
    assert.match(w,/ad_\[a-z0-9\]\{8,40\}\|lb_\[a-z0-9\]\{16\}/);
    assert.match(w,/startsWith\('lb_'\)\?labs\.serve:core\.serve/);
    assert.match(read(`backend/${d}/index.js`),/teacherLabs\s*=\s*require\('\.\/teacher-labs'\)\.teacherLabs/);
  }
});

test('a tool leaving a class (deleted, moved, replaced for other classes) also loses its 🔒 entries there, so it is never counted as open', async()=>{
  const {db,c}=await withBuilder();
  const access=cls=>((((db.data.multiplayerCenter||{}).workspaces||{})['b3-2026']||{}).classes||{})[cls]?.itemAccess||{};
  const keep=await run(c,teacher('t1'),{action:'upload',name:'Keep',classIds:['c1'],html:HTML});
  const a=await run(c,teacher('t1'),{action:'upload',name:'A',classIds:['c1','c2'],html:HTML});
  const openOne=(cls,item)=>db.store.set(`multiplayerCenter/workspaces/b3-2026/classes/${cls}/itemAccess/openUntil/${item}`,NOW+60000);
  for(const cls of ['c1','c2'])for(const t of [a,keep])await openOne(cls,t.item);
  // update: moved off c2
  await run(c,teacher('t1'),{action:'update',id:a.id,classIds:['c1']});
  assert.equal((access('c2').openUntil||{})[a.item],undefined);
  assert.ok(access('c1').openUntil[a.item],'still open where it still is');
  // replace for another class only
  await run(c,teacher('t1'),{action:'upload',id:a.id,name:'A',classIds:['c2'],html:HTML});
  assert.equal((access('c1').openUntil||{})[a.item],undefined);
  // delete
  await openOne('c2',a.item);
  await run(c,teacher('t1'),{action:'delete',id:a.id});
  assert.equal((access('c2').openUntil||{})[a.item],undefined);
  // another tool and the class's other entries are untouched
  assert.ok(access('c1').openUntil[keep.item]);
});

// ---- Save limits, per boy per tool, enforced on the server (owner request 2026-12-11) ----
async function savingSetup(){
  const {db,bucket}=await withBuilder();
  let clock=NOW;
  const c={...ctx(db,bucket),now:()=>clock};
  const tool=await run(c,teacher('t1'),{action:'upload',name:'Counter',classIds:['c1'],html:HTML});
  await db.store.set(`multiplayerCenter/workspaces/b3-2026/classes/c1/itemAccess/openUntil/${tool.item}`,NOW+10*86400000);
  const save=(who,key,value)=>run(c,student(who,'c1'),{action:'save',id:tool.id,key,value});
  return{db,c,tool,save,tick:ms=>{clock+=ms},setClock:ms=>{clock=ms}};
}
const work=(db,boy,tool,key)=>db.data.labWork?.['b3-2026']?.c1?.[tool]?.[boy]?.[key];

test('a boy saves through the server: stored under his own class / tool / name; a teacher, a closed tool, another class are refused', async()=>{
  const {db,c,tool,save}=await savingSetup();
  const r=await save('s1','count','3');
  assert.equal(r.saved,true);
  assert.deepEqual(work(db,'s1',tool.id,'count'),{v:'3',at:NOW});
  assert.equal(work(db,'s2',tool.id,'count'),undefined);
  await assert.rejects(run(c,teacher('t1'),{action:'save',id:tool.id,key:'count',value:'1'}),/kept only in his own page/);
  await assert.rejects(run(c,student('s3','c2'),{action:'save',id:tool.id,key:'count',value:'1'}),/not opened/);
  await assert.rejects(save('s1','bad key!','1'),/key is 1 to 40/);
  await assert.rejects(save('s1','count','not json{'),/not plain data/);
  await db.store.set(`multiplayerCenter/workspaces/b3-2026/classes/c1/itemAccess/openUntil/${tool.item}`,null);
  await assert.rejects(save('s2','count','1'),/not opened/);
});

test('at most one save every 2 seconds per boy per tool: the next one is paused (not an error), another boy is not affected', async()=>{
  const {db,tool,save,tick}=await savingSetup();
  assert.equal((await save('s1','count','1')).saved,true);
  tick(1999);
  const r=await save('s1','count','2');
  assert.deepEqual([r.saved,r.paused,r.reason,r.message],[false,true,'often','Saving paused, try again soon']);
  assert.equal(work(db,'s1',tool.id,'count').v,'1','the paused save changed nothing');
  assert.equal((await save('s2','count','7')).saved,true,'another boy saves freely');
  tick(1);
  assert.equal((await save('s1','count','2')).saved,true,'2 seconds later it saves');
});

test('at most 500 saves a day per boy per tool; the next New York day starts again', async()=>{
  const {db,tool,save,setClock}=await savingSetup();
  const day=labs.nyDay(NOW);
  await db.store.set(`teacherLabs/limits/${day}/${tool.id}/s1`,{n:499,last:NOW-60000});
  assert.equal((await save('s1','count','499')).saved,true);
  setClock(NOW+3000);
  const r=await save('s1','count','500');
  assert.equal(r.reason,'daily'); assert.equal(r.saved,false);
  // the next New York day
  let next=NOW+3000; while(labs.nyDay(next)===day)next+=3600000;
  setClock(next);
  assert.equal((await save('s1','count','501')).saved,true);
  assert.equal(labs.SAVES_PER_DAY,500);
});

test('each save at most 100 KB: exactly 100 KB saves, one byte more is paused', async()=>{
  const {db,tool,save,tick}=await savingSetup();
  const exact='"'+'a'.repeat(100*1024-2)+'"';
  assert.equal((await save('s1','big',exact)).saved,true);
  tick(3000);
  const r=await save('s1','big','"'+'a'.repeat(100*1024-1)+'"');
  assert.deepEqual([r.saved,r.reason],[false,'size']);
  assert.equal(work(db,'s1',tool.id,'big').v.length,100*1024);
  // a 2-byte letter counts as 2 bytes
  tick(3000);
  assert.equal((await save('s1','big','"'+'א'.repeat(51200)+'"')).reason,'size');
});

test('the teacher sees on My lab which tool hit a limit today, and why', async()=>{
  const {c,tool,save,tick}=await savingSetup();
  let mine=await run(c,teacher('t1'),{action:'mine'});
  assert.equal(mine.tools.find(t=>t.id===tool.id).limitToday,null);
  await save('s1','count','1');
  await save('s1','count','2');
  tick(2500);
  await save('s2','big','"'+'a'.repeat(100*1024)+'"');
  mine=await run(c,teacher('t1'),{action:'mine'});
  assert.deepEqual(mine.tools.find(t=>t.id===tool.id).limitToday,{n:2,often:true,daily:false,size:true});
});

test('old days of the save counters are removed as boys save', async()=>{
  const {db,tool,save}=await savingSetup();
  await db.store.set(`teacherLabs/limits/2020-01-01/${tool.id}/s1`,{n:3,last:1});
  await db.store.set(`teacherLabs/limitHits/2020-01-01/${tool.id}`,{n:1});
  await save('s1','count','1');
  assert.equal(db.data.teacherLabs.limits['2020-01-01'],undefined);
  assert.equal(db.data.teacherLabs.limitHits['2020-01-01'],undefined);
  assert.ok(db.data.teacherLabs.limits[labs.nyDay(NOW)]);
});

test('nyDay is the New York date (not UTC)', ()=>{
  assert.equal(labs.nyDay(Date.UTC(2026,11,11,4,30)),'2026-12-10');
  assert.equal(labs.nyDay(Date.UTC(2026,11,11,5,30)),'2026-12-11');
});

test('the page sends saves to the server and shows a gentle paused note; no browser writes to labWork', ()=>{
  const view=read('labs/view.html');
  assert.match(view,/action: 'save'/);
  assert.doesNotMatch(view,/\.set\(\{ v:/,'the page no longer writes saved work itself');
  assert.match(view,/id="paused"[^>]*role="status"[^>]*hidden>Saving paused, try again soon</);
  assert.match(read('labs/manage.html'),/Saving was paused/);
});

test('"am I a builder?" answers a plain no (not an error) to someone who is not an active teacher, and tells nothing more', async()=>{
  const {c}=await withBuilder();
  assert.deepEqual(await run(c,{uid:'stranger',firebase:{sign_in_provider:'google.com'}},{action:'me'}),{role:null,staff:false,builder:null});
  assert.deepEqual(await run(c,{uid:'t1',firebase:{sign_in_provider:'password'}},{action:'me'}),{role:null,staff:false,builder:null},'a builder signed in the wrong way is not told his lab');
  await assert.rejects(run(c,{uid:'stranger',firebase:{sign_in_provider:'google.com'}},{action:'mine'}));
});
