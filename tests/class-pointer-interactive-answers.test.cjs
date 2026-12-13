'use strict';
// Class Pointer Interactive, "Each boy gets his own copy": answers saved through the teacherLabs function (iaSave / iaLoad /
// iaWork in backend/functions/teacher-labs-core.cjs). Only server code reads or writes interactiveWork/..., the database
// rules give browsers no access, a boy saves and reads only his own for an activity of a teacher of his class, with the lab
// limits, and only the activity's teacher reads the answers.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const labs=require('../backend/functions/teacher-labs-core.cjs');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');

function makeDb(seed){
  const data=JSON.parse(JSON.stringify(seed));
  const walk=(p,create)=>{const parts=p.split('/').filter(Boolean);let node=data;for(const k of parts.slice(0,-1)){if(node[k]==null||typeof node[k]!=='object'){if(!create)return[null,null];node[k]={}}node=node[k]}return[node,parts[parts.length-1]]};
  const get=async p=>{const [n,k]=walk(p,false);if(!n)return null;const v=n[k];return v===undefined?null:JSON.parse(JSON.stringify(v))};
  const set=async(p,v)=>{const [n,k]=walk(p,true);if(v===null)delete n[k];else n[k]=JSON.parse(JSON.stringify(v))};
  return{data,store:{get,set,update:async u=>{for(const [p,v] of Object.entries(u))await set(p,v)},transaction:async(p,fn)=>{const cur=await get(p);const next=fn(cur);if(next===undefined)return{committed:false,value:cur};await set(p,next);return{committed:true,value:JSON.parse(JSON.stringify(next))}},remove:p=>set(p,null),
    oldKeys:async(p,cutoff,limit)=>{const [n,k]=walk(p,false);const obj=n&&n[k]||{};return Object.keys(obj).filter(x=>x<=cutoff+'').slice(0,limit)}}};
}
// Storage: the teacher's My files. Only objects with metadata kind interactive count as activities.
function makeBucket(files){return{file:name=>({getMetadata:async()=>{if(!files[name])throw new Error('not found');return[{metadata:files[name]}]}})}}
const NOW=1_800_000_000_000;
const seed=()=>({b3Games:{workspaces:{'b3-2026':{
  teachers:{t1:{active:true,name:'Rabbi Levi',classIds:{c1:true}},t2:{active:true,name:'Rabbi Cohen',classIds:{c2:true}},gone:{active:false,classIds:{c1:true}}},
  classes:{c1:{name:'Alef',active:true,members:{s1:{active:true},s2:{active:true},old:{active:false}}},c2:{name:'Beis',active:true,members:{s3:{active:true}}}}}},
  students:{s1:{profile:{name:'Moshe Gold'}},s2:{profile:{name:'Dovid Stein'}},s3:{profile:{name:'Yossi K'}}},siteSettings:{}}});
const FILES={'pointerWhiteboards/t1/act1.json':{kind:'interactive'},'pointerWhiteboards/t1/board1.json':{kind:'whiteboard'},'pointerWhiteboards/t2/act2.json':{kind:'interactive'},'pointerWhiteboards/gone/act3.json':{kind:'interactive'}};
const teacher=uid=>({uid,name:'T',firebase:{sign_in_provider:'google.com'}});
const student=(id,cls)=>({uid:'u_'+id,b3StudentRole:'student',b3StudentId:id,b3ClassId:cls});
function setup(){
  let clock=NOW;
  const db=makeDb(seed());
  const c={store:db.store,bucket:makeBucket(FILES),host:'https://apps.test',ownerEmail:'',stagingPassword:false,now:()=>clock};
  const run=(identity,body)=>labs.handle({...c,identity,body});
  return{db,run,tick:ms=>{clock+=ms}};
}
const save=(file,key,value,teacherUid='t1')=>({action:'iaSave',teacher:teacherUid,file,key,value:JSON.stringify(value)});

test('a boy saves his answer on his own copy and reads it back; nothing else is written',async()=>{
  const {db,run}=setup();
  const r=await run(student('s1','c1'),save('act1','q1',{answer:'Avraham'}));
  assert.equal(r.saved,true);
  assert.deepEqual(db.data.interactiveWork['b3-2026'].c1.t1.act1.s1.q1,{v:'{"answer":"Avraham"}',at:NOW});
  assert.deepEqual(await run(student('s1','c1'),{action:'iaLoad',teacher:'t1',file:'act1',key:'q1'}),{value:'{"answer":"Avraham"}'});
  assert.deepEqual(await run(student('s1','c1'),{action:'iaLoad',teacher:'t1',file:'act1',key:'nothing'}),{value:null});
  // Another boy of the same class never reads it: he only ever gets his own.
  assert.deepEqual(await run(student('s2','c1'),{action:'iaLoad',teacher:'t1',file:'act1',key:'q1'}),{value:null});
});

