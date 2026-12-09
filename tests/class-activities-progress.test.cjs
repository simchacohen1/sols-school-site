'use strict';
// Class Activities: saved progress inside an activity (regression tests: a later change must not silently undo any of this).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const core=require('../backend/functions/class-activities-core.cjs');
const P=require('../class-activities/progress.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');

// ---- a tiny fake database + bucket ----
function makeDb(seed){
  const data=JSON.parse(JSON.stringify(seed));
  const walk=(p,create)=>{const parts=p.split('/').filter(Boolean);let node=data;for(const k of parts.slice(0,-1)){if(node[k]==null||typeof node[k]!=='object'){if(!create)return[null,null];node[k]={}}node=node[k]}return[node,parts[parts.length-1]]};
  const get=async p=>{const [n,k]=walk(p,false);if(!n)return null;const v=k===undefined?data:n[k];return v===undefined?null:JSON.parse(JSON.stringify(v))};
  const set=async(p,v)=>{const [n,k]=walk(p,true);if(v===null)delete n[k];else n[k]=JSON.parse(JSON.stringify(v))};
  return{data,store:{get,set,take:async p=>{const [n,k]=walk(p,false);if(!n||n[k]===undefined)return null;const v=JSON.parse(JSON.stringify(n[k]));delete n[k];return v},update:async u=>{for(const [p,v] of Object.entries(u))await set(p,v)},remove:p=>set(p,null),
    oldKeys:async(p,cutoff,limit)=>{const [n,k]=walk(p,false);const obj=n&&n[k]||{};return Object.keys(obj).filter(x=>x<=cutoff+'').slice(0,limit)}}};
}
function makeBucket(){const files=new Map();return{files,file:name=>({save:async b=>{files.set(name,Buffer.from(b))},download:async()=>{if(!files.has(name))throw new Error('nf');return[files.get(name)]},delete:async()=>{files.delete(name)}})}}
const seed=()=>({b3Games:{workspaces:{'b3-2026':{
  teachers:{t1:{active:true,classIds:{c1:true,c2:true}},t2:{active:true,classIds:{c3:true}}},
  classes:{c1:{name:'Alef',active:true,toolGrants:{'class-activities':true},members:{s1:{active:true},s2:{active:true}}},c2:{name:'Beis',active:true,toolGrants:{'class-activities':true},members:{s3:{active:true}}},c3:{name:'Gimel',active:true,toolGrants:{'class-activities':true},members:{s4:{active:true}}}}}},siteSettings:{}}});
const teacher=uid=>({uid,firebase:{sign_in_provider:'google.com'}});
const student=(id,cls)=>({uid:'u_'+id,b3StudentRole:'student',b3StudentId:id,b3ClassId:cls});
const HTML='<!doctype html><html><body><h1>Hi</h1><script>1</script></body></html>';
let seedByte=0;
const ctx=(db,bucket,extra={})=>({store:db.store,bucket,host:'https://apps.test',ownerEmail:'',stagingPassword:false,now:()=>1_000_000_000_000,random:(n)=>Buffer.alloc(n,++seedByte),...extra});
const run=(c,identity,body)=>core.handle({...c,identity,body});
const PROG='classActivityProgress/b3-2026/';

// ---- the page side (progress.js) with a fake window and frame ----
function harness(opts={}){
  const listeners={},doc={visibilityState:'visible',addEventListener(){},removeEventListener(){}};
  const sent=[],stored={text:opts.stored===undefined?null:opts.stored},saves=[],warns=[],timers=[];
  const contentWindow={postMessage:(m,o)=>sent.push({m,o})};
  const frame={contentWindow};
  const win={document:doc,addEventListener:(t,f)=>{(listeners[t]=listeners[t]||[]).push(f)},removeEventListener:(t,f)=>{listeners[t]=(listeners[t]||[]).filter(x=>x!==f)}};
  const handle=P.attach({frame,win,readOnly:opts.readOnly,warn:t=>warns.push(t),
    load:()=>new Promise(r=>setImmediate(()=>r(stored.text))),
    save:async(json)=>{saves.push(json);stored.text=json},
    setTimer:(f,ms)=>{const t={f,ms,live:true};timers.push(t);return t},clearTimer:t=>{if(t)t.live=false}});
  const post=(source,data)=>(listeners.message||[]).forEach(f=>f({source,data}));
  const fire=()=>{const t=timers.filter(x=>x.live).pop();if(t){t.live=false;return t.f()}};
  const tick=()=>new Promise(r=>setImmediate(r));
  return{handle,sent,saves,warns,timers,post,fire,tick,contentWindow,stored,listeners};
}

