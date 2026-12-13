'use strict';
const balanceCore=require('./rewards-balance-core.cjs');
const rewardsStore=require('./rewards-store.cjs');
const notify=require('./rewards-notify.cjs');
// Student Rewards for every teacher: a signed-in teacher can award points,
// save daily points, comment, and approve activity points for students in
// their own classes (classes with the Student Rewards tool turned on).
// All reads and writes go through here, so the database rules can stay
// owner-only for the studentRewards tree.
const crypto=require('node:crypto');
const SR='studentRewards',WS='b3-2026',ADMIN_EMAIL='simcha5770@gmail.com';
// A database transaction can start from a value it has not received yet (shown as null). Code that answers
// "nothing to do" for that null made good requests fail ("already handled"). So read the value first; if the
// server has one but the transaction saw null, return null so the database retries with the real value.
async function safeTx(store,path,fn){
 const known=await store.get(path);
 return store.tx(path,cur=>cur===null&&known!==null&&known!==undefined?null:fn(cur));
}
const PROGRESS={Excellent:110,Good:100,Fair:80,'Needs Improvement':50,Average:80,Poor:50};
// Daily Points earned per category from its rating (matches student-rewards/common.js).
const RATING_POINTS={Excellent:4,Good:3,Fair:2,'Needs Improvement':1,Average:2,Poor:1};
const fail=(code,message)=>{throw Object.assign(new Error(message),{code})};
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const sha=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
const initials=n=>String(n||'?').trim().split(/\s+/).map(w=>w[0]||'').slice(0,2).join('').toUpperCase()||'?';
const categoryKey=n=>String(n||'category').replace(/[^A-Za-z0-9_-]+/g,'_').replace(/^_+|_+$/g,'')||'category';
const matchKey=k=>typeof k==="string"&&/^[\p{L}\p{N}_-]{1,160}$/u.test(k);
const pick=(obj,ids)=>Object.fromEntries(ids.filter(id=>obj&&obj[id]!==undefined).map(id=>[id,obj[id]]));

async function teacherAccess(store,identity){
 const stagingPassword=process.env.B3_STAGING_DEPLOYMENT==='true'&&identity?.b3StagingAccount===true&&identity.firebase?.sign_in_provider==='password';
 if(!identity?.uid||identity.email_verified!==true||(identity.firebase?.sign_in_provider!=='google.com'&&!stagingPassword))fail(403,'Verified Google teacher sign-in required.');
 const email=String(identity.email||'').toLowerCase();
 const admin=await store.get('b3Games/admins/'+identity.uid);
 const owner=email===ADMIN_EMAIL||Boolean(admin&&admin.active!==false);
 const classes=await store.get('b3Games/workspaces/'+WS+'/classes')||{};
 const granted=id=>classes[id]&&classes[id].active!==false&&classes[id].toolGrants?.['student-rewards']===true;
 let ids;
 if(owner)ids=Object.keys(classes).filter(granted);
 else{
  const row=await store.get('b3Games/workspaces/'+WS+'/teachers/'+identity.uid);
  if(!row||row.active===false)fail(403,'Your teacher account is not active.');
  ids=Object.keys(row.classIds||{}).filter(id=>id!=='*'&&row.classIds[id]===true&&granted(id));
 }
 if(!ids.length)fail(403,'Student Rewards is not turned on for your classes.');
 return {email,owner,workspaceClasses:Object.fromEntries(ids.map(id=>[id,classes[id]]))};
}

// Make sure each teacher class has a rewards class, and every active class
// member has a rewards account enrolled in it (same ids the student login uses).
async function syncClasses(store,access){
 const rewardStudents=await store.get(SR+'/students')||{};
 const byB3={};for(const [rid,row] of Object.entries(rewardStudents))if(row?.b3StudentId&&row.active!==false)(byB3[row.b3StudentId]??=[]).push(rid);
 const updates={},rewardClassIds=[];
 for(const [cid,cls] of Object.entries(access.workspaceClasses)){
  const rcid='b3_'+cid;rewardClassIds.push(rcid);
  if(!await store.get(SR+'/classes/'+rcid))updates[SR+'/classes/'+rcid]={id:rcid,name:cls.name||cid,active:true,b3ClassId:cid};
  const enrolled=await store.get(SR+'/enrollments/'+rcid)||{};
  for(const [sid,m] of Object.entries(cls.members||{})){
   if(!key(sid)||m?.active===false)continue;
   let rid=(byB3[sid]||[])[0];
   if(!rid){
    rid='b3_'+sha(sid).slice(0,28);
    if(!rewardStudents[rid]){const name=String(m?.name||sid);updates[SR+'/students/'+rid]={id:rid,b3StudentId:sid,name,initials:initials(name),classId:rcid,rewardBalance:0,active:true};rewardStudents[rid]=updates[SR+'/students/'+rid];}
    byB3[sid]=[rid];
   }
   if(enrolled[rid]!==true)updates[SR+'/enrollments/'+rcid+'/'+rid]=true;
  }
 }
 if(Object.keys(updates).length)await store.update(updates);
 return rewardClassIds;
}

