const test=require('node:test'),assert=require('node:assert/strict');
const {makeService,defaults}=require('../backend/functions/yiddish-service/core.cjs');
const {claimTeacher}=require('../backend/functions/teacher-claim-core.cjs');
function setup(classId='alpha',{storyGranted=true}={}){
 const profile={name:'Same Name',passcode:'1234',active:true};
 const config=defaults();config.unlocked=classId==='et'?{et:1,wt:0}:{[classId]:1};config.sections[0].verified=true;
 const data={['b3Games/students/student_unique/profile']:profile,['b3Games/students/student_unique/memberships']:{a:{workspaceId:'b3-2026',classId,active:true}},['b3Games/workspaces/b3-2026/classes/'+classId]:{active:true,members:{student_unique:{name:'Same Name',active:true}},toolGrants:{yiddish:true}},[classId==='et'?'yiddishPrivate/config':'yiddishPrivate/classes/b3-2026/'+classId+'/config']:config,'b3Games/siteSettings':{classAccess:{et:{mode:'open'}}}};
 if(storyGranted&&!['et','wt'].includes(classId))data['b3Games/workspaces/b3-2026/contentGrants/'+classId+'/yiddishWineMerchant']=true;
 const store={get:async p=>data[p]??null,set:async(p,v)=>data[p]=v,tx:async(p,f)=>{const v=f(structuredClone(data[p]??null));if(v!==undefined)data[p]=v},update:async changes=>Object.assign(data,changes)};
 return {data,store,service:makeService(store,async token=>token==='owner'?{uid:'owner',email:'simcha5770@gmail.com',email_verified:true}:{uid:'teacher',email:'teacher@test',email_verified:true})};
}
async function login(x,classId='alpha',pin='1234'){return x.service({action:'login',studentId:'student_unique',classId,pin})}
test('Yiddish accepts central individual passcodes and rejects old shared PIN',async()=>{const x=setup();await assert.rejects(login(x,'alpha','5770'),/individual passcode/);assert.ok((await login(x)).token)});
test('blocked student is denied with an existing Yiddish session',async()=>{const x=setup(),{token}=await login(x);x.data['b3Games/students/student_unique/profile'].active=false;await assert.rejects(x.service({action:'status',token}),/turned off/)});
test('changed passcode invalidates a previously issued session',async()=>{const x=setup(),{token}=await login(x);x.data['b3Games/students/student_unique/profile'].passcode='9999';await assert.rejects(x.service({action:'status',token}),/passcode changed/)});
test('class tool revocation blocks Yiddish sessions',async()=>{const x=setup(),{token}=await login(x);x.data['b3Games/workspaces/b3-2026/classes/alpha'].toolGrants.yiddish=false;await assert.rejects(x.service({action:'status',token}),/closed/)});

test('individual Yiddish restriction blocks existing sessions and can be restored',async()=>{
 for(const classId of ['alpha','et']){
  const x=setup(classId),{token}=await login(x,classId),member=x.data['b3Games/workspaces/b3-2026/classes/'+classId].members.student_unique;
  member.toolAccess={yiddish:false};await assert.rejects(x.service({action:'status',token}),/turned off Yiddish/);
  delete member.toolAccess.yiddish;await x.service({action:'status',token});
 }
});
test('Yiddish rounds support retried answers without advancing twice',async()=>{const x=setup(),{token}=await login(x),{round}=await x.service({action:'start',token,group:0});const body={action:'answer',token,roundId:round.id,index:0,answer:round.question.wordId,requestId:'12345678-1234-1234-1234-123456789012'};const first=await x.service(body),retry=await x.service(body);assert.equal(first.round.index,1);assert.deepEqual(retry,first);assert.ok(x.data['yiddishPrivate/classes/b3-2026/alpha/students/student_unique']);assert.equal(x.data['yiddishPrivate/students/student_unique'],undefined)});
test('B3 retains its legacy progress path with individual passcodes',async()=>{const x=setup('et'),{token}=await login(x,'et');await x.service({action:'start',token,group:0});assert.ok(x.data['yiddishPrivate/students/student_unique'])});
test('teacher cannot load another class Yiddish progress',async()=>{const x=setup();x.data['b3Games/workspaces/b3-2026/teachers/teacher']={active:true,classIds:{beta:true}};await assert.rejects(x.service({action:'teacherLoad',idToken:'teacher',classId:'alpha'}),/not assigned/)});
test('teacher claim preserves class assignments and records UID metadata',async()=>{const x=setup();x.data['b3Games/workspaces/b3-2026/teacherInvites']={inv:{email:'teacher@test',name:'Teacher',active:true,role:'admin',classIds:{alpha:true,'*':true}}};const r=await claimTeacher(x.store,{uid:'new',email:'teacher@test',email_verified:true,firebase:{sign_in_provider:'google.com'}});assert.equal(r.role,'teacher');assert.deepEqual(r.classIds,['alpha']);assert.equal(x.data['b3Games/workspaces/b3-2026/teachers/new'].inviteId,'inv');assert.equal(x.data['b3Games/workspaces/b3-2026/teacherInvites/inv/claimedUid'],'new')});
test('teacher claim rejects unverified or disabled accounts',async()=>{const x=setup();await assert.rejects(claimTeacher(x.store,{uid:'new',email:'teacher@test',email_verified:false}),/verified/);x.data['b3Games/workspaces/b3-2026/teachers/new']={active:false};await assert.rejects(claimTeacher(x.store,{uid:'new',email:'teacher@test',email_verified:true,firebase:{sign_in_provider:'google.com'}}),/disabled/)});

