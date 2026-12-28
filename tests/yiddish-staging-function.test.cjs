'use strict';
// The staging copy of the Yiddish function (backend/functions-staging/yiddish.js): the live service unchanged, staging addresses and
// the fictional staging owner only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const LIVE='backend/functions/yiddish-service',STAGING='backend/functions-staging/yiddish-service';
test('the staging service is the same code and words as the live one, and only the function itself is added',()=>{
 assert.deepEqual(fs.readdirSync(path.join(root,STAGING)).sort(),fs.readdirSync(path.join(root,LIVE)).sort());
 for(const f of fs.readdirSync(path.join(root,LIVE)))assert.equal(read(STAGING+'/'+f),read(LIVE+'/'+f),f+' differs: copy it from '+LIVE);
 assert.equal(read('backend/functions-staging/index.js').match(/exports\.yiddishApi = require\('\.\/yiddish'\)\.yiddishApi;/g).length,1);
});
// Runs the real file with a stand-in for Firebase (no network).
function load(project,data,tokens){
 const seen={},ref=p=>({once:async()=>({val:()=>data[p]??null}),set:async v=>{data[p]=v},transaction:async f=>{const v=f(data[p]??null);if(v!==undefined)data[p]=v}});
 const app={options:{projectId:'fun-torah-tools-staging',databaseURL:'https://fun-torah-tools-staging-default-rtdb.firebaseio.com'}};
 const fakes={'firebase-admin':{apps:[app],database:()=>({ref}),auth:()=>({verifyIdToken:async t=>{if(!tokens[t])throw Error('bad');return tokens[t]}})},
  'firebase-functions/v2/https':{onRequest:(o,h)=>{seen.options=o;return h}}};
 const real=Module._load,file=path.join(root,'backend/functions-staging/yiddish.js'),before=process.env.GCLOUD_PROJECT;
 Module._load=function(id,...a){return fakes[id]||real.call(this,id,...a)};delete require.cache[file];
 try{seen.handler=require(file).yiddishApi}finally{Module._load=real;delete require.cache[file]}
 seen.call=async(body,method='POST')=>{process.env.GCLOUD_PROJECT=project;let code=200,out;const res={set(k,v){seen.headers={...seen.headers,[k]:v}},status(c){code=c;return res},json(v){out=v}};
  try{await seen.handler({method,body,ip:'1'},res)}finally{if(before===undefined)delete process.env.GCLOUD_PROJECT;else process.env.GCLOUD_PROJECT=before}return {code,out}};
 return seen;
}
const CLASS='TEST-X',row=()=>({['b3Games/workspaces/b3-2026/classes/'+CLASS]:{active:true,toolGrants:{yiddish:true},members:{}},['b3Games/workspaces/b3-2026/contentGrants/'+CLASS+'/yiddishWineMerchant']:true,
 'b3Games/workspaces/b3-2026/teachers/t1':{active:true,classIds:{[CLASS]:true}}});
const tokens={owner:{uid:'o',email:'owner@funtorahtools-staging.test',email_verified:true},live:{uid:'x',email:'simcha5770@gmail.com',email_verified:true},t1:{uid:'t1',email:'t1@funtorahtools-staging.test',email_verified:true},t2:{uid:'t2',email:'t2@funtorahtools-staging.test',email_verified:true}};
test('staging addresses only, and it refuses to work in any other project',async()=>{
 const f=load('fun-torah-tools-staging',row(),tokens),ok=o=>f.options.cors.some(c=>c instanceof RegExp?c.test(o):c===o);
 assert.ok(ok('https://fun-torah-tools-staging.web.app'));assert.ok(ok('https://fun-torah-tools-staging--claude-x-abc123.web.app'));
 for(const o of ['https://sols.tools','https://www.sols.tools','https://simchacohen1.github.io'])assert.ok(!ok(o),o);
 assert.equal((await f.call({action:'status'},'GET')).code,405);assert.equal((await f.call({action:'status'})).code,401);assert.equal(f.headers['X-Staging-Version'],'story2-teacher-only');
 assert.equal((await load('b3-games',row(),tokens).call({action:'teacherLoad',idToken:'owner',classId:CLASS})).code,403);
});
test('the fictional owner and the class\'s own teacher can open steps; the live owner address and another teacher cannot',async()=>{
 const data=row(),f=load('fun-torah-tools-staging',data,tokens),open=(idToken,steps)=>f.call({action:'teacherSetUnlock',story:2,idToken,classId:CLASS,track:CLASS,steps});
 assert.equal((await open('owner',1)).code,200);assert.equal((await open('t1',3)).code,200);
 for(const t of ['live','t2','nobody'])assert.equal((await open(t,8)).code,403,t);
 assert.equal(data['yiddishPrivate/classes/b3-2026/'+CLASS+'/story2/config'].unlockedSteps[CLASS],3);
});
