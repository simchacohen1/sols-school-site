'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const rules=JSON.parse(fs.readFileSync('firebase-rules.hardened.json','utf8')).rules;
const firebaseConfig=JSON.parse(fs.readFileSync('firebase.json','utf8'));
function publicGrants(node,path=''){
  const grants=[];
  for(const [key,value] of Object.entries(node||{})){
    if(key==='.read'||key==='.write'){
      if(value===true||typeof value==='string'&&value.trim()==='true')grants.push({path:path||'/',permission:key});
    }else if(value&&typeof value==='object')grants.push(...publicGrants(value,path+'/'+key));
  }
  return grants;
}

test('hardened candidate has no public writes or student-data read grants',()=>{
  const grants=publicGrants(rules);
  assert.deepEqual(grants.filter(x=>x.permission==='.write'),[]);
  assert.ok(!grants.some(x=>['/b3Games','/b3Games/students','/posukPractice','/posukPractice/attempts','/posukPractice/chazara','/studentRewards'].includes(x.path)&&x.permission==='.read'));
  assert.deepEqual(grants.filter(x=>x.permission==='.read').map(x=>x.path).sort(),[
    '/b3Games/siteSettings','/posukPractice/shorashimLearning/classes/$classId/settings/studentSiteOpen','/posukPractice/shorashimLearning/settings/studentSiteOpen','/studentRewards/settings/studentWebsiteEnabled'
  ]);
});
// Production still runs firebase-rules.json. An ordinary deploy must not switch
// every rule at once; the hardened rules go out only through the explicit config.
test('default Firebase CLI configuration selects the live rules; hardened rules need the explicit config',()=>{
  assert.equal(firebaseConfig.database.rules,'firebase-rules.json');
  const securityDeploy=JSON.parse(fs.readFileSync('firebase.security-deploy.json','utf8'));
  assert.equal(securityDeploy.database.rules,'firebase-rules.hardened.json');
});
test('Class Pointer sessions are class-scoped and reject unlisted student permission data',()=>{
  const sessions=rules.b3Games.workspaces.$workspaceId.classes.$classId.classPointerSessions;
  assert.match(sessions['.read'],/b3StudentId != null/);
  assert.match(sessions['.read'],/b3ClassId == \$classId/);
  assert.match(sessions['.write'],/classIds\/' \+ \$classId/);
  assert.equal(sessions.$roomId.$other['.validate'],false);
  assert.equal(sessions.$roomId.screenSharingDenied,undefined);
  assert.equal(sessions.$roomId.whiteboardDenied,undefined);
});
test('student work rules bind access to the signed student ID',()=>{
  assert.match(rules.posukPractice.attempts.$studentId['.write'],/auth\.token\.b3StudentId == \$studentId/);
  assert.match(rules.posukPractice.chazara.events.$studentId['.write'],/auth\.token\.b3StudentId == \$studentId/);
  assert.match(rules.posukPractice.students.$studentId['.write'],/auth\.token\.b3StudentId == \$studentId/);
});
test('class access requires a matching class token or assigned teacher record',()=>{
  const expression=rules.b3Games.workspaces.$workspaceId.classes.$classId.members.$studentId['.read'];
  assert.match(expression,/auth\.token\.b3ClassId == \$classId/);
  assert.match(expression,/teachers\/' \+ auth\.uid/);
  assert.match(expression,/classIds\/' \+ \$classId/);
});
test('Shorashim legacy teacher reads follow the backend-kept teacher-to-student index and active assignment',()=>{
  const shorashim=rules.posukPractice.shorashimLearning;
  for(const path of ['students','recordingEvents','recordings']){
    const expression=shorashim[path].$studentId['.read'];
    assert.ok(expression.includes("teachers/' + auth.uid + '/active"));
    assert.ok(expression.includes("teacherStudentIndex/' + auth.uid + '/' + $studentId"));
    assert.ok(!expression.includes('profile/classId'));
    assert.doesNotMatch(expression,/auth\.token\.b3ClassId/);
  }
  assert.ok(shorashim.leaderboards.match.$pairCount.$studentId['.read']);
});

// In Realtime Database rules 'a/' + null is an error, and an error refuses the WHOLE rule: later || branches never run.
// A teacher has no b3 claims, so a branch that builds a path from auth.token.b3StudentId / b3ClassId before proving the claim
// refuses every teacher who reaches it, even when a later teacher branch would allow him (Game Show live read, staging run 48611323389).
// Allowed below only where that branch comes LAST, so the error can refuse nobody who would otherwise be allowed.
test('no rule builds a path from a missing sign-in claim before a later branch can allow a teacher',()=>{
  const {unprovenClaimPaths}=require('./rules-null-claim-check.cjs');
  const lastBranchOnly={
    'b3Games/classGalleryPresenceSettings/.write':'the b3ClassId teacher branch is the last one',
    'posukPractice/settings/practiceLimit/.write':'the b3ClassId teacher branch is the last one',
    'posukPractice/mishnayos/settings/practiceLimit/.write':'the b3ClassId teacher branch is the last one (same as live)',
  };
  assert.deepEqual(unprovenClaimPaths(rules).filter(p=>!lastBranchOnly[p]),[]);
  assert.match(rules.questionSets.classes.$classId.live['.read'],/auth\.token\.b3ClassId == \$classId && auth\.token\.b3StudentId != null && root\.child/);
});

// The owner's Prize Store page reads every collection in OWNER_ROOT_PATHS at once; one refused read and the page does not load
// (staging run 48611323389: dailyAwardLog had no rule and the top of studentRewards is closed). Each one needs an owner/admin read.
test('every Student Rewards collection the owner page reads has an owner/admin read rule',()=>{
  const src=fs.readFileSync('student-rewards/teacher.js','utf8');
  const paths=JSON.parse(src.match(/const OWNER_ROOT_PATHS=(\[[^\]]*\])/)[1]).concat(['nigriNameMatches']);
  const sr=rules.studentRewards;
  const ownerReads=r=>typeof r==='string'&&(r.trim()==='auth != null'||/simcha5770@gmail\.com' && auth\.token\.email_verified == true/.test(r));
  const missing=paths.filter(p=>!(sr[p]&&ownerReads(sr[p]['.read'])));
  assert.deepEqual(missing,[]);
  assert.equal(sr['.read'],false);   // the top stays closed: privateAuth is server-only
});
