'use strict';
// Regression (owner, B3 ET, 14 Dec 2026): Class Pointer was closed for the class ("Lock · All closed"), the teacher opened an Interactive,
// and the boys saw nothing. Now the teacher's Class Pointer page asks "Class Pointer is closed for the boys. Open it?" when the lesson
// runs, and when he opens an Interactive or shows a boy to the class; one click opens it (the 🔒 panel's own Open write).
// Run: node tests/class-pointer-open-check.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const policy=require('../arcade-open-policy.js');
const tick=()=>new Promise(r=>setTimeout(r,0));

function fakeEl(tag){
  const el={tagName:String(tag).toUpperCase(),children:[],style:{},attrs:{},listeners:{},textContent:'',hidden:false,disabled:false,id:'',
    setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},
    addEventListener(t,f){(this.listeners[t]=this.listeners[t]||[]).push(f)},
    click(){for(const f of this.listeners.click||[])f({preventDefault(){}})},
    append(...c){for(const x of c){x.parent=this;this.children.push(x)}},
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null},
    showModal(){this.open=true},close(){this.open=false},focus(){}};
  return el;
}
function find(el,id){if(el.id===id)return el;for(const c of el.children){const f=find(c,id);if(f)return f}return null}

function page({access={},signedIn=true,cls='TEST-X',started=false,denied=false}={}){
  const data={['multiplayerCenter/workspaces/b3-2026/classes/'+cls+'/itemAccess']:access},writes=[],statuses=[],timers=[];
  const db={ref(p){return{once:async()=>({val:()=>p===undefined?null:(data[p]===undefined?null:data[p])}),
    update:async paths=>{if(denied)throw Object.assign(Error('denied'),{code:'PERMISSION_DENIED'});writes.push(paths)}}}};
  const body=fakeEl('body');
  const window={B3ArcadeOpen:policy,B3_APP_CONTEXT:{workspaceId:'b3-2026'},
    firebase:{database:()=>db,auth:()=>({currentUser:signedIn?{uid:'t1'}:null})},
    ClassPointerBridge:{started:()=>started,status:t=>statuses.push(t)}};
  const ctx={window,document:{createElement:fakeEl,body},location:{href:'https://x.test/class-pointer-prototype/classroom.html?dashboard=teacher&class='+cls},
    URL,setInterval:f=>{timers.push(f);return timers.length},setTimeout,clearTimeout,Date,Math,Promise,Object,String,Number,Array,console};
  vm.createContext(ctx);vm.runInContext(read('class-pointer-prototype/class-pointer-open-check.js'),ctx);
  return{window,C:window.ClassPointerOpenCheck,body,writes,statuses,timers,setStarted:v=>{window.ClassPointerBridge.started=()=>v},dialog:()=>find(body,'cpOpenCheck')};
}

test('Class Pointer open for the class: nothing is asked',async()=>{
  const p=page({access:{defaultOn:{'class-pointer':true}}});
  assert.equal(await p.C.check('interactive'),true);
  assert.equal(p.dialog(),null);assert.equal(p.writes.length,0);
});

test('closed (the default) + Interactive: a real dialog asks; "Open Class Pointer for today" writes the 🔒 panel\'s Open for class-pointer only',async()=>{
  const p=page();
  assert.equal(await p.C.isOpen(),false);
  const answer=p.C.check('interactive');await tick();await tick();
  const d=p.dialog();assert.ok(d,'the dialog shows');assert.ok(d.open,'as a modal dialog');
  assert.match(JSON.stringify(d.children.map(c=>c.textContent)),/closed for the boys/);
  assert.match(JSON.stringify(d.children.map(c=>c.textContent)),/your Interactive/);
  assert.ok(d.attrs['data-overlap-ok'],'a real dialog, marked as deliberate layering');
  find(d,'cpOpenCheckOpen').click();
  assert.equal(await answer,true);
  assert.equal(p.writes.length,1);
  const w=p.writes[0],base='multiplayerCenter/workspaces/b3-2026/classes/TEST-X/itemAccess/';
  assert.deepEqual(Object.keys(w).sort(),[base+'closedUntil/class-pointer',base+'openUntil/class-pointer']);
  assert.ok(w[base+'openUntil/class-pointer']>Date.now(),'open until later today');
  assert.equal(w[base+'closedUntil/class-pointer'],null);
  assert.equal(p.dialog(),null,'the dialog is gone');
  // And with that write applied, the shared rule says open.
  assert.equal(policy.evaluate({itemAccess:{openUntil:{'class-pointer':w[base+'openUntil/class-pointer']}}},'class-pointer',Date.now()).open,true);
});

test('"Keep it closed": nothing is written; the lesson start is not asked again, but Interactive / Show to class ask again',async()=>{
  const p=page();
  const a=p.C.check('lesson');await tick();await tick();
  find(p.dialog(),'cpOpenCheckKeep').click();
  assert.equal(await a,false);assert.equal(p.writes.length,0);
  assert.equal(await p.C.check('lesson'),false);assert.equal(p.dialog(),null,'not asked twice for the same lesson');
  const b=p.C.check('show');await tick();await tick();
  assert.ok(p.dialog(),'Show to class asks again');
  assert.match(JSON.stringify(p.dialog().children.map(c=>c.textContent)),/the boy you are showing/);
  find(p.dialog(),'cpOpenCheckKeep').click();await b;
});

test('the lesson starting on the page triggers the check once',async()=>{
  const p=page();
  assert.equal(p.timers.length,1);
  p.timers[0]();await tick();assert.equal(p.dialog(),null,'no lesson yet: nothing');
  p.setStarted(true);p.timers[0]();await tick();await tick();
  assert.ok(p.dialog(),'lesson started: asked');
  assert.match(JSON.stringify(p.dialog().children.map(c=>c.textContent)),/your lesson/);
});

test('a refused write says so and lets him try again; not signed in or no class: nothing is shown',async()=>{
  const p=page({denied:true});
  const a=p.C.check('interactive');await tick();await tick();
  find(p.dialog(),'cpOpenCheckOpen').click();await tick();await tick();
  assert.ok(p.dialog(),'still open after the refusal');
  assert.equal(find(p.dialog(),'cpOpenCheckOpen').textContent,'Try again');
  find(p.dialog(),'cpOpenCheckKeep').click();await a;
  assert.equal(await page({signedIn:false}).C.check('interactive'),null);
  assert.equal(await page({cls:'bad id!'}).C.check('interactive'),null);
});

test('wiring: the Class Pointer teacher page loads it; Interactive and Show to class call it',()=>{
  const html=read('class-pointer-prototype/classroom.html');
  assert.match(html,/<script defer src="class-pointer-open-check\.js\?v=[^"]+"><\/script>/);
  assert.ok(html.indexOf('arcade-open-policy.js')<html.indexOf('class-pointer-open-check.js'),'after the shared open/closed rule');
  assert.match(read('class-pointer-prototype/interactive-mode.js'),/ClassPointerOpenCheck\?\.check\?\.\('interactive'\)/);
  assert.match(read('class-pointer-prototype/teacher-present.js'),/ClassPointerOpenCheck\?\.check\?\.\('show'\)/);
});
