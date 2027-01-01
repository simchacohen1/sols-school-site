'use strict';
// Class Activities: ONE approved activity for ONE approved list of classes, and one read-only report of it (issue #1683, docs/class-activities-campaign.md).
// Server-only records (no browser can read or write them):
//   teacherAddons/campaign = {uid,schoolId,classes:{<class>:true},sha256}   the owner's grant: who, which school, exactly which classes, exactly which file
//   teacherAddons/campaignActivity = {id,at,run,uid,schoolId,sha256,sent,done}  the one activity made with it. Its id is reserved before anything is saved and
//                                                                           is never given up; done is written together with the activity itself
//   teacherAddons/campaignHistory/<activity>/<class> = time                 every class it was ever given to (never removed)
//   teacherAddons/campaignReader = {uid,email,activity,schoolId,at,by}         the ONE coordinator who may read the report, and nothing else (issue #1705)
// The grant opens nothing else: no other activity (also not another one of his own), class, approval, answer or saved work. It cannot approve.
// The class's own rebbi does that. Locks and points are not touched. The grant is checked again on every call; delete it and it is over.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const approval=require('./class-activities-approval.cjs');
const {validId}=require('./teacher-student-files-core.cjs');
const base='b3Games/workspaces/b3-2026/',ROOT='teacherAddons/';
const GRANT=ROOT+'campaign',MADE=ROOT+'campaignActivity',HISTORY=ROOT+'campaignHistory/',READER=ROOT+'campaignReader';
const GRADES=['B2','B3','B4','B5','B6'],MAX=40,CLAIM_MS=5*60000;
const RANK={approved:3,pending:2,sent_back:1};
const fail=(message,code)=>Object.assign(new Error(message),{code});

// A verified adult sign-in: Google, or on staging a fictional password account. Never a student.
function adult(identity,stagingPassword){
  if(!identity||typeof identity.uid!=='string'||!identity.uid||identity.b3StudentRole||identity.b3StudentId)return false;
  const provider=identity.firebase?.sign_in_provider;
  return provider==='google.com'&&identity.email_verified===true||!!stagingPassword&&identity.b3StagingAccount===true&&provider==='password';
}
// The grant, only for a verified adult sign-in whose uid is exactly the one in it. Anything missing or odd in it = no grant.
async function grantFor({get,identity,stagingPassword}){
  if(!adult(identity,stagingPassword))return null;
  const g=await get(GRANT);
  if(!g||typeof g!=='object'||g.uid!==identity.uid||!validId(g.schoolId)||typeof g.sha256!=='string'||!/^[0-9a-f]{64}$/.test(g.sha256)||!g.classes||typeof g.classes!=='object')return null;
  const ids=Object.keys(g.classes);
  if(!ids.length||ids.length>MAX||ids.some(c=>!validId(c)||g.classes[c]!==true))return null;
  const made=await get(MADE);
  return{uid:g.uid,schoolId:g.schoolId,sha256:g.sha256,classes:ids,made:made&&typeof made==='object'&&typeof made.id==='string'?made:null};
}
// Is this record the campaign's one activity, and his own?
const isHis=(grant,record)=>!!grant&&!!record&&record.owner===grant.uid&&!!grant.made&&grant.made.id===record.id&&record.state.campaign===true;

// The coordinator: this exact account, this exact activity and school. Asked again on every call, so taking it away works at once.
// Also over when the owner's own grant is gone or is about something else. Only the report asks this: it is never a grant.
async function readerFor({get,identity,stagingPassword}){
  if(!adult(identity,stagingPassword))return null;
  const r=await get(READER);
  if(!r||typeof r!=='object'||r.uid!==identity.uid)return null;
  const [g,made]=await Promise.all([get(GRANT),get(MADE)]);
  if(!g||!made||made.done!==true||typeof made.id!=='string'||r.activity!==made.id||g.uid!==made.uid||!validId(r.schoolId)||r.schoolId!==g.schoolId||r.schoolId!==made.schoolId||!g.classes||typeof g.classes!=='object')return null;
  return{id:made.id,owner:made.uid,schoolId:r.schoolId,classes:Object.keys(g.classes).filter(c=>validId(c)&&g.classes[c]===true)};
}
// What the owner sees about it.
const readerCard=async get=>{const r=await get(READER);return r&&typeof r==='object'?{email:String(r.email||''),at:Number(r.at)||0}:null};
// Give it to one account that has already signed in here, or take it away. account: what the sign-in service knows about the address, or null.
async function setReader({store,grant,record,account,stagingPassword,now}){
  const claims=account&&account.claims||{},ok=account&&account.uid&&!account.disabled&&!claims.b3StudentRole&&!claims.b3StudentId&&(account.google===true&&account.verified===true||!!stagingPassword&&claims.b3StagingAccount===true);
  if(!ok)throw fail('That address has not signed in here with Google yet. Send them the report link, let them sign in once, and then add them.',404);
  if(account.uid===grant.uid)throw fail('That is your own account.',400);
  let taken=false;
  await store.transaction(READER,cur=>{
    taken=!!cur&&cur.uid!==account.uid;
    return cur?undefined:{uid:account.uid,email:account.email,activity:record.id,schoolId:grant.schoolId,at:now(),by:grant.uid};
  });
  if(taken)throw fail('Someone else has this now. Remove them first.',409);
}

