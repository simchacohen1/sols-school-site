const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const {assertNoProductionFirebaseTarget} = require('./firebase-resource-targets.cjs');
if (!admin.apps.length) admin.initializeApp();
assertNoProductionFirebaseTarget(admin.apps[0]);
const rtdb = admin.database();

const teacherClassScope=require("./teacher-class-scope");
const rewardsStore=require('./rewards-store.cjs');
const balanceCore=require('./rewards-balance-core.cjs');
const chayusPoints=require('./chayus-points-core.cjs');
const chazaraLive=require('./chazara-live-core.cjs');
const shorashimWords=require('./shorashim-words-core.cjs');
const posukReviewCore=require('./posuk-review-core.cjs');
const submissionOpenCore=require('./submission-open-core.cjs');
const letterMarks=require('./rashi-letter-marks-core.cjs');
const studentTools=require('./student-tool-policy.js');
const {authorizePracticeStudent}=require('./student-practice-auth.cjs');
const classRewardCharge=require('./class-reward-charge-core.cjs');
const rashiCore=require('./rashi-recording-core.cjs');
const chazaraCap=require('./chazara-cap-core.cjs');
const stagingCors=require('./staging-cors.cjs');
const SR_ROOT = "studentRewards";
const ADMIN_EMAIL = typeof process !== "undefined" && process.env.B3_STAGING_DEPLOYMENT === "true"
  ? "owner@funtorahtools-staging.test"
  : "simcha5770@gmail.com";
const POINTS = Object.freeze({
  reading100: 3,
  translation100: 5,
  understand100: 3,
  chazara: 1,
  "chazara-recording": 2,
  "shorashim-recording": 2,
  "shorashim-no-hints": 3,
  [rashiCore.RASHI_SOURCE]: rashiCore.RASHI_POINTS,
});

function cors(req, res) {
  const origin = String(req.headers.origin || "");
  // Staging: the main staging address or any staging preview channel. Anywhere else: open, as before.
  const staging = stagingCors.isStagingDeployment();
  if (!staging) res.set("Access-Control-Allow-Origin", "*");
  else if (stagingCors.isStagingOrigin(origin)) { res.set("Access-Control-Allow-Origin", origin); res.set("Vary", "Origin"); }
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") { res.status(204).send(""); return true; }
  return false;
}
function normalizeName(v){
  return String(v || "").trim().toLowerCase().replace(/[^a-z0-9\u0590-\u05ff]+/g, " ").replace(/\s+/g, " ");
}
function entries(v){
  if(Array.isArray(v)) return v.map((x,i)=>[i,x]).filter(([,x])=>x && typeof x === "object");
  if(v && typeof v === "object") return Object.keys(v).filter(k=>/^\d+$/.test(k)).map(k=>[Number(k),v[k]]).filter(([,x])=>x && typeof x === "object");
  return [];
}
function readingScore(a){
  if(!a) return null;
  return typeof a.hebrewFinalScore === "number" ? a.hebrewFinalScore : (typeof a.hebrewScore === "number" ? a.hebrewScore : null);
}
function translationScore(a){
  if(!a) return null;
  const e = entries(a.translationChunkResults);
  if(e.length){
    const maxIndex = Math.max(...e.map(([i,c])=>Number.isInteger(c.chunkIndex) ? c.chunkIndex : i)) + 1;
    const total = Math.max(Number(a.translationTotal)||0, maxIndex, e.length);
    const correct = e.filter(([,c])=>(c.finalVerdict || c.verdict) === "correct").length;
    return total ? Math.round(correct / total * 100) : null;
  }
  const n = parseFloat(String(a.translationScore || "").replace("%", ""));
  return Number.isFinite(n) ? n : null;
}
function understandScore(a){
  if(!a) return null;
  const e = entries(a.questionResults);
  if(e.length){
    const maxIndex = Math.max(...e.map(([i,q])=>Number.isInteger(q.questionIndex) ? q.questionIndex : i)) + 1;
    const total = Math.max(Number(a.questionTotal)||0, maxIndex, e.length);
    const correct = e.filter(([,q])=>(q.finalVerdict || q.verdict) === "correct").length;
    return total ? Math.round(correct / total * 100) : null;
  }
  if(typeof a.comprehensionScore === "number") return a.comprehensionScore;
  const n = parseFloat(String(a.questionScore || "").replace("%", ""));
  return Number.isFinite(n) ? n : null;
}
function bestScore(attemptMap, reader){
  let best = null;
  Object.values(attemptMap || {}).forEach(a => {
    const v = reader(a);
    if(typeof v === "number" && Number.isFinite(v) && (best === null || v > best)) best = v;
  });
  return best;
}
function parsePracticeKey(key){
  const parts = String(key || "").split("_");
  if(parts.length < 3) return null;
  const posukPart = parts.pop();
  const perek = Number(parts.pop());
  const prefix = parts.join("_");
  const m = /^(\d+)(?:-(\d+))?$/.exec(posukPart);
  if(!perek || !m) return null;
  return {prefix,perek,start:Number(m[1]),end:Number(m[2]||m[1])};
}
function evidenceCovers(evidenceKey, awardKey){
  const e=parsePracticeKey(evidenceKey), a=parsePracticeKey(awardKey);
  return !!(e && a && e.prefix===a.prefix && e.perek===a.perek && a.start===a.end && a.start>=e.start && a.start<=e.end);
}
function safeKey(v){ return String(v || "").replace(/[^A-Za-z0-9_-]/g, "-").slice(0,220); }
// Storage adapter for the server-side Chazara daily cap (chazara-cap-core.cjs).
const chazaraCapStore={
  get:async path=>(await rtdb.ref(path).get()).val(),
  tx:(path,fn)=>rtdb.ref(path).transaction(fn),
  range:async prefix=>(await rtdb.ref(`${SR_ROOT}/pointRequests`).orderByKey().startAt(prefix).endAt(prefix+"\uf8ff").get()).val()||{}
};
// A teacher's lists only need the point requests of the boys in the class, and every request key starts with
// "<type>_<boy>_" (milestones: "milestone_<source>_<boy>_"; checked against all 3,829 live keys on 18 Dec 2026). So read one
// small key range per boy and type, never the whole pointRequests (about 2.5 MB, read on every approval-panel load before).
// The callers still filter every row exactly as before. Above MAX_PREFIX_READS ranges the whole list is cheaper to read.
const MAX_PREFIX_READS=400;
function reviewablePrefixes(studentId){
  return [`chazara_${studentId}_`,`shorashim_${studentId}_`,...['reading100','translation100','understand100'].map(source=>`milestone_${source}_${studentId}_`)];
}
async function pointRequestsForStudents(studentIds,prefixesFor){
  const prefixes=[...new Set(studentIds.flatMap(id=>prefixesFor(id)).map(safeKey).filter(Boolean))];
  if(prefixes.length>MAX_PREFIX_READS)return (await rtdb.ref(`${SR_ROOT}/pointRequests`).get()).val()||{};
  const parts=await Promise.all(prefixes.map(prefix=>chazaraCapStore.range(prefix)));
  return Object.assign({},...parts);
}
// Marks an event whose points were refused by the daily cap, so the page stops
// counting it and stops retrying it.
function markChazaraEventOverLimit(eventRef){
  return eventRef.update({pointRequestStatus:"rejected",pointRequestRejectReason:"daily-limit",pointRequestCreatedAt:Date.now()}).catch(()=>{});
}
function reasonFor(source,perek,posuk){
  const ref=(perek&&posuk)?`Perek ${perek} · Posuk ${posuk}`:"Posuk Practice";
  if(source==="reading100") return `Reading reached 100% — ${ref}`;
  if(source==="translation100") return `Translation reached 100% — ${ref}`;
  if(source==="understand100") return `Understand reached 100% — ${ref}`;
  if(source==="chazara-recording") return `Recorded Chazara — ${ref}`;
  if(source==="chazara") return `Chazara — ${ref}`;
  return source;
}


function isShorashimRequest(item){return ["shorashim-recording","shorashim-no-hints"].includes(String(item?.source||""));}
function isMilestoneRequest(item){return ['reading100','translation100','understand100'].includes(String(item?.source||''));}
function isRashiRequest(item){return String(item?.source||"")===rashiCore.RASHI_SOURCE;}
function isReviewableRequest(item){return isChazaraRequest(item)||isShorashimRequest(item)||isMilestoneRequest(item);}
function isChazaraRequest(item){
  return ["chazara","chazara-recording"].includes(String(item?.source || ""));
}

async function requireTeacher(req){
  const header=String(req.headers.authorization || "");
  if(!header.startsWith("Bearer ")) return {ok:false,error:"Teacher sign-in required."};
  try{
    const decoded=await admin.auth().verifyIdToken(header.slice(7));
    const email=String(decoded.email || "").trim().toLowerCase();
    if(decoded.email_verified!==true)return {ok:false,error:"Verified Google sign-in required."};
    const get=async p=>(await rtdb.ref(p).get()).val(),classId=String(req.body?.classId||'');
    if(email===ADMIN_EMAIL){
      const scope=classId?await teacherClassScope.roster(get,{authorized:true,role:'admin'},classId):null;
      return {ok:true,email,decoded,owner:true,scope};
    }
    const row=await get('b3Games/workspaces/b3-2026/teachers/'+decoded.uid);
    if(!row||row.active===false)return {ok:false,error:'This teacher account is not active.'};
    const actions=['rashi-list-pending','rashi-week-grades','rashi-approve','rashi-reject','rashi-letter-marks','rashi-letter-stats','chayus-class-history','chazara-live-class-week','rashi-delete','list-chazara-pending','approve-point-request','reject-point-request','teacher-add-chazara','teacher-delete-chazara','teacher-reject-chazara-recording','teacher-set-recording-full-review','posuk-grade','posuk-delete','posuk-word-marks','posuk-comment','posuk-excuse','posuk-excuse-missed','posuk-excusals','posuk-smaller-parts'];
    if(!actions.includes(req.body?.action))return {ok:false,error:'This action is available only to the owner.'};
    const classIds=Object.keys(row.classIds||{}).filter(id=>id!=='*'&&row.classIds[id]===true);
    const act=String(req.body?.action||'');
    const scope=await teacherClassScope.roster(get,{authorized:true,role:'teacher',classIds},classId,act.startsWith('rashi-')?'rashi-letters':act.startsWith('posuk-')?'posuk-practice-scroll':act.startsWith('chayus-')?(['et','wt'].includes(classId)?'chazara':'chayus-meter'):'chazara');
    return {ok:true,email,decoded,owner:false,scope};
  }catch(err){
    console.warn("Teacher token verification failed",err);
    return {ok:false,error:"Teacher sign-in expired. Please sign in again."};
  }
}

async function authorizeChazaraAction(teacher,body){
 if(!teacher.scope)return;
 const scope=teacher.scope,action=body.action;
 if(action==='list-chazara-pending')return;
 if(String(action).startsWith('chayus-'))return; // read-only; the handler uses the selected class roster
 if(action==='chazara-live-class-week')return; // read-only; the handler uses the selected class roster
 if(String(action).startsWith('rashi-'))return; // the Rashi handlers check class scope themselves
 if(action==='posuk-grade'||action==='posuk-delete'||action==='posuk-word-marks'||action==='posuk-comment'||action==='posuk-excuse'||action==='posuk-excuse-missed'||action==='posuk-excusals')return; // posuk-review-core checks the student against this scope
 if(action==='repair-shorashim-recording'){
   if(!scope.students?.[body.studentId])throw Object.assign(new Error('Student is outside your class.'),{code:403});
   return;
 }
 if(action==='approve-point-request'||action==='reject-point-request'){
  if(!/^[A-Za-z0-9_-]{1,220}$/.test(String(body.requestId||'')))throw Object.assign(new Error('Invalid point request.'),{code:403});
  const item=(await rtdb.ref(`${SR_ROOT}/pointRequests/${body.requestId}`).get()).val();
  if(!isReviewableRequest(item)||!teacherClassScope.recordAllowed(scope,item?.practiceStudentId,item))throw Object.assign(new Error('This request does not belong to your selected class.'),{code:403});
  return;
 }
 if(!scope.students[body.studentId])throw Object.assign(new Error('This student does not belong to your selected class.'),{code:403});
 if(action!=='teacher-add-chazara'){
  if(!/^[A-Za-z0-9_-]{1,220}$/.test(String(body.eventId||'')))throw Object.assign(new Error('Invalid Chazara event.'),{code:403});
  const event=(await rtdb.ref(`posukPractice/chazara/events/${body.studentId}/${body.eventId}`).get()).val();
  if(!teacherClassScope.recordAllowed(scope,body.studentId,event))throw Object.assign(new Error('This Chazara does not belong to your selected class.'),{code:403});
 }
 body.classId=scope.selected;
}


// ---------- Open for sending: practice-only unless the teacher opened the item ----------
// A boy can always record, listen and practice. He can only SEND to the teacher when the item is open for him
// (for his class or for him alone). This is the real check; the pages only mirror it.
const SEND_CLOSED_MESSAGE='Your teacher has not opened this for sending yet. You can still record and practice it, but it cannot be sent.';
async function submissionOpenConfig(classId){
  return (await rtdb.ref(`b3Games/workspaces/b3-2026/classes/${classId}/submissionOpen`).get()).val()||{};
}
// Student page: what is open for me, with names, and (optionally) whether one posuk selection is open.
async function submissionOpenStatus(req,res,body){
  const kind=body.kind==='rashi'?'rashi':'posuk';
  const student=await requirePracticeStudent(req,kind==='rashi'?rashiCore.RASHI_SOURCE:posukReviewCore.SOURCES.submit);
  if(!student.ok)return res.status(student.status||401).json({error:student.error});
  const config=await submissionOpenConfig(student.classId);
  const out={ok:true,...submissionOpenCore.publicStatus(config,student.studentId,rashiCore.sectionLabel)};
  if(kind==='rashi'){
    const recs=(await rtdb.ref(`rashiLetters/recordings/${student.studentId}`).get()).val()||{};
    // A redo asked for by the teacher opens that section for sending.
    out.sections=Object.fromEntries([...Object.keys(rashiCore.SECTIONS),...Object.keys(rashiCore.PASSAGES)].map(id=>[id,submissionOpenCore.isRashiOpen(config,student.studentId,id)||recs[id]?.redo===true]));
  }else if(body.selectionKey){
    const sel=posukReviewCore.posukKeysForSelection(String(body.selectionKey));
    // A redo asked for by the teacher opens that posuk for sending.
    out.selectionOpen=!!sel&&(submissionOpenCore.isPosukOpen(config,student.studentId,sel.keys)||await posukReview.hasRedo({studentId:student.studentId,keys:sel.keys}));
  }
  return res.status(200).json(out);
}

// ---------- Rashi Letters reading recordings (2026-10-23) ----------
const rashiBucket=()=>admin.storage().bucket();
const rashiRecordRef=(studentId,sectionId)=>rtdb.ref(`rashiLetters/recordings/${studentId}/${sectionId}`);
const RASHI_DAILY_LIMIT=3;
const rashiDateOf=ms=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms));const row=Object.fromEntries(parts.map(p=>[p.type,p.value]));return `${row.year}-${row.month}-${row.day}`;};
const rashiDate=()=>rashiDateOf(Date.now());
const rashiDailyRef=(studentId,date)=>rtdb.ref(`rashiLetters/dailySubmissions/${studentId}/${date}`);
async function rashiDailyCount(studentId,date){return Number((await rashiDailyRef(studentId,date).get()).val()?.count)||0;}
async function rashiReserveDaily(studentId,date){
  const tx=await rashiDailyRef(studentId,date).transaction(v=>{
    const count=Number(v?.count)||0;if(count>=RASHI_DAILY_LIMIT)return;
    return {count:count+1};
  });return tx.committed;
}
async function rashiReleaseDaily(studentId,date){
  await rashiDailyRef(studentId,date).transaction(v=>({count:Math.max(0,(Number(v?.count)||0)-1)}));
}

