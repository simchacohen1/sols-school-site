const test=require('node:test'),assert=require('node:assert/strict');
const {rewardsTeacher}=require('../backend/functions/rewards-teacher-core.cjs');

function db(tree){
 const parts=p=>p.split('/').filter(Boolean);
 const get=async p=>{const v=parts(p).reduce((o,k)=>o?.[k],tree);return v===undefined?null:structuredClone(v)};
 const set=(p,v)=>{const k=parts(p),last=k.pop();let o=tree;for(const x of k)o=o[x]??=( {} );if(v===null)delete o[last];else o[last]=structuredClone(v)};
 return {tree,get,update:async u=>{for(const [p,v] of Object.entries(u))set(p,v)},tx:async(p,f)=>{const v=f(await get(p));if(v!==undefined)set(p,v);return {committed:v!==undefined,snapshot:{val:()=>v}}}};
}
const google=(uid,email)=>({uid,email,email_verified:true,firebase:{sign_in_provider:'google.com'}});
const T=google('t1','teacher@school.test'),OTHER=google('t2','other@school.test');
function seed(){return db({
 b3Games:{workspaces:{'b3-2026':{
  teachers:{t1:{active:true,classIds:{sc:true}},t2:{active:true,classIds:{wt:true}}},
  classes:{sc:{name:'SC',active:true,toolGrants:{'student-rewards':true},members:{moshe:{name:'Moshe',active:true},yoi:{name:'Yoi',active:true},gone:{name:'Gone',active:false}}},
           wt:{name:'WT',active:true,members:{levi:{name:'Levi',active:true}}}}
 }}},
 studentRewards:{students:{old_levi:{id:'old_levi',name:'Levi',b3StudentId:'levi',rewardBalance:40,active:true}},categories:{c1:{name:'Behavior',active:true}},
  pointRequests:{r1:{rewardStudentId:'PLACEHOLDER',amount:5,status:'pending',practiceStudentId:'moshe',eventId:'ev1',source:'chazara'},r2:{rewardStudentId:'old_levi',amount:5,status:'pending'}}}
});}
const call=(d,who,body)=>rewardsTeacher(d,who,body,Date.parse('2026-10-02T15:00:00Z'));

test('a teacher sees only their own Student Rewards class, created from Teacher Center',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});
 assert.deepEqual(Object.keys(root.classes),['b3_sc']);assert.equal(Object.keys(root.students).length,2);
 assert.ok(Object.values(root.students).every(s=>['moshe','yoi'].includes(s.b3StudentId)));assert.equal(root.students.old_levi,undefined);assert.equal(root.pointRequests.r2,undefined)});
test('classes without Student Rewards turned on are refused',async()=>{const d=seed();await assert.rejects(call(d,OTHER,{action:'load'}),{code:403})});
test('non-Google or unverified accounts are refused',async()=>{const d=seed();await assert.rejects(call(d,{...T,firebase:{sign_in_provider:'custom'}},{action:'load'}),{code:403})});
test('saving daily points records the day and adds only the change to the balance',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});const [a,b]=Object.keys(root.students);
 await call(d,T,{action:'saveDaily',classId:'b3_sc',date:'2026-10-02',rows:[{studentId:a,ratings:{Behavior:'Excellent',Davening:'Good'},award:999},{studentId:b,absent:true}]});
 assert.equal(d.tree.studentRewards.students[a].rewardBalance,7);
 assert.deepEqual(d.tree.studentRewards.dailyAwards[a].b3_sc['2026-10-02'].byCategory,{Behavior:{category:'Behavior',rating:'Excellent',points:4},Davening:{category:'Davening',rating:'Good',points:3}});
 assert.equal(d.tree.studentRewards.dailyAwards[b].b3_sc['2026-10-02'].points,0);assert.equal(d.tree.studentRewards.dailyRatings[a].b3_sc['2026-10-02'].Behavior.points,110);assert.equal(d.tree.studentRewards.dailyAttendance[b].b3_sc['2026-10-02'].status,'absent');
 await call(d,T,{action:'saveDaily',classId:'b3_sc',date:'2026-10-02',rows:[{studentId:a,ratings:{Behavior:'Fair',Davening:'Good'}}]});
 assert.equal(d.tree.studentRewards.students[a].rewardBalance,5)});