test('a boy can save only for an Interactive in the My files of a teacher of HIS class',async()=>{
  const {run}=setup();
  await assert.rejects(run(student('s1','c1'),save('act2','q1',1,'t2')),/not from your teacher/);    // t2 does not teach c1
  await assert.rejects(run(student('s1','c1'),save('act3','q1',1,'gone')),/not from your teacher/);  // teacher no longer active
  await assert.rejects(run(student('s1','c1'),save('missing','q1',1)),/not in your teacher/);         // no such file
  await assert.rejects(run(student('s1','c1'),save('board1','q1',1)),/not in your teacher/);          // a whiteboard, not an Interactive
  await assert.rejects(run(student('old','c1'),save('act1','q1',1)),/not in this class/);             // removed from the class
  await assert.rejects(run(student('s1','c1'),{...save('act1','q1',1),teacher:'t1/../t2'}),/valid activity/);
  await assert.rejects(run(student('s1','c1'),{...save('act1','q1',1),file:'a/b'}),/valid activity/);
  await assert.rejects(run(student('s1','c1'),{action:'iaLoad',teacher:'t2',file:'act2',key:'q1'}),/not from your teacher/);
  // A teacher does not save through here (his own tries are kept on his page until he closes the activity).
  await assert.rejects(run(teacher('t1'),save('act1','q1',1)),/Only a student/);
});

test('keys, sizes and the lab limits apply: one save every 2 seconds, 500 a day, 100 KB each',async()=>{
  const {db,run,tick}=setup();
  const boy=student('s1','c1');
  await assert.rejects(run(boy,save('act1','bad key',1)),/A key is/);
  await assert.rejects(run(boy,{...save('act1','q1',1),value:'not json{'}),/plain data/);
  await assert.rejects(run(boy,{...save('act1','q1',1),value:5}),/nothing to save/);
  assert.equal((await run(boy,save('act1','q1',1))).saved,true);
  const often=await run(boy,save('act1','q1',2));
  assert.equal(often.saved,false);assert.equal(often.reason,'often');assert.equal(often.paused,true);
  tick(2001);
  const big=await run(boy,save('act1','q1','x'.repeat(labs.SAVE_MAX_BYTES+10)));
  assert.equal(big.saved,false);assert.equal(big.reason,'size');
  const day=labs.nyDay(NOW),lid='ia_t1_act1';
  db.data.teacherLabs.limits[day][lid].s1={n:labs.SAVES_PER_DAY,last:0};
  const daily=await run(boy,save('act1','q1',3));
  assert.equal(daily.saved,false);assert.equal(daily.reason,'daily');
  assert.ok(db.data.teacherLabs.limitHits[day][lid].n>=3,'the teacher can see saves were paused');
  assert.equal(db.data.interactiveWork['b3-2026'].c1.t1.act1.s1.q1.v,'1','a refused save changes nothing');
});

test('only the activity’s teacher sees the answers, with names, only for his own classes',async()=>{
  const {run,tick}=setup();
  await run(student('s1','c1'),save('act1','q1','A'));tick(2500);
  await run(student('s2','c1'),save('act1','q1','B'));
  const r=await run(teacher('t1'),{action:'iaWork',file:'act1'});
  assert.deepEqual(r.work.map(w=>[w.className,w.name,w.key,w.value]).sort(),[['Alef','Dovid Stein','q1','"B"'],['Alef','Moshe Gold','q1','"A"']]);
  await assert.rejects(run(teacher('t2'),{action:'iaWork',file:'act1'}),/not in your My files/);  // not his activity
  await assert.rejects(run(student('s1','c1'),{action:'iaWork',file:'act1'}),/Only the activity/);
  await assert.rejects(run(teacher('gone'),{action:'iaWork',file:'act3'}),/Teacher sign-in/);
  await assert.rejects(run(teacher('t1'),{action:'iaWork',file:'../x'}),/valid activity/);
});

test('the database rules give browsers no access to interactiveWork (default deny at the root), in all three rules files',()=>{
  for(const f of ['firebase-rules.json','firebase-rules.hardened.json','staging/database.rules.json']){
    const rules=JSON.parse(read(f)).rules;
    assert.equal(rules['.read'],false,f+': root read is denied');
    assert.equal(rules['.write'],false,f+': root write is denied');
    assert.equal(rules.interactiveWork,undefined,f+': no rule opens interactiveWork');
    assert.ok(!Object.keys(rules).some(k=>k.startsWith('$')),f+': no wildcard at the root could open it');
  }
});

test('the live and staging copies of the function code are the same',()=>{
  assert.equal(read('backend/functions-staging/teacher-labs-core.cjs'),read('backend/functions/teacher-labs-core.cjs'));
});