async function rashiRequestStatus(requestId){
  const v=(await rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`).get()).val();
  return v?String(v.status||'pending'):null;
}
// Student sends one recording (raw audio in the body). Only the student's own
// verified sign-in works; the points request is created here, by the server,
// and is worth exactly 2 points once a teacher approves it.
async function rashiStudentSubmit(req,res){
  const student=await requirePracticeStudent(req,rashiCore.RASHI_SOURCE);
  if(!student.ok)return res.status(student.status||401).json({error:student.error});
  const {studentId,classId}=student;
  const sectionId=String(req.query.section||'');
  if(!rashiCore.isSection(sectionId))return res.status(400).json({error:'Unknown Rashi section.'});
  if(!submissionOpenCore.isRashiOpen(await submissionOpenConfig(classId),studentId,sectionId)&&(await rashiRecordRef(studentId,sectionId).get()).val()?.redo!==true)return res.status(403).json({error:SEND_CLOSED_MESSAGE,closed:true});
  const rewardStudentId=await resolveRewardStudentId(studentId);
  if(!rewardStudentId)return res.status(404).json({error:'Could not match this student to Student Rewards.'});
  // For Vayeira, the server supplies the canonical entire passage, never client-provided text.
  const words=rashiCore.readingWords(sectionId,req.query.words);
  const durationMs=Math.max(0,Math.min(Number(req.query.durationMs)||0,60*60*1000));
  const label=rashiCore.sectionLabel(sectionId);
  const makeRequest=record=>createPendingRequest({requestId:record.requestId,rewardStudentId,studentId,source:rashiCore.RASHI_SOURCE,
    amount:rashiCore.RASHI_POINTS,reason:`Rashi Letters reading — ${label}`,
    record:{sectionId,attemptId:record.attemptId,recordingPath:record.storagePath,workspaceClassId:classId,words:record.words||[],v2:!!record.v2}});
  // 1. Already waiting or approved: never upload or create anything new.
  const existing=(await rashiRecordRef(studentId,sectionId).get()).val();
  if(existing&&!rashiCore.canSendAgain(existing)){
    let status=String(existing.status||'pending');
    if(status==='pending'){
      const made=await makeRequest(existing); // repairs a request that never got saved
      if(['approved','rejected'].includes(made.status)){
        await mirrorRashiRecording({id:existing.requestId,practiceStudentId:studentId,sectionId,attemptId:existing.attemptId,workspaceClassId:classId,amount:rashiCore.RASHI_POINTS},made.status);
        status=made.status;
      }
    }
    if(status!=='rejected')return res.status(200).json({ok:true,alreadySubmitted:true,status,sectionId});
  }
  const audio=Buffer.isBuffer(req.rawBody)?req.rawBody:(Buffer.isBuffer(req.body)?req.body:null);
  if(!audio||audio.length<rashiCore.MIN_BYTES)return res.status(400).json({error:'The recording was too short. Please record again.'});
  if(audio.length>rashiCore.MAX_BYTES)return res.status(413).json({error:'The recording is too long. Please record a shorter one.'});
  if(durationMs<rashiCore.MIN_DURATION_MS)return res.status(400).json({error:'The recording was too short. Please record again.'});
  const type=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
  if(!/^audio\/(webm|mp4|ogg|mpeg|wav|x-m4a|aac)$/.test(type))return res.status(415).json({error:'Unsupported audio type.'});
  // 2. Save the audio privately (path is tied to class, student and section).
  const attemptId=Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  const ext=type==='audio/mp4'||type==='audio/x-m4a'||type==='audio/aac'?'m4a':type==='audio/ogg'?'ogg':type==='audio/mpeg'?'mp3':type==='audio/wav'?'wav':'webm';
  const storagePath=`rashi-recordings/${classId}/${studentId}/${sectionId}/${attemptId}.${ext}`;
  // A student-wide atomic reservation prevents simultaneous submissions in separate sections
  // from bypassing the same three-per-Eastern-day quota, including retry submissions.
  const dailyDate=rashiDate();
  if(!await rashiReserveDaily(studentId,dailyDate))return res.status(429).json({error:'You have completed your 3 Rashi readings for today. Come back tomorrow!',dailyCount:RASHI_DAILY_LIMIT,dailyLimit:RASHI_DAILY_LIMIT});
  const file=rashiBucket().file(storagePath);
  try{await file.save(audio,{resumable:false,contentType:type,metadata:{cacheControl:'private, max-age=0'}});}
  catch(err){await rashiReleaseDaily(studentId,dailyDate);throw err;}
  const requestId=rashiCore.requestIdFor(studentId,sectionId,attemptId);
  const seed={sectionId,attemptId,requestId,storagePath,studentId,classId,words,durationMs,sizeBytes:audio.length,contentType:type,status:'pending',attempt:1,createdAt:Date.now(),v2:true,submitCost:rashiCore.SUBMIT_COST};
  // 3. Claim the one slot for this student+section (only if nothing is
  //    pending/approved). A double-click loses here and its upload is removed.
  let claimed=null,blockedBy=null;
  let tx;
  try{
    tx=await rashiRecordRef(studentId,sectionId).transaction(cur=>{
      const r=rashiCore.claim(cur,seed);
      if(r.block){blockedBy=r.block;return;}
      claimed=r.write;return r.write;
    });
  }catch(err){
    await file.delete().catch(()=>{});
    await rashiReleaseDaily(studentId,dailyDate).catch(()=>{});
    throw err;
  }
  if(!tx.committed||!claimed||tx.snapshot.val()?.attemptId!==attemptId){
    await file.delete().catch(()=>{});
    await rashiReleaseDaily(studentId,dailyDate);
    const live=(await rashiRecordRef(studentId,sectionId).get()).val();
    return res.status(200).json({ok:true,alreadySubmitted:true,status:String(live?.status||blockedBy||'pending'),sectionId});
  }
  if(claimed.previousAttemptId&&existing)await rtdb.ref(`rashiLetters/recordingHistory/${studentId}/${sectionId}/${existing.attemptId}`).set(existing).catch(()=>{});
  // 4. The points request (deterministic id, so a retry never doubles it).
  await makeRequest(claimed);
  // 5. The 2-point cost of sending, taken once (deterministic id, so a retry never charges twice).
  const charge=await rashiPostPoints({requestId:`rashisubmit_${studentId}_${attemptId}`.slice(0,220),rewardStudentId,studentId,amount:-rashiCore.SUBMIT_COST,
    reason:`Rashi Letters reading sent — ${label}`,record:{sectionId,attemptId}}).catch(err=>{console.warn('Rashi submit charge failed',err);return {ok:false};});
  await rashiRecordRef(studentId,sectionId).transaction(cur=>cur&&cur.attemptId===attemptId?{...cur,submitCharged:!!charge.ok,rewardStudentId}:cur).catch(()=>{});
  return res.status(200).json({ok:true,status:'pending',pointsCharged:charge.ok?rashiCore.SUBMIT_COST:0,sectionId,attempt:claimed.attempt,dailyCount:await rashiDailyCount(studentId,dailyDate),dailyLimit:RASHI_DAILY_LIMIT});
}
// Student asks for the status of every section (one call, no polling).
async function rashiStudentStatus(req,res){
  const student=await requirePracticeStudent(req,rashiCore.RASHI_SOURCE);
  if(!student.ok)return res.status(student.status||401).json({error:student.error});
  const rows=(await rtdb.ref(`rashiLetters/recordings/${student.studentId}`).get()).val()||{};
  const sections={};
  for(const [sectionId,record] of Object.entries(rows)){
    if(!rashiCore.isSection(sectionId)||!record)continue;
    let reqStatus=null;
    if(record.status==='pending'&&record.requestId){
      reqStatus=await rashiRequestStatus(record.requestId);
      if(reqStatus==='approved'||reqStatus==='rejected')await mirrorRashiRecording({id:record.requestId,practiceStudentId:student.studentId,sectionId,attemptId:record.attemptId,workspaceClassId:record.classId,amount:rashiCore.RASHI_POINTS},reqStatus);
    }
    sections[sectionId]=rashiCore.publicStatus(record,reqStatus);
  }
  const openConfig=await submissionOpenConfig(student.classId);
  const open=Object.fromEntries([...Object.keys(rashiCore.SECTIONS),...Object.keys(rashiCore.PASSAGES)].map(id=>[id,submissionOpenCore.isRashiOpen(openConfig,student.studentId,id)||rows[id]?.redo===true]));
  return res.status(200).json({ok:true,sections,open,dailyCount:await rashiDailyCount(student.studentId,rashiDate()),dailyLimit:RASHI_DAILY_LIMIT});
}
// A student's own running letter scores (which letters he still needs to practice), worked out from his graded readings.
async function rashiStudentLetters(req,res){
  const student=await requirePracticeStudent(req,rashiCore.RASHI_SOURCE);
  if(!student.ok)return res.status(student.status||401).json({error:student.error});
  const rows=(await rtdb.ref(`rashiLetters/recordings/${student.studentId}`).get()).val()||{};
  const letters={};let readings=0;
  for(const record of Object.values(rows)){
    if(!record||!record.letterReview)continue;
    letterMarks.addLetters(letters,record.letterReview.letters);readings++;
  }
  return res.status(200).json({ok:true,letters,readings});
}
async function rashiTeacherList(teacher){
  const scope=teacher.scope;
  // A class view: only its boys' "rashi_<boy>_" key ranges. The owner's all-classes view (no scope) reads the whole list.
  const all=scope
    ?await pointRequestsForStudents(Object.keys(scope.students||{}),studentId=>[`rashi_${studentId}_`])
    :(await rtdb.ref(`${SR_ROOT}/pointRequests`).get()).val()||{};
  const bucket=rashiBucket(),pending=[],decided=[];
  // Is each recording for an item that is open for sending right now? (Sent recordings always stay on the list.)
  const openConfigs=new Map();
  const openFor=async(classId,studentId,sectionId)=>{
    if(!classId||!/^[A-Za-z0-9_-]{1,100}$/.test(String(classId)))return false;
    if(!openConfigs.has(classId))openConfigs.set(classId,submissionOpenConfig(classId).catch(()=>({})));
    return submissionOpenCore.isRashiOpen(await openConfigs.get(classId),studentId,sectionId);
  };
  for(const [id,item] of Object.entries(all)){
    if(!isRashiRequest(item))continue;
    if(scope&&!teacherClassScope.recordAllowed(scope,item.practiceStudentId,item))continue;
    if(item.status==='pending')pending.push([id,item]);
    else if(item.status==='approved'||item.status==='rejected')decided.push([id,item]);
  }
  const rowFor=async(id,item,wantGraded)=>{
    const record=(await rashiRecordRef(item.practiceStudentId,item.sectionId).get()).val();
    if(!record||record.attemptId!==item.attemptId||!record.storagePath)return null;
    if(wantGraded&&!record.letterReview)return null;
    let audioUrl=null;
    try{[audioUrl]=await bucket.file(record.storagePath).getSignedUrl({action:'read',expires:Date.now()+60*60*1000});}catch(err){console.warn('Rashi recording URL failed',err);}
    const info=scope?.students?.[item.practiceStudentId];
    const sendOpen=await openFor(item.workspaceClassId||info?.classId,item.practiceStudentId,item.sectionId);
    return {id,sendOpen,studentId:item.practiceStudentId,studentName:item.studentName||info?.name||item.practiceStudentId,
      classId:item.workspaceClassId||info?.classId||'',className:info?.className||item.workspaceClassId||'',sectionId:item.sectionId,
      sectionLabel:rashiCore.sectionLabel(item.sectionId),words:record.words||[],attempt:record.attempt||1,createdAt:item.createdAt||record.createdAt||0,
      durationMs:record.durationMs||0,amount:item.amount,audioUrl,
      v2:!!record.v2,letterReview:record.letterReview||null,gradedAt:record.gradedAt||null,
      redo:record.redo===true,redoNote:record.redo===true?String(record.redoNote||''):''};
  };
  const rows=(await Promise.all(pending.map(([id,item])=>rowFor(id,item,false)))).filter(Boolean);
  // The newest graded readings stay on screen so the teacher can change a grade.
  decided.sort((a,b)=>Number(b[1].reviewedAt||0)-Number(a[1].reviewedAt||0));
  const recent=(await Promise.all(decided.slice(0,60).map(([id,item])=>rowFor(id,item,true)))).filter(Boolean)
    .sort((a,b)=>Number(b.gradedAt||0)-Number(a.gradedAt||0)).slice(0,30);
  return {requests:rows.sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)),recent};
}
// Teachers may only act on a Rashi recording from a class they manage.
async function rashiAuthorizeRequest(teacher,requestId){
  if(!/^[A-Za-z0-9_-]{1,220}$/.test(String(requestId||'')))throw Object.assign(new Error('Invalid recording request.'),{code:403});
  const item=(await rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`).get()).val();
  if(!isRashiRequest(item))throw Object.assign(new Error('This is not a Rashi recording.'),{code:403});
  if(teacher.scope&&!teacherClassScope.recordAllowed(teacher.scope,item.practiceStudentId,item))throw Object.assign(new Error('This recording does not belong to your selected class.'),{code:403});
  return item;
}

