'use strict';
const balanceCore=require('./rewards-balance-core.cjs');
// Lets a student cancel his own Prize Store request while it is still pending.
// The status is claimed with a transaction first so a cancel can never race a
// teacher's approve/decline into a double refund.
const SR='studentRewards';
const fail=(code,message)=>{throw Object.assign(new Error(message),{code})};
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);

// A database transaction can start from a value it has not received yet (shown as null). Treating that as
// "nothing there" made every cancel fail with "That request no longer exists." even though the request was
// there. So read the value first; if the server has one but the transaction saw null, return null so the
// database retries with the real value instead of giving up.
async function safeTx(store,path,fn){
 const known=await store.get(path);
 return store.tx(path,cur=>cur===null&&known!==null&&known!==undefined?null:fn(cur));
}

async function cancelRedemption(store,studentId,requestId,nowMs=Date.now()){
 if(!key(studentId))fail(403,'Student sign-in required.');
 if(!key(requestId))fail(400,'Choose a request to cancel.');
 const path=`${SR}/redemptionsByStudent/${studentId}/${requestId}`;
 const now=new Date(nowMs).toISOString();
 let found=false,status='';
 const claim=await safeTx(store,path,current=>{
  if(!current)return;
  found=true;status=String(current.status||'pending');
  if(status!=='pending')return;
  return {...current,status:'canceled',canceledAt:now,reviewedAt:now,reviewedBy:'student'};
 });
 if(!claim?.committed){
  if(!found)fail(404,'That request no longer exists.');
  fail(409,status==='canceled'?'That request was already canceled.':'Your teacher already handled that request, so it can no longer be canceled.');
 }
 const item=claim.snapshot.val()||{},cost=Math.max(0,Number(item.cost||0));
 let balance=0;
 if(cost){
  try{
   const r=await balanceCore.changeWith({get:()=>store.get(`${SR}/students/${studentId}/rewardBalance`),tx:fn=>store.tx(`${SR}/students/${studentId}/rewardBalance`,fn)},cost);
   if(!r?.committed)throw new Error('Could not return the points.');
   balance=Number(r?.snapshot?.val?.()??0);
  }catch(err){
   // Never leave a canceled request with no refund: put it back to pending so it can be retried.
   await safeTx(store,path,cur=>cur&&cur.status==='canceled'?{...cur,status:'pending',canceledAt:null,reviewedAt:null,reviewedBy:null}:undefined).catch(()=>{});
   throw err;
  }
 }
 // Give back the reserved stock and clear the cooldown this purchase started.
 const rewardPath=`${SR}/rewards/${item.rewardId}`;
 const reward=item.rewardId&&key(String(item.rewardId))?await store.get(rewardPath):null;
 if(reward){
  const reservedStock=item.quantityReserved===true||(item.quantityReserved===undefined&&Number.isFinite(Number(reward.quantity))&&Number(reward.quantity)>=0);
  if(reservedStock)await store.tx(`${rewardPath}/quantity`,cur=>{const n=Number(cur);return Number.isFinite(n)&&n>=0?n+1:undefined});
  const t=v=>typeof v==='number'?v:(Date.parse(v||'')||Number(v)||0);
  const requestMs=t(item.requestedAt),lastMs=t(reward.lastRedeemedAt);
  if(requestMs&&lastMs&&Math.abs(requestMs-lastMs)<5000)await store.update({[`${rewardPath}/lastRedeemedAt`]:null,[`${rewardPath}/cooldownUntil`]:null});
 }
 return {ok:true,status:'canceled',refunded:cost,balance};
}
module.exports={cancelRedemption};
