'use strict';
// Every board (page) can have its own Hebrew tiles activity: sending a list, checking answers on the teacher's page, and saving.
// Runs the real student-boards.js for the teacher and for a student against small fakes, with their messages passed between them.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',name),'utf8');
const P=require('../class-pointer-prototype/board-posuk-core.js');
const T=require('../class-pointer-prototype/board-tiles-core.js');
const plain=value=>JSON.parse(JSON.stringify(value));

function page(bridge,teacher){
  const created=[],byId=new Map();
  const element=tag=>{
    const node={tag,className:'',style:{cssText:'',setProperty(){}},dataset:{},children:[],listeners:{},attrs:{},hidden:false,disabled:false,textContent:'',title:'',value:'',clientWidth:800,clientHeight:450,
      classes:new Set(),setAttribute(k,v){this.attrs[k]=String(v)},removeAttribute(k){delete this.attrs[k]},getAttribute(k){return this.attrs[k]??null},
      append(...n){this.children.push(...n)},appendChild(n){this.children.push(n);return n},prepend(...n){this.children.unshift(...n)},replaceChildren(...n){this.children=n},insertBefore(n){this.children.push(n);return n},
      after(){},before(){},remove(){},focus(){},matches(){return false},addEventListener(t,f){(this.listeners[t]??=[]).push(f)},dispatchEvent(){return true},
      click(){if(!this.disabled)for(const f of this.listeners.click||[])f({stopPropagation(){},target:this})},getBoundingClientRect(){return{left:0,top:0,width:800,height:450}},getClientRects(){return[{}]},play(){return Promise.resolve()},
      getContext(){return new Proxy({},{get:(t,k)=>k in t?t[k]:()=>({width:10}),set:(t,k,v)=>{t[k]=v;return true}})},closest(){return null},querySelector(){return null},querySelectorAll(){return[]}};
    node.classList={contains:c=>node.classes.has(c),add:c=>node.classes.add(c),remove:c=>node.classes.delete(c),toggle(c,on){const want=on===undefined?!node.classes.has(c):!!on;node.classes[want?'add':'delete'](c);return want}};
    created.push(node);return node;
  };
  for(const id of ['stage','studentBoards','joinLink','endClass'])byId.set(id,element('div'));
  const document={createElement:element,createTextNode:t=>({textContent:t}),getElementById:id=>teacher||id==='stage'?byId.get(id)||null:null,addEventListener(){},dispatchEvent(){return true},querySelector:()=>null,querySelectorAll:()=>[],head:element('head'),body:element('body'),fullscreenElement:null,currentScript:null};
  class E{constructor(t){this.type=t}}class Observer{observe(){}disconnect(){}}
  const window={ClassPointerBridge:bridge,ClassPointerDashboard:{requestStudentDestination:async()=>{},setStudentScreenSharing:async()=>{},students:async()=>[]}};
  const ctx={window,document,Event:E,CustomEvent:E,PointerEvent:E,ResizeObserver:Observer,MutationObserver:Observer,URL,URLSearchParams,console,Promise,Image:class{},
    getComputedStyle:()=>({columnGap:'10px',paddingLeft:'0px',paddingRight:'0px',paddingTop:'0px',paddingBottom:'0px'}),requestAnimationFrame:f=>setTimeout(f,0),setTimeout,clearTimeout,
    setInterval:(f,ms)=>{const t=setInterval(f,ms);t.unref();return t},clearInterval,location:{search:teacher?'?dashboard=teacher&class=et':'',href:'https://example.test/class-pointer-prototype/classroom.html'},
    firebase:{auth:()=>({currentUser:{getIdToken:async()=>'t'}})},fetch:async()=>({ok:true,status:200,json:async()=>({ok:true})}),confirm:text=>window.onAsk?window.onAsk(text):true,crypto:{randomUUID:()=>'send-'+Math.random().toString(36).slice(2,12)}};
  vm.createContext(ctx);
  for(const file of ['board-pages-core.js','board-tiles-core.js',...(teacher?['board-posuk-core.js']:[]),'student-boards.js'])vm.runInContext(read(file).replace('sendPages,sendPieces,','sendPages,sendPieces,sendActivity,openToSend,'),ctx);
  return{window,created,boards:window.ClassPointerBoards,button:(text,at=0)=>created.filter(n=>n.tag==='button'&&n.textContent===text)[at]};
}
const tick=()=>new Promise(r=>setTimeout(r,25));
// A teacher and boys whose pages are joined, plus every message that went each way.
async function lesson(names=['Arik']){
  const down=[],up=[],boys=[];
  const members=new Map(names.map((name,i)=>['m'+i,{id:'m'+i,name,studentId:name,admitted:true,peerId:'p'+i,connection:{open:true,id:i}}]));
  const teacher=page({isTeacher:true,members:()=>members,started:()=>true,send:(c,message)=>{const m=plain(message);down.push({to:c.id,message:m});boys[c.id]?.boards.fromTeacher(m)},status(){},fail(e){throw Error(String(e))}},true);
  names.forEach((_,i)=>{boys[i]=page({isTeacher:false,embedded:false,sendTeacher:message=>{const m=plain(message);up.push(m);teacher.boards.fromStudent(members.get('m'+i),m);return true},status(){},fail(e){throw Error(String(e))}},false)});
  teacher.boards.navigateWorkspace('whiteboards');await tick();
  return{teacher,boys,down,up,members};
}
const WORDS=[['אָב','father'],['בֵּן','son'],['אֵם','mother']];
const made=(list=WORDS)=>P.make('meaning',list.map(([word,label])=>({word,label})),T.LIMITS);
const saved=boy=>plain(boy.boards.exportBoard());
// The boy puts words in boxes: turn=0 is right, turn=1 puts every word one box too far.
function fill(boy,m,index,turn=0){
  const file=saved(boy),n=m.activity.boxes.length,list=m.activity.boxes.map((b,i)=>({id:m.answers['b'+((i+turn)%n+1)][0],x:.5,y:.7,box:b.id}));
  file.pages[index].tiles=list;file.current=index;assert.equal(boy.boards.importBoard(file),true);
}
const check=boy=>boy.button('✔ Check answers');

