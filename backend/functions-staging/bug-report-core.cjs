'use strict';
// "Report a bug" button (HIGH RISK: it stores screenshots and who was signed in; all of it is private).
//   • Anyone on a sols.tools page can send a report. The browser sends what it captured by itself (page, screenshot,
//     last minute of taps, browser errors, failed requests) plus an optional one-tap reason and a short voice note.
//   • Where it is saved: b3BugReports/ in the Realtime Database, written ONLY by this server code (admin access).
//     The database rules do not mention b3BugReports, so the root rule (".read": false, ".write": false) keeps every
//     browser out. No rules change is needed or made.
//   • Routing: a STUDENT's report goes to their teacher first (status "pending_teacher"). The teacher sees a list and
//     can forward it to the owner or dismiss it. A teacher's, principal's, admin's or signed-out visitor's report goes
//     straight to the owner ("forwarded"). The owner (or a site admin) sees every report in one inbox.
//   • The class a student belongs to comes from their sign-in, never from the request. Nobody can read another
//     class's reports: a teacher only reaches reports of students of classes assigned to them.
//   • Never stored: typed text, password fields, query strings of addresses, sign-in tokens. The browser leaves
//     those out and this file cleans everything again before saving.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const WS='b3-2026';
const base=`b3Games/workspaces/${WS}/`;
const ROOT='b3BugReports';
const ID=/^[-A-Za-z0-9_]{1,64}$/;
const REASONS=['didnt-work','stuck','looks-wrong'];
const STATUSES=['pending_teacher','forwarded','dismissed','resolved'];
const LIMITS={shotChars:420000,audioChars:650000,clicks:40,errors:20,requests:20,perHourSigned:12,perHourStudent:3,studentGapMs:120000,perHourVisitor:40,list:300,perClassList:100};
const SHOT=/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
const AUDIO=/^data:audio\/(?:webm|ogg|mp4|mpeg|wav|x-m4a|aac)(?:;codecs=[A-Za-z0-9.,=-]{1,30})?;base64,[A-Za-z0-9+/]+=*$/;
const fail=(message,code=403)=>Object.assign(new Error(message),{code});
const clean=(value,max)=>String(value==null?'':value).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const validId=v=>typeof v==='string'&&ID.test(v);
const int=(v,min,max,fallback=0)=>{const n=Math.round(Number(v));return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback};