async function scopeFor(store,access){
 const rewardClassIds=await syncClasses(store,access);
 const enrollments=pick(await store.get(SR+'/enrollments')||{},rewardClassIds);
 const studentIds=[...new Set(Object.values(enrollments).flatMap(e=>Object.keys(e||{}).filter(id=>e[id]===true)))];
 return {rewardClassIds,enrollments,studentIds};
}
function requireClass(scope,classId){if(!scope.rewardClassIds.includes(classId))fail(403,'This class is not one of your Student Rewards classes.');}
function requireStudent(scope,classId,studentId){requireClass(scope,classId);if(scope.enrollments[classId]?.[studentId]!==true)fail(403,'This student is not in your class.');}

// A prize belongs to the teacher who made it; it can be opened to several of that teacher's classes.
const mine=(scope,email,r)=>Boolean(r)&&rewardsStore.itemClassIds(r).some(id=>scope.rewardClassIds.includes(id))&&(!r.createdBy||String(r.createdBy).toLowerCase()===String(email||'').toLowerCase());
async function loadRoot(store,scope,email){
 const {rewardClassIds,enrollments,studentIds}=scope;
 const [classes,students,categories,rewards,catalog,settings,requests,adjustments,rounds]=await Promise.all(
  ['classes','students','categories','rewards','classRewardCatalog','settings','pointRequests','pointAdjustments','classRewardRounds'].map(p=>store.get(SR+'/'+p)));
 const ids=new Set(studentIds),root={
  classes:pick(classes||{},rewardClassIds),enrollments,students:pick(students||{},studentIds),
  categories:categories||{},
  // Each teacher class has its own store: only that class's items.
  rewards:Object.fromEntries(Object.entries(rewards||{}).filter(([,r])=>mine(scope,email,r))),
  classRewardCatalog:Object.fromEntries(Object.entries(catalog||{}).filter(([,r])=>rewardClassIds.includes(r?.ownerClassId))),
  settings:{studentWebsiteEnabled:settings?.studentWebsiteEnabled,schoolYear:settings?.schoolYear,
   classStoreEnabled:pick(settings?.classStoreEnabled||{},rewardClassIds),
   classRewardAvailability:Object.fromEntries(Object.entries(settings?.classRewardAvailability||{}).filter(([id])=>rewardClassIds.includes(catalog?.[id]?.ownerClassId)))},
  pointRequests:Object.fromEntries(Object.entries(requests||{}).filter(([,r])=>ids.has(String(r?.rewardStudentId||'')))),
  pointAdjustments:Object.fromEntries(Object.entries(adjustments||{}).filter(([,r])=>ids.has(String(r?.studentId||'')))),
  classRewardRounds:pick(rounds||{},rewardClassIds),
  dailyRatings:{},dailyAwards:{},dailyAttendance:{},commentsByStudent:{},redemptionsByStudent:{},classRewardContributionsByStudent:{},myIslandSpendsByStudent:{},dailyAwardLog:{}
 };
 const ownRewards=new Set(Object.keys(root.rewards));
 await Promise.all(studentIds.map(async sid=>{
  for(const p of ['dailyRatings','dailyAwards','dailyAttendance','commentsByStudent','redemptionsByStudent','classRewardContributionsByStudent','myIslandSpendsByStudent','dailyAwardLog']){
   let v=await store.get(SR+'/'+p+'/'+sid);
   if(v&&p==='redemptionsByStudent')v=Object.fromEntries(Object.entries(v).filter(([,r])=>ownRewards.has(String(r?.rewardId||''))));
   if(v&&Object.keys(v).length)root[p][sid]=v;
  }
 }));
 return root;
}

async function addToBalance(store,studentId,amount){
 const path=SR+'/students/'+studentId+'/rewardBalance';
 const r=await balanceCore.changeWith({get:()=>store.get(path),tx:fn=>store.tx(path,fn)},amount,{clamp:true});
 return {applied:r.committed?r.applied:0,balance:Number(r?.snapshot?.val?.()??0)};
}

