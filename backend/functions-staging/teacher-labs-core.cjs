'use strict';
// Teacher Labs (HIGH RISK: it stores and serves a builder teacher's own HTML/JS, which runs in students' browsers).
//   • The owner (or an active admin) makes a teacher a "builder" and gives his lab a short name, e.g. "b5" (action setBuilder).
//     The lab's page is sols.tools/labs/b5. Only a builder can upload tools; he manages only his own tools, only for his own classes.
//   • A tool is one page (the builder's files are joined into one HTML file in his browser before upload). It is stored by this
//     server code only (Storage path teacherLabs/<id>.html is covered by the existing deny-all Storage rule) and its records
//     live under the database node teacherLabs/..., written only here (admin SDK). Browsers have NO direct access to them.
//   • Boys see a tool only if it is given to their class, and only while the teacher has opened it in the 🔒 panel (every tool is
//     closed by default, like every other student tool; item id "lab-<tool>"), and only while the site / class is not locked.
//   • Opening gives a short, single-use link on the SEPARATE add-ons address (apps.sols.tools). That address has no sign-in, no
//     network and no cookies; the tool runs in a sandboxed frame and can only talk to our page by postMessage (labs/bridge.js).
//     A boy's work is saved ONLY through this server code (action save), with limits per boy per tool: one save every 2 seconds,
//     500 saves a (New York) day, 100 KB a save. A save over a limit is refused gently ({saved:false, paused:true}) and counted for
//     the teacher (his My lab page shows it). Boys and teachers READ saved work under the database rules (labWork/..., separate
//     HIGH RISK rules change); nobody writes it from a browser.
// Records (all admin SDK):
//   teacherLabs/builders/<uid>      {lab, active, name, at, by}    the owner's switch
//   teacherLabs/slugs/<lab>         <uid>                          which teacher owns a lab name
//   teacherLabs/tools/<id>          {owner, lab, name, icon, classIds, version, size, hash, createdAt, updatedAt}
//   teacherLabs/byOwner/<uid>/<id>  true
//   teacherLabs/byClass/<class>/<id> true                          (the database rules for labWork read this)
//   teacherLabs/off/<id>            {disabled, by, at}             the owner's / an admin's off switch for one tool
//   teacherLabs/tokens/<token>      {id, exp, classId, ...}        single-use links
//   teacherLabs/limits/<day>/<tool>/<boy>   {n, last}              his saves today (day = New York date, YYYY-MM-DD)
//   teacherLabs/limitHits/<day>/<tool>      {n, last, often|daily|size: true}   saves refused today, shown to the teacher
//   labWork/<ws>/<class>/<tool>/<boy>/<key> {v, at}                the saved work itself (v = JSON text)
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const crypto=require('node:crypto');
const {authorize,validId,roster}=require('./teacher-student-files-core.cjs');
const {allowsTool,dayStatus}=require('./multiplayer-lock-policy.cjs');
const lockAllow=require('./lock-allow-server.cjs');
const arcadeOpen=require('./arcade-open-policy.cjs');
const oneLockServer=require('./one-lock-server.cjs');
const {checkHtml,cleanText}=require('./class-activities-core.cjs');
const mirror=require('./class-activities-mirror.cjs');

const WS='b3-2026';
const base=`b3Games/workspaces/${WS}/`;
const ROOT='teacherLabs/';
const TOOL_ID=/^lb_[a-z0-9]{16}$/;
const LAB=/^[a-z0-9][a-z0-9-]{0,23}$/;
const TOKEN=/^[0-9a-z]{9}[A-Za-z0-9_-]{20,64}$/;
// Names nobody may use as a lab name (they would read like a page of the site).
const RESERVED=new Set(['manage','guide','view','index','admin','owner','new','help','labs','lab','api','app','apps','test','www']);
const MAX_TOOLS=30;
const MAX_PER_CLASS=30;
const MAX_CLASSES=20;
const TOKEN_SECONDS=5*60;
// Save limits, per boy per tool (enforced here, not only in the page).
const SAVE_GAP_MS=2000;
const SAVES_PER_DAY=500;
const SAVE_MAX_BYTES=100*1024;
const SAVE_KEY=/^[A-Za-z0-9_-]{1,40}$/;
const PAUSED='Saving paused, try again soon';
// Today's date in New York (the school's day), e.g. 2026-12-11.
const nyDay=ms=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
const fail=(message,code=403)=>Object.assign(new Error(message),{code});
const validToolId=id=>typeof id==='string'&&TOOL_ID.test(id);
const validLab=lab=>typeof lab==='string'&&LAB.test(lab)&&!RESERVED.has(lab);
const itemOf=id=>'lab-'+String(id).slice(3);
const newToolId=random=>{const chars='abcdefghijklmnopqrstuvwxyz0123456789',bytes=random(16);let out='lb_';for(let i=0;i<16;i++)out+=chars[bytes[i]%chars.length];return out};
const firstName=name=>cleanText(String(name||'').split(/\s+/)[0],30);