test('a teacher cannot award points outside their class or with bad values',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});const a=Object.keys(root.students)[0];
 await assert.rejects(call(d,T,{action:'adjust',classId:'b3_sc',studentId:'old_levi',amount:5}),{code:403});
 await assert.rejects(call(d,T,{action:'adjust',classId:'b3_wt',studentId:a,amount:5}),{code:403});
 await assert.rejects(call(d,T,{action:'adjust',classId:'b3_sc',studentId:a,amount:5000}),{code:400});
 await assert.rejects(call(d,T,{action:'saveDaily',classId:'b3_sc',date:'2026-10-02',rows:[{studentId:a,ratings:{Behavior:'Amazing'}}]}),{code:400})});
test('point adjustments never take a balance below zero and are recorded',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});const a=Object.keys(root.students)[0];
 const r=await call(d,T,{action:'adjust',classId:'b3_sc',studentId:a,amount:-7,reason:'Test'});assert.equal(r.applied,0);
 await call(d,T,{action:'adjust',classId:'b3_sc',studentId:a,amount:12});assert.equal(d.tree.studentRewards.students[a].rewardBalance,12);
 assert.equal(Object.values(d.tree.studentRewards.pointAdjustments).length,2)});
test('a teacher approves activity points only for their own students, once',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});
 const moshe=Object.values(root.students).find(s=>s.b3StudentId==='moshe').id;d.tree.studentRewards.pointRequests.r1.rewardStudentId=moshe;
 const ok=await call(d,T,{action:'approve',requestId:'r1'});assert.equal(ok.status,'approved');assert.equal(d.tree.studentRewards.students[moshe].rewardBalance,5);
 assert.equal(d.tree.posukPractice.chazara.events.moshe.ev1.pointRequestStatus,'approved');
 await assert.rejects(call(d,T,{action:'approve',requestId:'r1'}),{code:409});await assert.rejects(call(d,T,{action:'approve',requestId:'r2'}),{code:403})});
test('comments are saved for the teacher’s own students',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});const a=Object.keys(root.students)[0];
 await call(d,T,{action:'comment',classId:'b3_sc',studentId:a,body:'Great job',visibleToStudent:true});assert.equal(Object.values(d.tree.studentRewards.commentsByStudent[a])[0].body,'Great job')});
test('existing rewards accounts are reused instead of duplicated',async()=>{const d=seed();d.tree.b3Games.workspaces['b3-2026'].classes.wt.toolGrants={'student-rewards':true};
 const {root}=await call(d,OTHER,{action:'load'});assert.deepEqual(Object.keys(root.students),['old_levi']);assert.equal(root.students.old_levi.rewardBalance,40)});

const store=require('../backend/functions/rewards-store.cjs');
test('class stores: Teacher Center classes use their own items; ET/WT keep the shared store',()=>{
 const root={classes:{b3_sc:{b3ClassId:'sc'},b3_et:{b3ClassId:'et'},old:{}},settings:{rewardStoreEnabled:true,classStoreEnabled:{b3_sc:false}}};
 assert.equal(store.isTeacherStore(root,'b3_sc'),true);assert.equal(store.isTeacherStore(root,'b3_et'),false);assert.equal(store.isTeacherStore(root,'old'),false);
 assert.equal(store.itemInStore(root,'b3_sc',{ownerClassId:'b3_sc'}),true);assert.equal(store.itemInStore(root,'b3_sc',{}),false);assert.equal(store.itemInStore(root,'b3_et',{ownerClassId:'b3_sc'}),false);assert.equal(store.itemInStore(root,'b3_et',{}),true);
 assert.equal(store.storeOpenFor(root,'b3_sc'),false);assert.equal(store.storeOpenFor(root,'b3_et'),true)});
