'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const labs=require('./teacher-labs-core.cjs');
if(!admin.apps.length)admin.initializeApp();
// Teacher Labs (see teacher-labs-core.cjs). The tools are served by classActivityServe (class-activities.js), which sends lb_ ids
// to teacher-labs-core.serve. This function is the site's pages calling in (signed in).
const BUCKET='b3-games.firebasestorage.app';
const HOST='https://apps.sols.tools';
const SITE_ORIGINS=['https://sols.tools','https://www.sols.tools','https://simchacohen1.github.io'];

const store=()=>{
  const db=admin.database();
  return{
    get:async path=>(await db.ref(path).get()).val(),
    set:(path,value)=>db.ref(path).set(value),
    update:updates=>db.ref().update(updates),
    remove:path=>db.ref(path).remove(),
    // Remove a value and return what was there (only one caller can get it): used to make a link work once.
    take:async path=>{let seen=null;const r=await db.ref(path).transaction(cur=>{seen=cur;return null});return r.committed?seen:null},
    // Change a value atomically: fn(current) returns the new value, or undefined to leave it. -> {committed, value}
    transaction:async(path,fn)=>{const r=await db.ref(path).transaction(fn);return{committed:r.committed,value:r.snapshot.val()}},
    oldKeys:async(path,cutoff,limit)=>{const snap=await db.ref(path).orderByKey().endAt(cutoff+'').limitToFirst(limit).get();return Object.keys(snap.val()||{})}
  };
};

exports.teacherLabs=onRequest({region:'us-central1',cors:SITE_ORIGINS,maxInstances:10,memory:'512MiB',timeoutSeconds:120},async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    if(!token)return res.status(401).json({error:'Sign-in required.'});
    let identity;
    try{identity=await admin.auth().verifyIdToken(token,true)}catch(_){return res.status(401).json({error:'Sign in again, then try again.'})}
    const result=await labs.handle({body:req.body,identity,store:store(),bucket:admin.storage().bucket(BUCKET),ownerEmail:'',stagingPassword:false,host:HOST,
      log:entry=>console.info('teacherLabs',JSON.stringify(entry))});
    return res.status(200).json(result);
  }catch(error){
    const code=Number.isInteger(error.code)&&error.code>=400&&error.code<600?error.code:500;
    if(code===500)console.error('teacherLabs',error);
    return res.status(code).json({error:code===500?'Lab tools could not be opened.':error.message});
  }
});