// The approved classes as they are now. A class is refused unless it is in use, in the approved school, in B2-B6 and not a test class.
async function approvedClasses({get,grant,classCard}){
  const cards=await Promise.all(grant.classes.map(async c=>({id:c,card:await classCard(get,c)})));
  const ok=({card})=>!!card&&card.schoolId===grant.schoolId&&GRADES.includes(card.grade)&&!card.test;
  const sort=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'});
  return{classes:cards.filter(ok).map(x=>x.card).sort(sort),refused:cards.filter(x=>!ok(x)).map(x=>x.id)};
}

// Only once, also when it is not known whether a save arrived. The id is reserved first and every later try uses the SAME id, so a save that
// arrives late is the same activity and never a second one. That save is sent AT MOST ONCE (sending): a second one, arriving after the mivtza was hidden
// or a class was taken off it, would undo that. Nothing here ever gives the id up: only the site owner can, by hand.
// While one try may still be running (CLAIM_MS, longer than a request can live) no other try starts.
const ONCE='The mivtza was already uploaded. There can only be one.',BUSY='An upload is still running, or did not finish. Wait 5 minutes, then refresh this page and look before you try again.',SENT='The upload was sent, but it is not confirmed yet. Wait 5 minutes, then refresh this page: if it worked, the report is here. It is never sent twice. If the report does not come, the site owner has to check it.',CHECK='An earlier upload does not match. Nothing was changed. The site owner has to check it.';
async function reserve({store,grant,id,run,now}){
  let out;
  await store.transaction(MADE,cur=>{
    out={};
    if(cur===null||cur===undefined){out.id=id;return{id,at:now(),run,uid:grant.uid,schoolId:grant.schoolId,sha256:grant.sha256}}
    if(cur.done===true)out.stop=ONCE;
    else if(typeof cur.id!=='string'||cur.uid!==grant.uid||cur.schoolId!==grant.schoolId||cur.sha256!==grant.sha256)out.stop=CHECK;
    else if(cur.sent===true)out.stop=SENT;
    else if(now()-(Number(cur.at)||0)<CLAIM_MS)out.stop=BUSY;
    else{out.id=cur.id;return{...cur,at:now(),run}}
    return undefined;
  });
  if(out.stop)throw fail(out.stop,409);
  return out.id;
}
// Right before the save: only the try that still holds the id may send it, and only one ever does.
async function sending({store,id,run}){
  let mine=false;
  await store.transaction(MADE,cur=>{
    mine=false;
    if(!cur)return null; // the database asks again when this copy had not loaded yet
    if(cur.id!==id||cur.run!==run||cur.done===true||cur.sent===true)return undefined;
    mine=true;return{...cur,sent:true};
  });
  return mine;
}
// Only when the save was surely never sent: the next try need not wait. The id stays reserved.
const retryNow=({store,run})=>store.transaction(MADE,cur=>cur&&cur.run===run&&cur.done!==true&&cur.sent!==true?{...cur,at:0}:cur===null?null:undefined);
// What is really there under the reserved id. 'none' = nothing, 'whole' = exactly this upload, in exactly the granted classes, 'other' = anything else (never touched).
async function saved({get,grant,id}){
  const [made,owner,mine,profile,state,history]=await Promise.all([get(MADE),get(ROOT+'owners/'+id),get(`${ROOT}byOwner/${grant.uid}/${id}`),get(ROOT+'profile/'+id),get(ROOT+'state/'+id),get(HISTORY+id)]);
  if(!owner&&!mine&&!profile&&!state&&!history)return'none';
  const classes=Object.keys(profile&&profile.classIds||{}).sort(),same=list=>JSON.stringify(list)===JSON.stringify([...grant.classes].sort());
  if(!made||made.id!==id||made.uid!==grant.uid||made.schoolId!==grant.schoolId||made.sha256!==grant.sha256||!same(classes)||!same(Object.keys(history||{}).sort()))return'other';
  if(owner!==grant.uid||mine!==true||!state||state.campaign!==true||state.approval!==true||state.hash!==grant.sha256||state.uploadedBy!==grant.uid||classes.some(c=>profile.classIds[c]!==true))return'other';
  return(await Promise.all(classes.map(c=>get(`${ROOT}byClass/${c}/${id}`)))).every(v=>v===true)?'whole':'other';
}

