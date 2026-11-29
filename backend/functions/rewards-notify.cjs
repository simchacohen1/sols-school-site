'use strict';
// Tells a teacher about new Prize Store purchases.
//
// When a boy buys a prize, the purchase is added to a small index
// (studentRewards/pendingPurchases/<purchaseId>). The teacher's badge and
// pop-up read only that index, so checking for new purchases is cheap. Entries
// are never trusted: each one is checked against the real purchase and removed
// once it is no longer "pending", so the index heals itself.
//
// Email: the on/off switch is stored per teacher (teacherPrefs). Messages are
// only queued (purchaseEmailQueue) when settings/purchaseEmailEnabled is true,
// which stays off until a sending provider is connected. Nothing here sends mail.
const crypto=require('node:crypto');
const SR='studentRewards';
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const prefKey=email=>crypto.createHash('sha256').update(String(email||'').trim().toLowerCase()).digest('hex').slice(0,32);

async function indexPurchase(store,{purchaseId,studentId,rewardId,createdBy,at}){
 if(!key(purchaseId)||!key(studentId))return;
 await store.update({[SR+'/pendingPurchases/'+purchaseId]:{studentId,rewardId:String(rewardId||''),createdBy:createdBy?String(createdBy).toLowerCase():null,at:at||Date.now()}});
}

// Pending purchases this teacher must act on. `visible(reward)` says whether the
// prize is this teacher's; `inScope(studentId)` whether the boy is in his classes.
async function pendingFor(store,{visible,inScope,limit=20}){
 const index=await store.get(SR+'/pendingPurchases')||{};
 const items=[],drop={};
 for(const [purchaseId,row] of Object.entries(index)){
  if(!key(purchaseId)||!row||!key(String(row.studentId||''))){drop[SR+'/pendingPurchases/'+purchaseId]=null;continue;}
  const rec=await store.get(SR+'/redemptionsByStudent/'+row.studentId+'/'+purchaseId);
  if(!rec||String(rec.status||'pending')!=='pending'){drop[SR+'/pendingPurchases/'+purchaseId]=null;continue;}
  if(!inScope(row.studentId))continue;
  const reward=await store.get(SR+'/rewards/'+rec.rewardId);
  if(!reward||!visible(reward))continue;
  const student=await store.get(SR+'/students/'+row.studentId+'/name');
  items.push({id:purchaseId,studentId:row.studentId,studentName:String(student||''),rewardName:String(reward.name||'Prize'),cost:Number(rec.cost)||0,at:Number(row.at)||Date.parse(rec.requestedAt)||0});
 }
 if(Object.keys(drop).length)await store.update(drop).catch(()=>{});
 items.sort((a,b)=>b.at-a.at);
 return {count:items.length,items:items.slice(0,limit)};
}

async function getPrefs(store,email){
 const p=await store.get(SR+'/teacherPrefs/'+prefKey(email));
 return {emailOnPurchase:!(p&&p.emailOnPurchase===false)};
}
async function setPrefs(store,email,prefs){
 await store.update({[SR+'/teacherPrefs/'+prefKey(email)]:{email:String(email||'').toLowerCase(),emailOnPurchase:prefs&&prefs.emailOnPurchase!==false}});
 return getPrefs(store,email);
}

// Queue (never send) an email for the prize's creator, if his switch is on and email is enabled site-wide.
async function queueEmail(store,{reward,student,purchaseId,cost,now}){
 const to=reward&&reward.createdBy;if(!to||!key(purchaseId))return false;
 if(await store.get(SR+'/settings/purchaseEmailEnabled')!==true)return false;
 if(!(await getPrefs(store,to)).emailOnPurchase)return false;
 const name=String(student&&student.name||'A student'),prize=String(reward.name||'a prize');
 await store.update({[SR+'/purchaseEmailQueue/'+purchaseId]:{to:String(to).toLowerCase(),subject:`${name} bought ${prize}`,text:`${name} bought "${prize}" for ${Number(cost)||0} points. Open the Prize Store to approve or decline.`,createdAt:now,status:'queued'}});
 return true;
}

module.exports={indexPurchase,pendingFor,getPrefs,setPrefs,queueEmail,prefKey};