const isStudent=identity=>!!identity&&identity.b3StudentRole==='student';
// The site owner or an active admin.
async function isStaff({get,identity,ownerEmail}){
  if(!identity||identity.b3StudentRole||!identity.uid)return false;
  if(!!ownerEmail&&String(identity.email||'').toLowerCase()===ownerEmail&&identity.email_verified===true)return true;
  return await get(`b3Games/admins/${identity.uid}/active`)===true;
}
// A signed-in teacher (Google, or an approved staging test account), active.
async function activeTeacher({get,identity,stagingPassword}){
  if(!identity||identity.b3StudentRole||!identity.uid)return null;
  const provider=identity.firebase?.sign_in_provider;
  if(provider!=='google.com'&&!(stagingPassword&&identity.b3StagingAccount===true&&provider==='password'))return null;
  const teacher=await get(`${base}teachers/${identity.uid}`);
  return teacher&&teacher.active===true?teacher:null;
}
// Is this uid a builder right now? (switched on by the owner, the lab name still points at him, and he is an active teacher)
async function builderOf(get,uid){
  if(!validId(uid))return null;
  const b=await get(`${ROOT}builders/${uid}`);
  if(!b||b.active!==true||!validLab(b.lab))return null;
  if(await get(`${ROOT}slugs/${b.lab}`)!==uid)return null;
  const teacher=await get(`${base}teachers/${uid}`);
  if(!teacher||teacher.active!==true)return null;
  return{uid,lab:b.lab,name:cleanText(b.name||teacher.name||'',60)};
}
async function requireBuilder({get,identity,stagingPassword}){
  if(!await activeTeacher({get,identity,stagingPassword}))throw fail('Teacher sign-in required.');
  const b=await builderOf(get,identity.uid);
  if(!b)throw fail('Your account is not set up as a lab builder. Ask the office to switch it on.');
  return b;
}

async function loadTool(get,id){
  if(!validToolId(id))return null;
  const [tool,off]=await Promise.all([get(`${ROOT}tools/${id}`),get(`${ROOT}off/${id}/disabled`)]);
  if(!tool||!validId(tool.owner))return null;
  return{id,...tool,classIds:tool.classIds||{},disabled:off===true};
}
// A tool boys may see: not switched off, and its builder is still a builder.
async function live(get,tool){return!!tool&&!tool.disabled&&!!await builderOf(get,tool.owner)}

async function classState(get,classId,studentId){
  // The one lock (step 5), once switched on: each tool must be open for this boy (all his classes asked). Off: as before.
  if(await oneLockServer.isOn({get},WS,classId))return{oneLock:await oneLockServer.boyLens({get},{workspaceId:WS,studentId,classId})};
  const arcade=`multiplayerCenter/workspaces/${WS}/classes/${classId}`;
  const [settings,access,siteEnabled,itemAccess,defaults,schedule]=await Promise.all([get('b3Games/siteSettings'),get(`${base}classes/${classId}/access`),get(`${base}classes/${classId}/siteEnabled`),get(`${arcade}/itemAccess`),get(`multiplayerCenter/workspaces/${WS}/schoolDefaults`),get(`${arcade}/schedule`)]);
  return{settings:settings||{},access:access||{},siteEnabled,schedule,itemAccess:itemAccess||{},school:{defaultOn:(defaults&&defaults.defaultOn)||{}}};
}
// Is this tool open for this boy right now? The site / class lock (Class Access), then the teacher's 🔒 panel switch for the tool.
function openNow(state,{classId,studentId,id,now}){
  if(state.oneLock)return oneLockServer.evaluate(state.oneLock,itemOf(id),now()).open===true;
  const ok=allowsTool({tool:'labs',actorRole:'student',classId,studentId,settings:state.settings,classRow:{access:state.access,siteEnabled:state.siteEnabled===false?false:undefined,schedule:state.schedule},date:new Date(now())});
  // "Allow now": while the class is locked only the tools the teacher let through are open (whatever the normal list says).
  if(!ok)return lockAllow.allowedThroughLock({item:itemOf(id),classId,settings:state.settings,classRow:{access:state.access,siteEnabled:state.siteEnabled,schedule:state.schedule},itemAccess:state.itemAccess,date:new Date(now())});
  const free=dayStatus({classId,settings:state.settings,classRow:{access:state.access,siteEnabled:state.siteEnabled,schedule:state.schedule},game:false,date:new Date(now())}).free;
  return arcadeOpen.evaluate({itemAccess:state.itemAccess,school:state.school,free},itemOf(id),now()).open===true;
}
async function authorizeStudent(get,identity){
  const classId=String(identity.b3ClassId||''),studentId=String(identity.b3StudentId||'');
  if(!validId(classId)||!validId(studentId))throw fail('Sign in as a student of this class.');
  if(await get(`${base}classes/${classId}/active`)===false)throw fail('This class is not active.');
  const member=await get(`${base}classes/${classId}/members/${studentId}`);
  if(!member||member.active===false)throw fail('You are not in this class.');
  if(member.toolAccess&&member.toolAccess.labs===false)throw fail('Lab tools are switched off for you.');
  return{classId,studentId};
}
// The 🔒 switch entries of one lab tool in one class (open / closed / open by default), cleared when the tool leaves the class,
// so the teacher's "N open" count and the panel never keep a tool that is gone.
function clearSwitch(classId,toolId){
  const base=`multiplayerCenter/workspaces/${WS}/classes/${classId}/itemAccess/`,item=itemOf(toolId),out={};
  for(const k of ['openUntil','closedUntil','defaultOn'])out[base+k+'/'+item]=null;
  return out;
}
async function idsForClass(get,classId){return Object.keys(await get(`${ROOT}byClass/${classId}`)||{}).filter(validToolId)}
const row=(t,extra)=>({id:t.id,item:itemOf(t.id),name:t.name,icon:t.icon||'🧪',lab:t.lab,version:t.version||1,updatedAt:t.updatedAt||0,...(extra||{})});