// ---- The boys' side: the same act once a day, and two totals ----
// The approved file carries its own list of acts, so the list is covered by the file's fingerprint:
//   <script type="application/json" id="mivtza-acts">["Helped a neighbor", ...]</script>
// null = the file has no list (an ordinary approval activity: nothing below applies).
const ACTS=/<script type="application\/json" id="mivtza-acts">([\s\S]*?)<\/script>/;
function actsIn(html){
  const m=ACTS.exec(html);
  if(!m)return null;
  let list;try{list=JSON.parse(m[1])}catch(_){list=null}
  if(!Array.isArray(list)||!list.length||list.length>40||new Set(list).size!==list.length||list.some(t=>typeof t!=='string'||!t||t.length>60||t!==t.trim()||/[\u0000-\u001f\u007f<>]/.test(t)||/\s\s/.test(t)))throw fail('The list of acts in this file is not usable.',400);
  return list;
}
// An act's id is its day and its place in the list (20270104-07, or 20270104-other), so the same act on the same day is always the same record:
// a second tap, tab or device can never make two. What he may send is checked against that id.
//   Days: a boy's day is the day where he lives, so the newest day is the newest anywhere on earth, and a new act is at most two days back.
const isoDay=ms=>new Date(ms).toISOString().slice(0,10),HOUR=3600000,OTHER={min:5,max:200};
function rulesFor(state){
  const acts=state&&state.campaign===true&&state.acts;
  if(!acts)return null;
  const list=Object.values(acts);
  return{entries:1000,newest:t=>isoDay(t+14*HOUR),oldest:t=>isoDay(t-12*HOUR-2*86400000),
    check:e=>{
      const m=/^(\d{8})-(\d\d|other)$/.exec(e.id);
      if(!m||m[1]!==e.date.replace(/-/g,''))return'This act has no valid id.';
      if(m[2]==='other')return e.text.length<OTHER.min?'Write what you did (at least '+OTHER.min+' letters).':e.text.length>OTHER.max?'That is too long ('+OTHER.max+' letters at most).':'';
      const label=list[Number(m[2])-1];
      // Sent back, and he adds a few words: "Helped a neighbor: I carried the bags".
      return label&&(e.text===label||e.text.startsWith(label+': ')&&e.text.length<=label.length+2+OTHER.max)?'':'This act is not in the list.';
    }};
}
const classesEver=async({get,record})=>[...new Set([...Object.keys(record.profile.classIds||{}),...Object.keys(await get(HISTORY+record.id)||{})])].filter(validId);
// His own acts in his other classes of the mivtza (a boy can be in two). Nobody else's.
async function elsewhere({get,record,classId,studentId}){
  const ids=(await classesEver({get,record})).filter(c=>c!==classId);
  return(await Promise.all(ids.map(c=>get(`${approval.ROOT}${c}/${record.id}/students/${studentId}`)))).flatMap(list=>approval.rowsOf(list));
}
// Once a day for a boy, also when he is in two classes.
async function checkOnce({get,record,classId,studentId,entryId}){
  if((await elsewhere({get,record,classId,studentId})).some(e=>e.id===entryId&&e.status!=='sent_back'))throw Object.assign(fail('You marked this one already in your other class.',409),{reason:'already_marked'});
}
// What a boy may know besides his own list: his own approved total and his class's. Never another boy and never another class.
// Only approved acts count. The class's numbers are kept for a minute, so a whole class looking at once reads them once.
const KEEP_MS=60000;
async function boyView({get,record,classId,studentId,entries,cache,now}){
  const key=classId+'/'+record.id,hit=cache&&cache.get(key),t=now();
  let counts=hit&&t>=hit.at&&t-hit.at<KEEP_MS?hit.counts:null;
  if(!counts){
    counts={};
    for(const [b,list] of Object.entries(await get(`${approval.ROOT}${key}/students`)||{}))counts[b]=approval.rowsOf(list).filter(e=>e.status==='approved').length;
    if(cache)cache.set(key,{at:t,counts});
  }
  const own=entries.filter(e=>e.status==='approved'),others=await elsewhere({get,record,classId,studentId});
  return{mine:new Set([...own,...others.filter(e=>e.status==='approved')].map(e=>e.id)).size,
    classTotal:Object.entries({...counts,[studentId]:own.length}).reduce((n,[,v])=>n+v,0),
    elsewhere:others.filter(e=>e.status!=='sent_back').map(e=>({id:e.id,text:e.text,status:e.status})),now:t};
}
const forget=(cache,classId,id)=>{if(cache)cache.delete(classId+'/'+id)};

