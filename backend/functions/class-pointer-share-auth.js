'use strict';
// Authenticated, class-scoped authorizations for future embedded activity sharing.
// This endpoint does not capture screens or create WebRTC connections.
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const crypto=require('node:crypto');
const {readPasscode,key,equal}=require('./student-passcodes.cjs');
const {featureLockedForClass}=require('./student-locks-core.cjs');
if(!admin.apps.length)admin.initializeApp();
const validRoom=s=>typeof s==='string'&&/^class-pointer-[a-f0-9-]{36}$/.test(s);
const validId=s=>key(s);
// Is this lesson record live right now? Not older than 4 hours, teacher's heartbeat within 3 minutes, teacher not offline for 2+
// minutes (game-gate.js lessonIsLive uses the same numbers).
function lessonLive(row,now){
 if(!row||typeof row!=='object'||!Number.isFinite(row.createdAt)||now-row.createdAt>=14400000)return false;
 if(Number.isFinite(row.teacherOfflineAt)&&now-row.teacherOfflineAt>=120000)return false;
 if(Number.isFinite(row.lastSeenAt)&&now-row.lastSeenAt>=180000)return false;
 return true;
}
const error=(code,message)=>{throw Object.assign(new Error(message),{code})};
// Only these values are ever stored from a failure-log record; anything else is dropped. Mirrors class-pointer-prototype/link-log.js.
const LINK_CODES=['no-internet','sign-in-rejected','not-in-class','lesson-list-blocked','lesson-list-error','relay-unreachable','teacher-unreachable','peer-error','ticket-401','ticket-403','ticket-429','ticket-5xx','ticket-other','removed','elsewhere','full','teacher-refused','dropped','lesson-moved','joining','other'];
const LINK_OUTCOMES=['connected','page-closed','still-trying','lesson-over'];
const LINK_BROWSERS=['chrome','edge','firefox','safari','other'];
function cleanLinkLog(b){
 const int=(v,max)=>Number.isFinite(Number(v))?Math.min(max,Math.max(0,Math.round(Number(v)))):null;
 const ms=int(b.ms,3600000);
 if(ms===null||!LINK_OUTCOMES.includes(b.out)||!LINK_CODES.includes(b.first)||!LINK_CODES.includes(b.last))return null;
 const reasons={};
 if(b.reasons&&typeof b.reasons==='object')for(const code of Object.keys(b.reasons).slice(0,8)){
  if(LINK_CODES.includes(code)){const v=int(b.reasons[code],3600000);if(v!==null)reasons[code]=v}
 }
 const hex=(s,n)=>typeof s==='string'&&new RegExp('^[a-f0-9]{1,'+n+'}$').test(s)?s:'';
 return {
  ep:hex(b.ep,16),anon:hex(b.anon,16),ms,out:b.out,first:b.first,last:b.last,reasons,
  cls:typeof b.cls==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(b.cls)?b.cls:'unknown',
  v:typeof b.v==='string'?b.v.replace(/[^A-Za-z0-9._-]/g,'').slice(0,24):'',
  ua:LINK_BROWSERS.includes(b.ua)?b.ua:'other',mobile:b.mobile===true
 };
}
exports.cleanLinkLog=cleanLinkLog;
// Interactive "who really sees it" log (2026-12-14): a boy's page says whether the teacher's activity came up on his screen, how long
// it took, or the first reason it did not; the teacher's page sends counts only. Never a name or a student id. Mirrors
// class-pointer-prototype/interactive-core.js SHOW_CODES.
const IA_CODES=['shown','loading','no-picture','unpack-failed','load-failed','old-browser','too-big','covered','tab-hidden','no-answer','sending'];
function cleanIaLog(b){
 const int=(v,max)=>Number.isFinite(Number(v))?Math.min(max,Math.max(0,Math.round(Number(v)))):null;
 if(!b||!['boy','teacher'].includes(b.who)||!['watch','own'].includes(b.mode))return null;
 const base={who:b.who,mode:b.mode,
  cls:typeof b.cls==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(b.cls)?b.cls:'unknown',
  v:typeof b.v==='string'?b.v.replace(/[^A-Za-z0-9._-]/g,'').slice(0,24):''};
 if(b.who==='boy'){
  const ms=int(b.ms,3600000);
  if(ms===null||!IA_CODES.includes(b.why))return null;
  return {...base,why:b.why,ms,anon:typeof b.anon==='string'&&/^[a-f0-9]{1,16}$/.test(b.anon)?b.anon:''};
 }
 const total=int(b.total,200),seeing=int(b.seeing,200);
 if(total===null||seeing===null||seeing>total)return null;
 const codes={};
 if(b.codes&&typeof b.codes==='object')for(const code of Object.keys(b.codes).slice(0,12)){if(IA_CODES.includes(code)){const n=int(b.codes[code],200);if(n)codes[code]=n}}
 return {...base,when:['start','again'].includes(b.when)?b.when:'start',total,seeing,codes};
}
exports.cleanIaLog=cleanIaLog;
exports.classPointerShareAuth=onRequest({
 region:'us-central1',
 cors:['https://sols.tools','https://www.sols.tools','https://simchacohen1.github.io'],
 maxInstances:10
},async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
 if(Buffer.byteLength(JSON.stringify(req.body||{}))>4000)return res.status(413).json({error:'Request too large.'});
 try{
  // Failure log from a boy's page: which reason stopped him connecting, and for how long. Anonymous on purpose: nothing that
  // names the boy is stored. The network origin is only used (hashed, never stored as is) to limit how many records one origin can write.
  // It needs no class lesson, because the problem it records is often that there is none he can reach.
  if(req.body&&(req.body.action==='linkLog'||req.body.action==='iaLog')){
   const ia=req.body.action==='iaLog';
   const rec=ia?cleanIaLog(req.body):cleanLinkLog(req.body);
   if(!rec)return res.status(400).json({error:'Invalid.'});
   const db=admin.database();
   const addr='b3Private/classPointerLinkLogLimits/i_'+crypto.createHash('sha256').update(String(req.ip||'unknown')).digest('hex').slice(0,32);
   let busy=false;
   await db.ref(addr).transaction(previous=>{
    const now=Date.now(),row=previous&&previous.until>now?previous:{count:0,until:now+3600000};
    if(row.count>=600){busy=true;return undefined}
    return {count:row.count+1,until:row.until};
   });
   if(busy)return res.status(429).json({error:'Too many.'});
   const day=new Date().toISOString().slice(0,10).replace(/-/g,'');
   await db.ref('b3Private/'+(ia?'classPointerIaLog/':'classPointerLinkLog/')+day).push(Object.assign({at:admin.database.ServerValue.TIMESTAMP},rec));
   return res.json({ok:true});
  }
  const db=admin.database(),body=req.body||{},action=body.action;
  const studentId=body.studentId,room=body.room,classId=body.classId,workspaceId='b3-2026';
  if(!validRoom(room)||!validId(classId))error(400,'Invalid class session.');
  const base='b3Games/workspaces/'+workspaceId+'/classes/'+classId;
  // The class locks from the teacher's Locks panel: while Class Pointer is locked a student gets no join or sharing ticket.
  // A live lesson opens Class Pointer for the class's boys by itself, through every lock (owner, 14 Dec 2026), like "Allow now"
  // for Class Pointer only. When the lesson ends (or goes stale) the lock counts again. Same "live" test as the boys' pages.
  const pointerLocked=async()=>!lessonLive(session,Date.now())&&(await featureLockedForClass({get:async path=>(await db.ref(path).once('value')).val()},classId,'class-pointer',Date.now(),workspaceId)).locked;
  const [classSnap,sessionSnap]=await Promise.all([db.ref(base).once('value'),db.ref(base+'/classPointerSessions/'+room).once('value')]);
  const cls=classSnap.val(),session=sessionSnap.val();
  if(!cls||cls.active===false||!session||session.roomId!==room||Date.now()-session.createdAt>14400000||session.createdAt>Date.now()+60000)error(403,'Class Pointer is not active for this class.');
  if(!['et','wt'].includes(classId)&&cls.toolGrants?.['class-pointer']!==true)error(403,'Class Pointer is disabled for this class.');
  const sha=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
  const failurePaths=id=>({s:'b3Private/classPointerJoinLimits/s_'+sha(id).slice(0,32),i:'b3Private/classPointerJoinLimits/i_'+sha(req.ip||'unknown').slice(0,32)});
  const assertStudentNotLimited=async g=>{
   const row=(await db.ref(g.s).once('value')).val();
   if(row?.until>Date.now())error(429,'Too many wrong passcodes. Please wait a few minutes.');
  };
  const addressIsLimited=async g=>(await db.ref(g.i).once('value')).val()?.until>Date.now();
  const rejectWrongPasscode=async g=>{
   if(await addressIsLimited(g))error(429,'Too many wrong passcodes. Please wait a few minutes.');
   await recordFailure(g);
   error(401,'Please sign in again.');
  };
  const recordFailure=async g=>{
   const now=Date.now(),bump=(path,max,windowMs)=>db.ref(path).transaction(cur=>{const r=cur&&now-cur.start<windowMs?cur:{start:now,count:0};const count=r.count+1;return {start:r.start,count,until:count>=max?now+windowMs:0}});
   await Promise.all([bump(g.s,8,900000),bump(g.i,40,3600000)]);
  };
  if(action==='permissions'){
   const request=session.destinationRequest;
   if(!(request&&['screens','boards'].includes(request.mode))&&session.studentScreenSharing!==true)error(403,'There is no active student activity request.');
   if(!validId(studentId)||!validId(body.pin)||!cls.members?.[studentId]||cls.members[studentId].active===false)error(403,'Student not in this class.');
   if(await pointerLocked())return res.json({ok:true,screenSharingDenied:true,whiteboardDenied:true,locked:true});
   const guard=failurePaths(studentId);
   await assertStudentNotLimited(guard);
   const [profile,code]=await Promise.all([
    db.ref('b3Games/students/'+studentId+'/profile').once('value'),
    readPasscode(p=>db.ref(p).once('value').then(s=>s.val()),studentId,{allowLegacyDefault:false})
   ]);
   if(!profile.val()||profile.val().active===false)error(403,'Inactive student.');
   if(!code.passcode||!equal(code.passcode,body.pin))await rejectWrongPasscode(guard);
   const permission=(await db.ref('b3Private/classPointerSharePermissions/'+workspaceId+'/'+classId+'/'+room+'/'+studentId).once('value')).val()||{};
   return res.json({ok:true,screenSharingDenied:permission.screenSharingDenied===true||session.screenSharingDenied?.[studentId]===true,whiteboardDenied:permission.whiteboardDenied===true||session.whiteboardDenied?.[studentId]===true});
  }
  if(action==='issue'){
   if(session.studentScreenSharing!==true)error(403,'Screen sharing is not enabled for this class.');
   if(!validId(studentId)||!validId(body.pin)||!cls.members?.[studentId]||cls.members[studentId].active===false)error(403,'Student not in this class.');
   if(await pointerLocked())error(403,'Class Pointer is locked by your teacher.');
   const guard=failurePaths(studentId);
   await assertStudentNotLimited(guard);
   const permission=(await db.ref('b3Private/classPointerSharePermissions/'+workspaceId+'/'+classId+'/'+room+'/'+studentId).once('value')).val();
   // The website currently live still records a teacher's denial on the public session record; the new one uses the private record. Honor both.
   if(permission?.screenSharingDenied===true||session.screenSharingDenied?.[studentId]===true)error(403,'Your teacher has turned off your screen sharing.');
   const profile=(await db.ref('b3Games/students/'+studentId+'/profile').once('value')).val();
   if(!profile||profile.active===false)error(403,'Inactive student.');
   const code=await readPasscode(p=>(db.ref(p).once('value')).then(s=>s.val()),studentId,{allowLegacyDefault:false});
   if(!code.passcode||!equal(code.passcode,body.pin))await rejectWrongPasscode(guard);
   // A student's own allowance of successful tickets (25 per 10 minutes), independent of classmates.
   let busy=false;
   await db.ref('b3Private/classPointerShareLimits/ok_'+sha(studentId).slice(0,32)).transaction(previous=>{
    const now=Date.now(),row=previous&&previous.until>now?previous:{count:0,until:now+600000};
    if(row.count>=25){busy=true;return undefined}
    return {count:row.count+1,until:row.until};
   });
   if(busy)error(429,'Too many sharing attempts. Try again in a few minutes.');
   const token=crypto.randomBytes(32).toString('hex');
   const digest=crypto.createHash('sha256').update(token).digest('hex');
   await db.ref('b3Private/classPointerShareTickets/'+digest).set({studentId,classId,room,createdAt:Date.now(),expiresAt:Date.now()+90000});
   return res.json({ok:true,token,studentName:String(profile.name||'Student').slice(0,32)});
  }
  if(action==='verify'){
   if(session.studentScreenSharing!==true)error(403,'Screen sharing is not enabled for this class.');
   const auth=String(req.headers.authorization||'').match(/^Bearer (.+)$/);
   if(!auth)error(401,'Teacher sign-in required.');
   const claims=await admin.auth().verifyIdToken(auth[1]);
   // The published session belongs to this exact Firebase-authenticated teacher.
   if(session.teacherUid!==claims.uid)error(403,'This session belongs to another teacher.');
   const [adminSnap,teacherSnap]=await Promise.all([
     db.ref('b3Games/admins/'+claims.uid).once('value'),
     db.ref('b3Games/workspaces/'+workspaceId+'/teachers/'+claims.uid).once('value')
   ]);
   const adminRecord=adminSnap.val(),teacherRecord=teacherSnap.val();
   const bootstrapAdmin=claims.email_verified===true&&String(claims.email||'').toLowerCase()==='simcha5770@gmail.com';
   const activeAdmin=!!adminRecord&&adminRecord.active!==false;
   const assignedTeacher=teacherRecord?.active===true&&teacherRecord.classIds?.[classId]===true;
   if(!bootstrapAdmin&&!activeAdmin&&!assignedTeacher)error(403,'Teacher is no longer active or assigned to this class.');
   const token=String(body.token||'');
   if(!/^[a-f0-9]{64}$/.test(token))error(400,'Invalid sharing ticket.');
   const digest=crypto.createHash('sha256').update(token).digest('hex');
   // Verify atomically. A repeated call from the *same session owner* during
   // connection setup is idempotent; a different teacher or class cannot replay it.
   // Retain the short-lived record rather than deleting it before media connects.
   const ticketRef=db.ref('b3Private/classPointerShareTickets/'+digest);
   const now=Date.now();
   const used=await ticketRef.transaction(row=>{
     if(row===null)return row; // let RTDB retry the empty local-cache pass with the stored ticket
     if(!row||row.expiresAt<=now||row.room!==room||row.classId!==classId)return;
     if(row.verifiedBy){
       if(row.verifiedBy!==claims.uid||!Number.isFinite(row.verifiedAt)||now-row.verifiedAt>30000)return;
       return row;
     }
     return {...row,verifiedBy:claims.uid,verifiedAt:now};
   });
   const ticket=used.committed?used.snapshot.val():null;
   if(!ticket)error(403,'Sharing ticket expired, used, or belongs to another class.');
   const permission=(await db.ref('b3Private/classPointerSharePermissions/'+workspaceId+'/'+classId+'/'+room+'/'+ticket.studentId).once('value')).val();
   if(permission?.screenSharingDenied===true||session.screenSharingDenied?.[ticket.studentId]===true)error(403,'Your teacher has turned off your screen sharing.');
   const [profileSnap,memberSnap]=await Promise.all([
     db.ref('b3Games/students/'+ticket.studentId+'/profile').once('value'),
     db.ref(base+'/members/'+ticket.studentId).once('value')
   ]);
   const profile=profileSnap.val(),member=memberSnap.val();
   if(!profile||profile.active===false||!member||member.active===false)error(403,'Student no longer belongs to this class.');
   return res.json({ok:true,studentId:ticket.studentId,studentName:String(profile.name||'Student').slice(0,32)});
  }
  // ---- Join tickets: only a verified class member may connect to the teacher's room. ----
  // The room id is public (the session is published so classmates can find it), so joining
  // must not depend on knowing it. A student proves their own passcode here, and gets a
  // 90-second ticket bound to this class, session, student and the student's own PeerJS id.
  // The teacher page verifies the ticket (signed in as the session owner) before accepting
  // the connection, and takes the student's id and name only from the verified result.
  const peerOk=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{8,80}$/.test(s);
  const teacherSessionOwner=async()=>{
   const auth=String(req.headers.authorization||'').match(/^Bearer (.+)$/);
   if(!auth)error(401,'Teacher sign-in required.');
   const claims=await admin.auth().verifyIdToken(auth[1]);
   if(session.teacherUid!==claims.uid)error(403,'This session belongs to another teacher.');
   const [adminSnap,teacherSnap]=await Promise.all([
    db.ref('b3Games/admins/'+claims.uid).once('value'),
    db.ref('b3Games/workspaces/'+workspaceId+'/teachers/'+claims.uid).once('value')
   ]);
   const adminRecord=adminSnap.val(),teacherRecord=teacherSnap.val();
   const bootstrapAdmin=claims.email_verified===true&&String(claims.email||'').toLowerCase()==='simcha5770@gmail.com';
   const activeAdmin=!!adminRecord&&adminRecord.active!==false;
   const assignedTeacher=teacherRecord?.active===true&&teacherRecord.classIds?.[classId]===true;
   if(!bootstrapAdmin&&!activeAdmin&&!assignedTeacher)error(403,'Teacher is no longer active or assigned to this class.');
   return claims;
  };
  const stillMember=async id=>{
   if(!validId(id)||!cls.members?.[id]||cls.members[id].active===false)return null;
   const [profileSnap,memberSnap]=await Promise.all([db.ref('b3Games/students/'+id+'/profile').once('value'),db.ref(base+'/members/'+id).once('value')]);
   const profile=profileSnap.val(),member=memberSnap.val();
   if(!profile||profile.active===false||!member||member.active===false)return null;
   return profile;
  };
  if(action==='joinIssue'){
   if(await pointerLocked())error(403,'Class Pointer is locked by your teacher.');
   if(!validId(studentId)||typeof body.pin!=='string'||!body.pin||body.pin.length>100||!peerOk(body.peerId))error(400,'Invalid join request.');
   // Wrong passcodes are counted per student and per address; a correct one clears the student's count.
   const now=Date.now(),sPath='b3Private/classPointerJoinLimits/s_'+sha(studentId).slice(0,32),iPath='b3Private/classPointerJoinLimits/i_'+sha(req.ip||'unknown').slice(0,32);
   const [sRow,iRow]=await Promise.all([db.ref(sPath).once('value').then(s=>s.val()),db.ref(iPath).once('value').then(s=>s.val())]);
   // A student-specific lock blocks every attempt, preventing a passcode oracle. A shared-address
   // lock only rejects incorrect attempts below, so one classroom cannot lock out its classmates.
   if(sRow?.until>now)error(429,'Too many wrong passcodes. Please wait a few minutes.');
   const bump=(path,max,windowMs)=>db.ref(path).transaction(cur=>{const r=cur&&now-cur.start<windowMs?cur:{start:now,count:0};const count=r.count+1;return {start:now,count,until:count>=max?now+windowMs:0}});
   const fail=async(code,message)=>{if(iRow?.until>now)error(429,'Too many wrong passcodes. Please wait a few minutes.');await Promise.all([bump(sPath,8,900000),bump(iPath,40,3600000)]);error(code,message)};
   const profile=await stillMember(studentId);
   if(!profile)error(403,'Student not in this class.');
   // The shared default passcode is never accepted for joining a lesson.
   const code=await readPasscode(p=>(db.ref(p).once('value')).then(s=>s.val()),studentId,{allowLegacyDefault:false});
   if(!code.passcode||!equal(code.passcode,body.pin))await fail(401,'Please sign in again.');
   if(sRow)await db.ref(sPath).set(null);
   const token=crypto.randomBytes(32).toString('hex'),digest=sha(token);
   // One outstanding join ticket per student: a new one replaces the old, so tickets never pile up.
   const indexRef=db.ref('b3Private/classPointerJoinTicketIndex/'+sha(studentId).slice(0,32));
   const previous=(await indexRef.once('value')).val();
   if(typeof previous==='string'&&/^[a-f0-9]{64}$/.test(previous))await db.ref('b3Private/classPointerJoinTickets/'+previous).set(null);
   await db.ref('b3Private/classPointerJoinTickets/'+digest).set({studentId,classId,room,peerId:body.peerId,createdAt:now,expiresAt:now+90000});
   await indexRef.set(digest);
   return res.json({ok:true,token,studentName:String(profile.name||'Student').slice(0,32)});
  }
  if(action==='joinVerify'){
   const claims=await teacherSessionOwner();
   const token=String(body.token||'');
   if(!/^[a-f0-9]{64}$/.test(token)||!peerOk(body.peerId))error(400,'Invalid join ticket.');
   const ticketRef=db.ref('b3Private/classPointerJoinTickets/'+sha(token)),now=Date.now();
   // One student connection per ticket: a stolen ticket does not work from another connection,
   // and a repeat check by the same teacher for the same connection is allowed for 30 seconds.
   const used=await ticketRef.transaction(row=>{
    if(row===null)return row; // let RTDB retry the empty local-cache pass with the stored ticket
    if(!row||row.expiresAt<=now||row.room!==room||row.classId!==classId||row.peerId!==body.peerId)return;
    if(row.verifiedBy){
     if(row.verifiedBy!==claims.uid||!Number.isFinite(row.verifiedAt)||now-row.verifiedAt>30000)return;
     return row;
    }
    return {...row,verifiedBy:claims.uid,verifiedAt:now};
   });
   const ticket=used.committed?used.snapshot.val():null;
   if(!ticket)error(403,'Join ticket expired, already used, or not for this class and connection.');
   const profile=await stillMember(ticket.studentId);
   if(!profile)error(403,'Student no longer belongs to this class.');
   return res.json({ok:true,studentId:ticket.studentId,studentName:String(profile.name||'Student').slice(0,32)});
  }
  if(action==='joinRecheck'){
   // Teacher page asks every minute whether connected students are still allowed (removed, blocked, class switched off).
   await teacherSessionOwner();
   const ids=Array.isArray(body.studentIds)?body.studentIds.filter(validId).slice(0,16):[];
   const allowed=[];
   for(const id of ids)if(await stillMember(id))allowed.push(id);
   return res.json({ok:true,allowed});
  }
  error(400,'Unknown action.');
 }catch(err){
  const code=Number.isInteger(err.code)?err.code:500;
  if(code===500)console.error('classPointerShareAuth',err);
  return res.status(code).json({error:code===500?'Screen sharing authorization unavailable.':err.message});
 }
});

