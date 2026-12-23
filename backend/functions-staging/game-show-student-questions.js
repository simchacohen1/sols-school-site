'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const {corsForProductionOrigins}=require('./staging-cors.cjs');
const {safeQuestion,isActiveStudentAccess,openByOneLock,canAcceptStudentBuzz,BUZZ_WINDOW_MS,recordBuzz,settleBuzz,answerChoice,chooseHelper}=require('./game-show-student-questions-core.cjs');
if(!admin.apps.length)admin.initializeApp();
const WORKSPACE='b3-2026';
const store={get:async path=>(await admin.database().ref(path).get()).val()};
// The older class switch first (no extra reads); without it, the one lock is asked.
const mayPlay=async(identity,cls,membership)=>isActiveStudentAccess(identity,cls,membership)
  ||isActiveStudentAccess(identity,cls,membership,await openByOneLock(store,{workspaceId:WORKSPACE,classId:String(identity.b3ClassId),studentId:String(identity.b3StudentId)}));
exports.safeQuestion=safeQuestion;
exports.isActiveStudentAccess=isActiveStudentAccess;
exports.canAcceptStudentBuzz=canAcceptStudentBuzz;

exports.gameShowStudentQuestions=onRequest({region:'us-central1',cors:corsForProductionOrigins(['https://simchacohen1.github.io','https://sols.tools','https://www.sols.tools']),maxInstances:20,memory:'256MiB'},async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'Use GET.'});
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    if(!token)return res.status(401).json({error:'Student sign-in required.'});
    const identity=await admin.auth().verifyIdToken(token,true),sid=String(identity.b3StudentId||''),classId=String(identity.b3ClassId||'');
    if(identity.b3StudentRole!=='student'||!sid||!classId)return res.status(403).json({error:'Student sign-in required.'});
    const rtdb=admin.database(),membership=await rtdb.ref(`b3Games/workspaces/b3-2026/classes/${classId}/members/${sid}`).get(),cls=await rtdb.ref(`b3Games/workspaces/b3-2026/classes/${classId}`).get();
    if(!await mayPlay(identity,cls,membership))return res.status(403).json({error:'Active Game Show class membership required.'});
    // Add this student to the teacher's contestant list (score 0) as soon as
    // he opens the student page. An existing score is never changed.
    const playerName=String(identity.b3StudentName||'').replace(/[.#$\[\]]/g,'_').slice(0,80);
    if(playerName){
      try{await rtdb.ref(`questionSets/classes/${classId}/live/scores/${playerName}`).transaction(v=>(v===null||v===undefined)?0:v);}
      catch(joinError){console.warn('gameShowStudentQuestions join',joinError);}
    }
    const snap=await rtdb.ref(`questionSets/classes/${classId}/set`).get(),set=snap.val();
    if(!set)return res.status(200).json({title:'Game Show',questions:[]});
    let questions=Array.isArray(set.questions)?set.questions:[];
    if(!questions.length&&Array.isArray(set.posukData))questions=set.posukData.flatMap(p=>(p.questions||[]).map(q=>({q:(q.heb?q.heb+'\n':'')+(q.en||''),ans:q.ans||''})));
    return res.status(200).json({title:String(set.title||'Game Show'),questions:questions.map(safeQuestion).filter(Boolean)});
  }catch(error){
    const code=Number.isInteger(error.code)&&error.code>=400&&error.code<600?error.code:500;
    if(code===500)console.error('gameShowStudentQuestions',error);
    return res.status(code).json({error:code===500?'Questions could not be loaded.':error.message});
  }
});