// ---------- Rashi letter marks (2026-11-22) ----------
// Sending a recording costs 2 points. The teacher taps the letters that were not recognized; the text is split into 5
// equal parts and each part with no missed letter earns 1 point (perfect = 5). The teacher can change the marks any
// number of times: the server pays or takes back only the difference, so nothing is ever paid twice.
// Same unclamped posting as Posuk Practice: the submit charge may take a balance below zero.
async function rashiPostPoints({requestId,rewardStudentId,studentId,amount,reason,record}){
  const ref=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
  const info=await studentInfo(rewardStudentId);
  const claimId=`${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const seed={id:requestId,status:'processing',automatic:true,amount,source:'rashi-letters-submit',reason,practiceStudentId:studentId,studentId,
    rewardStudentId,studentName:info.name,classId:info.classId,createdAt:Date.now(),claimId,...record};
  const tx=await ref.transaction(cur=>cur?undefined:seed);
  if(!tx.committed||tx.snapshot.val()?.claimId!==claimId){
    const existing=(await ref.get()).val()||{};
    return {ok:true,newlyPosted:false,status:existing.status||'approved'};
  }
  const bal=await balanceCore.change(rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`),amount);
  if(!bal.committed){await ref.update({status:'error',lastError:'Balance update did not commit'});return {ok:false,error:'Could not update the point balance.'};}
  const balanceAfter=Number(bal.snapshot.val()||0);
  await ref.update({status:'approved',actualAmount:amount,balanceAfter,approvedAutomatically:true,reviewedBy:'Rashi Letters',reviewedAt:Date.now()});
  return {ok:true,newlyPosted:true,balanceAfter};
}
// The weekly Nigri mark input for one graded reading: percent of its letters read correctly, weighted by letter count.
// Readings graded before letter marks existed keep their old 0-100 grade (no weight).
function rashiMarkOf(record){
  const review=record&&record.letterReview;
  if(review&&Number(review.total)>0)return {grade:Math.round((Number(review.total)-Number(review.missedCount||0))/Number(review.total)*100),weight:Number(review.total)};
  if(record&&typeof record.grade==='number'&&Number.isFinite(record.grade))return {grade:record.grade};
  return null;
}
async function rashiLetterMarks(teacher,body){
  const item=await rashiAuthorizeRequest(teacher,body.requestId);
  const requestId=String(body.requestId);
  const recRef=rashiRecordRef(item.practiceStudentId,item.sectionId);
  const record=(await recRef.get()).val();
  if(!record||record.requestId!==requestId||record.attemptId!==item.attemptId)
    throw Object.assign(new Error('The student has already sent a newer recording, so this one cannot be graded any more. Press Refresh.'),{code:409});
  const scored=letterMarks.score((Array.isArray(record.words)?record.words:[]).join(' '),body.missed);   // 400 if a marked letter is not in the text
  // Redo: the marks and points count as usual AND he is asked to record this section again (it opens for sending even if it was 5/5).
  const wantRedo=body.redo===true;
  const redoNote=wantRedo?[...String(body.redoNote==null?'':body.redoNote)].filter(c=>c>=' '&&c!=='<'&&c!=='>').join('').trim().slice(0,300):'';
  // Points earned on earlier sends of this section are not paid again: this send pays only what it adds.
  const prior=Math.max(0,Number(record.priorPoints)||0);
  const target=Math.max(0,scored.points-prior);
  const reqRef=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
  let before=null;
  const lock=await reqRef.transaction(cur=>{
    if(cur===null)return null;
    if(!isRashiRequest(cur)||cur.status==='processing'||!['pending','approved','rejected'].includes(cur.status))return;
    const paid=typeof cur.pointsPaid==='number'?cur.pointsPaid:(cur.status==='approved'?(Number(cur.actualAmount??cur.amount)||0):0);
    before={status:cur.status,paid};
    return {...cur,status:'processing',reviewedBy:teacher.email,reviewStartedAt:Date.now(),gradeFromStatus:cur.status};
  });
  if(!lock.committed||!before)throw Object.assign(new Error('The marks are being saved right now. Please try again in a moment.'),{code:409});
  const rewardStudentId=String((lock.snapshot.val()||{}).rewardStudentId||'');
  const restore=async msg=>{await reqRef.update({status:before.status,reviewStartedAt:null,gradeFromStatus:null,lastError:msg});};
  const delta=target-before.paid;
  let balanceAfter=null;
  if(delta!==0){
    if(!rewardStudentId){await restore('Missing reward student ID');throw Object.assign(new Error('Could not find this student in Student Rewards.'),{code:409});}
    const bal=await balanceCore.change(rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`),delta);
    if(!bal.committed){await restore('Balance update did not commit');throw Object.assign(new Error('Could not update the point balance.'),{code:409});}
    balanceAfter=Number(bal.snapshot.val()||0);
  }
  const t=Date.now();
  const update={status:'approved',pointsPaid:target,actualAmount:target,reviewedBy:teacher.email,reviewedAt:t,reviewStartedAt:null,gradeFromStatus:null,lastError:null};
  if(balanceAfter!==null)update.balanceAfter=balanceAfter;
  await reqRef.update(update);
  const {letters,...rest}=scored;
  const tx=await recRef.transaction(cur=>{
    if(cur===null)return null;
    if(cur.attemptId!==item.attemptId)return;
    // gradedAt stays the time of the first grading, so a later change never moves the reading into another Nigri week.
    return {...cur,status:'approved',pointsPaid:target,priorPoints:prior,bestPoints:Math.max(prior,scored.points),gradedAt:cur.gradedAt||t,gradedBy:String(teacher.email||'').slice(0,200),reviewedAt:t,
      letterReview:{...rest,letters,markedAt:t,markedBy:String(teacher.email||'').slice(0,200)},
      redo:wantRedo,redoNote:wantRedo&&redoNote?redoNote:null,redoAt:wantRedo?((cur.redo===true&&(cur.redoNote||'')===redoNote&&cur.redoAt)||t):null};
  });
  await rtdb.ref(`rashiLetters/recordingAudit/${requestId}`).update({
    requestId,studentId:item.practiceStudentId,sectionId:item.sectionId,attemptId:item.attemptId,classId:item.workspaceClassId||null,
    result:'graded',missedLetters:scored.missedCount,totalLetters:scored.total,points:target,balanceAfter,reviewedBy:teacher.email,reviewedAt:t
  }).catch(()=>{});
  return {ok:true,points:delta,paidTotal:target,parts:scored.points,priorPoints:prior,redo:wantRedo,canRerecord:wantRedo||Math.max(prior,scored.points)<5,priorPaid:before.paid,partsClean:scored.partsClean,missedCount:scored.missedCount,total:scored.total,pct:scored.pct,
    balanceAfter,saved:!!(tx&&tx.committed)};
}
// Teacher Delete for a bad recording: the 2 points it cost are refunded, any points it earned are taken back, nothing counts
// toward letter scores or Nigri, and the student can send that section again. Safe to press twice.
async function rashiDelete(teacher,body){
  const item=await rashiAuthorizeRequest(teacher,body.requestId);
  const requestId=String(body.requestId);
  const recRef=rashiRecordRef(item.practiceStudentId,item.sectionId);
  const record=(await recRef.get()).val();
  if(!record||record.requestId!==requestId||record.attemptId!==item.attemptId)
    throw Object.assign(new Error('The student has already sent a newer recording, so this one cannot be deleted. Press Refresh.'),{code:409});
  if(record.status==='deleted')return {ok:true,alreadyDeleted:true,refunded:0,takenBack:0};
  const reqRef=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
  let before=null;
  const lock=await reqRef.transaction(cur=>{
    if(cur===null)return null;
    if(!isRashiRequest(cur)||cur.status==='processing'||!['pending','approved','rejected'].includes(cur.status))return;
    const paid=typeof cur.pointsPaid==='number'?cur.pointsPaid:(cur.status==='approved'?(Number(cur.actualAmount??cur.amount)||0):0);
    before={status:cur.status,paid};
    return {...cur,status:'processing',reviewedBy:teacher.email,reviewStartedAt:Date.now(),gradeFromStatus:cur.status};
  });
  if(!lock.committed||!before)throw Object.assign(new Error('This recording is being saved right now. Please try again in a moment.'),{code:409});
  const rewardStudentId=String((lock.snapshot.val()||{}).rewardStudentId||'');
  let takenBack=0;
  if(before.paid>0&&rewardStudentId){
    const bal=await balanceCore.change(rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`),-before.paid);
    if(!bal.committed){await reqRef.update({status:before.status,reviewStartedAt:null,gradeFromStatus:null,lastError:'Balance update did not commit'});throw Object.assign(new Error('Could not update the point balance.'),{code:409});}
    takenBack=before.paid;
  }
  const t=Date.now();
  await reqRef.update({status:'rejected',deleted:true,pointsPaid:0,actualAmount:null,reviewedBy:teacher.email,reviewedAt:t,reviewStartedAt:null,gradeFromStatus:null,lastError:null});
  let refund={ok:true};
  if(record.submitCharged===true&&rewardStudentId){
    refund=await rashiPostPoints({requestId:`rashirefund_${item.practiceStudentId}_${item.attemptId}`.slice(0,220),rewardStudentId,studentId:item.practiceStudentId,amount:rashiCore.SUBMIT_COST,
      reason:`Rashi Letters recording deleted by teacher, ${rashiCore.SUBMIT_COST} points refunded — ${rashiCore.sectionLabel(item.sectionId)}`,record:{sectionId:item.sectionId,attemptId:item.attemptId}})
      .catch(err=>{console.warn('Rashi refund failed',err);return {ok:false};});
  }
  await recRef.transaction(cur=>{
    if(cur===null)return null;
    if(cur.attemptId!==item.attemptId)return;
    return {...cur,status:'deleted',letterReview:null,pointsPaid:0,bestPoints:null,gradedAt:null,deletedAt:t,deletedBy:String(teacher.email||'').slice(0,200),refundPosted:!!refund.ok};
  });
  await rtdb.ref(`rashiLetters/recordingAudit/${requestId}`).update({
    requestId,studentId:item.practiceStudentId,sectionId:item.sectionId,attemptId:item.attemptId,classId:item.workspaceClassId||null,
    result:'deleted',points:0,reviewedBy:teacher.email,reviewedAt:t}).catch(()=>{});
  // A deleted bad recording does not use up one of his 3 readings for the day.
  if(Number(record.createdAt)>0)await rashiReleaseDaily(item.practiceStudentId,rashiDateOf(Number(record.createdAt))).catch(()=>{});
  const refunded=record.submitCharged===true&&refund.ok?rashiCore.SUBMIT_COST:0;
  return {ok:true,refunded,refundPosted:!!refund.ok,takenBack};
}
// Each boy's running letter scores: every graded reading adds its letters (seen / missed) to the boy's total for that letter.
// Worked out from the saved readings each time, so it can never drift from the marks.
async function rashiLetterStats(teacher,body){
  const ids=Array.isArray(body.studentIds)?body.studentIds.slice(0,120):[];
  const out={};
  for(const id of ids){
    if(!teacherClassScope.validKey(id)||(teacher.scope&&!teacher.scope.students?.[id]))continue;
    const rows=(await rtdb.ref(`rashiLetters/recordings/${id}`).get()).val()||{};
    const letters={};let readings=0;
    for(const record of Object.values(rows)){
      if(!record||!record.letterReview||(teacher.scope&&!teacherClassScope.recordAllowed(teacher.scope,id,record)))continue;
      letterMarks.addLetters(letters,record.letterReview.letters);readings++;
    }
    out[id]={letters,readings};
  }
  return {ok:true,students:out};
}

async function requireStudent(req){
  const header=String(req.headers.authorization || "");
  if(!header.startsWith("Bearer ")) return {ok:false,error:"Student sign-in required."};
  try{
    const decoded=await admin.auth().verifyIdToken(header.slice(7));
    const studentId=String(decoded.studentRewardsStudentId || "").trim();
    if(!studentId || decoded.studentRewardsRole !== "student") return {ok:false,error:"Student sign-in required."};
    return {ok:true,studentId,decoded};
  }catch(err){
    console.warn("Student token verification failed",err);
    return {ok:false,error:"Student sign-in expired. Please sign in again."};
  }
}

async function requirePracticeStudent(req,source){
  const result=await authorizePracticeStudent({
    authorization:req.headers.authorization,
    verifyToken:token=>admin.auth().verifyIdToken(token),
    get:async path=>(await rtdb.ref(path).get()).val(),source,studentTools
  });
  if(!result.ok&&result.status===401)console.warn('Practice student token was missing or invalid.');
  return result;
}

async function studentPointHistory(studentId){
  const [requestsSnap,adjustmentsSnap,classContribSnap,myIslandSnap]=await Promise.all([
    rtdb.ref(`${SR_ROOT}/pointRequests`).get(),
    rtdb.ref(`${SR_ROOT}/pointAdjustments`).get().catch(()=>null),
    rtdb.ref(`${SR_ROOT}/classRewardContributionsByStudent/${studentId}`).get().catch(()=>null),
    rtdb.ref(`${SR_ROOT}/myIslandSpendsByStudent/${studentId}`).get().catch(()=>null),
  ]);
  const rows=[];
  requestsSnap.forEach(child=>{
    const item=child.val() || {};
    const amount=Number(item.actualAmount ?? item.amount ?? 0);
    if(String(item.rewardStudentId || "") !== studentId || item.status !== "approved" || !amount) return;
    rows.push({id:child.key,...item,actualAmount:amount});
  });
  if(adjustmentsSnap){
    adjustmentsSnap.forEach(child=>{
      const item=child.val() || {};
      const amount=Number(item.amount || 0);
      if(String(item.studentId || "") !== studentId || !amount) return;
      rows.push({
        id:child.key,
        source:"teacher-adjustment",
        reason:item.reason || "Teacher adjustment",
        actualAmount:amount,
        amount,
        createdAt:item.createdAt || null,
        reviewedAt:item.createdAt || null,
        classId:item.classId || null,
      });
    });
  }
  if(classContribSnap){
    classContribSnap.forEach(child=>{
      const item=child.val() || {};
      const amount=Math.abs(Number(item.amount || 0));
      if(!amount) return;
      rows.push({
        id:child.key,
        source:"class-reward-contribution",
        reason:item.reason || `Class contribution — ${item.rewardName || "Class Reward"}`,
        actualAmount:-amount,
        amount:-amount,
        createdAt:item.createdAt || null,
        reviewedAt:item.createdAt || null,
        classId:item.classId || null,
        rewardId:item.rewardId || null,
        rewardName:item.rewardName || null,
        modeNames:item.modeNames || null,
        refundedAt:item.refundedAt || null,
        refundedAmount:item.refundedAmount ?? null,
        balanceAfter:item.balanceAfter ?? null,
      });
    });
  }
  // My Island: points spent on land, buildings and upgrades (written by myIslandAction), e.g. "My Island: Bakery" -150.
  if(myIslandSnap){
    myIslandSnap.forEach(child=>{
      const item=child.val() || {};
      // Island coins returned: points came back (+), e.g. "Island coins returned (−190 coins)" +19.
      const back=item.kind==="coins-return";
      const amount=Math.abs(Number(back ? (item.points ?? item.amount ?? 0) : (item.cost ?? item.amount ?? 0)));
      if(!amount) return;
      rows.push({
        id:child.key,
        source:"my-island",
        ...(back ? {source:"my-island-return"} : {}),
        reason:item.reason || "My Island",
        actualAmount:back ? amount : -amount,
        amount:back ? amount : -amount,
        createdAt:item.createdAt || null,
        reviewedAt:item.createdAt || null,
        itemId:item.itemId || null,
        itemName:item.itemName || null,
        balanceAfter:item.balanceAfter ?? null,
      });
    });
  }
  rows.sort((a,b)=>(Number(b.reviewedAt || b.createdAt)||0)-(Number(a.reviewedAt || a.createdAt)||0));
  return rows;
}

function studentClassIdsFromRoot(root,studentId){
  const out=[];
  const enrollments=root?.enrollments||{};
  for(const [classId,members] of Object.entries(enrollments)){
    if(members?.[studentId]===true && root?.classes?.[classId]?.active!==false) out.push(classId);
  }
  // Older data sometimes stored membership inside the class itself. Keep this
  // as a fallback so existing students do not lose access during migration.
  if(!out.length){
    for(const [classId,c] of Object.entries(root?.classes||{})){
      if(c?.active===false) continue;
      const members=c?.studentIds||c?.students||{};
      if((Array.isArray(members)&&members.includes(studentId)) || (members&&typeof members==='object'&&members[studentId])) out.push(classId);
    }
  }
  const direct=String(root?.students?.[studentId]?.classId||'').trim();
  if(direct && root?.classes?.[direct]?.active!==false && !out.includes(direct)) out.unshift(direct);
  return [...new Set(out)];
}

function chooseStudentClass(root,studentId,preferred=''){
  const ids=studentClassIdsFromRoot(root,studentId);
  const wanted=String(preferred||'').trim();
  if(wanted && ids.includes(wanted)) return wanted;
  return ids[0]||'';
}

function classRosterCountFromRoot(root,classId){
  const enrolled=root?.enrollments?.[classId]||{};
  let count=Object.keys(enrolled).filter(studentId=>enrolled[studentId]===true && root?.students?.[studentId]?.active!==false).length;
  if(count) return count;
  const c=root?.classes?.[classId]||{};
  const members=c.studentIds||c.students||{};
  if(Array.isArray(members)) count=members.filter(studentId=>root?.students?.[studentId]?.active!==false).length;
  else if(members&&typeof members==='object') count=Object.keys(members).filter(studentId=>members[studentId] && root?.students?.[studentId]?.active!==false).length;
  return Math.max(1,count||0);
}

const DAY_MS = 24*60*60*1000;
const GIMKIT_DEFAULT_MODES = Object.freeze([
  {id:'fishtopia',name:'Fishtopia'},
  {id:'tag-domination',name:'Tag: Domination'},
  {id:'capture-the-flag',name:'Capture the Flag'},
  {id:'farmchain',name:'Farmchain'},
  {id:'snowbrawl',name:'Snowbrawl'},
  {id:'snowy-survival',name:'Snowy Survival'},
  {id:'one-way-out',name:'One Way Out'},
  {id:'dont-look-down',name:"Don't Look Down"},
  {id:'blastball',name:'Blastball'},
]);

function classRewardModeId(name){
  return String(name||'mode').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'mode';
}
function isGimkitReward(item,rewardId=''){
  const id=String(rewardId||item?.id||'').toLowerCase();
  const name=String(item?.name||'').trim().toLowerCase();
  return item?.modeVotingEnabled===true || id.includes('gimkit') || name==='gimkit';
}
function classRewardModes(item,rewardId=''){
  if(!isGimkitReward(item,rewardId)) return [];
  const raw=item?.modes;
  let modes=[];
  if(Array.isArray(raw)){
    modes=raw.map((m,i)=>({id:String(m?.id||classRewardModeId(m?.name||`mode-${i+1}`)),name:String(m?.name||'').trim(),active:m?.active!==false}));
  }else if(raw&&typeof raw==='object'){
    modes=Object.entries(raw).map(([key,m])=>({id:String(m?.id||key),name:String(m?.name||key).trim(),active:m?.active!==false}));
  }
  modes=modes.filter(m=>m.active!==false&&m.name);
  if(!modes.length)modes=GIMKIT_DEFAULT_MODES.map(m=>({...m,active:true}));
  const seen=new Set();
  return modes.filter(m=>{if(seen.has(m.id))return false;seen.add(m.id);return true;});
}
function classRewardCooldown(item,live,completed){
  const cooldownDays=Math.max(0,Number(item?.cooldownDays)||0);
  const completedAt=Math.max(0,Number(live?.completedAt)||Number(live?.lastWinner?.wonAt)||0);
  const storedUntil=Math.max(0,Number(live?.cooldownUntil)||0);
  const cooldownUntil=storedUntil||(cooldownDays>0&&completedAt?completedAt+cooldownDays*DAY_MS:0);
  const cooling=cooldownDays>0&&cooldownUntil>Date.now();
  const expired=!!(cooldownDays>0&&cooldownUntil&&cooldownUntil<=Date.now());
  return {cooldownDays,completedAt,cooldownUntil,cooling,expired,completed:!!completed};
}
function modeVoterCount(voters){return Object.values(voters||{}).filter(Boolean).length;}
function maxModeTotal(modes){return modes.reduce((m,x)=>Math.max(m,Number(x.total)||0),0);}

