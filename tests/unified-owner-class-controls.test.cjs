'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function harness(classId='testing') {
  const html=fs.readFileSync('admin.html','utf8');
  const start=html.indexOf('function cpFeatureOf(tool)'),times=html.indexOf('// The times of every class outside B3 (class-day.js)');
  const end=html.indexOf('async function cpSave(',start);
  const B3ClassDay=require('../class-day.js');
  assert.ok(start>0&&end>start,'Owner class editor must exist');
  const controls={
    lock:{dataset:{cpBig:'locked'}},
    open:{dataset:{cpBig:'open'}},
    timed15:{dataset:{cpNewTimed:'15'}},
    starHalacha:{dataset:{cpNewstar:'halacha'}},
    starQuiz:{dataset:{cpNewstar:'chumash-quiz'}},
    lockMishnayos:{dataset:{cpTilelock:'record-mishnayos'}},
    halacha:{dataset:{cpGrant:'halacha'}},
    posuk:{dataset:{cpGrant:'posuk-practice-scroll'}}
  };
  const panel={
    innerHTML:'',
    querySelectorAll(query){
      if(query==='[data-cp-big]')return [controls.open,controls.lock];
      if(query==='[data-cp-newstar]')return [controls.starHalacha,controls.starQuiz];
      if(query==='[data-cp-new-timed]')return [controls.timed15];
      if(query==='[data-cp-tilelock]')return [controls.lockMishnayos];
      if(query==='[data-cp-grant]')return [controls.halacha,controls.posuk];
      return [];
    }
  };
  const writes=[],lockCalls=[],choices=[];
  const db={ref(path=''){
    return {
      async set(value){writes.push({path,method:'set',value})},
      async update(value){writes.push({path,method:'update',value})},
      on(){},
      async once(){return {val:()=>null}}
    };
  }};
  const classes={
    et:{name:'ET',active:true},
    wt:{name:'WT',active:true},
    testing:{name:'Testing',active:true,toolGrants:{halacha:true}},
    family_and_friends:{name:'Family and Friends',active:true,toolGrants:{halacha:false}}
  };
  const ctx={
    B3ClassDay,currentTab:'access',renderOwnerControl:()=>{},
    cpClass:classId,cpRecords:classes,cpSettings:{siteEnabled:true},
    cpBusy:false,cpMsg:'',frame:{contentWindow:{
      firebase:{database:()=>db},B3SiteSettings:{workspaceId:'b3-2026'}
    }},
    document:{getElementById:()=>null},
    cpGames:()=>[{id:'halacha',name:'Halacha'},{id:'posuk-practice-scroll',name:'Posuk Practice'}],
    cpClassTabs:()=>'',cpBindClassTabs:()=>{},cpEsc:String,
    cpApi:()=>({setClassChoice:async(id,choice)=>{choices.push([id,choice])},newYorkMidnightMs:()=>1900000000000,updateSiteEnabled:async()=>{throw Error('Unexpected global update')},manageStudentLocks:async(id,body)=>{lockCalls.push({id,...body});return {ok:true}}}),
    cpSave:async(fn)=>await fn(),console
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(times,html.indexOf('function cpEsc(',times))+html.slice(start,end),ctx);
  return {ctx,panel,controls,writes,lockCalls,choices,render:()=>ctx.renderOwnerPlatformClass(panel)};
}
const ROOT='b3Games/workspaces/b3-2026/classes';

test('Locked is the one choice of that class only: no feature is locked one by one (that would outlast the lock)',async()=>{
  const x=harness('testing');
  x.render();
  assert.match(x.panel.innerHTML,/Testing/);
  await x.controls.lock.onclick();
  assert.deepEqual(x.choices,[['testing','locked']]);assert.deepEqual(x.writes,[]);assert.deepEqual(x.lockCalls,[]);
});

test('Open is the one choice, and it also switches every tool of that class on and clears the Arcade own lock',async()=>{
  const x=harness('testing');
  x.render();
  await x.controls.open.onclick();
  // OPEN also clears the Arcade's own "Lock Games" button (one more layer, a separate write).
  const arcade=x.writes.filter(w=>/\/gamesLocked$/.test(w.path));
  assert.equal(arcade.length,1);assert.equal(arcade[0].value,null);
  x.writes.splice(0,x.writes.length,...x.writes.filter(w=>!/\/gamesLocked$/.test(w.path)));
  assert.equal(x.writes.length,1);
  const update=x.writes[0].value;
  assert.deepEqual(x.choices,[['testing','open']]);
  assert.equal(update[ROOT+'/testing/toolGrants/halacha'],true);
  assert.equal(update[ROOT+'/testing/toolGrants/posuk-practice-scroll'],true);
  assert.ok(Object.keys(update).every(k=>k.startsWith(ROOT+'/testing/')),'only the selected class is written');
});