exports.gameShowStudentAction=onRequest({region:'us-central1',cors:corsForProductionOrigins(['https://simchacohen1.github.io','https://sols.tools','https://www.sols.tools']),maxInstances:30,memory:'256MiB'},async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    if(!token)return res.status(401).json({error:'Student sign-in required.'});
    const identity=await admin.auth().verifyIdToken(token,true),sid=String(identity.b3StudentId||''),classId=String(identity.b3ClassId||''),name=String(identity.b3StudentName||'').replace(/[.#$\[\]]/g,'_').slice(0,80);
    if(identity.b3StudentRole!=='student'||!sid||!classId||!name)return res.status(403).json({error:'Student sign-in required.'});
    const rtdb=admin.database(),base=`b3Games/workspaces/b3-2026/classes/${classId}`,cls=await rtdb.ref(base).get(),membership=await rtdb.ref(`${base}/members/${sid}`).get();
    if(!await mayPlay(identity,cls,membership))return res.status(403).json({error:'Active Game Show class membership required.'});
    const action=req.body?.action;
    if(action==='answer'||action==='helper'){
      const live=rtdb.ref(`questionSets/classes/${classId}/live`);
      let correctIndex=null;
      if(action==='answer'){
        // The answer key is read here and never sent to a boy's page.
        const qIndex=Number(req.body.qIndex);
        const q=Number.isInteger(qIndex)&&qIndex>=0?(await rtdb.ref(`questionSets/classes/${classId}/set/questions/${qIndex}`).get()).val():null;
        const count=Array.isArray(q?.choices)?q.choices.length:0;
        if(!Number.isInteger(req.body.choice)||req.body.choice<0||req.body.choice>=count)return res.status(400).json({error:'Unknown answer choice.'});
        if(!Number.isInteger(q.correctIndex))return res.status(409).json({error:'This question has no correct choice marked. Ask your teacher.'});
        correctIndex=q.correctIndex;
      }
      let done=false;
      const saved=await live.transaction(current=>{
        done=false;
        if(current===null)return null; // let Firebase fetch the real game and run this again
        const next=action==='answer'?answerChoice(current,name,req.body,correctIndex,Date.now()):chooseHelper(current,name,req.body);
        if(!next)return;
        done=true;return next;
      },undefined,false);
      if(saved.committed&&done)return res.status(200).json({ok:true});
      return res.status(409).json({error:action==='answer'?'It is not your turn to answer.':'That teammate cannot help now.'});
    }
    if(action!=='buzz')return res.status(400).json({error:'Unknown Game Show action.'});
    const game=rtdb.ref(`questionSets/classes/${classId}/live`),now=Date.now();let accepted=false;
    const result=await game.transaction(current=>{
      accepted=false;
      // The first pass can run before the real game data has loaded
      // (current is null). Return null so Firebase fetches the real value
      // and runs this again, instead of rejecting the buzz.
      if(current===null)return null;
      // recordBuzz enforces the display/timing locks, the team turn and the
      // claimed press time on the trusted writer.
      const next=recordBuzz(current,name,req.body.pressedAt,now);
      if(!next)return;
      accepted=true;return next;
    },undefined,false);
    if(!result.committed||!accepted)return res.status(409).json({error:'That round is no longer open for your buzz.'});
    const opened=result.snapshot.child('buzzWindow/openedAt').val();
    if(opened===null)return res.status(200).json({ok:true}); // pool mode: the teacher's screen picks
    // Give slower connections a moment to arrive, then the earliest press wins.
    // Every accepted request tries to settle; the first one does it.
    await new Promise(done=>setTimeout(done,Math.max(0,Math.min(BUZZ_WINDOW_MS,opened+BUZZ_WINDOW_MS-Date.now()))));
    const settled=await game.transaction(current=>current===null?null:settleBuzz(current),undefined,false);
    return res.status(200).json({ok:true,won:settled.snapshot.child('buzzedBy').val()===name});
  }catch(error){
    const code=Number.isInteger(error.code)&&error.code>=400&&error.code<600?error.code:500;
    if(code===500)console.error('gameShowStudentAction',error);
    return res.status(code).json({error:code===500?'Game Show could not save that. Please try again.':error.message});
  }
});