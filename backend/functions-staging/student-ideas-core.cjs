'use strict';
// "Suggest an idea" (HIGH RISK: it stores what boys typed, with their names; all of it is private).
//   • A signed-in boy types an idea, and may add a picture of the page. Only a boy can send one.
//   • Where it is saved: b3StudentIdeas/ in the Realtime Database, written ONLY by this server code (admin access).
//     The database rules do not mention b3StudentIdeas, so the root rule (".read": false, ".write": false) keeps every
//     browser out. No rules change is needed or made. Same way of saving and reading as bug reports (bug-report-core.cjs).
//   • His name and class come from his sign-in, never from the request.
//   • Who can read: the owner (or a site admin) reads every idea; a teacher only those of classes assigned to them.
//     A boy can never read ideas, not even his own.
//   • "New" and "read" are kept for each reader apart, so a teacher who reads an idea does not hide it from the owner.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const {whoIs,cleanShot,cleanUrl}=require('./bug-report-core.cjs');
const WS='b3-2026';
const base=`b3Games/workspaces/${WS}/`;
const ROOT='b3StudentIdeas';
const ID=/^[-A-Za-z0-9_]{1,64}$/;
const LIMITS={text:600,minText:4,gapMs:30000,perHour:5,list:500,perClassList:200};
const fail=(message,code=403)=>Object.assign(new Error(message),{code});
const clean=(value,max)=>String(value==null?'':value).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const validId=v=>typeof v==='string'&&ID.test(v);
const isOwnerLike=who=>who.kind==='owner'||who.kind==='admin';

async function submit({body,identity,store,ownerEmail,now,newId}){
  const who=await whoIs({get:store.get,identity,ownerEmail});
  if(who.kind!=='student')throw fail('Only a boy who is signed in can send an idea.');
  const {classId,studentId}=who;
  const active=classId&&studentId&&await store.get(`${base}classes/${classId}/active`)!==false;
  const member=active?await store.get(`${base}classes/${classId}/members/${studentId}`):null;
  if(!member||member.active===false)throw fail('Sign in to your class again, then send your idea.');
  const text=clean(body&&body.text,LIMITS.text);
  if(text.length<LIMITS.minText)throw fail('Please type your idea first.',400);
  const shot=cleanShot(body&&body.screenshot);
  // One idea every 30 seconds and at most 5 an hour, counted by his student id, so a second device does not help.
  const nowMs=now();
  if(!await store.claimGap(`${ROOT}/limits/last/${studentId}`,nowMs,LIMITS.gapMs))throw fail('Please wait half a minute before you send another idea.',429);
  if(!await store.increment(`${ROOT}/limits/hour/${studentId}/${Math.floor(nowMs/3600000)}`,LIMITS.perHour))throw fail('You sent a lot of ideas, thank you! Please send more later.',429);
  const profile=await store.get(`b3Games/students/${studentId}/profile`);
  const page=body&&body.page&&typeof body.page==='object'?body.page:{};
  const id=newId();
  const idea={
    id,at:nowMs,text,classId,className:clean(await store.get(`${base}classes/${classId}/name`),60),
    studentId,studentName:clean((profile&&profile.name)||member.name||studentId,60),
    page:{path:cleanUrl(page.path,200),title:clean(page.title,100)},hasShot:!!shot
  };
  // The picture first, then the idea itself, so a listed idea is always complete.
  if(shot)await store.set(`${ROOT}/shots/${id}`,shot);
  await store.set(`${ROOT}/ideas/${id}`,idea);
  await store.set(`${ROOT}/byClass/${classId}/${id}`,true); // the teachers' list of this class
  return{ok:true,id};
}

async function reader({identity,store,ownerEmail}){
  const who=await whoIs({get:store.get,identity,ownerEmail});
  if(!isOwnerLike(who)&&who.kind!=='teacher')throw fail('Only a teacher or the owner can read ideas.');
  return who;
}
const maySee=(who,idea)=>isOwnerLike(who)||who.classIds.includes(idea.classId);
// What a reader gets: "read" is his own mark; the marks of other readers are not sent.
const forReader=(idea,uid)=>{const {readBy,...rest}=idea;return{...rest,read:!!(readBy&&readBy[uid])}};

async function list({identity,store,ownerEmail}){
  const who=await reader({identity,store,ownerEmail});
  let rows;
  if(isOwnerLike(who))rows=Object.values(await store.lastChildren(`${ROOT}/ideas`,LIMITS.list)||{});
  else{
    const ids=new Set();
    for(const classId of who.classIds)Object.keys(await store.lastChildren(`${ROOT}/byClass/${classId}`,LIMITS.perClassList)||{}).forEach(id=>validId(id)&&ids.add(id));
    // Push ids sort by time, so the newest are kept when a teacher has many classes.
    rows=(await Promise.all([...ids].sort().slice(-LIMITS.list).map(id=>store.get(`${ROOT}/ideas/${id}`)))).filter(Boolean);
  }
  return{role:who.kind,ideas:rows.filter(idea=>maySee(who,idea)).sort((a,b)=>b.at-a.at).map(idea=>forReader(idea,identity.uid))};
}

async function visible({body,identity,store,ownerEmail}){
  const who=await reader({identity,store,ownerEmail});
  const id=body&&body.id;
  if(!validId(id))throw fail('Choose an idea.',400);
  const idea=await store.get(`${ROOT}/ideas/${id}`);
  if(!idea)throw fail('That idea is not there.',404);
  if(!maySee(who,idea))throw fail('That idea is not for you.');
  return idea;
}

async function handle({body,identity,store,ownerEmail,now=Date.now,newId,log}){
  const action=String(body&&body.action||'');
  if(!['idea-submit','idea-list','idea-get','idea-read','idea-unread'].includes(action))throw fail('Unknown request.',400);
  if(!identity||!identity.uid)throw fail('Sign in first.',401);
  if(log)log({action,uid:identity.uid});
  const args={body,identity,store,ownerEmail,now,newId};
  if(action==='idea-submit')return submit(args);
  if(action==='idea-list')return list(args);
  const idea=await visible(args);
  if(action==='idea-get')return{idea:forReader(idea,identity.uid),screenshot:idea.hasShot?await store.get(`${ROOT}/shots/${idea.id}`)||'':''};
  await store.set(`${ROOT}/ideas/${idea.id}/readBy/${identity.uid}`,action==='idea-read'?now():null);
  return{ok:true,read:action==='idea-read'};
}

module.exports={handle,LIMITS,ROOT};
