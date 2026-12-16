'use strict';
/* Regression tests: a principal sees only their own school; Principal Home; Whole school export.
   If any of these fail, a later change has undone the fix. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const preview=require('../teacher-preview.js');
const X=require('../student-report/school-export.js');

test('view-as list carries each principal\'s school',()=>{
 const list=preview.entries({},{p1:{name:'Rabbi Steinberg',accountType:'principal',schoolId:'s-a',supervisedTeachers:{t:{name:'T',classIds:{et:true}}},classIds:{et:true}},t1:{name:'Teacher',classIds:{et:true},schoolId:'s-b'}},'owner');
 assert.equal(list.find(x=>x.id==='p1').schoolId,'s-a');
 assert.equal(list.find(x=>x.id==='p1').accountType,'principal');
 assert.equal(list.find(x=>x.id==='t1').schoolId,'s-b');
});

test('School usage report: owner picker only for the real owner; view-as and principals get one school',()=>{
 const s=read('school-usage-report/index.html');
 assert.match(s,/previewTeacher/,'view-as parameters are read');
 assert.match(s,/B3TeacherPreview\.list/,'view-as is verified against the owner\'s preview list');
 // After view-as is resolved the access is the principal\'s, so isOwner is false and the picker stays hidden.
 const i=s.indexOf("const pvId=params.get('previewTeacher')"),j=s.indexOf("isOwner=access.role==='admin'");
 assert.ok(i>0&&j>i,'view-as is resolved before isOwner is decided');
 assert.match(s,/role:'teacher',accountType:'principal'/);
 assert.match(s,/\$\('schoolWrap'\)\.style\.display=isOwner&&list\.length>1/);
 assert.match(s,/preview\.accountType!=='principal'|entry\.accountType!=='principal'/,'view-as a non-principal is refused');
});

test('School usage report: only the owner reads the whole classes node',()=>{
 const s=read('school-usage-report/index.html');
 assert.match(s,/isOwner\?await get\(WSP\+'\/classes'\):undefined/);
 assert.doesNotMatch(s,/let allRaw=await get\(WSP\+'\/classes'\)/);
});

test('Student Report: a principal reads only assigned classes, never the whole classes node',()=>{
 const s=read('student-report/index.html');
 assert.match(s,/acc\.accountType==='principal'&&acc\.role!=='admin'\?undefined:await get\('b3Games\/workspaces\/'\+WS\+'\/classes'\)/);
});

test('Principal Home: three tiles, export is not offered in view-as, class tools stay one click away',()=>{
 const s=read('teacher-home.html');
 for(const id of ['phStudentReport','phUsage','phExport','phClassTools'])assert.ok(s.includes('id="'+id+'"'),id);
 assert.match(s,/principalHome=principal&&!showClasses/);
 assert.match(s,/previewActive\?'<span class="ph-tile off" id="phExport" aria-disabled="true">/,'view-as export tile is disabled');
 assert.match(s,/school-usage-report\/index\.html'\+pvq/,'view-as parameters follow the usage link');
 assert.match(s,/if\(principalHome\)\{[\s\S]*?finishPreview\(user\);return;/,'principal lands on the home, not class cards');
});

test('Whole school export: only principals (own school) and the owner, never view-as, teachers or students',()=>{
 assert.equal(X.allowed({authorized:true,role:'admin'}),true);
 assert.equal(X.allowed({authorized:true,role:'teacher',accountType:'principal'}),true);
 assert.equal(X.allowed({authorized:true,role:'teacher',accountType:'teacher'}),false);
 assert.equal(X.allowed({authorized:true,role:'teacher'}),false);
 assert.equal(X.allowed({authorized:true,role:'admin'},{readOnlyPreview:true}),false);
 assert.equal(X.allowed({authorized:true,role:'admin',actingAsStudent:{name:'x'}}),false);
 assert.equal(X.allowed({authorized:false,role:'admin'}),false);
 assert.equal(X.allowed(null),false);
 const s=read('student-report/index.html');
 assert.match(s,/B3SchoolExport\.allowed\(access,\{readOnlyPreview:\/\^about:\//);
});

test('Whole school export: folders by class, class CSV + quiz PDFs, one combined CSV with a Class column',()=>{
 const head=['Student','Points'];
 const plan=X.plan({periodLabel:'Last 7 days',date:'2026-12-06',classes:[
  {id:'c1',name:'B3 ET',head,rows:[['Avi','5'],['Ben, "B"','7']],students:[{id:'s1',name:'Avi',report:{n:1}},{id:'s2',name:'Avi',report:{n:2}}]},
  {id:'c2',name:'B3 ET',head,rows:[['Cal','9']],students:[{id:'s3',name:'Cal',report:{n:3}}]}]});
 const paths=plan.entries.map(e=>e.path);
 assert.deepEqual(paths,[
  'B3-ET/B3-ET-students.csv','B3-ET/quiz-pdfs/Avi-quizzes.pdf','B3-ET/quiz-pdfs/Avi-s2-quizzes.pdf',
  'B3-ET-c2/B3-ET-c2-students.csv','B3-ET-c2/quiz-pdfs/Cal-quizzes.pdf','All-students-Last-7-days.csv']);
 assert.equal(plan.zipName,'whole-school-export-Last-7-days-2026-12-06.zip');
 assert.equal(plan.students,3);
 const all=plan.entries[plan.entries.length-1].text.replace(/^\ufeff/,'').split('\r\n');
 assert.equal(all[0],'"Class","Student","Points"');
 assert.equal(all[1],'"B3 ET","Avi","5"');
 assert.equal(all[2],'"B3 ET","Ben, ""B""","7"');
 assert.equal(all[3],'"B3 ET","Cal","9"');
 assert.equal(plan.entries.filter(e=>e.kind==='pdf').length,3);
});

test('Whole school export is wired in the page and the ZIP writer',()=>{
 assert.match(read('student-report/quiz-export.js'),/saveEntries/);
 const s=read('student-report/index.html');
 assert.match(s,/id="schoolExport"/);assert.match(s,/\$\('schoolExport'\)\.onclick=schoolExport/);
 assert.match(s,/school-export\.js/);
});

test('page scripts parse (a stray quote once broke Teacher Home)',()=>{
 for(const f of ['teacher-home.html','student-report/index.html','school-usage-report/index.html']){
  const re=/<script>([\s\S]*?)<\/script>/g;let m;
  while((m=re.exec(read(f))))assert.doesNotThrow(()=>new Function(m[1]),f);
 }
});

test('Whole school export builds each class rows itself (a class never opened has no view)',()=>{
 const s=read('student-report/index.html');
 assert.match(s,/view=d\.students\.map\(s=>summarize\(s,d(?:,R)?\)\)/);
 const i=s.indexOf('async function schoolExport'),j=s.indexOf('/* ---------- CSV');
 assert.doesNotMatch(s.slice(i,j),/d\.view/);
});

test('view-as a principal found through the teacher record still gets the school from the invitation',()=>{
 const l=preview.entries({u1:{name:'P',accountType:'principal',classIds:{et:true}}},{inv:{claimedUid:'u1',schoolId:'s-a',active:false}},'o');
 assert.equal(l.find(x=>x.id==='u1').schoolId,'s-a');
});

test('view-as school is also found by matching the invitation email',()=>{
 const l=preview.entries({u1:{name:'P',email:'P@x.org',accountType:'principal',classIds:{et:true}}},{inv:{email:'p@x.org',schoolId:'s-a',active:false}},'o');
 assert.equal(l.find(x=>x.id==='u1').schoolId,'s-a');
});
