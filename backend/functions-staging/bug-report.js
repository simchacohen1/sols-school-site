'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const core=require('./bug-report-core.cjs');
const ideas=require('./student-ideas-core.cjs'); // "Suggest an idea": the same sign-in check and saving, its own private place (b3StudentIdeas/)
if(!admin.apps.length)admin.initializeApp();
// STAGING COPY of backend/functions/bug-report.js (fun-torah-tools-staging only).
// Differences: the staging owner, and only the staging site and its preview addresses may call it.
// The checks are in the shared core file.
require('./firebase-resource-targets.cjs').assertNoProductionFirebaseTarget(admin.apps[0]);
const STAGING_ORIGINS=['https://fun-torah-tools-staging.web.app',/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/];
const OWNER_EMAIL='owner@funtorahtools-staging.test';

function makeStore(){
  const db=admin.database();
  return{
    get:async path=>(await db.ref(path).get()).val(),
    set:async(path,value)=>{await db.ref(path).set(value)},
    update:async(path,value)=>{await db.ref(path).update(value)},
    lastChildren:async(path,n)=>(await db.ref(path).orderByKey().limitToLast(n).get()).val(),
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

exports.bugReport=onRequest({region:'us-central1',cors:STAGING_ORIGINS,maxInstances:10,memory:'256MiB'},async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
  const isIdea=String(req.body&&req.body.action||'').startsWith('idea-');
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    let identity=null;
    if(token){
      try{identity=await admin.auth().verifyIdToken(token,true)}catch(_){return res.status(401).json({error:'Sign in again, then try again.'})}
    }
    const result=await (isIdea?ideas:core).handle({
      body:req.body,identity,store:makeStore(),ownerEmail:OWNER_EMAIL,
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