const NO_STUDENT_CAP=Number.MAX_SAFE_INTEGER;
function classRewardGoalFromRoot(root,studentId,classId,rewardId){
  const item=root?.classRewardCatalog?.[rewardId];
  if(!item || item.active===false) return null;
  const count=classRosterCountFromRoot(root,classId);
  const live=root?.classRewardRounds?.[classId]?.[rewardId]||{};
  const perStudentCost=Math.max(1,Number(live.perStudentCost)||Number(item.costPerStudent)||100);
  const goalPoints=Math.max(1,Number(live.goalPoints)||perStudentCost*count);
  const studentCap=NO_STUDENT_CAP; // no per-student limit: a student may give as many of his own points as he has
  const settingsAvailable=root?.settings?.classRewardAvailability?.[rewardId];
  const available=item.available!==false && settingsAvailable!==false;
  const modeVoting=isGimkitReward(item,rewardId);

  if(modeVoting){
    const configured=classRewardModes(item,rewardId);
    const modeTotals=live.modeTotals&&typeof live.modeTotals==='object'?live.modeTotals:{};
    const modeVoters=live.modeVoters&&typeof live.modeVoters==='object'?live.modeVoters:{};
    const modes=configured.map(m=>{
      const total=Math.max(0,Number(modeTotals[m.id])||0);
      const voters=modeVoterCount(modeVoters[m.id]);
      return {...m,total,voters,pct:Math.max(0,Math.min(100,Math.round(total/goalPoints*100)))};
    });
    const cooldown=classRewardCooldown(item,live,!!live.lastWinner);
    const studentContributed=cooldown.cooling?0:Math.max(0,Number(live.byStudent?.[studentId])||0);
    const remainingStudentCap=Math.max(0,studentCap-studentContributed);
    const leaderTotal=maxModeTotal(modes);
    const status=cooldown.cooling?'cooldown':(leaderTotal>0||live.startedAt?'active':'not-started');
    return {
      rewardId,
      name:item.name||'Gimkit',
      icon:item.icon||'🎯',
      active:item.active!==false,
      available,
      classId,
      className:root?.classes?.[classId]?.name||classId,
      classSize:count,
      perStudentCost,
      goalPoints,
      totalContributed:leaderTotal,
      remainingGoal:Math.max(0,goalPoints-leaderTotal),
      studentCap,
      studentContributed,
      remainingStudentCap,
      status,
      cooldownDays:cooldown.cooldownDays,
      cooldownUntil:cooldown.cooldownUntil||null,
      modeVoting:true,
      modes,
      lastWinner:live.lastWinner||null,
    };
  }

  const rawTotal=Math.max(0,Number(live.totalContributed)||0);
  const completed=rawTotal>=goalPoints;
  const cooldown=classRewardCooldown(item,live,completed);
  const resetExpired=completed&&cooldown.expired;
  const totalContributed=resetExpired?0:rawTotal;
  const studentContributed=resetExpired?0:Math.max(0,Number(live.byStudent?.[studentId])||0);
  const remainingGoal=Math.max(0,goalPoints-totalContributed);
  const remainingStudentCap=Math.max(0,studentCap-studentContributed);
  const status=cooldown.cooling?'cooldown':resetExpired?'not-started':(totalContributed>=goalPoints?'completed':String(live.status||'not-started'));
  return {
    rewardId,
    name:item.name||'Class Reward',
    icon:item.icon||'⭐',
    active:item.active!==false,
    available,
    classId,
    className:root?.classes?.[classId]?.name||classId,
    classSize:count,
    perStudentCost,
    goalPoints,
    totalContributed,
    remainingGoal,
    studentCap,
    studentContributed,
    remainingStudentCap,
    status,
    cooldownDays:cooldown.cooldownDays,
    cooldownUntil:cooldown.cooldownUntil||null,
    modeVoting:false,
  };
}

// Only the parts of studentRewards that the status check needs. Reading the
// whole root here (with daily ratings, requests, history) on every 5-60s poll
// was the main source of Realtime Database download charges.
const CLASS_REWARD_STATUS_KEYS=['students','enrollments','classes','settings','classRewardCatalog','classRewardRounds'];
async function readClassRewardStatusRoot(){
  const snaps=await Promise.all(CLASS_REWARD_STATUS_KEYS.map(k=>rtdb.ref(`${SR_ROOT}/${k}`).get()));
  const root={};
  CLASS_REWARD_STATUS_KEYS.forEach((k,i)=>{const v=snaps[i].val();if(v!=null)root[k]=v;});
  return root;
}

async function classRewardStatusForStudent(studentId,preferredClassId=''){
  const root=await readClassRewardStatusRoot();
  const balance=Math.max(0,Number(root?.students?.[studentId]?.rewardBalance)||0);
  const classId=chooseStudentClass(root,studentId,preferredClassId);
  if(!classId) return {goals:[],storeOpen:root?.settings?.rewardStoreEnabled===true||String(root?.settings?.rewardStoreEnabled)==='true',classId:'',balance};
  const goals=[];
  for(const rewardId of Object.keys(root.classRewardCatalog||{})){
    if(!rewardsStore.itemInStore(root,classId,root.classRewardCatalog[rewardId]))continue;
    const goal=classRewardGoalFromRoot(root,studentId,classId,rewardId);
    if(goal) goals.push(goal);
  }
  goals.sort((a,b)=>a.perStudentCost-b.perStudentCost||String(a.name).localeCompare(String(b.name)));
  return {
    goals,
    classId,
    className:root?.classes?.[classId]?.name||classId,
    storeOpen:rewardsStore.storeOpenFor(root,classId),
    teacherStore:rewardsStore.isTeacherStore(root,classId),
    balance,
  };
}

const classRewardStore={
  get:async path=>(await rtdb.ref(path).get()).val(),
  tx:(path,fn)=>rtdb.ref(path).transaction(fn),
  set:(path,value)=>rtdb.ref(path).set(value)
};
// Best effort: put back or finish any class contribution an earlier crash left half-done for this student.
async function repairClassRewardCharges(studentId){
  try{const r=await classRewardCharge.repair(classRewardStore,studentId);if(r.refunded||r.rebuilt)console.warn('CLASS_REWARD_REPAIR',studentId,JSON.stringify(r))}
  catch(err){console.warn('class reward repair',err)}
}
async function contributeToClassReward(studentId,rewardId,amount,preferredClassId='',requestedModeIds=[]){
  amount=Math.floor(Number(amount||0));
  if(!Number.isFinite(amount)||amount<1) return {ok:false,error:'Enter how many points you want to contribute.'};

  const root=(await rtdb.ref(SR_ROOT).get()).val()||{};
  const classId=chooseStudentClass(root,studentId,preferredClassId);
  if(!classId) return {ok:false,error:'Could not find your class.'};
  if(!rewardsStore.storeOpenFor(root,classId)) return {ok:false,error:'The Prize Store is closed right now.'};
  if(!rewardsStore.itemInStore(root,classId,root?.classRewardCatalog?.[rewardId])) return {ok:false,error:'That class reward is not in your class store.'};
  const goal=classRewardGoalFromRoot(root,studentId,classId,rewardId);
  if(!goal) return {ok:false,error:'That class reward is no longer available.'};
  if(!goal.available) return {ok:false,error:'That class reward is closed right now.'};
  if(goal.status==='cooldown') return {ok:false,error:`Gimkit is on cooldown right now.`};

  let selectedModes=[];
  if(goal.modeVoting){
    const allowedIds=new Set((goal.modes||[]).map(m=>m.id));
    selectedModes=[...new Set((Array.isArray(requestedModeIds)?requestedModeIds:[]).map(String).filter(id=>allowedIds.has(id)))];
    if(!selectedModes.length) return {ok:false,error:'Choose at least one Gimkit mode.'};
  }

  const balance=Math.max(0,Number(root?.students?.[studentId]?.rewardBalance)||0);
  const allowed=Math.max(0,Math.min(balance,goal.remainingStudentCap,goal.modeVoting?Number.MAX_SAFE_INTEGER:goal.remainingGoal));
  if(amount>allowed) return {ok:false,error:`You can contribute up to ${allowed} points to this goal right now.`};

  // Take the points and write a durable marker in ONE atomic step (class-reward-charge-core.cjs). From here on the
  // points are either recorded in the class round, or refunded, or (if this process dies) refunded/rebuilt by repair().
  const chargeId=`classreward_${studentId}_${Date.now()}_${Math.random().toString(36).slice(2,8)}`.slice(0,120);
  const charged=await classRewardCharge.charge(classRewardStore,studentId,chargeId,{classId,rewardId,amount,modeIds:goal.modeVoting?selectedModes:null});
  if(!charged.ok) return {ok:false,error:'You do not have enough points for that contribution.'};
  const balanceAfter=charged.balance;

  const item=root?.classRewardCatalog?.[rewardId]||{};
  const roundRef=rtdb.ref(`${SR_ROOT}/classRewardRounds/${classId}/${rewardId}`);
  let roundError='', winner=null, allocations={};
  let roundTx=null;
  try{
  roundTx=await roundRef.transaction(cur=>{
    let live=cur&&typeof cur==='object'?{...cur}:{};
    const perStudentCost=Math.max(1,Number(live.perStudentCost)||goal.perStudentCost);
    const goalPoints=Math.max(1,Number(live.goalPoints)||goal.goalPoints);
    const maxPerStudent=Number.MAX_SAFE_INTEGER; // no per-student limit
    const cooldownDays=Math.max(0,Number(item.cooldownDays)||0);
    const now=Date.now();

    if(goal.modeVoting){
      const liveUntil=Math.max(0,Number(live.cooldownUntil)||0);
      if(liveUntil>now){roundError='Gimkit is on cooldown right now.';return;}
      if(liveUntil&&liveUntil<=now){
        live={...live,status:'active',cooldownUntil:null,byStudent:{},updatedAt:now};
      }
      const mine=Math.max(0,Number(live.byStudent?.[studentId])||0);
      const mineLeft=Math.max(0,maxPerStudent-mine);
      if(amount>mineLeft){roundError=`You can contribute up to ${mineLeft} more points to Gimkit right now.`;return;}

      const configured=classRewardModes(item,rewardId);
      const modeMap=new Map(configured.map(m=>[m.id,m]));
      const selected=selectedModes.filter(id=>modeMap.has(id));
      if(!selected.length){roundError='Choose at least one Gimkit mode.';return;}
      const share=amount/selected.length;
      const modeTotals={...(live.modeTotals||{})};
      const modeVoters={...(live.modeVoters||{})};
      allocations={};
      for(const id of selected){
        modeTotals[id]=Math.max(0,Number(modeTotals[id])||0)+share;
        modeVoters[id]={...(modeVoters[id]||{}),[studentId]:true};
        allocations[id]=share;
      }

      const crossed=selected.map(id=>({
        id,
        name:modeMap.get(id)?.name||id,
        total:Number(modeTotals[id])||0,
        voters:modeVoterCount(modeVoters[id]),
      })).filter(x=>x.total>=goalPoints).sort((a,b)=>b.total-a.total||b.voters-a.voters||a.name.localeCompare(b.name));

      winner=crossed[0]||null;
      let nextByStudent={...(live.byStudent||{}),[studentId]:mine+amount};
      let status='active',completedAt=live.completedAt||null,cooldownUntil=null;
      if(winner){
        winner={...winner,wonAt:now};
        modeTotals[winner.id]=0;
        modeVoters[winner.id]={};
        nextByStudent={};
        completedAt=now;
        cooldownUntil=cooldownDays>0?now+cooldownDays*DAY_MS:null;
        status=cooldownDays>0?'cooldown':'active';
      }
      const leader=Math.max(0,...configured.map(m=>Number(modeTotals[m.id])||0));
      return {
        ...live,
        rewardId,
        rewardName:goal.name,
        classId,
        className:goal.className,
        perStudentCost,
        goalPoints,
        maxPerStudent,
        totalContributed:leader,
        byStudent:nextByStudent,
        modeVoting:true,
        modeTotals,
        modeVoters,
        status,
        startedAt:live.startedAt||now,
        updatedAt:now,
        completedAt,
        cooldownUntil,
        lastWinner:winner||live.lastWinner||null,
        applied:classRewardCharge.rememberApplied(live,chargeId,now),
      };
    }

    const rawTotal=Math.max(0,Number(live.totalContributed)||0);
    const completedAt=Math.max(0,Number(live.completedAt)||0);
    const computedUntil=Math.max(0,Number(live.cooldownUntil)||0)||(cooldownDays>0&&completedAt?completedAt+cooldownDays*DAY_MS:0);
    if(rawTotal>=goalPoints){
      if(cooldownDays>0&&computedUntil>now){roundError='That class reward is on cooldown right now.';return;}
      if(cooldownDays===0){roundError='That class reward has already reached its goal.';return;}
      live={};
    }
    const total=Math.max(0,Number(live.totalContributed)||0);
    const mine=Math.max(0,Number(live.byStudent?.[studentId])||0);
    const remaining=Math.max(0,goalPoints-total);
    const mineLeft=Math.max(0,maxPerStudent-mine);
    if(amount>remaining){roundError=`Only ${remaining} points are still needed for this goal.`;return;}
    if(amount>mineLeft){roundError=`You can contribute up to ${mineLeft} more points to this goal.`;return;}
    const nextTotal=total+amount;
    const justCompleted=nextTotal>=goalPoints;
    const completeTime=justCompleted?now:null;
    return {
      ...live,
      rewardId,
      rewardName:goal.name,
      classId,
      className:goal.className,
      perStudentCost,
      goalPoints,
      maxPerStudent,
      totalContributed:nextTotal,
      byStudent:{...(live.byStudent||{}),[studentId]:mine+amount},
      status:justCompleted?(cooldownDays>0?'cooldown':'completed'):'active',
      startedAt:live.startedAt||now,
      updatedAt:now,
      completedAt:completeTime,
      cooldownUntil:justCompleted&&cooldownDays>0?now+cooldownDays*DAY_MS:null,
      applied:classRewardCharge.rememberApplied(live,chargeId,now),
    };
  });

  }catch(err){
    // The round update threw (for example "maxretry"). The points were already taken, so give them back.
    console.error('Class reward round update failed; refunding the contribution',chargeId,err);
    roundTx=null;
  }
  if(!roundTx||!roundTx.committed){
    const back=await classRewardCharge.refund(classRewardStore,studentId,chargeId).catch(err=>{console.error('Class reward refund failed; repair() will retry',chargeId,err);return null});
    return {ok:false,error:(roundTx?roundError:'')||(back&&back.removed?'Could not add those points to the class goal. Your points were returned. Please try again.':'Could not add those points to the class goal. Please try again; if your points look wrong they will be put back automatically.')};
  }

  const modeNames=goal.modeVoting?selectedModes.map(id=>goal.modes.find(m=>m.id===id)?.name||id):[];
  const contributionRef=rtdb.ref(`${SR_ROOT}/classRewardContributionsByStudent/${studentId}/${chargeId}`);
  const contribution={
    id:chargeId,
    studentId,
    classId,
    className:goal.className,
    rewardId,
    rewardName:goal.name,
    amount,
    reason:goal.modeVoting?`Gimkit contribution — ${modeNames.join(', ')}`:`Class contribution — ${goal.name}`,
    source:'class-reward-contribution',
    modeIds:goal.modeVoting?selectedModes:null,
    modeNames:goal.modeVoting?modeNames:null,
    modeAllocations:goal.modeVoting?allocations:null,
    winner:winner||null,
    createdAt:Date.now(),
    balanceAfter,
  };
  let historySaved=false;
  for(let attempt=0;attempt<4&&!historySaved;attempt++){try{await contributionRef.set(contribution);historySaved=true}catch(err){console.error('Could not save class reward contribution history (attempt '+(attempt+1)+')',err,JSON.stringify(contribution));if(attempt<3)await new Promise(r=>setTimeout(r,300*(attempt+1)))}}
  // History saved: the charge is final. If it could not be saved the marker stays and repair() rebuilds the entry.
  if(historySaved)await classRewardCharge.confirm(classRewardStore,studentId,chargeId).catch(err=>console.error('Could not clear class reward charge marker',chargeId,err));

  const latestRoot=(await rtdb.ref(SR_ROOT).get()).val()||{};
  const latestGoal=classRewardGoalFromRoot(latestRoot,studentId,classId,rewardId);
  return {ok:true,balance:balanceAfter,goal:latestGoal,winner};
}

// Keeps the Rashi recording record (and an audit line) in step with its point
// request, whichever screen approved or rejected it. Only the attempt that
// owns the request can change, and only while it is still pending.
async function mirrorRashiRecording(item,status){
  if(!item?.practiceStudentId||!rashiCore.isSection(item.sectionId))return;
  const ref=rtdb.ref(`rashiLetters/recordings/${item.practiceStudentId}/${item.sectionId}`);
  const tx=await ref.transaction(cur=>{
    if(cur===null)return null;
    if(cur.attemptId!==item.attemptId||cur.status!=='pending')return;
    return {...cur,status,reviewedAt:Date.now()};
  }).catch(()=>null);
  if(!tx||!tx.committed)return;
  const live=(await rtdb.ref(`${SR_ROOT}/pointRequests/${item.id}`).get().catch(()=>null))?.val()||{};
  await rtdb.ref(`rashiLetters/recordingAudit/${item.id}`).update({
    requestId:item.id,studentId:item.practiceStudentId,sectionId:item.sectionId,attemptId:item.attemptId,classId:item.workspaceClassId||null,
    result:status,reviewedBy:live.reviewedBy||null,reviewedAt:live.reviewedAt||Date.now(),
    points:status==='approved'?Number(live.actualAmount??item.amount??0):0,balanceAfter:live.balanceAfter??null
  }).catch(()=>{});
}
async function mirrorChazaraPointStatus(item,status){
  if(isRashiRequest(item)){await mirrorRashiRecording(item,status);return;}
  if(isShorashimRequest(item) && item.practiceStudentId && item.eventId){
    await rtdb.ref(`posukPractice/shorashimLearning/recordingEvents/${item.practiceStudentId}/${item.eventId}`).update({pointRequestStatus:status}).catch(()=>{});
    return;
  }
  if(!item?.practiceStudentId || !item?.eventId) return;
  const field=Number(item.amount || 0) < 0 ? "removalPointRequestStatus" : "pointRequestStatus";
  await rtdb.ref(`posukPractice/chazara/events/${item.practiceStudentId}/${item.eventId}/${field}`).set(status).catch(err=>console.warn("Could not mirror Chazara point status",err));
}

