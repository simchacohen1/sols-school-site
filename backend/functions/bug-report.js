'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const core=require('./bug-report-core.cjs');
const ideas=require('./student-ideas-core.cjs'); // "Suggest an idea": the same sign-in check and saving, its own private place (b3StudentIdeas/)
if(!admin.apps.length)admin.initializeApp();
// HIGH RISK (student data: screenshots and who was signed in; all private). The "Report a bug" button on every page
// sends its report here. Saved under b3BugReports/ by this server code only; the database rules are NOT changed (the
// root rule keeps browsers out). Students' reports go to their teacher first; the owner sees everything.
// The owner reads the inbox as a site admin (b3Games/admins/{uid}/active), like the other teacher functions.
// See bug-report-core.cjs for every check.

function makeStore(){
  const db=admin.database();
  return{
    get:async path=>(await db.ref(path).get()).val(),
    set:async(path,value)=>{await db.ref(path).set(value)},
    update:async(path,value)=>{await db.ref(path).update(value)},
    lastChildren:async(path,n)=>(await db.ref(path).orderByKey().limitToLast(n).get()).val(),
    // Counts one more use in this bucket; false when the bucket already holds `cap` uses.
    increment:async(path,cap)=>{
      const result=await db.ref(path).transaction(current=>(Number(current)||0)>=cap?undefined:(Number(current)||0)+1);
      return result.committed;
    },
    // One report per person every `gapMs`: stores `nowMs` and returns true, or false when the last one is too recent.
    claimGap:async(path,nowMs,gapMs)=>{
      const result=await db.ref(path).transaction(current=>{const last=Number(current)||0;return last&&nowMs-last<gapMs&&nowMs>=last?undefined:nowMs});
      return result.committed;
    }
  };
}

exports.bugReport=onRequest({region:'us-central1',cors:['https://sols.tools','https://www.sols.tools','https://simchacohen1.github.io'],maxInstances:10,memory:'256MiB'},async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
  const isIdea=String(req.body&&req.body.action||'').startsWith('idea-');
  try{
    // Signed out is allowed only for sending a report (a boy who cannot sign in can still say so).
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    let identity=null;
    if(token){
      try{identity=await admin.auth().verifyIdToken(token,true)}catch(_){return res.status(401).json({error:'Sign in again, then try again.'})}
    }
    const result=await (isIdea?ideas:core).handle({
      body:req.body,identity,store:makeStore(),ownerEmail:'',
      newId:()=>admin.database().ref().push().key,
      log:entry=>console.info('bugReport',JSON.stringify(entry))
    });
    return res.status(200).json(result);
  }catch(error){
    const code=Number.isInteger(error.code)&&error.code>=400&&error.code<600?error.code:500;
    if(code===500)console.error('bugReport',error);
    return res.status(code).json({error:code===500?(isIdea?'The idea could not be saved.':'The report could not be saved.'):error.message,...(error.already?{already:true}:{})});
  }
});