test('sols-ready sends back the saved state (null when there is none), only to that frame',async()=>{
  const h=harness({stored:JSON.stringify({level:3})});
  h.post(h.contentWindow,{type:'sols-ready'});await h.tick();await h.tick();
  assert.deepEqual(h.sent.map(s=>s.m),[{type:'sols-load',state:{level:3}}]);
  const none=harness();none.post(none.contentWindow,{type:'sols-ready'});await none.tick();await none.tick();
  assert.deepEqual(none.sent.map(s=>s.m),[{type:'sols-load',state:null}]);
});

test('messages from any other window (another frame, the page itself) are ignored',async()=>{
  const h=harness();
  h.post({},{type:'sols-ready'});h.post(null,{type:'sols-save',state:{a:1}});h.post(undefined,{type:'sols-save',state:{a:1}});
  await h.tick();await h.tick();h.fire();await h.tick();
  assert.equal(h.sent.length,0);assert.equal(h.saves.length,0);
});

test('sols-save is debounced: the last state wins, written once',async()=>{
  const h=harness();
  h.post(h.contentWindow,{type:'sols-save',state:{n:1}});h.post(h.contentWindow,{type:'sols-save',state:{n:2}});h.post(h.contentWindow,{type:'sols-save',state:{n:3}});
  assert.equal(h.saves.length,0,'nothing written yet');
  assert.equal(h.timers.filter(t=>t.live).length,1,'one pending timer');assert.equal(h.timers[0].ms,P.DEBOUNCE_MS);
  h.fire();await h.tick();await h.tick();
  assert.deepEqual(h.saves,[JSON.stringify({n:3})]);
});

test('leaving the page writes the pending change at once (flush)',async()=>{
  const h=harness();
  h.post(h.contentWindow,{type:'sols-save',state:{n:9}});
  await h.handle.flush();
  assert.deepEqual(h.saves,[JSON.stringify({n:9})]);
});

test('a save bigger than 100 KB is rejected with a console warning and nothing is written',async()=>{
  const h=harness();
  h.post(h.contentWindow,{type:'sols-save',state:{big:'x'.repeat(P.MAX_BYTES)}});
  await h.handle.flush();
  assert.equal(h.saves.length,0);assert.equal(h.warns.length,1);assert.match(h.warns[0],/100 KB/);
  const ok=P.serialize({big:'x'.repeat(P.MAX_BYTES-20)});assert.ok(ok.json,'just under the limit is fine');
  const multi=P.serialize({t:'א'.repeat(P.MAX_BYTES/2)});assert.ok(multi.error,'the limit counts bytes, not letters');
});

test('a state that cannot be saved (undefined, null, circular) warns and is ignored',async()=>{
  const h=harness();const loop={};loop.me=loop;
  for(const s of [undefined,null,loop])h.post(h.contentWindow,{type:'sols-save',state:s});
  await h.handle.flush();assert.equal(h.saves.length,0);assert.equal(h.warns.length,3);
});

test('a save that arrives before sols-load was sent back cannot wipe the stored progress',async()=>{
  const h=harness({stored:JSON.stringify({keep:1})});
  h.post(h.contentWindow,{type:'sols-ready'});
  h.post(h.contentWindow,{type:'sols-save',state:{blank:true}}); // the activity saved its empty starting state too early
  await h.tick();await h.tick();await h.handle.flush();
  assert.equal(h.saves.length,0);assert.equal(h.warns.length,1);
  assert.equal(h.stored.text,JSON.stringify({keep:1}));
});