async function repairMissingChazaraPointRequests(scope){
  const studentIds=scope?Object.keys(scope.students||{}):[];
  if(!studentIds.length)return;
  for(const studentId of studentIds){
    const eventsSnap=await rtdb.ref(`posukPractice/chazara/events/${studentId}`).get();
    const events=eventsSnap.val()||{};
    for(const [eventId,e0] of Object.entries(events)){
      const e=e0||{};
      if(e.reviewApplied!==true||e.removed===true||e.teacherRejected===true)continue;
      if(e.pointRequestStatus==="approved"||e.pointRequestStatus==="rejected"||e.pointRequestStatus==="cancelled")continue;
      if(!teacherClassScope.recordAllowed(scope,studentId,e))continue;

      const source=e.recorded===true?"chazara-recording":"chazara";
      const requestId=safeKey(`chazara_${studentId}_${eventId}`);
      const existing=await rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`).get();
      if(existing.exists()){
        const value=existing.val()||{};
        await rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`).update({
          pointRequestId:requestId,
          pointRequestStatus:value.status||"pending"
        }).catch(()=>{});
        continue;
      }

      const rewardStudentId=await resolveRewardStudentId(studentId);
      if(!rewardStudentId){
        await rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`).update({
          pointRequestRepairError:"Could not match this student to Student Rewards.",
          pointRequestRepairAt:Date.now()
        }).catch(()=>{});
        continue;
      }

      // Verify the event using the same rules as a student-created request.
      const verified=await verifyChazara(studentId,source,eventId);
      if(!verified.ok){
        await rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`).update({
          pointRequestRepairError:verified.error||"Could not verify Chazara.",
          pointRequestRepairAt:Date.now()
        }).catch(()=>{});
        continue;
      }

      const amount=POINTS[source];
      const eventMs=Number(e.createdAt)||Date.now();
      const record={
        eventId,
        perek:e.perek||null,
        posuk:e.posuk||null,
        workspaceClassId:e.workspaceClassId||scope.selected||null,
        recorded:e.recorded===true,
        chazaraDay:chazaraCap.nyDay(eventMs)
      };
      // Same daily cap as a student-created request, counted on the day of the event.
      if(e.teacherEntered!==true){
        const gate=await chazaraCap.guard({store:chazaraCapStore,studentId,perek:record.perek,posuk:record.posuk,requestId,keyOf:safeKey,dayMs:eventMs,lock:false});
        if(!gate.ok){
          await rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`).update({pointRequestStatus:"rejected",pointRequestRejectReason:"daily-limit",pointRequestRepairError:gate.error,pointRequestRepairAt:Date.now()}).catch(()=>{});
          continue;
        }
      }
      const result=await createPendingRequest({
        requestId,
        rewardStudentId,
        studentId,
        source,
        amount,
        reason:reasonFor(source,e.perek,e.posuk),
        record
      });
      await rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`).update({
        pointRequestId:requestId,
        pointRequestStatus:result.status||"pending",
        pointRequestCreatedAt:Date.now(),
        pointRequestSyncedAt:Date.now(),
        pointRequestRepairError:null
      }).catch(()=>{});
    }
  }
}

async function listPendingChazaraRequests(scope){
  if(scope){
    // Self-heal saved Chazaras whose client-side point request never reached
    // the server. Loading the teacher approval panel now recreates any missing
    // pending requests before returning the list.
    await repairMissingChazaraPointRequests(scope);
    const rows=[];
    // Only this class's boys' key ranges, then filter in code (no ".indexOn": "practiceStudentId" rule).
    const allRequests=await pointRequestsForStudents(Object.keys(scope.students||{}),reviewablePrefixes);
    for(const studentId of Object.keys(scope.students)){
      for(const [id,item] of Object.entries(allRequests))if(item?.practiceStudentId===studentId&&item.status==='pending'&&isReviewableRequest(item)&&teacherClassScope.recordAllowed(scope,studentId,item))rows.push({id,...item});
    }
    return (await sweepPendingMilestones(rows)).sort((a,b)=>Number(b.createdAt||0)-Number(a.createdAt||0));
  }
  // Owner viewing all classes has no class scope. Self-heal every student's
  // saved Chazaras too, so the owner's "All classes" view also recovers
  // missing point requests.
  try{
    const studentIds=Object.keys((await rtdb.ref('posukPractice/chazara/events').get()).val()||{}).filter(id=>/^[A-Za-z0-9_-]{1,100}$/.test(id));
    await repairMissingChazaraPointRequests({owner:true,selected:'',students:Object.fromEntries(studentIds.map(id=>[id,{}]))});
  }catch(err){console.error('Owner Chazara self-heal failed',err)}
  const snap=await rtdb.ref(`${SR_ROOT}/pointRequests`).get();
  const rows=[];
  snap.forEach(child=>{
    const item=child.val() || {};
    if(item.status === "pending" && isReviewableRequest(item)) rows.push({id:child.key,...item});
  });
  const manual=await sweepPendingMilestones(rows);
  manual.sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0));
  return manual;
}

const AUTOMATIC_MILESTONE_REVIEWER="Automatic: Posuk Practice milestone";
async function approveAutomaticMilestone(requestId){
  const result=await approvePendingRequest(requestId,AUTOMATIC_MILESTONE_REVIEWER);
  if(result.ok&&result.status==="approved"&&!result.alreadyHandled){
    await rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`).update({approvedAutomatically:true}).catch(()=>{});
  }
  return result;
}
// Older milestone requests created before automatic approval are paid the
// next time any teacher loads the Chazara approval list.
async function sweepPendingMilestones(rows){
  const manual=[];
  for(const row of rows){
    if(isMilestoneRequest(row)){
      try{await approveAutomaticMilestone(row.id)}catch(err){console.warn("Automatic milestone approval failed",row.id,err)}
    }else manual.push(row);
  }
  return manual;
}

async function approvePendingRequest(requestId,reviewedBy){
  const ref=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
  const existing=await ref.get();
  if(!existing.exists()) return {ok:false,error:"Point request not found."};
  const before=existing.val() || {};
  if(!isReviewableRequest(before)&&!isRashiRequest(before)) return {ok:false,error:"This point request is not reviewable here."};
  if(isRashiRequest(before)&&Number(before.amount)!==rashiCore.RASHI_POINTS) return {ok:false,error:"This recording request has an unexpected point value."};
  if(before.status !== "pending") return {ok:true,alreadyHandled:true,status:before.status};

  // A Realtime Database transaction can call the updater first with null when
  // this Admin process has no cached value. Returning undefined at that point
  // aborts the transaction, which made the teacher's Approve button appear to
  // do nothing. Returning null lets RTDB compare with the server and retry with
  // the actual request before we claim it.
  const lock=await ref.transaction(cur=>{
    if(cur === null) return null;
    if(cur.status !== "pending") return;
    return {...cur,status:"processing",reviewedBy,reviewStartedAt:Date.now()};
  });
  if(!lock.committed){
    const live=(await ref.get()).val() || {};
    if(live.status === "pending") return {ok:false,error:"Approval did not complete. Please try again."};
    return {ok:true,alreadyHandled:true,status:live.status || "unknown"};
  }
  const item=lock.snapshot.val() || before;
  const rewardStudentId=String(item.rewardStudentId || "");
  if(!rewardStudentId){
    await ref.update({status:"pending",lastError:"Missing reward student ID",reviewStartedAt:null});
    return {ok:false,error:"Missing reward student ID."};
  }
  const amount=Number(item.amount || 0);
  let applied=0;
  const balRef=rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`);
  const bal=await balanceCore.change(balRef,amount,{clamp:true});
  if(!bal.committed){
    await ref.update({status:"pending",lastError:"Balance update did not commit",reviewStartedAt:null});
    return {ok:false,error:"Could not update the point balance."};
  }
  applied=bal.applied;
  const balanceAfter=Number(bal.snapshot.val() || 0);
  await ref.update({status:"approved",actualAmount:applied,balanceAfter,balanceBefore:bal.before,reviewedBy,reviewedAt:Date.now(),lastError:null});
  await mirrorChazaraPointStatus(item,"approved");
  return {ok:true,status:"approved",actualAmount:applied,balanceAfter,studentName:item.studentName || rewardStudentId};
}

async function rejectPendingRequest(requestId,reviewedBy){
  const ref=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
  const snap=await ref.get();
  if(!snap.exists()) return {ok:false,error:"Point request not found."};
  const item=snap.val() || {};
  if(!isReviewableRequest(item)&&!isRashiRequest(item)) return {ok:false,error:"This point request is not reviewable here."};
  if(item.status !== "pending") return {ok:true,alreadyHandled:true,status:item.status};
  await ref.update({status:"rejected",reviewedBy,reviewedAt:Date.now()});
  await mirrorChazaraPointStatus(item,"rejected");
  return {ok:true,status:"rejected"};
}

// Used only after a verified teacher action has already authorized the entry.
async function awardMilestoneImmediately({requestId,rewardStudentId,studentId,source,amount,reason,record,reviewedBy}){
  const ref=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`),info=await studentInfo(rewardStudentId);
  const claimId=`${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const seed={id:requestId,status:'processing',automatic:true,amount,source,reason,practiceStudentId:studentId,rewardStudentId,studentName:info.name,classId:info.classId,createdAt:Date.now(),claimId,...record};
  const tx=await ref.transaction(cur=>cur?undefined:seed);
  if(!tx.committed){const existing=(await ref.get()).val()||{};return{ok:true,newlyAwarded:false,requestId,status:existing.status||'approved',amount:Number(existing.actualAmount??existing.amount??amount)}}
  let applied=0;
  const bal=await balanceCore.change(rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`),amount,{clamp:true});
  if(!bal.committed){await ref.update({status:'error',lastError:'Balance update did not commit'});return{ok:false,error:'Could not add the reward points.'}}
  applied=bal.applied;
  const balanceAfter=Number(bal.snapshot.val()||0);
  await ref.update({status:'approved',actualAmount:applied,balanceAfter,balanceBefore:bal.before,approvedAutomatically:true,reviewedBy:reviewedBy||'Verified teacher action',reviewedAt:Date.now()});
  return{ok:true,newlyAwarded:true,requestId,status:'approved',amount:applied,balanceAfter};
}

// Posuk Practice teacher review: one recording, graded by hand (Issue #694).
// Staging checks its own bucket, never the production one.
const POSUK_AUDIO_BUCKET='fun-torah-tools-staging.firebasestorage.app';
const posukReview=posukReviewCore.createPosukReview({
  rtdb,SR_ROOT,
  resolveRewardStudentId:id=>resolveRewardStudentId(id),
  studentInfo:id=>studentInfo(id),
  fileExists:async path=>{
    try{const [exists]=await admin.storage().bucket(POSUK_AUDIO_BUCKET).file(path).exists();return exists;}
    catch(err){console.warn('Posuk recording check failed',err);throw Object.assign(new Error('Recordings cannot be checked on this site (audio storage is not set up).'),{code:503});}
  }
});

// Chayus Meter: one point per level, at most 10 a day (chayus-points-core.cjs holds the rules). The student's own
// page reports counted seconds; no audio is ever sent.
const chayusRewardIdCache=new Map();
async function chayusRewardStudentId(studentId){
  const hit=chayusRewardIdCache.get(studentId);
  if(hit&&hit.until>Date.now())return hit.id;
  const id=await resolveRewardStudentId(studentId);
  if(id)chayusRewardIdCache.set(studentId,{id,until:Date.now()+10*60*1000});
  return id;
}
const chayusStore={
  get:async path=>(await rtdb.ref(path).get()).val(),
  tx:(path,fn)=>rtdb.ref(path).transaction(fn)
};
async function chayusMeter(req,res,body,action){
  const practice=await requirePracticeStudent(req,'chayus-meter');
  if(!practice.ok)return res.status(practice.status||401).json({error:practice.error});
  // A boy with no Student Rewards row is NOT refused: his Chayus time still saves (the teacher sees it), and the points
  // wait until a row exists (see chayus-points-core.cjs, noRewardRow). Refusing him lost his whole day of time.
  const rewardStudentId=await chayusRewardStudentId(practice.studentId);
  const noRewardRow=!rewardStudentId;
  // Quick off-switch: set studentRewards/settings/chayusPointsEnabled to false in the database to stop all Chayus points.
  const enabled=(await rtdb.ref(`${SR_ROOT}/settings/chayusPointsEnabled`).get()).val()!==false;
  const result=await chayusPoints.report({
    enabled,noRewardRow,store:chayusStore,studentId:practice.studentId,
    reportedSeconds:action==='chayus-report'?body.countedSeconds:null,
    award:({requestId,level,name,day})=>awardMilestoneImmediately({
      requestId,rewardStudentId,studentId:practice.studentId,source:chayusPoints.SOURCE,amount:1,
      reason:`Chayus Meter — Level ${level}: ${name}`,
      record:{chayusDay:day,chayusLevel:level},reviewedBy:'Chayus Meter (automatic)'
    })
  });
  return res.status(result.ok?200:(result.status||400)).json(result.ok?result:{error:result.error});
}

// Live Chazara (the new Chazara cycle page): chazaraLive.POINTS_PER_MINUTE (3) points per completed minute of detected
// speaking, for at most chazaraLive.MAX_MINUTES_PER_DAY minutes a day (chazara-live-core.cjs holds the rules). The page reports one number per
// session, its counted speaking seconds; no audio is ever sent. Gated by the Chazara tool like the Chazara page.
// Quick off-switch: studentRewards/settings/chazaraLivePointsEnabled=false.
async function chazaraLivePoints(req,res,body,action){
  const practice=await requirePracticeStudent(req,chazaraLive.SOURCE);
  if(!practice.ok)return res.status(practice.status||401).json({error:practice.error});
  const enabled=(await rtdb.ref(`${SR_ROOT}/settings/chazaraLivePointsEnabled`).get()).val()!==false;
  const sessionId=String(body.sessionId||'');
  if(action==='chazara-live-start'){
    const result=await chazaraLive.start({enabled,store:chayusStore,studentId:practice.studentId,sessionId});
    return res.status(result.ok?200:(result.status||400)).json(result.ok?result:{error:result.error});
  }
  const rewardStudentId=await chayusRewardStudentId(practice.studentId);
  const result=await chazaraLive.report({
    enabled,noRewardRow:!rewardStudentId,store:chayusStore,studentId:practice.studentId,sessionId,
    reportedSeconds:body.countedSeconds,
    award:({requestId,minute,points,day})=>awardMilestoneImmediately({
      requestId,rewardStudentId,studentId:practice.studentId,source:chazaraLive.SOURCE,amount:points,
      reason:`Chazara — minute ${minute} of reviewing aloud (${points} points)`,
      record:{chazaraLiveDay:day,chazaraLiveMinute:minute,chazaraLiveSession:sessionId},reviewedBy:'Chazara (automatic)'
    })
  });
  return res.status(result.ok?200:(result.status||400)).json(result.ok?result:{error:result.error});
}

// Shorashim review points: 1 point per 100 words reviewed (review and games together), at most 10 a day
// (shorashim-words-core.cjs holds the rules). Quick off-switch: studentRewards/settings/shorashimWordPointsEnabled=false.
async function shorashimWordPoints(req,res,body,action){
  const practice=await requirePracticeStudent(req,shorashimWords.SOURCE);
  if(!practice.ok)return res.status(practice.status||401).json({error:practice.error});
  const rewardStudentId=await chayusRewardStudentId(practice.studentId);
  if(!rewardStudentId)return res.status(404).json({error:'Could not match this student to Student Rewards.'});
  const enabled=(await rtdb.ref(`${SR_ROOT}/settings/shorashimWordPointsEnabled`).get()).val()!==false;
  const result=await shorashimWords.report({
    enabled,store:chayusStore,studentId:practice.studentId,
    words:action==='shorashim-words-report'?body.words:null,batchId:body.batchId,
    award:({requestId,point,day})=>awardMilestoneImmediately({
      requestId,rewardStudentId,studentId:practice.studentId,source:shorashimWords.SOURCE,amount:1,
      reason:`Shorashim review — ${shorashimWords.WORDS_PER_POINT*point} words today`,
      record:{shorashimDay:day,shorashimPoint:point},reviewedBy:'Shorashim review (automatic)'
    })
  });
  return res.status(result.ok?200:(result.status||400)).json(result.ok?result:{error:result.error});
}

async function resolveRewardStudentId(posukStudentId){
  // Filter in code: the database has no ".indexOn": "b3StudentId" rule, and
  // the Admin SDK refuses unindexed orderByChild queries.
  const rewardStudents=(await rtdb.ref(`${SR_ROOT}/students`).get()).val()||{};
  const links=Object.keys(rewardStudents).filter(id=>rewardStudents[id]?.b3StudentId===posukStudentId);
  if(links.length===1)return links[0];
  if(links.length>1)return null;

  const direct = await rtdb.ref(`${SR_ROOT}/students/${posukStudentId}`).get();
  if(direct.exists()) return posukStudentId;

  const allowed = await rtdb.ref(`posukPractice/allowedStudents/${posukStudentId}`).get();
  const practiceStudent = await rtdb.ref(`posukPractice/students/${posukStudentId}`).get();
  // Boys imported later have no Posuk Practice name rows, only a profile name: use it, but only when exactly one
  // Student Rewards row has that name (never guess between two boys).
  const oldName = allowed.val()?.name || practiceStudent.val()?.name;
  const profileName = oldName ? "" : ((await rtdb.ref(`b3Games/students/${posukStudentId}/profile/name`).get()).val() || "");
  const wanted = normalizeName(oldName || profileName || posukStudentId);
  if(!wanted) return null;
  if(profileName){
    const same = Object.keys(rewardStudents).filter(k => normalizeName(rewardStudents[k]?.name)===wanted || normalizeName(rewardStudents[k]?.displayName)===wanted);
    return same.length===1 ? same[0] : null;
  }
  const all = await rtdb.ref(`${SR_ROOT}/students`).get();
  let match = null;
  all.forEach(child => {
    if(match) return;
    const row=child.val()||{};
    if(normalizeName(row.name)===wanted || normalizeName(row.displayName)===wanted) match=child.key;
  });
  return match;
}

// Chumash Chidon: a saved attempt can cover a range of posukim, but only a posuk that had at least one
// question answered, and every answered question of it correct, may be paid for "understand100".
// Older saves with no per-question rows are only trusted for the single posuk they were saved for.
function understandCoversPosuk(attemptMap, evidenceKey, awardKey){
  const e=parsePracticeKey(evidenceKey), a=parsePracticeKey(awardKey);
  if(!e||!a) return false;
  return Object.values(attemptMap||{}).some(att=>{
    if(!att) return false;
    const rows=entries(att.questionResults).map(([,q])=>q).filter(q=>q&&typeof q==="object");
    if(!rows.length) return e.start===e.end&&e.start===a.start&&understandScore(att)>=100;
    const mine=rows.filter(q=>Number(q.posukNum)===a.start);
    if(!mine.length) return false;
    if(!(understandScore(att)>=100)) return false;
    return mine.every(q=>(q.finalVerdict||q.verdict)==="correct");
  });
}

async function verifyMilestone(studentId, source, awardPosukKey, evidencePosukKey){
  if(!evidenceCovers(evidencePosukKey, awardPosukKey)) return {ok:false,error:"That saved attempt does not cover this posuk."};
  const snap = await rtdb.ref(`posukPractice/attempts/${studentId}/${evidencePosukKey}`).get();
  if(!snap.exists()) return {ok:false,error:"No saved Posuk Practice evidence was found."};
  const attemptMap=snap.val()||{};
  const reader = source === "reading100" ? readingScore : source === "translation100" ? translationScore : understandScore;
  const score=bestScore(attemptMap,reader);
  if(!(score >= 100)) return {ok:false,error:"The verified saved score has not reached 100%."};
  if(source==="understand100"&&!understandCoversPosuk(attemptMap,evidencePosukKey,awardPosukKey))
    return {ok:false,error:"No question was answered correctly for this posuk."};
  return {ok:true,score};
}

async function verifyShorashim(studentId,source,eventId){
  if(!eventId)return {ok:false,error:"Missing Shorashim recording ID."};
  const ref=rtdb.ref(`posukPractice/shorashimLearning/recordingEvents/${studentId}/${eventId}`);
  const snap=await ref.get();
  if(!snap.exists())return {ok:false,error:"Shorashim recording not found."};
  const e=snap.val()||{};
  const isNoHints=source==="shorashim-no-hints";
  if(String(e.studentId||studentId)!==studentId || !e.audioURL || !e.storagePath || Number(e.durationMs||0)<5000 ||
     (isNoHints ? !(e.noHints===true||e.mode==="no-hints") : (e.noHints===true||e.mode==="no-hints")))
    return {ok:false,error:"Shorashim recording details could not be verified."};
  return {ok:true,event:e,eventRef:ref};
}
async function verifyChazara(studentId, source, eventId){
  if(!eventId) return {ok:false,error:"Missing Chazara event."};
  const ref=rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`);
  const snap=await ref.get();
  if(!snap.exists()) return {ok:false,error:"Chazara event not found."};
  const e=snap.val()||{};
  if(e.reviewApplied !== true) return {ok:false,error:"The Chazara review was not fully saved."};
  if(e.removed === true) return {ok:false,error:"That Chazara has been removed."};
  if(source === "chazara"){
    if(e.recorded === true) return {ok:false,error:"Recorded Chazara must use the recorded request."};
    return {ok:true,event:e,eventRef:ref};
  }
  if(e.recorded !== true || Number(e.durationMs||0) < 5000 || e.soundDetected !== true){
    return {ok:false,error:"The recording did not pass the recorded-Chazara checks."};
  }

  // New reliable Chazara save path: some student browsers cannot finish a
  // Firebase Storage upload, so the frontend can preserve the audio directly
  // in RTDB as a data:audio URL. Accept either a verified Storage object OR a
  // validated database audio payload. This keeps teacher approval working for
  // both old and new recordings.
  if(e.audioURL && e.storagePath){
    try{
      const [meta] = await admin.storage().bucket().file(String(e.storagePath)).getMetadata();
      if(Number(meta.size || 0) < 1000) return {ok:false,error:"The recording file is empty."};
    }catch(err){
      console.error("Could not verify Chazara storage object", err);
      return {ok:false,error:"The recording file could not be verified."};
    }
  }else{
    const dataUrl=String(e.audioDataURL||"");
    const declaredSize=Number(e.sizeBytes||0);
    if(!/^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9.+-]+=[a-z0-9.+-]+)*;base64,/i.test(dataUrl) || declaredSize < 1000){
      return {ok:false,error:"The recording audio could not be verified."};
    }
    // Sanity-check that the encoded payload is consistent with a real audio
    // recording and not just an empty/placeholder data URL.
    const comma=dataUrl.indexOf(",");
    const encoded=comma>=0?dataUrl.slice(comma+1):"";
    if(encoded.length < 1200){
      return {ok:false,error:"The recording audio is empty."};
    }
  }
  return {ok:true,event:e,eventRef:ref};
}

