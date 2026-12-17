'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {manageClassAccess,CLASS_TOOL_GRANTS}=require('../backend/functions/class-access-core.cjs');
const settings=()=>({classAccess:{et:{mode:'auto',lockWindows:Object.fromEntries(['sun','mon','tue','wed','thu','fri','sat'].map(d=>[d,[]]))},wt:{mode:'locked',lockWindows:{}}},classGames:{et:{quiz:true},wt:{quiz:false}},classLockedGameOverride:{et:'',wt:'keep'},classLockedGameOverrideUntil:{et:{},wt:{keep:1}}});
function store({assigned=['et'],admin=null}={}){
 const data={settings:settings(),writes:[],classes:{et:{active:true},wt:{active:true}},teacher:{active:true,classIds:Object.fromEntries(assigned.map(id=>[id,true]))},admin};
 return {data,get:async p=>p==='b3Games/admins/u'?data.admin:p==='b3Games/workspaces/b3-2026/teachers/u'?data.teacher:data.classes[p.split('/').pop()],update:async u=>data.writes.push(u),updateSettings:async mutate=>{const next=mutate(structuredClone(data.settings));if(!next)return{committed:false};data.settings=next;return{committed:true}}};
}
const identity={uid:'u',email:'teacher@example.com',email_verified:true};
test('assigned teacher updates only ET mode and preserves WT and its schedule',async()=>{
 const s=store();await manageClassAccess(s,identity,{classId:'et',action:'mode',mode:'locked'});
 assert.equal(s.data.settings.classAccess.et.mode,'locked');assert.equal(s.data.settings.classAccess.wt.mode,'locked');assert.equal(s.data.settings.classGames.wt.quiz,false);
});
test('teacher cannot write an unassigned class even when requesting a valid class id',async()=>{
 const s=store();await assert.rejects(manageClassAccess(s,identity,{classId:'wt',action:'mode',mode:'open'}),{code:403});assert.equal(s.data.writes.length,0);
});
test('revoked or inactive assignment fails closed',async()=>{
 const s=store();s.data.teacher.active=false;
 await assert.rejects(manageClassAccess(s,identity,{classId:'et',action:'platform',mode:'locked'}),{code:403});
});
test('assigned teacher can set schedule and stars only for assigned class',async()=>{
 const s=store();const windows=Object.fromEntries(['sun','mon','tue','wed','thu','fri','sat'].map(d=>[d,[{start:'08:30',end:'09:15'}]]));
 await manageClassAccess(s,identity,{classId:'et',action:'lockWindows',lockWindows:windows});
 await manageClassAccess(s,identity,{classId:'et',action:'star',gameId:'quiz',keepOpen:true,expiresAt:1234});
 assert.deepEqual(s.data.settings.classAccess.et.lockWindows,windows);assert.equal(s.data.settings.classLockedGameOverride.et,'quiz');assert.equal(s.data.settings.classLockedGameOverrideUntil.et.quiz,1234);assert.equal(s.data.settings.classLockedGameOverride.wt,'keep');
});
test('owner admin retains access across classes while platform writes remain class-scoped',async()=>{
 const s=store({assigned:['et'],admin:{active:true}});
 s.data.classes.wt={active:true};
 await manageClassAccess(s,identity,{classId:'wt',action:'platform',mode:'locked'},Date.parse('2026-12-14T21:00:00-05:00'));
 const w=s.data.writes.find(x=>'b3Games/workspaces/b3-2026/classes/wt/access/mode' in x);
 assert.equal(w['b3Games/workspaces/b3-2026/classes/wt/access/mode'],'locked');assert.equal(w['b3Games/workspaces/b3-2026/classes/wt/siteEnabled'],true,'the choice itself locks; the older flag would keep the class locked after it ends');
 assert.ok(s.data.writes.every(x=>Object.keys(x).every(k=>k.includes('/classes/wt/'))));
});
test('teacher grant allowlist matches every classroom tool and excludes owner-only keys',async()=>{
 const expected=["sefer-hamitzvos","halacha","yiddish","posuk-practice-scroll","rashi-letters","gematria","shorashim","chazara","game-show","student-rewards","weekly-quiz","multiplayer-center","homework","gallery","tag","davening","chayus-meter","chavrusa","name-picker","daily-checklist","class-activities","class-pointer","sync-to-nigri"];
 assert.deepEqual([...CLASS_TOOL_GRANTS].sort(),expected.slice().sort());
 for(const toolId of CLASS_TOOL_GRANTS){
  const s=store();await manageClassAccess(s,identity,{classId:'et',action:'grant',toolId,enabled:true});
  assert.deepEqual(s.data.writes,[{["b3Games/workspaces/b3-2026/classes/et/toolGrants/"+toolId]:true}]);
 }
 for(const toolId of ['class-dashboard','owner-admin','school-settings','unknown-tool']){
  const s=store();await assert.rejects(manageClassAccess(s,identity,{classId:'et',action:'grant',toolId,enabled:true}),{code:400});
  assert.equal(s.data.writes.length,0,`refused grant ${toolId} must not write`);
 }
});
test('teacher cannot change grants for an unassigned class',async()=>{
 const s=store();await assert.rejects(manageClassAccess(s,identity,{classId:'wt',action:'grant',toolId:'posuk-practice-scroll',enabled:true}),{code:403});
 assert.equal(s.data.writes.length,0);
});
test('assigned teacher tool writes target only that class',async()=>{
 const s=store();await manageClassAccess(s,identity,{classId:'et',action:'grant',toolId:'halacha',enabled:true});
 assert.deepEqual(s.data.writes,[{'b3Games/workspaces/b3-2026/classes/et/toolGrants/halacha':true}]);
});
test('owner Teacher View is limited to classes in the current owner invitation',async()=>{
 const s=store({assigned:[],admin:{active:true}});
 const prior=s.get;
 s.get=async path=>path.endsWith('/teacherInvites/simcha5770_gmail_com')?{active:true,email:'simcha5770@gmail.com',classIds:{et:true,wt:true}}:prior(path);
 await manageClassAccess(s,{uid:'u',email:'simcha5770@gmail.com',email_verified:true},{classId:'wt',action:'mode',mode:'open',actorMode:'teacher'});
 await assert.rejects(manageClassAccess(s,{uid:'u',email:'simcha5770@gmail.com',email_verified:true},{classId:'other',action:'mode',mode:'open',actorMode:'teacher'}),{code:403});
});
test('timed unlock sets openUntil for the assigned class only, and choosing a mode ends it',async()=>{
 const s=store();s.data.settings.classAccess={et:{mode:'locked',lockWindows:{}},wt:{mode:'locked',lockWindows:{}}};
 const now=1000000;
 await manageClassAccess(s,identity,{classId:'et',action:'timedOpen',minutes:15},now);
 assert.equal(s.data.settings.classAccess.et.openUntil,now+15*60000);
 assert.equal(s.data.settings.classAccess.wt.openUntil,undefined);
 await manageClassAccess(s,identity,{classId:'et',action:'mode',mode:'locked'},now);
 assert.equal(s.data.settings.classAccess.et.openUntil,undefined);
 await manageClassAccess(s,identity,{classId:'et',action:'timedOpen',minutes:30},now);
 await manageClassAccess(s,identity,{classId:'et',action:'timedOpen',minutes:0},now);
 assert.equal(s.data.settings.classAccess.et.openUntil,undefined);
 await assert.rejects(manageClassAccess(s,identity,{classId:'et',action:'timedOpen',minutes:9999},now),{code:400});
 await assert.rejects(manageClassAccess(s,identity,{classId:'wt',action:'timedOpen',minutes:15},now),{code:403});
});
test('timed unlock accepts Rest of today and Custom: any whole number of minutes up to a whole day (1440)',async()=>{
 for(const dir of ['functions','functions-staging']){
  const {manageClassAccess:m}=require(`../backend/${dir}/class-access-core.cjs`);
  const s=store();s.data.settings.classAccess={et:{mode:'locked',lockWindows:{}},wt:{mode:'locked',lockWindows:{}}};
  const now=1000000,none=Object.fromEntries(['sun','mon','tue','wed','thu','fri','sat'].map(d=>[d,'none']));
  s.data.settings.classAccess.et.lockWindows=none;   // no class times: nothing cuts it short
  for(const minutes of [181,600,1440]){
   await m(s,identity,{classId:'et',action:'timedOpen',minutes},now);
   assert.equal(s.data.settings.classAccess.et.openUntil,now+minutes*60000,dir+' '+minutes);
  }
  s.data.settings.classAccess.et.lockWindows={};   // the standard timetable: never past the next class time
  const night=Date.parse('2026-12-14T21:00:00-05:00');
  await m(s,identity,{classId:'et',action:'timedOpen',minutes:1440},night);
  assert.equal(s.data.settings.classAccess.et.openUntil,Date.parse('2026-12-15T08:45:00-05:00'));
  for(const minutes of [1441,-1,2.5,'90'])await assert.rejects(m(s,identity,{classId:'et',action:'timedOpen',minutes},now),{code:400},dir+' '+minutes);
 }
});
test('timed unlock opens a locked class until it runs out (server rules, game gate, browser rules)',()=>{
 const policy=require('../backend/functions/multiplayer-lock-policy.cjs');
 const t=new Date('2026-11-23T16:00:00Z');
 const open=(until)=>policy.allowsMultiplayer({actorRole:'student',classId:'et',studentId:'x',settings:{siteEnabled:true,classAccess:{et:{mode:'locked',openUntil:until}}},date:t});
 assert.equal(open(undefined),false);
 assert.equal(open(t.getTime()+60000),true,'timed unlock opens a manually locked class');
 assert.equal(open(t.getTime()-60000),false,'and it locks again when the time is up');
 assert.match(fs.readFileSync(__dirname+'/../game-gate.js','utf8'),/day\.status\(\{ classId: classId/);
 assert.match(fs.readFileSync(__dirname+'/../site-settings.js','utf8'),/openUntil > \(date instanceof Date/);
});
test('platformStar saves and clears a star under access/stars, and opening the class clears every star',async()=>{
 const s=store(),now=1000000,root='b3Games/workspaces/b3-2026/classes/et/access/';
 await manageClassAccess(s,identity,{classId:'et',action:'platformStar',toolId:'halacha',keepOpen:true,expiresAt:now+3600000},now);
 assert.deepEqual(s.data.writes.at(-1),{[root+'stars/halacha']:now+3600000});
 await manageClassAccess(s,identity,{classId:'et',action:'platformStar',toolId:'halacha',keepOpen:false},now);
 assert.deepEqual(s.data.writes.at(-1),{[root+'stars/halacha']:null});
 await assert.rejects(manageClassAccess(s,identity,{classId:'et',action:'platformStar',toolId:'owner-admin',keepOpen:true},now),{code:400});
 await manageClassAccess(s,identity,{classId:'et',action:'platform',mode:'open'},now);
 assert.equal(s.data.writes.at(-1)[root+'stars'],null);
 await manageClassAccess(s,identity,{classId:'et',action:'platform',mode:'locked'},now);
 assert.equal(Object.hasOwn(s.data.writes.at(-1),root+'stars'),false,'locking keeps the stars');
});
test('the three choices last until the next class time starts, for B3 and for every other class',async()=>{
 const monday=Date.parse('2026-12-14T10:20:00-05:00'),next=Date.parse('2026-12-14T10:25:00-05:00'),root='b3Games/workspaces/b3-2026/classes/et/access/';
 for(const dir of ['functions','functions-staging']){
  const {manageClassAccess:m}=require(`../backend/${dir}/class-access-core.cjs`),s=store();
  s.data.settings.classAccess.et.lockWindows={};
  for(const mode of ['locked','open']){await m(s,identity,{classId:'et',action:'mode',mode},monday);assert.equal(s.data.settings.classAccess.et.mode,mode);assert.equal(s.data.settings.classAccess.et.modeUntil,next,dir);}
  await m(s,identity,{classId:'et',action:'mode',mode:'auto'},monday);assert.equal(s.data.settings.classAccess.et.modeUntil,undefined);
  const days={mon:{a:{start:'10:25',end:'11:00'}}},flag='multiplayerCenter/workspaces/b3-2026/classes/et/schedule/enabled',prior=s.get;let schedule={enabled:true,days};
  s.get=async p=>p.endsWith('/classes/et/schedule')?schedule:prior(p);
  const press=async mode=>{await m(s,identity,{classId:'et',action:'platform',mode},monday);return s.data.writes.filter(x=>root+'mode' in x).at(-1);};
  for(const [mode,until] of [['locked',next],['open',next],['auto',null]]){const w=await press(mode);assert.equal(w[root+'mode'],mode);assert.equal(w[root+'modeUntil'],until,dir+' '+mode);}
  // Times that are only saved do nothing: Open and Locked stay until changed, and only "Keep to schedule" starts them (owner, 16 Dec 2026).
  // A class outside B3: B3 ET and WT always keep to their times.
  const o=store({assigned:['c1']}),c1=k=>k.replace('/classes/et/','/classes/c1/');o.data.classes.c1={active:true};
  const own=o.get;o.get=async p=>p.endsWith('/classes/c1/schedule')?{enabled:false,days}:own(p);
  const pick=async mode=>{await m(o,identity,{classId:'c1',action:'platform',mode},monday);return o.data.writes.filter(x=>c1(root)+'mode' in x).at(-1);};
  for(const mode of ['locked','open']){const w=await pick(mode);assert.equal(w[c1(root)+'modeUntil'],null,dir+' '+mode);assert.equal(c1(flag) in w,false,dir+' '+mode);}
  assert.equal((await pick('auto'))[c1(flag)],true,dir);
 }
});
test('"Close until recess" ends when the next recess starts, and the whole-site switch is kept by every other change',async()=>{
 const inClass=Date.parse('2026-12-14T09:00:00-05:00'),recess=Date.parse('2026-12-14T10:17:00-05:00'),root='b3Games/workspaces/b3-2026/classes/et/access/';
 for(const dir of ['functions','functions-staging']){
  const {manageClassAccess:m}=require(`../backend/${dir}/class-access-core.cjs`),s=store(),row=()=>s.data.settings.classAccess.et;
  row().lockWindows={};
  await m(s,identity,{classId:'et',action:'wholeSite',enabled:true},inClass);assert.equal(row().wholeSite,true);
  await m(s,identity,{classId:'et',action:'mode',mode:'locked',until:'recess'},inClass);
  assert.deepEqual([row().mode,row().modeUntil,row().wholeSite],['locked',recess,true],dir);
  await m(s,identity,{classId:'et',action:'wholeSite',enabled:false},inClass);assert.equal('wholeSite' in row(),false);
  await assert.rejects(m(s,identity,{classId:'et',action:'wholeSite',enabled:'yes'},inClass),{code:400});
  await assert.rejects(m(s,identity,{classId:'wt',action:'wholeSite',enabled:true},inClass),{code:403});
  const prior=s.get;s.get=async p=>p.endsWith('/classes/et/schedule')?{enabled:true,days:{mon:{a:{start:'08:45',end:'10:17'}}}}:prior(p);
  await m(s,identity,{classId:'et',action:'platform',mode:'locked',until:'recess'},inClass);
  assert.equal(s.data.writes.filter(x=>root+'mode' in x).at(-1)[root+'modeUntil'],recess,dir);
 }
});
test('invalid schedule and action are rejected without writes',async()=>{
 const s=store();await assert.rejects(manageClassAccess(s,identity,{classId:'et',action:'lockWindows',lockWindows:{mon:[{start:'99:99',end:'10:00'}]}}),{code:400});
 await assert.rejects(manageClassAccess(s,identity,{classId:'et',action:'wat'}),{code:400});assert.equal(s.data.writes.length,0);
});
test('Teacher View uses the shared full control panel and assignment-scoped class reads',()=>{
 const html=fs.readFileSync('admin.html','utf8');
 assert.match(html,/if\(access\.role!=="admin"\)[\s\S]*?const ids=\(access\.classIds\|\|\[\]\)/);
 assert.match(html,/panel\.style\.display="none";[\s\S]*?startOwnerControl\(\)/);
 assert.match(html,/auth\?\.authStateReady\)[\s\S]*?waitForTeacherAuth/);
 assert.doesNotMatch(html,/This class follows the B3 master schedule/);
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert.ok(scripts.length);new vm.Script(scripts.at(-1)[1],{filename:'admin.html'});
});
