'use strict';
// Class Activities (HIGH RISK: it stores and serves a teacher's own HTML, which runs in students' browsers).
//   • A teacher uploads one self-contained .html file (up to 25 MB) with a title, for one or more of their classes.
//   • The file is stored by this server code only (Storage path classActivities/<id>.html is covered by the existing
//     deny-all Storage rule, so a browser can never read or write it). Records use the Teacher Add-ons database node
//     (teacherAddons/...), written only here (admin SDK); students and teachers have NO direct database access to them.
//   • Students list their class's activities (shown ones only) and open one. Opening checks the sign-in, class membership,
//     "shown", the owner's off switch and the class locks / Class Access, then returns a short-lived link on the SEPARATE
//     add-ons address. That address serves the file with a strict policy (no network, no cookies, sandboxed, only our pages
//     may frame it) and re-checks shown / off switch on every load.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const crypto=require('node:crypto');
const {authorize,validId,roster}=require('./teacher-student-files-core.cjs');
const {featureLockedForClass}=require('./student-locks-core.cjs');
const {allowsTool}=require('./multiplayer-lock-policy.cjs');
const oneLockServer=require('./one-lock-server.cjs');
const lockAllow=require('./lock-allow-server.cjs');
const mirror=require('./class-activities-mirror.cjs');
const approval=require('./class-activities-approval.cjs');
const campaign=require('./class-activities-campaign.cjs');

const WS='b3-2026';
const base=`b3Games/workspaces/${WS}/`;
const ROOT='teacherAddons/';
// A teacher's own folders for sorting their activities: teacherAddons/folders/<teacher uid>/<folder id> = {name,at}. An activity's folder is state.folder.
// A small picture of each activity (taken by the teacher's browser when it is uploaded or replaced): teacherAddons/preview/<id> = image data URL.
// All written here with the admin SDK, so no database rule is involved.
const FOLDERS=ROOT+'folders/',PREVIEWS=ROOT+'preview/';
const MAX_FOLDERS=30,MAX_PREVIEW_CHARS=80000;
const FOLDER_ID=/^fd_[a-z0-9]{8,24}$/;
const PREVIEW_URL=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
// Each boy's saved progress inside an activity: classActivityProgress/<workspace>/<class>/<activity>/<student> = {state:'<json text>',size,at}.
// The boy's own page reads and writes his one node (database rules, separate HIGH RISK change); everything else here uses the admin SDK.
const PROGRESS=`classActivityProgress/${WS}/`;
// What Class Reports shows for each activity in a class. Written and read ONLY here (admin SDK; browsers have no access at all):
//   classActivityUse/<ws>/<class>/<activity>/given            when it was given to this class (not there for activities from before this existed)
//   .../students/<boy>  {first,last,opens,secs,at,done,days:{'YYYY-MM-DD':secs}}   first / last open, seconds on his screen, when he finished
//   .../games/g<start>  {at,scores:{<boy>:{s,p}}}             one live competition: points and place, kept before its board is cleared
const USE=`classActivityUse/${WS}/`,LIVE=`liveScores/${WS}/`;
const MAX_GAMES=40,MAX_USE_SECS=600,OPEN_AGAIN_MS=60000;
const nyFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const nyDay=ms=>nyFormat.format(new Date(ms));
const FEATURE='class-activities';
const MAX_MB=25;
const MAX_BYTES=MAX_MB*1024*1024;
const megabytes=bytes=>(bytes/1048576).toFixed(1);
const MAX_CLASSES=20;
const MAX_PER_CLASS=40;
const MAX_PER_TEACHER=60;
const TOKEN_SECONDS=5*60;
const ADDON_ID=/^ad_[a-z0-9]{8,40}$/;
const TOKEN=/^[0-9a-z]{9}[A-Za-z0-9_-]{20,64}$/;
const fail=(message,code=403)=>Object.assign(new Error(message),{code});
// Plain text only: no angle brackets, no control characters (shown as text, never as HTML).
const cleanText=(value,max)=>{const t=String(value==null?'':value).replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim();return t.length>max?t.slice(0,max).trim():t};
const validAddonId=id=>typeof id==='string'&&ADDON_ID.test(id);
const newAddonId=random=>{const chars='abcdefghijklmnopqrstuvwxyz0123456789',bytes=random(16);let out='ad_';for(let i=0;i<16;i++)out+=chars[bytes[i]%chars.length];return out};

// Is this text a plausible HTML page? (Not a zip, an image or an empty file.) Size is in bytes of UTF-8.
function checkHtml(html){
  if(typeof html!=='string'||!html.trim())throw fail('Choose an .html file with something in it.',400);
  const size=Buffer.byteLength(html,'utf8');
  if(size>MAX_BYTES)throw fail('That file is '+megabytes(size)+' MB, which is bigger than the '+MAX_MB+' MB limit. Make it smaller and try again.',413);
  if(html.indexOf('\u0000')>=0||!/<\s*(!doctype|html|head|body|script|div|canvas|svg|p|h1|main)\b/i.test(html))throw fail('That does not look like an HTML page.',400);
  return size;
}

// Everything a browser may do with the served page. No network (connect-src none), no forms, no frames, no plugins,
// the sandbox applies even if the address is opened by itself, and only our own pages may put it in a frame.
function pageHeaders(frameAncestors){
  const csp=["default-src 'none'","script-src 'unsafe-inline'","style-src 'unsafe-inline'","img-src data: blob:","font-src data:","media-src data: blob:","connect-src 'none'","worker-src blob:","form-action 'none'","base-uri 'none'","object-src 'none'","frame-src 'none'","frame-ancestors "+frameAncestors.join(' '),"sandbox allow-scripts allow-forms allow-modals"].join('; ');
  return{
    'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), clipboard-read=(), clipboard-write=(), display-capture=(), fullscreen=(self), autoplay=(self)',
    'Cross-Origin-Resource-Policy':'cross-origin','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'
  };
}

