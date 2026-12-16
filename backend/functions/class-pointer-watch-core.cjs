'use strict';
/* Principal watch-only view of Live Screens: who may watch which lesson. Pure rules, no Firebase here (see class-pointer-watch-auth.js).
   A principal may watch a class only when ALL of these are true, checked again every time:
     - his own staff record is active, marked principal, and lists the class;
     - his invitation (written only by the owner) is active, belongs to this sign-in, is marked principal and lists the class;
     - the class is active, has Class Pointer, and belongs to the SAME school as his invitation. A class or a principal with no school is refused.
   Flow: the principal's page asks for a pass (issue) tied to this class, this lesson and this one connection; it lasts 90 seconds. The page of
   the teacher who owns the lesson checks the pass (verify) before it sends him anything, and asks again every minute (recheck).
   One record per principal, replaced each time, so passes never pile up. The pass itself is never stored, only its hash. */
const crypto=require('node:crypto');
const ROOT='b3Games/workspaces/b3-2026',PASSES='b3Private/classPointerWatchPasses/';
const PASS_MS=90000,SETUP_MS=30000;
const fail=(code,message)=>{throw Object.assign(new Error(message),{code})};
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s)&&!['__proto__','constructor','prototype'].includes(s);
const validRoom=s=>typeof s==='string'&&/^class-pointer-[a-f0-9-]{36}$/.test(s);
const validPeer=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{8,80}$/.test(s);
const sha=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
const viewerKey=uid=>sha('watch:'+uid).slice(0,32);
const REFUSED='You can watch only classes in your own school that are assigned to you.';

// The same "live" numbers as class-pointer-share-auth.js lessonLive.
function live(row,room,now){
  return !!row&&typeof row==='object'&&row.roomId===room&&typeof row.teacherUid==='string'&&Number.isFinite(row.createdAt)&&now-row.createdAt<14400000&&row.createdAt-now<60000
    &&!(Number.isFinite(row.teacherOfflineAt)&&now-row.teacherOfflineAt>=120000)&&!(Number.isFinite(row.lastSeenAt)&&now-row.lastSeenAt>=180000);
}
// The principal's own records, or null when this sign-in is not an active principal with a school.
async function principalOf(store,uid){
  if(typeof uid!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(uid))return null;
  const record=await store.get(ROOT+'/teachers/'+uid);
  if(!record||record.active!==true||record.accountType!=='principal'||!validId(record.inviteId))return null;
  const invite=await store.get(ROOT+'/teacherInvites/'+record.inviteId);
  if(!invite||invite.active===false||invite.claimedUid!==uid||!(invite.accountType==='principal'||invite.role==='principal'))return null;
  if(typeof invite.schoolId!=='string'||!invite.schoolId)return null;
  return {schoolId:invite.schoolId,has:id=>record.classIds?.[id]===true&&invite.classIds?.[id]===true,ids:Object.keys(record.classIds||{})};
}
async function classFor(store,who,classId){
  if(!who||!validId(classId)||!who.has(classId))return null;
  const base=ROOT+'/classes/'+classId;
  const [active,schoolId,grant,name]=await Promise.all([store.get(base+'/active'),store.get(base+'/schoolId'),store.get(base+'/toolGrants/class-pointer'),store.get(base+'/name')]);
  if(active===false||schoolId!==who.schoolId)return null;
  if(grant!==true&&!['et','wt'].includes(classId))return null;
  return {id:classId,name:String(name||classId).slice(0,80)};
}
const mayWatch=async(store,uid,classId)=>!!await classFor(store,await principalOf(store,uid),classId);

async function handle({store,identity,body,now=Date.now()}){
  body=body&&typeof body==='object'?body:{};
  const uid=identity&&identity.uid;if(!uid)fail(401,'Sign-in required.');
  if(identity.b3StudentId||identity.b3StudentRole)fail(403,REFUSED);   // a student's sign-in is never staff
  if(body.action==='list'){
    const who=await principalOf(store,uid);if(!who)fail(403,'Only a principal whose school is set can watch classes.');
    const rows=await Promise.all(who.ids.filter(validId).slice(0,200).map(id=>classFor(store,who,id)));
    return {ok:true,classes:rows.filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name))};
  }
  const {classId,room,peerId}=body;
  if(!validId(classId)||!validRoom(room))fail(400,'Invalid class session.');
  const session=await store.get(ROOT+'/classes/'+classId+'/classPointerSessions/'+room);
  if(body.action==='issue'){
    if(!validPeer(peerId))fail(400,'Invalid watch request.');
    if(!await mayWatch(store,uid,classId))fail(403,REFUSED);
    if(!live(session,room,now))fail(409,'There is no lesson running in this class right now.');
    const key=viewerKey(uid),token=key+crypto.randomBytes(32).toString('hex');
    await store.set(PASSES+key,{uid,classId,room,peerId,hash:sha(token),createdAt:now,expiresAt:now+PASS_MS});
    return {ok:true,token};
  }
  // Everything below is asked by the page of the teacher who owns this very lesson.
  if(!live(session,room,now)||session.teacherUid!==uid)fail(403,'This session belongs to another teacher.');
  const [adminRow,staff]=await Promise.all([store.get('b3Games/admins/'+uid),store.get(ROOT+'/teachers/'+uid)]);
  if(!(adminRow&&adminRow.active===true)&&!(staff&&staff.active===true&&staff.classIds?.[classId]===true))fail(403,'Teacher is no longer active or assigned to this class.');
  if(body.action==='verify'){
    const token=String(body.token||'');
    if(!/^[a-f0-9]{96}$/.test(token)||!validPeer(peerId))fail(400,'Invalid watch pass.');
    const key=token.slice(0,32),hash=sha(token);
    const good=row=>!!row&&row.hash===hash&&row.expiresAt>now&&row.classId===classId&&row.room===room&&row.peerId===peerId&&(!row.verifiedAt||now-row.verifiedAt<=SETUP_MS);
    const row=await store.transaction(PASSES+key,current=>{
      if(current===null)return current;   // the database may first show an empty local copy: let it try again with the stored pass
      if(!good(current))return undefined;
      return current.verifiedAt?current:{...current,verifiedAt:now};
    });
    if(!good(row))fail(403,'Watch pass expired, already used, or not for this class and connection.');
    if(!await mayWatch(store,row.uid,classId))fail(403,REFUSED);
    return {ok:true,viewer:key};
  }
  if(body.action==='recheck'){
    const keys=Array.isArray(body.viewers)?body.viewers.filter(k=>typeof k==='string'&&/^[a-f0-9]{32}$/.test(k)).slice(0,10):[];
    const allowed=[];
    for(const key of keys){const viewer=await store.get(PASSES+key+'/uid');if(viewer&&await mayWatch(store,viewer,classId))allowed.push(key)}
    return {ok:true,allowed};
  }
  fail(400,'Unknown action.');
}
module.exports={handle,live,viewerKey,PASSES};