test('Yiddish rejects an explicitly selected class outside the membership',async()=>{const x=setup();await assert.rejects(login(x,'beta'),/Choose an active class/)});
test('Yiddish keeps a previous round usable after a second tab starts another',async()=>{const x=setup(),{token}=await login(x);const first=await x.service({action:'start',token,group:0});await x.service({action:'start',token,group:0});const answer=await x.service({action:'answer',token,roundId:first.round.id,index:0,answer:first.round.question.wordId,requestId:'12345678-1234-1234-1234-123456789012'});assert.equal(answer.round.index,1);assert.equal(answer.round.id,first.round.id)});
test('Yiddish accepts legacy persisted rounds missing result bookkeeping',async()=>{const x=setup('et'),{token}=await login(x,'et'),{round}=await x.service({action:'start',token,group:0});const saved=x.data['yiddishPrivate/students/student_unique'];delete saved.round.results;delete saved.round.responses;const answer=await x.service({action:'answer',token,roundId:round.id,index:0,answer:round.question.wordId,requestId:'12345678-1234-1234-1234-123456789012'});assert.equal(answer.round.index,1)});
function legacySetup(oldRow){const x=setup('et');delete x.data['b3Games/students/student_unique/profile'].passcode;if(oldRow)x.data['posukPractice/allowedStudents/student_unique']=oldRow;return x}
test('ET/WT student without a central passcode can use their individual legacy passcode',async()=>{const x=legacySetup({name:'Same Name',passcode:'4321'});await assert.rejects(login(x,'et','1234'),/individual passcode/);const {token}=await login(x,'et','4321');assert.ok((await x.service({action:'status',token})).student)});
test('legacy fallback never accepts the shared 5770 default or a missing/blocked legacy row',async()=>{for(const row of [{name:'Same Name'},{name:'Same Name',passcode:'5770'},{name:'Same Name',passcode:'4321',active:false},null]){const x=legacySetup(row);await assert.rejects(login(x,'et',row?.passcode||'5770'),/individual passcode/)}});
test('legacy fallback does not apply to new classes',async()=>{const x=setup('alpha');delete x.data['b3Games/students/student_unique/profile'].passcode;x.data['posukPractice/allowedStudents/student_unique']={name:'Same Name',passcode:'4321'};await assert.rejects(login(x,'alpha','4321'),/individual passcode/)});
test('setting a central passcode replaces the legacy one and ends old sessions',async()=>{const x=legacySetup({name:'Same Name',passcode:'4321'}),{token}=await login(x,'et','4321');x.data['b3Games/students/student_unique/profile'].passcode='8888';await assert.rejects(x.service({action:'status',token}),/passcode changed/);await assert.rejects(login(x,'et','4321'),/individual passcode/);assert.ok((await login(x,'et','8888')).token)});
test('Yiddish uses the private passcode when one exists',async()=>{const x=setup();x.data['b3Private/passcodes/student_unique']={passcode:'6543'};await assert.rejects(login(x,'alpha','1234'),/individual passcode/);assert.ok((await login(x,'alpha','6543')).token)});

