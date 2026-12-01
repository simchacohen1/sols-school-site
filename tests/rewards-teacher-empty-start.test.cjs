const test=require('node:test'),assert=require('node:assert/strict');
const {rewardsTeacher}=require('../backend/functions/rewards-teacher-core.cjs');

// The real database can start a transaction from a value it has not received yet (null) and only retries if the
// function returns a value. A function that returns "nothing to do" (undefined) for that null aborts for good.
// Live bug: the teacher's "Given" step (collect) and approving a point request failed as "already handled".
function db(tree){
 const parts=p=>p.split('/').filter(Boolean);
 const get=async p=>{const v=parts(p).reduce((o,k)=>o?.[k],tree);return v===undefined?null:structuredClone(v)};
 const set=(p,v)=>{const k=parts(p),last=k.pop();let o=tree;for(const x of k)o=o[x]??=({});if(v===null)delete o[last];else o[last]=structuredClone(v)};
 const seen=new Set();
 return {tree,get,update:async u=>{for(const [p,v] of Object.entries(u))set(p,v)},
  tx:async(p,f)=>{
   let cur=seen.has(p)?await get(p):null;let v=f(cur);
   if(v===undefined)return {committed:false,snapshot:{val:()=>cur}};
   if(!seen.has(p)){seen.add(p);const real=await get(p);if(JSON.stringify(real)!==JSON.stringify(cur)){cur=real;v=f(cur);if(v===undefined)return {committed:false,snapshot:{val:()=>cur}}}}
   set(p,v);return {committed:true,snapshot:{val:()=>v}};
  }};
}
const google=(uid,email)=>({uid,email,email_verified:true,firebase:{sign_in_provider:'google.com'}});
const T=google('t1','teacher@school.test');
function seed(){return db({
 b3Games:{workspaces:{'b3-2026':{
  teachers:{t1:{active:true,classIds:{sc:true}}},
  classes:{sc:{name:'SC',active:true,toolGrants:{'student-rewards':true},members:{moshe:{name:'Moshe',active:true}}}}
 }}},
 studentRewards:{students:{},categories:{c1:{name:'Behavior',active:true}},pointRequests:{}}
});}
const call=(d,body)=>rewardsTeacher(d,T,body,Date.parse('2026-10-02T15:00:00Z'));

test('Given (collect), approve and decline work when the database first shows the status as empty',async()=>{
 const d=seed();const {root}=await call(d,{action:'load'});const a=Object.keys(root.students)[0];
 d.tree.studentRewards.rewards={mine:{id:'mine',name:'Pencil',cost:30,ownerClassId:'b3_sc'}};d.tree.studentRewards.students[a].rewardBalance=0;
 d.tree.studentRewards.redemptionsByStudent={[a]:{k1:{rewardId:'mine',cost:30,status:'pending',requestedAt:'2026-10-02T10:00:00Z'},k2:{rewardId:'mine',cost:30,status:'pending'},k3:{rewardId:'mine',cost:30,status:'ready'}}};
 // k3 is collected first, before anything has touched its status, so the database starts from empty.
 assert.equal((await call(d,{action:'review',studentId:a,key:'k3',decision:'collect'})).status,'collected');
 assert.equal((await call(d,{action:'review',studentId:a,key:'k1',decision:'approve'})).status,'ready');
 assert.equal((await call(d,{action:'review',studentId:a,key:'k1',decision:'collect'})).status,'collected');
 assert.equal(d.tree.studentRewards.redemptionsByStudent[a].k1.status,'collected');
 await call(d,{action:'review',studentId:a,key:'k2',decision:'decline'});assert.equal(d.tree.studentRewards.students[a].rewardBalance,30);
 await assert.rejects(call(d,{action:'review',studentId:a,key:'k1',decision:'collect'}),{code:409});
});
test('approving a point request works when the database first shows it as empty',async()=>{
 const d=seed();const {root}=await call(d,{action:'load'});const a=Object.keys(root.students)[0];
 d.tree.studentRewards.pointRequests.r1={rewardStudentId:a,amount:5,status:'pending',practiceStudentId:'moshe',eventId:'ev1',source:'chazara'};
 const ok=await call(d,{action:'approve',requestId:'r1'});assert.equal(ok.status,'approved');
 assert.equal(d.tree.studentRewards.students[a].rewardBalance,5);
 await assert.rejects(call(d,{action:'approve',requestId:'r1'}),{code:409});
});
