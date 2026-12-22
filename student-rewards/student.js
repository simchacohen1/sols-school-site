(function(){
'use strict';
const C=window.StudentRewardsCommon;
// Restore the shared teacher account before creating the separate student app.
C.ensureFirebase();
const {db,auth}=C.ensureFirebase({student:true});
const ROOT=C.ROOT;
window.addEventListener('ftt:before-follow-navigation',e=>{if(state.busy)e.preventDefault();});
let teacherPreview=false;
const teacherAccountReady=new Promise(resolve=>{
  const deadline=Date.now()+10000;
  const wait=()=>{
    if(window.B3SiteSettings)window.B3SiteSettings.onAuthStateChanged((user,authorized)=>resolve({user,authorized}));
    else if(Date.now()<deadline)setTimeout(wait,100);
    else resolve({authorized:false});
  };
  wait();setTimeout(()=>resolve({authorized:false}),10000);
});
// Guest Mode: a made-up student with made-up points. Nothing is read or saved.
async function openGuestPreview(){
  if(teacherPreview)return true;
  teacherPreview=true;
  const days=[];for(let d=new Date(),n=0;days.length<5&&n<14;d.setDate(d.getDate()-1),n++){if(d.getDay()>=1&&d.getDay()<=5)days.push(d.toISOString().slice(0,10))}
  const ratings={demo:{}},awards={demo:{}},attendance={demo:{}};
  const marks=[['Davening','Great',90],['Learning','Excellent',100],['Behavior','Good',80]];
  days.forEach((date,i)=>{ratings.demo[date]={};marks.forEach(([category,rating,points],j)=>{ratings.demo[date]['r'+j]={category,rating,points:Math.max(60,points-i*3)}});awards.demo[date]={points:10-(i%3)*2};attendance.demo[date]={status:'present'}});
  const rewards={r1:{id:'r1',name:'Pick the next song (DEMO)',cost:20,active:true,available:true,quantity:null,rewardType:'personal'},
    r2:{id:'r2',name:'Sit in the teacher chair (DEMO)',cost:40,active:true,available:true,quantity:null,rewardType:'personal'},
    r3:{id:'r3',name:'Sticker pack (DEMO)',cost:60,active:true,available:true,quantity:null,rewardType:'personal'}};
  const comments={c1:{body:'Great focus in learning this week! (Sample comment)',createdAt:new Date().toISOString(),visibleToStudent:true}};
  state.studentId='guest_preview';
  state.student={name:'Sample Student (DEMO)',initials:'SS',color:'#7c3aed',rewardBalance:85};
  state.serverRewardBalance=85;state.storeOpen=true;
  state.root={student:state.student,ratings,attendance,awards,comments,rewards,redemptions:{},contributions:{},refundRequests:{},categories:{},settings:{rewardStoreEnabled:true}};
  render();C.toast('DEMO: a made-up student. Nothing here is real or saved.');return true;
}
async function openTeacherPreview(){
  if(window.B3Guest&&window.B3Guest.isGuest())return openGuestPreview();
  const account=await teacherAccountReady;
  if(!account.user||!account.authorized||window.B3SiteSettings.getActingStudent())return false;
  if(teacherPreview)return true;
  teacherPreview=true;
  // Read the prizes with the teacher's own sign-in: "db" is the separate boys' app, where a teacher is not signed in, so it refuses him
  // and the page stayed on "Signing you in" for ever. If a read still fails, the preview opens with an empty shop.
  const own=C.ensureFirebase().db,read=path=>own.ref(`${ROOT}/${path}`).once('value').catch(()=>({val:()=>null}));
  const [rewards,categories]=await Promise.all([read('rewards'),read('categories')]);
  state.studentId='teacher_preview';
  state.student={name:'Teacher Preview — sample points',initials:'TP',color:'#24344a',rewardBalance:100};
  state.serverRewardBalance=100;state.storeOpen=true;
  state.root={student:state.student,ratings:{},attendance:{},awards:{},comments:{},rewards:rewards.val()||{},redemptions:{},contributions:{},refundRequests:{},categories:categories.val()||{},settings:{rewardStoreEnabled:true}};
  state.root.rewards=Object.fromEntries(Object.entries(state.root.rewards).map(([id,reward])=>[id,{...reward,id,available:true,quantity:null}]));
  render();C.toast('Teacher preview: trial requests do not spend student points or reach the teacher.');return true;
}
let state={studentId:'',student:null,tab:/^Rewards$/.test(new URLSearchParams(location.search).get('tab')||'')?'Rewards':'Progress',islandCoins:null,islandCoinsLoading:false,root:null,busy:false,activityPointHistory:[],classGoals:[],classGoalTimer:null,storeOpen:null,serverRewardBalance:null};
const $=s=>document.querySelector(s);
const e=C.escapeHtml;
const POINTS_API='https://us-central1-b3-games.cloudfunctions.net/studentRewardsAutoAward';
const DAY_MS=24*60*60*1000;
function timeMs(value){
  if(typeof value==='number'&&Number.isFinite(value))return value;
  const n=Number(value);if(Number.isFinite(n)&&n>0)return n;
  const p=Date.parse(String(value||''));return Number.isFinite(p)?p:0;
}
function cooldownText(until){
  const ms=Math.max(0,timeMs(until)-Date.now()),mins=Math.max(1,Math.ceil(ms/60000)),days=Math.floor(mins/1440),hours=Math.floor((mins%1440)/60);
  if(days>=7){const weeks=Math.floor(days/7),rem=days%7;return `${weeks} week${weeks===1?'':'s'}${rem?`, ${rem} day${rem===1?'':'s'}`:''}`}
  if(days>=1)return `${days} day${days===1?'':'s'}${hours?`, ${hours} hour${hours===1?'':'s'}`:''}`;
  if(hours>=1){const rem=mins%60;return `${hours} hour${hours===1?'':'s'}${rem?`, ${rem} min`:''}`}
  return `${mins} min`;
}
function personalCooldown(r){const until=timeMs(r?.cooldownUntil),active=until>Date.now();return {until,active,label:active?`Available again in ${cooldownText(until)}`:''}}

function slugify(name){return String(name||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')}
async function websiteEnabled(){const url=new URL(window.B3_FIREBASE_CONFIG.databaseURL);url.pathname=url.pathname.replace(/\/+$/,'')+'/'+ROOT+'/settings/studentWebsiteEnabled.json';const r=await fetch(url.href,{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error('Could not check Student Rewards access.');return String(await r.json())!=='false'}
function own(path){return db.ref(`${ROOT}/${path}/${state.studentId}`)}
async function loadActivityPointHistory(){
  const user=auth.currentUser;
  if(!user)return [];
  const token=await user.getIdToken();
  const r=await fetch(POINTS_API,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({action:'student-point-history'})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(j.error||'Could not load point history');
  return Array.isArray(j.history)?j.history:[];
}
// MY ISLAND COINS - 2026-12-12: trade points for island coins (unused bought coins can be returned on My Island, 2026-12-14). The trade runs on the server (myIslandAction
// "exchange"): it takes the points, adds the coins and writes the point-history line. Shown only while My Island is open.
const MY_ISLAND_API='https://us-central1-b3-games.cloudfunctions.net/myIslandAction';
const COIN_BUNDLES=[10,20,50,100];
async function myIslandApi(action,payload={}){
  const user=auth.currentUser;
  if(!user)throw new Error('Please sign in again.');
  const token=await withTimeout(user.getIdToken(),15000,'Could not check your sign-in. Check your connection and try again.');
  const r=await fetch(MY_ISLAND_API,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({action,...payload}),signal:AbortSignal.timeout(25000)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error||'Could not reach My Island.');
  return j;
}
function loadIslandCoins(){
  if(teacherPreview||state.islandCoinsLoading||!auth?.currentUser)return;
  state.islandCoinsLoading=true;
  // Hidden from everyone by the owner (Owner Admin > Tools ON / OFF): no Island coins here either, and the server is not asked.
  db.ref('b3Games/siteSettings/games/my-island').once('value').then(s=>s.val()===false?{open:false}:myIslandApi('coin-info')).then(j=>{state.islandCoins=j}).catch(()=>{state.islandCoins={open:false}}).finally(()=>{state.islandCoinsLoading=false;if(state.tab==='Rewards')renderTab()});
}
function islandCoinsHTML(balance){
  const ic=state.islandCoins;
  if(!ic){loadIslandCoins();return ''}
  if(!ic.open)return '';
  const rate=Number(ic.coinsPerPoint)||10;
  const buttons=COIN_BUNDLES.map(p=>`<button type="button" class="coin-bundle" data-coin-points="${p}" ${state.busy||balance<p?'disabled':''}><b>${(p*rate).toLocaleString('en-US')} 🪙</b><span>${p} points</span></button>`).join('');
  return `<section class="reward-store-section island-coins" id="islandCoins"><div class="reward-store-heading"><span class="store-kind-icon">🏝️</span><div><h2>Island coins</h2><p>Trade points for My Island coins: 1 point = ${rate} coins. You have <b id="islandCoinCount">${Number(ic.coins||0).toLocaleString('en-US')}</b> coins. Coins you bought and have not used can go back into points on My Island; the free coins cannot.</p></div></div><div class="coin-bundles">${buttons}</div><a class="coin-island-link" href="../my-island/index.html">Go to My Island →</a></section>`;
}
async function tradeForCoins(points){
  const ic=state.islandCoins;if(!ic||!ic.open||state.busy||document.getElementById('prizeAskBox'))return;
  const coins=points*(Number(ic.coinsPerPoint)||10);
  if(!await askYesNo(`Trade ${points} points for ${coins.toLocaleString('en-US')} island coins? If you don't use them, you can return them for your points; the free coins cannot.`,'Yes, trade','No'))return;
  state.busy=true;renderTab();
  try{
    const id=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random()).replace(/[^A-Za-z0-9]/g,'').slice(0,32);
    const j=await myIslandApi('exchange',{points,purchaseId:id});
    if(j.repeated){C.toast('That trade already went through.')}
    else{state.serverRewardBalance=j.balance;state.student.rewardBalance=j.balance;state.islandCoins={...ic,coins:j.island?.coins??ic.coins};C.toast(`You got ${Number(j.coins).toLocaleString('en-US')} island coins! 🪙`)}
    state.busy=false;
    load().catch(()=>{}).finally(()=>renderTab());
  }catch(err){C.toast(err&&err.name==='TimeoutError'?'That took too long. Check your island coins before trying again.':(err.message||String(err)),'error')}
  finally{state.busy=false;renderTab()}
}
async function classRewardsApi(action,payload={}){
  const user=auth.currentUser;
  if(!user)throw new Error('Please sign in again.');
  const token=await user.getIdToken();
  const r=await fetch(POINTS_API,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({action,...payload})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error||'Could not update the class reward.');
  return j;
}
async function loadClassRewardStatus(){
  const j=await classRewardsApi('class-reward-status');
  // The server says which class store this student shops in.
  state.storeClassId=String(j.classId||'');state.teacherStore=j.teacherStore===true;
  if(Number.isFinite(Number(j.balance)))state.serverRewardBalance=Math.max(0,Number(j.balance));
  return {goals:Array.isArray(j.goals)?j.goals:[],storeOpen:j.storeOpen===true||String(j.storeOpen)==='true',balance:state.serverRewardBalance};
}
function isStoreOpen(){
  if(state.storeOpen!==null)return state.storeOpen===true;
  const v=state.root?.settings?.rewardStoreEnabled;
  return v===true||String(v)==='true';
}
function startClassGoalPolling(){
  if(state.classGoalTimer)return;
  state.classGoalTimer=setInterval(async()=>{
    if(!auth.currentUser||document.hidden)return;
    try{const status=await loadClassRewardStatus();state.classGoals=status.goals;state.storeOpen=status.storeOpen;render()}catch(err){console.warn('Could not refresh class reward goals',err)}
  },60000);
}
function nav(){const tabs=['Progress','Rewards','Comments'];$('#studentNav').innerHTML=tabs.map(t=>`<button data-tab="${t}" class="${state.tab===t?'active':''}">${t}</button>`).join('');$('#studentNav').onclick=ev=>{const b=ev.target.closest('[data-tab]');if(!b)return;state.tab=b.dataset.tab;render()}}

async function signInB3(name,pin,idHint=''){
  if(!await websiteEnabled()){showBlocked();return}
  const studentName=String(name||'').trim();
  const b3StudentId=String(idHint||'');
  const classPin=String(pin||'').trim();
  if(!studentName||!classPin) throw new Error('Enter your full name and passcode.');
  const r=await fetch(C.LOGIN_URL,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    signal:AbortSignal.timeout(15000),
    body:JSON.stringify({b3StudentId,name:studentName,pin:classPin,classId:sessionStorage.getItem('b3Games_studentClass')||''})
  });
  const j=await r.json();
  if(!r.ok) throw new Error(j.error||'Could not sign in');
  await auth.signInWithCustomToken(j.customToken);

  const finalId=j.b3StudentId||b3StudentId;
  const finalName=j.b3StudentName||studentName;
  sessionStorage.setItem('b3Games_studentId',finalId);
  sessionStorage.setItem('b3Games_studentName',finalName);
  sessionStorage.setItem('b3Games_classPin',classPin);
  sessionStorage.setItem('posukPractice_studentId',finalId);
  sessionStorage.setItem('posukPractice_studentName',finalName);
  if(j.classId){
    sessionStorage.setItem('b3Games_studentClass',j.classId);
    sessionStorage.setItem('weeklyQuiz_classId',j.classId);
  }
}

async function login(ev){
  ev.preventDefault();
  $('#loginError').textContent='';
  $('#loginBtn').disabled=true;
  try{await signInB3($('#studentName').value,$('#pin').value)}
  catch(err){$('#loginError').textContent=err.message||String(err)}
  finally{$('#loginBtn').disabled=false}
}

async function trySharedB3Login(){
  if(await openTeacherPreview())return;
  window.__B3_PAGE_AS_BOY__=true; // read by game-gate.js: a teacher found out only now gets the page again, as a teacher
  const id=sessionStorage.getItem('b3Games_studentId')||sessionStorage.getItem('posukPractice_studentId')||'';
  const name=sessionStorage.getItem('b3Games_studentName')||sessionStorage.getItem('posukPractice_studentName')||'';
  const pin=sessionStorage.getItem('b3Games_classPin')||'';
  // Students sign in only on the Fun Torah Tools homepage; this page reuses that login.
  const note=$('#homeSignInNote'),link=$('#homeSignInLink');
  const needHome=msg=>{if(note)note.textContent=msg;if(link)link.style.display='';};
  if(!(id&&name&&pin))return needHome('Please sign in on Fun Torah Tools first.');
  if(note)note.textContent='Signing you in with your Fun Torah Tools login…';
  try{await signInB3(name,pin,id);if(note)note.textContent=''}
  catch(err){needHome((err.message||String(err))+' Please sign in again on Fun Torah Tools.')}
}

async function load(){
  if(!state.studentId)return;
  const empty={val:()=>null};
  // Firebase cost (#51): six of the paths read once below are listened to by subscribe() straight
  // afterwards. Holding them open first makes each one download instead of two.
  const noSync=()=>{};
  for(const ref of [db.ref(`${ROOT}/students/${state.studentId}`),own('redemptionsByStudent'),own('classRewardContributionsByStudent'),own('refundRequests'),db.ref(`${ROOT}/rewards`),db.ref(`${ROOT}/settings/rewardStoreEnabled`)])ref.on('value',noSync,noSync);
  const [studentSnap,ratingsSnap,attendanceSnap,awardsSnap,commentsSnap,rewardsSnap,redemptionsSnap,categoriesSnap,settingsSnap,activityPointHistory,classRewardStatus,contributionsSnap,refundsSnap]=await Promise.all([
    db.ref(`${ROOT}/students/${state.studentId}`).once('value'),
    own('dailyRatings').once('value'),
    own('dailyAttendance').once('value'),
    own('dailyAwards').once('value'),
    own('commentsByStudent').once('value'),
    db.ref(`${ROOT}/rewards`).once('value'),
    own('redemptionsByStudent').once('value'),
    db.ref(`${ROOT}/categories`).once('value'),
    db.ref(`${ROOT}/settings/rewardStoreEnabled`).once('value').catch(()=>({val:()=>null})),
    loadActivityPointHistory().catch(err=>{console.warn('Could not load activity point history',err);return []}),
    loadClassRewardStatus().catch(err=>{console.warn('Could not load class reward goals',err);return {goals:[],storeOpen:null}}),
    own('classRewardContributionsByStudent').once('value').catch(err=>{console.warn('Could not load contributions',err);return empty}),
    own('refundRequests').once('value').catch(err=>{console.warn('Could not load refund requests',err);return empty})
  ]);
  state.activityPointHistory=activityPointHistory;
  state.classGoals=classRewardStatus.goals||[];
  if(classRewardStatus.storeOpen!==null)state.storeOpen=classRewardStatus.storeOpen;
  state.root={student:studentSnap.val(),ratings:ratingsSnap.val()||{},attendance:attendanceSnap.val()||{},awards:awardsSnap.val()||{},comments:commentsSnap.val()||{},rewards:rewardsSnap.val()||{},redemptions:redemptionsSnap.val()||{},contributions:contributionsSnap.val()||{},refundRequests:refundsSnap.val()||{},categories:categoriesSnap.val()||{},settings:{rewardStoreEnabled:settingsSnap.val()}};
  state.student=state.root.student;
  render();
  subscribe();
  startClassGoalPolling();
}
function subscribe(){
  let lastBalance=Number(state.student?.rewardBalance||0);
  db.ref(`${ROOT}/students/${state.studentId}`).on('value',async s=>{
    if(!state.root)return;
    const next=s.val(),nextBalance=Number(next?.rewardBalance||0),balanceChanged=nextBalance!==lastBalance;
    state.root.student=next;state.student=next;lastBalance=nextBalance;state.serverRewardBalance=Math.max(0,nextBalance);
    if(balanceChanged){
      try{state.activityPointHistory=await loadActivityPointHistory()}catch(err){console.warn('Could not refresh point history',err)}
    }
    render();
  });
  db.ref(`${ROOT}/redemptionsByStudent/${state.studentId}`).on('value',s=>{if(state.root){state.root.redemptions=s.val()||{};render()}});
  db.ref(`${ROOT}/classRewardContributionsByStudent/${state.studentId}`).on('value',s=>{if(state.root){state.root.contributions=s.val()||{};render()}},()=>{});
  db.ref(`${ROOT}/refundRequests/${state.studentId}`).on('value',s=>{if(state.root){state.root.refundRequests=s.val()||{};render()}},()=>{});
  const classId=String(state.student?.classId||'');
  if(classId)db.ref(`${ROOT}/classRewardCatalog`).on('value',s=>{if(state.root){state.root.classRewardCatalog=s.val()||{};render()}},()=>{});
  db.ref(`${ROOT}/rewards`).on('value',s=>{if(state.root){state.root.rewards=s.val()||{};render()}},()=>{});
  db.ref(`${ROOT}/settings/rewardStoreEnabled`).on('value',s=>{if(state.root){state.root.settings.rewardStoreEnabled=s.val();if(!state.teacherStore)state.storeOpen=s.val()===true||String(s.val())==='true';render()}},()=>{});
}
function allRatingRows(){
  const out=[];
  for(const [cid,dates] of Object.entries(state.root.ratings||{}))
    for(const [date,cats] of Object.entries(dates||{}))
      for(const r of Object.values(cats||{}))
        out.push({scoreDate:date,points:Number(r.points)||0,category:r.category,rating:r.rating,classId:cid});
  return out;
}
function grouped(){
  const g={};
  for(const r of allRatingRows()){
    g[r.category]??={earned:0,possible:0};
    g[r.category].earned+=Number(r.points)||0;
    g[r.category].possible+=100;
  }
  return g;
}
function history(){
  const keys=new Set();
  for(const [cid,dates] of Object.entries(state.root.ratings||{}))Object.keys(dates||{}).forEach(d=>keys.add(`${cid}|${d}`));
  for(const [cid,dates] of Object.entries(state.root.attendance||{}))Object.keys(dates||{}).forEach(d=>keys.add(`${cid}|${d}`));
  for(const [cid,dates] of Object.entries(state.root.awards||{}))Object.keys(dates||{}).forEach(d=>keys.add(`${cid}|${d}`));
  return [...keys].map(k=>{
    const [cid,date]=k.split('|'),att=state.root.attendance?.[cid]?.[date],ratings=state.root.ratings?.[cid]?.[date]||{},award=state.root.awards?.[cid]?.[date];
    return {cid,date,status:att?.status||'present',points:Number(award?.points||0),ratings:Object.fromEntries(Object.values(ratings).map(r=>[r.category,r.rating]))};
  }).sort((a,b)=>b.date.localeCompare(a.date));
}
function redeemedPoints(){
  let redeemed=0;
  for(const item0 of Object.values(state.root?.redemptions||{})){
    const item=item0||{}, cost=Number(item.cost||0), status=String(item.status||'requested').toLowerCase();
    if(cost>0&&status!=='declined'&&status!=='canceled'&&status!=='refunded')redeemed+=cost;
  }
  for(const item of state.activityPointHistory||[]){
    const src=String(item?.source||'');
    if(src==='class-reward-contribution'||src==='my-island')redeemed+=Math.abs(Number(item.actualAmount??item.amount??0));
    if(src==='my-island-return')redeemed-=Math.abs(Number(item.actualAmount??item.amount??0)); // island coins returned
  }
  // Refunded class contributions still appear in the server history, so take them back out.
  for(const c of Object.values(state.root?.contributions||{})){
    if(c&&c.refundedAt)redeemed-=Math.abs(Number(c.refundedAmount??c.amount??0));
  }
  return Math.max(0,redeemed);
}
function pointAccountTotals(){
  const currentBalance=spendableRewardBalance(), redeemed=redeemedPoints();
  return {totalPoints:currentBalance+redeemed,redeemed,currentBalance};
}
function spendableRewardBalance(){
  return Math.max(0,Number(state.serverRewardBalance!==null?state.serverRewardBalance:state.student?.rewardBalance)||0);
}
function classGoalProgress(g){
  const goal=Math.max(1,Number(g.goalPoints||1));
  const total=g?.modeVoting?Math.max(0,...(g.modes||[]).map(m=>Number(m.total)||0)):Number(g.totalContributed||0);
  return Math.max(0,Math.min(100,Math.round(total/goal*100)));
}
function modePoints(n){const x=Number(n)||0;return Number.isInteger(x)?String(x):x.toFixed(1).replace(/\.0$/,'')}
function classGoalCard(g,{compact=false}={}){
  const balance=state.serverRewardBalance!==null?Number(state.serverRewardBalance):Number(state.student?.rewardBalance||0),goal=Number(g.goalPoints||0),total=Number(g.totalContributed||0),remaining=Math.max(0,Number(g.remainingGoal??(goal-total))),mine=Number(g.studentContributed||0),cap=Number(g.studentCap||0),mineLeft=Math.max(0,Number(g.remainingStudentCap??(cap-mine))),maxGive=Math.max(0,Math.min(balance,mineLeft,g.modeVoting?Number.MAX_SAFE_INTEGER:remaining)),pct=classGoalProgress(g),cooling=String(g.status||'')==='cooldown'||timeMs(g.cooldownUntil)>Date.now(),complete=!g.modeVoting&&!cooling&&(String(g.status||'')==='completed'||remaining<=0),storeOpen=isStoreOpen(),rewardOpen=g.available!==false;
  const inputId=`classGive-${String(g.rewardId||'').replace(/[^A-Za-z0-9_-]/g,'-')}-${compact?'top':'store'}`;
  const disabled=!storeOpen||!rewardOpen||cooling||maxGive<1;
  const buttonText=!storeOpen?'Store closed':!rewardOpen?'Closed':cooling?`Available in ${cooldownText(g.cooldownUntil)}`:maxGive<1?'No points to give':'Give points';
  const cooldownLine=cooling?`<div class="class-goal-complete">⏳ Available again in ${e(cooldownText(g.cooldownUntil))}</div>`:'';
  const modeRace=g.modeVoting?`<div class="gimkit-mode-race student"><div class="gimkit-mode-race-head"><b>Choose your Gimkit mode${compact?'s':''}</b><span>First bar to ${goal} ★ wins</span></div>${(g.modes||[]).map(m=>`<label class="gimkit-mode-choice"><input type="checkbox" data-gimkit-mode="${e(m.id)}" ${disabled?'disabled':''}><span class="gimkit-mode-choice-main"><span><strong>${e(m.name)}</strong><small>${m.voters} voter${m.voters===1?'':'s'}</small></span><span class="gimkit-mode-bar"><i style="width:${Math.max(0,Math.min(100,Number(m.pct)||0))}%"></i></span></span><b>${modePoints(m.total)} / ${goal} ★</b></label>`).join('')}<p class="gimkit-mode-note">Choose one or more. Your contribution is split between the modes you check. When one wins, only that bar resets; the others keep their points for next time.</p>${g.lastWinner?`<p class="gimkit-last-winner">Last winner: <strong>${e(g.lastWinner.name||g.lastWinner.id||'Gimkit mode')}</strong></p>`:''}</div>`:'';
  return `<article class="class-goal-card ${complete||cooling?'complete':''} ${compact?'compact':''} ${rewardOpen?'reward-open':'reward-closed'} ${g.modeVoting?'gimkit-voting-card':''}"><div class="class-goal-top"><div class="class-goal-icon">${e(g.icon||'⭐')}</div><div><small>${g.modeVoting?'GIMKIT MODE RACE':'CLASS PRIZE'}${rewardOpen?'':' · CLOSED'}</small><h3>${e(g.name||'Class Reward')}</h3>${Number(g.cooldownDays)>0?`<small>Cooldown: ${Number(g.cooldownDays)} day${Number(g.cooldownDays)===1?'':'s'}</small>`:''}</div><strong>${g.modeVoting?`${modePoints(Math.max(0,...(g.modes||[]).map(m=>Number(m.total)||0)))} / ${goal} ★`:`${total} / ${goal} ★`}</strong></div><div class="class-goal-progress"><i style="width:${pct}%"></i></div>${modeRace}<div class="class-goal-numbers">${g.modeVoting?'':`<span class="need"><b>${remaining} ★</b> still needed (${pct}% there)</span>`}<span>You gave <b>${mine} ★</b></span><span>You can give <b>${maxGive} ★</b></span></div>${cooldownLine||(complete?`<div class="class-goal-complete">✓ Goal reached!</div>`:`<div class="class-contribute"><input id="${e(inputId)}" type="number" inputmode="numeric" min="1" max="${maxGive}" placeholder="Points" ${disabled?'disabled':''}><button class="primary bigbtn" data-class-contribute="${e(g.rewardId)}" data-input="${e(inputId)}" ${g.modeVoting?'data-mode-voting="1"':''} ${state.busy||disabled?'disabled':''}>${buttonText}</button></div>`)}</article>`;
}
function activeClassGoalsHTML(){
  const active=(state.classGoals||[]).filter(g=>g.modeVoting?(g.modes||[]).some(m=>Number(m.total||0)>0)||String(g.status||'')==='cooldown':Number(g.totalContributed||0)>0||String(g.status||'')==='completed'||String(g.status||'')==='cooldown');
  if(!active.length)return '';
  return `<section class="active-class-goals"><div class="active-class-goals-head"><div><p class="eyebrow">YOUR CLASS IS WORKING TOWARD</p><h2>Class Reward Goals</h2><p>Add some of your points if you want to help the class reach a goal.</p></div><button class="secondary" id="openClassRewards">See all class rewards →</button></div><div class="active-class-goal-grid">${active.map(g=>classGoalCard(g,{compact:true})).join('')}</div></section>`;
}
function captureContributionForms(){
  return [...document.querySelectorAll('[data-class-contribute]')].map(button=>{
    const input=document.getElementById(button.dataset.input),card=button.closest('.class-goal-card');
    return {inputId:button.dataset.input,value:input?.value||'',focused:document.activeElement===input,
      modes:[...(card?.querySelectorAll('[data-gimkit-mode]:checked')||[])].map(box=>box.dataset.gimkitMode),
      focusedMode:document.activeElement?.closest('.class-goal-card')===card?document.activeElement?.dataset.gimkitMode:null};
  });
}
function restoreContributionForms(forms){
  for(const draft of forms){
    const input=document.getElementById(draft.inputId);
    if(!input)continue;
    input.value=draft.value;
    if(draft.focused&&!input.disabled)input.focus({preventScroll:true});
    const card=input.closest('.class-goal-card');
    card?.querySelectorAll('[data-gimkit-mode]').forEach(box=>{
      box.checked=draft.modes.includes(box.dataset.gimkitMode);
      if(draft.focusedMode===box.dataset.gimkitMode&&!box.disabled)box.focus({preventScroll:true});
    });
  }
}
function clearContributionForms(rewardId){
  document.querySelectorAll('[data-class-contribute]').forEach(button=>{
    if(button.dataset.classContribute!==rewardId)return;
    const input=document.getElementById(button.dataset.input);
    if(input)input.value='';
    button.closest('.class-goal-card')?.querySelectorAll('[data-gimkit-mode]').forEach(box=>{box.checked=false});
  });
}
function render(){
  if(!state.student||!state.root)return;
  const contributionForms=captureContributionForms();
  $('#loginView').classList.add('hidden');
  $('#blockedView').classList.add('hidden');
  $('#portalView').classList.remove('hidden');
  nav();
  const s=state.student,main=$('#studentMain'),acct=pointAccountTotals();
  main.className='studentmain'+(state.tab==='Rewards'?' store-mode':'');main.innerHTML=`<div class="studentwelcome"><em class="avatar" style="background:${e(s.color)}">${e(s.initials)}</em><div><p class="eyebrow">HELLO</p><h1>${e(s.name)}</h1><p>Keep up the great work!</p></div><button class="studentbalance studentbalance-breakdown" id="openRewards"><span class="student-point-metrics"><span><small>TOTAL POINTS</small><strong>${acct.totalPoints}</strong></span><span><small>REDEEMED / CONTRIBUTED</small><strong>${acct.redeemed}</strong></span><span class="current"><small>CURRENT BALANCE</small><strong>${acct.currentBalance}</strong></span></span><b>★ REWARD POINTS</b><small class="student-balance-link">Tap to see what you can choose →</small></button></div>${activeClassGoalsHTML()}<div id="studentTab"></div>`;
  $('#openRewards').onclick=()=>{state.tab='Rewards';render()};
  if($('#openClassRewards'))$('#openClassRewards').onclick=()=>{state.tab='Rewards';render()};
  bindClassContributionButtons();
  renderTab();
  restoreContributionForms(contributionForms);
}
function renderTab(){
  const box=$('#studentTab');
  if(state.tab==='Progress')box.innerHTML=progressHTML();
  if(state.tab==='Rewards')box.innerHTML=rewardsHTML();
  if(state.tab==='Comments')box.innerHTML=commentsHTML();
  bindTab();
}
function historyTime(value){
  if(typeof value==='number'&&Number.isFinite(value))return value;
  const n=Number(value);if(Number.isFinite(n)&&n>0)return n;
  const p=Date.parse(String(value||''));return Number.isFinite(p)?p:0;
}
function pointHistoryRows(){
  const rows=[];
  for(const item of state.activityPointHistory||[]){
    const amount=Number(item.actualAmount??item.amount??0);
    if(!amount)continue;
    const labels={'my-island':'My Island coins','my-island-return':'My Island coins returned',reading100:'Posuk Practice · Reading 100%',translation100:'Posuk Practice · Translation 100%',understand100:'Posuk Practice · Understanding 100%',chazara:'Chazara approved','chazara-recording':'Recorded Chazara approved','chazara-remove':'Chazara adjustment','chazara-reject':'Chazara approval reversed','shorashim-recording':'Shorashim · Recorded Chazara','shorashim-no-hints':'Shorashim · No Hints Challenge','rashi-recording':'Rashi Letters · Recorded reading','chayus-level':'Chayus Meter','teacher-adjustment':'Teacher adjustment','class-reward-contribution':'Class reward contribution'};
    rows.push({amount,title:item.reason||'Activity points',detail:labels[item.source]||item.source||'',when:historyTime(item.reviewedAt||item.createdAt)});
  }
  for(const [cid,dates] of Object.entries(state.root.awards||{})){
    for(const [date,award] of Object.entries(dates||{})){
      const when=new Date(`${date}T12:00:00`).getTime();
      for(const part of C.dailyAwardParts(award))rows.push({amount:part.points,title:part.category?`Daily Points · ${part.category}`:'Daily class points',detail:part.category?`${part.rating} · Saved school day`:'Saved school day',when});
    }
  }
  for(const p of Object.values(state.root.redemptions||{})){
    const cost=Number(p?.cost||0);if(!cost)continue;
    const rewardName=state.root.rewards?.[p.rewardId]?.name||'Reward';
    const requested=typeof p.requestedAt==='number'?p.requestedAt:(Date.parse(p.requestedAt||'')||0);
    if(requested)rows.push({amount:-cost,title:`Reward requested — ${rewardName}`,detail:p.status||'requested',when:requested});
    if(p.status==='declined'||p.status==='canceled'||p.status==='refunded'){
      const reviewed=historyTime(p.status==='refunded'?(p.refundedAt||p.reviewedAt):p.reviewedAt);
      if(reviewed)rows.push({amount:cost,title:`Points returned — ${rewardName}`,detail:p.status==='canceled'?'You canceled this request':p.status==='refunded'?'Refund approved by your teacher':'Request declined',when:reviewed});
    }
  }
  for(const c of Object.values(state.root.contributions||{})){
    if(!c||!c.refundedAt)continue;
    const amount=Math.abs(Number(c.refundedAmount??c.amount??0));if(!amount)continue;
    rows.push({amount,title:`Points returned — ${c.rewardName||'Class reward'}`,detail:'Refund approved by your teacher',when:historyTime(c.refundedAt)});
  }
  return rows.sort((a,b)=>b.when-a.when);
}
function pointHistoryHTML(){
  const rows=pointHistoryRows(),acct=pointAccountTotals();
  return `<section class="panel points-history-panel"><div class="points-history-head"><div><h2>⭐ Points History</h2><p>Total Points ${acct.totalPoints} ★ · Redeemed ${acct.redeemed} ★ · Current Balance ${acct.currentBalance} ★</p></div><strong>${acct.currentBalance} ★</strong></div>${rows.length?`<div class="points-history-list">${rows.map(r=>`<article class="points-history-row"><div><b>${e(r.title)}</b>${r.detail?`<small>${e(r.detail)}</small>`:''}<small>${r.when?e(new Date(r.when).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})):''}</small></div><strong class="points-history-amount ${r.amount<0?'negative':'positive'}">${r.amount>0?'+':''}${r.amount} ★</strong></article>`).join('')}</div>`:'<p>No point activity yet.</p>'}</section>`;
}
function progressHTML(){
  const hist=history(),cats=['Davening','Learning','Participation'];
  return `${pointHistoryHTML()}<section class="panel"><h2>Daily History</h2>${hist.length?`<div class="historytable"><div class="historyrow historyhead"><span>Date</span>${cats.map(c=>`<span>${c}</span>`).join('')}<span>Points earned</span></div>${hist.map(d=>`<div class="historyrow ${d.status==='absent'?'absentrow':''}"><strong>${e(C.formatDate(d.date))}</strong>${d.status==='absent'?`<span>Absent</span><span>—</span><span>—</span><span>0 ★</span>`:cats.map(c=>{const r=d.ratings[c]||'—';return `<span><b class="ratingpill ${C.ratingClass(r)}">${e(r)}</b></span>`}).join('')+`<span class="points-pill">${d.points} ★</span>`}</div>`).join('')}</div>`:'<p>No saved school days yet.</p>'}</section>`;
}
function rewardsHTML(){
  const balance=state.serverRewardBalance!==null?Number(state.serverRewardBalance):(Number(state.student.rewardBalance)||0),
        storeOpen=isStoreOpen(),
        personalRewards=Object.values(state.root.rewards||{}).filter(r=>(state.teacherStore?(r.ownerClassId===state.storeClassId||r.ownerClassIds?.[state.storeClassId]===true):(!r.ownerClassId||r.ownerClassId===state.storeClassId||r.ownerClassIds?.[state.storeClassId]===true))&&r.active!==false&&String(r.rewardType||'personal')!=='class'&&String(r.rewardType||'personal')!=='class-migrated').sort((a,b)=>(a.cost||0)-(b.cost||0)),
        goals=(state.classGoals||[]).filter(g=>g.active!==false).sort((a,b)=>(a.perStudentCost||0)-(b.perStudentCost||0)||(a.name||'').localeCompare(b.name||'')),
        byCost={};
  personalRewards.forEach(r=>(byCost[r.cost]??=[]).push(r));
  const personalCards=personalRewards.map(r=>{const rewardOpen=r.available!==false,canAfford=balance>=Number(r.cost||0),cd=personalCooldown(r),disabled=state.busy||!storeOpen||!rewardOpen||cd.active||!canAfford||r.quantity===0,buttonText=!storeOpen?'Store closed':!rewardOpen?'Closed':cd.active?cd.label:r.quantity===0?'Unavailable':'Buy',need=Math.max(0,Number(r.cost||0)-balance),message=!rewardOpen?'Not available right now':cd.active?'':canAfford?'':`You need ${need} more ★`,picBg=r.color&&String(r.color).toLowerCase()!=='#f3f1ff'?` style="background:${e(r.color)}"`:'';return `<article class="reward-card prize-card ${rewardOpen&&!cd.active?'reward-open':'reward-closed'}"><div class="prize-pic"${picBg}><span>${e(r.icon||'🎁')}</span></div><h3>${e(r.name)}</h3><div class="prize-price">⭐ ${Number(r.cost)||0} points</div><p class="reward-status ${canAfford&&rewardOpen&&!cd.active?'ok':'wait'}">${e(message)}</p>${Number(r.cooldownDays)>0?`<small class="prize-note">Can be bought once every ${Number(r.cooldownDays)} day${Number(r.cooldownDays)===1?'':'s'}</small>`:''}<button class="primary bigbtn buy-btn" data-redeem="${e(r.id)}" ${disabled?'disabled':''}>${e(buttonText)}</button></article>`}).join('');
  const classCards=goals.length?goals.map(g=>classGoalCard(g)).join(''):'<div class="class-goals-empty">No class rewards are available yet.</div>';
  const activity=myActivityRows();
  const storeIcon='<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><path d="M8 24 14 8h36l6 16z" fill="#fff"/><path d="M14 8h9l-3 16H8zM32 8h9l3 16H29zM50 8h-3l5 16h4z" fill="#ef4b5f"/><path d="M8 24h48c0 5-4 8-8 8s-8-3-8-8c0 5-4 8-8 8s-8-3-8-8c0 5-4 8-8 8s-8-3-8-8z" fill="#fff"/><rect x="12" y="32" width="40" height="24" rx="3" fill="#ffd1dc" stroke="#ef4b5f" stroke-width="3"/><path d="m32 33 3.5 7.2 7.9 1.1-5.7 5.5 1.4 7.8L32 50.8l-7.1 3.8 1.4-7.8-5.7-5.5 7.9-1.1z" fill="#ffc83d" stroke="#d99a00" stroke-width="2" stroke-linejoin="round"/></svg>';
  return `<section class="prize-hero"><div class="prize-hero-title"><span class="prize-hero-icon">${storeIcon}</span><h2>Prize Store</h2></div><div class="prize-points-pill"><span>⭐</span><b>${balance}</b> points</div></section>
  <section class="prize-banner ${storeOpen?'open':'closed'}"><span class="prize-open-pill">🏪 Store is ${storeOpen?'OPEN':'CLOSED'}</span><span class="prize-banner-text">${storeOpen?'Spend your points on a prize!':'Come back when your teacher opens the store.'}</span></section>
  ${islandCoinsHTML(balance)}
  <section class="reward-store-section personal-store"><div class="rewardgrid studentrewards">${personalCards||'<p>No personal rewards are available right now.</p>'}</div></section>
  <section class="reward-store-section class-store"><div class="reward-store-heading"><span class="store-kind-icon">👥</span><div><h2>Class Prizes</h2><p>Everyone adds points. Watch the bar fill up!</p></div></div><div class="class-goal-store-grid">${classCards}</div></section>
  <section class="panel"><h2>My purchases &amp; contributions</h2><p class="cancel-note">Changed your mind? A personal request can be canceled right away until your teacher approves it. For anything else, tap <b>Ask for refund</b> — your points come back once your teacher approves.</p><div class="purchasehistory">${activity.length?activity.map(activityRowHTML).join(''):'<p>No purchases or contributions yet.</p>'}</div></section>`;
}
// REFUND REQUESTS - 2026-10-08
function refundFor(key){return state.root?.refundRequests?.[key]||null}
function myActivityRows(){
  const rows=[];
  for(const [key,p0] of Object.entries(state.root?.redemptions||{})){
    const p=p0||{};
    rows.push({kind:'purchase',key,cancelKey:key,name:state.root.rewards?.[p.rewardId]?.name||'Reward',type:'Personal reward',cost:Number(p.cost)||0,status:String(p.status||'pending'),reason:String(p.declineReason||''),when:historyTime(p.requestedAt)});
  }
  // The server history also lists every class contribution. If the direct read of the contribution
  // records is blocked or empty, fall back to it so a boy never sees his contributions vanish.
  const contributions={...(state.root?.contributions||{})};
  for(const h of state.activityPointHistory||[]){
    if(String(h?.source||'')!=='class-reward-contribution'||!h.id||contributions[h.id])continue;
    contributions[h.id]={amount:Math.abs(Number(h.actualAmount??h.amount??0)),rewardName:h.rewardName,modeNames:h.modeNames,createdAt:h.createdAt,refundedAt:h.refundedAt||null,refundedAmount:h.refundedAmount};
  }
  for(const [key,c0] of Object.entries(contributions)){
    const c=c0||{},modes=Array.isArray(c.modeNames)&&c.modeNames.length?` — ${c.modeNames.join(', ')}`:'';
    rows.push({kind:'contribution',key,name:`${c.rewardName||'Class reward'}${modes}`,type:'Class contribution',cost:Math.abs(Number(c.amount)||0),status:c.refundedAt?'refunded':'contributed',when:historyTime(c.createdAt)});
  }
  return rows.filter(r=>r.cost>0).sort((a,b)=>b.when-a.when);
}
function activityRowHTML(r){
  const rr=refundFor(r.key),busy=state.busy?'disabled':'';
  const labels={pending:'Refund requested',processing:'Refund in progress',approved:'Refunded',declined:'Refund declined'};
  let action='';
  if(r.kind==='purchase'&&r.status==='pending')action=`<button class="ghost cancel-request" data-cancel-request="${e(r.cancelKey)}" ${busy}>Cancel</button>`;
  else if(['declined','canceled','refunded'].includes(r.status))action='';
  else if(rr)action=`<mark class="badge refund-${e(rr.status)}">${e(labels[rr.status]||rr.status)}</mark>${rr.status==='pending'?`<button class="ghost cancel-request" data-refund-withdraw="${e(r.key)}" ${busy}>Never mind</button>`:''}`;
  else action=`<button class="ghost cancel-request" data-refund-request="${e(r.kind)}|${e(r.key)}" ${busy}>Ask for refund</button>`;
  const when=r.when?new Date(r.when).toLocaleDateString('en-US',{month:'short',day:'numeric'}):'';
  const buyLabels={pending:'Pending',ready:'Approved',collected:'Given',declined:'Declined',canceled:'Canceled',refunded:'Refunded'};
  const shown=r.kind==='purchase'?(buyLabels[r.status]||r.status):r.status;
  const note=r.kind==='purchase'&&r.status==='pending'?'Waiting for your teacher — your points are held, not spent yet':(r.kind==='purchase'&&r.status==='declined'&&r.reason?`Your teacher says: ${r.reason}`:'');
  return `<article><b>${e(r.name)}<small style="display:block;font-weight:400;opacity:.7">${e(r.type)}${when?` · ${e(when)}`:''}${note?` · ${e(note)}`:''}</small></b><span>${r.cost} ★</span><mark class="badge ${e(r.status)}">${e(shown)}</mark>${action}</article>`;
}
async function requestRefund(kind,key){
  const row=myActivityRows().find(r=>r.kind===kind&&r.key===key);
  if(!row){C.toast('Could not find that item.','error');return}
  if(refundFor(key)){C.toast('You already asked for a refund on this one.','error');return}
  const reason=prompt(`Ask your teacher to give back ${row.cost} ★ for ${row.name}?\n\nYou can add a short reason (optional), then press OK.`,'');
  if(reason===null)return;
  const record={kind,itemKey:key,status:'pending'};
  const why=String(reason||'').trim().slice(0,200);if(why)record.reason=why;
  if(teacherPreview){state.root.refundRequests[key]={...record,requestedAt:Date.now()};render();C.toast('Preview: refund request shown — nothing was sent.');return}
  if(state.busy)return;
  state.busy=true;renderTab();
  try{
    await db.ref(`${ROOT}/refundRequests/${state.studentId}/${key}`).set({...record,requestedAt:firebase.database.ServerValue.TIMESTAMP});
    C.toast('Refund requested — your teacher will review it.');
  }catch(err){console.error(err);C.toast('Could not send the refund request. Please tell your teacher.','error')}
  finally{state.busy=false;renderTab()}
}
async function withdrawRefund(key){
  const rr=refundFor(key);
  if(!rr||rr.status!=='pending'){C.toast('That refund request can no longer be changed.','error');return}
  if(!confirm('Take back your refund request?'))return;
  if(teacherPreview){delete state.root.refundRequests[key];render();return}
  if(state.busy)return;
  state.busy=true;renderTab();
  try{await db.ref(`${ROOT}/refundRequests/${state.studentId}/${key}`).remove();C.toast('Refund request taken back.')}
  catch(err){console.error(err);C.toast('Could not change that request — your teacher may already be reviewing it.','error')}
  finally{state.busy=false;renderTab()}
}
function commentsHTML(){
  const rows=Object.values(state.root.comments||{}).filter(c=>c.visibleToStudent!==false).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  return `<section class="panel"><h2>Teacher comments</h2><div class="commentlist">${rows.length?rows.map(c=>`<article><p>${e(c.body)}</p><small>${e(C.formatDate((c.createdAt||'').slice(0,10)))}</small></article>`).join(''):'<p>No comments yet.</p>'}</div></section>`;
}
function bindClassContributionButtons(){
  document.querySelectorAll('[data-class-contribute]').forEach(b=>b.onclick=()=>contributeClassReward(b.dataset.classContribute,b.dataset.input,b));
}
function bindTab(){if(state.tab==='Rewards'){document.querySelectorAll('[data-coin-points]').forEach(b=>b.onclick=()=>tradeForCoins(Number(b.dataset.coinPoints)));document.querySelectorAll('[data-redeem]').forEach(b=>b.onclick=()=>redeem(b.dataset.redeem));document.querySelectorAll('[data-cancel-request]').forEach(b=>b.onclick=()=>cancelRequest(b.dataset.cancelRequest));document.querySelectorAll('[data-refund-request]').forEach(b=>b.onclick=()=>{const [k,key]=b.dataset.refundRequest.split('|');requestRefund(k,key)});document.querySelectorAll('[data-refund-withdraw]').forEach(b=>b.onclick=()=>withdrawRefund(b.dataset.refundWithdraw));bindClassContributionButtons()}}
async function contributeClassReward(rewardId,inputId,buttonEl){
  if(teacherPreview){C.toast('Teacher preview: no points contributed.');return;}
  if(state.busy)return;
  const storeOpen=isStoreOpen();
  if(!storeOpen){C.toast('The Prize Store is closed right now.','error');return}
  const goal=(state.classGoals||[]).find(g=>g.rewardId===rewardId);
  if(goal?.available===false){C.toast('That class reward is closed right now.','error');return}
  if(String(goal?.status||'')==='cooldown'||timeMs(goal?.cooldownUntil)>Date.now()){C.toast(`Gimkit is available again in ${cooldownText(goal.cooldownUntil)}.`,'error');return}
  const input=document.getElementById(inputId),amount=Math.floor(Number(input?.value||0));
  if(!Number.isFinite(amount)||amount<1){C.toast('Enter how many points you want to contribute.','error');return}
  const allowed=Math.max(0,Math.min(spendableRewardBalance(),Number(goal?.remainingStudentCap||0),goal?.modeVoting?Number.MAX_SAFE_INTEGER:Number(goal?.remainingGoal||0)));
  if(amount>allowed){C.toast(`You can contribute up to ${allowed} points to this goal right now.`,'error');return}
  let modeIds=[];
  if(goal?.modeVoting){
    const card=buttonEl?.closest('.class-goal-card');
    modeIds=[...(card?.querySelectorAll('[data-gimkit-mode]:checked')||[])].map(x=>x.dataset.gimkitMode);
    if(!modeIds.length){C.toast('Choose at least one Gimkit mode first.','error');return}
  }
  state.busy=true;render();
  try{
    const j=await classRewardsApi('contribute-class-reward',{classRewardId:rewardId,amount,modeIds});
    clearContributionForms(rewardId);
    if(j.goal)state.classGoals=(state.classGoals||[]).map(g=>g.rewardId===rewardId?j.goal:g);
    else {const status=await loadClassRewardStatus();state.classGoals=status.goals;state.storeOpen=status.storeOpen;}
    if(Number.isFinite(Number(j.balance))){state.serverRewardBalance=Math.max(0,Number(j.balance));state.student.rewardBalance=Number(j.balance);if(state.root?.student)state.root.student.rewardBalance=Number(j.balance)}
    state.activityPointHistory=await loadActivityPointHistory().catch(()=>state.activityPointHistory);
    if(j.winner)C.toast(`🎉 ${j.winner.name||'A Gimkit mode'} won! The other mode bars will carry over.`);
    else C.toast(goal?.modeVoting?`${amount} points added to your Gimkit choices!`:`${amount} points added to ${goal?.name||'the class goal'}!`);
  }catch(err){C.toast(err.message||String(err),'error')}
  finally{state.busy=false;render()}
}
function withTimeout(p,ms,msg){return Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej(new Error(msg)),ms))])}
async function redeem(rewardId){
  if(teacherPreview){
    const reward=state.root.rewards[rewardId],cost=Number(reward?.cost)||0;
    if(cost>state.serverRewardBalance){C.toast('Not enough sample points.','error');return;}
    state.serverRewardBalance-=cost;state.student.rewardBalance=state.serverRewardBalance;
    state.root.redemptions['preview_'+Date.now()]={rewardId,cost,status:'pending'};
    render();C.toast('Preview request added — no real request sent.');return;
  }
  const storeOpen=isStoreOpen();
  if(!storeOpen){C.toast('The Prize Store is closed for purchases right now.','error');return}
  const reward=state.root?.rewards?.[rewardId];
  if(reward?.available===false){C.toast('That reward is closed right now.','error');return}
  const cd=personalCooldown(reward);
  if(cd.active){C.toast(cd.label,'error');return}
  if(state.busy)return;
  state.busy=true;renderTab();
  try{
    const user=auth.currentUser;
    if(!user)throw new Error('Please sign in again.');
    const token=await withTimeout(user.getIdToken(),15000,'Could not check your sign-in. Check your connection and try again.');
    const r=await fetch(C.REDEEM_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({rewardId}),signal:AbortSignal.timeout(25000)});
    const j=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(j.error||'Could not request reward');
    C.toast('Reward requested!');
    // Free the buttons right away; refreshing the list must never keep them frozen.
    state.busy=false;
    load().catch(()=>{}).finally(()=>renderTab());
  }catch(err){C.toast(err&&err.name==='TimeoutError'?'That took too long. Check My purchases to see if it went through, then try again.':(err.message||String(err)),'error')}
  finally{state.busy=false;renderTab()}
}
// An in-page question instead of the browser's confirm(): a Chromebook or browser that blocks pop-up dialogs answers
// confirm() with "no" at once, which made Cancel look like it did nothing.
function askYesNo(message,yesLabel='Yes',noLabel='No, keep it'){
  return new Promise(resolve=>{
    const wrap=document.createElement('div');wrap.id='prizeAskBox';wrap.setAttribute('role','alertdialog');wrap.setAttribute('aria-label',message);
    wrap.style.cssText='position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:20px';
    const box=document.createElement('div');box.style.cssText='background:#fff;color:#0f172a;border-radius:16px;padding:22px;max-width:420px;width:100%;box-shadow:0 18px 45px rgba(0,0,0,.3);font:600 17px system-ui,sans-serif';
    const text=document.createElement('p');text.textContent=message;text.style.cssText='margin:0 0 18px;line-height:1.4';
    const row=document.createElement('div');row.style.cssText='display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap';
    const done=v=>{wrap.remove();resolve(v)};
    const no=document.createElement('button');no.type='button';no.textContent=noLabel;no.className='ghost';no.onclick=()=>done(false);
    const yes=document.createElement('button');yes.type='button';yes.id='prizeAskYes';yes.textContent=yesLabel;yes.onclick=()=>done(true);
    row.append(no,yes);box.append(text,row);wrap.append(box);document.body.append(wrap);yes.focus();
  });
}
async function cancelRequest(requestId){
  const item=state.root?.redemptions?.[requestId]||Object.values(state.root?.redemptions||{}).find(p=>p&&p.id===requestId);
  if(!item||String(item.status||'pending')!=='pending'){C.toast('That request can no longer be canceled.','error');return}
  const rewardName=state.root?.rewards?.[item.rewardId]?.name||'this reward',cost=Number(item.cost)||0;
  if(state.busy||document.getElementById('prizeAskBox'))return;
  if(!await askYesNo(`Cancel your request for ${rewardName}? ${cost} ★ will go back to your balance.`,'Yes, cancel it'))return;
  if(teacherPreview){
    item.status='canceled';item.reviewedAt=Date.now();
    state.serverRewardBalance+=cost;state.student.rewardBalance=state.serverRewardBalance;
    render();C.toast('Preview request canceled — nothing real changed.');return;
  }
  if(state.busy)return;
  state.busy=true;renderTab();
  try{
    const user=auth.currentUser;
    if(!user)throw new Error('Please sign in again.');
    const token=await withTimeout(user.getIdToken(),15000,'Could not check your sign-in. Check your connection and try again.');
    const r=await fetch(C.CANCEL_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({requestId}),signal:AbortSignal.timeout(25000)});
    const j=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(j.error||'Could not cancel that request');
    C.toast(`Request canceled — ${cost} ★ returned.`);
    state.busy=false;
    load().catch(()=>{}).finally(()=>renderTab());
  }catch(err){C.toast(err.message||String(err),'error')}
  finally{state.busy=false;renderTab()}
}
function showBlocked(){$('#blockedView').classList.remove('hidden');$('#loginView').classList.add('hidden');$('#portalView').classList.add('hidden')}

