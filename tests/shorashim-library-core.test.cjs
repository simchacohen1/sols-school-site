'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const L=require('../shorashim/library-core.js');
const U=require('../shorashim/units.js');

const word=(id,extra={})=>({id,front:'ש'+id,english:'w'+id,...extra});
const catalog={shorashim:[word('a',{perek:18}),word('b',{perek:18}),word('c',{listName:'Animals'}),word('d')],prefix:[],suffix:[]};
const settings={namedLists:{shorashim:['Empty list']},unitLabels:{'perek:18':'Vayera 18'}};

test('lists: perakim, named lists, empty named lists, counts and labels',()=>{
  const lists=L.listsOf(catalog,settings);
  const byKey=Object.fromEntries(lists.map(l=>[l.key,l]));
  assert.equal(byKey['perek:18'].count,2);
  assert.equal(byKey['perek:18'].label,'Vayera 18');
  assert.equal(byKey['list:Animals'].count,1);
  assert.equal(byKey['list:Main List'].count,1);
  assert.equal(byKey['list:Empty list'].count,0);
});

test('migration: a class list with no record is assigned to the whole class; nothing is rewritten',()=>{
  const list=L.listsOf(catalog,settings).find(l=>l.key==='perek:18');
  const cls=[{id:'alef',name:'Alef',catalog,settings:{},students:[{id:'s1',name:'Moshe'}]}];
  const a=L.assignmentsFor(list,cls);
  assert.deepEqual(a.map(x=>[x.classId,x.mode]),[['alef','class']]);
  assert.equal(L.assignedLine(a),'Assigned to: Alef (whole class)');
  assert.equal(L.assignedLine([]),'Not assigned');
});

test('students-only and not-assigned records',()=>{
  const list=L.listsOf(catalog,settings).find(l=>l.key==='perek:18');
  const st=[{id:'s1',name:'Moshe'},{id:'s2',name:'Dovid'}];
  let s=L.setAssignment({},list.key,{mode:'students',students:['s1','s1']});
  assert.deepEqual(s.listAssignments[L.storageKey(list.key)],{mode:'students',students:['s1']});
  let a=L.assignmentsFor(list,[{id:'alef',name:'Alef',catalog,settings:s,students:st}]);
  assert.equal(L.assignedLine(a),'Assigned to: Alef (Moshe)');
  s=L.setAssignment(s,list.key,{mode:'none'});
  assert.equal(L.assignmentsFor(list,[{id:'alef',name:'Alef',catalog,settings:s,students:st}]).length,0);
  s=L.setAssignment(s,list.key,{mode:'class'});
  assert.equal(s.listAssignments,undefined); // back to whole class: record removed
});

test('student side: only restricted lists change what a student can use',()=>{
  const item=word('a',{perek:18});
  assert.equal(L.studentMayUse(item,{},'s1'),true);
  const only=L.setAssignment({},'perek:18',{mode:'students',students:['s1']});
  assert.equal(L.studentMayUse(item,only,'s1'),true);
  assert.equal(L.studentMayUse(item,only,'s2'),false);
  assert.equal(L.studentMayUse(item,L.setAssignment({},'perek:18',{mode:'none'}),'s1'),false);
  assert.equal(L.studentMayUse(word('x',{bookletWeek:1}),only,'s2'),true);
  assert.equal(L.studentMayUse(word('c',{listName:'Animals'}),only,'s2'),true); // other lists untouched
});

test('sharing: record and copy into a library never replace existing words',()=>{
  const list=L.listsOf(catalog,settings).find(l=>l.key==='list:Animals');
  const items=L.itemsOfList(catalog,list.key);
  const rec=L.sharedRecord(list,items,'Rabbi A');
  assert.equal(rec.count,1);assert.equal(rec.ownerName,'Rabbi A');
  const mine={shorashim:[word('c',{english:'my own edit',listName:'Animals'})],prefix:[],suffix:[]};
  const r=L.copySharedIntoCatalog(mine,rec);
  assert.equal(r.added,0);
  assert.equal(r.catalog.shorashim[0].english,'my own edit');
  const r2=L.copySharedIntoCatalog({shorashim:[],prefix:[],suffix:[]},rec);
  assert.equal(r2.added,1);
});

test('wiring: library UI, student enforcement, rules',()=>{
  const fs=require('node:fs'),r=p=>fs.readFileSync(p,'utf8');
  const html=r('shorashim/teacher.html'),ui=r('shorashim/library-ui.js'),app=r('shorashim/app.js'),idx=r('shorashim/index.html');
  assert.ok(html.includes('id="shorashimLibrary"')&&html.indexOf('library-core.js')<html.indexOf('library-ui.js'));
  for(const t of ['My Library','Shared by teachers','Assigned'])assert.ok(ui.includes(t),t);
  for(const t of ['Mine','Shared','Not assigned','Copy to my library','Whole class','Specific boys'])assert.ok(ui.includes(t)||r('shorashim/library-core.js').includes(t),t);
  assert.match(app,/function isStudentAvailable\(item\)\{[^}]*listAllowedForStudent/);
  assert.ok(idx.includes('library-core.js'));
  for(const f of ['firebase-rules.hardened.json','staging/database.rules.json']){
    const sh=JSON.parse(r(f)).rules.shorashimSharedLists;
    assert.ok(sh&&sh.$uid['.write'].includes('$uid == auth.uid'),f);
    assert.ok(!/b3-games\.|simcha5770/.test(JSON.stringify(sh))||f==='firebase-rules.hardened.json');
  }
  // never deletes class words or student cards
  assert.ok(!/state\.catalog[^;]*\.filter\([^)]*U\.unitKey/.test(ui));
});
