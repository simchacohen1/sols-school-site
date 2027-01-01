'use strict';
// Class Activities: Teacher approval (issue #1630, docs/class-activities-teacher-approval.md).
// A boy submits acts he did inside an uploaded activity; staff of his class approve one or send it back; he sees the answer.
//   classActivityApprovals/<ws>/<class>/<activity>/name                      the activity's name, kept for when it is deleted
//   .../students/<boy>/<act id> = {date,category,text,status,note,rev,submittedAt,updatedAt,decidedAt,decidedBy,history:[...]}
// Written and read ONLY here (admin SDK). No database rule mentions this node, so browsers have no access. It is NOT part of a boy's
// saved progress (which his own page writes), so nothing he saves can look like an approval. Reset progress, replacing the file,
// hiding, archiving, taking off a class and deleting an activity never touch it. No points or rewards are given here.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const {validId}=require('./teacher-student-files-core.cjs');
const ROOT='classActivityApprovals/b3-2026/';
const LIMITS={entries:200,text:300,category:40,note:300,history:40,daysBack:366};
const ENTRY_ID=/^[A-Za-z0-9_-]{1,40}$/;
const MARK=/sols-approval-submit/;
const fail=(message,code,reason)=>Object.assign(new Error(message),{code,reason});
const nyFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const nyDay=ms=>nyFormat.format(new Date(ms));
const own=(o,k)=>!!o&&Object.prototype.hasOwnProperty.call(o,k);

// Plain text, never cut: too long is refused.
function text(value,max,what){
  if(value===undefined||value===null)return'';
  if(typeof value!=='string')throw fail(`The ${what} must be text.`,400,'bad_entry');
  const t=value.replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim();
  if(t.length>max)throw fail(`The ${what} is too long (${max} letters at most).`,400,'bad_entry');
  return t;
}
// Only these four fields are ever read from what a boy sends. Status, note, class, boy and times are not among them.
// rules: only for the mivtza (class-activities-campaign.cjs rulesFor). It has its own days and its own list of acts.
function cleanEntry(raw,now,rules){
  const bad=m=>fail(m,400,'bad_entry');
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw bad('There was nothing to send.');
  if(typeof raw.id!=='string'||!ENTRY_ID.test(raw.id))throw bad('This entry has no valid id.');
  const date=raw.date,m=typeof date==='string'&&/^(\d{4})-(\d\d)-(\d\d)$/.exec(date),utc=m?Date.UTC(+m[1],m[2]-1,+m[3]):NaN;
  if(!m||new Date(utc).toISOString().slice(0,10)!==date)throw bad('Choose a date.');
  const today=rules?rules.newest(now):nyDay(now);
  if(date>today)throw bad('The date cannot be after today.');
  if(Date.parse(today)-utc>LIMITS.daysBack*86400000)throw bad('That date is too long ago.');
  const words=text(raw.text,LIMITS.text,'text');
  if(!words)throw bad('Write what you did.');
  const entry={id:raw.id,date,category:text(raw.category,LIMITS.category,'category'),text:words},wrong=rules&&rules.check(entry);
  if(wrong)throw bad(wrong);
  return entry;
}
const num=v=>Math.max(0,Number(v)||0);
const STATUS=['pending','approved','sent_back'];
const shown=(id,e)=>({id,date:String(e.date||''),category:String(e.category||''),text:String(e.text||''),status:STATUS.includes(e.status)?e.status:'pending',note:String(e.note||''),rev:num(e.rev)||1,submittedAt:num(e.submittedAt),decidedAt:num(e.decidedAt)});
const rowsOf=node=>Object.entries(node||{}).filter(([id,e])=>ENTRY_ID.test(id)&&e&&typeof e==='object').map(([id,e])=>shown(id,e)).sort((a,b)=>b.date.localeCompare(a.date)||b.submittedAt-a.submittedAt||a.id.localeCompare(b.id));
const countsOf=rows=>({pending:rows.filter(r=>r.status==='pending').length,approved:rows.filter(r=>r.status==='approved').length,sentBack:rows.filter(r=>r.status==='sent_back').length});
const past=e=>Array.isArray(e.history)?e.history:Object.values(e.history||{});
const node=(classId,id)=>`${ROOT}${classId}/${id}`;

async function state({get,classId,id,studentId}){
  const entries=rowsOf(await get(`${node(classId,id)}/students/${studentId}`));
  return{entries,counts:countsOf(entries)};
}

