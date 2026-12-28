'use strict';
// STAGING COPY of backend/functions/yiddish.js: the same service (yiddish-service/ is byte for byte the live one), but only staging
// addresses may call it, it refuses live targets, and the fictional staging owner stands in for the owner. Test: tests/yiddish-staging-function.test.cjs.
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
if(!admin.apps.length)admin.initializeApp();
const {STAGING_PROJECT,assertNoProductionFirebaseTarget}=require('./firebase-resource-targets.cjs');
assertNoProductionFirebaseTarget(admin.apps[0]);
const {STAGING_ORIGIN,PREVIEW_ORIGIN}=require('./staging-cors.cjs');
const db=admin.database();
const {makeService}=require('./yiddish-service/core.cjs');
const STAGING_OWNER='owner@funtorahtools-staging.test',SERVICE_OWNER='simcha5770@gmail.com';
const store={get:async p=>(await db.ref(p).once('value')).val(),set:(p,v)=>db.ref(p).set(v),
 // As on live: read first, so the function is not run against an empty local copy of a record that exists.
 tx:async(p,f)=>{const ref=db.ref(p),snap=await ref.once('value');return snap.val()===null?ref.transaction(f):ref.transaction(cur=>cur===null?cur:f(cur))}};
// The service knows the owner by the live address. Here only the fictional staging owner is the owner; the live address is nobody.
async function verifyTeacher(token){
 const t=await admin.auth().verifyIdToken(token,true),email=String(t.email||'').toLowerCase();
 return {...t,email:email===STAGING_OWNER?SERVICE_OWNER:email===SERVICE_OWNER?'':t.email};
}
const service=makeService(store,verifyTeacher);
// Staging also had an older yiddishApi (28 Oct 2026, before Story 2). The staging test looks for this version before it trusts the answers.
const VERSION='story2-teacher-only';
exports.yiddishApi=onRequest({region:'us-central1',cors:[STAGING_ORIGIN,PREVIEW_ORIGIN],maxInstances:2},async(req,res)=>{
 res.set('Cache-Control','no-store');res.set('X-Staging-Version',VERSION);
 if(process.env.GCLOUD_PROJECT!==STAGING_PROJECT)return res.status(403).json({error:'Staging only.'});
 if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
 if(Buffer.byteLength(JSON.stringify(req.body||{}))>30000)return res.status(413).json({error:'Request too large.'});
 try{res.json(await service(req.body,req.ip))}
 catch(e){const known=Number.isInteger(e.code);if(!known)console.error('yiddishApi',e.message);res.status(known?e.code:500).json({error:known?e.message:'Could not save right now. Please try again.',...(known&&e.details?{details:e.details}:{})})}
});