async function studentInfo(rewardStudentId){
  const snap=await rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}`).get();
  const row=snap.val()||{};
  return {name:row.name||row.displayName||rewardStudentId,classId:row.classId||null};
}

async function createPendingRequest({requestId,rewardStudentId,studentId,source,amount,reason,record}){
  const ref=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
  const existing=await ref.get();
  if(existing.exists()){
    const value=existing.val()||{};
    return {created:false,requestId,status:value.status||"pending",amount:Number(value.amount||amount)};
  }
  const info=await studentInfo(rewardStudentId);
  const value={
    id:requestId,
    status:"pending",
    amount,
    source,
    reason,
    practiceStudentId:studentId,
    rewardStudentId,
    studentName:info.name,
    classId:info.classId,
    createdAt:Date.now(),
    ...record,
  };
  const tx=await ref.transaction(current=>current||value);
  const finalValue=tx.snapshot.val()||value;
  return {created:tx.committed,requestId,status:finalValue.status||"pending",amount:Number(finalValue.amount||amount)};
}


function dateKeyInNewYork(t=Date.now()){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(t));
  const get=type=>parts.find(p=>p.type===type)?.value||"";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function validDateKey(v){return /^\d{4}-\d{2}-\d{2}$/.test(String(v||""));}
function timestampForDateKey(v){
  if(!validDateKey(v)) return NaN;
  const [y,m,d]=String(v).split("-").map(Number);
  const t=Date.UTC(y,m-1,d,17,0,0,0); // noon-ish in New York year-round; the calendar date is what matters.
  const x=new Date(t);
  return x.getUTCFullYear()===y && x.getUTCMonth()===m-1 && x.getUTCDate()===d ? t : NaN;
}
function chazaraEventDate(e){return String(e?.chazaraDate||"").trim() || dateKeyInNewYork(Number(e?.createdAt)||Date.now());}
function chazaraKey(perek,posuk){return `${Number(perek)}_${Number(posuk)}`;}

async function incrementChazaraSummary(studentId,perek,posuk,when,dateKey,name){
  const key=chazaraKey(perek,posuk),reviewRef=rtdb.ref(`posukPractice/chazara/students/${studentId}/reviews/${key}`);
  await reviewRef.transaction(cur=>{
    const count=Math.max(0,Number(cur?.count)||0)+1;
    const lastAt=Math.max(Number(cur?.lastAt)||0,Number(when)||0);
    return lastAt?{count,lastAt}:{count};
  });
  await rtdb.ref(`posukPractice/chazara/students/${studentId}`).update({
    name:name||studentId,goal:10,updatedAt:Date.now(),[`reviewDays/${dateKey}`]:true
  });
}

async function decrementChazaraSummary(studentId,event){
  const perek=Number(event?.perek),posuk=Number(event?.posuk),key=chazaraKey(perek,posuk),deletedAt=Number(event?.createdAt)||0;
  const eventsSnap=await rtdb.ref(`posukPractice/chazara/events/${studentId}`).get();
  let latestRemaining=0,otherOnDay=false;
  eventsSnap.forEach(child=>{
    if(child.key===String(event?.id||"")) return;
    const e=child.val()||{};
    if(e.reviewApplied!==true||e.removed===true||e.teacherRejected===true||e.pointRequestStatus==="rejected") return;
    if(Number(e.perek)===perek&&Number(e.posuk)===posuk) latestRemaining=Math.max(latestRemaining,Number(e.createdAt)||0);
    if(chazaraEventDate(e)===chazaraEventDate(event)) otherOnDay=true;
  });
  const reviewRef=rtdb.ref(`posukPractice/chazara/students/${studentId}/reviews/${key}`);
  await reviewRef.transaction(cur=>{
    const count=Math.max(0,(Number(cur?.count)||0)-1);
    if(!count) return null;
    const currentLast=Number(cur?.lastAt)||0;
    const lastAt=currentLast===deletedAt ? latestRemaining : currentLast;
    return lastAt?{count,lastAt}:{count};
  });
  if(!otherOnDay){
    await rtdb.ref(`posukPractice/chazara/students/${studentId}/reviewDays/${chazaraEventDate(event)}`).remove().catch(()=>{});
  }
  await rtdb.ref(`posukPractice/chazara/students/${studentId}/updatedAt`).set(Date.now());
}

async function teacherAddChazara(body,reviewedBy){
  const studentId=String(body.studentId||"").trim(),perek=Number(body.perek),posuk=Number(body.posuk),date=String(body.date||"").trim();
  const quantity=Math.max(1,Math.min(20,Math.floor(Number(body.quantity)||1)));
  if(!studentId) return {ok:false,error:"Choose a student."};
  if(!Number.isInteger(perek)||perek<1||perek>200) return {ok:false,error:"Enter a valid perek."};
  if(!Number.isInteger(posuk)||posuk<1||posuk>250) return {ok:false,error:"Enter a valid pasuk."};
  if(!validDateKey(date)) return {ok:false,error:"Choose a valid date."};
  let approved=await rtdb.ref(`b3Games/students/${studentId}/profile`).get();
  if(!approved.exists())approved=await rtdb.ref(`posukPractice/allowedStudents/${studentId}`).get();
  if(approved.val()?.active===false)return {ok:false,error:'Student access is turned off.'};
  if(!approved.exists()) return {ok:false,error:"That student is not approved for Posuk Practice."};
  const rewardStudentId=await resolveRewardStudentId(studentId);
  if(!rewardStudentId) return {ok:false,error:"Could not match this student to Student Rewards."};
  const studentName=approved.val()?.name||studentId,baseWhen=date===dateKeyInNewYork()?Date.now():timestampForDateKey(date);
  if(!Number.isFinite(baseWhen)) return {ok:false,error:"Choose a valid date."};
  const reviewSnap=await rtdb.ref(`posukPractice/chazara/students/${studentId}/reviews/${chazaraKey(perek,posuk)}`).get();
  let nextNumber=(Number(reviewSnap.val()?.count)||0)+1,totalPoints=0;
  const added=[];
  for(let i=0;i<quantity;i++){
    const eventRef=rtdb.ref(`posukPractice/chazara/events/${studentId}`).push(),eventId=eventRef.key,when=baseWhen+i;
    const event={
      id:eventId,studentId,studentName,perek,posuk,recorded:false,points:1,reviewApplied:false,removed:false,
      workspaceClassId:body.classId||null,teacherEntered:true,teacherEnteredBy:reviewedBy,teacherEnteredAt:Date.now(),chazaraDate:date,createdAt:when,reviewNumber:nextNumber+i
    };
    await eventRef.set(event);
    const requestId=safeKey(`chazara_${studentId}_${eventId}`);
    const award=await awardMilestoneImmediately({
      requestId,rewardStudentId,studentId,source:"chazara",amount:1,
      reason:`Teacher-entered Chazara — Perek ${perek} · Posuk ${posuk}`,
      record:{eventId,perek,posuk,workspaceClassId:body.classId||null,recorded:false,teacherEntered:true,chazaraDate:date},
      reviewedBy:`Teacher Chazara entry (${reviewedBy})`
    });
    if(!award.ok){
      await eventRef.remove().catch(()=>{});
      return {ok:false,error:award.error||"Could not add the Chazara points.",added,totalPoints};
    }
    await eventRef.update({reviewApplied:true,pointRequestId:requestId,pointRequestStatus:"approved",pointRequestCreatedAt:Date.now(),pointRequestSyncedAt:Date.now()});
    await incrementChazaraSummary(studentId,perek,posuk,when,date,studentName);
    totalPoints+=Number(award.amount)||0;
    added.push({eventId,reviewNumber:nextNumber+i});
  }
  return {ok:true,studentId,studentName,perek,posuk,date,quantity:added.length,pointsAdded:totalPoints,events:added};
}


async function reverseRecordingPointsForTeacherRejection(studentId,eventId,event,reviewedBy){
  const eventRef=rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`);
  const rewardStudentId=await resolveRewardStudentId(studentId);
  if(!rewardStudentId) return {ok:false,error:"Could not match this student to Student Rewards."};
  const originalId=String(event?.pointRequestId||safeKey(`chazara_${studentId}_${eventId}`));
  const originalRef=rtdb.ref(`${SR_ROOT}/pointRequests/${originalId}`);
  const originalSnap=await originalRef.get();
  if(!originalSnap.exists()){
    await eventRef.update({pointRequestStatus:"rejected"});
    return {ok:true,action:"none",status:"rejected",requestId:null,amount:0};
  }
  const original=originalSnap.val()||{},status=String(original.status||"pending");
  if(status==="pending"){
    await originalRef.update({
      status:"rejected",
      reviewedBy,
      reviewedAt:Date.now(),
      rejectReason:"Recorded Chazara rejected by teacher",
      lastError:null
    });
    await eventRef.update({pointRequestStatus:"rejected"});
    return {ok:true,action:"cancelled",status:"rejected",requestId:originalId,amount:0};
  }
  if(status==="processing") return {ok:false,error:"The point approval is still processing. Please try again in a moment."};
  if(status==="rejected"||status==="cancelled"){
    await eventRef.update({pointRequestStatus:"rejected"});
    return {ok:true,action:"none",status:"rejected",requestId:originalId,amount:0};
  }
  if(status!=="approved"){
    await eventRef.update({pointRequestStatus:"rejected"});
    return {ok:true,action:"none",status,requestId:originalId,amount:0};
  }

  const requested=-Math.abs(Number(original.actualAmount ?? original.amount ?? 2) || 2);
  const requestId=safeKey(`chazara-reject_${studentId}_${eventId}`);
  const reversalRef=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
  const info=await studentInfo(rewardStudentId);
  const seed={
    id:requestId,status:"processing",automatic:true,approvedAutomatically:true,
    amount:requested,source:"chazara-reject",
    reason:`Chazara recording approval reversed — Perek ${event.perek||"?"} · Posuk ${event.posuk||"?"}`,
    practiceStudentId:studentId,rewardStudentId,studentName:info.name,classId:info.classId,
    eventId,perek:event.perek||null,posuk:event.posuk||null,originalRequestId:originalId,recorded:true,
    createdAt:Date.now(),reviewedBy:`Teacher rejection (${reviewedBy})`
  };
  const claim=await reversalRef.transaction(cur=>cur?undefined:seed);
  if(!claim.committed){
    const existing=(await reversalRef.get()).val()||{};
    await eventRef.update({
      pointRequestStatus:"rejected",
      rejectionPointRequestId:requestId,
      rejectionPointRequestStatus:existing.status||"approved"
    });
    return {ok:true,action:"reversed",status:existing.status||"approved",requestId,amount:Number(existing.actualAmount??existing.amount??0),balanceAfter:existing.balanceAfter};
  }

  let applied=0;
  const balRef=rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`);
  const bal=await balanceCore.change(balRef,requested,{clamp:true});
  if(!bal.committed){
    await reversalRef.update({status:"error",lastError:"Balance reversal did not commit"});
    return {ok:false,error:"Could not remove the linked reward points."};
  }
  applied=bal.applied;
  const balanceAfter=Number(bal.snapshot.val()||0);
  await reversalRef.update({status:"approved",actualAmount:applied,balanceAfter,reviewedAt:Date.now(),lastError:null});
  await eventRef.update({
    pointRequestStatus:"rejected",
    rejectionPointRequestId:requestId,
    rejectionPointRequestStatus:"approved",
    pointReversedAt:Date.now(),
    pointReversalAmount:applied
  });
  return {ok:true,action:"reversed",status:"approved",requestId,amount:applied,balanceAfter};
}

async function teacherRejectChazaraRecording(body,reviewedBy){
  const studentId=String(body.studentId||"").trim(),eventId=String(body.eventId||"").trim();
  if(!studentId||!eventId) return {ok:false,error:"Missing Chazara recording."};
  const eventRef=rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`),snap=await eventRef.get();
  if(!snap.exists()) return {ok:false,error:"Chazara recording not found."};
  const event={id:eventId,...(snap.val()||{})};
  if(event.recorded!==true) return {ok:false,error:"That Chazara is not a recording."};
  if(event.removed===true) return {ok:false,error:"That recording has already been deleted."};
  if(event.reviewApplied!==true) return {ok:false,error:"That recording was not fully saved."};
  if(event.teacherRejected===true){
    return {ok:true,alreadyRejected:true,eventId,studentId,pointsAction:event.rejectionPointAction||"none",pointsAmount:Number(event.pointReversalAmount||0)};
  }

  const points=await reverseRecordingPointsForTeacherRejection(studentId,eventId,event,reviewedBy);
  if(!points.ok) return points;

  await eventRef.update({
    teacherRejected:true,
    teacherRejectedAt:Date.now(),
    teacherRejectedBy:reviewedBy,
    pointRequestStatus:"rejected",
    rejectionPointAction:points.action||"none",
    rejectionPointRequestId:points.requestId||null,
    rejectionPointRequestStatus:points.status||"rejected"
  });
  await decrementChazaraSummary(studentId,event);
  return {
    ok:true,eventId,studentId,status:"rejected",
    pointsAction:points.action||"none",
    pointsAmount:Number(points.amount||0),
    posukReopened:true
  };
}