// Can this teacher open a teacher's preview of the tool? Its builder, staff, or a teacher of one of the tool's classes.
async function canPreview({get,identity,tool,ownerEmail,stagingPassword,classId}){
  if(await isStaff({get,identity,ownerEmail}))return true;
  const teacher=await activeTeacher({get,identity,stagingPassword});
  if(!teacher)return false;
  if(tool.owner===identity.uid)return true;
  return!!classId&&tool.classIds[classId]===true&&teacher.classIds?.[classId]===true;
}
async function canManage({get,identity,tool,ownerEmail,stagingPassword}){
  if(await isStaff({get,identity,ownerEmail}))return true;
  return tool.owner===identity.uid&&!!await builderOf(get,identity.uid)&&!!await activeTeacher({get,identity,stagingPassword});
}

// The classes a teacher teaches, with names (the upload page's class list and the tool helper's classList).
async function myClasses(get,teacher){
  const ids=Object.keys(teacher&&teacher.classIds||{}).filter(k=>teacher.classIds[k]===true&&validId(k)).slice(0,60);
  const out=[];
  for(const id of ids){
    if(await get(`${base}classes/${id}/active`)===false)continue;
    out.push({id,name:cleanText(await get(`${base}classes/${id}/name`),60)||id});
  }
  return out;
}

async function pruneTokens({store,now}){
  const cutoff=Math.floor(now()/1000).toString(36).padStart(9,'0');
  const old=await store.oldKeys(`${ROOT}tokens`,cutoff,50);
  for(const key of old)await store.remove(`${ROOT}tokens/${key}`);
}

// Old days of the save counters (kept 2 days) and of the teacher's "paused today" notes (kept 7 days) are removed as we go.
async function pruneDays({store,now}){
  for(const [path,days] of [[`${ROOT}limits`,2],[`${ROOT}limitHits`,7]]){
    const cutoff=nyDay(now()-days*86400000);
    for(const key of await store.oldKeys(path,cutoff,10))if(key<cutoff)await store.remove(`${path}/${key}`);
  }
}
// A boy saves his work for a tool. Every check is here: his class, the tool is his class's and open now, the key, the size, and
// the limits. Over a limit: {saved:false, paused:true, reason, message} (never an error, so the tool keeps running).
async function saveWork({store,get,identity,body,now}){
  const id=body?.id,key=String(body?.key||''),value=body?.value;
  if(!validToolId(id))throw fail('Choose a valid tool.',400);
  if(!SAVE_KEY.test(key))throw fail('A key is 1 to 40 letters, digits, - or _.',400);
  if(typeof value!=='string')throw fail('There is nothing to save.',400);
  try{JSON.parse(value)}catch(_){throw fail('That value cannot be saved (it is not plain data).',400)}
  const {classId,studentId}=await authorizeStudent(get,identity);
  const tool=await loadTool(get,id);
  if(!tool||tool.classIds[classId]!==true||!await live(get,tool)||!openNow(await classState(get,classId,studentId),{classId,studentId,id,now}))
    throw fail('Your teacher has not opened this tool right now.',403);
  const t=now(),day=nyDay(t);
  let reason='';
  if(Buffer.byteLength(value,'utf8')>SAVE_MAX_BYTES)reason='size';
  let count=0;
  if(!reason){
    const r=await store.transaction(`${ROOT}limits/${day}/${id}/${studentId}`,cur=>{
      reason='';
      const n=Number(cur&&cur.n)||0,last=Number(cur&&cur.last)||0;
      if(t-last<SAVE_GAP_MS){reason='often';return undefined}
      if(n>=SAVES_PER_DAY){reason='daily';return undefined}
      return{n:n+1,last:t};
    });
    if(!reason&&!r.committed)reason='often';
    count=r.committed&&r.value?Number(r.value.n)||0:0;
  }
  if(reason){
    await store.transaction(`${ROOT}limitHits/${day}/${id}`,cur=>({...(cur&&typeof cur==='object'?cur:{}),n:(Number(cur&&cur.n)||0)+1,last:t,[reason]:true}));
    return{saved:false,paused:true,reason,message:PAUSED,retryAfterMs:reason==='often'?SAVE_GAP_MS:null};
  }
  await store.update({[`labWork/${WS}/${classId}/${id}/${studentId}/${key}`]:{v:value,at:t}});
  if(count===1)await pruneDays({store,now});
  return{saved:true,left:Math.max(0,SAVES_PER_DAY-count)};
}

