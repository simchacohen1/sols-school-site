const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const scopeApi=require('../backend/functions/teacher-class-scope');
function data(){return {'b3Games/workspaces/b3-2026/classes/alpha':{active:true,name:'Alpha',toolGrants:{chazara:true},members:{mine:{name:'Child',active:true},blocked:{active:true}}},'b3Games/students/mine/profile':{name:'Child',active:true},'b3Games/students/mine/memberships':{a:{workspaceId:'b3-2026',classId:'alpha',active:true}},'b3Games/students/blocked/profile':{active:false},'b3Games/workspaces/b3-2026/teachers/teacher':{active:true,classIds:{alpha:true}}};}
const access={authorized:true,role:'teacher',classIds:['alpha']};
test('Chazara roster reads assigned class only and excludes blocked profiles',async()=>{const d=data(),reads=[],scope=await scopeApi.roster(async p=>{reads.push(p);return d[p]},access,'alpha');assert.deepEqual(Object.keys(scope.students),['mine']);assert.ok(!reads.includes('posukPractice/allowedStudents'));assert.ok(!reads.some(p=>p.includes('classes/et')))});
test('Chazara administrator discovers every active class, not only ET and WT',async()=>{const d=data(),root='b3Games/workspaces/b3-2026/classes',reads=[];d[root]={alpha:d[root+'/alpha'],inactive:{active:false}};const scope=await scopeApi.roster(async p=>{reads.push(p);return d[p]},{authorized:true,role:'admin',classIds:['*']});assert.deepEqual(Object.keys(scope.classes),['alpha']);assert.deepEqual(Object.keys(scope.students),['mine']);assert.ok(reads.includes(root));assert.ok(!reads.includes(root+'/et'));assert.ok(!reads.includes(root+'/inactive'))});
test('Chazara URL cannot select another teacher class',async()=>{let reads=0;await assert.rejects(scopeApi.roster(async()=>{reads++},access,'beta'),/not assigned/);assert.equal(reads,0)});
test('Chazara revoked grant denies dashboard data',async()=>{const d=data();d['b3Games/workspaces/b3-2026/classes/alpha'].toolGrants.chazara=false;await assert.rejects(scopeApi.roster(async p=>d[p],access,'alpha'),/not available/)});
test('Chazara multi-class events stay in the selected class',async()=>{const scope={students:{mine:{classId:'alpha',membershipClassIds:['alpha','beta']}}};assert.equal(scopeApi.recordAllowed(scope,'mine',{workspaceClassId:'alpha'}),true);assert.equal(scopeApi.recordAllowed(scope,'mine',{workspaceClassId:'beta'}),false);assert.equal(scopeApi.recordAllowed(scope,'mine',{}),false)});

test('Classless legacy records require exactly one verified matching membership, for all class IDs',()=>{
 for(const id of ['et','wt','alpha']){
  const one={students:{mine:{classId:id,membershipClassIds:[id]}}};
  assert.equal(scopeApi.recordAllowed(one,'mine',{}),true);
  const multiple={students:{mine:{classId:id,membershipClassIds:[id,'beta']}}};
  assert.equal(scopeApi.recordAllowed(multiple,'mine',{}),false);
  assert.equal(scopeApi.recordAllowed(multiple,'mine',{workspaceClassId:id}),true);
  assert.equal(scopeApi.recordAllowed(multiple,'mine',{workspaceClassId:'beta'}),false);
  const unmatched={students:{mine:{classId:id,membershipClassIds:['other']}}};
  assert.equal(scopeApi.recordAllowed(unmatched,'mine',{}),false);
  const missing={students:{mine:{classId:id,membershipClassIds:[]}}};
  assert.equal(scopeApi.recordAllowed(missing,'mine',{}),false);
 }
});

function backend(d,claims){const reads=[],writes=[];const snap=value=>({val:()=>value,exists:()=>value!=null});const db={ref:path=>({get:async()=>{reads.push(path);return snap(d[path])},set:async v=>writes.push([path,v]),update:async v=>writes.push([path,v])})};const admin={apps:[{}],database:()=>db,auth:()=>({verifyIdToken:async()=>claims})},ctx={exports:{},require:n=>n==='firebase-admin'?admin:n==='firebase-functions/v2/https'?{onRequest:(o,fn)=>fn}:n==='./teacher-class-scope'?scopeApi:n.startsWith('./')?require('../backend/functions/'+n.slice(2)):require(n),console,Buffer,Intl,Date};vm.runInNewContext(fs.readFileSync('backend/functions/student-rewards-auto-award.js','utf8'),ctx);return {ctx,reads,writes,run:async body=>{const req={body,headers:{authorization:'Bearer test'},method:'POST'},res={set(){},status(c){this.code=c;return this},json(v){this.body=v;return this}};await ctx.exports.studentRewardsAutoAward(req,res);return res}};}
const claims={uid:'teacher',email:'teacher@test',email_verified:true};
test('Chazara backend rejects changing another student before any write',async()=>{const x=backend(data(),claims),r=await x.run({action:'teacher-delete-chazara',classId:'alpha',studentId:'other',eventId:'event'});assert.equal(r.code,403);assert.equal(x.writes.length,0);assert.match(r.body.error,/selected class/)});
test('Chazara backend rejects approving another class request',async()=>{const d=data();d['studentRewards/pointRequests/request']={source:'chazara',practiceStudentId:'mine',workspaceClassId:'beta',status:'pending'};const x=backend(d,claims),r=await x.run({action:'approve-point-request',classId:'alpha',requestId:'request'});assert.equal(r.code,403);assert.equal(x.writes.length,0)});
test('Chazara teacher access never enables global rewards administration',async()=>{const x=backend(data(),claims),r=await x.run({action:'read-rewards-data',classId:'all'});assert.equal(r.code,401);assert.equal(x.writes.length,0);assert.ok(!x.reads.includes('studentRewards'))});
test('browser and backend use the same class scope policy',()=>assert.equal(fs.readFileSync('teacher-class-scope.js','utf8'),fs.readFileSync('backend/functions/teacher-class-scope.js','utf8')));