// Anything that looks like a sign-in token or a long secret is removed from free text (error messages, labels).
function scrub(value,max){
  return clean(value,max*2)
    .replace(/(bearer|token|passcode|password|pin)\s*[:=]?\s*\S+/gi,'$1 [removed]')
    .replace(/[A-Za-z0-9_-]{32,}/g,'[removed]')
    .slice(0,max);
}
// A tap is kept ONLY as its shape: element kind, #id and [type]/[role=...], e.g. button#go, input#name[text].
// Visible text, aria-labels and titles are dropped, because they carry boys' and teachers' names. Old copies of
// report-bug.js (cached in browsers) still send 'button#x "Ask <name> to share"', so the server cuts it here too.
function tapShape(value){
  const m=/^([a-z][a-z0-9-]{0,19})(#[A-Za-z0-9_-]{1,30})?((?:\[[a-z-]{1,20}(?:=[a-z-]{1,20})?\]){0,2})( \(private field\))?/.exec(String(value==null?'':value).trim());
  return m?m[0].replace(/[A-Za-z0-9_-]{32,}/g,'[removed]').slice(0,70):'';
}
// An address without its query string or hash (they can carry tickets and codes).
function cleanUrl(value,max=160){
  let text=String(value==null?'':value).trim();
  try{const u=new URL(text,'https://sols.tools');text=(u.origin==='https://sols.tools'||/(^|\.)sols\.tools$|\.web\.app$|\.firebaseapp\.com$|^localhost$/.test(u.hostname)?u.pathname:u.origin+u.pathname)}catch(_){text=text.split(/[?#]/)[0]}
  return scrub(text.split(/[?#]/)[0],max);
}

// What the browser captured, cleaned and size-limited (pure; tested).
function cleanReport(input){
  const r=input&&typeof input==='object'?input:{};
  const list=(value,max)=>Array.isArray(value)?value.slice(-max):[];
  const page=r.page&&typeof r.page==='object'?r.page:{};
  const view=r.viewport&&typeof r.viewport==='object'?r.viewport:{};
  return{
    reason:REASONS.includes(r.reason)?r.reason:'',
    page:{path:cleanUrl(page.path||page.url,200),title:scrub(page.title,100)},
    classHint:validId(r.classHint)?r.classHint:'',
    viewport:{w:int(view.w,0,10000),h:int(view.h,0,10000),dpr:int(view.dpr,1,5,1)},
    ua:clean(r.ua,200),lang:clean(r.lang,20),
    clicks:list(r.clicks,LIMITS.clicks).map(c=>({t:int(c&&c.t,0,3600),what:tapShape(c&&c.what),path:cleanUrl(c&&c.path,120)})),
    errors:list(r.errors,LIMITS.errors).map(e=>({t:int(e&&e.t,0,3600),msg:scrub(e&&e.msg,240),src:cleanUrl(e&&e.src,120),line:int(e&&e.line,0,10000000)})),
    requests:list(r.requests,LIMITS.requests).map(q=>({t:int(q&&q.t,0,3600),method:clean(q&&q.method,8).toUpperCase(),url:cleanUrl(q&&q.url,160),status:int(q&&q.status,0,999),ms:int(q&&q.ms,0,600000)})),
    screenshotMissing:r.screenshotMissing===true
  };
}
function cleanShot(value){
  if(value==null||value==='')return '';
  if(typeof value!=='string'||value.length>LIMITS.shotChars||!SHOT.test(value))throw fail('The screenshot is not valid or is too big.',400);
  return value;
}
function cleanAudio(value){
  if(value==null||value==='')return '';
  if(typeof value!=='string'||value.length>LIMITS.audioChars||!AUDIO.test(value))throw fail('The voice note is not valid or is too long.',400);
  return value;
}

// ---- who is asking ----
// 'student' | 'owner' | 'admin' | 'teacher' (assigned to at least one class) | 'user' (signed in, no teacher record) | 'visitor'
async function whoIs({get,identity,ownerEmail}){
  if(!identity||!identity.uid)return{kind:'visitor'};
  if(identity.b3StudentRole==='student'){
    const classId=String(identity.b3ClassId||''),studentId=String(identity.b3StudentId||'');
    return{kind:'student',classId:validId(classId)?classId:'',studentId:validId(studentId)?studentId:''};
  }
  if(identity.firebase&&identity.firebase.sign_in_provider==='anonymous')return{kind:'visitor'};
  const owner=!!ownerEmail&&String(identity.email||'').toLowerCase()===ownerEmail&&identity.email_verified===true;
  if(owner)return{kind:'owner'};
  if(await get(`b3Games/admins/${identity.uid}/active`)===true)return{kind:'admin'};
  const teacher=await get(`${base}teachers/${identity.uid}`);
  if(teacher&&teacher.active===true){
    const classIds=Object.keys(teacher.classIds||{}).filter(id=>teacher.classIds[id]===true&&validId(id));
    return{kind:'teacher',classIds,name:clean(teacher.name||teacher.displayName,60)};
  }
  return{kind:'user'};
}
const isOwnerLike=who=>who.kind==='owner'||who.kind==='admin';

// Teachers who would receive a student's report: active teachers assigned to that class.
async function teachersOf({get,classId}){
  if(!validId(classId))return[];
  const all=await get(`${base}teachers`)||{};
  return Object.keys(all).filter(uid=>{const t=all[uid];return t&&t.active===true&&t.classIds&&t.classIds[classId]===true});
}

async function submit({body,identity,store,ownerEmail,now,newId}){
  const who=await whoIs({get:store.get,identity,ownerEmail});
  const report=cleanReport(body&&body.report);
  const shot=cleanShot(body&&body.screenshot);
  const audio=who.kind==='visitor'?'':cleanAudio(body&&body.audio); // a signed-out visitor cannot attach a voice note
  // Limits, so one stuck button, a boy testing the button, or a script cannot fill the inbox.
  //  - a boy: one report every 2 minutes and at most 3 an hour (counted by his student id, so a second device does not help);
  //  - a signed-in adult: 12 an hour; a signed-out visitor: 40 an hour.
  const nowMs=now(),hour=Math.floor(nowMs/3600000);
  const studentKey=who.kind==='student'&&who.studentId?who.studentId:'';
  if(studentKey){
    const gapOk=store.claimGap?await store.claimGap(`${ROOT}/limits/lastStudent/${studentKey}`,nowMs,LIMITS.studentGapMs):true;
    if(!gapOk)throw Object.assign(fail('We already got your report, thank you.',429),{already:true});
  }
  const limitPath=who.kind==='visitor'?`${ROOT}/limits/visitor/${hour}`:studentKey?`${ROOT}/limits/student/${studentKey}/${hour}`:`${ROOT}/limits/uid/${identity.uid}/${hour}`;
  const cap=who.kind==='visitor'?LIMITS.perHourVisitor:studentKey?LIMITS.perHourStudent:LIMITS.perHourSigned;
  const allowed=await store.increment(limitPath,cap);
  if(!allowed)throw Object.assign(fail(studentKey?'We already got your reports, thank you. Please try again later.':'You have sent a lot of reports. Please wait a little before sending another.',429),{already:!!studentKey});

  let status='forwarded',classId='',studentId='',studentName='',className='',sendTo=[];
  const record={source:who.kind==='student'?'student':(who.kind==='visitor'?'visitor':'adult'),role:who.kind};
  if(who.kind==='student'){
    classId=who.classId;studentId=who.studentId;
    let member=null;
    if(classId&&studentId&&await store.get(`${base}classes/${classId}/active`)!==false)member=await store.get(`${base}classes/${classId}/members/${studentId}`);
    const verified=!!member&&member.active!==false;
    if(verified){
      const profile=await store.get(`b3Games/students/${studentId}/profile`);
      studentName=clean((profile&&profile.name)||member.name||studentId,60);
      className=clean(await store.get(`${base}classes/${classId}/name`),60);
      sendTo=await teachersOf({get:store.get,classId});
      if(sendTo.length)status='pending_teacher';
    }else{record.unverified=true;classId=classId||'';}
  }else{
    classId=report.classHint; // only a hint for adults and visitors: it is shown, never used to decide who can read
    if(identity&&identity.uid){record.name=clean(identity.name||who.name||'',60);record.email=clean(identity.email||'',120)}
  }
  const id=newId();
  const meta={
    id,at:now(),source:record.source,role:record.role,status,
    classId:classId||'',className,studentId,studentName,
    uid:identity&&identity.uid?identity.uid:'',name:record.name||'',email:record.email||'',
    unverified:!!record.unverified,
    reason:report.reason,page:report.page,viewport:report.viewport,ua:report.ua,lang:report.lang,
    clicks:report.clicks,errors:report.errors,requests:report.requests,
    hasShot:!!shot,hasAudio:!!audio,screenshotMissing:report.screenshotMissing
  };
  // Pictures and sound first, then the report itself, so a listed report is always complete.
  if(shot)await store.set(`${ROOT}/shots/${id}`,shot);
  if(audio)await store.set(`${ROOT}/audio/${id}`,audio);
  await store.set(`${ROOT}/reports/${id}`,meta);
  if(record.source==='student'&&!record.unverified&&classId)await store.set(`${ROOT}/byClass/${classId}/${id}`,true); // the teachers' list of this class
  return{ok:true,id,routedTo:status==='pending_teacher'?'teacher':'owner'};
}

async function listReports({body,identity,store,ownerEmail}){
  const who=await whoIs({get:store.get,identity,ownerEmail});
  if(!isOwnerLike(who)&&who.kind!=='teacher')throw fail('Only a teacher or the owner can read reports.');
  const wanted=STATUSES.includes(body&&body.status)?body.status:'';
  let rows=[];
  if(isOwnerLike(who)){
    const all=await store.lastChildren(`${ROOT}/reports`,LIMITS.list)||{};
    rows=Object.keys(all).map(key=>all[key]);
  }else{
    const ids=new Set();
    for(const classId of who.classIds){
      const index=await store.lastChildren(`${ROOT}/byClass/${classId}`,LIMITS.perClassList)||{};
      Object.keys(index).forEach(id=>validId(id)&&ids.add(id));
    }
    const got=await Promise.all([...ids].slice(-LIMITS.list).map(id=>store.get(`${ROOT}/reports/${id}`)));
    rows=got.filter(m=>m&&m.source==='student'&&who.classIds.includes(m.classId));
  }
  const counts={pending_teacher:0,forwarded:0,dismissed:0,resolved:0};
  rows.forEach(m=>{if(counts[m.status]!==undefined)counts[m.status]+=1});
  rows=rows.filter(m=>!wanted||m.status===wanted).sort((a,b)=>(b.at||0)-(a.at||0));
  return{role:who.kind,counts,reports:rows.map(m=>({...m,clicks:undefined,errors:(m.errors||[]).length,requests:(m.requests||[]).length,clickCount:(m.clicks||[]).length}))};
}

async function loadVisible({id,who,store}){
  if(!validId(id))throw fail('Choose a report.',400);
  const meta=await store.get(`${ROOT}/reports/${id}`);
  if(!meta)throw fail('That report is not there.',404);
  if(isOwnerLike(who))return meta;
  if(who.kind==='teacher'&&meta.source==='student'&&meta.classId&&who.classIds.includes(meta.classId))return meta;
  throw fail('That report is not for you.');
}

async function getReport({body,identity,store,ownerEmail}){
  const who=await whoIs({get:store.get,identity,ownerEmail});
  if(!isOwnerLike(who)&&who.kind!=='teacher')throw fail('Only a teacher or the owner can read reports.');
  const meta=await loadVisible({id:body&&body.id,who,store});
  const shot=meta.hasShot?await store.get(`${ROOT}/shots/${meta.id}`):'';
  const audio=meta.hasAudio?await store.get(`${ROOT}/audio/${meta.id}`):'';
  return{report:meta,screenshot:shot||'',audio:audio||''};
}

// forward | dismiss | resolve | reopen
async function setStatus({body,identity,store,ownerEmail,now}){
  const who=await whoIs({get:store.get,identity,ownerEmail});
  if(!isOwnerLike(who)&&who.kind!=='teacher')throw fail('Only a teacher or the owner can do that.');
  const action=String(body&&body.action||'');
  const meta=await loadVisible({id:body&&body.id,who,store});
  let next;
  if(who.kind==='teacher'){
    // A teacher decides only about a student's report that is waiting for them.
    if(meta.status!=='pending_teacher')throw fail('That report was already handled.',409);
    next=action==='forward'?'forwarded':action==='dismiss'?'dismissed':null;
  }else{
    next=action==='forward'?'forwarded':action==='dismiss'?'dismissed':action==='resolve'?'resolved':action==='reopen'?'forwarded':null;
  }
  if(!next)throw fail('Unknown request.',400);
  const patch={status:next,handledAt:now(),handledBy:identity.uid,handledByRole:who.kind,note:clean(body&&body.note,200)};
  await store.update(`${ROOT}/reports/${meta.id}`,patch);
  return{ok:true,status:next};
}

async function handle({body,identity,store,ownerEmail,now=Date.now,newId,log}){
  const action=String(body&&body.action||'');
  if(!['submit','list','get','forward','dismiss','resolve','reopen'].includes(action))throw fail('Unknown request.',400);
  if(log)log({action,uid:identity&&identity.uid?identity.uid:''});
  if(action==='submit')return submit({body,identity,store,ownerEmail,now,newId});
  if(!identity||!identity.uid)throw fail('Sign in first.',401);
  if(action==='list')return listReports({body,identity,store,ownerEmail});
  if(action==='get')return getReport({body,identity,store,ownerEmail});
  return setStatus({body,identity,store,ownerEmail,now});
}

module.exports={handle,submit,cleanReport,tapShape,cleanShot,cleanAudio,cleanUrl,scrub,whoIs,LIMITS,REASONS,STATUSES,ROOT};