test("a teacher preview never loads or saves a boy's progress",async()=>{
  const h=harness({readOnly:true,stored:JSON.stringify({secret:1})});
  h.post(h.contentWindow,{type:'sols-ready'});h.post(h.contentWindow,{type:'sols-save',state:{x:1}});
  await h.tick();await h.tick();await h.handle.flush();
  assert.deepEqual(h.sent.map(s=>s.m),[{type:'sols-load',state:null}]);assert.equal(h.saves.length,0);
});

test('an old activity that sends nothing is untouched: nothing is sent to it and nothing saved',async()=>{
  const h=harness();await h.tick();await h.handle.flush();
  assert.equal(h.sent.length,0);assert.equal(h.saves.length,0);assert.equal(h.warns.length,0);
});

test('stored text that is not JSON loads as null (never breaks the activity)',()=>{
  assert.equal(P.parseStored('{oops'),null);assert.equal(P.parseStored(''),null);assert.equal(P.parseStored(undefined),null);assert.deepEqual(P.parseStored('[1]'),[1]);
});

// ---- the server side ----
async function withActivity(classIds=['c1','c2']){
  const db=makeDb(seed()),bucket=makeBucket(),c=ctx(db,bucket);
  const up=await run(c,teacher('t1'),{action:'upload',name:'Quiz',classIds,html:HTML});
  return{db,bucket,c,id:up.id};
}
const putProgress=(db,cls,id,sid,state)=>db.store.set(`${PROG}${cls}/${id}/${sid}`,{state:JSON.stringify(state),size:10,at:5});

test("deleting an activity deletes every boy's saved progress for it (all its classes), and only for it",async()=>{
  const {db,c,id}=await withActivity();
  const other=await run(c,teacher('t1'),{action:'upload',name:'Other',classIds:['c1'],html:HTML});
  await putProgress(db,'c1',id,'s1',{a:1});await putProgress(db,'c1',id,'s2',{a:2});await putProgress(db,'c2',id,'s3',{a:3});await putProgress(db,'c1',other.id,'s1',{b:1});
  await run(c,teacher('t1'),{action:'delete',id});
  assert.equal(await db.store.get(`${PROG}c1/${id}`),null);assert.equal(await db.store.get(`${PROG}c2/${id}`),null);
  assert.ok(await db.store.get(`${PROG}c1/${other.id}/s1`),'another activity keeps its progress');
});

test('replacing a file under the same name keeps the progress; "Reset progress" clears it',async()=>{
  const {db,c,id}=await withActivity();
  await putProgress(db,'c1',id,'s1',{a:1});await putProgress(db,'c2',id,'s3',{a:3});
  const keep=await run(c,teacher('t1'),{action:'upload',id,name:'Quiz',classIds:['c1','c2'],html:HTML+'<!-- v2 -->'});
  assert.equal(keep.version,2);assert.equal(keep.progressReset,false);
  assert.ok(await db.store.get(`${PROG}c1/${id}/s1`));assert.ok(await db.store.get(`${PROG}c2/${id}/s3`));
  const reset=await run(c,teacher('t1'),{action:'upload',id,name:'Quiz',classIds:['c1','c2'],html:HTML+'<!-- v3 -->',resetProgress:true});
  assert.equal(reset.version,3);assert.equal(reset.progressReset,true);
  assert.equal(await db.store.get(`${PROG}c1/${id}`),null);assert.equal(await db.store.get(`${PROG}c2/${id}`),null);
});

test('a brand-new upload starts with no progress (resetProgress on a new one does nothing odd)',async()=>{
  const {db,c}=await withActivity();
  const again=await run(c,teacher('t1'),{action:'upload',name:'New',classIds:['c1'],html:HTML,resetProgress:true});
  assert.equal(again.progressReset,false);assert.equal(await db.store.get(`${PROG}c1/${again.id}`),null);
});

