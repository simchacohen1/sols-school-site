'use strict';
// One toolbar for Class Pointer (#770): the old dock above the lesson is gone and the shared drawing toolbar
// (annotation-toolbar.js) carries everything it had. classroom-annotate.js supplies the classroom parts.
// The two scripts run here against a small stand-in for the page, so the buttons are really clicked.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const repo=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(repo,name),'utf8');
const toolbarSrc=read('class-pointer-prototype/annotation-toolbar.js');
const adapterSrc=read('class-pointer-prototype/classroom-annotate.js');

// ---------- A very small page ----------
function page(){
  const timers=[];
  class El{
    constructor(tag){
      this.tagName=String(tag).toUpperCase();this.children=[];this.parentNode=null;this.dataset={};this.attrs={};this.listeners={};
      this.hidden=false;this.disabled=false;this.id='';this.className='';this._text='';this.value='';this.options=[];
      this.style={setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}};
      const el=this;
      this.classList={
        contains:c=>el.className.split(/\s+/).includes(c),
        add(...cs){for(const c of cs)if(!this.contains(c))el.className=(el.className+' '+c).trim()},
        remove(...cs){el.className=el.className.split(/\s+/).filter(c=>!cs.includes(c)).join(' ')},
        toggle(c,on){const want=on===undefined?!this.contains(c):!!on;if(want)this.add(c);else this.remove(c);return want}
      };
    }
    get parentElement(){return this.parentNode}
    get isConnected(){let n=this;while(n){if(n===doc.body||n===doc.head)return true;n=n.parentNode}return false}
    get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
    set textContent(v){this.children=[];this._text=String(v)}
    set innerHTML(html){
      this.children=[];this._text='';
      const tags=[...String(html).matchAll(/<(span|i)(?: class="([^"]*)")?><\/\1>/g)];
      if(!tags.length){this._text=String(html);return}
      for(const m of tags){const c=new El(m[1]);c.className=m[2]||'';this.append(c)}
    }
    append(...nodes){for(const n of nodes){n.remove();n.parentNode=this;this.children.push(n)}}
    remove(){if(!this.parentNode)return;const list=this.parentNode.children,i=list.indexOf(this);if(i>=0)list.splice(i,1);this.parentNode=null}
    replaceChildren(...nodes){for(const c of this.children.slice())c.remove();this._text='';this.append(...nodes)}
    contains(n){while(n){if(n===this)return true;n=n.parentNode}return false}
    setAttribute(k,v){this.attrs[k]=String(v)}
    getAttribute(k){return k in this.attrs?this.attrs[k]:null}
    addEventListener(type,fn){(this.listeners[type]||(this.listeners[type]=[])).push(fn)}
    dispatchEvent(event){event.target=event.target||this;for(const fn of this.listeners[event.type]||[])fn(event);return true}
    click(){if(this.disabled)return;this.dispatchEvent(new Ev('click'))}
    closest(){return null}
    matches(sel){
      let m;
      if((m=sel.match(/^\.([\w-]+)$/)))return this.classList.contains(m[1]);
      if((m=sel.match(/^\[data-action="([^"]*)"\]$/)))return this.dataset.action===m[1];
      return this.tagName===sel.toUpperCase();
    }
    all(sel,out=[]){for(const c of this.children){if(c.matches(sel))out.push(c);c.all(sel,out)}return out}
    querySelector(sel){return this.all(sel)[0]||null}
    querySelectorAll(sel){return this.all(sel)}
    getBoundingClientRect(){return this.rect||{left:12,top:100,width:64,height:500,right:76,bottom:600}}
    get offsetWidth(){return 64}get offsetHeight(){return 40}get scrollHeight(){return 0}get clientHeight(){return 0}
    setPointerCapture(){}focus(){}
    getContext(){return new Proxy({},{get:(t,k)=>k==='measureText'?()=>({width:10}):()=>{}})}
  }
  class Ev{constructor(type,init={}){this.type=type;Object.assign(this,init)}stopPropagation(){this.stopped=true}preventDefault(){}stopImmediatePropagation(){}}
  const find=(root,id)=>{if(root.id===id)return root;for(const c of root.children){const hit=find(c,id);if(hit)return hit}return null};
  const doc={
    body:new El('body'),head:new El('head'),readyState:'complete',fullscreenElement:null,listeners:{},
    createElement:tag=>new El(tag),
    getElementById:id=>find(doc.body,id)||find(doc.head,id),
    addEventListener(type,fn){(this.listeners[type]||(this.listeners[type]=[])).push(fn)},
    fire(type,init={}){const e=new Ev(type,init);e.target=init.target||doc.body;for(const fn of this.listeners[type]||[])fn(e);return e}
  };
  doc.documentElement=doc.head;
  const win={innerWidth:1280,innerHeight:800,devicePixelRatio:1,addEventListener(){},dispatchEvent(){},document:doc};
  const ctx={window:win,document:doc,console,Date,Math,Number,String,Object,Array,JSON,Set,Map,WeakSet,Event:Ev,PointerEvent:Ev,
    localStorage:{getItem:()=>null,setItem(){}},requestAnimationFrame:()=>1,getComputedStyle:()=>({paddingLeft:'16px'}),
    setInterval:fn=>{timers.push(fn);return timers.length},setTimeout:()=>0,clearTimeout(){}};
  const add=(tag,id,parent=doc.body)=>{const n=new El(tag);n.id=id;parent.append(n);return n};
  return{El,Ev,doc,win,ctx,add,tick:()=>timers.forEach(fn=>fn()),run:src=>vm.runInNewContext(src,ctx)};
}
function withToolbar(){
  const p=page();p.run(toolbarSrc);
  const FA=p.win.FTTAnnotate,root=p.doc.getElementById('fttAnnotate');
  const tool=name=>root.querySelectorAll('.fa-tool').find(b=>b.dataset.tool===name);
  const fly=root.querySelector('.fa-fly');
  return{...p,FA,root,tool,fly,bar:root.querySelector('.fa-bar'),
    flyRows:()=>fly.hidden?[]:fly.children.filter(c=>c.tagName==='BUTTON'),
    flyRow:text=>fly.children.find(c=>c.tagName==='BUTTON'&&(c.textContent.includes(text)||c.title===text)),
    action:id=>root.querySelector('[data-action="'+id+'"]'),
    byTitle:title=>root.querySelectorAll('button').find(b=>b.title===title)};
}
// A lesson-like surface: the toolbar only tells it which tool was chosen.
function delegateSurface(extra={}){
  const calls=[];
  return{calls,surface:{id:'lesson',rect:()=>({left:0,top:0,width:800,height:600}),defaultTool:'pointer',
    tools:['pointer','hand','highlight','text','shape','eraser','pen'],
    delegate:{apply:state=>calls.push(state),undo:()=>calls.push('undo'),clear:()=>calls.push('clear')},...extra}};
}

test('a tool can have kinds: choosing it shows them in a labeled panel next to it, and the choice reaches the lesson',()=>{
  const t=withToolbar();
  const {calls,surface}=delegateSurface({variants:{pointer:[['target','◎','Target'],['star','★','Star']],highlight:[['highlight','🖍','Highlighter'],['box','▧','Highlight box']]}});
  t.FA.setRole('teacher');t.FA.push(surface);t.FA.open();
  t.tool('pen').click();
  assert.equal(t.fly.hidden,true,'a tool without kinds has no panel');
  t.tool('pointer').click();
  assert.equal(t.fly.hidden,false,'one click chooses the tool and shows its kinds');
  assert.ok(t.fly.classList.contains('fa-tiles'),'big labeled tiles');
  assert.deepEqual(t.flyRows().map(b=>b.textContent),['◎Target','★Star'],'every tile has an icon and a label');
  t.tool('pointer').click();assert.equal(t.fly.hidden,true,'clicking the tool again closes the panel');
  t.tool('pointer').click();
  t.flyRow('Star').click();
  assert.equal(t.fly.hidden,true);
  assert.equal(calls.at(-1).tool,'pointer');assert.equal(calls.at(-1).variant,'star');
  assert.equal(t.tool('pointer').querySelector('.fa-ico').textContent,'★','the button shows the chosen kind');
  t.tool('shape').click();
  assert.deepEqual(t.flyRows().map(b=>b.title),['Rectangle','Filled rectangle','Highlight box','Circle','Filled circle','Highlight ellipse','Triangle','Filled triangle','Line','Arrow']);
});

test('Clear clears right away, or opens a panel of choices when the lesson offers one',()=>{
  const t=withToolbar(),plain=delegateSurface();
  t.FA.setRole('teacher');t.FA.push(plain.surface);t.FA.open();
  t.byTitle('Erase all my marks here').click();
  assert.equal(plain.calls.at(-1),'clear');
  t.FA.release(plain.surface);
  const done=[],menu=delegateSurface();
  menu.surface.delegate.clear=undefined;
  menu.surface.delegate.clearMenu=()=>[{heading:'Mine'},{label:'My drawings',onClick:()=>done.push('mine')},{heading:'Whole class'},{label:'All pointers',danger:true,onClick:()=>done.push('all')}];
  t.FA.push(menu.surface);
  const clear=t.byTitle('Erase all my marks here');
  assert.equal(clear.disabled,false);
  clear.click();
  assert.ok(t.fly.classList.contains('fa-tiles'));
  assert.deepEqual(t.flyRows().map(b=>b.textContent),['My drawings','All pointers']);
  assert.ok(t.flyRow('All pointers').classList.contains('fa-danger'));
  t.flyRow('All pointers').click();
  assert.deepEqual(done,['all']);assert.equal(t.fly.hidden,true);
});

test('page buttons: plain buttons, menus, hidden ones left out, and menus read fresh each time',()=>{
  const t=withToolbar(),log=[];let saved=false;
  t.FA.setRole('teacher');t.FA.open();
  t.FA.setActions(()=>[
    {id:'students',icon:'👥',label:'Students',primary:true,badge:'2',onClick:()=>log.push('students')},
    {id:'stop',label:'Stop',danger:true,hidden:true,onClick:()=>log.push('stop')},
    {id:'more',label:'More',items:()=>[{label:'Full screen',onClick:()=>log.push('full')},...(saved?[{label:'Save',onClick:()=>log.push('save')}]:[])]}
  ]);
  assert.ok(t.action('students').classList.contains('fa-primary'));
  assert.equal(t.action('students').querySelector('.fa-badge').textContent,'2');
  assert.equal(t.action('stop'),null,'hidden buttons are not drawn');
  t.action('students').click();assert.deepEqual(log,['students']);
  t.action('more').click();
  assert.deepEqual(t.flyRows().map(b=>b.textContent),['Full screen']);
  t.action('more').click();assert.equal(t.fly.hidden,true,'clicking the button again closes its menu');
  saved=true;t.action('more').click();
  assert.deepEqual(t.flyRows().map(b=>b.textContent),['Full screen','Save']);
  t.flyRow('Save').click();assert.deepEqual(log,['students','save']);
  // A click somewhere else closes an open menu.
  t.action('more').click();assert.equal(t.fly.hidden,false);
  t.doc.fire('pointerdown',{target:t.doc.body});assert.equal(t.fly.hidden,true);
  t.FA.setActions(null);assert.equal(t.root.querySelector('.fa-actions').hidden,true);
});

test('one-letter keys the lesson asks for work, also while shrunk to the pencil, but never while typing',()=>{
  const t=withToolbar();
  const {calls,surface}=delegateSurface({variants:{highlight:[['highlight','🖍','Highlighter'],['box','▧','Highlight box']]},
    keys:{p:{tool:'pointer'},b:{tool:'highlight',variant:'box'},d:{tool:'pen'},u:'undo'}});
  t.FA.setRole('teacher');t.FA.push(surface);t.FA.open();
  t.doc.fire('keydown',{key:'b'});
  assert.equal(calls.at(-1).tool,'highlight');assert.equal(calls.at(-1).variant,'box');
  t.doc.fire('keydown',{key:'U'});assert.equal(calls.at(-1),'undo');
  const before=calls.length;
  t.doc.fire('keydown',{key:'d',ctrlKey:true});
  t.doc.fire('keydown',{key:'d',target:{closest:()=>({})}});
  assert.equal(calls.length,before,'Ctrl+D and typing in a box are left alone');
  t.FA.minimize();
  t.doc.fire('keydown',{key:'d'});
  assert.equal(calls.at(-1).tool,'pen');assert.equal(t.FA.state().mode,'mini');
});

test('a tool the lesson stops allowing gives way to one that is allowed',()=>{
  const t=withToolbar();let list=['pointer','hand','pen'];
  const {calls,surface}=delegateSurface();
  Object.defineProperty(surface,'tools',{get:()=>list});
  t.FA.setRole('teacher');t.FA.push(surface);t.FA.open();
  t.tool('pen').click();assert.equal(t.FA.state().tool,'pen');
  list=['pointer','hand'];t.FA.refresh();
  assert.equal(t.FA.state().tool,'pointer');assert.equal(calls.at(-1).tool,'pointer');
  assert.equal(t.tool('pen').disabled,true);
});

test('real full screen: the toolbar moves into the full-screen element and back',()=>{
  const t=withToolbar();t.FA.setRole('teacher');
  const stage=t.add('section','stage');
  assert.equal(t.root.parentNode,t.doc.body);
  t.doc.fullscreenElement=stage;t.doc.fire('fullscreenchange');
  assert.equal(t.root.parentNode,stage);
  t.doc.fullscreenElement=null;t.doc.fire('fullscreenchange');
  assert.equal(t.root.parentNode,t.doc.body);
  // A full-screen video cannot hold the toolbar.
  t.doc.fullscreenElement=t.add('video','v');t.doc.fire('fullscreenchange');
  assert.equal(t.root.parentNode,t.doc.body);
  assert.equal(t.root.dataset.stageUi,'true');
  assert.doesNotMatch(toolbarSrc,/setSide|data-side/,'the keep-right workaround is gone');
});

// ---------- The classroom page ----------
const TOOL_OPTIONS=['target','arrow','star','heart','paw','sparkle','highlight','box','pen','line','pen-arrow','rectangle','ellipse','triangle','text'];
function classroom({teacher=true,kind='pdf',highlightShapes=false}={}){
  const t=withToolbar(),clicks=[];
  const select=(id,values)=>{const s=t.add('select',id);s.options=values.map(v=>({value:v,textContent:v==='#1f2937'?'Black':v||'Class color',disabled:false}));s.value=values[0];return s};
  const who=teacher?'teacher':'student';
  const variants=highlightShapes?['highlight-rectangle','highlight-ellipse']:[];
  const toolSel=select(who+'Tool',[...TOOL_OPTIONS,...variants,...(teacher?['eraser']:[])]);
  const colorSel=select(who+'Color',teacher?['#ffcc00','#1f2937']:['','#ffcc00','#1f2937']);
  select(who+'Size',['0.008','0.016','0.028']);
  const main=t.add('main','main'),stage=t.add('section','stage',main);
  main.rect={left:0,top:0,width:1280,height:800,right:1280,bottom:800};
  stage.rect={left:16,top:120,width:900,height:500,right:916,bottom:620};
  for(const id of ['undoTeacherHighlight','clearTeacherHighlights','clearTeacher','clearAllHighlights','clearAll','undoStudentHighlight','clearStudentHighlights',
    'shareScreen','openWhiteboard','openPdf','openWebpage','openBrowserTab','stopScreen','fullScreenLesson','exitFullScreenLesson','cpStopBtn'])
    t.add('button',id).addEventListener('click',()=>clicks.push(id));
  t.doc.getElementById('cpStopBtn').textContent='Stop PDF';
  const spotlight=t.add('input','spotlight');spotlight.checked=false;spotlight.addEventListener('change',()=>clicks.push('spotlight:'+spotlight.checked));
  const state={kind,may:{pointer:true,highlight:true,pen:true},nav:false,panelOpen:false};
  t.win.ClassPointerBridge={isTeacher:teacher,lessonKind:()=>state.kind,setNavigation:on=>{state.nav=on},navigating:()=>state.nav,
    allowed:()=>state.may.pointer,writingAllowed:tool=>state.may[tool==='pen'?'pen':'highlight']};
  if(teacher){t.doc.body.classList.add('teacher-view');if(kind)t.doc.body.classList.add('cp-is-live')}
  t.win.ClassPointerStudentsPanel={toggle(){state.panelOpen=!state.panelOpen;clicks.push('students')},isOpen:()=>state.panelOpen,waiting:()=>0};
  t.run(adapterSrc);
  return{...t,clicks,state,toolSel,colorSel,stage,spotlight};
}

test('teacher: every old dock tool is on the one toolbar and drives the lesson’s own tool menu',()=>{
  const c=classroom();
  assert.deepEqual({...c.FA.state(),reasons:undefined},{role:'teacher',mode:'open',tool:'pointer',reasons:undefined,surface:'classroom'},'opens by itself for a PDF');
  // Pointer shapes.
  c.tool('pointer').click();
  assert.deepEqual(c.flyRows().map(b=>b.title),['Target','Arrow','Star','Heart','Paw print','Sparkle','Dim the lesson around your pointer'],'Spotlight is in the Pointer panel');
  c.flyRow('Heart').click();assert.equal(c.toolSel.value,'heart');
  // Highlight box.
  c.tool('highlight').click();assert.equal(c.toolSel.value,'highlight');
  c.tool('highlight').click();c.flyRow('Box highlighter').click();assert.equal(c.toolSel.value,'box');
  // Shapes, with the triangle.
  c.tool('shape').click();
  assert.deepEqual(c.flyRows().map(b=>b.title),['Rectangle','Filled rectangle','Circle','Filled circle','Triangle','Filled triangle','Line','Arrow']);
  c.flyRow('Triangle').click();assert.equal(c.toolSel.value,'triangle');
  c.tool('shape').click();c.flyRow('Arrow').click();assert.equal(c.toolSel.value,'pen-arrow');
  for(const [name,value] of [['pen','pen'],['text','text'],['eraser','eraser']]){c.tool(name).click();assert.equal(c.toolSel.value,value)}
  assert.equal(c.tool('select').disabled,true);
  // Keys.
  for(const [key,value] of [['h','highlight'],['b','box'],['d','pen'],['e','eraser']]){c.doc.fire('keydown',{key});assert.equal(c.toolSel.value,value,key)}
  c.doc.fire('keydown',{key:'p'});assert.equal(c.toolSel.value,'heart','P goes back to the pointer shape in use');
  c.doc.fire('keydown',{key:'u'});assert.equal(c.clicks.at(-1),'undoTeacherHighlight');
  // The pointer keeps its own color; picking a color does not jump to the pen.
  c.root.querySelectorAll('.fa-color').find(b=>b.dataset.color==='#1f2937').click();
  assert.equal(c.colorSel.value,'#1f2937');assert.equal(c.FA.state().tool,'pointer');
  // Hand is the lesson's mouse mode.
  c.tool('pen').click();assert.equal(c.state.nav,false);
  c.tool('pointer').click();assert.equal(c.state.nav,true);
});

test('teacher: Clear is in the ⋯ menu of the bottom bar, with four labeled choices',()=>{
  const c=classroom();
  assert.equal(c.byTitle('Erase all my marks here').hidden,true,'no Clear button in the left panel');
  for(const [label,id] of [['Clear my drawings','clearTeacherHighlights'],['Clear my pointer','clearTeacher'],['Clear students’ drawings','clearAllHighlights'],['Clear all pointers','clearAll']]){
    c.action('quick-more').click();
    assert.ok(c.fly.classList.contains('fa-tiles'));
    c.flyRow(label).click();assert.equal(c.clicks.at(-1),id);
  }
});

test('teacher: the bottom bar has Pages and Share; the class buttons come along in full screen; More is a small panel of tiles',()=>{
  const c=classroom();
  assert.equal(c.action('students'),null,'outside full screen the class buttons are on the top bar');
  assert.equal(c.action('lesson'),null);assert.equal(c.action('stop'),null);
  // In full screen the top bar is hidden, so the class buttons are on the bottom bar.
  c.stage.classList.add('lesson-fullscreen');c.tick();
  assert.ok(c.action('students').classList.contains('fa-primary'));
  c.action('students').click();assert.equal(c.state.panelOpen,true);
  assert.match(c.action('students').textContent,/Let students draw/);
  c.action('slides').click();
  const rows=c.flyRows().map(b=>b.textContent);
  for(const wanted of ['Share my screen','Share a still picture instead','Whiteboard','PDF','Webpage','Stop PDF'])
    assert.ok(rows.some(text=>text.includes(wanted)),'Slides has '+wanted+': '+rows.join(' | '));
  c.flyRow('Whiteboard').click();assert.equal(c.clicks.at(-1),'openWhiteboard');
  c.action('slides').click();c.flyRow('Stop PDF').click();assert.equal(c.clicks.at(-1),'cpStopBtn');
  // The PDF library and the share-view buttons appear once those scripts have added their buttons.
  c.add('button','pointerPdfLibrary').addEventListener('click',()=>c.clicks.push('library'));
  for(const id of ['viewChooseArea','viewShareFull','viewZoomIn','viewZoomOut','viewMove'])c.add('button',id).addEventListener('click',()=>c.clicks.push(id));
  c.tick();
  c.action('slides').click();c.flyRow('My library').click();assert.equal(c.clicks.at(-1),'library');
  c.action('slides').click();c.flyRow('Zoom in').click();assert.equal(c.clicks.at(-1),'viewZoomIn');
  assert.equal(c.fly.hidden,false,'zooming keeps the panel open');
  c.flyRow('Choose the part to share').click();assert.equal(c.clicks.at(-1),'viewChooseArea');
  c.action('slides').click();c.flyRow('PDF').click();assert.equal(c.clicks.at(-1),'openPdf');
  // No More button: Full screen is a labeled button of the top bar (and of the bottom bar in full screen); Spotlight is in the Pointer panel.
  assert.equal(c.action('more'),null);
  c.action('fullscreen').click();assert.equal(c.clicks.at(-1),'exitFullScreenLesson');
  assert.match(c.action('fullscreen').textContent,/Exit full screen/);
  c.tool('pointer').click();c.flyRow('Spotlight').click();assert.equal(c.clicks.at(-1),'spotlight:true');
  c.tool('pointer').click();
  assert.equal(c.flyRow('Spotlight: on').attrs['aria-pressed'],'true');
  c.stage.classList.remove('lesson-fullscreen');c.tick();
  assert.equal(c.action('students'),null);assert.equal(c.action('fullscreen'),null,'outside full screen it is on the top bar');
});

test('teacher: Save, My files and Templates are in the ⋯ menu; Send to students stays on the bar',()=>{
  const c=classroom(),calls=[];
  assert.equal(c.action('quick-send'),null);
  c.win.FTTSavedWork={saveCurrent:()=>calls.push('save'),open:o=>calls.push(o&&o.templates?'templates':'open'),sendCurrent:()=>calls.push('whiteboard')};
  c.win.PointerPdfLibrary={openForSend:()=>calls.push('pdf')};
  c.tick();
  c.action('quick-more').click();c.flyRow('Templates').click();
  c.action('quick-more').click();c.flyRow('Save').click();
  c.action('quick-more').click();c.flyRow('My files').click();
  assert.match(c.action('quick-send').textContent,/Send to students/);
  c.action('quick-send').click();
  assert.deepEqual(c.flyRows().map(b=>b.textContent),['📝This whiteboard','📄A PDF from my library']);
  assert.deepEqual(calls,['templates','save','open'],'opening Send does not send anything');
  c.flyRow('This whiteboard').click();
  c.action('quick-send').click();c.flyRow('A PDF from my library').click();
  assert.deepEqual(calls,['templates','save','open','whiteboard','pdf']);
  assert.equal(c.action('quick-export'),null,'Export PDF is in the ⋯ menu, only with a whiteboard open');
});

test('teacher: the toolbar has its own strip, so the lesson is never covered; it shrinks to the pencil when the lesson ends',()=>{
  const c=classroom();
  // Bar is 12..76px from the left: the page starts 8px after the bar.
  assert.ok(c.doc.body.classList.contains('cp-tool-gutter'));
  assert.equal(c.doc.body.style['--cp-tool-gutter'],'84px');
  c.stage.classList.add('lesson-fullscreen');c.tick();
  assert.equal(c.doc.body.style['--cp-tool-gutter'],'84px','the same strip in full screen');
  c.stage.classList.remove('lesson-fullscreen');c.tick();
  c.state.kind=null;c.tick();
  assert.equal(c.FA.state().mode,'mini');assert.equal(c.FA.state().surface,'viewport');
  assert.ok(!c.doc.body.classList.contains('cp-tool-gutter'),'no strip while the toolbar is a pencil');
  // In full screen the toolbar is the way out, so it stays open when the lesson ends there.
  c.state.kind='whiteboard';c.tick();
  assert.equal(c.FA.state().tool,'pen','a whiteboard starts with the pen');
  c.stage.classList.add('lesson-fullscreen');c.tick();c.state.kind=null;c.tick();
  assert.equal(c.FA.state().mode,'open');
  assert.ok(c.action('fullscreen'),'Exit full screen is still there');
  const css=read('class-pointer-prototype/teacher-dashboard.css');
  assert.match(css,/body\.teacher-view\.cp-tool-gutter main\{padding-left:var\(--cp-tool-gutter\)!important\}/);
  assert.match(css,/body\.teacher-view\.cp-tool-gutter\.lesson-expanded #stage\.lesson-fullscreen\{left:var\(--cp-tool-gutter\)!important/);
});

test('student with a class link: the same toolbar, only with the tools the teacher allowed',()=>{
  const c=classroom({teacher:false});
  assert.equal(c.FA.state().mode,'open');assert.equal(c.FA.state().surface,'classroom');
  assert.equal(c.root.querySelector('.fa-actions').hidden,true,'no teacher buttons');
  assert.equal(c.tool('eraser').disabled,true);
  assert.equal(c.colorSel.value,'','starts on the class color');
  c.tool('pen').click();assert.equal(c.toolSel.value,'pen');
  c.byTitle('Undo my last change').click();assert.equal(c.clicks.at(-1),'undoStudentHighlight');
  c.byTitle('Erase all my marks here').click();assert.equal(c.clicks.at(-1),'clearStudentHighlights');
  // The teacher takes the pen and highlighter away: classroom.js disables those options and moves to a pointer.
  c.state.may={pointer:true,highlight:false,pen:false};
  for(const o of c.toolSel.options)if(!['target','arrow','star','heart','paw','sparkle'].includes(o.value))o.disabled=true;
  c.toolSel.value='target';c.toolSel.dispatchEvent(new c.Ev('change'));c.tick();
  assert.equal(c.FA.state().tool,'pointer');
  for(const name of ['pen','highlight','shape','text','eraser','select'])assert.equal(c.tool(name).disabled,true,name);
  assert.equal(c.tool('pointer').disabled,false);
  // Nothing allowed: no toolbar at all.
  c.state.may={pointer:false,highlight:false,pen:false};c.tick();
  assert.equal(c.FA.state().mode,'hidden');
});

test('the old dock is gone from the page; only hidden source controls stay',()=>{
  const html=read('class-pointer-prototype/classroom.html');
  assert.match(html,/<div id="teacherDock" hidden>/);
  assert.doesNotMatch(html,/class="teacher-dock"|tb-btn|tb-mode|tbFullscreen|tbStudentsBtn|tbCollapse|teacher-dock-left\.js|controls-redesign\.css/);
  for(const id of ['undoTeacherHighlight','clearTeacherHighlights','clearTeacher','clearAllHighlights','clearAll','spotlight','tbShareMenu','tbViewSlot','tbStudentsMenu','allowPointer','allowHighlight','allowPen','accessMode','pointerSelectAll','pointerClearAll','roster'])
    assert.ok(html.includes('id="'+id+'"'),'source control kept: '+id);
  assert.match(html,/<section class="tool-card student-tool-card" hidden>/);
  assert.ok(!fs.existsSync(path.join(repo,'class-pointer-prototype/teacher-dock-left.js')));
  assert.ok(!fs.existsSync(path.join(repo,'class-pointer-prototype/controls-redesign.css')));
  const plumbing=read('class-pointer-prototype/teacher-toolbar.js');
  assert.match(plumbing,/classList\.toggle\('teacher-view',!teacherPanel\.hidden\)/);
  assert.doesNotMatch(plumbing,/studentDock|cloneNode|tb-move-handle/);
  const full=read('class-pointer-prototype/lesson-fullscreen.js');
  assert.doesNotMatch(full,/fullscreenTeacherToolbar|studentDock|teacherDock/);
  for(const file of ['classroom.css','teacher-dashboard.css','workspace-layout.css'])
    assert.doesNotMatch(read('class-pointer-prototype/'+file),/\.teacher-dock|#teacherDock|\.tb-btn|\.tb-menu|dock-left|fullscreen-teacher-toolbar|student-dock-view/,file);
});

test('Students button: big, yellow, says what it is for, with a pulse and a one-time tip while live',()=>{
  const dash=read('class-pointer-prototype/teacher-dashboard.js'),css=read('class-pointer-prototype/teacher-dashboard.css');
  assert.match(dash,/el\('strong',null,'Let students draw'\)/);
  assert.match(dash,/'Let students point or draw: click here'/);
  assert.match(dash,/const HINT_KEY='classPointerStudentsHintSeen'/);
  assert.match(dash,/function dismissHint\(\)\{studentsHint\.hidden=true;if\(hintSeen\)return;hintSeen=true;try\{localStorage\.setItem\(HINT_KEY,'1'\)\}catch\{\}\}/);
  assert.match(dash,/studentsHint\.hidden=hintSeen\|\|!document\.body\.classList\.contains\('cp-is-live'\)\|\|!document\.body\.classList\.contains\('cp-drawer-closed'\)/);
  assert.match(dash,/studentsBtn\.addEventListener\('click',\(\)=>\{dismissHint\(\);/);
  // The toolbar's Students button opens the same panel (drawer, or overlay in full screen) and also dismisses the tip.
  assert.match(dash,/window\.ClassPointerStudentsPanel=\{\s*toggle\(\)\{dismissHint\(\);if\(isExpanded\(\)\)setOverlay\(!studentsOpen\(\)\);else setDrawer\(!studentsOpen\(\)\)\}/);
  assert.match(dash,/path\.some\(node=>node\?\.dataset\?\.action==='students'\)/);
  assert.match(css,/\.cp-students-toggle\{min-height:54px;[^}]*background:#ffd60a;[^}]*color:#17233b/);
  assert.match(css,/body\.cp-is-live\.cp-drawer-closed \.cp-students-toggle\{animation:cpStudentsPulse/);
  assert.match(css,/@media \(prefers-reduced-motion:reduce\)\{body\.cp-is-live\.cp-drawer-closed \.cp-students-toggle\{animation:none/);
  assert.match(toolbarSrc,/\.fa-act\.fa-primary\{[^}]*background:#ffd60a;color:#17233b/);
  // The guide tells the teacher where the button and the tools are.
  assert.match(dash,/Click the big yellow Students button \(top bar, or on the white toolbar in full screen\)/);
});


test('the whiteboard and PDF offer both highlight shapes, starting yellow and sharing the current highlight color',()=>{
  for(const kind of ['whiteboard','pdf']){
    const c=classroom({kind,highlightShapes:true});
    c.tool('shape').click();
    assert.deepEqual(c.flyRows().map(b=>b.title).slice(0,6),
      ['Rectangle','Filled rectangle','Highlight box','Circle','Filled circle','Highlight ellipse']);
    c.flyRow('Highlight box').click();
    assert.equal(c.toolSel.value,'highlight-rectangle');
    assert.equal(c.colorSel.value,'#ffcc00');
    c.root.querySelectorAll('.fa-color').find(b=>b.dataset.color==='#1f2937').click();
    c.tool('shape').click();
    c.flyRow('Highlight ellipse').click();
    assert.equal(c.toolSel.value,'highlight-ellipse');
    assert.equal(c.colorSel.value,'#1f2937');
  }
});

test('layout: the left panel is Draw with a big Undo; the class buttons are their own bar along the bottom, in labeled groups',()=>{
  const t=withToolbar();
  t.FA.setRole('teacher');t.FA.open();
  t.FA.setActions(()=>[{group:'Pages',id:'page-1',label:'1',onClick(){}},{group:'Share',id:'quick-save',icon:'💾',label:'Save',onClick(){}},{group:'Share',id:'poll',icon:'📊',label:'Poll',onClick(){}}],{anchor:()=>({left:200,width:900})});
  const row=t.root.querySelector('.fa-actions');
  assert.equal(row.parentNode,t.root,'the row is not inside the tool column');
  assert.equal(t.bar.querySelector('[data-action="quick-save"]'),null,'no class buttons in the left panel');
  assert.equal(row.hidden,false);
  assert.equal(row.style.left,'200px');assert.equal(row.style.bottom,'8px');assert.equal(row.style.width,'900px');
  assert.deepEqual(row.querySelectorAll('.fa-group-title').map(n=>n.textContent),['Pages','Share'],'two labeled groups');
  assert.ok(t.FA.actionsRect()!==null);
  const names=t.bar.children.map(c=>c.className.split(' ')[0]);
  assert.equal(names[0],'fa-grip');assert.equal(t.bar.children[0].textContent,'Draw');
  const undoAt=t.bar.children.findIndex(c=>c.classList.contains('fa-undo')),toolsAt=names.indexOf('fa-tools'),colorsAt=names.indexOf('fa-colors');
  assert.ok(toolsAt===1&&colorsAt>toolsAt&&undoAt>colorsAt,'tools first, then colors, then the big Undo at the bottom');
  // A bottom-bar menu is a panel of labeled tiles right above its button.
  t.FA.setActions(()=>[{id:'more',icon:'⋯',label:'More',items:()=>[{icon:'⛶',label:'Full screen',onClick(){}}]}],{anchor:()=>({left:200,width:900})});
  t.action('more').click();
  assert.equal(t.fly.hidden,false);assert.ok(t.fly.classList.contains('fa-tiles'));
  assert.deepEqual(t.flyRows().map(b=>b.textContent),['⛶Full screen']);
});

test('layout: a page can open a panel next to any of its own buttons',()=>{
  const t=withToolbar();
  t.FA.setRole('teacher');t.FA.open();t.FA.minimize();
  const top=t.add('button','topButton'),done=[];
  t.FA.openPanel('top:poll',top,()=>[{icon:'📊',label:'New poll',onClick:()=>done.push('poll')}]);
  assert.equal(t.fly.hidden,false,'works even while the tools are shrunk');
  assert.ok(t.fly.classList.contains('fa-tiles'));
  t.flyRow('New poll').click();assert.deepEqual(done,['poll']);assert.equal(t.fly.hidden,true);
});

test('layout: a lesson can leave out Clear, Hide and the floating pencil, and add Insert to the tools',()=>{
  const t=withToolbar();
  const {surface}=delegateSurface({noClear:true,noHide:true,noPencil:true,alwaysLabels:true,toolOrder:{pen:1,highlight:2,shape:3,text:4,select:5},toolNames:{highlight:'Highlighter'}});
  t.FA.setRole('teacher');t.FA.push(surface);t.FA.open();
  t.FA.setToolActions(()=>[{id:'insert',icon:'🖼️',label:'Insert',order:8,onClick(){}}]);
  assert.equal(t.byTitle('Erase all my marks here').hidden,true);
  assert.equal(t.root.querySelector('.fa-min').hidden,true);
  assert.equal(t.tool('highlight').querySelector('.fa-name').textContent,'Highlighter');
  assert.equal(t.tool('pen').style.order,'1');
  assert.equal(t.action('insert').style.order,'8');
  t.FA.minimize();
  assert.equal(t.root.querySelector('.fa-pencil').hidden,true,'no floating pencil');
});

test('layout: no floating pencil, one class picker, a one-line top bar with labeled buttons, and a board that fills the room above the bottom bar',()=>{
  const t=withToolbar();
  t.FA.setRole('teacher');t.FA.open();t.FA.minimize();
  assert.equal(t.root.querySelector('.fa-pencil').hidden,false,'the pencil is the default when shrunk');
  t.FA.setHidePencil(true);
  assert.equal(t.root.querySelector('.fa-pencil').hidden,true,'a page can turn the floating pencil off for good');
  assert.match(adapterSrc,/FA\.setHidePencil\?\.\(true\)/);
  assert.match(adapterSrc,/--cp-stage-fill/);
  assert.match(adapterSrc,/FA\.setActions\?\.\(actions,\{anchor:/);
  assert.match(adapterSrc,/FA\.setToolActions\?\.\(/);
  for(const label of ['Let students draw','Share screen','Poll','Groups','Zones','Slides'])assert.ok(adapterSrc.includes(label)||read('class-pointer-prototype/teacher-dashboard.js').includes(label),label);
  const css=read('class-pointer-prototype/teacher-dashboard.css');
  assert.match(css,/#fttTeacherQuickBar,body\.teacher-view \.cp-topbar #fttTeacherClassBtn,\.cp-students-hint\{display:none!important\}/,'one class picker, no icon-only quick buttons, no floating tip');
  assert.match(css,/body\.teacher-view \.cp-topbar\{flex-wrap:nowrap/);
  assert.match(css,/#stage:not\(\.lesson-fullscreen\)\{flex:0 0 auto!important;height:var\(--cp-stage-fill,70dvh\)!important/);
  assert.match(css,/#pdfNav:not\(\.near-selection\)\{display:none!important\}/,'the text controls only show near a selection');
  const dash=read('class-pointer-prototype/teacher-dashboard.js');
  for(const id of ['cpShareScreenBtn','cpTopMenuBtn'])assert.ok(dash.includes(id),id);
  for(const text of ['back-nav.js','Help','Settings','Exit'])assert.ok(dash.includes(text),text);
});

test('layout: moved items sit where they belong: Insert (Paste), Pointer (Spotlight), Text (Edit latest text), Share (Copy board), Zoom, Lock, Groups, Full screen',()=>{
  const c=classroom({kind:'whiteboard'});
  c.win.ClassPointerPdf={openUpload:()=>c.clicks.push('upload'),isOpen:()=>true,pagesInfo:()=>({count:1,current:0}),pageNav:()=>({kind:'board',count:1,current:0,max:20}),getLayout:()=>({spread:false})};
  const nav=c.add('div','pdfNav');
  const navButton=(text,title)=>{const b=c.add('button','nav-'+title.slice(0,6),nav);b.textContent=text;b.title=title;b.addEventListener('click',()=>c.clicks.push(title));return b};
  navButton('－','Zoom out');navButton('＋','Zoom in');navButton('↔ Fit width','Fit the page to the width of the lesson.');
  navButton('📋 Paste','Put the picture or words you copied on the whiteboard.');
  navButton('✏ Edit latest text','Change the words you added last (all of their lines).');
  navButton('📄 Copy board','Copy a picture of the whole whiteboard, so you can paste it somewhere else');
  c.tick();
  // Insert is a tool with a panel: picture or PDF, and Paste.
  c.action('insert').click();
  assert.ok(c.fly.classList.contains('fa-tiles'));
  assert.deepEqual(c.flyRows().map(b=>b.textContent),['🖼️Picture or PDF','📋Paste']);
  c.flyRow('Paste').click();assert.match(c.clicks.at(-1),/Put the picture or words/);
  // Text: its panel has Edit latest text.
  c.tool('text').click();
  assert.deepEqual(c.flyRows().map(b=>b.textContent),['✏️Edit latest text']);
  c.flyRow('Edit latest text').click();assert.match(c.clicks.at(-1),/Change the words you added last/);
  // Copy board is in the ⋯ menu; Zoom is − / Fit / + on the one slim bottom row (no group titles).
  c.action('quick-more').click();c.flyRow('Copy board').click();assert.match(c.clicks.at(-1),/Copy a picture of the whole whiteboard/);
  assert.equal(c.root.querySelectorAll('.fa-group-title').length,0,'one slim row, no group titles');
  assert.deepEqual(['zoom-out','zoom-fit','zoom-in'].map(id=>c.action(id).textContent),['－Zoom out','⤢Whole page','＋Zoom in']);
  assert.equal(c.action('more'),null,'no More button');
  // Shapes always shows a real shape drawing; Pointer is the first tool, the Undo is last.
  assert.match(c.tool('shape').querySelector('.fa-ico').innerHTML||c.tool('shape').querySelector('.fa-ico').textContent,/svg|<rect|▭|◻/i);
  assert.match(adapterSrc,/fixedIcons:teacher\?\{shape:'<svg/);
  assert.match(adapterSrc,/toolOrder:teacher\?\{pointer:1,pen:2,highlight:3,shape:4,text:5,select:6,eraser:7\}/);
  assert.match(adapterSrc,/id:'lock',icon:'🔒',label:'Lock'/);
  assert.match(adapterSrc,/id:'groups'[^\n]*label:'Groups'/);
  assert.match(adapterSrc,/id:'fullscreen'[^\n]*last:true/);
});

test('layout: the visible board is the drawable board at every zoom, and the Draw panel fits a short window with two columns, not a scroll bar',()=>{
  const css=read('class-pointer-prototype/teacher-dashboard.css');
  assert.match(css,/#stage\.board-whole #pdfView\{background:#e3e8f0;display:flex;flex-direction:column\}/,'a plain surround, never white like the board');
  assert.match(css,/#stage\.board-whole #pdfContent\{margin:auto;flex:none\}/,'the page is centered, so zooming out leaves equal margins');
  assert.doesNotMatch(css,/#stage\.board-whole #pdfView\{background:#fff\}/);
  assert.match(toolbarSrc,/fa-labeled \.fa-bar\{top:98px;transform:none;max-height:calc\(100vh - 110px\)\}/);
  assert.match(toolbarSrc,/fa-two \.fa-tools\{display:grid;grid-template-columns:repeat\(2,56px\)/);
  assert.match(toolbarSrc,/if\(open&&s\.alwaysLabels&&bar\.scrollHeight>bar\.clientHeight\+1\)root\.classList\.add\('fa-two'\)/);
});

test('the Highlight tool opens Freehand, Box and Ellipse; they share one highlight color, and the Shapes menu keeps them too',()=>{
  for(const kind of ['whiteboard','pdf']){
    const c=classroom({kind,highlightShapes:true});
    c.tool('highlight').click();
    assert.deepEqual(c.flyRows().map(b=>b.title).slice(0,3),['Freehand','Box','Ellipse']);
    c.flyRow('Box').click();
    assert.equal(c.toolSel.value,'highlight-rectangle');
    assert.equal(c.colorSel.value,'#ffcc00');
    c.root.querySelectorAll('.fa-color').find(b=>b.dataset.color==='#1f2937').click();
    c.tool('highlight').click();
    c.flyRow('Ellipse').click();
    assert.equal(c.toolSel.value,'highlight-ellipse');
    assert.equal(c.colorSel.value,'#1f2937','the same highlight color');
    c.tool('shape').click();
    assert.ok(c.flyRows().map(b=>b.title).includes('Highlight box'),'still in Shapes');
  }
});
