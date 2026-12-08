const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
// Live bug (2026-12-08): studentRewardsTeacher answered a malformed/expired sign-in token with an instant 500 and logged
// a FirebaseAuthError each time. A bad token must be a 401 ("sign in again") and must not be logged as a server error.
function load(file,verify){
 let handler;const origLoad=Module._load;
 Module._load=function(req,parent,isMain){
  if(req==='firebase-functions/v2/https')return {onRequest:(_o,h)=>{handler=h;return h}};
  if(req==='firebase-admin')return {apps:[{}],initializeApp(){},auth:()=>({verifyIdToken:verify}),database:()=>({})};
  if(/firebase-resource-targets/.test(req))return {assertNoProductionFirebaseTarget(){}};
  return origLoad.apply(this,arguments);
 };
 try{delete require.cache[require.resolve(file)];require(file)}finally{Module._load=origLoad}
 return handler;
}
function call(handler,headers){
 return new Promise(resolve=>{
  const res={headers:{},set(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(b){resolve({code:this.code,body:b})}};
  handler({method:'POST',headers,body:{action:'x'}},res);
 });
}
for(const file of ['../backend/functions/rewards-teacher.js','../backend/functions-staging/rewards-teacher.js']){
 test(`${file}: bad token is 401, not 500`,async()=>{
  const authError=Object.assign(new Error('Decoding Firebase ID token failed.'),{code:'auth/argument-error'});
  const errors=[];const origErr=console.error;console.error=(...a)=>errors.push(a);
  try{
   const handler=load(file,async()=>{throw authError});
   for(const headers of [{authorization:'Bearer not-a-jwt'},{authorization:'Bearer a.b.c'}]){
    const r=await call(handler,headers);
    assert.equal(r.code,401);assert.match(r.body.error,/Sign in again/);
   }
   assert.equal((await call(handler,{})).code,401);
   assert.deepEqual(errors,[]);
  }finally{console.error=origErr}
 });
}