async function decideRequest(store,scope,email,requestId,approve,now){
 if(!key(requestId))fail(400,'Invalid point request.');
 const path=SR+'/pointRequests/'+requestId;
 const live=await store.get(path);
 if(!live||live.status!=='pending')fail(409,'This request was already handled.');
 if(!scope.studentIds.includes(String(live.rewardStudentId||'')))fail(403,'This request is not for a student in your class.');
 let result;
 if(approve){
  let locked=false;
  await safeTx(store,path,cur=>{if(cur&&cur.status==='pending'){locked=true;return {...cur,status:'processing',reviewedBy:email,reviewStartedAt:now}}locked=false;return undefined});
  if(!locked)fail(409,'This request was already handled.');
  try{
   const {applied,balance}=await addToBalance(store,live.rewardStudentId,Number(live.amount||0));
   await store.update({[path+'/status']:'approved',[path+'/actualAmount']:applied,[path+'/balanceAfter']:balance,[path+'/reviewedBy']:email,[path+'/reviewedAt']:now});
   result={ok:true,status:'approved',actualAmount:applied};
  }catch(error){await store.update({[path+'/status']:'pending',[path+'/reviewStartedAt']:null,[path+'/lastError']:String(error?.message||error)});throw error}
 }else{
  await store.update({[path+'/status']:'rejected',[path+'/reviewedBy']:email,[path+'/reviewedAt']:now});
  result={ok:true,status:'rejected'};
 }
 if(live.eventId&&live.practiceStudentId&&key(String(live.eventId))&&key(String(live.practiceStudentId))){
  const field=Number(live.amount||0)<0?'removalPointRequestStatus':'pointRequestStatus';
  await store.update({['posukPractice/chazara/events/'+live.practiceStudentId+'/'+live.eventId+'/'+field]:result.status}).catch(()=>{});
 }
 return result;
}


// ---- Teacher-run class stores --------------------------------------------
const num=(v,min,max,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):dflt};
const text=(v,max,dflt='')=>String(v??dflt).slice(0,max);
function cleanReward(v,ownerClassId,id,extra={}){
 if(!v||typeof v!=='object')fail(400,'Invalid reward.');
 const name=text(v.name,100).trim();if(!name)fail(400,'Enter a reward name.');
 const qty=Math.round(num(v.quantity,-1,100000,-1));
 return {id,name,cost:Math.round(num(v.cost,0,100000,0)),icon:text(v.icon,12,'🎁'),color:/^#[0-9a-f]{6}$/i.test(String(v.color||''))?v.color:'#ede9fe',
  active:v.active!==false,available:v.available!==false,quantity:qty<0?-1:qty,rewardType:'personal',cooldownDays:num(v.cooldownDays,0,365,0),
  lastRedeemedAt:Number.isFinite(Number(v.lastRedeemedAt))&&v.lastRedeemedAt?Number(v.lastRedeemedAt):null,
  cooldownUntil:Number.isFinite(Number(v.cooldownUntil))&&v.cooldownUntil?Number(v.cooldownUntil):null,ownerClassId,
  ownerClassIds:Object.fromEntries((extra.classIds||[ownerClassId]).map(c=>[c,true])),...(extra.createdBy?{createdBy:extra.createdBy}:{})};
}
function cleanClassReward(v,ownerClassId,id){
 if(!v||typeof v!=='object')fail(400,'Invalid class reward.');
 const name=text(v.name,100).trim();if(!name)fail(400,'Enter a class reward name.');
 const out={id,name,costPerStudent:Math.round(num(v.costPerStudent,1,100000,100)),icon:text(v.icon,12,'⭐'),active:v.active!==false,available:v.available!==false,cooldownDays:num(v.cooldownDays,0,365,0),ownerClassId};
 if(v.modeVotingEnabled===true&&v.modes&&typeof v.modes==='object'){
  out.modeVotingEnabled=true;out.modes={};
  for(const [mid,m] of Object.entries(v.modes).slice(0,30))if(key(mid))out.modes[mid]={id:mid,name:text(m?.name,60,'Mode'),active:m?.active!==false};
 }
 return out;
}
// Applies the database writes the store editor makes, but only to this
// teacher's own class items, with every value checked and cleaned.
async function storeWrite(store,scope,classId,updates,email){
 requireClass(scope,classId);
 const entries=Object.entries(updates||{});if(!entries.length||entries.length>20)fail(400,'Nothing to save.');
 const out={},created=new Set();
 const owned=async(kind,id)=>{
  if(!key(id))fail(400,'Invalid item.');
  if(created.has(kind+'/'+id))return classId;
  const item=await store.get(SR+'/'+kind+'/'+id);
  if(!item)return null;
  if(!(kind==='rewards'?mine(scope,email,item):scope.rewardClassIds.includes(item.ownerClassId)))fail(403,'You can only change your own class store.');
  return item.ownerClassId;
 };
 // Whole-item saves first, so a new item and its availability can be saved together.
 entries.sort(([a],[b])=>a.split('/').length-b.split('/').length);
 for(const [path,value] of entries){
  const p=String(path).split('/');
  if(p[0]!==SR)fail(403,'You can only change your class store.');
  const [,kind,id,field,...rest]=p;
  if((kind==='rewards'||kind==='classRewardCatalog')&&id&&!field){
   const owner=await owned(kind,id)||classId;
   if(kind==='rewards'){
    // Which of this teacher's classes can see and buy the prize (default: the class he is in now).
    const asked=Object.keys(value&&value.ownerClassIds&&typeof value.ownerClassIds==='object'?value.ownerClassIds:{}).filter(c=>value.ownerClassIds[c]===true&&scope.rewardClassIds.includes(c));
    const classIds=asked.length?asked:[owner];
    const old=created.has(kind+'/'+id)?null:await store.get(SR+'/rewards/'+id);
    out[path]=cleanReward(value,classIds.includes(owner)?owner:classIds[0],id,{classIds,createdBy:old&&old.createdBy||email});
   }else out[path]=cleanClassReward(value,owner,id);
   created.add(kind+'/'+id);
  }else if((kind==='rewards'||kind==='classRewardCatalog')&&['available','active'].includes(field)&&!rest.length){
   if(!await owned(kind,id))fail(404,'That item no longer exists.');
   out[path]=value===true;
  }else if(kind==='settings'&&id==='classRewardAvailability'&&field&&!rest.length){
   if(!await owned('classRewardCatalog',field))fail(404,'That item no longer exists.');
   out[path]=value===true;
  }else if(kind==='classRewardRounds'&&scope.rewardClassIds.includes(id)&&field){
   if(!await owned('classRewardCatalog',field))fail(403,'You can only change your own class rewards.');
   const sub=rest[0];
   if(!sub&&value===null)out[path]=null;
   else if(!sub&&value&&typeof value==='object'){const v={};if('status' in value)v.status=text(value.status,20);if('cooldownUntil' in value)v.cooldownUntil=value.cooldownUntil?Number(value.cooldownUntil):null;if('byStudent' in value)v.byStudent={};if('updatedAt' in value)v.updatedAt=Date.now();for(const [k2,v2] of Object.entries(v))out[path+'/'+k2]=v2;}
   else if(sub&&rest.length===1&&['status','cooldownUntil','byStudent','updatedAt'].includes(sub))out[path]=sub==='status'?text(value,20):sub==='byStudent'?{}:sub==='updatedAt'?Date.now():(value?Number(value):null);
   else fail(400,'Invalid class reward change.');
  }else fail(403,'You can only change your class store.');
 }
 await store.update(out);
 return {ok:true};
}
// Puts the stock a purchase reserved back (same rule as a student cancelling): used by decline and Refund.
async function returnStock(store,item,reward){
 const q=reward&&reward.quantity,reserved=item.quantityReserved===true||(item.quantityReserved===undefined&&q!=null&&Number.isFinite(Number(q))&&Number(q)>=0);
 if(reserved)await store.tx(SR+'/rewards/'+item.rewardId+'/quantity',cur=>{const n=Number(cur);return Number.isFinite(n)&&n>=0?n+1:undefined}).catch(()=>{});
}