test('a list of boards: each board has its own words and boxes, and the answers never leave the teacher’s page',async()=>{
  const l=await lesson(),one=made(),two=made([['יוֹם','day'],['לַיְלָה','night']]);
  assert.equal(await l.teacher.boards.sendPieces([{made:one},{strokes:[],marks:[]},{made:two}]),true);
  const got=saved(l.boys[0]);
  assert.equal(got.pages.length,3);
  assert.deepEqual(got.pages[0].act,one.activity);assert.equal(got.pages[1].act,undefined);assert.deepEqual(got.pages[2].act,two.activity);
  assert.doesNotMatch(JSON.stringify(l.down),/answers/);
});

test('check answers: the teacher’s page scores each board by itself, says only right or not, and counts first try and tries',async()=>{
  const l=await lesson(['Arik','Beni']),[boy,other]=l.boys,one=made(),two=made([['יוֹם','day'],['לַיְלָה','night']]);
  await l.teacher.boards.sendPieces([{made:one},{made:two}]);await tick();
  assert.equal(check(boy).disabled,true,'not before every box is filled');
  boy.boards.importBoard({...saved(boy)});
  l.up.length=0;fill(boy,one,0,1);await tick();
  assert.equal(check(boy).disabled,false);
  l.down.length=0;check(boy).click();await tick();
  const reply=l.down.filter(x=>x.message.type==='board-checked');
  assert.deepEqual(reply,[{to:0,message:{type:'board-checked',pg:reply[0].message.pg,result:{marks:{b1:false,b2:false,b3:false},right:0,total:3,tries:1,first:0}}}],'one private answer');
  const note=boy.created.find(n=>n.className==='boards-check-note');
  assert.equal(note.textContent,'0 of 3 right');
  const label=()=>l.teacher.created.filter(n=>n.className==='board-name').map(n=>n.textContent);
  assert.deepEqual(label(),['Arik · 1 of 2 checked · 0/3','Beni']);
  // The wrong words go back up; then all right on the second try.
  boy.button('↩ Try again').click();await tick();
  assert.ok(saved(boy).pages[0].tiles.every(t=>!t.box));assert.equal(check(boy).disabled,true);
  fill(boy,one,0);await tick();check(boy).click();await tick();
  assert.equal(note.textContent,'🎉 All 3 right!');
  assert.deepEqual(label(),['Arik · 1 of 2 checked · 3/3','Beni']);
  const tile=()=>l.teacher.created.filter(n=>n.className==='board-tile')[0];
  assert.equal(tile().classes.has('all-right'),false,'the second board is not done yet');
  fill(boy,two,1);await tick();check(boy).click();await tick();
  assert.equal(tile().classes.has('all-right'),true);
  // After a refresh the score is still there, with the first try kept apart.
  l.down.length=0;l.teacher.boards.studentJoined(l.members.get('m0'));
  const mode=l.down.find(x=>x.message.type==='board-mode').message;
  assert.deepEqual([mode.pages[0].result.tries,mode.pages[0].result.first,mode.pages[0].result.right],[2,0,3]);
  assert.equal(saved(other).pages[0].tiles.some(t=>t.box),false);
});

