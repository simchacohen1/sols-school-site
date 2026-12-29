'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
// `adminServices` supplies auth/database/storage fakes for tests that call the HTTP handler itself.
function loadMediaModule(adminServices={}){
  const mod={exports:{}};
  const mockRequire=name=>{
    if(name==='firebase-functions/v2/https')return {onRequest:(options,handler)=>handler};
    if(name==='firebase-admin')return {apps:[],initializeApp(){},...adminServices};
    if(name==='./private-media-teacher.cjs')return require('../backend/functions/private-media-teacher.cjs');
    throw Error('Unexpected dependency in media test: '+name);
  };
  new Function('require','module','exports',fs.readFileSync(path.join(__dirname,'../backend/functions/private-media-url.js'),'utf8'))(mockRequire,mod,mod.exports);
  return mod.exports;
}
const {canReadMedia}=loadMediaModule();

function database(rows){return{ref:path=>({get:async()=>{
  let value=rows[path];
  if(value===undefined){const parent=Object.keys(rows).filter(key=>path.startsWith(key+'/')).sort((a,b)=>b.length-a.length)[0];if(parent)value=path.slice(parent.length+1).split('/').reduce((v,k)=>v?.[k],rows[parent]);}
  const snap=v=>({val:()=>v??null,exists:()=>v!==undefined&&v!==null,child:key=>snap(key.split('/').reduce((row,k)=>row?.[k],v))});
  return snap(value);
}})}}

test('private media requires an active own class member for Posuk recordings',async()=>{
  const rows={'b3Games/workspaces/b3-2026/classes/et':{active:true,members:{student_a:{active:true}}}};
  const db=database(rows),student={uid:'student-uid',b3StudentRole:'student',b3StudentId:'student_a',b3ClassId:'et'};
  assert.equal(await canReadMedia(db,student,'posukPractice/student_a/audio.webm'),true);
  assert.equal(await canReadMedia(db,student,'posukPractice/student_b/audio.webm'),false);
  rows['b3Games/workspaces/b3-2026/classes/et'].members.student_a.active=false;
  assert.equal(await canReadMedia(db,student,'posukPractice/student_a/audio.webm'),false);
});

test('Gallery classmate media is available only after approval and only within its active class',async()=>{
  const rows={
    'b3Games/workspaces/b3-2026/classes/et':{active:true,members:{student_a:{active:true}}},
    'b3Games/workspaces/b3-2026/classes/et/resources/gallery/posts/post_one':{classId:'et',studentId:'student_b',status:'approved'},
    'classGallery/posts/post_legacy':{classId:'et',studentId:'student_b',status:'approved'}
  };
  const db=database(rows),student={uid:'student-uid',b3StudentRole:'student',b3StudentId:'student_a',b3ClassId:'et'};
  assert.equal(await canReadMedia(db,student,'classGallery/et/student_b/post_one/video.mp4'),true);
  rows['b3Games/workspaces/b3-2026/classes/et/resources/gallery/posts/post_one'].status='pending';
  assert.equal(await canReadMedia(db,student,'classGallery/et/student_b/post_one/video.mp4'),false);
  assert.equal(await canReadMedia(db,student,'classGallery/wt/student_b/post_one/video.mp4'),false);
  assert.equal(await canReadMedia(db,student,'classGallery/et/student_b/post_legacy/audio.webm'),true);
});

test('assigned active teachers can read class media while unassigned teachers cannot',async()=>{
  const rows={
    'b3Games/admins/teacher-a/active':false,
    'b3Games/workspaces/b3-2026/teachers/teacher-a':{active:true,classIds:{et:true}},
    'b3Games/workspaces/b3-2026/classes/et':{active:true,members:{student_a:{active:true}}},
    'b3Games/students/student_a/profile':{classId:'et'}
  };
  const db=database(rows),teacher={uid:'teacher-a',email:'a@school.test',email_verified:true,firebase:{sign_in_provider:'google.com'}};
  assert.equal(await canReadMedia(db,teacher,'posukPractice/student_a/audio.webm'),true);
  assert.equal(await canReadMedia(db,{...teacher,uid:'teacher-b'},'posukPractice/student_a/audio.webm'),false);
});

