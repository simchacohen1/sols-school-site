'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const core=require('./class-activities-core.cjs');
const labs=require('./teacher-labs-core.cjs');
const {adminShallowKeys}=require('./student-directory.cjs');
if(!admin.apps.length)admin.initializeApp();
// STAGING COPY of backend/functions/class-activities.js (fun-torah-tools-staging only).
// Differences: the staging bucket, owner and add-ons address, approved staging test accounts may use a password, only the staging
// site and its preview addresses may call it, and any staging Hosting address may frame the add-ons page (previews have changing names).
require('./firebase-resource-targets.cjs').assertNoProductionFirebaseTarget(admin.apps[0]);
// Class Activities (see class-activities-core.cjs). Two functions:
//   classActivities     – the site's pages call it (signed in): list, open, upload, update, delete.
//   classActivityServe  – the separate add-ons address (Hosting rewrite /a/**) calls it to serve a page.
const BUCKET='fun-torah-tools-staging.firebasestorage.app';
const HOST='https://fun-torah-tools-staging-apps.web.app';
const SITE_ORIGINS=['https://fun-torah-tools-staging.web.app',/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/];
const FRAME_ANCESTORS=['https://*.web.app'];

// What the sign-in service knows about one address (only for giving the mivtza report to a coordinator). null = no such account.
const findAccount=async email=>{
  try{const u=await admin.auth().getUserByEmail(email);return{uid:u.uid,email:u.email,verified:u.emailVerified===true,disabled:u.disabled===true,google:u.providerData.some(p=>p.providerId==='google.com'),claims:u.customClaims||{}}}
  catch(e){if(e&&e.code==='auth/user-not-found')return null;throw e}
};
// The mivtza's approved totals, kept for a minute in this copy of the function, so a class looking together reads them once.
const cache=new Map();

const store=()=>{
  const db=admin.database();
  return{
    get:async path=>(await db.ref(path).get()).val(),
    set:(path,value)=>db.ref(path).set(value),
    update:updates=>db.ref().update(updates),
    remove:path=>db.ref(path).remove(),
    // Only the ids at a path, without reading what is under them (a class record can be big).
    keys:async path=>{const ids=await adminShallowKeys(path);if(!Array.isArray(ids))throw new Error('The class list could not be read.');return ids},
    transaction:(path,fn)=>db.ref(path).transaction(fn),
    // Remove a value and return what was there (only one caller can get it): used to make a link work once.
    take:async path=>{let seen=null;const r=await db.ref(path).transaction(cur=>{seen=cur;return null});return r.committed?seen:null},
    oldKeys:async(path,cutoff,limit)=>{const snap=await db.ref(path).orderByKey().endAt(cutoff+'').limitToFirst(limit).get();return Object.keys(snap.val()||{})}
  };
};

exports.classActivities=onRequest({region:'us-central1',cors:SITE_ORIGINS,maxInstances:10,memory:'1GiB',timeoutSeconds:120},async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    if(!token)return res.status(401).json({error:'Sign-in required.'});
    let identity;
    try{identity=await admin.auth().verifyIdToken(token,true)}catch(_){return res.status(401).json({error:'Sign in again, then try again.'})}
    const result=await core.handle({body:req.body,identity,store:store(),bucket:admin.storage().bucket(BUCKET),ownerEmail:'owner@funtorahtools-staging.test',stagingPassword:true,host:HOST,cache,findAccount,
      log:entry=>console.info('classActivities',JSON.stringify(entry))});
    return res.status(200).json(result);
  }catch(error){
    const code=Number.isInteger(error.code)&&error.code>=400&&error.code<600?error.code:500;
    if(code===500)console.error('classActivities',error);
    return res.status(code).json({error:code===500?'Class Activities could not be opened.':error.message,...(typeof error.reason==='string'?{reason:error.reason}:{})});
  }
});

exports.classActivityServe=onRequest({region:'us-central1',maxInstances:20,memory:'512MiB',timeoutSeconds:30},async(req,res)=>{
  const headers=core.pageHeaders(FRAME_ANCESTORS);
  try{
    if(req.method!=='GET'&&req.method!=='HEAD')return res.status(405).end();
    // Teacher Labs tools (lb_...) are served here too, by their own checks (teacher-labs-core.cjs), with the same strict headers.
    const match=/^\/a\/(ad_[a-z0-9]{8,40}|lb_[a-z0-9]{16})\/?$/.exec(req.path||'');
    const serveOne=match&&match[1].startsWith('lb_')?labs.serve:core.serve;
    const result=match?await serveOne({id:match[1],token:String(req.query?.t||''),store:store(),bucket:admin.storage().bucket(BUCKET),fetchDest:String(req.headers['sec-fetch-dest']||'')}):{status:404};
    for(const [k,v] of Object.entries(headers))res.set(k,v);
    if(result.status!==200){res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><title>Not available</title><body style="font:18px system-ui;padding:2em">This activity is not available. Go back and open it again.</body>');return}
    return res.status(200).send(result.html);
  }catch(error){
    console.error('classActivityServe',error);
    for(const [k,v] of Object.entries(headers))res.set(k,v);
    return res.status(500).type('html').send('<!doctype html><meta charset="utf-8"><title>Not available</title><body style="font:18px system-ui;padding:2em">This activity could not load. Please try again.</body>');
  }
});
