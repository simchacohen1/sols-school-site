'use strict';

const {readClassForStudent}=require('./student-practice-auth.cjs');
const WQT=require('./weekly-quiz-question-types.cjs');
const validKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const rootFor=classId=>['et','wt'].includes(classId)?'b3Quiz':`b3Quiz/classes/${classId}`;

// Quiz settings the teacher picks when giving the quiz (and can change while it is live).
// Missing settings mean today's behaviour: no changes, marks when the teacher reveals, everyone at his own speed, no timer.
function settingsOf(launch){
  const s=launch&&launch.settings&&typeof launch.settings==='object'?launch.settings:{};
  return {
    changeAnswers:['no','finish','lock'].includes(s.changeAnswers)?s.changeAnswers:'no',
    showCorrect:['now','end','reveal'].includes(s.showCorrect)?s.showCorrect:'reveal',
    pacing:s.pacing==='teacher'?'teacher':'self',
    timerSec:Math.max(0,Math.min(3600,Math.floor(Number(s.timerSec)||0)))
  };
}
const TIMER_GRACE_MS=2500;
// When this boy's clock for a question started: the teacher opening it (teacher-paced), or his own first look at it (self-paced).
function timerStart(launch,studentId,q){
  if(settingsOf(launch).pacing==='teacher'){
    const st=launch.questionStates?.[q]||launch.questionStates?.[String(q)]||{};
    return Number(st.openedAt)||null;
  }
  return Number(launch.timers?.[studentId]?.[q]??launch.timers?.[studentId]?.[String(q)])||null;
}
function timeIsUp(launch,studentId,q,now){
  const sec=settingsOf(launch).timerSec,start=timerStart(launch,studentId,q);
  return !!(sec&&start&&now>start+sec*1000+TIMER_GRACE_MS);
}

function safeMove(m){
  const q=Number(m?.q),n=Number(m?.n);
  return Number.isInteger(q)&&q>=0&&Number.isFinite(n)?{q,n}:null;
}

function safeLaunch(id,launch,studentId,{completed=false,now=Date.now()}={}){
  if(!launch||typeof launch!=='object')return null;
  const snapshot=launch.quizSnapshot||{};
  const questionStates={};
  for(const [index,state] of Object.entries(launch.questionStates||{}))questionStates[index]={open:state?.open===true,reveal:state?.reveal===true,openedAt:Number(state?.openedAt)||0};
  const settings=settingsOf(launch),seeKey=launch.showScore===true||(settings.showCorrect==='end'&&completed);
  const questions=Array.isArray(snapshot.questions)?snapshot.questions.map((question,index)=>{
    const state=launch.questionStates?.[index]||launch.questionStates?.[String(index)]||{};
    const safe=WQT.publicQuestion(question||{},{reveal:seeKey||state.reveal===true,seed:id});
    safe.skillType=String(question?.skillType||'');
    return safe;
  }):[];
  return {
    id,
    quizId:String(launch.quizId||''),
    classId:String(launch.classId||''),
    note:String(launch.note||''),
    deliveryType:String(launch.deliveryType||''),
    showScore:seeKey,
    settings,
    serverNow:now,
    myTimers:studentId&&launch.timers&&typeof launch.timers[studentId]==='object'?launch.timers[studentId]:{},
    createdAt:launch.createdAt||null,
    startedAt:launch.startedAt||null,
    endedAt:launch.endedAt||null,
    started:launch.started===true,
    mode:String(launch.mode||'paced'),
    strictLocks:launch.strictLocks===true,
    activeQuestion:Number(launch.activeQuestion)||0,
    questionStates,
    attemptGroupId:String(launch.attemptGroupId||''),
    attemptNumber:Number(launch.attemptNumber)||1,
    retakeOf:String(launch.retakeOf||''),
    // "Move everyone to question X" and "move just this student": a question number and a counter the page watches.
    moveTo:safeMove(launch.moveTo),
    myMove:studentId?safeMove(launch.studentMoves?.[studentId]):null,
    quizSnapshot:{title:String(snapshot.title||''),skillType:String(snapshot.skillType||''),questions}
  };
}