test('a student cannot give himself a score or get one early',async()=>{
  const l=await lesson(),one=made(),m=l.members.get('m0');
  await l.teacher.boards.sendPieces([{made:one}]);
  const pg=l.down.at(-1).message.pages[0].id;l.down.length=0;
  l.teacher.boards.fromStudent(m,{type:'board-check',pg});
  l.teacher.boards.fromStudent(m,{type:'board-check',pg:'nope'});
  l.teacher.boards.fromStudent(m,{type:'board-checked',pg,result:{marks:{b1:true,b2:true,b3:true},right:3,total:3,tries:1,first:3}});
  assert.deepEqual(l.down.map(x=>x.message.result),[null,null]);
  // His own copy of the same activity (a page he adds) has no answers to check.
  l.teacher.boards.fromStudent(m,{type:'board-page-add',id:'pgX',act:one.activity});
  l.teacher.boards.studentJoined(m);
  const pages=l.down.at(-1).message.pages;
  assert.equal(pages[0].check,true);assert.equal(pages[1].check,undefined);assert.equal(pages[1].act.kind,'tiles');
  assert.ok(!JSON.stringify(pages).includes('"result":{'));
});

test('one class activity (the old way) can be checked too, and still saves as before',async()=>{
  const l=await lesson(),boy=l.boys[0],one=made();
  l.teacher.boards.sendActivity(one.activity,{answers:one.answers});
  await tick();
  const file=saved(boy);assert.equal(file.version,1);assert.deepEqual(file.activity,one.activity);
  file.tiles=one.activity.boxes.map(b=>({id:one.answers[b.id][0],x:.5,y:.7,box:b.id}));boy.boards.importBoard(file);await tick();
  check(boy).click();await tick();
  assert.equal(boy.created.find(n=>n.className==='boards-check-note').textContent,'🎉 All 3 right!');
});

test('saving and opening: every board comes back with its own words, also when the teacher’s boards are gone',async()=>{
  const l=await lesson(),boy=l.boys[0],one=made(),two=made([['יוֹם','day'],['לַיְלָה','night']]);
  await l.teacher.boards.sendPieces([{made:one},{made:two}]);
  fill(boy,one,0);fill(boy,two,1,1);
  const file=saved(boy);assert.equal(file.version,2);
  assert.equal(boy.boards.importBoard(file),true);
  const ids=()=>{l.down.length=0;l.teacher.boards.studentJoined(l.members.get('m0'));return l.down.at(-1).message.pages};
  assert.ok(ids().every(p=>p.check===true),'the same boards: they can still be checked');
  await l.teacher.boards.sendPieces([{strokes:[],marks:[]}]);
  assert.equal(boy.boards.importBoard(file),true);
  const back=saved(boy);
  assert.deepEqual(back.pages.map(p=>p.act),file.pages.map(p=>p.act));
  assert.deepEqual(back.pages.map(p=>p.tiles),file.pages.map(p=>p.tiles));
  const seen=ids();
  assert.deepEqual(seen.map(p=>p.act),file.pages.map(p=>p.act),'the teacher sees them too');
  assert.ok(seen.every(p=>!p.check),'but an old file is not scored');
  // A plain old file afterwards leaves no tiles behind.
  assert.equal(boy.boards.importBoard({version:1,kind:'student-board',strokes:[],images:[],text:null,activity:null}),true);
  assert.equal(saved(boy).version,1);assert.equal(saved(boy).activity,null);
});

test('the mark that ends a pasuk never reaches a tile, and a filled box still shows its name when there is room',()=>{
  assert.match(read('board-posuk-core.js'),/sourceWords\(passage\.text\)\.map\(\(text,at\)=>\(\{word:words\(text\)\[0\],at\}\)\)/);
  assert.deepEqual(P.words(['וַיְהִי־','אוֹר׃'].join(' ')),['וַיְהִי־','אוֹר']);
  for(let n=2;n<=40;n++){
    const {activity}=P.make('order',P.rows('order',Array.from({length:n},(_,i)=>'אבגדהוזחטי'[i%10]+'ב')),T.LIMITS),under=T.labelRoom(activity),W=1600,H=900;
    if(n<=21)assert.ok(under,n+' words');
    if(!under)continue;
    const ys=[...new Set(T.boxLayout(activity).map(b=>b.y))].sort((a,b)=>a-b),tall=T.tileSize(activity,'אב',W).h/H,top=under.at-under.size/2,bottom=under.at+under.size/2;
    assert.ok(top>=tall/2-1e-9,n+': the name is below the word');
    assert.ok(ys.at(-1)+bottom<=1,n+': on the board');
    for(let i=1;i<ys.length;i++)assert.ok(ys[i-1]+bottom<=ys[i]-tall/2+1e-9,n+': not on the next row');
  }
});