// One transaction on this boy's list: the same act sent twice (two tabs, a retry) stays one act, and the limit holds.
async function submit({store,classId,id,studentId,name,raw,now,rules}){
  const entry=cleanEntry(raw,now(),rules),most=rules?rules.entries:LIMITS.entries;
  let result=null,error=null;
  await store.transaction(`${node(classId,id)}/students/${studentId}`,cur=>{
    result=null;error=null;
    const all=cur&&typeof cur==='object'?cur:{},old=own(all,entry.id)?all[entry.id]:null,t=now();
    let next;
    if(!old){
      if(Object.values(all).filter(Boolean).length>=most){error=fail(`You already have ${most} entries here.`,409,'too_many');return cur}
      if(rules&&entry.date<rules.oldest(t)){error=fail('That day is too long ago to mark now.',400,'bad_entry');return cur}
      next={date:entry.date,category:entry.category,text:entry.text,status:'pending',note:'',rev:1,submittedAt:t,updatedAt:t,decidedAt:0};
    }else if(old.date===entry.date&&String(old.category||'')===entry.category&&old.text===entry.text){result=shown(entry.id,old);return cur}
    else if(old.status==='approved'){error=fail('Your teacher already approved this one, so it cannot be changed.',409,'already_approved');return cur}
    else{
      const history=past(old);
      if(history.length>=LIMITS.history){error=fail('This entry was changed too many times. Ask your teacher.',409,'too_many');return cur}
      history.push({what:'corrected',at:t,rev:num(old.rev)||1,date:old.date,category:old.category||'',text:old.text,status:old.status,note:old.note||''});
      next={date:entry.date,category:entry.category,text:entry.text,status:'pending',note:'',rev:(num(old.rev)||1)+1,submittedAt:num(old.submittedAt)||t,updatedAt:t,decidedAt:0,history};
    }
    result=shown(entry.id,next);
    return{...all,[entry.id]:next};
  });
  if(error)throw error;
  if(!result)throw fail('This could not be saved. Please try again.',500,'server');
  if(name)await store.update({[`${node(classId,id)}/name`]:name}).catch(()=>{});
  return{entry:result};
}

// The mivtza only: a boy takes back an act he marked by mistake. Only one his teacher never answered, and only within a day. Taking it back
// twice is fine. If the teacher approves it at the same moment, one of the two wins and the other is told.
async function withdraw({store,classId,id,studentId,entryId,now}){
  if(typeof entryId!=='string'||!ENTRY_ID.test(entryId))throw fail('Choose a valid entry.',400,'bad_entry');
  let error=null;
  await store.transaction(`${node(classId,id)}/students/${studentId}/${entryId}`,cur=>{
    error=null;
    if(!cur)return null;
    if(cur.status!=='pending'||past(cur).length){error=fail('Your teacher already answered this one, so it cannot be taken back.',409,'answered');return cur}
    if(now()-num(cur.submittedAt)>86400000){error=fail('This one can no longer be taken back. Ask your teacher.',409,'answered');return cur}
    return null;
  });
  if(error)throw error;
  return{withdrawn:true};
}

// approve / sendBack need the version the teacher was looking at (rev), so words changed meanwhile are never approved unseen.
// The same click twice changes nothing. undo puts an answered act back to pending. Every answer is kept in the act's history.
async function decide({store,classId,id,studentId,entryId,rev,decision,note,uid,now}){
  if(!['approve','sendBack','undo'].includes(decision))throw fail('Choose Approve or Send back.',400,'bad_entry');
  if(!validId(studentId)||typeof entryId!=='string'||!ENTRY_ID.test(entryId))throw fail('Choose a valid entry.',400,'bad_entry');
  const words=decision==='undo'?'':text(note,LIMITS.note,'note'),want={approve:'approved',sendBack:'sent_back',undo:'pending'}[decision];
  let result=null,error=null,changed=false;
  await store.transaction(`${node(classId,id)}/students/${studentId}/${entryId}`,cur=>{
    result=null;error=null;changed=false;
    if(!cur){error=fail('That entry was not found.',404,'not_found');return null} // the database asks again when this copy had not loaded yet
    const at=num(cur.rev)||1;
    if(at!==rev){error=fail('The boy changed this entry. Read the new words, then choose again.',409,'changed');return cur}
    if(cur.status===want){result=shown(entryId,cur);return cur}
    if(decision!=='undo'&&cur.status!=='pending'){error=fail('This entry was already answered. Undo that first.',409,'answered');return cur}
    const history=past(cur),t=now();
    history.push({what:decision,at:t,by:uid,rev:at,...(words?{note:words}:{})});
    changed=true;
    const next={...cur,status:want,note:words,decidedAt:want==='pending'?0:t,decidedBy:want==='pending'?null:uid,history};
    result=shown(entryId,next);
    return next;
  });
  if(error)throw error;
  if(!result)throw fail('This could not be saved. Please try again.',500,'server');
  return{entry:result,changed};
}

// Everything submitted in one class. live = the activities still given to this class; the others are a read-only record.
async function classList({get,classId,live,names}){
  const all=await get(ROOT+classId)||{},activities=[],seen=new Set();
  const add=(id,name,now)=>{
    seen.add(id);
    const students=[];
    for(const [studentId,list] of Object.entries(all[id]&&all[id].students||{})){
      const entries=rowsOf(list);
      if(entries.length)students.push({studentId,name:names.get(studentId)||'',inClass:names.has(studentId),entries});
    }
    students.sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
    activities.push({id,name,live:now,counts:countsOf(students.flatMap(s=>s.entries)),students});
  };
  for(const a of live)if(a.approval||all[a.id])add(a.id,a.name,true);
  for(const id of Object.keys(all))if(!seen.has(id)&&all[id]&&all[id].students)add(id,String(all[id].name||'Deleted activity'),false);
  return{activities};
}

module.exports={ROOT,LIMITS,MARK,cleanEntry,rowsOf,state,submit,withdraw,decide,classList};
