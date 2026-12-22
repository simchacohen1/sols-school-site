'use strict';
// STAGING copy. Sign-in relay for boys whose home internet filter blocks Google's sign-in addresses. See signin-relay-core.cjs.
const {onRequest}=require('firebase-functions/v2/https');
const {relay,makeKeyChecker}=require('./signin-relay-core.cjs');

const {isStagingOrigin,STAGING_ORIGIN,PREVIEW_ORIGIN}=require('./staging-cors.cjs');
const ORIGINS=[STAGING_ORIGIN,PREVIEW_ORIGIN];
const projectId=process.env.GCLOUD_PROJECT||(()=>{try{return JSON.parse(process.env.FIREBASE_CONFIG||'{}').projectId||'';}catch(e){return '';}})();
// Google names the project by its number when checking a key (the site's messagingSenderId).
const PROJECT_NUMBER='644865469135';
const keyIsOurs=makeKeyChecker({fetchImpl:(...a)=>fetch(...a),projectIds:[PROJECT_NUMBER,projectId]});

exports.funTorahSignInRelay=onRequest({region:'us-central1',cors:ORIGINS,maxInstances:20,memory:'256MiB',cpu:1,concurrency:40,timeoutSeconds:30},async(req,res)=>{
 res.set('Cache-Control','no-store');
 try{
  const out=await relay({method:req.method,path:req.path,query:req.query,headers:req.headers,rawBody:req.rawBody},{
   fetchImpl:(...a)=>fetch(...a),keyIsOurs,isAllowedOrigin:isStagingOrigin,
   log:entry=>console.info('signInRelay',JSON.stringify(entry))
  });
  res.status(out.status).type(out.contentType).send(out.body);
 }catch(e){
  console.error('signInRelay failed',e&&e.message);
  res.status(500).json({error:{code:500,message:'RELAY_FAILED'}});
 }
});