test('a new class without the admin story grant sees nothing open and cannot practice',async()=>{const x=setup('alpha',{storyGranted:false}),{token}=await login(x);const st=await x.service({action:'status',token});assert.equal(st.noStory,true);assert.equal(st.config.unlocked.alpha,0);assert.deepEqual(st.progress,{});await assert.rejects(x.service({action:'start',token,group:0}),/does not have a Yiddish story/)});
test('teacher of a class without the story grant cannot save lesson settings',async()=>{const x=setup('alpha',{storyGranted:false});x.data['b3Games/workspaces/b3-2026/teachers/teacher']={active:true,classIds:{alpha:true}};const r=await x.service({action:'teacherLoad',idToken:'t',classId:'alpha'});assert.equal(r.storyGranted,false);await assert.rejects(x.service({action:'teacherSave',idToken:'t',classId:'alpha',config:r.config}),/has not given this class/)});
test('admin story grant opens Yiddish for a new class',async()=>{const x=setup('alpha'),{token}=await login(x);const st=await x.service({action:'status',token});assert.equal(st.noStory,undefined);assert.ok((await x.service({action:'start',token,group:0})).round)});
test('B3 classes keep the story without any grant',async()=>{const x=setup('et',{storyGranted:false}),{token}=await login(x,'et');const st=await x.service({action:'status',token});assert.equal(st.noStory,undefined)});
test('Yiddish: dozens of correct classroom logins from one address never lock anyone out (issue 421)',async()=>{const x=setup();for(let i=0;i<60;i++)assert.ok((await login(x)).token)});
test('Yiddish: repeated wrong passcodes are still locked out, even for the right passcode afterwards',async()=>{const x=setup();for(let i=0;i<8;i++)await assert.rejects(login(x,'alpha','0000'),/individual passcode/);await assert.rejects(login(x,'alpha','1234'),/Too many sign-in attempts/)});
test('Yiddish follows a locked class timed unlock and starred tool, and closes again when they run out',async()=>{
 const x=setup(),{token}=await login(x),cls=x.data['b3Games/workspaces/b3-2026/classes/alpha'];
 cls.siteEnabled=false;cls.access={mode:'locked'};
 await assert.rejects(x.service({action:'status',token}),/closed/,'locked class: closed');
 cls.access={mode:'locked',openUntil:Date.now()+60000};
 assert.ok(await x.service({action:'status',token}),'a timed unlock opens it');
 cls.access={mode:'locked',openUntil:Date.now()-1000};
 await assert.rejects(x.service({action:'status',token}),/closed/,'when the time is up it is closed again');
 cls.access={mode:'locked',stars:{yiddish:Date.now()+60000}};
 assert.ok(await x.service({action:'status',token}),'a starred tool stays open while the class is locked');
});
// 16 Dec 2026, B3 ET: the teacher pressed "Allow now" on Yiddish during the class lock. The page let the boys in, but this server refused every one of them.
test('Allow now lets Yiddish through the class lock on the server too (B3 ET class times and a platform class)',async()=>{
 const always=Object.fromEntries(['sun','mon','tue','wed','thu','fri','sat'].map(d=>[d,[{start:'00:00',end:'12:00'},{start:'12:00',end:'00:00'}]]));
 for(const classId of ['et','alpha']){
  const x=setup(classId),{token}=await login(x,classId),cls=x.data['b3Games/workspaces/b3-2026/classes/'+classId],item='multiplayerCenter/workspaces/b3-2026/classes/'+classId+'/itemAccess';
  const settings=x.data['b3Games/siteSettings'],status=()=>x.service({action:'status',token});
  if(classId==='et')settings.classAccess.et={mode:'auto',lockWindows:always};else{cls.siteEnabled=false;cls.access={mode:'locked'}}
  await assert.rejects(status(),/closed for your class/,classId+': locked, nothing allowed');
  x.data[item]={allowUntil:{halacha:Date.now()+60000},openUntil:{yiddish:Date.now()+60000}};
  await assert.rejects(status(),/closed for your class/,classId+': another tool allowed, or the normal open list, does not open Yiddish');
  x.data[item]={allowUntil:{yiddish:Date.now()+60000}};
  assert.ok((await status()).student,classId+': allowed');
  assert.ok((await x.service({action:'start',token,group:0})).round,classId+': he can practice, not only look');
  settings.siteEnabled=false;
  await assert.rejects(status(),/closed for your class/,classId+': the emergency lock still wins');
  delete settings.siteEnabled;
  if(classId==='et')settings.classGames={et:{yiddish:false}};else cls.toolGrants.yiddish=false;
  await assert.rejects(status(),/closed for your class/,classId+': a tool switched off for the class still wins');
  if(classId==='et')delete settings.classGames;else cls.toolGrants.yiddish=true;
  x.data[item]={allowUntil:{yiddish:Date.now()-1000}};
  await assert.rejects(status(),/closed for your class/,classId+': closed again when the time is up');
 }
});