test('the teacher’s practice board sends nothing and touches no student until Send is pressed',()=>{
  const s=read('student-boards.js'),demo=s.slice(s.indexOf('function openDemo('),s.indexOf("demoDialog.addEventListener('keydown'"));
  assert.ok(demo.length>500);
  assert.doesNotMatch(demo,/B\.send|sendBoard\(|sendMode|sendActivity|boards\.(get|set|clear)|boardFor|tileAnswers/);
  assert.equal((demo.match(/sendPieces/g)||[]).length,1);
  assert.match(demo,/button\('✓ Send to students'[\s\S]*const ready=await openToSend\(\);if\(!ready\)[\s\S]*await sendPieces\(list,/);
});

test('from My Whiteboard: preparing tells no student anything; Send asks, and a no changes nothing',async()=>{
  const l=await lesson(['Arik','Beni']),m=made();
  await l.teacher.boards.sendPieces([{made:m}]);await tick();fill(l.boys[0],m,0);await tick();
  l.teacher.boards.navigateWorkspace('teach');await tick();
  const before=l.boys.map(b=>JSON.stringify(saved(b)));l.down.length=0;
  const asked=[];l.teacher.window.onAsk=text=>{asked.push(text);return false};
  assert.equal(await l.teacher.boards.openToSend(),false);await tick();
  assert.equal(asked.length,1);assert.match(asked[0],/every student/);
  assert.equal(l.down.length,0,'no message to any student');assert.deepEqual(l.boys.map(b=>JSON.stringify(saved(b))),before);
  l.teacher.window.onAsk=text=>{asked.push(text);return true};
  assert.equal(await l.teacher.boards.openToSend(),'asked');assert.equal(l.teacher.boards.workspace(),'boards');
  const two=made([['יוֹם','day'],['לַיְלָה','night']]);
  assert.equal(await l.teacher.boards.sendPieces([{made:two}],{confirmed:true}),true);await tick();
  assert.equal(asked.length,2,'asked once, not twice');
  for(const boy of l.boys)assert.match(JSON.stringify(saved(boy)),/night/);
  assert.equal(await l.teacher.boards.openToSend(),true,'open already: no question here');assert.equal(asked.length,2);
});

test('Style: a board\u2019s own look goes to every boy, is saved and reopened, and changes no word or answer',async()=>{
  const l=await lesson(['Arik','Beni']),m=made(),styled={...m,activity:{...m.activity,style:{font:'frank',size:'large',color:'#7b1fa2',bold:true}}};
  assert.equal(await l.teacher.boards.sendPieces([{made:styled},{made:made()}]),true);await tick();
  for(const boy of l.boys){
    const file=saved(boy);
    assert.deepEqual(file.pages[0].act,styled.activity);assert.equal(file.pages[1].act.style,undefined,'only its own board');
    assert.equal(boy.boards.importBoard(file),true);assert.deepEqual(saved(boy).pages[0].act,styled.activity);
  }
  fill(l.boys[0],styled,0);await tick();check(l.boys[0]).click();await tick();
  assert.equal(l.down.map(x=>x.message).filter(m=>m.type==='board-checked').at(-1).result.right,3);
});

test('Style: only looks we offer are kept; red and green stay for wrong and right',()=>{
  const bad={...made().activity,style:{font:'url(x)',size:'huge',color:'#c62828',bold:'yes'}};
  assert.equal(T.cleanActivity(bad).style,undefined);
  assert.ok(!T.STYLE.colors.some(([c])=>['#c62828','#dc2626','#2e7d32','#15803d'].includes(c)));
});

test('Style: Large words are larger, but boxes stay apart, keep their names, and stay clear of the boy\u2019s name tag',()=>{
  for(const n of [2,3,4,5,8,10,15,24,40]){
    const act=T.cleanActivity({kind:'tiles',tiles:Array.from({length:n},(_,i)=>({id:'t'+(i+1),text:'\u05e9\u05c1\u05b8\u05dc\u05d5\u05b9\u05dd'})),boxes:Array.from({length:n},(_,i)=>({id:'b'+(i+1),label:'x'})),instruction:'',style:{size:'large'}}),usual=T.cleanActivity({...act,style:null});
    const grow=T.growOf(act);assert.ok(grow>=1&&grow<=1.3);assert.equal(T.growOf(usual),1);
    if(n<=5)assert.ok(grow>1,n+' words have room');
    if(T.labelRoom(usual))assert.ok(T.labelRoom(act),'names stay');
    const list=T.boxLayout(act);
    for(const a of list){assert.ok(a.x-a.w/2>=.0399&&a.x+a.w/2<=.9601);if(grow>1)assert.ok(a.y+a.h/2<=.901);
      for(const b of list)if(a!==b)assert.ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2-1e-9||Math.abs(a.y-b.y)>=(a.h+b.h)/2-1e-9)}
    if(grow>1)for(const t of T.defaultState(act))assert.ok(t.y<=.5);
  }
});

// "Bring it back?" (saved-work.js) asks the board whether an old copy may replace it, and is told whenever the teacher sends something.
const oldLine=(id='s1',extra={})=>({version:1,kind:'student-board',strokes:[{id,tool:'rect',color:'#1f2937',size:.006,points:[{x:.1,y:.1},{x:.3,y:.3}]}],images:[],text:null,activity:null,...extra});
test('an old copy may come back on a blank board, never on a new activity or a list of boards, and again once the boards are blank',async()=>{
  const l=await lesson(['Arik','Beni']),[boy,other]=l.boys,may=copy=>boy.boards.canBringBack(copy);let told=0;
  boy.window.FTTSavedWork={auto:{boardChanged(){told+=1}}};
  assert.equal(may(oldLine()),true,'blank');
  // One activity on every board.
  const one=made();l.teacher.boards.sendActivity(one.activity,{answers:one.answers});await tick();
  assert.ok(told>0,'the question is told at once');
  assert.equal(may(oldLine()),false,'one activity');
  assert.equal(may(oldLine('s1',{activity:made([['יוֹם','day'],['לַיְלָה','night']]).activity})),false,'another activity');
  // His own unsaved lines on this very activity may come back: nothing of the teacher's goes away.
  const same=oldLine('s1',{activity:saved(boy).activity});assert.equal(may(same),true,'the same activity');
  assert.equal(boy.boards.importBoard(same),true);assert.deepEqual(saved(boy).activity,saved(other).activity);assert.equal(saved(boy).strokes.length,1);
  // A list of boards, each with its own activity.
  await l.teacher.boards.sendPieces([{made:made()},{made:made([['יוֹם','day'],['לַיְלָה','night']])}],{confirmed:true});await tick();
  assert.equal(saved(boy).pages.length,2);assert.equal(may(oldLine()),false,'a list');assert.equal(may(saved(boy)),true,'the same list');
  // Blank boards.
  l.teacher.boards.sendActivity(null);await tick();
  assert.equal(may(oldLine()),true,'blank boards: he can be asked again');
  assert.equal(other.boards.canBringBack(oldLine()),true);assert.equal(saved(other).strokes.length,0,'the other boy got nothing');
});

test('the teacher\u2019s pictures and marks also count; an old copy never takes them off a board',()=>{
  const Pages=require('../class-pointer-prototype/board-pages-core.js'),mark={id:'t1',by:'teacher',points:[]};
  const blankFile={version:1,kind:'student-board',strokes:[],activity:null},list=(...pages)=>({version:2,kind:'student-board',current:0,pages});
  assert.equal(Pages.keepsTeacherWork(blankFile,oldLine()),true);
  assert.equal(Pages.keepsTeacherWork(list({strokes:[]},{strokes:[]}),oldLine()),true,'his own empty pages');
  assert.equal(Pages.keepsTeacherWork({...blankFile,activity:{kind:'image',data:'x'}},oldLine()),false,'a picture');
  assert.equal(Pages.keepsTeacherWork({...blankFile,activity:{kind:'word',text:'x'}},oldLine()),false,'a word');
  assert.equal(Pages.keepsTeacherWork(list({strokes:[],bg:'p'}),oldLine()),false,'a page with a picture');
  assert.equal(Pages.keepsTeacherWork({...blankFile,strokes:[mark]},oldLine()),false,'the teacher\u2019s mark');
  assert.equal(Pages.keepsTeacherWork({...blankFile,strokes:[mark]},{...oldLine(),strokes:[mark,...oldLine().strokes]}),true,'the same mark is in the copy, and one page keeps it');
  assert.equal(Pages.keepsTeacherWork(list({strokes:[mark]},{strokes:[]}),list({strokes:[mark]},{strokes:[]})),false,'several pages are made again, so the mark would go');
});
