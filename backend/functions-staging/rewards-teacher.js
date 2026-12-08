'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const {rewardsTeacher}=require('./rewards-teacher-core.cjs');
if(!admin.apps.length)admin.initializeApp();
// STAGING COPY of backend/functions/rewards-teacher.js (fun-torah-tools-staging only). The only differences: it refuses to run
// against a production Firebase project, and only the staging site and its preview addresses may call it. Every check
// (verified Google teacher, own classes, Undo) is in the shared core file, which is byte-identical to the live one.
require('./firebase-resource-targets.cjs').assertNoProductionFirebaseTarget(admin.apps[0]);
const STAGING_ORIGINS=['https://fun-torah-tools-staging.web.app',/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/];
exports.studentRewardsTeacher=onRequest({region:'us-central1',cors:STAGING_ORIGINS,maxInstances:10,timeoutSeconds:60,memory:'512MiB'},async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
 if(Buffer.byteLength(JSON.stringify(req.body||{}))>200000)return res.status(413).json({error:'Request too large.'});
 try{
  const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
  if(!token)return res.status(401).json({error:'Teacher sign-in required.'});
  // A missing, malformed, expired or revoked token is the caller's problem (401), not a server fault (500).
  let identity;
  try{identity=await admin.auth().verifyIdToken(token,true)}catch(_){return res.status(401).json({error:'Sign in again, then try again.'})}
  const db=admin.database();
  const store={
   get:async path=>(await db.ref(path).once('value')).val(),
   update:updates=>db.ref().update(updates),
   tx:(path,fn)=>db.ref(path).transaction(fn)
  };
  res.json(await rewardsTeacher(store,identity,req.body||{}));
 }catch(error){
  const code=Number.isInteger(error.code)?error.code:500;
  if(code===500)console.error('studentRewardsTeacher',error);
  res.status(code).json({error:code===500?'Student Rewards could not complete that. Try again.':error.message});
 }
});
