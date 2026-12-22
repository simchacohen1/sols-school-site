const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
// Runs the real inline script of teacher-home.html against a fake page and a fake database.
// The screen itself (B3TeacherHomeUI) is replaced by a recorder, so these tests check WHAT the page hands to the screen.
function dashboard(rows,search=''){
 const nodes={},reads=[],listeners={},calls=[];
 const node=id=>nodes[id]||(nodes[id]={classList:{values:new Set(),add(...v){v.forEach(x=>this.values.add(x))},remove(...v){v.forEach(x=>this.values.delete(x))},toggle(c,on){on?this.values.add(c):this.values.delete(c)}},style:{},value:'',parentElement:{appendChild(){},querySelector(){return {}}},innerHTML:'',textContent:'',replaceChildren(){this.innerHTML=''},querySelector(){return null},insertBefore(){},firstChild:null});
 const api={workspaceId:'b3-2026',onAuthStateChanged:cb=>api.callback=cb};
 const document={getElementById:node,querySelector:()=>node('.th-mid'),createElement:()=>({set textContent(v){this.innerHTML=String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}})};
 const db={ref:p=>({
  once:async()=>{reads.push(p);return {val:()=>rows[p]||{},exists:()=>!!rows[p]}},
  on:(event,listener)=>{listeners[p]=listener;listener({val:()=>rows[p]||null})},
  off:(event,listener)=>{if(listeners[p]===listener)delete listeners[p]}
 })};
 const html=fs.readFileSync('teacher-home.html','utf8'),code=html.match(/<script>\s*(\(function\(\)\{[\s\S]*?)<\/script>/)[1];
 const fakeUi={create:()=>({setClass:c=>calls.push(c),destroy(){},fit(){},openAdmin(){return false}})};
 const fakeStore={createStore:()=>({load:async()=>null,save:async()=>'cloud'})};
 vm.runInNewContext(code,{URLSearchParams,window:{B3HomeToolRegistry:(require('../shared/home-tool-registry.js'),globalThis.B3HomeToolRegistry),B3TeacherHomeLayout:require('../shared/teacher-home-layout.js'),B3TeacherHomeUI:fakeUi,B3TeacherHomeStore:fakeStore,B3SiteSettings:api,B3_FIREBASE_CONFIG:{},B3PrincipalScope:require('../principal-scope.js'),addEventListener(){},localStorage:{getItem(){return null},setItem(){}}},B3TeacherHomeUI:fakeUi,B3TeacherHomeStore:fakeStore,firebase:{apps:[{}],database:()=>db},document,location:{search,replace(){}},console,setTimeout,Promise});
 return {nodes,reads,listeners,calls,run:access=>api.callback({email:'teacher@test',uid:'principal-1'},true,access)};
}
test('regular teacher receives icon tiles with selected-class links',async()=>{
 const x=dashboard({'b3Games/workspaces/b3-2026/classes/mine':{name:'Mine',active:true,toolGrants:{chazara:true,yiddish:true,'weekly-quiz':false}}});
 await x.run({authorized:true,role:'teacher',classIds:['mine']});
 const c=x.calls.at(-1),t=c.tiles;
 assert.equal(t.chazara.icon,'🔁');assert.equal(t.chazara.href,'chazara-cycle/teacher.html?class=mine'); // the new Chazara class report (owner, 22 Dec 2026)
 assert.equal(t.yiddish.iconKind,'img');assert.match(t.yiddish.icon,/yiddish-icon-v2\.png/);
 assert.ok(!t['weekly-quiz'],'a tool the class does not have is never offered');
 assert.ok(t['class-activities']&&t['activity-history'],'tools every class has');
 assert.deepEqual(x.reads,['b3Games/siteSettings/games','b3Games/workspaces/b3-2026/classes/mine']);
 assert.equal(c.canEdit,true,'a signed-in teacher can edit her own home');
 assert.equal(c.admin,null,'no Admin section for a teacher');
 assert.ok(!c.sideItems['nigri-sync'],'owner-only tools never reach a teacher');
 assert.ok(c.sideItems['manage-class']&&c.sideItems.approvals&&c.sideItems['follow-teacher']&&c.sideItems['bug-reports']);
});
test('a tool the owner hid from the boys keeps its tile for a teacher, marked hidden (he may show it to the class)',async()=>{
 const cls={name:'Mine',active:true,toolGrants:{chazara:true,'my-island':true}};
 for(const [value,hidden] of [[false,true],[true,false],[undefined,false]]){
  const x=dashboard({'b3Games/workspaces/b3-2026/classes/mine':cls,'b3Games/siteSettings/games':{'my-island':value}});
  await x.run({authorized:true,role:'teacher',classIds:['mine']});
  const t=x.calls.at(-1).tiles;
  assert.ok(t['my-island'],'my-island = '+value);
  assert.equal(/\(hidden\)$/.test(t['my-island'].title),hidden,'my-island = '+value);
  assert.ok(t.chazara,'other tools are not touched');
 }
});
test('disabled classes produce no teacher tiles',async()=>{
 const x=dashboard({'b3Games/workspaces/b3-2026/classes/mine':{active:false,toolGrants:{chazara:true}}});
 await x.run({authorized:true,role:'teacher',classIds:['mine']});
 assert.ok(!x.calls.some(c=>c.tiles.chazara));
});
test('administrator student tool entry lists active classes without using wildcard as a class ID',async()=>{
 const root='b3Games/workspaces/b3-2026/classes',row={name:'ET',active:true,members:{child:{active:true}}};
 const x=dashboard({[root]:{et:row,off:{active:false}},[root+'/et']:row},'?manageStudentTools=1');
 await x.run({authorized:true,role:'admin',classIds:['*']});
 assert.deepEqual(x.reads,[root,'b3Games/siteSettings/games',root+'/et']);assert.match(x.nodes.homeClassPick.innerHTML,/ET/);assert.doesNotMatch(x.nodes.homeClassPick.innerHTML,/off/);
});
test('teacher entry waits for auth before showing Google sign-in to signed-out visitors',async()=>{
 const x=dashboard({});
 // The actual page initially displays a neutral loading gate, not a login form.
 assert.equal(x.nodes.gate,undefined);
 assert.match(fs.readFileSync('teacher-home.html','utf8'),/id="gate" class="gate gate-loading"><span class="b3-spinner"/);
 await x.run({authorized:false,role:'',classIds:[]});
 assert.match(x.nodes.gate.innerHTML,/Sign in with Google/);
 assert.equal(x.reads.length,0);
});
test('principal dashboard removes class choices immediately when supervision is revoked',async()=>{
 const teacherPath='b3Games/workspaces/b3-2026/teachers/principal-1';
 const x=dashboard({[teacherPath]:{role:'teacher',accountType:'principal',active:true,classIds:{et:true},supervisedTeachers:{rabbiA:{name:'Rabbi A',classIds:{et:true}}}},'b3Games/workspaces/b3-2026/classes/et':{name:'ET',active:true,toolGrants:{chazara:true}}},'?classes=1');
 await x.run({authorized:true,role:'teacher',accountType:'principal',classIds:['et'],supervisedTeachers:{rabbiA:{name:'Rabbi A',classIds:{et:true}}}});
 await new Promise(setImmediate);
 assert.match(x.nodes.homeClassPick.innerHTML,/ET/);
 assert.ok(x.calls.some(c=>c.tiles.chazara));
 x.listeners[teacherPath]({val:()=>({role:'teacher',accountType:'principal',active:false,classIds:{}})});
 await new Promise(setImmediate);
 assert.ok(x.nodes.thShell.classList.values.has('hidden'),'the whole screen is hidden once supervision is revoked');
 assert.ok(!x.nodes.gate.classList.values.has('hidden'));
});
test('principal lands on Principal Home tiles, not a class\'s teacher tools',async()=>{
 const teacherPath='b3Games/workspaces/b3-2026/teachers/principal-1';
 const x=dashboard({[teacherPath]:{role:'teacher',accountType:'principal',active:true,classIds:{et:true},supervisedTeachers:{rabbiA:{name:'Rabbi A',classIds:{et:true}}}},'b3Games/workspaces/b3-2026/classes/et':{name:'ET',active:true,toolGrants:{chazara:true}}});
 await x.run({authorized:true,role:'teacher',accountType:'principal',classIds:['et'],supervisedTeachers:{rabbiA:{name:'Rabbi A',classIds:{et:true}}}});
 await new Promise(setImmediate);
 for(const id of ['phStudentReport','phUsage','phExport'])assert.match(x.nodes.principalSummary.innerHTML,new RegExp('id="'+id+'"'));
 assert.equal(x.calls.length,0,'no class tiles are drawn on Principal Home');
 assert.ok(x.nodes.thHomeBox.classList.values.has('hidden'));
});