async function reviewRedemption(store,scope,email,studentId,keyId,decision,now,reason=''){
 if(!scope.studentIds.includes(studentId)||!key(keyId))fail(403,'This request is not for a student in your class.');
 const path=SR+'/redemptionsByStudent/'+studentId+'/'+keyId,item=await store.get(path);
 if(!item)fail(404,'That request no longer exists.');
 const reward=await store.get(SR+'/rewards/'+item.rewardId);
 if(!mine(scope,email,reward))fail(403,'This request is not from your class store.');
 const status=decision==='approve'?'ready':decision==='collect'?'collected':decision==='decline'?'declined':null;
 if(!status)fail(400,'Choose approve, given or decline.');
 const expected=decision==='collect'?'ready':'pending';
 if(String(item.status||'pending')!==expected)fail(409,item.status==='canceled'?'The student canceled this request.':'This request was already handled.');
 const claim=await safeTx(store,path+'/status',cur=>String(cur||'pending')===expected?status:undefined);
 if(!claim?.committed)fail(409,'This request was already handled.');
 await store.update({[path+'/reviewedBy']:email,[path+'/reviewedAt']:now,...(decision==='decline'?{[path+'/declineReason']:String(reason||'').trim().slice(0,120)||null}:{})});
 if(decision==='decline'){
  try{await addToBalance(store,studentId,Number(item.cost||0))}
  catch(error){
   // Never leave a declined request with no refund: put it back to pending so the teacher can retry.
   await safeTx(store,path+'/status',cur=>cur==='declined'?'pending':undefined).catch(()=>{});
   throw error;
  }
  const requestMs=Date.parse(item.requestedAt)||0,lastMs=Number(reward.lastRedeemedAt)||Date.parse(reward.lastRedeemedAt)||0;
  if(requestMs&&lastMs&&Math.abs(requestMs-lastMs)<5000)await store.update({[SR+'/rewards/'+item.rewardId+'/lastRedeemedAt']:null,[SR+'/rewards/'+item.rewardId+'/cooldownUntil']:null});
  await returnStock(store,item,reward);
 }
 return {ok:true,status};
}