const isStudent=identity=>!!identity&&identity.b3StudentRole==='student';
async function authorizeStudent({get,identity}){
  const classId=String(identity.b3ClassId||''),studentId=String(identity.b3StudentId||'');
  if(!validId(classId)||!validId(studentId))throw fail('Sign in as a student of this class.');
  if(await get(`${base}classes/${classId}/active`)===false)throw fail('This class is not active.');
  const member=await get(`${base}classes/${classId}/members/${studentId}`);
  if(!member||member.active===false)throw fail('You are not in this class.');
  return{classId,studentId};
}
// Is Class Activities open for this class right now? (Class Access switches/schedules and the teacher's own locks.)
async function lockedFor({get,classId,studentId,now}){
  // The one lock (step 5), once switched on: Class Activities must be open for this boy (all his classes asked). Off: as before.
  if(await oneLockServer.isOn({get},WS,classId))return(await oneLockServer.forBoy({get},{workspaceId:WS,studentId,classId,item:FEATURE,now:now()})).open!==true;
  const [settings,access,siteEnabled,schedule,grant]=await Promise.all([get('b3Games/siteSettings'),get(`${base}classes/${classId}/access`),get(`${base}classes/${classId}/siteEnabled`),get(`multiplayerCenter/workspaces/${WS}/classes/${classId}/schedule`),get(`${base}classes/${classId}/toolGrants/${FEATURE}`)]);
  // Like every other tool, a class other than the two original ones needs the teacher's Class Access grant for it.
  if(classId!=='et'&&classId!=='wt'&&grant!==true)return true;
  const open=allowsTool({tool:FEATURE,actorRole:'student',classId,studentId,settings:settings||{},classRow:{access:access||{},siteEnabled:siteEnabled===false?false:undefined,schedule},date:new Date(now())});
  if(open&&(await featureLockedForClass({get},classId,FEATURE,now(),WS)).locked!==true)return false;
  // "Allow now": the class is locked but the teacher let Class Activities through (the grant above still has to be on). The big LOCK
  // button locks the class AND every tool, so the allowance opens both locks. It counts only while the class is locked.
  return!lockAllow.allowedThroughLock({item:FEATURE,classId,settings:settings||{},classRow:{access:access||{},siteEnabled,schedule},itemAccess:await get(`multiplayerCenter/workspaces/${WS}/classes/${classId}/itemAccess`),date:new Date(now())});
}

async function loadRecord({get,id}){
  const [profile,state,off,owner]=await Promise.all([get(`${ROOT}profile/${id}`),get(`${ROOT}state/${id}`),get(`${ROOT}admin/${id}/disabled`),get(`${ROOT}owners/${id}`)]);
  if(!profile||!state||!owner)return null;
  return{id,profile,state,disabled:off===true,owner};
}
const publicRow=(r,teacher)=>({id:r.id,name:r.profile.name,icon:r.profile.icon||'🧩',version:r.profile.version||1,updatedAt:r.profile.updatedAt||0,
  ...(teacher?{hidden:r.state.hidden===true,archived:r.state.archived===true,folder:typeof r.state.folder==='string'?r.state.folder:'',disabled:r.disabled,size:r.state.size||0,classIds:Object.keys(r.profile.classIds||{}),mine:true,...(r.state.campaign===true?{campaign:true}:{})}:{})});

// Can this teacher / admin / owner manage this activity? (its owner, an admin, or the site owner)
async function canManage({get,identity,record,ownerEmail,stagingPassword}){
  if(!identity||identity.b3StudentRole||!identity.uid)return false;
  const ownerOk=!!ownerEmail&&String(identity.email||'').toLowerCase()===ownerEmail&&identity.email_verified===true;
  if(ownerOk||await get(`b3Games/admins/${identity.uid}/active`)===true)return true;
  const provider=identity.firebase?.sign_in_provider;
  if(provider!=='google.com'&&!(stagingPassword&&identity.b3StagingAccount===true&&provider==='password'))return false;
  // The one campaign activity (class-activities-campaign.cjs), by the account it was granted to, also without a teacher record.
  if(record.id&&record.owner===identity.uid&&record.state&&record.state.campaign===true&&campaign.isHis(await campaign.grantFor({get,identity,stagingPassword}),record))return true;
  const teacher=await get(`${base}teachers/${identity.uid}`);
  return record.owner===identity.uid&&!!teacher&&teacher.active===true;
}

// Any active teacher, an admin or the site owner (not tied to one class).
async function requireTeacher({get,identity,ownerEmail,stagingPassword}){
  if(!await canManage({get,identity,record:{owner:identity.uid},ownerEmail,stagingPassword}))throw fail('Teacher sign-in required.');
}

// The verified site owner, and nobody else (not a teacher, a principal or an admin): he may give one activity to classes he does not teach.
const isOwner=(identity,ownerEmail)=>!!identity&&!!identity.uid&&!identity.b3StudentRole&&!!ownerEmail&&String(identity.email||'').toLowerCase()===ownerEmail&&identity.email_verified===true;
// The grade is written only in a class's name ("B4 ET" is B4). '' when there is none.
const gradeOf=name=>{const m=/\bB\s?(\d{1,2})(?!\d)/i.exec(name||'');return m?'B'+Number(m[1]):''};
// One class for the owner's list: only its name, school, grade and whether Class Activities is on there. Nothing about its boys or teachers.
async function classCard(get,id){
  if(!validId(id))return null;
  const at=k=>get(`${base}classes/${id}/${k}`);
  const [name,active,archived,schoolId,test,grant]=await Promise.all([at('name'),at('active'),at('archived'),at('schoolId'),at('tempTestClass'),at('toolGrants/'+FEATURE)]);
  const label=cleanText(name,60);
  if(!label||active===false||archived===true)return null;
  return{id,name:label,grade:gradeOf(label)||(id==='et'||id==='wt'?'B3':''),schoolId:validId(schoolId)?schoolId:'',test:test===true||/^TEST-/i.test(id)||/\b(test|demo|testing)\b/i.test(label),on:id==='et'||id==='wt'||grant===true};
}

async function idsForClass(get,classId){return Object.keys(await get(`${ROOT}byClass/${classId}`)||{}).filter(validAddonId)}

async function pruneTokens({store,now}){
  // Token keys start with their expiry (base 36, 9 digits), so old ones are found by key without any index.
  const cutoff=Math.floor(now()/1000).toString(36).padStart(9,'0');
  const old=await store.oldKeys(`${ROOT}tokens`,cutoff,50);
  for(const key of old)await store.remove(`${ROOT}tokens/${key}`);
}