if($('#loginForm'))$('#loginForm').addEventListener('submit',login);
$('#logoutBtn').onclick=async()=>{
  if(teacherPreview){location.href='../index.html';return;}
  // Leave Student Rewards only; the Fun Torah Tools login stays active.
  await auth.signOut();
  location.href='../index.html';
};

auth.onAuthStateChanged(async user=>{
  try{
  if(await openTeacherPreview())return;
  if(!await websiteEnabled()){showBlocked();if(user)await auth.signOut();return}
  if(!user){
    state.studentId='';state.student=null;
    $('#portalView').classList.add('hidden');
    $('#blockedView').classList.add('hidden');
    $('#loginView').classList.remove('hidden');
    if($('#homeSignInNote'))$('#homeSignInNote').textContent='Sign in on Fun Torah Tools first.';
    if($('#homeSignInLink'))$('#homeSignInLink').style.display='';
    return;
  }
  const token=await user.getIdTokenResult();
  const sharedId=sessionStorage.getItem('b3Games_studentId');
  if(sharedId&&token.claims.b3StudentId!==sharedId){$('#portalView').classList.add('hidden');return;}
  const sid=token.claims.studentRewardsStudentId;
  if(!sid){await auth.signOut();return}
  state.studentId=String(sid);
  await load();
  }catch(error){$('#loginView').classList.remove('hidden');$('#homeSignInNote').textContent=error.message||'Could not load Student Rewards. Refresh and try again.';$('#homeSignInLink').style.display='';}
});
setTimeout(trySharedB3Login,0);
setInterval(async()=>{if(document.hidden||teacherPreview)return;try{if(!await websiteEnabled())showBlocked()}catch(error){console.warn('Rewards access check failed',error)}},15000);
setInterval(()=>{if(state.tab==='Rewards'&&state.root&&!state.busy)renderTab()},60000);
})();
