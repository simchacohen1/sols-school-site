'use strict';
const submissionOpen=require('./submission-open-core.cjs');
const rashiRecording=require('./rashi-recording-core.cjs');
const classDay=require('./class-day.cjs');
// A Rashi item may be one section, or a whole Vayeira perek / all of Vayeira (a prefix of the passage ids).
const rashiRuleOk=id=>rashiRecording.isSection(id)||Object.keys(rashiRecording.PASSAGES).some(key=>key.startsWith(id+'-'));
const fail=(code,message)=>{throw Object.assign(new Error(message),{code})};
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const CLASS_TOOL_GRANTS=Object.freeze(['sefer-hamitzvos','halacha','yiddish','posuk-practice-scroll','rashi-letters','gematria','shorashim','chazara','game-show','student-rewards','weekly-quiz','multiplayer-center','homework','gallery','tag','davening','chayus-meter','chavrusa','name-picker','daily-checklist','class-activities','class-pointer','sync-to-nigri']);
const CLASS_TOOL_GRANT_SET=new Set(CLASS_TOOL_GRANTS);
// The Chumash Cheder tool shows four tiles; each can be starred on its own (it is one tool grant, four star keys).
const STAR_TILE_KEYS=new Set(['chumash-quiz','record-mishnayos','record-mishnayos-quiz']);
const DAYS=['sun','mon','tue','wed','thu','fri','sat'];
const validWindows=value=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return DAYS.every(day=>Array.isArray(value[day])&&value[day].length<=8&&value[day].every(r=>r&&/^([01]\d|2[0-3]):[0-5]\d$/.test(r.start)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(r.end)&&r.start!==r.end));
};
async function manageClassAccess(store,identity,body,now=Date.now()){
 if(!identity?.uid)fail(401,'Google sign-in required.');
 const classId=String(body.classId||'');if(!validId(classId))fail(400,'Choose a valid class.');
 const [admin,teacher,cls]=await Promise.all([
  store.get(`b3Games/admins/${identity.uid}`),
  store.get(`b3Games/workspaces/b3-2026/teachers/${identity.uid}`),
  store.get(`b3Games/workspaces/b3-2026/classes/${classId}`)
 ]);
 const bootstrap=String(identity.email||'').toLowerCase()==='simcha5770@gmail.com'&&identity.email_verified===true;
 const isAdmin=bootstrap||Boolean(admin&&admin.active!==false);
 let invite=null;
 if(isAdmin&&body.actorMode==='teacher'&&identity.email){
  const inviteKey=String(identity.email).trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
  if(inviteKey)invite=await store.get(`b3Games/workspaces/b3-2026/teacherInvites/${inviteKey}`);
 }
 const assigned=(teacher?.active!==false&&teacher?.classIds?.[classId]===true)
  || Boolean(invite&&invite.active!==false&&String(invite.email||'').trim().toLowerCase()===String(identity.email).toLowerCase()&&invite.classIds?.[classId]===true);
 const ownerIsTeacher=body.actorMode==='teacher';
 if(ownerIsTeacher&&!assigned)fail(403,'You are not assigned to this class.');
 if(!isAdmin&&!assigned)fail(403,'You are not assigned to this class.');
 if(!cls||cls.active===false)fail(404,'This class is unavailable.');
 const action=body.action,root=`b3Games/workspaces/b3-2026/classes/${classId}`;
 const arcade=`multiplayerCenter/workspaces/b3-2026/classes/${classId}`;
 // Choosing Locked closes what was let through a lock before ("Allow now"); the teacher can let a tool through again after it.
 const closeAllowed=()=>store.update({[`${arcade}/itemAccess/allowUntil`]:null});
 // The class's one switch: in class close the whole site (true) or only the games (false, the default). Works for every class.
 if(action==='wholeSite'){
  if(typeof body.enabled!=='boolean')fail(400,'Choose the whole site or only the games.');
  if(!['et','wt'].includes(classId)){await store.update({[`${root}/access/wholeSite`]:body.enabled||null});return {ok:true};}
  if(!store.updateSettings)fail(503,'Class access settings are unavailable.');
  const result=await store.updateSettings(current=>{const updated=structuredClone(current||{}),row=updated.classAccess?.[classId];if(!row)return null;if(body.enabled)row.wholeSite=true;else delete row.wholeSite;return updated;});
  if(!result.committed)fail(400,'Schedule is missing for this class.');
  return {ok:true};
 }
 // "Close until recess": Locked that ends when the next recess starts. Otherwise Locked and Open last until the next class time starts.
 const choiceEnd=times=>body.mode==='locked'&&body.until==='recess'?classDay.nextBreak(times,now):classDay.nextStart(times,now);
 if(['mode','lockWindows','game','star','timedOpen'].includes(action)){
  if(!store.updateSettings)fail(503,'Class access settings are unavailable.');
  if(action==='mode'&&!['auto','open','locked'].includes(body.mode))fail(400,'Choose Automatic, Open, or Locked.');
  // Timed unlock: 15/30/45/60 min, rest of today, or any custom number of minutes, up to a whole day (1440).
  if(action==='timedOpen'&&!(Number.isInteger(body.minutes)&&body.minutes>=0&&body.minutes<=1440))fail(400,'Choose up to 1440 minutes (a whole day).');
  if(action==='lockWindows'&&!validWindows(body.lockWindows))fail(400,'Invalid class schedule.');
  if(action==='game'&&(!validId(body.gameId)||typeof body.enabled!=='boolean'||!['et','wt'].includes(classId)))fail(400,'Invalid activity setting.');
  if(action==='star'&&(!validId(body.gameId)||typeof body.keepOpen!=='boolean'))fail(400,'Invalid starred exception.');
  const result=await store.updateSettings(current=>{
   const updated=structuredClone(current||{});
   if(action==='mode'){
    const row=updated.classAccess?.[classId];if(!row)return null;row.mode=body.mode;delete row.openUntil;delete row.modeUntil;
    // Locked and Open last until the next class time starts, then the class keeps to its schedule again.
    const next=choiceEnd(classDay.timesOf(classId,{settings:updated}));
    if(body.mode!=='auto'&&next)row.modeUntil=next;
   }else if(action==='timedOpen'){
    const row=updated.classAccess?.[classId];if(!row)return null;
    if(body.minutes)row.openUntil=classDay.cap(now+body.minutes*60000,classDay.timesOf(classId,{settings:updated}),now);else delete row.openUntil;
   }else if(action==='lockWindows'){
    if(!updated.classAccess?.[classId])return null;
    // The database does not keep an empty day, so a day with no class is saved as a word.
    updated.classAccess[classId].lockWindows=Object.fromEntries(DAYS.map(day=>[day,body.lockWindows[day].length?body.lockWindows[day]:'none']));
   }else if(action==='game'){
    updated.classGames??={};updated.classGames[classId]??={};updated.classGames[classId][body.gameId]=body.enabled;
   }else{
    const games=String(updated.classLockedGameOverride?.[classId]||'').split(',').map(x=>x.trim()).filter(Boolean).filter(x=>x!==body.gameId);
    if(body.keepOpen)games.push(body.gameId);
    updated.classLockedGameOverride??={};updated.classLockedGameOverride[classId]=games.join(',');
    updated.classLockedGameOverrideUntil??={};updated.classLockedGameOverrideUntil[classId]??={};
    if(!body.keepOpen)delete updated.classLockedGameOverrideUntil[classId][body.gameId];
    else updated.classLockedGameOverrideUntil[classId][body.gameId]=classDay.cap(Number(body.expiresAt)||now+86400000,classDay.timesOf(classId,{settings:updated}),now);
   }
   return updated;
  });
  if(!result.committed)fail(400,'Schedule is missing for this class.');
  if(action==='mode'&&body.mode==='locked')await closeAllowed();
  return {ok:true};
 }
 const schedule=['platform','platformStar','platformTimedOpen'].includes(action)?await store.get(`${arcade}/schedule`):null,days=classDay.timesOf(classId,{schedule});
 if(action==='platform'){
  if(!['auto','open','locked'].includes(body.mode))fail(400,'Choose Keep to schedule, Open or Locked.');
  // Only "Keep to schedule" makes the class use its class times (class-day.js follows()). Open or Locked without a next class time ends it.
  const keeps=body.mode==='auto'?true:!choiceEnd(days)&&classDay.follows(classId,schedule)?false:undefined;
  await store.update({...(keeps===undefined?{}:{[`${arcade}/schedule/enabled`]:keeps}),[`${root}/access/mode`]:body.mode,[`${root}/access/modeUntil`]:body.mode==='auto'?null:choiceEnd(days)||null,[`${root}/siteEnabled`]:true,[`${root}/access/openUntil`]:null,...(body.mode==='locked'?{}:{[`${root}/access/stars`]:null})});
  if(body.mode==='locked')await closeAllowed();
  return {ok:true};
 }
 if(action==='platformStar'){
  // A starred tool stays open while the class is locked; it switches itself off at expiresAt (at most 24 hours ahead).
  if(!(CLASS_TOOL_GRANT_SET.has(body.toolId)||STAR_TILE_KEYS.has(body.toolId))||typeof body.keepOpen!=='boolean')fail(400,'Invalid star setting.');
  const until=classDay.cap(Math.min(Number(body.expiresAt)||now+86400000,now+86400000+60000),days,now);
  await store.update({[`${root}/access/stars/${body.toolId}`]:body.keepOpen&&until>now?until:null});
  return {ok:true};
 }
 if(action==='platformTimedOpen'){
  if(!(Number.isInteger(body.minutes)&&body.minutes>=0&&body.minutes<=180))fail(400,'Choose 15, 30 or 45 minutes.');
  await store.update({[`${root}/access/openUntil`]:body.minutes?classDay.cap(now+body.minutes*60000,days,now):null});
  return {ok:true};
 }
 if(action==='grant'){
  if(!CLASS_TOOL_GRANT_SET.has(body.toolId)||typeof body.enabled!=='boolean')fail(400,'Invalid tool setting.');
  await store.update({[`${root}/toolGrants/${body.toolId}`]:body.enabled});return {ok:true};
 }
 if(action==='submissionOpenRead'){
  // What is open for sending in this class: the whole class, and each boy who has his own items.
  const node=(await store.get(`${root}/submissionOpen`))||{};
  const out={ok:true,...submissionOpen.publicStatus(node,'',rashiRecording.sectionLabel),students:{}};
  for(const [id,own] of Object.entries(node.students||{})){
   if(!submissionOpen.validKey(id)||!own||typeof own!=='object')continue;
   const status=submissionOpen.publicStatus({items:own.items,all:own.all},'',rashiRecording.sectionLabel);
   if(status.all||status.rules.length)out.students[id]=status;
  }
  return out;
 }
 if(action==='submissionOpenChange'){
  // Open or close items for sending, for the whole class or for one boy. Everything else stays practice-only.
  let changes;
  try{changes=submissionOpen.changesFor(body,rashiRuleOk,id=>cls.members?.[id]&&cls.members[id].active!==false);}
  catch(message){fail(400,String(message));}
  await store.update(Object.fromEntries(Object.entries(changes).map(([path,value])=>[`${root}/${path}`,value])));
  return {ok:true};
 }
 fail(400,'Unknown class access action.');
}
module.exports={manageClassAccess,CLASS_TOOL_GRANTS};