const count=v=>Math.max(0,Number(v)||0);
// A boy opened it. A refresh within a minute is the same open.
async function recordOpen({store,classId,id,studentId,now}){
  await store.transaction(`${USE}${classId}/${id}/students/${studentId}`,cur=>{
    const c=cur&&typeof cur==='object'?cur:{},t=now(),day=nyDay(t),days={...(c.days||{})};
    days[day]=count(days[day]);
    return{...c,first:c.first||t,last:t,opens:count(c.opens)+(c.last&&t-c.last<OPEN_AGAIN_MS?0:1),secs:count(c.secs),at:t,days};
  });
}
// His page says how many more seconds the activity was on his screen, and whether he finished. Never more time than really passed.
async function recordUse({store,classId,id,studentId,secs,done,now}){
  let known=false;
  await store.transaction(`${USE}${classId}/${id}/students/${studentId}`,cur=>{
    known=!!cur;
    if(!cur)return null; // he never opened it (or this copy has not loaded yet: the database then asks again with the real value)
    const t=now(),day=nyDay(t),passed=Math.max(0,(t-count(cur.at))/1000)+5;
    const add=Math.round(Math.min(count(secs),passed,MAX_USE_SECS)),days={...(cur.days||{})};
    days[day]=count(days[day])+add;
    return{...cur,secs:count(cur.secs)+add,at:t,days,...(done&&!cur.done?{done:t}:{})};
  });
  return known;
}
// Reset progress: he starts again, so he has not finished any more (when he opened it and for how long stays).
async function notDone(get,classId,id,only){
  const node=`${USE}${classId}/${id}/students`,rows=await get(node)||{};
  return Object.fromEntries(Object.keys(rows).filter(k=>rows[k]&&rows[k].done&&(!only||k===only)).map(k=>[`${node}/${k}/done`,null]));
}
// One competition's points and places, from its live board; null when nothing was played.
function gameOf(board){
  const st=board&&board.state,start=count(st&&st.startAt);
  if(!start)return null;
  const rows=Object.entries(board.scores||{}).filter(([k,v])=>validId(k)&&v&&Number(v.r)===Number(st.round)).map(([k,v])=>({k,s:count(v.s)})).sort((a,b)=>b.s-a.s);
  if(!rows.some(r=>r.s>0))return null;
  const scores={};
  rows.forEach((r,i)=>{r.p=i&&rows[i-1].s===r.s?rows[i-1].p:i+1;scores[r.k]={s:r.s,p:r.p}});
  return{key:'g'+Math.round(start),game:{at:start,scores}};
}

