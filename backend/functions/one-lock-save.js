'use strict';
// One lock: the teacher's settings page (one-lock.html) saves here. NOT IN USE YET: nothing obeys what it saves.
// The checks are in one-lock-save-core.cjs.
const {onRequest}=require('firebase-functions/v2/https');
const admin=require('firebase-admin');
const {saveOneLock}=require('./one-lock-save-core.cjs');
const {statusOf}=require('./one-lock-status-core.cjs');
const ORIGINS=['https://simchacohen1.github.io','https://sols.tools','https://www.sols.tools'];
if(!admin.apps.length)admin.initializeApp();
exports.oneLockSave=onRequest({region:'us-central1',cors:['https://simchacohen1.github.io','https://sols.tools','https://www.sols.tools'],maxInstances:5},async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
 if(Buffer.byteLength(JSON.stringify(req.body||{}))>65536)return res.status(413).json({error:'Request too large.'});
 try{
  const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
  if(!token)return res.status(401).json({error:'Google sign-in required.'});
  const identity=await admin.auth().verifyIdToken(token,true),db=admin.database();
  const store={
   get:async path=>(await db.ref(path).once('value')).val(),
   // A transaction: mutate may run more than once (the first time often on an empty copy); it never throws.
   change:async(path,mutate)=>{
    let last={};
    await db.ref(path).transaction(current=>{last=mutate(current==null?null:JSON.parse(JSON.stringify(current)))||{};return last.record===undefined?undefined:last.record;});
    return last;
   }
  };
  res.json(await saveOneLock(store,identity,req.body||{},Date.now(),{ownerEmail:'simcha5770@gmail.com'}));
 }catch(error){res.status(Number.isInteger(error.code)?error.code:403).json({error:Number.isInteger(error.code)?error.message:'This change could not be saved.'});}
});

// What is open right now, for a boy's pages and the teacher bar (one-lock-status-core.cjs). Reads only.
// The owner's e-mail is the same one oneLockSave is given above (read from it, so it is written in one place).
const OWNER_FOR_STATUS=require('fs').readFileSync(__filename,'utf8').match(/ownerEmail:'([^']+)'/)[1];
exports.oneLockStatus=onRequest({region:'us-central1',cors:ORIGINS,maxInstances:20},async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
 if(Buffer.byteLength(JSON.stringify(req.body||{}))>4096)return res.status(413).json({error:'Request too large.'});
 try{
  const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
  if(!token)return res.status(401).json({error:'Please sign in again.'});
  const identity=await admin.auth().verifyIdToken(token),db=admin.database();
  const store={get:async path=>(await db.ref(path).once('value')).val()};
  res.json(await statusOf(store,identity,req.body||{},Date.now(),{ownerEmail:OWNER_FOR_STATUS}));
 }catch(error){res.status(Number.isInteger(error.code)?error.code:403).json({error:Number.isInteger(error.code)?error.message:'Could not check what is open.'});}
});