// ---------- Undo (nothing is ever deleted: an undo is a new history entry, and the original is marked "undone") ----------
const TAKEN_BACK='This student\'s balance is too low to take these points back (they may have spent them). Nothing was changed.';
// Takes points away only if the student still has them, so an undo is exact and never leaves a negative balance.
async function exactChange(store,studentId,amount){
 if(amount<0){
  const have=Number(await store.get(SR+'/students/'+studentId+'/rewardBalance')||0);
  if(have+amount<0)fail(409,TAKEN_BACK);
 }
 const {applied,balance}=await addToBalance(store,studentId,amount);
 if(applied!==amount)fail(409,'The balance changed while undoing. Check the history, then try again.');
 return {applied,balance};
}
function requireInScope(scope,studentId){if(!key(String(studentId||''))||!scope.studentIds.includes(String(studentId)))fail(403,'This student is not in your class.');}
// A teacher adjustment or an approved activity award: put back exactly what was applied.
async function undoAmount(store,scope,email,kind,id,nowMs,now){
 if(!key(id))fail(400,'Invalid entry.');
 const path=SR+(kind==='request'?'/pointRequests/':'/pointAdjustments/')+id,item=await store.get(path);
 if(!item)fail(404,'That entry no longer exists.');
 if(kind==='adjust'&&item.action==='undo')fail(400,'An undo cannot be undone. Make a new adjustment instead.');
 if(kind==='request'&&item.status!=='approved')fail(409,'Only points that were actually given can be undone.');
 const sid=String(kind==='request'?item.rewardStudentId:item.studentId||'');
 requireInScope(scope,sid);
 const original=Number(kind==='request'?(item.actualAmount??item.amount):item.amount);
 if(!Number.isInteger(original)||original===0)fail(409,'This entry changed no points, so there is nothing to undo.');
 // The claim marks the entry while the balance changes. A claim older than 2 minutes means a crash, so it can be taken again.
 const claim=await store.tx(path+'/undoneBy',cur=>{
  const stale=typeof cur==='string'&&cur.startsWith('processing:')&&nowMs-Number(cur.slice(11))>120000;
  return cur&&!stale?undefined:'processing:'+nowMs;
 });
 if(!claim?.committed)fail(409,'This entry was already undone.');
 try{
  const {balance}=await exactChange(store,sid,-original);
  const undoId='undo_'+nowMs+'_'+sha(sid+id+Math.random()).slice(0,8);
  await store.update({
   [SR+'/pointAdjustments/'+undoId]:{id:undoId,studentId:sid,classId:item.classId||null,amount:-original,action:'undo',undoOf:(kind==='request'?'request:':'adjust:')+id,reason:'Undo: '+String(item.reason||'earlier change').slice(0,160),teacherEmail:email,createdAt:now,balanceAfter:balance},
   [path+'/undoneBy']:undoId,[path+'/undoneAt']:now,[path+'/undoneByEmail']:email});
  return {ok:true,undone:1,applied:-original,balance};
 }catch(error){await store.update({[path+'/undoneBy']:null}).catch(()=>{});throw error}
}
// A purchase: give the points back through the same refund the teacher already uses.
async function undoPurchase(store,scope,email,studentId,keyId,now,owner){
 requireInScope(scope,studentId);if(!key(keyId))fail(400,'Invalid entry.');
 const path=SR+'/redemptionsByStudent/'+studentId+'/'+keyId,item=await store.get(path);
 if(!item)fail(404,'That purchase no longer exists.');
 const reward=await store.get(SR+'/rewards/'+item.rewardId);
 if(!reward||!(mine(scope,email,reward)||(owner&&!reward.ownerClassId)))fail(403,'This purchase is not from your class store.');
 const before=String(item.status||'pending');
 const claim=await store.tx(path+'/status',cur=>['declined','canceled','refunded'].includes(String(cur||'pending'))?undefined:'refunded');
 if(!claim?.committed)fail(409,'These points were already returned.');
 try{
  const cost=Number(item.cost||0);
  if(cost>0)await addToBalance(store,studentId,cost);
  await store.update({[path+'/refundedAt']:now,[path+'/refundedBy']:email,[path+'/statusBeforeRefund']:before});
  await returnStock(store,item,reward);
  const requestMs=Date.parse(item.requestedAt)||0,lastMs=Number(reward.lastRedeemedAt)||Date.parse(reward.lastRedeemedAt)||0;
  if(requestMs&&lastMs&&Math.abs(requestMs-lastMs)<5000)await store.update({[SR+'/rewards/'+item.rewardId+'/lastRedeemedAt']:null,[SR+'/rewards/'+item.rewardId+'/cooldownUntil']:null});
  return {ok:true,undone:1,applied:cost};
 }catch(error){await store.update({[path+'/status']:before}).catch(()=>{});throw error}
}
// One student's day on the Daily Points page: put the day back the way it was before the latest save.
async function undoDaily(store,scope,email,classId,studentId,date,nowMs,now,expectLogId){
 requireStudent(scope,classId,studentId);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||'')))fail(400,'Choose a valid date.');
 const logs=Object.values(await store.get(SR+'/dailyAwardLog/'+studentId)||{}).filter(l=>l&&l.classId===classId&&l.date===date)
  .sort((a,b)=>String(a.savedAt).localeCompare(String(b.savedAt))||String(a.id).localeCompare(String(b.id)));
 const latest=logs[logs.length-1];
 // A batch undo names the exact save it means: if a newer save replaced it, that day is left alone.
 if(latest&&expectLogId&&latest.id!==expectLogId)fail(409,'This day was changed after that save. Undo the newest change first.');
 if(!latest)fail(404,'This day was saved before Undo existed. Fix it on the Daily Points page instead.');
 if(latest.kind==='undo'||latest.undoneAt)fail(409,'This day was already undone. Save the day again if you want to change it.');
 const dayPath=studentId+'/'+classId+'/'+date;
 const [award,ratings,attendance]=await Promise.all([store.get(SR+'/dailyAwards/'+dayPath),store.get(SR+'/dailyRatings/'+dayPath),store.get(SR+'/dailyAttendance/'+dayPath)]);
 if(Number(award?.points||0)!==Number(latest.after?.points||0)||String(award?.savedAt||'')!==String(latest.after?.savedAt||''))fail(409,'This day was changed after that save. Undo the newest change first.');
 const restored=Number(latest.before?.award?.points||0),delta=restored-Number(award?.points||0);
 const applied=delta?(await exactChange(store,studentId,delta)).applied:0;
 const undoId='dl_'+nowMs+'_'+sha(studentId+date+Math.random()).slice(0,8);
 await store.update({
  [SR+'/dailyAwards/'+dayPath]:latest.before?.award||null,[SR+'/dailyRatings/'+dayPath]:latest.before?.ratings||null,[SR+'/dailyAttendance/'+dayPath]:latest.before?.attendance||null,
  [SR+'/dailyAwardLog/'+studentId+'/'+latest.id+'/undoneAt']:now,[SR+'/dailyAwardLog/'+studentId+'/'+latest.id+'/undoneBy']:email,
  [SR+'/dailyAwardLog/'+studentId+'/'+undoId]:{id:undoId,classId,date,batchId:latest.batchId||null,kind:'undo',undoOf:latest.id,teacherEmail:email,savedAt:now,before:{award:award||null,ratings:ratings||null,attendance:attendance||null},after:{points:restored,savedAt:latest.before?.award?.savedAt||null},appliedDelta:applied}
 });
 return {ok:true,undone:1,applied};
}
// A whole class-wide Daily Points save: every student in it whose day was not changed since.
async function undoBatch(store,scope,email,classId,batchId,nowMs,now){
 requireClass(scope,classId);if(!key(String(batchId||'')))fail(400,'Invalid batch.');
 const undone=[],skipped=[];
 for(const sid of Object.keys(scope.enrollments[classId]||{}).filter(id=>scope.enrollments[classId][id]===true)){
  const entries=Object.values(await store.get(SR+'/dailyAwardLog/'+sid)||{}).filter(l=>l&&l.batchId===batchId&&l.classId===classId&&l.kind==='save'&&!l.undoneAt);
  for(const entry of entries){
   try{await undoDaily(store,scope,email,classId,sid,entry.date,nowMs,now,entry.id);undone.push(sid)}
   catch(error){skipped.push({studentId:sid,reason:String(error?.message||error)})}
  }
 }
 if(!undone.length&&!skipped.length)fail(404,'Nothing in that save can be undone.');
 return {ok:true,undone:undone.length,skipped};
}
// A whole quick award: every student's entry in it that has not been undone yet (each entry can be undone only once).
async function undoAwardBatch(store,scope,email,classId,batchId,nowMs,now){
 requireClass(scope,classId);if(!key(String(batchId||'')))fail(400,'Invalid batch.');
 const batch=await store.get(SR+'/pointAdjustmentBatches/'+batchId);
 if(!batch||batch.classId!==classId)fail(404,'That award no longer exists.');
 const undone=[],skipped=[];
 for(const [sid,adjId] of Object.entries(batch.entries||{})){
  try{await undoAmount(store,scope,email,'adjust',String(adjId),nowMs,now);undone.push(sid)}
  catch(error){if(!/already undone/i.test(String(error?.message||'')))skipped.push({studentId:sid,reason:String(error?.message||error)})}
 }
 if(!undone.length&&!skipped.length)fail(409,'This whole award was already undone.');
 return {ok:true,undone:undone.length,skipped};
}
async function undoAction(store,scope,email,body,nowMs,now,owner){
 const kind=String(body.kind||'');
 if(kind==='adjust'||kind==='request')return undoAmount(store,scope,email,kind,String(body.id||''),nowMs,now);
 if(kind==='purchase')return undoPurchase(store,scope,email,String(body.studentId||''),String(body.key||''),now,owner);
 if(kind==='daily')return undoDaily(store,scope,email,String(body.classId||''),String(body.studentId||''),String(body.date||''),nowMs,now);
 if(kind==='batch')return undoBatch(store,scope,email,String(body.classId||''),String(body.batchId||''),nowMs,now);
 if(kind==='awardbatch')return undoAwardBatch(store,scope,email,String(body.classId||''),String(body.batchId||''),nowMs,now);
 fail(400,'This kind of entry cannot be undone here.');
}