async function handle({body,identity,store,bucket,ownerEmail,stagingPassword,host,now=Date.now,random=n=>crypto.randomBytes(n),log,cache,findAccount}){
  const get=store.get;
  const action=String(body?.action||'');
  if(!['list','open','check','upload','update','delete','mine','progress','resetProgress','folderSave','folderDelete','preview','use','keepGame','report','answers','approvalState','approvalSubmit','approvalUndo','approvals','approvalDecide','distribution','assign','campaignCreate','campaignReport','campaignReader'].includes(action))throw fail('Unknown request.',400);
  const student=isStudent(identity);
  // "check" (must the open viewer close?) and "use" (time on screen) come from every open activity; they are not logged (too many).
  if(log&&action!=='check'&&action!=='use')log({action,uid:identity&&identity.uid});

  // ---- Class Reports: what each boy did ----
  if(action==='use'){
    if(!student)throw fail('Only a student\'s work is counted.');
    const {classId,studentId}=await authorizeStudent({get,identity}),id=body?.id;
    if(!validAddonId(id))throw fail('Choose a valid activity.',400);
    // Also right after the teacher closed it (the last minute still counts), but only for an activity of his class.
    if(await get(`${ROOT}byClass/${classId}/${id}`)!==true)throw fail('That activity is not available.',404);
    return{saved:await recordUse({store,classId,id,studentId,secs:body.secs,done:body.done===true,now})};
  }
  if(action==='keepGame'||action==='report'||action==='answers'){
    const classId=body?.classId,id=body?.id;
    if(student)throw fail('Only a teacher can do that.');
    await authorize({get,identity,classId,ownerEmail,stagingPassword});
    if(action!=='report'&&(!validAddonId(id)||await get(`${ROOT}byClass/${classId}/${id}`)!==true))throw fail('That activity is not in this class.',404);
    if(action==='keepGame'){
      const found=gameOf(await get(`${LIVE}${classId}/${id}`));
      if(!found)return{kept:false};
      const node=`${USE}${classId}/${id}/games`,updates={[`${node}/${found.key}`]:found.game};
      const old=Object.keys(await get(node)||{}).filter(k=>k!==found.key).sort();
      for(const k of old.slice(0,Math.max(0,old.length-(MAX_GAMES-1))))updates[`${node}/${k}`]=null;
      await store.update(updates);
      return{kept:true};
    }
    if(action==='answers'){
      const studentId=body?.studentId;
      await authorize({get,identity,classId,studentId,ownerEmail,stagingPassword});
      const row=await get(`${PROGRESS}${classId}/${id}/${studentId}`);
      return{state:row&&typeof row.state==='string'?row.state:null,savedAt:count(row&&row.at)};
    }
    const boys=(await roster({get,classId})).map(r=>r.id);
    const rows=await Promise.all((await idsForClass(get,classId)).slice(0,MAX_PER_CLASS).map(async aid=>{
      const [r,use,board]=await Promise.all([loadRecord({get,id:aid}),get(`${USE}${classId}/${aid}`),get(`${LIVE}${classId}/${aid}`)]);
      if(!r||r.disabled)return null;
      // Only when each boy last saved: the answers themselves can be big, so they are read one boy at a time (answers).
      const saved=await Promise.all(boys.map(b=>get(`${PROGRESS}${classId}/${aid}/${b}/at`)));
      const students={},games={...(use&&use.games||{})},playing=gameOf(board);
      if(playing)games[playing.key]=playing.game;
      boys.forEach((b,i)=>{
        const u=use&&use.students&&use.students[b];
        if(u||saved[i])students[b]={...(u?{first:count(u.first),last:count(u.last),opens:count(u.opens),secs:count(u.secs),done:count(u.done),days:u.days||{}}:{}),savedAt:count(saved[i])};
      });
      return{id:aid,name:r.profile.name,icon:r.profile.icon||'🧩',hidden:r.state.hidden===true,given:count(use&&use.given)||count(r.profile.createdAt),tracked:!!(use&&use.given),
        tellsFinish:r.state.tellsFinish===true,students,games:Object.values(games).sort((a,b)=>b.at-a.at)};
    }));
    return{activities:rows.filter(Boolean).sort((a,b)=>b.given-a.given)};
  }

  // ---- Teacher approval (class-activities-approval.cjs): a boy submits what he did, his class's staff approve it or send it back ----
  if(action==='approvalState'||action==='approvalSubmit'||action==='approvalUndo'){
    const no=(message,code,reason)=>Object.assign(fail(message,code),{reason});
    if(!student)throw no('Only a student can do that.',403,'preview');
    // The boy and his class come only from the sign-in.
    const {classId,studentId}=await authorizeStudent({get,identity}).catch(e=>{throw Object.assign(e,{reason:'not_in_class'})}),id=body?.id;
    const r=validAddonId(id)?await loadRecord({get,id}):null;
    if(!r||r.disabled||r.state.hidden===true||!(r.profile.classIds&&r.profile.classIds[classId]===true))throw no('That activity is not available.',404,'not_available');
    if(await lockedFor({get,classId,studentId,now}))throw no('Class Activities are locked for your class right now.',403,'locked');
    if(r.state.approval!==true)throw no('This activity does not use Teacher approval.',400,'not_enabled');
    // The mivtza only (null for every other activity): its own list of acts, each once a day, and the two approved totals.
    const rules=campaign.rulesFor(r.state);
    if(action==='approvalState'){
      const s=await approval.state({get,classId,id,studentId});
      return rules?{...s,mivtza:await campaign.boyView({get,record:r,classId,studentId,entries:s.entries,cache,now})}:s;
    }
    if(action==='approvalUndo'){
      if(!rules)throw no('An act cannot be taken back here.',400,'not_enabled');
      return approval.withdraw({store,classId,id,studentId,entryId:body.entryId,now});
    }
    if(rules)await campaign.checkOnce({get,record:r,classId,studentId,entryId:body.entry&&body.entry.id});
    return approval.submit({store,classId,id,studentId,name:r.profile.name,raw:body.entry,now,rules});
  }
  if(action==='approvals'||action==='approvalDecide'){
    const classId=body?.classId;
    if(student)throw fail('Only a teacher can do that.');
    if(action==='approvals'){
      await authorize({get,identity,classId,ownerEmail,stagingPassword});
      const live=(await Promise.all((await idsForClass(get,classId)).map(id=>loadRecord({get,id})))).filter(Boolean).map(r=>({id:r.id,name:r.profile.name,approval:r.state.approval===true}));
      return approval.classList({get,classId,live,names:new Map((await roster({get,classId})).map(r=>[r.id,r.name]))});
    }
    const id=body?.id,studentId=body?.studentId;
    // studentId as text, always: leaving it out must not skip the "is he in this class" check.
    await authorize({get,identity,classId,studentId:String(studentId||''),ownerEmail,stagingPassword});
    if(!validAddonId(id)||await get(`${ROOT}byClass/${classId}/${id}`)!==true)throw fail('That activity is no longer in this class, so its record cannot be changed.',404);
    const answer=await approval.decide({store,classId,id,studentId,entryId:body.entryId,rev:body.rev,decision:body.decision,note:body.note,uid:identity.uid,now});
    campaign.forget(cache,classId,id);
    return answer;
  }

  // ---- Student (and teacher preview) lists / opens / "still open?" checks ----
  if(action==='list'||action==='open'||action==='check'){
    let classId,studentId,teacherView=false;
    if(student){({classId,studentId}=await authorizeStudent({get,identity}))}
    else{classId=body?.classId;await authorize({get,identity,classId,ownerEmail,stagingPassword});teacherView=true}
    if(action==='list'){
      const rows=[];
      for(const id of await idsForClass(get,classId)){
        const r=await loadRecord({get,id});
        if(!r||r.disabled||(!teacherView&&r.state.hidden===true))continue;
        rows.push(publicRow(r,false));
      }
      rows.sort((a,b)=>b.updatedAt-a.updatedAt);
      return{activities:rows.slice(0,MAX_PER_CLASS),locked:student?await lockedFor({get,classId,studentId,now}):false};
    }
    const id=body?.id;
    if(!validAddonId(id))throw fail('Choose a valid activity.',400);
    const r=await loadRecord({get,id});
    if(action==='check'){
      // Must the open copy close? Closed = deleted, switched off, taken off this class, hidden (students), or the class/site locked.
      // A student who is no longer in the class gets an error from authorizeStudent above, which the viewer also treats as closed.
      let open=!!r&&!r.disabled&&r.profile.classIds&&r.profile.classIds[classId]===true;
      if(open&&student)open=r.state.hidden!==true&&!await lockedFor({get,classId,studentId,now});
      else if(open&&r.state.hidden===true)open=await canManage({get,identity,record:r,ownerEmail,stagingPassword});
      return{open:!!open};
    }
    if(!r||r.disabled||!(r.profile.classIds&&r.profile.classIds[classId]===true))throw fail('That activity is not available.',404);
    if(student){
      if(r.state.hidden===true)throw fail('Your teacher has hidden that activity.',404);
      if(await lockedFor({get,classId,studentId,now}))throw fail('Class Activities are locked for your class right now.');
    }else if(r.state.hidden===true&&!await canManage({get,identity,record:r,ownerEmail,stagingPassword}))throw fail('That activity is hidden.',404);
    await pruneTokens({store,now}).catch(()=>{});
    const exp=Math.floor(now()/1000)+TOKEN_SECONDS;
    const token=exp.toString(36).padStart(9,'0')+random(24).toString('base64url');
    // The link is made for this student (or this teacher's preview), this class and this one activity, lasts a few minutes,
    // and works ONCE (serve takes it). The apps address has no sign-in, so serve re-checks all of this from the record.
    await store.set(`${ROOT}tokens/${token}`,{id,exp,classId,...(teacherView?{preview:true,uid:identity.uid}:{studentId,uid:identity.uid})});
    // For Class Reports. Best effort: it never stops a boy from opening his activity.
    if(student)await recordOpen({store,classId,id,studentId,now}).catch(e=>console.warn('classActivities: open not recorded',e&&e.message));
    return{url:`${host}/a/${id}/?t=${token}`,expiresInSeconds:TOKEN_SECONDS,name:r.profile.name,icon:r.profile.icon||'🧩'};
  }

  // ---- Teacher only from here ----
  if(student)throw fail('Only a teacher can do that.');
  if(!identity||!identity.uid)throw fail('Teacher sign-in required.');
  // The campaign grant (class-activities-campaign.cjs): one account, one file, one list of classes. null for everybody else.
  const grant=['mine','distribution','assign','campaignCreate','campaignReport','campaignReader'].includes(action)?await campaign.grantFor({get,identity,stagingPassword}):null;
  if(action==='mine'&&!grant)await requireTeacher({get,identity,ownerEmail,stagingPassword});

  if(action==='campaignReport'){
    const detail=body?.detail===undefined?'':body.detail;
    if(!grant){
      // The coordinator (issue #1705): the same report, only to read. Never the upload, and nothing else here knows about this permission.
      const reader=await campaign.readerFor({get,identity,stagingPassword}),r=reader?await loadRecord({get,id:reader.id}):null;
      if(!r||r.owner!==reader.owner||r.state.campaign!==true)throw fail('That report is not available.',404);
      if(detail!==''&&detail!=='all'&&!validId(detail))throw fail('Choose a valid class.',400);
      return{...await campaign.report({store,record:r,detail,cleanText,only:reader}),viewOnly:true,at:now()};
    }
    const r=grant.made?await loadRecord({get,id:grant.made.id}):null;
    if(!r){const now_=await campaign.approvedClasses({get,grant,classCard});return{created:false,classes:now_.classes,refused:now_.refused}}
    if(!campaign.isHis(grant,r))throw fail('That report is not available.',404);
    if(detail!==''&&detail!=='all'&&!validId(detail))throw fail('Choose a valid class.',400);
    return{...await campaign.report({store,record:r,detail,cleanText}),reader:await campaign.readerCard(get),at:now()};
  }
  // Who else may read the report: one coordinator. Only the account that holds the mivtza gives it or takes it away.
  if(action==='campaignReader'){
    const r=grant&&grant.made?await loadRecord({get,id:grant.made.id}):null;
    if(!r||!campaign.isHis(grant,r))throw fail('That is not available.',404);
    if(body?.remove===true)await store.remove(campaign.READER);
    else{
      const email=typeof body?.email==='string'?body.email.trim().toLowerCase():'';
      if(email.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw fail('Type the whole email address.',400);
      await campaign.setReader({store,grant,record:r,account:findAccount?await findAccount(email):null,stagingPassword,now});
    }
    return{reader:await campaign.readerCard(get)};
  }
  // Upload the one approved file to all the approved classes, once. The classes come only from the grant, and it is all of them or nothing.
  if(action==='campaignCreate'){
    if(!grant)throw fail('That is not available.',404);
    const size=checkHtml(body?.html),name=cleanText(body?.name,60),hash=crypto.createHash('sha256').update(body.html,'utf8').digest('hex');
    if(!name)throw fail('Give the activity a title.',400);
    if(hash!==grant.sha256)throw fail('This is not the approved mivtza file.',400);
    if(!approval.MARK.test(body.html))throw fail('This file does not use Teacher approval.',400);
    const acts=campaign.actsIn(body.html);
    const {classes,refused}=await campaign.approvedClasses({get,grant,classCard});
    if(refused.length)throw fail('Nothing was uploaded. '+refused.length+' of the approved classes cannot be used now: '+refused.join(', ')+'.',409);
    if(Object.keys(await get(`${ROOT}byOwner/${grant.uid}`)||{}).length>=MAX_PER_TEACHER)throw fail('You already have '+MAX_PER_TEACHER+' activities. Delete one first.',409);
    for(const c of classes)if((await idsForClass(get,c.id)).length>=MAX_PER_CLASS)throw fail('Nothing was uploaded. '+c.name+' already has '+MAX_PER_CLASS+' activities.',409);
    let fresh;do{fresh=newAddonId(random)}while(await get(`${ROOT}owners/${fresh}`));
    const run=newAddonId(random),id=await campaign.reserve({store,grant,id:fresh,run,now}),done={id,classes:classes.length};
    // An earlier try may have saved it after all.
    if(await campaign.saved({get,grant,id})!=='none')throw fail(campaign.CHECK,409);
    let sent=false;
    try{
      await bucket.file(`classActivities/${id}.html`).save(Buffer.from(body.html,'utf8'),{resumable:false,contentType:'text/html; charset=utf-8',metadata:{cacheControl:'no-store'}});
      const stamp=now(),updates={
        [`${campaign.MADE}/done`]:true, // in the same all-or-nothing save as the activity
        [`${ROOT}owners/${id}`]:grant.uid,[`${ROOT}byOwner/${grant.uid}/${id}`]:true,
        [`${ROOT}profile/${id}`]:{name,icon:'🧩',classIds:Object.fromEntries(classes.map(c=>[c.id,true])),version:1,createdAt:stamp,updatedAt:stamp},
        [`${ROOT}state/${id}`]:{hidden:false,size,hash,approval:true,campaign:true,...(acts?{acts}:{}),...(/sols-done/.test(body.html)?{tellsFinish:true}:{}),uploadedAt:stamp,uploadedBy:identity.uid}
      };
      for(const c of classes){updates[`${ROOT}byClass/${c.id}/${id}`]=true;updates[`${USE}${c.id}/${id}/given`]=stamp;updates[`${campaign.HISTORY}${id}/${c.id}`]=stamp}
      if(!await campaign.sending({store,id,run}))throw fail(campaign.BUSY,409);
      sent=true;
      await store.update(updates);
    }catch(e){
      // Never sent: try again at once, with the same id. Sent, but the answer is an error: it may have been saved or may still arrive, so look. It is never sent again.
      if(!sent){await campaign.retryNow({store,run}).catch(()=>{});throw e}
      if(await campaign.saved({get,grant,id}).catch(()=>'')!=='whole'){console.error('classActivities: campaign save not confirmed',e&&e.message);throw fail(campaign.SENT,503)}
    }
    return done;
  }

  if(action==='mine'){
    // This teacher's activities, plus the classes they may use. (An admin/owner without a teacher record sees the two original classes.)
    const mineIds=Object.keys(await get(`${ROOT}byOwner/${identity.uid}`)||{}).filter(validAddonId);
    const rows=[];
    for(const id of mineIds){const r=await loadRecord({get,id});if(r){const row=publicRow(r,true);const pic=await get(PREVIEWS+id);if(typeof pic==='string'&&PREVIEW_URL.test(pic))row.preview=pic;rows.push(row)}}
    rows.sort((a,b)=>b.updatedAt-a.updatedAt);
    const folderNodes=await get(FOLDERS+identity.uid)||{};
    const folders=Object.keys(folderNodes).filter(k=>FOLDER_ID.test(k)&&folderNodes[k]&&typeof folderNodes[k].name==='string').map(k=>({id:k,name:folderNodes[k].name,at:Number(folderNodes[k].at)||0})).sort((a,b)=>a.at-b.at);
    const teacher=await get(`${base}teachers/${identity.uid}`);
    let classIds=Object.keys(teacher&&teacher.classIds||{}).filter(k=>teacher.classIds[k]===true&&validId(k));
    if(!classIds.length)classIds=['et','wt'];
    const classes=[];
    for(const id of classIds.slice(0,60)){
      if(await get(`${base}classes/${id}/active`)===false)continue;
      const name=await get(`${base}classes/${id}/name`);
      classes.push({id,name:cleanText(name,60)||id});
    }
    // The owner also gets the names of the other classes his activities are in, so nothing he shared is shown as a bare id or lost.
    const owner=isOwner(identity,ownerEmail),known=new Set(classes.map(c=>c.id)),others=[];
    if(owner)for(const id of new Set(rows.flatMap(a=>a.classIds)))if(!known.has(id)&&validId(id))others.push({id,name:cleanText(await get(`${base}classes/${id}/name`),60)||id});
    // The campaign account gets the names of its one activity's classes, and nothing else more than a teacher.
    const his=grant?rows.find(a=>a.campaign&&grant.made&&a.id===grant.made.id):null;
    if(his&&!owner)for(const id of his.classIds)if(!known.has(id)&&validId(id))others.push({id,name:cleanText(await get(`${base}classes/${id}/name`),60)||id});
    return{activities:rows,classes,folders,maxBytes:MAX_BYTES,...(grant?{campaign:{id:his?his.id:''},...(owner?{}:{otherClasses:others})}:{}),...(owner?{owner:true,otherClasses:others,maxClasses:MAX_CLASSES}:{})};
  }

  // The owner's list of classes to choose from: every active class, by school. Test classes are marked, so the page can keep them apart.
  if(action==='distribution'){
    // For the campaign activity: only its approved classes.
    if(body?.campaign===true){
      if(!grant)throw fail('That is not available.',404);
      const {classes}=await campaign.approvedClasses({get,grant,classCard});
      return{classes,schools:[{id:grant.schoolId,name:cleanText(await get(`${base}schools/${grant.schoolId}/name`),80)||'School'}],maxClasses:grant.classes.length};
    }
    if(!isOwner(identity,ownerEmail))throw fail('Only the site owner can do that.');
    const [ids,schools]=await Promise.all([store.keys(base+'classes'),get(base+'schools')]);
    const cards=(await Promise.all(ids.filter(validId).slice(0,500).map(id=>classCard(get,id)))).filter(Boolean);
    const schoolName=id=>cleanText(schools&&schools[id]&&schools[id].name,80);
    for(const c of cards)if(!schoolName(c.schoolId))c.schoolId='';
    return{classes:cards.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'})),
      schools:[...new Set(cards.map(c=>c.schoolId))].filter(Boolean).map(id=>({id,name:schoolName(id)})).sort((a,b)=>a.name.localeCompare(b.name)),maxClasses:MAX_CLASSES};
  }

  // Folders belong to the teacher who made them (an admin working here gets their own).
  if(action==='folderSave'||action==='folderDelete'){
    await requireTeacher({get,identity,ownerEmail,stagingPassword});
    const mine=await get(FOLDERS+identity.uid)||{};
    if(action==='folderSave'){
      const name=cleanText(body?.name,40);
      if(!name)throw fail('Give the folder a name.',400);
      let fid=body?.id;
      if(fid!==undefined&&fid!==null&&fid!==''){
        if(!FOLDER_ID.test(fid)||!mine[fid])throw fail('That folder does not exist.',404);
        await store.update({[`${FOLDERS}${identity.uid}/${fid}/name`]:name});
        return{id:fid,name};
      }
      if(Object.keys(mine).length>=MAX_FOLDERS)throw fail('You already have '+MAX_FOLDERS+' folders.',409);
      if(Object.values(mine).some(f=>f&&String(f.name).toLowerCase()===name.toLowerCase()))throw fail('You already have a folder with that name.',409);
      do{fid='fd_'+newAddonId(random).slice(3,19)}while(mine[fid]);
      await store.update({[`${FOLDERS}${identity.uid}/${fid}`]:{name,at:now()}});
      return{id:fid,name};
    }
    const fid=body?.id;
    if(!FOLDER_ID.test(fid)||!mine[fid])throw fail('That folder does not exist.',404);
    // Deleting a folder never deletes an activity: its activities go back to Unsorted.
    const updates={[`${FOLDERS}${identity.uid}/${fid}`]:null};
    for(const aid of Object.keys(await get(`${ROOT}byOwner/${identity.uid}`)||{}).filter(validAddonId)){
      const st=await get(`${ROOT}state/${aid}`);
      if(st&&st.folder===fid)updates[`${ROOT}state/${aid}/folder`]=null;
    }
    await store.update(updates);
    return{deleted:true};
  }

  if(action==='upload'){
    const classIds=[...new Set(Array.isArray(body?.classIds)?body.classIds:[])];
    if(!classIds.length||classIds.length>MAX_CLASSES)throw fail('Choose at least one of your classes.',400);
    for(const c of classIds)await authorize({get,identity,classId:c,ownerEmail,stagingPassword});
    // The owner is not tied to a list of classes, so a class he names must really exist and be in use.
    if(isOwner(identity,ownerEmail)&&!body?.id)for(const c of classIds)if(!await classCard(get,c))throw fail('One of those classes does not exist or is not in use.',404);
    const size=checkHtml(body?.html);
    const name=cleanText(body?.name,60);
    if(!name)throw fail('Give the activity a title.',400);
    const icon=cleanText(body?.icon,16)||'🧩';
    let id=body?.id,existing=null;
    if(id!==undefined&&id!==null&&id!==''){
      if(!validAddonId(id))throw fail('Choose a valid activity.',400);
      existing=await loadRecord({get,id});
      if(!existing||!await canManage({get,identity,record:existing,ownerEmail,stagingPassword}))throw fail('You can only replace your own activity.',404);
      if(existing.state.campaign===true)throw fail('The mivtza file cannot be replaced.',409);
    }else{
      const mineCount=Object.keys(await get(`${ROOT}byOwner/${identity.uid}`)||{}).length;
      if(mineCount>=MAX_PER_TEACHER)throw fail('You already have '+MAX_PER_TEACHER+' activities. Delete one first.',409);
      do{id=newAddonId(random)}while(await get(`${ROOT}owners/${id}`));
    }
    for(const c of classIds){
      const n=(await idsForClass(get,c)).filter(x=>x!==id).length;
      if(n>=MAX_PER_CLASS)throw fail('That class already has '+MAX_PER_CLASS+' activities.',409);
    }
    const stamp=now(),version=(existing?Number(existing.profile.version)||0:0)+1;
    const hash=crypto.createHash('sha256').update(body.html,'utf8').digest('hex');
    await bucket.file(`classActivities/${id}.html`).save(Buffer.from(body.html,'utf8'),{resumable:false,contentType:'text/html; charset=utf-8',metadata:{cacheControl:'no-store'}});
    const oldClasses=existing?Object.keys(existing.profile.classIds||{}):[];
    const ownerUid=existing?existing.owner:identity.uid;
    const updates={
      [`${ROOT}owners/${id}`]:ownerUid,
      [`${ROOT}byOwner/${ownerUid}/${id}`]:true,
      [`${ROOT}profile/${id}`]:{name,icon,classIds:Object.fromEntries(classIds.map(c=>[c,true])),version,createdAt:existing?existing.profile.createdAt||stamp:stamp,updatedAt:stamp},
      [`${ROOT}state/${id}`]:{hidden:existing?existing.state.hidden===true:false,size,hash,...(/sols-done/.test(body.html)?{tellsFinish:true}:{}),...(approval.MARK.test(body.html)?{approval:true}:{}),uploadedAt:stamp,uploadedBy:identity.uid,...(existing&&existing.state.archived===true?{archived:true}:{}),...(existing&&typeof existing.state.folder==='string'&&existing.state.folder?{folder:existing.state.folder}:{})}
    };
    for(const c of classIds){updates[`${ROOT}byClass/${c}/${id}`]=true;if(!oldClasses.includes(c))updates[`${USE}${c}/${id}/given`]=stamp}
    for(const c of oldClasses)if(!classIds.includes(c))updates[`${ROOT}byClass/${c}/${id}`]=null;
    // A replaced file gets a new picture (the teacher's browser sends it next); the old one would be wrong.
    if(existing)updates[PREVIEWS+id]=null;
    // Replacing the file keeps every boy's saved progress unless the teacher chose "Reset progress".
    if(existing&&body.resetProgress===true)for(const c of new Set([...oldClasses,...classIds])){updates[`${PROGRESS}${c}/${id}`]=null;Object.assign(updates,await notDone(get,c,id))}
    await store.update(updates);
    return{id,version,size,replaced:!!existing,progressReset:!!existing&&body.resetProgress===true};
  }

  // update / delete: one existing activity
  const id=body?.id;
  if(!validAddonId(id))throw fail('Choose a valid activity.',400);
  const record=await loadRecord({get,id});
  if(!record||!await canManage({get,identity,record,ownerEmail,stagingPassword}))throw fail('You can only change your own activities.',404);
  // The one campaign activity: nobody deletes it, resets it or changes its classes in the ordinary way, so its report and acts stay whole.
  if(record.state.campaign===true&&(action==='delete'||action==='resetProgress'||(action==='update'&&body.classIds!==undefined)))throw fail(action==='delete'?'The mivtza cannot be deleted. Hide or archive it instead.':action==='update'?'The classes of the mivtza cannot be changed here.':'Saved work in the mivtza cannot be reset.',409);
  if(action==='delete'){
    const updates={[`${ROOT}owners/${id}`]:null,[`${ROOT}byOwner/${record.owner}/${id}`]:null,[`${ROOT}profile/${id}`]:null,[`${ROOT}state/${id}`]:null,[PREVIEWS+id]:null};
    for(const c of Object.keys(record.profile.classIds||{})){updates[`${ROOT}byClass/${c}/${id}`]=null;updates[`${PROGRESS}${c}/${id}`]=null;updates[`${USE}${c}/${id}`]=null}
    await store.update(updates);
    await bucket.file(`classActivities/${id}.html`).delete({ignoreNotFound:true}).catch(()=>{});
    return{deleted:true};
  }
  if(action==='preview'){
    const image=body?.image;
    if(typeof image!=='string'||image.length>MAX_PREVIEW_CHARS||!PREVIEW_URL.test(image))throw fail('That picture is not usable.',400);
    await store.update({[PREVIEWS+id]:image});
    return{saved:true};
  }
  // Saved progress: who has some (progress), and reset one boy or the whole class for this activity (resetProgress).
  if(action==='progress'||action==='resetProgress'){
    const classId=body?.classId;
    if(!record.profile.classIds||record.profile.classIds[classId]!==true)throw fail('That activity is not in this class.',400);
    await authorize({get,identity,classId,ownerEmail,stagingPassword});
    const node=`${PROGRESS}${classId}/${id}`;
    if(action==='progress'){
      const saved=await get(node)||{};
      const names=new Map((await roster({get,classId})).map(r=>[r.id,r.name]));
      const rows=Object.keys(saved).filter(validId).map(studentId=>({studentId,name:names.get(studentId)||studentId,savedAt:Number(saved[studentId]&&saved[studentId].at)||0,size:Number(saved[studentId]&&saved[studentId].size)||0}));
      rows.sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
      return{students:rows,roster:[...names].map(([studentId,name])=>({studentId,name}))};
    }
    const studentId=body?.studentId;
    if(studentId===undefined||studentId===null||studentId===''){await store.update({[node]:null,...await notDone(get,classId,id)});return{reset:true,scope:'class'}}
    if(!validId(studentId))throw fail('Choose a valid student.',400);
    await store.update({[`${node}/${studentId}`]:null,...await notDone(get,classId,id,studentId)});
    return{reset:true,scope:'student',studentId};
  }
  // assign (owner only): add or take away exactly these classes. Every class that is not named stays as it is, and so do Shown / Hidden,
  // the file and every boy's saved progress (also in a class it is taken away from, for when it is given back).
  if(action==='assign'){
    // The campaign activity: only its own account, and only its approved classes. Any other activity: only the site owner, as before.
    const byGrant=campaign.isHis(grant,record);
    if(record.state.campaign===true?!byGrant:!isOwner(identity,ownerEmail))throw fail('Only the site owner can do that.');
    const allowed=byGrant?new Set((await campaign.approvedClasses({get,grant,classCard})).classes.map(c=>c.id)):null,maxClasses=byGrant?grant.classes.length:MAX_CLASSES;
    const list=v=>[...new Set(Array.isArray(v)?v:[])];
    const has={...(record.profile.classIds||{})},add=list(body.add).filter(c=>has[c]!==true),remove=list(body.remove).filter(c=>typeof c==='string'&&has[c]===true);
    for(const c of add){
      if(!await classCard(get,c))throw fail('One of those classes does not exist or is not in use.',404);
      if(!allowed)await authorize({get,identity,classId:c,ownerEmail,stagingPassword});
      else if(!allowed.has(c))throw fail('That class is not approved for the mivtza.',403);
      if((await idsForClass(get,c)).length>=MAX_PER_CLASS)throw fail('That class already has '+MAX_PER_CLASS+' activities.',409);
    }
    if(list(body.add).some(c=>remove.includes(c)))throw fail('A class cannot be added and taken away at once.',400);
    const total=Object.keys(has).length+add.length-remove.length;
    if(total<1)throw fail('Choose at least one class.',400);
    if(total>maxClasses)throw fail('One activity can be in '+maxClasses+' classes at most.',400);
    if(!add.length&&!remove.length)return{added:0,removed:0,classIds:Object.keys(has)};
    // One path for each class, so nothing else about the activity is written.
    const updates={[`${ROOT}profile/${id}/updatedAt`]:now()};
    for(const c of add){updates[`${ROOT}byClass/${c}/${id}`]=true;updates[`${ROOT}profile/${id}/classIds/${c}`]=true;has[c]=true;if(allowed)updates[`${campaign.HISTORY}${id}/${c}`]=now();if(!await get(`${USE}${c}/${id}/given`))updates[`${USE}${c}/${id}/given`]=now()}
    for(const c of remove){updates[`${ROOT}byClass/${c}/${id}`]=null;updates[`${ROOT}profile/${id}/classIds/${c}`]=null;delete has[c]}
    await store.update(updates);
    return{added:add.length,removed:remove.length,classIds:Object.keys(has)};
  }
  // update: any of name, hidden, classIds
  const updates={},profile={...record.profile},state={...record.state};
  if(body.name!==undefined){const name=cleanText(body.name,60);if(!name)throw fail('Give the activity a title.',400);profile.name=name}
  if(body.hidden!==undefined){if(typeof body.hidden!=='boolean')throw fail('Choose show or hide.',400);state.hidden=body.hidden;if(body.hidden===false)delete state.archived}
  // Archive hides it from students and tucks it into the Archive folder without deleting anything (saved progress stays).
  if(body.archived!==undefined){if(typeof body.archived!=='boolean')throw fail('Choose archive or restore.',400);if(body.archived){state.archived=true;state.hidden=true}else delete state.archived}
  if(body.folder!==undefined){
    if(body.folder===''||body.folder===null)delete state.folder;
    else{if(!FOLDER_ID.test(body.folder)||!await get(`${FOLDERS}${identity.uid}/${body.folder}`))throw fail('That folder does not exist.',404);state.folder=body.folder}
  }
  if(body.classIds!==undefined){
    const classIds=[...new Set(Array.isArray(body.classIds)?body.classIds:[])];
    if(!classIds.length||classIds.length>MAX_CLASSES)throw fail('Choose at least one of your classes.',400);
    for(const c of classIds)await authorize({get,identity,classId:c,ownerEmail,stagingPassword});
    for(const c of classIds)if(!(profile.classIds&&profile.classIds[c])&&(await idsForClass(get,c)).length>=MAX_PER_CLASS)throw fail('That class already has '+MAX_PER_CLASS+' activities.',409);
    for(const c of Object.keys(profile.classIds||{}))if(!classIds.includes(c))updates[`${ROOT}byClass/${c}/${id}`]=null;
    for(const c of classIds){updates[`${ROOT}byClass/${c}/${id}`]=true;if(!(profile.classIds&&profile.classIds[c]))updates[`${USE}${c}/${id}/given`]=now()}
    profile.classIds=Object.fromEntries(classIds.map(c=>[c,true]));
  }
  // Sorting into a folder or archiving is not a change to the activity itself, so it does not move it up the students' list.
  if(body.name!==undefined||body.classIds!==undefined||(body.hidden!==undefined&&body.archived===undefined))profile.updatedAt=now();
  updates[`${ROOT}profile/${id}`]=profile;updates[`${ROOT}state/${id}`]=state;
  await store.update(updates);
  return{updated:true};
}

// The separate add-ons address calls this for /a/<id>/?t=<token>. Returns {status, html?}. The token is only a short pass
// from "open"; shown / off switch are checked again here, so hiding, deleting or switching off takes effect on the next load.
// The link works once and only as the content of the viewer's frame:
//   • fetchDest is the browser's own Sec-Fetch-Dest header. A page opened by typing or pasting the address says "document" (not
//     "iframe") and is refused WITHOUT using up the link, so the real frame still loads. A browser that sends no such header
//     is still held by the one-use rule below.
//   • The pass is taken (deleted) the moment the page is served; a second use, a saved copy of the address, or an expired
//     pass all get "not available".
//   • The pass names the student and class it was made for: that student must still be in the class and the class not locked.
async function serve({id,token,store,bucket,now=Date.now,fetchDest=''}){
  if(!validAddonId(id)||typeof token!=='string'||!TOKEN.test(token))return{status:404};
  if(fetchDest&&String(fetchDest).toLowerCase()!=='iframe')return{status:404};
  const entry=await store.get(`${ROOT}tokens/${token}`);
  if(!entry||entry.id!==id||!(Number(entry.exp)>Math.floor(now()/1000)))return{status:404};
  const get=store.get;
  const r=await loadRecord({get,id});
  if(!r||r.disabled)return{status:404};
  if(!entry.preview){
    // A student's pass: it must name him and his class, and everything is checked again now.
    const classId=String(entry.classId||''),studentId=String(entry.studentId||'');
    if(!validId(classId)||!validId(studentId)||!(r.profile.classIds&&r.profile.classIds[classId]===true)||r.state.hidden===true)return{status:404};
    if(await get(`${base}classes/${classId}/active`)===false)return{status:404};
    const member=await get(`${base}classes/${classId}/members/${studentId}`);
    if(!member||member.active===false)return{status:404};
    if(await lockedFor({get,classId,studentId,now}))return{status:404};
  }
  // A teacher's preview of a hidden one is allowed only until the pass expires, and the pass was only given to someone allowed to manage it.
  const [data]=await bucket.file(`classActivities/${id}.html`).download().catch(()=>[null]);
  if(!data)return{status:404};
  // Use it up. Only one request can win this.
  const taken=await store.take(`${ROOT}tokens/${token}`);
  if(!taken||taken.id!==id)return{status:404};
  // Student Screens: the page records itself when the boy's page asks (see class-activities-mirror.cjs). Nothing else about the page changes.
  return{status:200,html:mirror.inject(data)};
}

module.exports={FOLDER_ID,MAX_FOLDERS,handle,serve,pageHeaders,checkHtml,cleanText,validAddonId,MAX_BYTES,MAX_PER_CLASS,TOKEN_SECONDS,FEATURE,ADDON_ID};