// ---- Class Pointer Interactive, "Each boy gets his own copy": a boy's answers on his own copy of his teacher's activity ----
// The activity is a file in the teacher's own My files (Storage pointerWhiteboards/<teacher uid>/<file>.json, kind interactive);
// the teacher's page sends each boy in the lesson his own copy (class-pointer-prototype/interactive-own.js).
// Records (written and read ONLY here, admin SDK; the database rules give browsers no access to them at all):
//   interactiveWork/<ws>/<class>/<teacher uid>/<file>/<student>/<key>   {v, at}
// A boy saves only his own, only for an activity in the My files of a teacher of HIS class, with the same limits as lab tools
// (counted per boy per activity). He reads back only his own. Only the activity's teacher reads the answers, for his own classes.
const IA_FILE=/^[A-Za-z0-9_-]{1,64}$/;
const iaLimitId=(uid,file)=>'ia_'+uid+'_'+file;
const iaPath=(classId,uid,file)=>`interactiveWork/${WS}/${classId}/${uid}/${file}`;
const iaKnown=new Map(); // teacher uid/file -> time it was seen as an Interactive in his My files (checked again after a minute)
async function iaFileExists(bucket,uid,file,now){
  const k=uid+'/'+file,seen=iaKnown.get(k);
  if(seen&&now()-seen<60000)return true;
  let meta=null;
  try{[meta]=await bucket.file(`pointerWhiteboards/${uid}/${file}.json`).getMetadata()}catch(_){meta=null}
  const ok=!!meta&&!!meta.metadata&&meta.metadata.kind==='interactive';
  if(ok){iaKnown.set(k,now());if(iaKnown.size>2000)iaKnown.delete(iaKnown.keys().next().value)}
  return ok;
}
// The boy (from his sign-in) and the activity's teacher, who must teach the boy's class now.
async function iaStudent(get,identity,body){
  const uid=body?.teacher,file=body?.file;
  if(!validId(uid)||!IA_FILE.test(String(file||'')))throw fail('Choose a valid activity.',400);
  const classId=String(identity.b3ClassId||''),studentId=String(identity.b3StudentId||'');
  if(!validId(classId)||!validId(studentId))throw fail('Sign in as a student of this class.');
  if(await get(`${base}classes/${classId}/active`)===false)throw fail('This class is not active.');
  const member=await get(`${base}classes/${classId}/members/${studentId}`);
  if(!member||member.active===false)throw fail('You are not in this class.');
  const teacher=await get(`${base}teachers/${uid}`);
  if(!teacher||teacher.active!==true||!teacher.classIds||teacher.classIds[classId]!==true)throw fail('This activity is not from your teacher.');
  return{uid,file,classId,studentId};
}
async function iaSave({store,get,bucket,identity,body,now}){
  const key=String(body?.key||''),value=body?.value;
  if(!SAVE_KEY.test(key))throw fail('A key is 1 to 40 letters, digits, - or _.',400);
  if(typeof value!=='string')throw fail('There is nothing to save.',400);
  try{JSON.parse(value)}catch(_){throw fail('That value cannot be saved (it is not plain data).',400)}
  const {uid,file,classId,studentId}=await iaStudent(get,identity,body);
  if(!await iaFileExists(bucket,uid,file,now))throw fail('This activity is not in your teacher’s files any more.',404);
  const t=now(),day=nyDay(t),lid=iaLimitId(uid,file);
  let reason='',count=0;
  if(Buffer.byteLength(value,'utf8')>SAVE_MAX_BYTES)reason='size';
  if(!reason){
    const r=await store.transaction(`${ROOT}limits/${day}/${lid}/${studentId}`,cur=>{
      reason='';
      const n=Number(cur&&cur.n)||0,last=Number(cur&&cur.last)||0;
      if(t-last<SAVE_GAP_MS){reason='often';return undefined}
      if(n>=SAVES_PER_DAY){reason='daily';return undefined}
      return{n:n+1,last:t};
    });
    if(!reason&&!r.committed)reason='often';
    count=r.committed&&r.value?Number(r.value.n)||0:0;
  }
  if(reason){
    await store.transaction(`${ROOT}limitHits/${day}/${lid}`,cur=>({...(cur&&typeof cur==='object'?cur:{}),n:(Number(cur&&cur.n)||0)+1,last:t,[reason]:true}));
    return{saved:false,paused:true,reason,message:PAUSED,retryAfterMs:reason==='often'?SAVE_GAP_MS:null};
  }
  await store.update({[`${iaPath(classId,uid,file)}/${studentId}/${key}`]:{v:value,at:t}});
  if(count===1)await pruneDays({store,now});
  return{saved:true,left:Math.max(0,SAVES_PER_DAY-count)};
}
async function iaLoad({get,identity,body}){
  const key=String(body?.key||'');
  if(!SAVE_KEY.test(key))throw fail('A key is 1 to 40 letters, digits, - or _.',400);
  const {uid,file,classId,studentId}=await iaStudent(get,identity,body);
  const row=await get(`${iaPath(classId,uid,file)}/${studentId}/${key}`);
  return{value:row&&typeof row.v==='string'?row.v:null};
}
// The teacher's answers list for one of HIS activities: every saved value in the classes he teaches.
async function iaWork({get,bucket,identity,body,now,stagingPassword}){
  const file=String(body?.file||'');
  if(!IA_FILE.test(file))throw fail('Choose a valid activity.',400);
  const teacher=await activeTeacher({get,identity,stagingPassword});
  if(!teacher)throw fail('Teacher sign-in required.');
  if(!await iaFileExists(bucket,identity.uid,file,now))throw fail('This activity is not in your My files.',404);
  const out=[];
  for(const c of await myClasses(get,teacher)){
    const boys=await get(iaPath(c.id,identity.uid,file));
    if(!boys||typeof boys!=='object')continue;
    const names={};for(const s of await roster({get,classId:c.id}))names[s.id]=s.name;
    for(const sid of Object.keys(boys).filter(validId))for(const key of Object.keys(boys[sid]||{}).filter(k=>SAVE_KEY.test(k))){
      const row=boys[sid][key]||{};
      if(typeof row.v!=='string')continue;
      out.push({classId:c.id,className:c.name,studentId:sid,name:names[sid]||sid,key,value:row.v,at:Number(row.at)||0});
    }
  }
  return{work:out.slice(0,5000)};
}

