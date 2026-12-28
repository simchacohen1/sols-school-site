'use strict';
const crypto=require('node:crypto');
const words=require('./words.json');
// Story 2 (Living Dream): stages, words and known Story 1 words, built by scripts/yiddish-story2-build.cjs.
const story2=require('./story2.json');const words2=story2.words;
const studentTools=require('../student-tool-policy.js');
const classDay=require('../class-day.cjs');
const lockAllow=require('../lock-allow-server.cjs');
const oneLockServer=require('../one-lock-server.cjs');
const vm=require('node:vm'),fs=require('node:fs');
const sandbox={window:{},Intl,Date,console};vm.runInNewContext(fs.readFileSync(__dirname+'/site-policy.js','utf8'),sandbox);const policy=sandbox.window.B3SiteSettings;
const fail=(code,message,details)=>{throw Object.assign(new Error(message),{code},details?{details}:{})};
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
const random=()=>crypto.randomBytes(24).toString('hex');
const defaults=()=>({version:0,unlocked:{et:0,wt:0},sections:[0,1,2,3].map((g)=>({start:g*300,end:g===3?1194:(g+1)*300,first:[0,10,17,26][g],last:[9,16,25,35][g],verified:false,words:words.filter(w=>w.group===g).map(w=>w.id)}))});
const WORKSPACE='b3-2026';
const validKey=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);