test('a teacher creates, edits and closes items only in their own class store',async()=>{const d=seed();await call(d,T,{action:'load'});
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/r-new':{name:'Sticker',cost:20,quantity:-1,available:true}}});
 assert.equal(d.tree.studentRewards.rewards['r-new'].ownerClassId,'b3_sc');assert.equal(d.tree.studentRewards.rewards['r-new'].cost,20);
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/r-new/available':false}});assert.equal(d.tree.studentRewards.rewards['r-new'].available,false);
 d.tree.studentRewards.rewards.global={id:'global',name:'Owner prize',cost:5};
 await assert.rejects(call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/global/available':false}}),{code:403});
 await assert.rejects(call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/students/x/rewardBalance':999}}),{code:403});
 await assert.rejects(call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/settings/rewardStoreEnabled':true}}),{code:403});
 const {root}=await call(d,T,{action:'load'});assert.deepEqual(Object.keys(root.rewards),['r-new'])});
test('a teacher adds a class reward with availability in one save and opens their own store',async()=>{const d=seed();await call(d,T,{action:'load'});
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/classRewardCatalog/cr1':{name:'Extra recess',costPerStudent:50,available:true},'studentRewards/settings/classRewardAvailability/cr1':true}});
 assert.equal(d.tree.studentRewards.classRewardCatalog.cr1.ownerClassId,'b3_sc');assert.equal(d.tree.studentRewards.settings.classRewardAvailability.cr1,true);
 await call(d,T,{action:'setStore',classId:'b3_sc',open:true});assert.equal(d.tree.studentRewards.settings.classStoreEnabled.b3_sc,true);
 await assert.rejects(call(d,T,{action:'setStore',classId:'b3_wt',open:true}),{code:403})});
test('a teacher approves and declines purchases from their own store, refunding on decline',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});const a=Object.keys(root.students)[0];
 (d.tree.studentRewards.rewards??={}).mine={id:'mine',name:'Pencil',cost:30,ownerClassId:'b3_sc'};d.tree.studentRewards.students[a].rewardBalance=0;
 d.tree.studentRewards.redemptionsByStudent={[a]:{k1:{rewardId:'mine',cost:30,status:'pending',requestedAt:'2026-10-02T10:00:00Z'},k2:{rewardId:'mine',cost:30,status:'pending'}}};
 assert.equal((await call(d,T,{action:'review',studentId:a,key:'k1',decision:'approve'})).status,'ready');
 assert.equal((await call(d,T,{action:'review',studentId:a,key:'k1',decision:'collect'})).status,'collected');
 await call(d,T,{action:'review',studentId:a,key:'k2',decision:'decline'});assert.equal(d.tree.studentRewards.students[a].rewardBalance,30);
 await assert.rejects(call(d,T,{action:'review',studentId:a,key:'k2',decision:'decline'}),{code:409})});

test('Nigri name matches are saved per class, by student id, and only for the teacher’s own class and students',async()=>{const d=seed();const {root}=await call(d,T,{action:'load'});const [a,b]=Object.keys(root.students);
 await call(d,T,{action:'saveNigriMatch',classId:'b3_sc',key:'arye_leib_wolf_yisroel',studentId:a,nigriName:'Wolf Yisroel Arye Leib'});
 assert.equal((await call(d,T,{action:'getNigriMatches',classId:'b3_sc'})).matches.arye_leib_wolf_yisroel.studentId,a);
 await assert.rejects(call(d,T,{action:'saveNigriMatch',classId:'b3_sc',key:'x',studentId:'old_levi'}),{code:403});
 await assert.rejects(call(d,T,{action:'saveNigriMatch',classId:'b3_wt',key:'x',studentId:a}),{code:403});
 await assert.rejects(call(d,T,{action:'saveNigriMatch',classId:'b3_sc',key:'../bad',studentId:a}),{code:400});
 await assert.rejects(call(d,OTHER,{action:'getNigriMatches',classId:'b3_sc'}),{code:403});
 await call(d,T,{action:'removeNigriMatch',classId:'b3_sc',key:'arye_leib_wolf_yisroel'});
 assert.deepEqual((await call(d,T,{action:'getNigriMatches',classId:'b3_sc'})).matches,{})});
test('a teacher can add a new student to their own class from the Match names box',async()=>{const d=seed();
 const r=await call(d,T,{action:'addNigriStudent',classId:'b3_sc',name:'  Wolf   Leib '});
 assert.equal(d.tree.studentRewards.students[r.studentId].name,'Wolf Leib');assert.equal(d.tree.studentRewards.enrollments.b3_sc[r.studentId],true);
 const {root}=await call(d,T,{action:'load'});assert.ok(root.students[r.studentId]);
 await assert.rejects(call(d,T,{action:'addNigriStudent',classId:'b3_wt',name:'X'}),{code:403});
 await assert.rejects(call(d,T,{action:'addNigriStudent',classId:'b3_sc',name:' '}),{code:400})});