const ACTIONS=['me','mine','lab','forClass','open','check','save','upload','update','delete','classList','builders','setBuilder','switchOff','iaSave','iaLoad','iaWork'];
async function handle({body,identity,store,bucket,ownerEmail,stagingPassword,host,now=Date.now,random=n=>crypto.randomBytes(n),log}){
  const get=store.get;
  const action=String(body?.action||'');
  if(!ACTIONS.includes(action))throw fail('Unknown request.',400);
  if(!identity||!identity.uid)throw fail('Sign-in required.',401);
  if(log&&action!=='check'&&action!=='save'&&action!=='iaSave'&&action!=='iaLoad')log({action,uid:identity.uid});
  const student=isStudent(identity);
  const ctx={get,identity,ownerEmail,stagingPassword};

  // ---- Class Pointer Interactive answers (own copies) ----
  if(action==='iaSave'||action==='iaLoad'){
    if(!student)throw fail('Only a student saves answers here.');
    return action==='iaSave'?iaSave({store,get,bucket,identity,body,now}):iaLoad({get,identity,body});
  }
  if(action==='iaWork'){
    if(student)throw fail('Only the activity’s teacher sees the answers.');
    return iaWork({get,bucket,identity,body,now,stagingPassword});
  }

  // ---- The owner's / admins' switches ----
  if(action==='builders'||action==='setBuilder'||action==='switchOff'){
    if(!await isStaff(ctx))throw fail('Only the office can do that.');
    if(action==='builders'){
      const all=await get(`${ROOT}builders`)||{};
      const out={};
      for(const uid of Object.keys(all).filter(validId))if(all[uid]&&all[uid].active===true&&validLab(all[uid].lab))out[uid]={lab:all[uid].lab,name:cleanText(all[uid].name,60)};
      return{builders:out};
    }
    if(action==='switchOff'){
      const tool=await loadTool(get,body?.id);
      if(!tool)throw fail('That tool does not exist.',404);
      if(typeof body?.off!=='boolean')throw fail('Choose on or off.',400);
      await store.update({[`${ROOT}off/${tool.id}`]:body.off?{disabled:true,by:identity.uid,at:now()}:null});
      return{off:body.off};
    }
    // setBuilder {uid, lab, on}
    const uid=body?.uid;
    if(!validId(uid))throw fail('Choose a teacher.',400);
    const current=await get(`${ROOT}builders/${uid}`);
    if(body?.on!==true){
      const updates={[`${ROOT}builders/${uid}/active`]:false};
      // The lab name stays his (so nobody else takes over his links); his tools stay but nobody can open them.
      if(!current)return{on:false};
      await store.update(updates);
      return{on:false};
    }
    const lab=String(body?.lab||'').trim().toLowerCase();
    if(!validLab(lab))throw fail('A lab name is 1 to 24 small letters, digits or dashes, like b5.',400);
    const teacher=await get(`${base}teachers/${uid}`);
    if(!teacher)throw fail('That teacher has not signed in yet. Ask him to sign in once, then try again.',404);
    const holder=await get(`${ROOT}slugs/${lab}`);
    if(holder&&holder!==uid)throw fail('Another teacher already has the lab name '+lab+'.',409);
    const updates={[`${ROOT}slugs/${lab}`]:uid,[`${ROOT}builders/${uid}`]:{lab,active:true,name:cleanText(teacher.name||body?.name||'',60),at:now(),by:identity.uid}};
    // Renaming a lab: the old name is let go, and his tools move to the new name.
    if(current&&validLab(current.lab)&&current.lab!==lab&&await get(`${ROOT}slugs/${current.lab}`)===uid){
      updates[`${ROOT}slugs/${current.lab}`]=null;
      for(const id of Object.keys(await get(`${ROOT}byOwner/${uid}`)||{}).filter(validToolId))updates[`${ROOT}tools/${id}/lab`]=lab;
    }
    await store.update(updates);
    return{on:true,lab};
  }

  // ---- What a page needs to know about the person ----
  if(action==='me'){
    if(student){const {classId}=await authorizeStudent(get,identity);return{role:'student',classId}}
    const teacher=await activeTeacher(ctx);
    const staff=await isStaff(ctx);
    // "Am I a builder?" is asked by every Teacher Home visit: anyone else simply gets "no" (not an error), and nothing more.
    if(!teacher&&!staff)return{role:null,staff:false,builder:null};
    const b=await builderOf(get,identity.uid);
    return{role:'teacher',staff,builder:b?{lab:b.lab}:null};
  }

  // ---- Tools of one class (home page tiles, the 🔒 panel) ----
  if(action==='forClass'){
    let classId,studentId=null;
    if(student)({classId,studentId}=await authorizeStudent(get,identity));
    else{classId=body?.classId;await authorize({get,identity,classId,ownerEmail,stagingPassword})}
    const state=student?await classState(get,classId,studentId):null;
    const rows=[];
    for(const id of await idsForClass(get,classId)){
      const t=await loadTool(get,id);
      if(!t||t.classIds[classId]!==true||!await live(get,t))continue;
      rows.push(row(t,student?{open:openNow(state,{classId,studentId,id,now})}:{}));
    }
    rows.sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
    return{classId,tools:rows.slice(0,MAX_PER_CLASS)};
  }

  // ---- One lab's page (sols.tools/labs/<lab>) ----
  if(action==='lab'){
    const lab=String(body?.lab||'').toLowerCase();
    if(!validLab(lab))throw fail('There is no lab with that name.',404);
    const uid=await get(`${ROOT}slugs/${lab}`);
    const b=uid?await builderOf(get,uid):null;
    if(!b)throw fail('This lab is not open.',404);
    const ids=Object.keys(await get(`${ROOT}byOwner/${b.uid}`)||{}).filter(validToolId);
    const tools=[];
    if(student){
      const {classId,studentId}=await authorizeStudent(get,identity);
      const state=await classState(get,classId,studentId);
      for(const id of ids){const t=await loadTool(get,id);if(t&&!t.disabled&&t.classIds[classId]===true)tools.push(row(t,{open:openNow(state,{classId,studentId,id,now})}))}
      if(!tools.length)throw fail('This lab has no tools for your class.',404);
      return{lab,teacher:b.name,role:'student',tools};
    }
    const staff=await isStaff(ctx);
    const teacher=await activeTeacher(ctx);
    if(!staff&&!teacher)throw fail('Teacher sign-in required.');
    const mine=b.uid===identity.uid;
    for(const id of ids){
      const t=await loadTool(get,id);
      if(!t)continue;
      const classIds=Object.keys(t.classIds).filter(c=>t.classIds[c]===true);
      if(staff||mine||classIds.some(c=>teacher&&teacher.classIds?.[c]===true))tools.push(row(t,{classIds,disabled:t.disabled}));
    }
    if(!tools.length&&!mine&&!staff)throw fail('This lab has no tools for your classes.',404);
    return{lab,teacher:b.name,role:'teacher',mine,tools};
  }

  // ---- Open a tool / is it still open? ----
  if(action==='save'){
    if(!student)throw fail('A teacher\'s saves are kept only in his own page.',403);
    return await saveWork({store,get,identity,body,now});
  }
  if(action==='open'||action==='check'){
    const id=body?.id;
    if(!validToolId(id))throw fail('Choose a valid tool.',400);
    const tool=await loadTool(get,id);
    if(student){
      const {classId,studentId}=await authorizeStudent(get,identity);
      const state=await classState(get,classId,studentId);
      const ok=!!tool&&tool.classIds[classId]===true&&await live(get,tool)&&openNow(state,{classId,studentId,id,now});
      // Open only by "Allow now" during a class lock: the tool's page then also lifts the per-tool lock the big LOCK button set.
      const allowed=ok&&!state.oneLock&&lockAllow.allowedThroughLock({item:itemOf(id),classId,settings:state.settings,classRow:{access:state.access,siteEnabled:state.siteEnabled,schedule:state.schedule},itemAccess:state.itemAccess,date:new Date(now())});
      if(action==='check')return allowed?{open:ok,allowed}:{open:ok};
      if(!ok)throw fail(tool&&tool.classIds[classId]===true?'Your teacher has not opened this tool right now.':'That tool is not available.',tool?403:404);
      const profile=await get(`b3Games/students/${studentId}/profile`);
      const className=cleanText(await get(`${base}classes/${classId}/name`),60)||classId;
      const pass=await issue({store,now,random,host,tool,entry:{classId,studentId,uid:identity.uid},me:{role:'student',firstName:firstName(profile&&profile.name),classId,className}});
      return allowed?{...pass,allowed}:pass;
    }
    const classId=body?.classId?String(body.classId):'';
    const ok=!!tool&&await canPreview({get,identity,tool,ownerEmail,stagingPassword,classId});
    if(action==='check')return{open:ok&&!tool.disabled};
    if(!ok)throw fail('That tool is not available.',404);
    if(tool.disabled)throw fail('The office has switched this tool off.',403);
    const teacher=await get(`${base}teachers/${identity.uid}`);
    return await issue({store,now,random,host,tool,entry:{preview:true,uid:identity.uid,classId:classId||''},me:{role:'teacher',firstName:firstName(teacher&&teacher.name||identity.name),mine:tool.owner===identity.uid}});
  }

  if(student)throw fail('Only a teacher can do that.');

  // ---- The tool helper's class list: the teacher's own classes and their boys (never another teacher's) ----
  if(action==='classList'){
    const teacher=await activeTeacher(ctx);
    if(!teacher)throw fail('Teacher sign-in required.');
    const classes=await myClasses(get,teacher);
    for(const c of classes)c.students=(await roster({get,classId:c.id})).map(s=>({id:s.id,name:s.name}));
    return{classes};
  }

  // ---- The builder's own tools ----
  if(action==='mine'){
    const b=await requireBuilder(ctx);
    const teacher=await get(`${base}teachers/${identity.uid}`);
    const tools=[],day=nyDay(now());
    for(const id of Object.keys(await get(`${ROOT}byOwner/${identity.uid}`)||{}).filter(validToolId)){
      const t=await loadTool(get,id);
      if(!t)continue;
      // Saves refused today by a limit (too often / 500 a day / over 100 KB), so he can fix his tool.
      const hit=await get(`${ROOT}limitHits/${day}/${id}`);
      const limitToday=hit&&Number(hit.n)>0?{n:Number(hit.n),often:hit.often===true,daily:hit.daily===true,size:hit.size===true}:null;
      tools.push(row(t,{classIds:Object.keys(t.classIds).filter(c=>t.classIds[c]===true),disabled:t.disabled,size:t.size||0,limitToday}));
    }
    tools.sort((a,b)=>b.updatedAt-a.updatedAt);
    return{lab:b.lab,tools,classes:await myClasses(get,teacher),maxBytes:5*1024*1024,maxTools:MAX_TOOLS};
  }

  if(action==='upload'){
    await requireBuilder(ctx);
    const classIds=await checkClasses(ctx,body?.classIds);
    const html=body?.html;
    checkHtml(html);
    const size=Buffer.byteLength(html,'utf8');
    if(size>5*1024*1024)throw fail('That tool is bigger than 5 MB. Use smaller pictures and try again.',413);
    const name=cleanText(body?.name,60);
    if(!name)throw fail('Give the tool a name.',400);
    const icon=cleanText(body?.icon,16)||'🧪';
    const b=await builderOf(get,identity.uid);
    let id=body?.id,existing=null;
    if(id!==undefined&&id!==null&&id!==''){
      existing=await loadTool(get,id);
      if(!existing||existing.owner!==identity.uid)throw fail('You can only replace your own tools.',404);
    }else{
      if(Object.keys(await get(`${ROOT}byOwner/${identity.uid}`)||{}).length>=MAX_TOOLS)throw fail('You already have '+MAX_TOOLS+' tools. Delete one first.',409);
      do{id=newToolId(random)}while(await get(`${ROOT}tools/${id}`));
    }
    for(const c of classIds)if((await idsForClass(get,c)).filter(x=>x!==id).length>=MAX_PER_CLASS)throw fail('That class already has '+MAX_PER_CLASS+' lab tools.',409);
    const stamp=now(),version=(existing?Number(existing.version)||0:0)+1;
    const hash=crypto.createHash('sha256').update(html,'utf8').digest('hex');
    await bucket.file(`teacherLabs/${id}.html`).save(Buffer.from(html,'utf8'),{resumable:false,contentType:'text/html; charset=utf-8',metadata:{cacheControl:'no-store'}});
    const updates={
      [`${ROOT}tools/${id}`]:{owner:identity.uid,lab:b.lab,name,icon,classIds:Object.fromEntries(classIds.map(c=>[c,true])),version,size,hash,createdAt:existing?existing.createdAt||stamp:stamp,updatedAt:stamp},
      [`${ROOT}byOwner/${identity.uid}/${id}`]:true
    };
    for(const c of classIds)updates[`${ROOT}byClass/${c}/${id}`]=true;
    if(existing)for(const c of Object.keys(existing.classIds))if(!classIds.includes(c)){updates[`${ROOT}byClass/${c}/${id}`]=null;Object.assign(updates,clearSwitch(c,id))}
    await store.update(updates);
    return{id,item:itemOf(id),version,size,replaced:!!existing};
  }

  // update / delete: one existing tool
  const tool=await loadTool(get,body?.id);
  if(!tool||!await canManage({get,identity,tool,ownerEmail,stagingPassword}))throw fail('You can only change your own tools.',404);
  if(action==='delete'){
    // The boys' saved work in labWork/ is kept (the rules stop new saves at once, because the tool leaves byClass).
    const updates={[`${ROOT}tools/${tool.id}`]:null,[`${ROOT}byOwner/${tool.owner}/${tool.id}`]:null,[`${ROOT}off/${tool.id}`]:null};
    for(const c of Object.keys(tool.classIds)){updates[`${ROOT}byClass/${c}/${tool.id}`]=null;Object.assign(updates,clearSwitch(c,tool.id))}
    await store.update(updates);
    await bucket.file(`teacherLabs/${tool.id}.html`).delete({ignoreNotFound:true}).catch(()=>{});
    return{deleted:true};
  }
  // update: name, icon, classIds
  const next={...tool};delete next.id;delete next.disabled;
  const updates={};
  if(body.name!==undefined){const name=cleanText(body.name,60);if(!name)throw fail('Give the tool a name.',400);next.name=name}
  if(body.icon!==undefined)next.icon=cleanText(body.icon,16)||'🧪';
  if(body.classIds!==undefined){
    const classIds=await checkClasses(ctx,body.classIds);
    for(const c of classIds)if(tool.classIds[c]!==true&&(await idsForClass(get,c)).length>=MAX_PER_CLASS)throw fail('That class already has '+MAX_PER_CLASS+' lab tools.',409);
    for(const c of Object.keys(tool.classIds))if(!classIds.includes(c)){updates[`${ROOT}byClass/${c}/${tool.id}`]=null;Object.assign(updates,clearSwitch(c,tool.id))}
    for(const c of classIds)updates[`${ROOT}byClass/${c}/${tool.id}`]=true;
    next.classIds=Object.fromEntries(classIds.map(c=>[c,true]));
  }
  next.updatedAt=now();
  updates[`${ROOT}tools/${tool.id}`]=next;
  await store.update(updates);
  return{updated:true};
}