// A boy in two classes (B5 ET Morning and Afternoon, ET and WT) signs in to one of them, but the teacher may give a quiz to the OTHER.
// `requestedClassId` is the class the page says he is acting in (the quiz's class). It is honored only if he really is an active member of
// that class: every check below runs for THAT class exactly as if he had signed in to it, so a class he is not in is refused as before.
async function authorizeStudent({decoded,get,requestedClassId}){
  const studentId=String(decoded?.b3StudentId||''),tokenClassId=String(decoded?.b3ClassId||'');
  if(decoded?.b3StudentRole!=='student'||!validKey(studentId)||!validKey(tokenClassId))fail(401,'Student sign-in required.');
  const wanted=String(requestedClassId||'');
  const classId=wanted&&wanted!==tokenClassId&&validKey(wanted)?wanted:tokenClassId;
  const [profile,memberships,cls]=await Promise.all([
    get(`b3Games/students/${studentId}/profile`),
    get(`b3Games/students/${studentId}/memberships`),
    // Active flag, tool grants and this student's row only: the quiz page calls
    // this often, and the whole class record holds every member and gallery post.
    readClassForStudent(get,classId,studentId)
  ]);
  const member=cls?.members?.[studentId],rows=memberships||{};
  const enrolled=Object.values(rows).some(m=>m&&m.active!==false&&m.workspaceId==='b3-2026'&&m.classId===classId)
    ||(!Object.keys(rows).length&&profile?.classId===classId);
  if(!enrolled||profile?.active===false||!cls||cls.active===false||!member||member.active===false)
    fail(403,'Student access to this class is no longer active.');
  if(!['et','wt'].includes(classId)&&cls.toolGrants?.['weekly-quiz']!==true)
    fail(403,'Quiz Center is not available for this class.');
  if(cls.members?.[studentId]?.toolAccess?.['weekly-quiz']===false)
    fail(403,'Quiz Center is turned off for this student.');
  return {studentId,classId,name:String(profile.name||member.name||'Student'),root:rootFor(classId)};
}

// A teacher can revoke one student's unfinished assignment
// (launches/<id>/revokedStudents/<studentId>) without touching anyone's history.
function assignedTo(launch,studentId,classId,{allowRevoked=false}={}){
  return !!launch&&launch.classId===classId&&(!launch.targetStudents||launch.targetStudents[studentId]===true)
    &&(allowRevoked||!launch.revokedStudents?.[studentId]);
}

// Each student has his own queue of individual assignments
// (settings/studentAssignments/<studentId>/<launchId>), so several retakes or
// make-ups can be open at once. The single legacy pointers are still honored.
const ASSIGNMENT_LIMIT=40;
const PRESENCE_EVERY_MS=45000;
async function studentAssignments({student,get}){
  const [queue,personal,classPointer]=await Promise.all([
    get(`${student.root}/settings/studentAssignments/${student.studentId}`),
    get(`${student.root}/settings/studentActiveLaunch/${student.studentId}`),
    get(`${student.root}/settings/activeLaunchByClass/${student.classId}`)
  ]);
  const sources=new Map();
  Object.entries(queue&&typeof queue==='object'?queue:{})
    .filter(([id])=>validKey(id))
    .sort(([a,x],[b,y])=>(Number(y?.assignedAt)||0)-(Number(x?.assignedAt)||0))
    .slice(0,ASSIGNMENT_LIMIT)
    .forEach(([id])=>sources.set(id,'assigned'));
  if(validKey(personal)&&!sources.has(personal))sources.set(personal,'legacy');
  if(validKey(classPointer)&&!sources.has(classPointer))sources.set(classPointer,'class');
  const rows=await Promise.all([...sources].map(async([id,source])=>{
    const launch=await get(`${student.root}/launches/${id}`);
    if(!assignedTo(launch,student.studentId,student.classId))return null;
    const [completion,responses]=await Promise.all([
      get(`${student.root}/completions/${id}/${student.studentId}`),
      get(`${student.root}/responses/${id}/${student.studentId}`)
    ]);
    // A quiz the teacher ended is no longer outstanding unless he finished it.
    if(launch.endedAt&&!completion)return null;
    const answered=Object.values(responses||{}).filter(Boolean).length;
    return {
      id,source,
      launch:safeLaunch(id,{...launch,timers:{[student.studentId]:(queue&&queue[id]&&queue[id].timers)||{}}},student.studentId,{completed:!!completion}),
      completion:safeCompletion(launch,completion),
      answered,
      status:completion?'completed':(answered?'in-progress':'not-started')
    };
  }));
  return {assignments:rows.filter(Boolean)};
}