async function rewardsTeacher(store,identity,body,nowMs=Date.now()){
 const now=new Date(nowMs).toISOString();
 const access=await teacherAccess(store,identity);
 const scope=await scopeFor(store,access);
 const action=String(body?.action||''),email=access.email;
 if(action==='load')return {ok:true,root:await loadRoot(store,scope,email)};
 // New purchases waiting for this teacher (badge + pop-up), and his email on/off switch.
 if(action==='pending')return {ok:true,...await notify.pendingFor(store,{visible:r=>mine(scope,email,r),inScope:sid=>scope.studentIds.includes(sid)})};
 if(action==='getPrefs')return {ok:true,...await notify.getPrefs(store,email)};
 if(action==='setPrefs')return {ok:true,...await notify.setPrefs(store,email,{emailOnPurchase:body.emailOnPurchase!==false})};
 // Nigri names: which Student Rewards student a name spelled differently in Nigri belongs to. Saved once per class, so every
 // teacher of that class sees the same answers. Only this class's own students can be chosen.
 if(action==='getNigriMatches'){
  const classId=String(body.classId||'');requireClass(scope,classId);
  return {ok:true,matches:await store.get(SR+'/nigriNameMatches/'+classId)||{}};
 }
 if(action==='saveNigriMatch'){
  const classId=String(body.classId||''),nameKey=String(body.key||''),sid=String(body.studentId||'');
  if(!matchKey(nameKey))fail(400,'Invalid name.');requireStudent(scope,classId,sid);
  await store.update({[SR+'/nigriNameMatches/'+classId+'/'+nameKey]:{studentId:sid,nigriName:String(body.nigriName||'').slice(0,120),savedBy:email,savedAt:now}});
  return {ok:true};
 }
 if(action==='removeNigriMatch'){
  const classId=String(body.classId||''),nameKey=String(body.key||'');requireClass(scope,classId);if(!matchKey(nameKey))fail(400,'Invalid name.');
  await store.update({[SR+'/nigriNameMatches/'+classId+'/'+nameKey]:null});return {ok:true};
 }
 // "Add as a new student" in the Match names box: a Student Rewards student in this class (same record the owner's Settings page makes).
 if(action==='addNigriStudent'){
  const classId=String(body.classId||''),name=String(body.name||'').trim().replace(/\s+/g,' ');requireClass(scope,classId);
  if(!name||name.length>80)fail(400,'Enter the student name.');
  const id='student-'+sha(classId+name+nowMs+Math.random()).slice(0,24),colors=['#7c3aed','#2563eb','#0891b2','#059669','#d97706','#dc2626','#9333ea','#4f46e5'];
  await store.update({[SR+'/students/'+id]:{id,classId,name,initials:initials(name),color:colors[parseInt(id.slice(8,10),16)%colors.length],rewardBalance:0,active:true},[SR+'/enrollments/'+classId+'/'+id]:true});
  return {ok:true,studentId:id,name};
 }
 if(action==='saveDaily'){
  const classId=String(body.classId||''),date=String(body.date||'');requireClass(scope,classId);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))fail(400,'Choose a valid date.');
  const rows=Array.isArray(body.rows)?body.rows:[];if(!rows.length||rows.length>200)fail(400,'No students to save.');
  // Every save is one batch, so a class-wide save can be undone in one click (and one student at a time).
  const batchId='b_'+nowMs+'_'+sha(email+nowMs+Math.random()).slice(0,8),updates={},deltas=[],logs=[];
  for(const row of rows){
   const sid=String(row?.studentId||'');requireStudent(scope,classId,sid);
   const absent=row.absent===true,ratings={},byCategory={};let award=0;
   if(!absent)for(const [category,rating] of Object.entries(row.ratings||{})){
    if(typeof category!=='string'||!category||category.length>60||!(rating in PROGRESS))fail(400,'Invalid rating.');
    const key=categoryKey(category),pts=RATING_POINTS[rating];
    ratings[key]={category,rating,points:PROGRESS[rating],teacherEmail:email,savedAt:now};
    byCategory[key]={category,rating,points:pts};award+=pts;
   }
   const dayPath=sid+'/'+classId+'/'+date;
   const [oldAward,oldRatings,oldAttendance]=await Promise.all([store.get(SR+'/dailyAwards/'+dayPath),store.get(SR+'/dailyRatings/'+dayPath),store.get(SR+'/dailyAttendance/'+dayPath)]);
   const old=Number(oldAward?.points||0);
   const newAward={points:award,...(absent?{}:{byCategory}),teacherEmail:email,savedAt:now},newAttendance={status:absent?'absent':'present',teacherEmail:email,savedAt:now};
   const unchanged=oldAward&&old===award&&JSON.stringify(oldAward.byCategory||null)===JSON.stringify(newAward.byCategory||null)&&String(oldAttendance?.status||'present')===newAttendance.status;
   if(!unchanged){
    updates[SR+'/dailyRatings/'+dayPath]=absent?null:ratings;
    updates[SR+'/dailyAwards/'+dayPath]=newAward;
    updates[SR+'/dailyAttendance/'+dayPath]=newAttendance;
    if(award!==old)deltas.push([sid,award-old]);
    const id='dl_'+nowMs+'_'+sha(sid+classId+date+Math.random()).slice(0,8);
    logs.push([sid,id,{id,classId,date,batchId,kind:'save',teacherEmail:email,savedAt:now,before:{award:oldAward||null,ratings:oldRatings||null,attendance:oldAttendance||null},after:{points:award,savedAt:now},appliedDelta:0}]);
   }
  }
  await store.update(updates);
  const appliedBy={};
  for(const [sid,delta] of deltas)appliedBy[sid]=(await addToBalance(store,sid,delta)).applied;
  if(logs.length)await store.update(Object.fromEntries(logs.map(([sid,id,entry])=>[SR+'/dailyAwardLog/'+sid+'/'+id,{...entry,appliedDelta:appliedBy[sid]??0}])));
  return {ok:true,saved:rows.length,batchId};
 }
 if(action==='adjust'){
  const classId=String(body.classId||''),sid=String(body.studentId||'');requireStudent(scope,classId,sid);
  const amount=Number(body.amount);if(!Number.isInteger(amount)||amount===0||Math.abs(amount)>1000)fail(400,'Enter a whole number between -1000 and 1000.');
  const reason=String(body.reason||'Teacher adjustment').slice(0,200);
  const {applied,balance}=await addToBalance(store,sid,amount);
  const id='adj_'+nowMs+'_'+sha(sid+nowMs+Math.random()).slice(0,8);
  await store.update({[SR+'/pointAdjustments/'+id]:{id,studentId:sid,classId,amount:applied,action:'teacher',reason,teacherEmail:email,createdAt:now}});
  return {ok:true,applied,balance};
 }
 if(action==='awardBatch'){
  // Quick award: the same points to several students (or the whole class) in one step. Every student gets their
  // own history entry sharing one batch id, so the whole award can be undone in one click (once per entry).
  const classId=String(body.classId||'');requireClass(scope,classId);
  const amount=Number(body.amount);if(!Number.isInteger(amount)||amount===0||Math.abs(amount)>1000)fail(400,'Enter a whole number between -1000 and 1000.');
  const reason=String(body.reason||'Teacher award').trim().slice(0,200)||'Teacher award';
  const whole=body.wholeClass===true;
  let ids=whole?Object.keys(scope.enrollments[classId]||{}).filter(id=>scope.enrollments[classId][id]===true):(Array.isArray(body.studentIds)?body.studentIds.map(String):[]);
  ids=[...new Set(ids)];if(!ids.length)fail(400,'Choose at least one student.');if(ids.length>200)fail(400,'Too many students at once (200 at most).');
  for(const sid of ids)requireStudent(scope,classId,sid);
  const batchId='ab_'+nowMs+'_'+sha(email+nowMs+Math.random()).slice(0,8),entries={},failed=[];
  for(const sid of ids){
   try{
    const {applied,balance}=await addToBalance(store,sid,amount);
    const id='adj_'+nowMs+'_'+sha(sid+nowMs+Math.random()).slice(0,8);
    await store.update({[SR+'/pointAdjustments/'+id]:{id,studentId:sid,classId,amount:applied,action:'teacher',reason,teacherEmail:email,createdAt:now,balanceAfter:balance,batchId}});
    entries[sid]=id;
   }catch(error){failed.push({studentId:sid,reason:String(error?.message||error)})}
  }
  if(Object.keys(entries).length)await store.update({[SR+'/pointAdjustmentBatches/'+batchId]:{id:batchId,classId,amount,reason,teacherEmail:email,createdAt:now,wholeClass:whole,entries}});
  return {ok:true,batchId,awarded:Object.keys(entries).length,failed};
 }
 if(action==='undo')return undoAction(store,scope,email,body,nowMs,now,access.owner);
 if(action==='comment'){
  const classId=String(body.classId||''),sid=String(body.studentId||'');requireStudent(scope,classId,sid);
  const text=String(body.body||'').trim();if(!text||text.length>2000)fail(400,'Write a comment (up to 2000 characters).');
  const id='c_'+nowMs+'_'+sha(sid+nowMs+Math.random()).slice(0,8);
  await store.update({[SR+'/commentsByStudent/'+sid+'/'+id]:{id,studentId:sid,body:text,visibleToStudent:body.visibleToStudent!==false,teacherEmail:email,createdAt:now}});
  return {ok:true};
 }
 if(action==='approve'||action==='reject')return decideRequest(store,scope,email,String(body.requestId||''),action==='approve',now);
 if(action==='storeWrite')return storeWrite(store,scope,String(body.classId||''),body.updates,email);
 if(action==='setStore'){const classId=String(body.classId||'');requireClass(scope,classId);await store.update({[SR+'/settings/classStoreEnabled/'+classId]:body.open===true});return {ok:true,open:body.open===true}}
 if(action==='review')return reviewRedemption(store,scope,email,String(body.studentId||''),String(body.key||''),String(body.decision||''),now,body.reason);
 fail(400,'Unknown action.');
}
module.exports={rewardsTeacher,PROGRESS,RATING_POINTS};