const plain=t=>String(t||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const tally=statuses=>({approved:statuses.filter(s=>s==='approved').length,pending:statuses.filter(s=>s==='pending').length,sentBack:statuses.filter(s=>s==='sent_back').length});

// Only the classes this activity is in or was ever given to; no other class is looked at. One that could not be read has counts null, never 0.
// detail: '' = numbers only (no boy's name is read), one of those classes = its acts, 'all' = every act.
// only: for the coordinator, {schoolId,classes}: an approved class that is still in that school, and no other.
async function report({store,record,detail,cleanText,only=null}){
  const get=store.get,id=record.id,given=record.profile.classIds||{};
  let ids=[...new Set([...Object.keys(given),...Object.keys(await get(HISTORY+id)||{})])].filter(validId);
  if(only){const here=await Promise.all(ids.map(async c=>only.classes.includes(c)&&await get(`${base}classes/${c}/schoolId`)===only.schoolId));ids=ids.filter((_,i)=>here[i])}
  if(detail&&detail!=='all'&&!ids.includes(detail))throw fail('That class is not in this report.',404);
  const classes=(await Promise.all(ids.map(async c=>{
    let acts=null;
    try{
      const boys=await get(`${approval.ROOT}${c}/${id}/students`)||{};
      acts=Object.entries(boys).filter(([b])=>validId(b)).flatMap(([b,list])=>approval.rowsOf(list).map(e=>({c,b,e,key:b+'/'+e.id})));
    }catch(_){/* shown as "could not be read" */}
    const [name,grant,active,archived]=await Promise.all(['name','toolGrants/class-activities','active','archived'].map(k=>get(`${base}classes/${c}/${k}`).catch(()=>undefined)));
    // on: is Class Activities switched on for this class? null = not known.
    return{id:c,name:cleanText(name,60)||c,assigned:given[c]===true,inUse:active!==false&&archived!==true,on:c==='et'||c==='wt'?true:grant===undefined?null:grant===true,acts};
  }))).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
  const acts=classes.flatMap(c=>c.acts||[]);
  // The same boy and the same act id in two classes is one act in the school total; an approved copy wins.
  const best=new Map();
  for(const a of acts)if(!best.has(a.key)||RANK[a.e.status]>RANK[best.get(a.key)])best.set(a.key,a.e.status);
  // The same boy, day and words under different ids is only pointed out, never joined: he may really have done it twice.
  const same=new Map(),repeat=new Set();
  for(const a of acts)if(a.e.status!=='sent_back'){const k=JSON.stringify([a.b,a.e.date,plain(a.e.text)]);if(!same.has(k))same.set(k,new Set());same.get(k).add(a.key)}
  let repeats=0;
  for(const keys of same.values())if(keys.size>1){repeats+=keys.size-1;for(const k of keys)repeat.add(k)}
  const boys=(list,only)=>new Set(list.filter(a=>!only||a.e.status===only).map(a=>a.b)).size;
  const out={
    created:true,activity:{id,name:record.profile.name},complete:classes.every(c=>c.acts!==null),
    totals:{...tally([...best.values()]),boys:boys(acts),boysApproved:boys(acts,'approved'),repeats,inTwoClasses:acts.length-best.size},
    classes:classes.map(({acts:list,...c})=>({...c,counts:list&&tally(list.map(a=>a.e.status)),boys:list&&boys(list),repeats:list&&list.filter(a=>repeat.has(a.key)).length}))
  };
  if(!detail)return out;
  const wanted=acts.filter(a=>detail==='all'||a.c===detail),names=new Map(),member=new Map(),className=new Map(classes.map(c=>[c.id,c.name]));
  await Promise.all([...new Set(wanted.map(a=>a.b))].map(async b=>names.set(b,cleanText(await get(`b3Games/students/${b}/profile/name`).catch(()=>''),60))));
  await Promise.all([...new Set(wanted.map(a=>a.c+'/'+a.b))].map(async k=>{const [c,b]=k.split('/');member.set(k,await get(`${base}classes/${c}/members/${b}`).catch(()=>undefined))}));
  out.entries=wanted.map(({c,b,e,key})=>{
    const m=member.get(c+'/'+b);
    return{classId:c,className:className.get(c),studentId:b,name:names.get(b)||cleanText(m&&m.name,60),inClass:m===undefined?null:!!m&&m.active!==false,
      entryId:e.id,date:e.date,category:e.category,text:e.text,status:e.status,note:e.note,submittedAt:e.submittedAt,decidedAt:e.decidedAt,repeat:repeat.has(key)};
  });
  return out;
}
module.exports={GRANT,MADE,HISTORY,READER,grantFor,readerFor,readerCard,setReader,isHis,approvedClasses,reserve,sending,retryNow,saved,BUSY,CHECK,ONCE,SENT,actsIn,rulesFor,checkOnce,boyView,forget,report};