test('a refused request reports which check failed, without changing the decision',async()=>{
  const rows={
    'b3Games/admins/teacher-a/active':false,
    'b3Games/workspaces/b3-2026/teachers/teacher-a':{active:true,classIds:{et:true}},
    'b3Games/workspaces/b3-2026/classes/et':{active:true,members:{student_a:{active:true}}},
    'b3Games/workspaces/b3-2026/classes/wt':{active:true,members:{student_b:{active:true}}},
    'b3Games/students/student_a/profile':{classId:'et'},
    'b3Games/students/student_b/profile':{classId:'wt'},
    'b3Games/students/student_c/profile':{}
  };
  const db=database(rows),teacher={uid:'teacher-a',email:'a@school.test',email_verified:true,firebase:{sign_in_provider:'google.com'}};
  const why=async(identity,file)=>{const trace={};const allowed=await canReadMedia(db,identity,file,trace);return allowed?'allowed':trace.reason;};
  assert.equal(await why(teacher,'posukPractice/student_a/audio.webm'),'allowed');
  assert.equal(await why(teacher,'posukPractice/student_b/audio.webm'),'teacher-not-assigned-to-class');
  assert.equal(await why(teacher,'posukPractice/student_c/audio.webm'),'student-profile-has-no-class');
  assert.equal(await why({...teacher,uid:'teacher-b'},'posukPractice/student_a/audio.webm'),'teacher-not-active');
  assert.equal(await why({...teacher,firebase:{sign_in_provider:'password'}},'posukPractice/student_a/audio.webm'),'not-a-google-sign-in');
  assert.equal(await why(teacher,'somewhereElse/student_a/audio.webm'),'path-not-recognised');
  const student={uid:'s',b3StudentRole:'student',b3StudentId:'student_a',b3ClassId:'et'};
  assert.equal(await why(student,'posukPractice/student_b/audio.webm'),'student-is-not-the-owner');
});

test('privateMediaUrl logs one warning on a 403 naming the failed check, and never the email',async()=>{
  const rows={
    'b3Games/admins/teacher-a/active':false,
    'b3Games/workspaces/b3-2026/teachers/teacher-a':{active:true,classIds:{et:true}},
    'b3Games/workspaces/b3-2026/classes/et':{active:true,members:{student_a:{active:true}}},
    'b3Games/workspaces/b3-2026/classes/wt':{active:true,members:{student_b:{active:true}}},
    'b3Games/students/student_a/profile':{classId:'et'},
    'b3Games/students/student_b/profile':{classId:'wt'}
  };
  let identity={uid:'teacher-a',email:'a@school.test',email_verified:true,firebase:{sign_in_provider:'google.com'}};
  const {privateMediaUrl}=loadMediaModule({
    auth:()=>({verifyIdToken:async()=>identity}),
    database:()=>database(rows),
    storage:()=>({bucket:()=>({file:()=>({exists:async()=>[true],getSignedUrl:async()=>['https://signed.test/url']})})})
  });
  const call=async file=>{
    const res={headers:{},set(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    await privateMediaUrl({method:'POST',headers:{authorization:'Bearer test-token'},body:{path:file}},res);
    return res;
  };
  const warnings=[],realWarn=console.warn;
  console.warn=(...args)=>warnings.push(args);
  try{
    // Allowed playback: signed URL, nothing logged.
    const ok=await call('posukPractice/student_a/audio.webm');
    assert.equal(ok.code,200);
    assert.equal(warnings.length,0);

    // Teacher of another class: 403 and exactly one diagnostic line.
    const refused=await call('posukPractice/student_b/audio.webm');
    assert.equal(refused.code,403);
    assert.deepEqual(refused.body,{error:'You do not have access to this recording.'});
    assert.equal(warnings.length,1);
    assert.equal(warnings[0][0],'privateMediaUrl denied');
    assert.deepEqual(JSON.parse(warnings[0][1]),{reason:'teacher-not-assigned-to-class',uid:'teacher-a',provider:'google.com',role:'staff',classId:'wt',path:'posukPractice/student_b/audio.webm'});
    assert.ok(!warnings[0].join(' ').includes('a@school.test'));

    // Refused student: role and reason are reported for that branch too.
    identity={uid:'student-uid',b3StudentRole:'student',b3StudentId:'student_a',b3ClassId:'et',firebase:{sign_in_provider:'custom'}};
    const student=await call('posukPractice/student_b/audio.webm');
    assert.equal(student.code,403);
    assert.equal(warnings.length,2);
    assert.deepEqual(JSON.parse(warnings[1][1]),{reason:'student-is-not-the-owner',uid:'student-uid',provider:'custom',role:'student',classId:'',path:'posukPractice/student_b/audio.webm'});
  }finally{console.warn=realWarn;}
});