// A builder may only pick classes he teaches (the owner / an admin may pick any class).
async function checkClasses(ctx,list){
  const classIds=[...new Set(Array.isArray(list)?list:[])];
  if(!classIds.length||classIds.length>MAX_CLASSES)throw fail('Choose at least one of your classes.',400);
  for(const c of classIds)await authorize({get:ctx.get,identity:ctx.identity,classId:c,ownerEmail:ctx.ownerEmail,stagingPassword:ctx.stagingPassword});
  return classIds;
}

async function issue({store,now,random,host,tool,entry,me}){
  await pruneTokens({store,now}).catch(()=>{});
  const exp=Math.floor(now()/1000)+TOKEN_SECONDS;
  const token=exp.toString(36).padStart(9,'0')+random(24).toString('base64url');
  await store.set(`${ROOT}tokens/${token}`,{id:tool.id,exp,...entry});
  return{url:`${host}/a/${tool.id}/?t=${token}`,expiresInSeconds:TOKEN_SECONDS,name:tool.name,icon:tool.icon||'🧪',lab:tool.lab,item:itemOf(tool.id),me};
}

// The separate add-ons address calls this for /a/lb_<id>/?t=<token> (through classActivityServe). Same rules as Class Activities:
// only inside a frame, single use, and everything is checked again now (switched off, taken off the class, closed, locked).
async function serve({id,token,store,bucket,now=Date.now,fetchDest=''}){
  if(!validToolId(id)||typeof token!=='string'||!TOKEN.test(token))return{status:404};
  if(fetchDest&&String(fetchDest).toLowerCase()!=='iframe')return{status:404};
  const get=store.get;
  const entry=await get(`${ROOT}tokens/${token}`);
  if(!entry||entry.id!==id||!(Number(entry.exp)>Math.floor(now()/1000)))return{status:404};
  const tool=await loadTool(get,id);
  if(!tool||tool.disabled)return{status:404};
  if(!entry.preview){
    const classId=String(entry.classId||''),studentId=String(entry.studentId||'');
    if(!validId(classId)||!validId(studentId)||tool.classIds[classId]!==true||!await live(get,tool))return{status:404};
    if(await get(`${base}classes/${classId}/active`)===false)return{status:404};
    const member=await get(`${base}classes/${classId}/members/${studentId}`);
    if(!member||member.active===false)return{status:404};
    if(!openNow(await classState(get,classId,studentId),{classId,studentId,id,now}))return{status:404};
  }
  const [data]=await bucket.file(`teacherLabs/${id}.html`).download().catch(()=>[null]);
  if(!data)return{status:404};
  const taken=await store.take(`${ROOT}tokens/${token}`);
  if(!taken||taken.id!==id)return{status:404};
  return{status:200,html:mirror.inject(data)};
}

module.exports={SAVE_GAP_MS,SAVES_PER_DAY,SAVE_MAX_BYTES,IA_FILE,nyDay,handle,serve,validToolId,validLab,itemOf,TOOL_ID,LAB,MAX_TOOLS,MAX_PER_CLASS,RESERVED};
