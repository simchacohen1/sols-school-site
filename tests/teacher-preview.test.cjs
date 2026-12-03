const test=require('node:test'),assert=require('node:assert/strict');
const {entries,list}=require('../teacher-preview.js');
test('preview uses claimed teacher assignments rather than stale invite grants',()=>{
 const rows=entries({t:{role:'teacher',classIds:{a:true,b:false,'*':true}}},{invite:{email:'teacher@example.com',claimedUid:'t',classIds:{old:true}}},'owner');
 assert.equal(rows.length,1);assert.deepEqual(rows[0].classIds,['a']);assert.equal(rows[0].name,'teacher@example.com');
});
test('inactive, revoked, owner and duplicate teachers stay out of the picker',()=>{
 const rows=entries({owner:{role:'owner'},revoked:{active:false},t:{role:'teacher',classIds:{a:true}}},{one:{claimedUid:'t'},disabled:{active:false},old:{claimedUid:'revoked'},removed:{claimedUid:'missing'}},'owner');
 assert.equal(rows.length,1);assert.equal(rows[0].id,'one');
});
test('unclaimed invitations can preview their assigned classes',()=>{
 assert.deepEqual(entries({},{i:{email:'new@example.com',classIds:{new:true}}},'owner')[0].classIds,['new']);
});
test('non-owners cannot read the teacher directory',async()=>{
 let reads=0;const db={ref(){reads++;throw Error('unexpected read')}};
 for(const access of [{authorized:true,role:'teacher'},{authorized:false,role:'admin'},{}])await assert.rejects(list(db,'b3',access,'owner'),/Only the owner/);
 assert.equal(reads,0);
});
test('owner preview reads only the workspace teacher and invitation records',async()=>{
 const paths=[];const db={ref(path){paths.push(path);return {once:async()=>({val:()=>({})})}}};
 assert.deepEqual(await list(db,'b3',{authorized:true,role:'admin'},'owner'),[]);
 assert.deepEqual(paths,['b3Games/workspaces/b3/teachers','b3Games/workspaces/b3/teacherInvites']);
});

test('Chazara only skips the UID-based teacher lookup inside a verified read-only preview',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync('chazara/teacher.html','utf8');
 const predicate=html.match(/function needsTeacherAssignmentRefresh\(access\)\{[^\n]+\}/)?.[0];
 assert.ok(predicate,'Chazara must have an explicit owner-preview exception');
 const withGuard=vm.runInNewContext(predicate+';needsTeacherAssignmentRefresh',{window:{B3_READ_ONLY_TEACHER_PREVIEW:true}});
 const withoutGuard=vm.runInNewContext(predicate+';needsTeacherAssignmentRefresh',{window:{B3_READ_ONLY_TEACHER_PREVIEW:false}});
 assert.equal(withGuard({role:'teacher',preview:true}),false,'verified preview uses selected teacher scope');
 assert.equal(withGuard({role:'teacher',preview:false}),true,'real teacher reloads live class assignments');
 assert.equal(withoutGuard({role:'teacher',preview:true}),true,'URL/forged preview flag alone cannot bypass teacher lookup');
 assert.equal(withGuard({role:'admin',preview:false}),false,'owners use administrator scope');
 assert.equal((html.match(/if\(needsTeacherAssignmentRefresh\(access\)\)\{/g)||[]).length,2,
  'initial load and one-minute refresh must have the same policy');
});

function readonlyAccess(previewContext){
 const fs=require('node:fs'),vm=require('node:vm');
 const noop=()=>{},proto=function(){};proto.prototype={};
 const api={getCurrentAccess:()=>({authorized:true,role:'admin'})};
 const win={B3SiteSettings:api,fetch:async()=>({}),addEventListener:noop};
 win.parent={__B3_PREVIEW_CONTEXT:previewContext,location:{origin:'https://example.test'}};
 const sandbox={window:win,document:{addEventListener:noop,documentElement:{replaceChildren:noop},createTextNode:noop},
  XMLHttpRequest:proto,HTMLFormElement:proto,navigator:{},location:{href:'https://example.test/'},URL,Promise,Set,Array,Object,String,Error};
 vm.runInNewContext(fs.readFileSync('teacher-preview-readonly.js','utf8'),sandbox);
 const access=api.getCurrentAccess();return {...access,classIds:[...access.classIds]};
}
test('tool preview gives tools every class the teacher is assigned to, selected class first',()=>{
 const access=readonlyAccess({verified:true,teacherName:'T',classId:'b',className:'B',classIds:['a','b','c']});
 assert.deepEqual(access.classIds,['b','a','c']);assert.equal(access.role,'teacher');assert.equal(access.preview,true);
});
test('tool preview drops unsafe class ids and still works without a class list',()=>{
 assert.deepEqual(readonlyAccess({verified:true,classId:'b',classIds:['a','../x','',7,'a']}).classIds,['b','a']);
 assert.deepEqual(readonlyAccess({verified:true,classId:'b'}).classIds,['b']);
});

test('view-as keeps a principal a principal, so the owner sees the same home (School usage report button)',()=>{
 const rows=entries({p:{role:'teacher',accountType:'principal',classIds:{a:true},supervisedTeachers:{t1:{name:'Rabbi T',classIds:{a:true}}}},t:{role:'teacher',accountType:'teacher',classIds:{b:true}}},
  {pi:{email:'p@example.com',claimedUid:'p',role:'principal',accountType:'principal'},ti:{email:'t@example.com',claimedUid:'t'},ni:{email:'n@example.com',role:'principal',classIds:{c:true}}},'owner');
 const by=Object.fromEntries(rows.map(r=>[r.id,r]));
 assert.equal(by.pi.accountType,'principal');assert.deepEqual(Object.keys(by.pi.supervisedTeachers),['t1']);
 assert.equal(by.ti.accountType,'teacher');assert.deepEqual(by.ti.supervisedTeachers,{});
 assert.equal(by.ni.accountType,'principal');
});
test('teacher home shows the School usage report button for a principal, in view-as too',()=>{
 const html=require('node:fs').readFileSync('teacher-home.html','utf8');
 assert.match(html,/const principal=access\.accountType==="principal";/,'view-as must not hide the principal home');
 assert.match(html,/class="school-usage-btn" href="school-usage-report\/index\.html"/);
 assert.match(html,/accountType:teacher\.accountType==='principal'\?'principal':'teacher'/,'preview carries the account type');
});
test('teacher home loads principal-scope.js (the live principal access refresh uses B3PrincipalScope)',()=>{
 const html=require('node:fs').readFileSync('teacher-home.html','utf8');
 assert.match(html,/<script src="principal-scope\.js/);
 assert.ok(html.indexOf('principal-scope.js')<html.indexOf('B3PrincipalScope.accessFromPrincipalRecord'));
});