function safeResponses(launch,responses,{completed=false}={}){
  const settings=settingsOf(launch);
  const safe={};
  for(const [index,response] of Object.entries(responses||{})){
    if(!response||typeof response!=='object')continue;
    const questionIndex=Number(index),state=launch.questionStates?.[questionIndex]||launch.questionStates?.[String(questionIndex)]||{};
    const row={choiceIndex:Number(response.choiceIndex),submittedAt:response.submittedAt||null};
    if(response.type)row.type=String(response.type);
    if(response.answer&&typeof response.answer==='object')row.answer=response.answer;
    const seesMark=launch.showScore===true||state.reveal===true||settings.showCorrect==='now'||(settings.showCorrect==='end'&&completed);
    // A typed answer that marked itself looks like any other sent answer until marks may be seen, so a boy cannot
    // tell from "waiting" / "not waiting" that he found the answer key.
    if(response.pending===true||(response.autoMarked===true&&response.adjusted!==true&&!seesMark))row.pending=true;
    if(seesMark){row.correct=response.correct===true;if(response.points!=null)row.points=Number(response.points);}
    safe[index]=row;
  }
  return safe;
}

function safeCompletion(launch,completion){
  if(!completion)return null;
  return launch.showScore===true||(settingsOf(launch).showCorrect==='end')
    ?(({completedAt,correct,total,pct})=>({completedAt,correct,total,pct}))(completion)
    :{completedAt:completion.completedAt||null};
}

function completedRecord(launch,answers,now){
  const questions=Array.isArray(launch?.quizSnapshot?.questions)?launch.quizSnapshot.questions:[];
  let points=0,answered=0;
  for(let i=0;i<questions.length;i++){
    const response=answers?.[i]||answers?.[String(i)];
    if(!response)continue;
    answered++;
    points+=WQT.pointsOf(response);
  }
  const correct=Math.round(points*100)/100;
  return {completedAt:now,correct,total:questions.length,pct:questions.length?Math.round(points/questions.length*100):0,answered};
}