async function teacherSetRecordingFullReview(body,reviewedBy){
  const studentId=String(body.studentId||"").trim(),eventId=String(body.eventId||"").trim(),checked=body.checked===true;
  if(!studentId||!eventId) return {ok:false,error:"Missing Chazara recording."};
  const eventRef=rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`),snap=await eventRef.get();
  if(!snap.exists()) return {ok:false,error:"Chazara recording not found."};
  const event=snap.val()||{};
  if(event.recorded!==true) return {ok:false,error:"That Chazara is not a recording."};
  if(event.removed===true) return {ok:false,error:"That recording has already been deleted."};
  const update=checked
    ? {teacherFullyChecked:true,teacherFullyCheckedAt:Date.now(),teacherFullyCheckedBy:reviewedBy}
    : {teacherFullyChecked:false,teacherFullyCheckedAt:null,teacherFullyCheckedBy:null};
  await eventRef.update(update);
  return {ok:true,studentId,eventId,teacherFullyChecked:checked};
}

async function teacherDeleteChazara(body,reviewedBy){
  const studentId=String(body.studentId||"").trim(),eventId=String(body.eventId||"").trim();
  if(!studentId||!eventId) return {ok:false,error:"Missing Chazara event."};
  const eventRef=rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`),snap=await eventRef.get();
  if(!snap.exists()) return {ok:false,error:"Chazara event not found."};
  const event={id:eventId,...(snap.val()||{})};
  if(event.removed===true) return {ok:true,alreadyRemoved:true,eventId};
  if(event.reviewApplied!==true) return {ok:false,error:"That Chazara was not fully saved."};
  const summaryAlreadyExcluded=event.teacherRejected===true;
  await eventRef.update({removed:true,removedAt:Date.now(),removedByTeacher:true,removedByTeacherEmail:reviewedBy});
  const points=await handleRemoval(studentId,eventId);
  if(!points.ok){
    await eventRef.update({removed:false,removedAt:null,removedByTeacher:null,removedByTeacherEmail:null}).catch(()=>{});
    return points;
  }
  if(!summaryAlreadyExcluded) await decrementChazaraSummary(studentId,event);
  if(event.recorded===true && event.storagePath){
    await admin.storage().bucket().file(String(event.storagePath)).delete({ignoreNotFound:true}).catch(err=>console.warn("Could not delete removed Chazara audio",err));
  }
  return {ok:true,eventId,studentId,pointsAction:points.action,pointsAmount:Number(points.amount||0),status:points.status};
}

async function handleRemoval(studentId,eventId){
  if(!eventId) return {ok:false,error:"Missing Chazara event."};
  const eventRef=rtdb.ref(`posukPractice/chazara/events/${studentId}/${eventId}`);
  const eventSnap=await eventRef.get();
  if(!eventSnap.exists()) return {ok:false,error:"Chazara event not found."};
  const e=eventSnap.val()||{};
  if(e.reviewApplied!==true || e.removed!==true) return {ok:false,error:"That Chazara has not been removed."};
  if(e.teacherRejected===true){
    await eventRef.update({removalPointRequestStatus:"already-rejected"});
    return {ok:true,action:"none",status:"already-rejected",requestId:e.rejectionPointRequestId||null,amount:0};
  }

  const rewardStudentId=await resolveRewardStudentId(studentId);
  if(!rewardStudentId) return {ok:false,error:"Could not match this student to Student Rewards."};
  const originalId=safeKey(`chazara_${studentId}_${eventId}`);
  const originalRef=rtdb.ref(`${SR_ROOT}/pointRequests/${originalId}`);
  const originalSnap=await originalRef.get();
  if(!originalSnap.exists()){
    await eventRef.update({pointRequestStatus:"cancelled",removalPointRequestStatus:"none"});
    return {ok:true,action:"none",status:"none",requestId:null,amount:0};
  }
  const original=originalSnap.val()||{};
  const status=String(original.status||"pending");
  if(status==="pending"){
    await originalRef.update({status:"cancelled",cancelReason:"Chazara removed before approval",cancelledAt:Date.now()});
    await eventRef.update({pointRequestStatus:"cancelled",removalPointRequestStatus:"cancelled"});
    return {ok:true,action:"cancelled",status:"cancelled",requestId:originalId,amount:0};
  }
  if(status==="processing") return {ok:false,error:"The point approval is still processing. Please try the deletion again in a moment."};
  if(status==="approved"){
    const requested=-Math.abs(Number(original.actualAmount ?? original.amount ?? (e.recorded?2:1)) || (e.recorded?2:1));
    const requestId=safeKey(`chazara-remove_${studentId}_${eventId}`);
    const reversalRef=rtdb.ref(`${SR_ROOT}/pointRequests/${requestId}`);
    const info=await studentInfo(rewardStudentId);
    const seed={
      id:requestId,status:"processing",automatic:true,approvedAutomatically:true,
      amount:requested,source:"chazara-remove",
      reason:`Removed ${e.recorded?"recorded ":""}Chazara — Perek ${e.perek||"?"} · Posuk ${e.posuk||"?"}`,
      practiceStudentId:studentId,rewardStudentId,studentName:info.name,classId:info.classId,
      eventId,perek:e.perek||null,posuk:e.posuk||null,originalRequestId:originalId,recorded:e.recorded===true,
      createdAt:Date.now(),reviewedBy:"Automatic Chazara reversal"
    };
    const claim=await reversalRef.transaction(cur=>cur?undefined:seed);
    if(!claim.committed){
      const existing=(await reversalRef.get()).val()||{};
      await eventRef.update({removalPointRequestId:requestId,removalPointRequestStatus:existing.status||"approved"});
      return {ok:true,action:"reversed",status:existing.status||"approved",requestId,amount:Number(existing.actualAmount??existing.amount??0),balanceAfter:existing.balanceAfter};
    }
    let applied=0;
    const balRef=rtdb.ref(`${SR_ROOT}/students/${rewardStudentId}/rewardBalance`);
    const bal=await balanceCore.change(balRef,requested,{clamp:true});
    if(!bal.committed){
      await reversalRef.update({status:"error",lastError:"Balance reversal did not commit"});
      return {ok:false,error:"Could not remove the linked reward points."};
    }
    applied=bal.applied;
    const balanceAfter=Number(bal.snapshot.val()||0);
    await reversalRef.update({status:"approved",actualAmount:applied,balanceAfter,reviewedAt:Date.now(),lastError:null});
    await eventRef.update({removalPointRequestId:requestId,removalPointRequestStatus:"approved",pointReversedAt:Date.now(),pointReversalAmount:applied});
    return {ok:true,action:"reversed",status:"approved",requestId,amount:applied,balanceAfter};
  }
  await eventRef.update({removalPointRequestStatus:status});
  return {ok:true,action:"none",status,requestId:originalId,amount:0};
}


async function readStudentRewardsData(classId="all"){
  const wanted=String(classId||"all").trim().toLowerCase();
  const rootSnap=await rtdb.ref(SR_ROOT).get();
  const root=rootSnap.val()||{};
  const students=root.students||{};
  const classes=root.classes||{};
  const rewards=root.rewards||{};

  function studentClassIds(studentId){
    const out=[];
    for(const [cid,c] of Object.entries(classes)){
      const members=c?.studentIds||c?.students||{};
      if((Array.isArray(members)&&members.includes(studentId)) || (members&&typeof members==='object'&&members[studentId])) out.push(cid);
    }
    return out;
  }
  function classMatches(studentId){
    if(!wanted||wanted==='all') return true;
    const ids=studentClassIds(studentId).map(x=>String(x).toLowerCase());
    return ids.includes(wanted) || ids.some(x=>x===`b3 ${wanted}`||x===`b3-${wanted}`||x.endsWith(wanted));
  }

  const result=[];
  for(const [studentId,s0] of Object.entries(students)){
    const s=s0||{};
    if(s.active===false || !classMatches(studentId)) continue;
    const events=[];

    for(const [cid,dates] of Object.entries(root.dailyAwards?.[studentId]||{})){
      for(const [date,a0] of Object.entries(dates||{})){
        const a=a0||{}, amount=Number(a.points||0); if(!amount) continue;
        const parts=a.byCategory&&typeof a.byCategory==='object'?Object.values(a.byCategory).filter(x=>x&&x.category&&Number(x.points)):[];
        if(parts.length&&parts.reduce((t,x)=>t+Number(x.points),0)===amount){
          for(const x of parts)events.push({id:`daily:${studentId}:${cid}:${date}:${String(x.category).replace(/[^A-Za-z0-9_-]+/g,'_')}`,source:'daily',category:x.category,rating:x.rating||null,amount:Number(x.points),reason:`Daily Points · ${x.category}`,classId:cid,date,createdAt:a.savedAt||null,status:'posted'});
        }else events.push({id:`daily:${studentId}:${cid}:${date}`,source:'daily',amount,reason:'Daily Points',classId:cid,date,createdAt:a.savedAt||null,status:'posted'});
      }
    }
    for(const [id,i0] of Object.entries(root.pointRequests||{})){
      const i=i0||{}; if(String(i.rewardStudentId||'')!==studentId) continue;
      const approved=String(i.status||'')==='approved';
      const amount=Number(approved?(i.actualAmount??i.amount??0):(i.amount??0));
      events.push({id:`request:${id}`,source:i.source||'activity',amount,reason:i.reason||i.source||'Activity points',classId:i.classId||null,perek:i.perek??null,posuk:i.posuk??null,eventId:i.eventId||null,createdAt:i.reviewedAt||i.createdAt||null,status:i.status||'pending',countsTowardBalance:approved,balanceAfter:approved?(i.balanceAfter??null):null});
    }
    for(const [id,i0] of Object.entries(root.pointAdjustments||{})){
      const i=i0||{}; if(String(i.studentId||'')!==studentId) continue;
      const amount=Number(i.amount||0); if(!amount) continue;
      events.push({id:`adjust:${id}`,source:'teacher-adjustment',amount,reason:i.reason||'Teacher adjustment',classId:i.classId||null,createdAt:i.createdAt||null,status:'posted',countsTowardBalance:true});
    }
    for(const [id,i0] of Object.entries(root.redemptionsByStudent?.[studentId]||{})){
      const i=i0||{}, cost=Number(i.cost||0); if(!cost) continue;
      const rewardName=rewards?.[i.rewardId]?.name||'Reward';
      events.push({id:`redeem:${id}`,source:'reward-store',amount:-cost,reason:`Reward requested — ${rewardName}`,rewardId:i.rewardId||null,createdAt:i.requestedAt||null,status:i.status||'requested',countsTowardBalance:!['declined','canceled'].includes(String(i.status||'').toLowerCase())});
      if(['declined','canceled'].includes(String(i.status||'').toLowerCase())) events.push({id:`redeem-return:${id}`,source:'reward-return',amount:cost,reason:String(i.status).toLowerCase()==='canceled'?`Request canceled — ${rewardName}`:`Points returned — ${rewardName}`,rewardId:i.rewardId||null,createdAt:i.reviewedAt||null,status:'posted',countsTowardBalance:true});
    }
    for(const [id,i0] of Object.entries(root.classRewardContributionsByStudent?.[studentId]||{})){
      const i=i0||{}, amount=Math.abs(Number(i.amount||0)); if(!amount) continue;
      events.push({id:`class-reward:${id}`,source:'class-reward',amount:-amount,reason:i.reason||'Class reward contribution',classId:i.classId||null,createdAt:i.createdAt||null,status:'posted',countsTowardBalance:true,balanceAfter:i.balanceAfter??null});
    }
    events.sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
    result.push({studentId,name:s.name||s.displayName||studentId,displayName:s.displayName||s.name||studentId,active:s.active!==false,classIds:studentClassIds(studentId),currentBalance:Number(s.rewardBalance||0),events});
  }
  result.sort((a,b)=>a.name.localeCompare(b.name));
  return {readOnly:true,classId:wanted,count:result.length,students:result};
}

