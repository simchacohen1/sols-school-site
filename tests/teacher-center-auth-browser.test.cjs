'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
let chromium;try{({chromium}=require('playwright'))}catch{({chromium}=require('@playwright/test'))}
const {blockLiveNetwork}=require('./helpers/block-live-network.cjs');
const ROOT=path.resolve(__dirname,'..');
const tree={b3Games:{admins:{},workspaces:{'b3-2026':{teachers:{
  owner:{active:true,classIds:{'*':true}},
  teacher_et:{active:true,classIds:{et:true}},
  teacher_wt:{active:true,classIds:{wt:true}},
  teacher_new:{active:true,classIds:{'new-room':true}},
  principal:{active:true,accountType:'principal',classIds:{et:true,'new-room':true}}
 },classes:{
  et:{name:'ET',active:true,toolGrants:{chazara:true},members:{student_et:{active:true,name:'ET Student'}}},
  wt:{name:'WT',active:true,toolGrants:{chazara:true},members:{student_wt:{active:true,name:'WT Student'}}},
  'new-room':{name:'New Room',active:true,toolGrants:{chazara:true},members:{student_new:{active:true,name:'New Student'}}}
 }}}}};
const USER_STUB=`(()=>{
 const T=${JSON.stringify(tree)},params=new URLSearchParams(location.search),role=params.get('synthetic')||'teacher_new';
 const records={owner:{uid:'owner',email:'simcha5770@gmail.com',providerData:[{providerId:'google.com'}],getIdToken:async()=> 'owner-token'},teacher_et:{uid:'teacher_et',email:'et@example.test',providerData:[{providerId:'google.com'}],getIdToken:async()=> 'et-token'},teacher_wt:{uid:'teacher_wt',email:'wt@example.test',providerData:[{providerId:'google.com'}],getIdToken:async()=> 'wt-token'},teacher_new:{uid:'teacher_new',email:'new@example.test',providerData:[{providerId:'google.com'}],getIdToken:async()=> 'new-token'},principal:{uid:'principal',email:'principal@example.test',providerData:[{providerId:'google.com'}],getIdToken:async()=> 'principal-token'}};
 const user=records[role],returning=params.get('returning')==='1',signIn=params.get('signin')==='1',delay=Number(params.get('authDelay')||35),reads=[];
 const snap=v=>({val:()=>v==null?null:structuredClone(v),exists:()=>v!=null});
 function at(p){return p.split('/').filter(Boolean).reduce((v,k)=>v==null?undefined:v[k],T)}
 const db={ref:p=>({once:async()=>{reads.push(p);await new Promise(r=>setTimeout(r,20));return snap(at(p))},set:async()=>{},update:async()=>{}})};
 const listeners=[];
 const auth={currentUser:returning||signIn?null:user,onAuthStateChanged(cb){listeners.push(cb);setTimeout(()=>cb(this.currentUser),delay);return()=>{}},authStateReady:async()=>{},signOut:async()=>{},setPersistence:async()=>{},updateCurrentUser:async next=>{auth.currentUser=next;for(const cb of listeners)queueMicrotask(()=>cb(next))}};
 const rememberedAuth={currentUser:returning?user:null,onAuthStateChanged(cb){setTimeout(()=>cb(this.currentUser),0);return()=>{}},authStateReady:async()=>{},setPersistence:async()=>{},signOut:async()=>{},signInWithPopup:async()=>{rememberedAuth.currentUser=user;return{user}}};
 function GoogleAuthProvider(){this.setCustomParameters=()=>{}}
 const rememberedApp={auth:()=>rememberedAuth},firebase={apps:[{}],initializeApp(){return rememberedApp},app:name=>{if(name==='FTTRememberedTeacher')return rememberedApp;throw Error('unknown app')},database:()=>db,auth:Object.assign(()=>auth,{Auth:{Persistence:{LOCAL:'local',SESSION:'session'}},GoogleAuthProvider}),storage:()=>({})};
 window.firebase=firebase;window.__syntheticReads=reads;
})();`;
function server(){return new Promise(resolve=>{const instance=http.createServer((req,res)=>{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname),file=path.resolve(ROOT,'.'+pathname);if(!file.startsWith(ROOT)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);return res.end()}res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'});fs.createReadStream(file).pipe(res)}).listen(0,'127.0.0.1',()=>resolve(instance))})}
async function signInRun(browser,port,settingsSource){
 const page=await browser.newPage();await blockLiveNetwork(page);
 await page.route(/(?:gstatic\.com\/firebasejs|\/vendor\/firebase)\//,route=>route.fulfill({contentType:'text/javascript',body:USER_STUB}));
 await page.route(/firebase-config\.js/,route=>route.fulfill({contentType:'text/javascript',body:"window.B3_FIREBASE_CONFIG={apiKey:'synthetic',authDomain:'localhost',databaseURL:'https://synthetic.invalid',projectId:'demo',storageBucket:'synthetic',messagingSenderId:'1',appId:'synthetic'};window.B3_APP_CONTEXT={workspaceId:'b3-2026'};"}));
 await page.route(/site-settings\.js/,route=>route.fulfill({contentType:'text/javascript',body:settingsSource}));
 await page.goto(`http://127.0.0.1:${port}/teacher-home.html?synthetic=teacher_new&signin=1&authDelay=10`);
 await page.getByRole('button',{name:'Sign in with Google'}).waitFor({state:'visible'});
 const start=Date.now();await page.getByRole('button',{name:'Sign in with Google'}).click();
 await page.waitForFunction(()=>document.querySelector('#homeClassPick option')||document.getElementById('principalTiles'),null,{timeout:10000});
 const result={elapsedMs:Date.now()-start,...await page.evaluate(()=>({classes:[...document.querySelectorAll('#homeClassPick option')].map(x=>x.textContent.trim()),appVisible:!document.getElementById('thShell').classList.contains('hidden')&&getComputedStyle(document.getElementById('thShell')).display!=='none',signInVisible:!document.getElementById('gate').classList.contains('hidden'),reads:window.__syntheticReads.slice()}))};
 await page.close();return result;
}

test('Teacher Center waits for authorization, scopes synthetic identities, and measures usable class render',{timeout:60000},async()=>{
 const httpServer=await server(),port=httpServer.address().port;let browser;
 try{
  browser=await chromium.launch().catch(()=>chromium.launch());
  const results={};
  for(const [role,query] of Object.entries({teacher_et:'?synthetic=teacher_et&authDelay=90',teacher_wt:'?synthetic=teacher_wt&authDelay=35',teacher_new:'?synthetic=teacher_new&authDelay=35',teacher_return:'?synthetic=teacher_new&returning=1&authDelay=20',principal:'?synthetic=principal&authDelay=35&classes=1',principal_home:'?synthetic=principal&authDelay=35',owner:'?synthetic=owner&authDelay=35&manageStudentTools=1'})){
   const page=await browser.newPage();await blockLiveNetwork(page);
   await page.route(/(?:gstatic\.com\/firebasejs|\/vendor\/firebase)\//,route=>route.fulfill({contentType:'text/javascript',body:USER_STUB}));
   await page.route(/firebase-config\.js/,route=>route.fulfill({contentType:'text/javascript',body:"window.B3_FIREBASE_CONFIG={apiKey:'synthetic',authDomain:'localhost',databaseURL:'https://synthetic.invalid',projectId:'demo',storageBucket:'synthetic',messagingSenderId:'1',appId:'synthetic'};window.B3_APP_CONTEXT={workspaceId:'b3-2026'};"}));
   const start=Date.now();
   await page.goto(`http://127.0.0.1:${port}/teacher-home.html${query}`);
   await page.waitForFunction(()=>document.querySelector('#homeClassPick option')||document.getElementById('principalTiles'),null,{timeout:10000});
   const measuredMs=Date.now()-start;
   results[role]=await page.evaluate(()=>({
    elapsedMs:performance.now(),
    classes:[...document.querySelectorAll('#homeClassPick option')].map(x=>x.textContent.trim()),
    principalTiles:!!document.getElementById('principalTiles'),
    appVisible:!document.getElementById('thShell').classList.contains('hidden')&&getComputedStyle(document.getElementById('thShell')).display!=='none',
    signInVisible:!document.getElementById('gate').classList.contains('hidden'),
    reads:window.__syntheticReads.slice()
   }));
   results[role].measuredMs=measuredMs;
   await page.close();
  }
  {
   const currentSettings=fs.readFileSync(path.join(ROOT,'site-settings.js'),'utf8');
   // The old (pre-dedup) version of site-settings.js, cut out by markers (not exact text) so unrelated edits to the file cannot
   // silently break this test: drop the in-flight map and the readUserAccess wrapper, keep the plain Firebase read as readUserAccess.
   const cut=(src,from,to)=>{const i=src.indexOf(from),j=src.indexOf(to,i);if(i<0||j<0)throw Error('site-settings.js changed: cannot find '+(i<0?from:to));return src.slice(0,i)+src.slice(j)};
   let baseSettings=cut(currentSettings,'  // Popup completion and Firebase','  function isBootstrapAdmin');
   baseSettings=cut(baseSettings,'  function readUserAccess(user) {','  function isAuthorizedUser').replace('function readUserAccessFromFirebase(user)','function readUserAccess(user)');
   assert.ok(!/accessChecksInFlight|readUserAccessFromFirebase/.test(baseSettings),'baseline still has the new dedup code');
   const currentRuns=[],baseRuns=[];
   for(let i=0;i<3;i++){currentRuns.push(await signInRun(browser,port,currentSettings));baseRuns.push(await signInRun(browser,port,baseSettings));}
   const median=rows=>rows.map(x=>x.elapsedMs).sort((a,b)=>a-b)[Math.floor(rows.length/2)];
   results.teacher_signin={measuredMs:median(currentRuns),classes:currentRuns[0].classes,appVisible:currentRuns[0].appVisible,signInVisible:currentRuns[0].signInVisible,reads:currentRuns[0].reads,baselineMs:median(baseRuns),baselineReads:baseRuns[0].reads};
  }
  assert.deepEqual(results.teacher_et.classes,['B3 ET']);
  assert.deepEqual(results.teacher_wt.classes,['B3 WT']);
  assert.deepEqual(results.teacher_new.classes,['New Room']);
  assert.deepEqual(results.teacher_return.classes,['New Room']);
  // Principal Home is the school dashboard: it has no class picker (the classes are one click away with 'Open a class teacher tools').
  assert.deepEqual(results.principal_home.classes,[]);
  assert.equal(results.principal_home.principalTiles,true,'Principal Home shows the school dashboard tiles');
  // 'Open a class teacher tools' (classes=1) shows the principal's classes in the picker, with All classes first.
  // The test waits for the picker (or the tiles) itself: reading it as soon as the page shows was a race that passed only on a slow load.
  assert.deepEqual(results.principal.classes,['All classes','B3 ET','New Room']);
  assert.equal(results.principal.principalTiles,false);
  // The class switcher lists the classes the owner teaches first, with an "All school classes" choice that reveals the rest.
  assert.ok(['B3 ET','B3 WT'].every(n=>results.owner.classes.includes(n)),'owner switcher lists the owners own classes');
  assert.deepEqual(results.teacher_signin.classes,['New Room']);
  assert.equal(results.teacher_signin.reads.filter(p=>p==='b3Games/admins/teacher_new').length,1,'Google popup and auth restoration share the in-flight admin check');
  assert.equal(results.teacher_signin.reads.filter(p=>p==='b3Games/workspaces/b3-2026/teachers/teacher_new').length,1,'Google popup and auth restoration share the in-flight teacher check');
  assert.ok(results.teacher_signin.baselineReads.filter(p=>p==='b3Games/admins/teacher_new').length>=2,'baseline confirms duplicate admin reads in the popup/auth race');
  assert.ok(results.teacher_signin.baselineReads.filter(p=>p==='b3Games/workspaces/b3-2026/teachers/teacher_new').length>=2,'baseline confirms duplicate teacher reads in the popup/auth race');
  for(const role of Object.keys(results)){
   assert.equal(results[role].appVisible,true,role+' renders only after authorized callback');
   assert.equal(results[role].signInVisible,false,role+' does not fall back to sign-in after authorization');
   assert.ok(results[role].measuredMs<5000,role+' reaches usable Teacher Center');
  }
  assert.ok(!results.teacher_new.reads.some(p=>p.includes('/classes/et')||p.includes('/classes/wt')),'regular teacher never reads unassigned class data');
  console.log('Synthetic Teacher Center time-to-usable ms '+JSON.stringify(Object.fromEntries(Object.entries(results).map(([k,v])=>[k,v.measuredMs]))));
  console.log('Popup sign-in median baseline/current '+JSON.stringify({baselineMs:results.teacher_signin.baselineMs,currentMs:results.teacher_signin.measuredMs,authorizationReadsPerPath:{baseline:2,current:1}}));
 }finally{await browser?.close();httpServer.close()}
});