function validateConfig(c){if(!c||!Number.isInteger(c.version)||c.version<0||!Array.isArray(c.sections)||c.sections.length!==4)fail(400,'Invalid lesson settings.');for(const t of Object.keys(c.unlocked||{}))if(!Number.isInteger(c.unlocked?.[t])||c.unlocked[t]<0||c.unlocked[t]>4)fail(400,'Choose 0–4 open sections.');let end=0,last=-1;const ids=new Set();c.sections.forEach((s,i)=>{if(!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start!==end||s.end<=s.start||s.end>1194||!Number.isInteger(s.first)||!Number.isInteger(s.last)||s.first!==last+1||s.last<s.first||s.last>35||typeof s.verified!=='boolean'||!Array.isArray(s.words)||s.words.length<1||s.words.length>12)fail(400,'Sections must be continuous, with valid audio times, paragraphs, and 1–12 words.');s.words.forEach(id=>{if(!words.some(w=>w.id===id)||ids.has(id))fail(400,'Each word may be assigned only once.');ids.add(id)});if(Object.values(c.unlocked||{}).some(n=>n>i)&&!s.verified)fail(400,'Check the audio and words before unlocking this section.');end=s.end;last=s.last});if(end!==1194||last!==35)fail(400,'Sections must include the complete recording and transcript.');const totalSteps=c.sections.reduce((n,s)=>n+Math.max(1,Math.ceil(s.words.length/4)),0);for(const t of Object.keys(c.unlockedSteps||{}))if(!Number.isInteger(c.unlockedSteps[t])||c.unlockedSteps[t]<0||c.unlockedSteps[t]>totalSteps)fail(400,'Choose a valid number of open steps.');return c}
const stepsInSection=s=>Math.max(1,Math.ceil(((s&&s.words)||[]).length/4));
// Open steps for one track. unlockedSteps is authoritative; older records only
// have unlocked (whole sections), so derive the steps from those.
function stepsOpen(c,track){const n=c.unlockedSteps&&c.unlockedSteps[track];if(Number.isInteger(n))return n;let s=0;const secs=Array.isArray(c.sections)?c.sections:[];for(let k=0;k<Math.min(Number(c.unlocked?.[track])||0,secs.length);k++)s+=stepsInSection(secs[k]);return s}
// Number of sections a student must be able to enter to reach the given step.
function sectionsForSteps(sections,steps){let s=0,k=0;while(k<sections.length&&s<steps){s+=stepsInSection(sections[k]);k++}return k}
function publicRound(r){if(!r)return null;return {id:r.id,group:r.group,part:Number.isInteger(r.part)?r.part:null,index:r.index,total:r.items.length,finished:r.index===r.items.length,question:r.items[r.index]||null}}
function makeService(store,verifyTeacher,now=Date.now){
const get=async p=>(await store.get(p));
const legacy=c=>['et','wt'].includes(c);
const configPath=c=>!c||legacy(c)?'yiddishPrivate/config':'yiddishPrivate/classes/'+WORKSPACE+'/'+c+'/config';
const studentPath=(c,id)=>legacy(c)?'yiddishPrivate/students/'+id:'yiddishPrivate/classes/'+WORKSPACE+'/'+c+'/students/'+id;
// Migration bridge: ET/WT students who have no central passcode yet may use the
// individual passcode from the private legacy list (never the shared 5770 default).
async function passcodeFor(id,profile,classId){const priv=String((await get('b3Private/passcodes/'+id))?.passcode||'').trim();if(priv)return priv;const central=String(profile?.passcode||'').trim();if(central)return central;if(!legacy(classId))return '';const old=await get('posukPractice/allowedStudents/'+id);const p=String(old?.passcode||'').trim();return old&&old.active!==false&&p&&p!=='5770'?p:''}
// B3's own classes always have the Wine Merchant story. Any other class gets it only
// when the admin grants it (Owner Admin > Class Content), stored where teachers cannot write.
const STORY_GRANT='yiddishWineMerchant';
// Paragraph start/end times for the Wine Merchant story audio, edited by the owner in yiddish/sync.html.
const TIMES_PATH='yiddishPrivate/storyTimes/wineMerchant';
const storyTimes=async()=>{const v=await get(TIMES_PATH);return v&&v.starts?{starts:v.starts,ends:v.ends||{},updatedAt:v.updatedAt||0}:null};
function validateTimes(starts,ends){
 const ok=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length<=60&&Object.entries(o).every(([k,v])=>/^\d{1,2}$/.test(k)&&Number(k)<=60&&typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1300);
 if(!ok(starts)||!ok(ends||{}))fail(400,'Invalid story times.');
 const ks=Object.keys(starts).map(Number).sort((a,b)=>a-b);
 for(let i=1;i<ks.length;i++)if(starts[ks[i]]<=starts[ks[i-1]])fail(400,'Paragraph '+ks[i]+' starts before paragraph '+ks[i-1]+'.');
 for(const [k,v] of Object.entries(ends||{}))if(starts[k]!==undefined&&v<=starts[k])fail(400,'Paragraph '+k+' ends before it starts.');
 const r=o=>Object.fromEntries(Object.entries(o||{}).map(([k,v])=>[k,Math.round(v*10)/10]));
 return {starts:r(starts),ends:r(ends)};
}
const storyGranted=async c=>legacy(c)||(validKey(c)&&(await get('b3Games/workspaces/'+WORKSPACE+'/contentGrants/'+c+'/'+STORY_GRANT))===true);
const freshConfig=c=>{const d=defaults();if(c&&!legacy(c))d.unlocked={[c]:0};return d};
const cfg=async c=>{const saved=await get(configPath(c));if(saved)return saved;const d=defaults();if(c&&!legacy(c))d.unlocked={[c]:0};return d};
async function teacher(token,classId){
 const t=await verifyTeacher(token).catch(()=>null);
 if(!t||t.email_verified!==true)fail(403,'Teacher sign-in required.');
 if(classId&&!validKey(classId))fail(400,'Choose a valid class.');
 if(t.email==='simcha5770@gmail.com')return {owner:true,classId:classId||'et'};
 const row=await get('b3Games/workspaces/'+WORKSPACE+'/teachers/'+t.uid);
 if(!validKey(classId)||!row||row.active===false||row.classIds?.[classId]!==true)fail(403,'This class is not assigned to your teacher account.');
 const c=await get('b3Games/workspaces/'+WORKSPACE+'/classes/'+classId);
 if(!c||c.active===false||c.toolGrants?.yiddish!==true)fail(403,'Yiddish is not enabled for this class.');
 return {owner:false,classId};
}
async function studentRecord(id,classId){
 const profile=await get('b3Games/students/'+id+'/profile');
 const memberships=await get('b3Games/students/'+id+'/memberships')||{};
 if(profile?.active===false)fail(403,'Your access is turned off. Ask your teacher.');
 const active=Object.values(memberships).filter(m=>m&&m.active!==false&&m.workspaceId===WORKSPACE&&validKey(m.classId));
 const selected=active.find(m=>m.classId===classId)||(!classId&&active.length===1?active[0]:null);
 if(!selected)fail(403,'Choose an active class on Fun Torah Tools before opening Yiddish.');
 const c=await get('b3Games/workspaces/'+WORKSPACE+'/classes/'+selected.classId);
 if(!c||c.active===false||!c.members?.[id]||c.members[id].active===false)fail(403,'Your class membership is inactive. Ask your teacher.');
 if(!studentTools.allowed(c,id,'yiddish'))fail(403,'Your teacher has turned off Yiddish for you.');
 return {profile,classId:selected.classId,classRecord:c};
}
async function identity(body){
 const t=String(body.token||'');if(!/^[a-f0-9]{48}$/.test(t))fail(401,'Please sign in again.');
 const session=await get('yiddishPrivate/sessions/'+hash(t));if(!session||session.expires<now())fail(401,'Please sign in again.');
 const row=await studentRecord(session.studentId,session.classId),classId=row.classId;
 if(row.profile&&session.passcodeHash!==hash(await passcodeFor(session.studentId,row.profile,classId)))fail(401,'Your passcode changed. Sign in again.');
 // The one lock (step 5), once switched on: Yiddish must be open for this boy (all his classes asked). Off: the checks below, as before.
 if(await oneLockServer.isOn({get},WORKSPACE,classId)){
  if((await oneLockServer.forBoy({get},{workspaceId:WORKSPACE,studentId:session.studentId,classId,item:'yiddish',now:now()})).open!==true)fail(403,'Yiddish is closed right now.');
  return {id:session.studentId,name:row.profile?.name||row.classRecord.members[session.studentId].name||session.studentId,classId};
 }
 const settings=await get('b3Games/siteSettings')||{};
 if(settings.siteEnabled===false)fail(403,'Yiddish is closed for your class right now.');   // the owner's emergency lock beats everything
 // Yiddish is a learning game: it closes in class with the other games (owner, 16 Dec 2026). A class outside B3 that does not keep to its times
 // is open unless it is locked, as it always was (class-day.cjs).
 const arcade='multiplayerCenter/workspaces/'+WORKSPACE+'/classes/'+classId,schedule=legacy(classId)?null:await get(arcade+'/schedule');
 // "Allow now": the teacher let Yiddish through the class lock or the class time for a while. The page (game-gate.js) lets the boy in, so the
 // server must too. Read only when the class is closed; the emergency lock and the tool switches still win.
 const allowNow=async()=>lockAllow.allowedThroughLock({item:'yiddish',classId,settings,classRow:{...row.classRecord,schedule},itemAccess:await get(arcade+'/itemAccess')||{},date:new Date(now())});
 if(legacy(classId)){
  if(!policy.isGameEnabledForClass(settings,classId,'yiddish')||!(classDay.isOpen({classId,settings},now())||policy.studentHasGameOverride(settings,session.studentId,'yiddish')||(String(settings.classLockedGameOverride?.[classId]||'').split(',').map(v=>v.trim()).includes('yiddish')&&!(Number(settings.classLockedGameOverrideUntil?.[classId]?.yiddish)>0&&Number(settings.classLockedGameOverrideUntil[classId].yiddish)<=now()))||await allowNow()))fail(403,'Yiddish is closed for your class right now.');
 }else if(row.classRecord.toolGrants?.yiddish!==true||(!(Number(row.classRecord.access?.stars?.yiddish)>now())&&!classDay.isOpen({classId,access:row.classRecord.access,siteEnabled:row.classRecord.siteEnabled,schedule},now())&&!await allowNow()))fail(403,'Yiddish is closed for your class right now.');
 return {id:session.studentId,name:row.profile?.name||row.classRecord.members[session.studentId].name||session.studentId,classId};
}

// ---- Story 2 (Living Dream) ----
// Kept apart from Story 1: its own config and progress paths, so Story 1 records are never rewritten.
// Its stages and words come from story2.json; the saved config only holds the open steps per track.
const config2Path=c=>!c||legacy(c)?'yiddishPrivate/story2/config':'yiddishPrivate/classes/'+WORKSPACE+'/'+c+'/story2/config';
const student2Path=(c,id)=>legacy(c)?'yiddishPrivate/story2/students/'+id:'yiddishPrivate/classes/'+WORKSPACE+'/'+c+'/story2/students/'+id;
const tracks2=c=>c&&!legacy(c)?{[c]:0}:{et:0,wt:0};
function withStory2(saved,c){const t=tracks2(c),next={version:Number.isInteger(saved?.version)?saved.version:0,unlocked:{...t},unlockedSteps:{...t},sections:structuredClone(story2.sections)};for(const k of Object.keys(saved?.unlockedSteps||{}))if(Number.isInteger(saved.unlockedSteps[k])&&saved.unlockedSteps[k]>=0&&saved.unlockedSteps[k]<=story2.steps.length)next.unlockedSteps[k]=saved.unlockedSteps[k];for(const k of Object.keys(next.unlockedSteps))next.unlocked[k]=sectionsForSteps(next.sections,next.unlockedSteps[k]);return next}
const cfg2=async c=>withStory2(await get(config2Path(c)),c);
// Story 1 is finished once every Story 1 word has been through a completed practice round,
// which happens when the boy has finished a practice round in every Story 1 step.
function story1Done(c,progress){const ids=(c.sections||[]).flatMap(s=>s.words||[]);const p=progress||{};return ids.length>0&&ids.every(id=>Number(p[id]?.rounds)>=1)}
const story1Words=c=>(c.sections||[]).flatMap(s=>s.words||[]);
// Practice round, Story Detective and answers, shared by both stories.
async function practice(b,who,c,path,opts){
 if(b.action==='start'){allowed(c,who,b.group);const shuffle=a=>a.map(v=>({v,n:crypto.randomInt(1000000)})).sort((a,b)=>a.n-b.n).map(x=>x.v);const secWords=c.sections[b.group].words;let selected=secWords,part=null;if(b.part!==undefined&&b.part!==null){part=Number(b.part);const parts=Math.max(1,Math.ceil(secWords.length/4));if(!Number.isInteger(part)||part<0||part>=parts)fail(400,'Choose a valid step.');const openSteps=c.unlockedSteps&&c.unlockedSteps[who.classId];const stepNo=c.sections.slice(0,b.group).reduce((n,s)=>n+Math.max(1,Math.ceil(s.words.length/4)),0)+part+1;if(Number.isInteger(openSteps)&&stepNo>openSteps)fail(403,'This step is not open yet.');const fresh=secWords.slice(part*4,part*4+4);const earlier=[...c.sections.slice(0,b.group).flatMap(s=>s.words),...secWords.slice(0,part*4)];const prog=(await get(path))?.words||{};const review=opts.review?opts.review({stepNo,earlier,prog,shuffle}):shuffle(earlier).sort((x,y)=>(prog[x]?.credits||0)-(prog[y]?.credits||0)).slice(0,4);selected=[...fresh,...review]}const yiOf=id=>opts.pool.find(w=>w.id===id)?.yi;const round={id:random(),group:b.group,part,version:c.version,index:0,started:now(),items:shuffle(selected).map(id=>({wordId:id,choices:shuffle([id,...shuffle(opts.pool.filter(w=>w.id!==id&&w.yi!==yiOf(id)).map(w=>w.id)).slice(0,3)])})),results:{},responses:{}};await store.tx(path,p=>{p=p||{};p.rounds=p.rounds||{};p.rounds[round.id]=round;p.round=round;const ids=Object.keys(p.rounds).sort((a,b)=>(p.rounds[b]?.started||0)-(p.rounds[a]?.started||0));for(const id of ids.slice(6))delete p.rounds[id];return p});return {round:publicRound(round)}}
 if(b.action==='storyAnswer'){allowed(c,who,b.group);const sec=c.sections[b.group],paragraph=Number(b.paragraph),position=Number(b.position),total=Number(b.total),wrongCount=Number(b.wrongCount),requestId=String(b.requestId||'');if(!Number.isInteger(paragraph)||paragraph<sec.first||paragraph>sec.last||!Number.isInteger(position)||position<1||!Number.isInteger(total)||total<1||position>total||!Number.isInteger(wrongCount)||wrongCount<0||wrongCount>20||!/^[a-f0-9-]{20,64}$/.test(requestId))fail(400,'Invalid Story Detective result.');await store.tx(path,p=>{p=p||{};p.storyDetective=p.storyDetective||{sections:{},responses:{}};const sd=p.storyDetective;sd.sections=sd.sections||{};sd.responses=sd.responses||{};if(sd.responses[requestId])return p;const key=String(b.group),ss=sd.sections[key]||{answers:0,firstTryCorrect:0,misses:0,completedRounds:0,paragraphs:{}};ss.answers=Number(ss.answers||0)+1;ss.firstTryCorrect=Number(ss.firstTryCorrect||0)+(wrongCount===0?1:0);ss.misses=Number(ss.misses||0)+wrongCount;ss.lastPosition=position;ss.lastTotal=total;ss.lastParagraph=paragraph;ss.lastActive=now();if(position===total)ss.completedRounds=Number(ss.completedRounds||0)+1;ss.paragraphs=ss.paragraphs||{};const pk=String(paragraph),ps=ss.paragraphs[pk]||{answers:0,firstTryCorrect:0,misses:0};ps.answers=Number(ps.answers||0)+1;ps.firstTryCorrect=Number(ps.firstTryCorrect||0)+(wrongCount===0?1:0);ps.misses=Number(ps.misses||0)+wrongCount;ps.lastActive=now();ss.paragraphs[pk]=ps;sd.sections[key]=ss;sd.lastGroup=b.group;sd.lastActive=now();sd.responses[requestId]=now();const responseIds=Object.keys(sd.responses).sort((a,b)=>Number(sd.responses[b]||0)-Number(sd.responses[a]||0));for(const id of responseIds.slice(200))delete sd.responses[id];p.storyDetective=sd;p.lastActive=now();return p});return {ok:true}}
 if(b.action==='answer'){let result,error;await store.tx(path,p=>{error=null;result=null;p=p||{};p.rounds=p.rounds||{};const r=(p.round&&p.round.id===b.roundId)?p.round:p.rounds[b.roundId];if(!r){error='This practice round could not be found. Press Practice this section to start again.';return p}if(r.responses?.[b.requestId]){result={...r.responses[b.requestId],progress:r.responses[b.requestId].progress||{}};return p}try{allowed(c,who,r.group)}catch(e){error=e.message;return p}if(opts.closed&&opts.closed(r)){error='Your teacher closed this step.';return p}if(r.version!==c.version){error='Your teacher changed this lesson. Start a new round.';return p}const q=r.items[r.index];if(!q||b.index!==r.index||!q.choices.includes(b.answer)||!/^[a-f0-9-]{20,64}$/.test(b.requestId||'')){error='This answer is no longer current.';return p}r.results=r.results||{};r.responses=r.responses||{};const correct=b.answer===q.wordId;r.results[q.wordId]=r.results[q.wordId]||{wrong:[],firstTry:true};const a=r.results[q.wordId];a.wrong=a.wrong||[];if(!correct){if(!a.wrong.includes(b.answer))a.wrong.push(b.answer);a.firstTry=false}else{r.index++;if(r.index===r.items.length){p.words=p.words||{};for(const item of r.items){const id=item.wordId,v=p.words[id]||{credits:0,rounds:0};v.rounds++;if(r.results[id]?.firstTry)v.credits=Math.min(2,v.credits+1);v.lastSeen=now();p.words[id]=v}p.lastActive=now()}}result={correct,firstTry:a.firstTry,round:publicRound(r),progress:p.words||{}};r.responses[b.requestId]=result;p.rounds[r.id]=r;if(p.round&&p.round.id===r.id)p.round=r;if(r.index===r.items.length){for(const id of Object.keys(p.rounds)){if(id!==r.id&&p.rounds[id]?.index===p.rounds[id]?.items?.length)delete p.rounds[id]}}return p});if(error)fail(409,error);return result}
 fail(400,'Unknown action.');
}
function allowed(c,who,g){if(!Number.isInteger(g)||g<0||g>3||g>=c.unlocked[who.classId]||!c.sections[g].verified)fail(403,'This section is not open yet.')}
return async function handle(b,ip='unknown'){
 if(!b||typeof b.action!=='string')fail(400,'Choose an action.');
 if(b.action.startsWith('teacher')){
  const access=await teacher(b.idToken,b.classId),classId=access.classId;
  if(legacy(classId)&&!access.owner)fail(403,'Legacy B3 lesson editing is available to the owner during migration.');
  if(b.action==='teacherLoad'){
   const [c,classRow]=await Promise.all([cfg(classId),get('b3Games/workspaces/'+WORKSPACE+'/classes/'+classId)]);
   const members=legacy(classId)&&access.owner?await get('posukPractice/allowedStudents'):classRow?.members;
   const roster={},students={},students2={};
   for(const [id,v] of Object.entries(members||{})){
    if(v.active===false)continue;
    const memberships=legacy(classId)?await get('b3Games/students/'+id+'/memberships'):null;
    const studentClass=legacy(classId)?(v.classId||Object.values(memberships||{}).find(m=>m.active!==false&&m.workspaceId===WORKSPACE&&legacy(m.classId))?.classId):classId;
    if(!studentClass)continue;
    roster[id]={name:v.name||id,classId:studentClass};
    students[id]=await get(studentPath(classId,id))||{};
    students2[id]=await get(student2Path(classId,id))||{};
   }
   return {config:c,roster,students,classId,storyGranted:await storyGranted(classId),storyTimes:await storyTimes(),owner:access.owner,story2:{config:await cfg2(classId),students:students2,teacherOnly:true}};   // teacherOnly: open steps alone decide (issue 1580)
  }
  // Only the words in this class's Story 1 lessons: no students, no progress. The story reader colors them for the teacher as for the boys.
  if(b.action==='teacherStory1Words')return {classId,story1Words:story1Words(await cfg(classId))};
  if(b.action==='teacherSaveTimes'){
   if(!access.owner)fail(403,'Only the owner account can change the story times.');
   const v=validateTimes(b.starts,b.ends);
   await store.set(TIMES_PATH,{...v,updatedAt:now()});
   return {ok:true,storyTimes:await storyTimes()};
  }
  // IMPORTANT (Realtime Database transactions): the update function is first
  // called with the server's *locally cached* value, which in Cloud Functions
  // is usually null. Returning undefined aborts the transaction on the spot,
  // without ever asking the server. Deciding "conflict" from that first pass
  // made every lesson save fail with a false "Settings changed elsewhere".
  // So these handlers never abort: on a conflict or validation problem they
  // return the value they were given unchanged. Firebase then compares it with
  // the real server value and re-runs the function with that value; only the
  // decision from the final (committed) pass is used.
  if(b.action==='teacherSave'){
   // Saves the lesson content (audio sections and words). Unlock levels are
   // never written here; they are saved one track at a time with
   // teacherSetUnlock so ET and WT stay independent.
   if(!await storyGranted(classId))fail(403,'The admin has not given this class a Yiddish story yet.');
   const input=b.config;
   if(!input||!Number.isInteger(input.version)||input.version<0||!Array.isArray(input.sections))fail(400,'Invalid lesson settings.');
   const unlockKeys=['unlocked','unlockedSteps'].filter(k=>input[k]!==undefined);
   let outcome=null;
   await store.tx(configPath(classId),cur=>{
    outcome=null;
    const base=cur||freshConfig(classId);
    if(base.version!==input.version){outcome={code:409,message:'Another session changed these lesson settings. Refresh to see them before saving lesson edits.'};return cur}
    // Pages loaded before this fix still send both ET and WT unlock levels
    // with every lesson save. Never let those stale values overwrite the
    // per-track settings saved elsewhere.
    for(const t of new Set(unlockKeys.flatMap(k=>Object.keys(input[k]||{})))){
     if(stepsOpen(base,t)!==stepsOpen({sections:input.sections,unlocked:input.unlocked||{},unlockedSteps:input.unlockedSteps},t)){outcome={code:409,message:'This page is out of date. Refresh the page, then change the steps again.'};return cur}
    }
    const next={...base,sections:input.sections,version:base.version+1};
    try{validateConfig(next)}catch(e){outcome={code:e.code||400,message:e.message};return cur}
    return next;
   });
   if(outcome)fail(outcome.code,outcome.message);
   return {config:await cfg(classId)};
  }
  if(b.action==='teacherSetUnlock'&&b.story===2){
   // Opens Story 2 stages for one track. Only the open-step numbers are saved for Story 2;
   // they alone decide which steps the boys can use (issue 1580).
   if(!await storyGranted(classId))fail(403,'The admin has not given this class a Yiddish story yet.');
   const track=String(b.track||''),steps=b.steps,expected=b.expectedSteps;
   if(!validKey(track))fail(400,'Choose a valid track.');
   if(!legacy(classId)&&track!==classId)fail(400,'Settings must belong to the selected class.');
   if(legacy(classId)&&!legacy(track))fail(400,'Choose ET or WT.');
   if(!Number.isInteger(steps)||steps<0||steps>story2.steps.length)fail(400,'Choose a valid number of open steps.');
   if(expected!==undefined&&expected!==null&&!Number.isInteger(expected))fail(400,'Choose a valid number of open steps.');
   let outcome=null;
   await store.tx(config2Path(classId),cur=>{
    outcome=null;
    const base=withStory2(cur,classId);
    if(!Object.hasOwn(base.unlockedSteps,track)){outcome={code:400,message:'This track is not part of these lesson settings.'};return cur}
    const current=base.unlockedSteps[track];
    if(current===steps)return cur;
    if(Number.isInteger(expected)&&current!==expected){outcome={code:409,message:'Changed in another session.',current};return cur}
    return {version:base.version,unlockedSteps:{...base.unlockedSteps,[track]:steps}};
   });
   if(outcome)fail(outcome.code,outcome.message,outcome.current===undefined?undefined:{track,current:outcome.current});
   const saved=await cfg2(classId);
   if(saved.unlockedSteps[track]!==steps)fail(500,'Could not confirm the save. Please try again.');
   return {config:saved,track,steps,story:2};
  }
  if(b.action==='teacherSetUnlock'){
   // Changes the open steps of exactly one track. It does not bump the lesson
   // version, so students' practice rounds in progress are not interrupted.
   if(!await storyGranted(classId))fail(403,'The admin has not given this class a Yiddish story yet.');
   const track=String(b.track||''),steps=b.steps,expected=b.expectedSteps;
   if(!validKey(track))fail(400,'Choose a valid track.');
   if(!legacy(classId)&&track!==classId)fail(400,'Settings must belong to the selected class.');
   if(legacy(classId)&&!legacy(track))fail(400,'Choose ET or WT.');
   if(!Number.isInteger(steps)||steps<0)fail(400,'Choose a valid number of open steps.');
   if(expected!==undefined&&expected!==null&&!Number.isInteger(expected))fail(400,'Choose a valid number of open steps.');
   let outcome=null;
   await store.tx(configPath(classId),cur=>{
    outcome=null;
    const base=cur||freshConfig(classId);
    if(!Object.hasOwn(base.unlocked||{},track)){outcome={code:400,message:'This track is not part of these lesson settings.'};return cur}
    const current=stepsOpen(base,track);
    if(current===steps)return cur; // already saved (also covers retries)
    if(Number.isInteger(expected)&&current!==expected){outcome={code:409,message:'Changed in another session.',current};return cur}
    const next=structuredClone(base);
    next.unlockedSteps={...(next.unlockedSteps||{}),[track]:steps};
    next.unlocked={...next.unlocked,[track]:sectionsForSteps(next.sections,steps)};
    try{validateConfig(next)}catch(e){outcome={code:e.code||400,message:e.message};return cur}
    return next;
   });
   if(outcome)fail(outcome.code,outcome.message,outcome.current===undefined?undefined:{track,current:outcome.current});
   const saved=await cfg(classId);
   if(stepsOpen(saved,track)!==steps)fail(500,'Could not confirm the save. Please try again.');
   return {config:saved,track,steps};
  }
  fail(400,'Unknown teacher action.');
 }

 if(b.action==='login'){
  // Only WRONG passcodes use up the lockout allowance (issue #421). Correct sign-ins never do,
  // so a classroom sharing one internet address cannot lock itself out. Counter keys are hashes.
  const win=600000,addr=hash('ip:'+ip),id=String(b.studentId||'');
  const volumeKey='yiddishPrivate/loginVolume/'+addr,ipKey='yiddishPrivate/loginFailures/ip/'+addr,pairKey='yiddishPrivate/loginFailures/pair/'+hash(id+'|'+ip);
  let blocked=false;
  await store.tx(volumeKey,p=>{blocked=false;if(!p||p.until<now())p={count:0,until:now()+win};if(p.count>=1000){blocked=true;return undefined}return {...p,count:p.count+1}});
  if(blocked)fail(429,'Too many sign-in attempts. Try again in 10 minutes.');
  const rows=await Promise.all([get(ipKey),get(pairKey)]);
  if((rows[0]&&rows[0].until>=now()&&rows[0].count>=100)||(rows[1]&&rows[1].until>=now()&&rows[1].count>=8))fail(429,'Too many sign-in attempts. Try again in 10 minutes.');
  const wrong=async()=>{const bump=k=>store.tx(k,p=>{if(!p||p.until<now())p={count:0,until:now()+win};return {...p,count:p.count+1}});await Promise.all([bump(ipKey),bump(pairKey)]);fail(401,'Check your name and individual passcode.')};
  if(!validKey(id))fail(401,'Check your name and individual passcode.');
  const row=await studentRecord(id,b.classId),person=row.profile,code=person?await passcodeFor(id,person,row.classId):'';
  if(!person||!code||!crypto.timingSafeEqual(Buffer.from(hash(String(b.pin||'').trim())),Buffer.from(hash(code))))await wrong();
  const token=random();await store.set('yiddishPrivate/sessions/'+hash(token),{studentId:id,classId:row.classId,passcodeHash:hash(code),expires:now()+12*3600000});return {token};
 }
 const who=await identity(b),c=await cfg(who.classId),path=studentPath(who.classId,who.id);
 if(!await storyGranted(who.classId)){
  // Nothing is open and no progress is shown until the admin gives this class a story.
  if(b.action==='status')return {student:who,config:{...c,unlocked:{[who.classId]:0},unlockedSteps:{[who.classId]:0}},progress:{},round:null,noStory:true};
  fail(403,'Your class does not have a Yiddish story yet.');
 }

 if(b.story===2){
  // The teacher's open steps for this class decide alone who reads and practices Story 2 (owner, 27 Dec 2026, issue 1580).
  // Finishing Story 1 is reported (story1Done) but is not needed.
  const p1=await get(path)||{},done=story1Done(c,p1.words),c2=await cfg2(who.classId),path2=student2Path(who.classId,who.id);
  const openSteps=Number(c2.unlockedSteps[who.classId])||0,partsIn=s=>Math.max(1,Math.ceil(s.words.length/4)),stepsBefore=g=>c2.sections.slice(0,g).reduce((n,s)=>n+partsIn(s),0);
  // story1Words: the words in this class's own Story 1 lessons (the same for every boy, no progress), for the story colors.
  // The last step a round uses; a round without a step uses its whole section.
  const lastStep=(g,part)=>stepsBefore(g)+(Number.isInteger(part)?part+1:partsIn(c2.sections[g])),closed=r=>lastStep(r.group,r.part)>openSteps;
  if(b.action==='status'){const p2=await get(path2)||{};return {student:who,story:2,locked:openSteps<1,story1Done:done,config:c2,story1Words:story1Words(c),progress:p2.words||{},story1Progress:p1.words||{},round:p2.round&&!closed(p2.round)?publicRound(p2.round):null}}
  if(openSteps<1)fail(403,'Your teacher has not opened Story 2 yet.');
  if(b.action==='start'&&(b.part===undefined||b.part===null)&&c2.sections[b.group]&&lastStep(b.group,null)>openSteps)fail(403,'This step is not open yet.');
  if(b.action==='storyAnswer'&&Number(b.paragraph)<=c2.sections[b.group]?.last&&story2.steps.findIndex(s=>Number(b.paragraph)>=s.first&&Number(b.paragraph)<=s.last)>=openSteps)fail(403,'This step is not open yet.');
  const p1w=p1.words||{};
  // Review words: the Story 1 words that come up in this stage ("From Story 1"), then
  // earlier Story 2 words, then other Story 1 words. Up to 4, like Story 1.
  return practice(b,who,c2,path2,{closed,pool:[...words2,...words],review:({stepNo,earlier,prog,shuffle})=>{const cred=x=>Number((prog[x]||p1w[x])?.credits||0);const out=[];const add=list=>{for(const x of list)if(out.length<4&&!out.includes(x))out.push(x)};add(shuffle(story2.known[stepNo-1]||[]));add(shuffle(earlier).sort((x,y)=>cred(x)-cred(y)));add(shuffle(c.sections.flatMap(s=>s.words)).sort((x,y)=>cred(x)-cred(y)));return out}});
 }
 if(b.action==='status'){const p=await get(path)||{};return {student:who,config:c,progress:p.words||{},round:publicRound(p.round),storyTimes:await storyTimes(),story1Done:story1Done(c,p.words),story2Open:Number((await cfg2(who.classId)).unlockedSteps[who.classId])>0}}
 return practice(b,who,c,path,{pool:words});
}}
module.exports={makeService,defaults,validateConfig,hash,publicRound,stepsOpen,sectionsForSteps};