// Many-to-many: a student can be in several classes, a teacher can have several classes.
function multi(){const d=data(),c='b3Games/workspaces/b3-2026/classes/';d[c+'beta']={active:true,name:'Beta',toolGrants:{chazara:true},members:{mine:{name:'Child',active:true},other:{name:'Other',active:true}}};d[c+'gamma']={active:true,name:'Gamma',toolGrants:{},members:{third:{active:true}}};d['b3Games/students/mine/memberships'].b={workspaceId:'b3-2026',classId:'beta',active:true};d['b3Games/students/other/profile']={name:'Other',active:true};d['b3Games/students/other/memberships']={b:{workspaceId:'b3-2026',classId:'beta',active:true}};return d;}
test('a student in two of the roster classes keeps both classes instead of being overwritten',async()=>{const d=multi(),reads=[],scope=await scopeApi.roster(async p=>{reads.push(p);return d[p]},{authorized:true,role:'teacher',classIds:['beta','alpha']},'','chazara',{allowAll:true});assert.equal(scope.selected,'');assert.deepEqual(Object.keys(scope.classes).sort(),['alpha','beta']);assert.deepEqual(scope.students.mine.classIds,['alpha','beta']);assert.deepEqual(scope.students.mine.classNames,['Alpha','Beta']);assert.equal(scope.students.mine.classId,'alpha');assert.deepEqual(scope.students.other.classIds,['beta']);assert.equal(reads.filter(p=>p==='b3Games/students/mine/profile').length,1)});
test('"All my classes" covers only the teacher\'s classes that have the tool',async()=>{const d=multi(),scope=await scopeApi.roster(async p=>d[p],{authorized:true,role:'teacher',classIds:['alpha','beta','gamma']},'','chazara',{allowAll:true});assert.deepEqual(Object.keys(scope.classes).sort(),['alpha','beta']);assert.ok(!scope.students.third)});
test('without allowAll a multi-class teacher must still choose one class (server actions)',async()=>{const d=multi();await assert.rejects(scopeApi.roster(async p=>d[p],{authorized:true,role:'teacher',classIds:['alpha','beta']},''),/Choose a class/)});
test('in "All my classes" a record from any of the student\'s roster classes is allowed, other classes are not',async()=>{const d=multi(),scope=await scopeApi.roster(async p=>d[p],{authorized:true,role:'teacher',classIds:['alpha','beta']},'','chazara',{allowAll:true});assert.equal(scopeApi.recordAllowed(scope,'mine',{workspaceClassId:'alpha'}),true);assert.equal(scopeApi.recordAllowed(scope,'mine',{workspaceClassId:'beta'}),true);assert.equal(scopeApi.recordAllowed(scope,'mine',{workspaceClassId:'b3_beta'}),true);assert.equal(scopeApi.recordAllowed(scope,'mine',{workspaceClassId:'gamma'}),false);assert.equal(scopeApi.recordAllowed(scope,'other',{workspaceClassId:'alpha'}),false);assert.equal(scopeApi.recordAllowed(scope,'mine',{}),false,'classless record with two memberships stays ambiguous')});
test('a selected class still limits a multi-class student to that class',async()=>{const d=multi(),scope=await scopeApi.roster(async p=>d[p],{authorized:true,role:'teacher',classIds:['alpha','beta']},'alpha');assert.deepEqual(scope.students.mine.classIds,['alpha']);assert.equal(scopeApi.recordAllowed(scope,'mine',{workspaceClassId:'beta'}),false)});
test('Chazara page asks for all classes only when the teacher picks "All my classes" and sends each request\'s own class',()=>{const html=fs.readFileSync('chazara/teacher.html','utf8');assert.match(html,/'chazara',\{allowAll:chosenClass==='all'\}/);assert.match(html,/classId:classOverride!==undefined\?classOverride:apiClassFor\(extra\)/);assert.match(html,/classIdsOf\(x\.id\)\.includes\(f\)/);assert.match(html,/teacher-class-scope\.js\?v=/)});

test('Class report: progress (moved through with Next) and mic-heard speaking are separate tiles; no mastery claim', () => {
  const t = fs.readFileSync(require('node:path').join(__dirname, '..', 'chazara-cycle', 'teacher.html'), 'utf8');
  assert.match(t, /moved=rows\.filter\(r=>\(r\.reviewsWeek\|\|0\)>0\)\.length/);
  assert.match(t, /Boys who moved through pesukim this week/);
  assert.match(t, /Mic-heard minutes this week/);
  assert.match(t, /not proof of reading or mastery/);
  assert.doesNotMatch(t, /Boys who reviewed this week/);
  assert.doesNotMatch(t, /read aloud and moved on from with Next/);
});
