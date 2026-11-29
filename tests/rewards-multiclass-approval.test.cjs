const test=require('node:test'),assert=require('node:assert/strict');
const {rewardsTeacher}=require('../backend/functions/rewards-teacher-core.cjs');
const store=require('../backend/functions/rewards-store.cjs');
const notify=require('../backend/functions/rewards-notify.cjs');

function db(tree){
 const parts=p=>p.split('/').filter(Boolean);
 const get=async p=>{const v=parts(p).reduce((o,k)=>o?.[k],tree);return v===undefined?null:structuredClone(v)};
 const set=(p,v)=>{const k=parts(p),last=k.pop();let o=tree;for(const x of k)o=o[x]??={};if(v===null)delete o[last];else o[last]=structuredClone(v)};
 return {tree,get,update:async u=>{for(const [p,v] of Object.entries(u))set(p,v)},tx:async(p,f)=>{const v=f(await get(p));if(v!==undefined)set(p,v);return {committed:v!==undefined,snapshot:{val:()=>v}}}};
}
const google=(uid,email)=>({uid,email,email_verified:true,firebase:{sign_in_provider:'google.com'}});
const T=google('t1','teacher@school.test'),T2=google('t2','second@school.test');
const grants={'student-rewards':true};
function seed(){return db({
 b3Games:{workspaces:{'b3-2026':{
  teachers:{t1:{active:true,classIds:{sc:true,sd:true}},t2:{active:true,classIds:{sc:true}}},
  classes:{sc:{name:'SC',active:true,toolGrants:grants,members:{moshe:{name:'Moshe',active:true}}},
           sd:{name:'SD',active:true,toolGrants:grants,members:{dovid:{name:'Dovid',active:true}}}}
 }}},
 studentRewards:{}
});}
const call=(d,who,body)=>rewardsTeacher(d,who,body,Date.parse('2026-11-02T15:00:00Z'));
const prize=(extra={})=>({id:'p1',name:'Pencil',cost:30,quantity:-1,...extra});

test('a prize opened to two classes shows in both, with default of the current class',async()=>{
 const d=seed();await call(d,T,{action:'load'});
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/p1':prize()}});
 let r=d.tree.studentRewards.rewards.p1;assert.deepEqual(r.ownerClassIds,{b3_sc:true});assert.equal(r.ownerClassId,'b3_sc');assert.equal(r.createdBy,'teacher@school.test');
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/p1':prize({ownerClassIds:{b3_sc:true,b3_sd:true,b3_other:true}})}});
 r=d.tree.studentRewards.rewards.p1;assert.deepEqual(r.ownerClassIds,{b3_sc:true,b3_sd:true}); // a class that is not his is dropped
 const root={classes:{b3_sc:{b3ClassId:'sc'},b3_sd:{b3ClassId:'sd'}},settings:{}};
 assert.equal(store.itemInStore(root,'b3_sc',r),true);assert.equal(store.itemInStore(root,'b3_sd',r),true);
 assert.equal(store.itemInStore(root,'b3_sd',{ownerClassId:'b3_sc'}),false); // old single-class prize still works as before
 assert.equal(store.itemInStore(root,'b3_sc',{ownerClassId:'b3_sc'}),true);
 const {root:loaded}=await call(d,T,{action:'load'});assert.ok(loaded.rewards.p1)});

test('another teacher cannot see or change a prize he did not create, even in a shared class',async()=>{
 const d=seed();await call(d,T,{action:'load'});
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/p1':prize()}});
 const {root}=await call(d,T2,{action:'load'});assert.equal(root.rewards.p1,undefined);
 await assert.rejects(call(d,T2,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/p1':prize({name:'Hack'})}}),{code:403})});

test('decline returns the points and keeps a short reason the boy can see',async()=>{
 const d=seed();const {root}=await call(d,T,{action:'load'});const a=Object.keys(root.students)[0];
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/p1':prize()}});
 d.tree.studentRewards.students[a].rewardBalance=0;
 d.tree.studentRewards.redemptionsByStudent={[a]:{k1:{rewardId:'p1',cost:30,status:'pending'}}};
 await call(d,T,{action:'review',studentId:a,key:'k1',decision:'decline',reason:'  Not this week  '});
 assert.equal(d.tree.studentRewards.students[a].rewardBalance,30);
 const k=d.tree.studentRewards.redemptionsByStudent[a].k1;assert.equal(k.status,'declined');assert.equal(k.declineReason,'Not this week')});

test('new purchases appear in the teacher pending list and leave it once handled',async()=>{
 const d=seed();const {root}=await call(d,T,{action:'load'});const a=Object.keys(root.students)[0];
 await call(d,T,{action:'storeWrite',classId:'b3_sc',updates:{'studentRewards/rewards/p1':prize()}});
 d.tree.studentRewards.redemptionsByStudent={[a]:{k1:{rewardId:'p1',cost:30,status:'pending',requestedAt:'2026-11-02T10:00:00Z'}}};
 await notify.indexPurchase(d,{purchaseId:'k1',studentId:a,rewardId:'p1',createdBy:'teacher@school.test',at:1000});
 let p=await call(d,T,{action:'pending'});assert.equal(p.count,1);assert.equal(p.items[0].rewardName,'Pencil');
 assert.equal((await call(d,T2,{action:'pending'})).count,0); // not his prize
 await call(d,T,{action:'review',studentId:a,key:'k1',decision:'approve'});
 p=await call(d,T,{action:'pending'});assert.equal(p.count,0);assert.equal(d.tree.studentRewards.pendingPurchases.k1,undefined)});

test('email switch defaults on, can be turned off, and mail is only queued when enabled site-wide',async()=>{
 const d=seed();await call(d,T,{action:'load'});
 assert.equal((await call(d,T,{action:'getPrefs'})).emailOnPurchase,true);
 assert.equal((await call(d,T,{action:'setPrefs',emailOnPurchase:false})).emailOnPurchase,false);
 assert.equal((await call(d,T2,{action:'getPrefs'})).emailOnPurchase,true);
 const reward={name:'Pencil',createdBy:'teacher@school.test'};
 assert.equal(await notify.queueEmail(d,{reward,student:{name:'Moshe'},purchaseId:'k1',cost:30,now:'x'}),false); // not enabled
 d.tree.studentRewards.settings={purchaseEmailEnabled:true};
 assert.equal(await notify.queueEmail(d,{reward,student:{name:'Moshe'},purchaseId:'k1',cost:30,now:'x'}),false); // his switch is off
 await call(d,T,{action:'setPrefs',emailOnPurchase:true});
 assert.equal(await notify.queueEmail(d,{reward,student:{name:'Moshe'},purchaseId:'k1',cost:30,now:'x'}),true);
 assert.equal(d.tree.studentRewards.purchaseEmailQueue.k1.to,'teacher@school.test')});