test('a teacher lists who has saved progress, resets one boy, or the whole class',async()=>{
  const {db,c,id}=await withActivity();
  await putProgress(db,'c1',id,'s1',{a:1});await putProgress(db,'c1',id,'s2',{a:2});await putProgress(db,'c2',id,'s3',{a:3});
  await db.store.set('b3Games/students/s1/profile',{name:'Moshe',active:true});await db.store.set('b3Games/students/s2/profile',{name:'Avrohom',active:true});
  const list=await run(c,teacher('t1'),{action:'progress',id,classId:'c1'});
  assert.deepEqual(list.students.map(s=>s.name),['Avrohom','Moshe']);assert.equal(list.students[0].savedAt,5);
  assert.ok(!JSON.stringify(list).includes('"a":'),"the list never returns a boy's actual saved state");
  const one=await run(c,teacher('t1'),{action:'resetProgress',id,classId:'c1',studentId:'s1'});
  assert.deepEqual([one.reset,one.scope],[true,'student']);
  assert.equal(await db.store.get(`${PROG}c1/${id}/s1`),null);assert.ok(await db.store.get(`${PROG}c1/${id}/s2`),'the other boy is untouched');
  const all=await run(c,teacher('t1'),{action:'resetProgress',id,classId:'c1'});assert.equal(all.scope,'class');
  assert.equal(await db.store.get(`${PROG}c1/${id}`),null);assert.ok(await db.store.get(`${PROG}c2/${id}/s3`),'another class is untouched');
});

test("only the activity's own teacher can list or reset progress; students and other classes cannot",async()=>{
  const {db,c,id}=await withActivity(['c1']);
  await putProgress(db,'c1',id,'s1',{a:1});
  await assert.rejects(run(c,teacher('t2'),{action:'resetProgress',id,classId:'c1'}),/only change your own/);
  await assert.rejects(run(c,teacher('t2'),{action:'progress',id,classId:'c1'}),/only change your own/);
  await assert.rejects(run(c,student('s1','c1'),{action:'resetProgress',id,classId:'c1'}),/Only a teacher/);
  await assert.rejects(run(c,teacher('t1'),{action:'resetProgress',id,classId:'c2'}),/not in this class/);
  await assert.rejects(run(c,teacher('t1'),{action:'resetProgress',id,classId:'c1',studentId:'../x'}),/valid student/);
  assert.ok(await db.store.get(`${PROG}c1/${id}/s1`),'nothing was reset');
});

// ---- the pages ----
test("view.html: progress wiring is present, the sandbox is unchanged, and only the activity's own frame is trusted",()=>{
  const v=read('class-activities/view.html'),p=read('class-activities/progress.js');
  assert.match(v,/progress\.js\?v=/);assert.match(v,/attachProgress\(frame\)/);assert.match(v,/classActivityProgress\//);
  assert.match(v,/readOnly: !!teacherClass/,'a teacher preview does not save');
  assert.match(v,/frame\.setAttribute\('sandbox', core\.SANDBOX\)/,'same sandbox as before');
  assert.match(p,/event\.source !== frame\.contentWindow/);
  const addons=read('teacher-addons-core.js');
  assert.match(addons,/var SANDBOX = 'allow-scripts allow-forms allow-modals';/,'no new sandbox permissions');
  assert.match(v,/activity-share\.js/,'the Student Screens script is kept');
});

test('the server page headers still allow no network and no new sandbox permissions',()=>{
  const h=core.pageHeaders(['https://sols.tools'])['Content-Security-Policy'];
  assert.match(h,/connect-src 'none'/);assert.match(h,/sandbox allow-scripts allow-forms allow-modals(;|$)/);
});

test('teacher page: has the how-to note with the exact message format, reset buttons and a Reset progress choice on replace',()=>{
  const t=read('class-activities/teacher.html');
  assert.match(t,/How to make an activity save progress/);
  for(const m of ['sols-ready','sols-load','sols-save'])assert.ok(t.includes(m),m+' is in the note');
  assert.match(t,/Reset progress/);assert.match(t,/resetProgress/);assert.match(t,/action: 'progress'/);
});

test('the staging copy of the server code is identical',()=>{
  assert.equal(read('backend/functions/class-activities-core.cjs'),read('backend/functions-staging/class-activities-core.cjs'));
});