exports.studentRewardsAutoAward = onRequest(
  { cors:true, region:"us-central1", memory:"256MiB" },
  async (req,res)=>{
    if(cors(req,res)) return;
    if(req.method!=="POST") return res.status(405).json({error:"Use POST"});
    try{
      if(req.query&&req.query.rashi==="submit")return await rashiStudentSubmit(req,res);
      const body=req.body&&typeof req.body==="object"&&!Buffer.isBuffer(req.body)?req.body:{};
      const action=String(body.action||"").trim();
      if(action==="submission-open-status")return await submissionOpenStatus(req,res,body);
      if(action==="rashi-student-status")return await rashiStudentStatus(req,res);
      if(action==="rashi-student-letters")return await rashiStudentLetters(req,res);
      if(action){
        if(action==="student-point-history" || action==="class-reward-status" || action==="contribute-class-reward"){
          const student=await requireStudent(req);
          if(!student.ok) return res.status(401).json({error:student.error});
          const preferredClassId=String(student.decoded?.studentRewardsClassId || student.decoded?.classId || "").trim();
          if(action==="student-point-history"){
            const history=await studentPointHistory(student.studentId);
            return res.status(200).json({ok:true,history});
          }
          if(action==="class-reward-status"){
            await repairClassRewardCharges(student.studentId);
            const status=await classRewardStatusForStudent(student.studentId,preferredClassId);
            return res.status(200).json({ok:true,...status});
          }
          await repairClassRewardCharges(student.studentId);
          const result=await contributeToClassReward(student.studentId,String(body.classRewardId||""),body.amount,preferredClassId,body.modeIds);
          if(!result.ok) return res.status(409).json({error:result.error});
          return res.status(200).json(result);
        }
        if(action==="chayus-report"||action==="chayus-status")return await chayusMeter(req,res,body,action);
        if(action==="chazara-live-start"||action==="chazara-live-report")return await chazaraLivePoints(req,res,body,action);
        if(action==="shorashim-words-report"||action==="shorashim-words-status")return await shorashimWordPoints(req,res,body,action);
        if(action==="posuk-submit"){
          const practice=await requirePracticeStudent(req,posukReviewCore.SOURCES.submit);
          if(!practice.ok)return res.status(practice.status||401).json({error:practice.error});
          const openSel=posukReviewCore.posukKeysForSelection(String(body.selectionKey||''));
          if(openSel&&!submissionOpenCore.isPosukOpen(await submissionOpenConfig(practice.classId),practice.studentId,openSel.keys)&&!(await posukReview.hasRedo({studentId:practice.studentId,keys:openSel.keys})))return res.status(403).json({error:SEND_CLOSED_MESSAGE,closed:true});
          const result=await posukReview.submit({studentId:practice.studentId,classId:practice.classId,
            selectionKey:String(body.selectionKey||''),attemptId:String(body.attemptId||''),
            hebrewText:String(body.hebrewText||''),sefer:String(body.sefer||'')});
          return res.status(200).json(result);
        }
        if(action==="posuk-student-delete"){
          // A student deletes their own recording, only while the teacher has not graded it (discard refuses otherwise).
          const practice=await requirePracticeStudent(req,posukReviewCore.SOURCES.submit);
          if(!practice.ok)return res.status(practice.status||401).json({error:practice.error});
          const result=await posukReview.discard({byStudent:true,studentId:practice.studentId,submissionId:String(body.submissionId||'')});
          return res.status(200).json(result);
        }
        const teacher=await requireTeacher(req);
        if(!teacher.ok) return res.status(401).json({error:teacher.error});
        if(action==="posuk-grade"){
          const result=await posukReview.grade({teacherEmail:teacher.email,scope:teacher.scope,
            studentId:String(body.studentId||''),submissionId:String(body.submissionId||''),
            points:body.points,gold:body.gold===true,mistakes:body.mistakes,redo:body.redo===true,redoNote:body.redoNote,noMark:body.noMark===true,comment:body.comment});
          return res.status(200).json(result);
        }
        // A comment on a recording that already has its grade: only the comment is saved.
        if(action==="posuk-comment"){
          return res.status(200).json(await posukReview.saveComment({scope:teacher.scope,
            studentId:String(body.studentId||''),submissionId:String(body.submissionId||''),comment:body.comment}));
        }
        if(action==="posuk-word-marks"){
          const result=await posukReview.saveWordMarks({teacherEmail:teacher.email,scope:teacher.scope,
            studentId:String(body.studentId||''),submissionId:String(body.submissionId||''),
            readWrong:body.readWrong,translationWrong:body.translationWrong});
          return res.status(200).json(result);
        }
        // Absent / Excused: a recording, a missed pasuk or a whole day is left out of the weekly Nigri mark (posuk-review-core).
        if(action==="posuk-excuse"){
          return res.status(200).json(await posukReview.excuse({teacherEmail:teacher.email,scope:teacher.scope,
            studentId:String(body.studentId||''),submissionId:String(body.submissionId||''),why:body.why}));
        }
        if(action==="posuk-excuse-missed"){
          return res.status(200).json(await posukReview.excuseMissed({teacherEmail:teacher.email,scope:teacher.scope,
            studentId:String(body.studentId||''),day:body.day,posukKey:body.posukKey,why:body.why}));
        }
        if(action==="posuk-excusals"){
          return res.status(200).json(await posukReview.listExcusals({scope:teacher.scope,studentIds:body.studentIds,from:body.from,to:body.to}));
        }
        // "Smaller parts": the stored breaks of one posuk, set by any active teacher who has Posuk Practice in the class.
        if(action==="posuk-smaller-parts"){
          return res.status(200).json(await posukReview.saveSmallerParts({teacherEmail:teacher.email,
            sefer:String(body.sefer||''),perek:body.perek,posuk:body.posuk,words:body.words,breaks:body.breaks}));
        }
        if(action==="posuk-delete"){
          const result=await posukReview.discard({teacherEmail:teacher.email,scope:teacher.scope,
            studentId:String(body.studentId||''),submissionId:String(body.submissionId||'')});
          return res.status(200).json(result);
        }
        await authorizeChazaraAction(teacher,body);
        if(action==="chazara-live-class-week"){
          // Read only: each student's Chazara cycle (size, place) and this week's live Chazara minutes and points.
          if(!teacher.scope||!teacher.scope.selected)return res.status(400).json({error:'Choose a class.'});
          const week=await chazaraLive.classWeek({get:async p=>(await rtdb.ref(p).get()).val(),students:teacher.scope.students,nowMs:Date.now()});
          return res.status(200).json({ok:true,classId:teacher.scope.selected,...week});
        }
        if(action==="chayus-class-history"){
          // Read only: each student's recorded Chayus Meter days (level, counted minutes, points) for the selected class.
          if(!teacher.scope||!teacher.scope.selected)return res.status(400).json({error:'Choose a class.'});
          const history=await chayusPoints.classHistory({get:async p=>(await rtdb.ref(p).get()).val(),students:teacher.scope.students,days:body.days,nowMs:Date.now()});
          return res.status(200).json({ok:true,classId:teacher.scope.selected,...history});
        }
        if(action==="read-rewards-data"){
          const data=await readStudentRewardsData(body.classId||"all");
          return res.status(200).json({ok:true,...data});
        }
        if(action==="rashi-week-grades"){
          // Read only: the teacher's graded Rashi readings (and how many still wait) in a time window, for the weekly Nigri marks.
          const from=Number(body.from),to=Number(body.to),ids=Array.isArray(body.studentIds)?body.studentIds.slice(0,80):[];
          if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>8*24*60*60*1000)return res.status(400).json({error:'Choose a one-week window.'});
          const out={};
          for(const id of ids){
            if(!teacherClassScope.validKey(id)||(teacher.scope&&!teacher.scope.students?.[id]))continue;
            const rows=(await rtdb.ref(`rashiLetters/recordings/${id}`).get()).val()||{};
            const graded=[];let pending=0;
            for(const [rowKey,record] of Object.entries(rows)){
              if(!record||(teacher.scope&&!teacherClassScope.recordAllowed(teacher.scope,id,record)))continue;
              if(record.status==='pending'&&Number(record.createdAt)>=from&&Number(record.createdAt)<to)pending++;
              else if(Number(record.gradedAt)>=from&&Number(record.gradedAt)<to){const m=rashiMarkOf(record);if(m)graded.push({...m,gradedAt:Number(record.gradedAt),sectionId:String(record.sectionId||rowKey),sectionLabel:rashiCore.sectionLabel(String(record.sectionId||rowKey)),requestId:String(record.requestId||'')});}
            }
            out[id]={graded,pending};
          }
          return res.status(200).json({ok:true,students:out});
        }
        if(action==="rashi-list-pending"){
          const listed=await rashiTeacherList(teacher);
          return res.status(200).json({ok:true,requests:listed.requests,recent:listed.recent});
        }
        if(action==="rashi-letter-marks")return res.status(200).json(await rashiLetterMarks(teacher,body));
        if(action==="rashi-delete")return res.status(200).json(await rashiDelete(teacher,body));
        if(action==="rashi-letter-stats")return res.status(200).json(await rashiLetterStats(teacher,body));
        if(action==="rashi-approve"||action==="rashi-reject"){
          const request=await rashiAuthorizeRequest(teacher,body.requestId);
          const isPassage=!!rashiCore.sectionText(request.sectionId);
          const grade=Number(body.grade),feedback=String(body.feedback||'').trim();
          if(isPassage&&action==="rashi-approve"&&(!Number.isInteger(grade)||grade<0||grade>100||body.grade==null||String(body.grade).trim()===''))
            return res.status(400).json({error:'Choose a reading grade from 0 to 100.'});
          if(feedback.length>500)return res.status(400).json({error:'Feedback must be 500 characters or shorter.'});
          const result=action==="rashi-approve"?await approvePendingRequest(String(body.requestId),teacher.email):await rejectPendingRequest(String(body.requestId),teacher.email);
          if(!result.ok)return res.status(409).json({error:result.error});
          // Add grade/feedback only to the matching submitted attempt after authorization.
          if(!result.alreadyHandled&&isPassage){
            await rashiRecordRef(request.practiceStudentId,request.sectionId).transaction(cur=>{
              if(!cur||cur.requestId!==body.requestId)return;
              return {...cur,...(action==="rashi-approve"?{grade}:{grade:null}),feedback,gradedBy:teacher.email,gradedAt:Date.now()};
            });
          }
          return res.status(200).json(result);
        }
        if(action==="list-chazara-pending"){
          const requests=await listPendingChazaraRequests(teacher.scope);
          return res.status(200).json({ok:true,requests});
        }
        if(action==="repair-shorashim-recording"){
          const studentId=String(body.studentId||"").trim(),eventId=String(body.eventId||"").trim();
          if(!studentId||!eventId)return res.status(400).json({error:"Missing recording details."});
          const eventSnap=await rtdb.ref(`posukPractice/shorashimLearning/recordingEvents/${studentId}/${eventId}`).get();
          if(!eventSnap.exists())return res.status(404).json({error:"Recording not found."});
          const event=eventSnap.val()||{};
          if(teacher.scope && !teacherClassScope.recordAllowed(teacher.scope,studentId,event))
            return res.status(403).json({error:"Recording belongs to another class."});
          const source=(event.noHints===true||event.mode==="no-hints")?"shorashim-no-hints":"shorashim-recording";
          const verified=await verifyShorashim(studentId,source,eventId);
          if(!verified.ok)return res.status(409).json({error:verified.error});
          const rewardStudentId=await resolveRewardStudentId(studentId);
          if(!rewardStudentId)return res.status(404).json({error:"Student Rewards profile not found."});
          const requestId=safeKey(`shorashim_${studentId}_${eventId}`);
          const result=await createPendingRequest({requestId,rewardStudentId,studentId,source,amount:POINTS[source],
            reason:source==="shorashim-no-hints"?"Shorashim No Hints recording":"Shorashim Chazara recording",
            record:{eventId,recordingDate:event.date||null}});
          await verified.eventRef.update({pointRequestId:requestId,pointRequestStatus:result.status});
          return res.status(200).json({ok:true,requestId,status:result.status});
        }
        if(action==="approve-point-request"){
          const result=await approvePendingRequest(String(body.requestId||""),teacher.email);
          if(!result.ok) return res.status(409).json({error:result.error});
          return res.status(200).json(result);
        }
        if(action==="reject-point-request"){
          const result=await rejectPendingRequest(String(body.requestId||""),teacher.email);
          if(!result.ok) return res.status(409).json({error:result.error});
          return res.status(200).json(result);
        }
        if(action==="teacher-add-chazara"){
          const result=await teacherAddChazara(body,teacher.email);
          if(!result.ok) return res.status(409).json({error:result.error,added:result.added||[],pointsAdded:result.totalPoints||0});
          return res.status(200).json(result);
        }
        if(action==="teacher-delete-chazara"){
          const result=await teacherDeleteChazara(body,teacher.email);
          if(!result.ok) return res.status(409).json({error:result.error});
          return res.status(200).json(result);
        }
        if(action==="teacher-reject-chazara-recording"){
          const result=await teacherRejectChazaraRecording(body,teacher.email);
          if(!result.ok) return res.status(409).json({error:result.error});
          return res.status(200).json(result);
        }
        if(action==="teacher-set-recording-full-review"){
          const result=await teacherSetRecordingFullReview(body,teacher.email);
          if(!result.ok) return res.status(409).json({error:result.error});
          return res.status(200).json(result);
        }
        return res.status(400).json({error:"Unknown teacher action."});
      }

      const source=String(body.source||"").trim();
      const practiceStudent=await requirePracticeStudent(req,source);
      if(!practiceStudent.ok)return res.status(practiceStudent.status||401).json({error:practiceStudent.error});
      const studentId=practiceStudent.studentId;
      if(body.studentId&&String(body.studentId)!==studentId)return res.status(403).json({error:'Student identity does not match the signed-in account.'});

      let approved=await rtdb.ref(`b3Games/students/${studentId}/profile`).get();
      if(!approved.exists())approved=await rtdb.ref(`posukPractice/allowedStudents/${studentId}`).get();
      if(approved.val()?.active===false)return res.status(403).json({error:"Student access is turned off."});
      if(!approved.exists()) return res.status(403).json({error:"Student is not approved for Posuk Practice."});

      if(source==="chazara-remove"){
        const result=await handleRemoval(studentId,String(body.eventId||""));
        if(!result.ok) return res.status(409).json({error:result.error});
        return res.status(200).json(result);
      }
      if(!POINTS[source]) return res.status(400).json({error:"Missing or invalid point-request information."});

      const rewardStudentId=await resolveRewardStudentId(studentId);
      if(!rewardStudentId) return res.status(404).json({error:"Could not match this student to Student Rewards."});
      const amount=POINTS[source];

      let requestId,record={},reason="",chazaraVerification=null,shorashimVerification=null;
      if(source === "reading100" || source === "translation100" || source === "understand100"){
        const awardPosukKey=String(body.awardPosukKey||"");
        const evidencePosukKey=String(body.evidencePosukKey||"");
        const verified=await verifyMilestone(studentId,source,awardPosukKey,evidencePosukKey);
        if(!verified.ok) return res.status(409).json({error:verified.error});
        const parsed=parsePracticeKey(awardPosukKey);
        requestId=safeKey(`milestone_${source}_${studentId}_${awardPosukKey}`);
        reason=reasonFor(source,parsed?.perek,parsed?.start);
        record={awardPosukKey,evidencePosukKey,verifiedScore:verified.score,perek:parsed?.perek||null,posuk:parsed?.start||null};
      }else if(isShorashimRequest({source})){
        const eventId=String(body.eventId||"");
        shorashimVerification=await verifyShorashim(studentId,source,eventId);
        if(!shorashimVerification.ok)return res.status(409).json({error:shorashimVerification.error});
        requestId=safeKey(`shorashim_${studentId}_${eventId}`);
        reason=source==="shorashim-no-hints"?"Shorashim No Hints recording":"Shorashim Chazara recording";
        record={eventId,recordingDate:shorashimVerification.event.date||null};
      }else{
        const eventId=String(body.eventId||"");
        chazaraVerification=await verifyChazara(studentId,source,eventId);
        if(!chazaraVerification.ok) return res.status(409).json({error:chazaraVerification.error});
        const e=chazaraVerification.event;

        requestId=safeKey(`chazara_${studentId}_${eventId}`);
        reason=reasonFor(source,e.perek,e.posuk);
        record={eventId,perek:e.perek||null,posuk:e.posuk||null,workspaceClassId:e.workspaceClassId||null,recorded:e.recorded===true,chazaraDay:chazaraCap.nyDay(Date.now())};
      }

      // Daily cap per posuk, enforced here so a second tab or a script cannot get around the page.
      let capGate=null;
      if(chazaraVerification){
        capGate=await chazaraCap.guard({store:chazaraCapStore,studentId,perek:record.perek,posuk:record.posuk,requestId,keyOf:safeKey});
        if(!capGate.ok){
          if(capGate.limit)await markChazaraEventOverLimit(chazaraVerification.eventRef);
          return res.status(capGate.code).json({error:capGate.error});
        }
      }
      let result;
      try{result=await createPendingRequest({requestId,rewardStudentId,studentId,source,amount,reason,record});}
      finally{if(capGate)await capGate.release();}
      // Posuk Practice 100% milestones are verified above from the student's
      // saved attempt, so they are paid immediately with no teacher approval.
      // approvePendingRequest is idempotent: a request that is already
      // approved (or was rejected earlier) is left exactly as it is.
      if(isMilestoneRequest({source})&&result.status==="pending"){
        const auto=await approveAutomaticMilestone(requestId);
        if(auto.ok&&auto.status==="approved")return res.status(200).json({ok:true,requested:result.created,awarded:!auto.alreadyHandled,status:"approved",requestId,amount:Number(auto.actualAmount??amount)});
      }
      if(shorashimVerification?.eventRef){
        await shorashimVerification.eventRef.update({pointRequestId:requestId,pointRequestStatus:result.status,pointRequestCreatedAt:Date.now()});
      }
      if(chazaraVerification?.eventRef){
        await chazaraVerification.eventRef.update({pointRequestId:requestId,pointRequestStatus:result.status,pointRequestCreatedAt:Date.now()});
      }
      return res.status(200).json({ok:true,requested:result.created,status:result.status,requestId,amount});
    }catch(err){
      console.error("studentRewardsAutoAward",err);
      return res.status(err.code||500).json({error:err.code?err.message:"Could not create the point request."});
    }
  }
);