async function weeklyQuizStudentAction({decoded,get,set,tx,body={},now=Date.now()}){
  const student=await authorizeStudent({decoded,get,requestedClassId:body.classId});
  const action=String(body.action||''),launchId=String(body.launchId||'');
  if(action==='history'){
    const launches=await get(`${student.root}/launches`);
    const safeLaunches={},ownCompletions={};
    for(const [id,launch] of Object.entries(launches||{})){
      if(!assignedTo(launch,student.studentId,student.classId,{allowRevoked:true}))continue;
      const completion=await get(`${student.root}/completions/${id}/${student.studentId}`);
      if(!completion)continue;
      safeLaunches[id]=safeLaunch(id,launch,student.studentId,{completed:true,now});
      ownCompletions[id]=safeCompletion(launch,completion);
    }
    return {launches:safeLaunches,completions:ownCompletions};
  }
  if(action==='assignments')return studentAssignments({student,get});
  if(!validKey(launchId))fail(400,'Invalid quiz launch.');
  const rawLaunch=await get(`${student.root}/launches/${launchId}`);
  // Per-boy notes (last seen, self-paced timer starts) live in his own assignment entry, NOT in the launch: the teacher's page
  // re-downloads the whole launches tree whenever it changes, so a write per boy per minute there would be costly.
  const entryPath=`${student.root}/settings/studentAssignments/${student.studentId}/${launchId}`;
  const entry=rawLaunch?await get(entryPath):null;
  const launch=rawLaunch&&entry&&typeof entry==='object'?{...rawLaunch,timers:{[student.studentId]:entry.timers||{}}}:rawLaunch;
  // A finished quiz stays reviewable even if its assignment was later revoked.
  if(!assignedTo(launch,student.studentId,student.classId,{allowRevoked:action==='review'}))fail(403,'This quiz is not assigned to your class.');
  if(action==='launch'){
    const [responses,completion]=await Promise.all([
      get(`${student.root}/responses/${launchId}/${student.studentId}`),
      get(`${student.root}/completions/${launchId}/${student.studentId}`)
    ]);
    // "Who is in the quiz right now" for the teacher's live table: a small note, at most once a minute per boy.
    if(typeof set==='function'&&launch.started===true&&!launch.endedAt&&!completion&&entry&&typeof entry==='object'&&now-(Number(entry.lastSeen)||0)>PRESENCE_EVERY_MS){
      try{await set(`${entryPath}/lastSeen`,now);}catch(e){/* presence is a nicety; never block the quiz */}
    }
    return {launch:safeLaunch(launchId,launch,student.studentId,{completed:!!completion,now}),responses:safeResponses(launch,responses,{completed:!!completion}),completion:safeCompletion(launch,completion)};
  }
  if(action==='start'){
    // Self-paced timer: the boy's own clock for a question starts the first time he looks at it. Recorded once.
    if(launch.started!==true||launch.endedAt)fail(409,'This quiz is not open yet.');
    const qi=Number(body.questionIndex),total=Array.isArray(launch.quizSnapshot?.questions)?launch.quizSnapshot.questions.length:0;
    if(!Number.isInteger(qi)||qi<0||qi>=total)fail(400,'Choose a valid question.');
    if(!settingsOf(launch).timerSec||settingsOf(launch).pacing==='teacher')return {ok:true,startedAt:null};
    if(!entry||typeof entry!=='object')return {ok:true,startedAt:null};   // no assignment note to keep the clock in
    const path=`${entryPath}/timers/${qi}`;
    await tx(path,current=>current===null?now:undefined);
    const startedAt=Number(await get(path))||now;
    return {ok:true,startedAt};
  }
  if(action==='review'){
    const [completion,responses]=await Promise.all([
      get(`${student.root}/completions/${launchId}/${student.studentId}`),
      get(`${student.root}/responses/${launchId}/${student.studentId}`)
    ]);
    if(!completion)fail(403,'This quiz review is not available.');
    return {launch:safeLaunch(launchId,launch,student.studentId,{completed:true,now}),responses:safeResponses(launch,responses,{completed:true}),completion:safeCompletion(launch,completion)};
  }
  if(action==='answer'){
    if(launch.started!==true||launch.endedAt)fail(409,'This quiz is not open yet.');
    if(typeof body.questionIndex!=='number')fail(400,'Choose a valid answer.');
    const questionIndex=Number(body.questionIndex);
    const questions=Array.isArray(launch.quizSnapshot?.questions)?launch.quizSnapshot.questions:[];
    const question=questions[questionIndex];
    if(!Number.isInteger(questionIndex)||questionIndex<0||!question)fail(400,'Choose a valid answer.');
    const qType=WQT.typeOf(question);
    const payload=qType==='mc'||qType==='truefalse'?{choiceIndex:body.choiceIndex}:(body.answer&&typeof body.answer==='object'?body.answer:{});
    const graded=WQT.grade(question,payload,{seed:launchId});
    if(!graded.valid)fail(400,graded.error||'Choose a valid answer.');
    const state=launch.questionStates?.[questionIndex]||launch.questionStates?.[String(questionIndex)]||{};
    const mode=String(launch.mode||'paced');
    const canAnswer=mode==='test'||state.open===true||(launch.strictLocks!==true&&questionIndex<Number(launch.activeQuestion||0));
    if(!canAnswer)fail(409,'This question is not open yet.');
    if(timeIsUp(launch,student.studentId,questionIndex,now))fail(409,'Time is up for this question.');
    const finished=await get(`${student.root}/completions/${launchId}/${student.studentId}`);
    if(finished)fail(409,'This quiz has already been completed.');
    const answer={type:qType,answer:graded.answer,choiceIndex:graded.answer.choiceIndex!==undefined?graded.answer.choiceIndex:-1,originalCorrect:graded.correct,originalPoints:graded.points,correct:graded.correct,points:graded.points,adjusted:false,name:student.name,submittedAt:now};
    // A typed (free text) answer waits for the teacher: it counts 0 until marked, and the teacher's mark clears this flag.
    if(graded.pending===true)answer.pending=true;
    // The same as the answer key: it marked itself correct.
    if(graded.autoMarked===true)answer.autoMarked=true;
    const mayChange=settingsOf(launch).changeAnswers!=='no';
    let changed=false;
    // Self-paced timer: the first answer also starts his clock if he never looked first.
    if(entry&&typeof entry==='object'&&settingsOf(launch).timerSec&&settingsOf(launch).pacing!=='teacher'&&!timerStart(launch,student.studentId,questionIndex)){
      await tx(`${entryPath}/timers/${questionIndex}`,current=>current===null?now:undefined);
    }
    const result=await tx(`${student.root}/responses/${launchId}/${student.studentId}/${questionIndex}`,current=>{
      if(current===null)return answer;
      // A boy may change an answer only when the teacher allowed it, and never one the teacher has already adjusted.
      if(mayChange&&current&&current.adjusted!==true){changed=true;return {...answer,firstSubmittedAt:current.firstSubmittedAt||current.submittedAt||now,changes:(Number(current.changes)||0)+1};}
      return undefined;
    });
    if(!result?.committed)fail(409,mayChange?'This answer cannot be changed.':'An answer is already saved for this question.');
    return {ok:true,changed};
  }
  if(action==='complete'){
    const answers=await get(`${student.root}/responses/${launchId}/${student.studentId}`)||{};
    const questions=Array.isArray(launch.quizSnapshot?.questions)?launch.quizSnapshot.questions:[];
    // A question whose timer ran out counts as missed, so a boy is never stuck on it.
    if(!questions.length||questions.some((_,index)=>!answers[index]&&!answers[String(index)]&&!timeIsUp(launch,student.studentId,index,now)))fail(409,'Answer every question before finishing.');
    const result=completedRecord(launch,answers,now);
    const transaction=await tx(`${student.root}/completions/${launchId}/${student.studentId}`,current=>current===null?result:undefined);
    if(!transaction?.committed){
      const existing=await get(`${student.root}/completions/${launchId}/${student.studentId}`)||{};
      const completion=safeCompletion(launch,existing);
      return {ok:true,completion,alreadyCompleted:true};
    }
    return {ok:true,completion:launch.showScore===true||settingsOf(launch).showCorrect==='end'?result:{completedAt:result.completedAt}};
  }
  fail(400,'Unknown Quiz Center action.');
}

module.exports={weeklyQuizStudentAction,settingsOf,timeIsUp,assignedTo,safeLaunch,safeResponses,safeCompletion,authorizeStudent,completedRecord,rootFor};