test('15 min after LOCK opens the features first, then sets the class open-until time',async()=>{
  const x=harness('testing');
  x.render();
  await x.controls.lock.onclick();
  x.lockCalls.length=0;x.writes.length=0;
  await x.controls.timed15.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(x.lockCalls)),[{id:'testing',action:'setAll',locked:false}],'feature locks are cleared even if the panel has not yet seen them');
  assert.equal(x.writes.filter(w=>/\/gamesLocked$/.test(w.path)).length,1,'the Arcade own lock is cleared too');
  x.writes.splice(0,x.writes.length,...x.writes.filter(w=>!/\/gamesLocked$/.test(w.path)));
  assert.equal(x.writes.length,1);
  assert.equal(x.writes[0].path,ROOT+'/testing/access/openUntil');
  assert.equal(x.writes[0].method,'set');
  const left=x.writes[0].value-Date.now();
  assert.ok(left>14*60000&&left<=15*60000+1000,'about 15 minutes from now');
});

test('star: a starred tool stays open while the class is locked (saved as access/stars/<tool>, feature lock opened with it)',async()=>{
  const x=harness('testing');
  x.render();
  await x.controls.starHalacha.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(x.writes)),[{path:ROOT+'/testing/access/stars/halacha',method:'set',value:1900000000000}]);
  assert.deepEqual(JSON.parse(JSON.stringify(x.lockCalls)),[{id:'testing',action:'setFeature',featureId:'halacha',locked:false}]);
});

test('each Chumash Cheder tile has its own star and its own lock',async()=>{
  const x=harness('testing');
  x.render();
  assert.match(x.panel.innerHTML,/Chumash/);
  for(const key of ['posuk-practice-scroll','chumash-quiz','record-mishnayos','record-mishnayos-quiz'])assert.match(x.panel.innerHTML,new RegExp('data-cp-newstar="'+key+'"'));
  for(const key of ['posuk-practice-scroll','chumash-quiz','record-mishnayos','record-mishnayos-quiz'])assert.match(x.panel.innerHTML,new RegExp('data-cp-tilelock="'+key+'"'));
  await x.controls.starQuiz.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(x.writes)),[
    {path:ROOT+'/testing/toolGrants/posuk-practice-scroll',method:'set',value:true},
    {path:ROOT+'/testing/access/stars/chumash-quiz',method:'set',value:1900000000000}],'only the quiz tile is starred; the tool is switched on first');
  assert.deepEqual(JSON.parse(JSON.stringify(x.lockCalls)),[{id:'testing',action:'setFeature',featureId:'chumash-quiz',locked:false}],'only that tile feature is unlocked');
  x.lockCalls.length=0;
  await x.controls.lockMishnayos.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(x.lockCalls)),[{id:'testing',action:'setFeature',featureId:'record-mishnayos',locked:true}],'locking one tile locks only that tile');
});

test('Class Access shows the same three choices as Teacher Home, with what the class is doing now',()=>{
  const x=harness('testing');
  x.render();
  for(const word of ['Keep to schedule','Locked','Open'])assert.ok(x.panel.innerHTML.includes(word),word);
  for(const id of ['auto','locked','open'])assert.match(x.panel.innerHTML,new RegExp('data-cp-big="'+id+'"'));
  x.ctx.cpRecords.testing.access={mode:'locked',modeUntil:Date.now()-1000};
  x.render();
  assert.match(x.panel.innerHTML,/Testing is OPEN/,'a Locked that ended keeps to the schedule again');
});

test('student pages honour the timed unlock and stars: game gate, student home page, Arcade server rule',()=>{
  const gate=fs.readFileSync('game-gate.js','utf8'),home=fs.readFileSync('index.html','utf8');
  assert.match(gate,/access\.stars\[starKey\]/);
  assert.match(gate,/record-mishnayos-quiz/);assert.match(gate,/chumash-quiz/);
  assert.match(gate,/access: assignedClass && assignedClass\.access/);
  assert.match(home,/access:myClassRecord\?\.access/);
  assert.match(home,/accessNow\.stars/);
  const policy=require('../backend/functions/multiplayer-lock-policy.cjs'),t=new Date('2026-11-23T16:00:00Z');
  const ok=(access)=>policy.allowsMultiplayer({actorRole:'student',classId:'testing',studentId:'x',settings:{siteEnabled:true},classRow:{siteEnabled:true,access},date:t});
  assert.equal(ok({mode:'locked'}),false);
  assert.equal(ok({mode:'locked',stars:{'multiplayer-center':t.getTime()+60000}}),true,'starred Arcade opens while locked');
  assert.equal(ok({mode:'locked',stars:{'multiplayer-center':t.getTime()-60000}}),false,'and stops when the star ends');
  assert.equal(ok({mode:'locked',openUntil:t.getTime()+60000}),true);
});

test('Halacha is changed for the selected class only',async()=>{
  const x=harness('testing');
  x.render();
  await x.controls.halacha.onclick();
  assert.deepEqual(x.writes,[{path:ROOT+'/testing/toolGrants/halacha',method:'set',value:false}]);
  x.ctx.cpClass='family_and_friends';
  x.render();
  await x.controls.halacha.onclick();
  assert.deepEqual(x.writes[1],{path:ROOT+'/family_and_friends/toolGrants/halacha',method:'set',value:true});
});

test('new classes retain distinct tools and can be selected without ET/WT hardcoding',()=>{
  const x=harness('family_and_friends');
  x.render();
  assert.match(x.panel.innerHTML,/Family and Friends/);
  assert.match(x.panel.innerHTML,/data-cp-grant/);
  assert.match(x.panel.innerHTML,/data-cp-big/);
});
