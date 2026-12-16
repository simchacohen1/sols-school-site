'use strict';
// Owner, 15 Dec 2026: words typed with the Text tool of the Class Pointer toolbar were far too big (about 41 pixels over an Interactive,
// 46 over a shared screen). Medium is now 16 pixels, the size of a worksheet's own words; Small / Medium / Large under the colors is
// remembered for each teacher; words grow and shrink with the page. Browser side: e2e-staging/class-pointer-text-size.spec.ts.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const repo=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(repo,'class-pointer-prototype',name),'utf8');
const toolbar=read('annotation-toolbar.js'),pdf=read('pdf-mode.js'),annotate=read('classroom-annotate.js'),screen=read('highlighting.js'),html=read('classroom.html');
const Words=require('../class-pointer-prototype/interactive-words.js');
const between=(source,from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert.ok(a>=0&&b>a,'found: '+from);return source.slice(a,b)};

// The toolbar's own code for the remembered size, with a pretend browser.
function remembering(store,user){
  const box={console,Number,String,CustomEvent:class{constructor(type,o){this.type=type;this.detail=o.detail}},events:[]};
  box.window={firebase:{auth:()=>({currentUser:user.uid?{uid:user.uid}:null})}};
  box.localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v)}};
  box.document={dispatchEvent:e=>box.events.push(e)};
  vm.runInNewContext(between(toolbar,'  const TEXT_PX=','  const KINDS=')+';this.textPx=textPx;this.saveTextPx=saveTextPx;this.TEXT_PX=TEXT_PX;',box);
  return box;
}

test('Medium, 16 pixels, is the size a teacher starts with',()=>{
  const t=remembering({},{uid:'t1'});
  assert.deepEqual([...t.TEXT_PX],[12,16,24]);assert.equal(t.textPx(),16);
});

test('the choice is remembered for each teacher on the computer, not for the next teacher who signs in',()=>{
  const store={},user={uid:'t1'};
  const t=remembering(store,user);t.saveTextPx(24);assert.equal(t.textPx(),24);
  assert.equal(remembering(store,{uid:'t1'}).textPx(),24,'after a reload');
  assert.equal(remembering(store,{uid:'t2'}).textPx(),16,'another teacher');
  user.uid='t2';assert.equal(t.textPx(),16,'another teacher on the same open page');
  store['fttTextSize:t3']='900';assert.equal(remembering(store,{uid:'t3'}).textPx(),16,'a strange saved value is ignored');
  // Before the sign-in is known nothing is kept under a wrong name.
  const early=remembering(store,{uid:''});assert.equal(early.textPx(),16);early.saveTextPx(12);assert.equal(early.textPx(),12);
  assert.ok(!('fttTextSize:' in store));
});

// The lesson's own sizes (pdf-mode.js): a mark size is a fraction of the board's width, and words are drawn 2.4 times it.
function lessonSizes({lay=null,webMode=false,boardSize=null,points=0}){
  const box={Math,lay,webMode,boardSize,C:{},TEXT_SCALE:2.4,Web:{WIDTH:1000}};
  const code=between(pdf,'  const TEXT_MIN=','  // textPicked:').replace(/const TEXT_LABELS=[^;]*;/,'const TEXT_REF=1280;');
  vm.runInNewContext('let pagePoints='+points+';'+code+';this.sizeOfPx=sizeOfPx;this.labelOfSize=labelOfSize;',box);
  return box;
}
test('on a PDF Medium is 12 points of the real page, the size of ordinary worksheet words, at any zoom',()=>{
  const one=lessonSizes({lay:{widths:[1]},points:612});
  assert.ok(Math.abs(one.sizeOfPx(16)*2.4*612-12)<.2);
  assert.equal(one.labelOfSize(one.sizeOfPx(16)),16,'and the number box says 16');
  // Two pages side by side: each page is half as wide, and the words are still 12 points.
  const two=lessonSizes({lay:{widths:[.49,.49]},points:612});
  assert.ok(Math.abs(two.sizeOfPx(16)*2.4*612/.49-12)<.3);
  // A landscape page.
  const wide=lessonSizes({lay:{widths:[1]},points:792});assert.ok(Math.abs(wide.sizeOfPx(16)*2.4*792-12)<.2);
});
test('on a whiteboard Medium is 16 on a board 1280 wide; on a webpage it is 16 of the page’s own pixels',()=>{
  const board=lessonSizes({lay:{widths:[1]},webMode:true,boardSize:{w:1600,h:900}});assert.ok(Math.abs(board.sizeOfPx(16)*2.4*1280-16)<.2);
  const web=lessonSizes({lay:{widths:[1]},webMode:true});assert.ok(Math.abs(web.sizeOfPx(16)*2.4*1000-16)<.2);
  for(const px of [12,24])assert.equal(board.labelOfSize(board.sizeOfPx(px)),px);
});

test('Small, Medium and Large show for the Text tool and for picked words, for teachers only',()=>{
  assert.match(toolbar,/const choosesWords=s=>role==='teacher'&&\(st\.tool==='text'\|\|/);
  assert.match(toolbar,/\['Small','Medium','Large'\]\[i\]/);
  assert.match(toolbar,/if\(uid\)try\{localStorage\.setItem\(TEXT_KEY\+uid,String\(px\)\)\}catch\{\}/);
  assert.match(annotate,/resizeText:px=>!!window\.ClassPointerPdf\?\.resizePickedText\?\.\(px\)/);
  assert.match(pdf,/document\.addEventListener\('ftt-text-size',\(\)=>\{textPicked=false;syncTextSize\(\)\}\);/);
});
test('words on a shared screen use the same choice, not the thickness of the pen',()=>{
  assert.match(screen,/const px=options\.teacher\?window\.FTTAnnotate\?\.textPx\?\.\(\):0;/);
  assert.match(screen,/size:px\?Math\.round\(px\/\(2\.4\*1280\)\*1e4\)\/1e4:/);
});
test('words typed straight on the page are sized in page pixels, so they zoom with it',()=>{
  assert.match(toolbar,/const wordsPx=\(s,w\)=>Number\.isFinite\(s\.px\)\?s\.px:Math\.max\(9,s\.size\*w\);/);
  assert.match(toolbar,/get pagePixels\(\)\{return role==='teacher'\}/);
  assert.match(html,/interactive-words\.js\?v=\d{8}-\w+/);
  assert.ok(html.indexOf('annotation-toolbar.js')<html.indexOf('interactive-words.js'));
});

// ---------- Inside an Interactive: the words follow the activity's own zoom and scroll ----------
// A pretend activity: #area scrolls, #page is inside it.
function activity(){
  const listeners={},sent=[];let tick=null;
  const el=(tag,rect,parent)=>{const n={tagName:tag,rect,children:[],parentElement:parent||null,isConnected:true,scrollLeft:0,scrollTop:0,style:{overflowX:'visible',overflowY:'visible'},
    getBoundingClientRect(){const r=this.rect;return{left:r.x,top:r.y,width:r.w,height:r.h}},get scrollWidth(){return this.rect.w},get scrollHeight(){return this.rect.h}};if(parent)parent.children.push(n);return n};
  const root=el('HTML',{x:0,y:0,w:1200,h:600}),body=el('BODY',{x:0,y:0,w:1200,h:600},root),area=el('DIV',{x:0,y:0,w:1200,h:600},body),page=el('DIV',{x:400,y:0,w:400,h:520},area),word=el('SPAN',{x:500,y:100,w:60,h:20},page);
  const up={postMessage:m=>sent.push(m)};
  const w={parent:up,innerWidth:1200,innerHeight:600,addEventListener:(t,f)=>{listeners[t]=f}};
  const box={window:w,innerWidth:1200,innerHeight:600,Math,Number,Array,JSON,Map,getComputedStyle:n=>n.style,requestAnimationFrame:f=>{tick=f;return 1},
    document:{documentElement:root,body,elementFromPoint:()=>word}};
  vm.runInNewContext(Words.frameCode(),box);
  return{area,page,body,el,sent,tell:(data,source=up)=>listeners.message({source,data}),look(){const f=tick;tick=null;if(f)f();return sent.length?sent[sent.length-1].list:null}};
}
test('zooming the activity’s page makes the words bigger and keeps them on their spot',()=>{
  const a=activity();a.tell({type:'b3-words-pin',id:'m1',x:520,y:130});
  assert.deepEqual(JSON.parse(JSON.stringify(a.look())),[{id:'m1',x:520,y:130,k:1}]);
  a.page.rect={x:300,y:-100,w:800,h:1040};
  assert.deepEqual(JSON.parse(JSON.stringify(a.look())),[{id:'m1',x:540,y:160,k:2}]);
});
test('a page drawn again as a new element is found again; a page that only re-wraps keeps the letter size',()=>{
  const a=activity();a.tell({type:'b3-words-pin',id:'m1',x:520,y:130});a.look();
  a.page.isConnected=false;a.area.children.length=0;a.el('DIV',{x:400,y:0,w:600,h:780},a.area);
  assert.equal(a.look()[0].k,1.5);
  a.area.children[0].rect={x:0,y:0,w:800,h:500};assert.equal(a.look()[0].k,1);
});
test('the helper obeys only the teacher’s page, and letting go stops it',()=>{
  const a=activity();a.tell({type:'b3-words-pin',id:'x1',x:520,y:130},{});assert.equal(a.look(),null);
  a.tell({type:'b3-words-pin',id:'x1',x:NaN,y:130});assert.equal(a.look(),null);
  a.tell({type:'b3-words-pin',id:'m1',x:520,y:130});a.look();const n=a.sent.length;
  a.tell({type:'b3-words-drop',id:'m1'});a.page.rect={x:0,y:0,w:800,h:1040};a.look();assert.equal(a.sent.length,n);
});

// The teacher's page half, with a pretend frame.
function teacherPage(){
  const on={},told=[];let holder=null,scaleAt=null,tick=null,paint=null;
  const mk=()=>({contentWindow:{postMessage:m=>told.push(m)},getBoundingClientRect:()=>({left:100,top:100+page.down,right:900,bottom:600,width:800,height:500-page.down})});
  const page={zoom:1,down:0,painted:[],frames:()=>{const f=paint;paint=null;if(f)f()},tick:()=>tick(),scaleAt:(x,y)=>scaleAt(x,y),frame:mk(),told,fire:(type,e)=>on[type](e)};
  const listen={addEventListener:(t,f)=>{on[t]=f}};
  const box={innerWidth:1000,innerHeight:1000,setInterval:f=>{tick=f;return 1},requestAnimationFrame:f=>{paint=f;return 1},ClassPointerInteractiveFit:{scaleOf:()=>page.zoom},Map,Set,Array,Number,Math,...listen,
    document:{...listen,hidden:false,querySelector:()=>page.frame},FTTAnnotate:{setWordsHolder:(f,at)=>{holder=f;scaleAt=at},repaint(now){page.painted.push(now)}}};
  box.window=box;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../class-pointer-prototype/interactive-words.js'),'utf8'),box);
  page.sync=list=>holder(list);page.newFrame=()=>{page.frame=mk()};
  page.reply=at=>on.message({source:page.frame.contentWindow,data:{type:'b3-words-at',list:[at]}});
  return page;
}
test('Stop sharing / Show to students keeps the words on the zooming page; another activity lets go of them',()=>{
  const p=teacherPage(),m={id:'m1',tool:'text',px:16,points:[{x:.3,y:.3}]};p.sync([m]);
  p.fire('classpointer:interactive',{});
  p.reply({id:'m1',x:400,y:300,k:1.5});assert.equal(m.px,24);assert.deepEqual({...m.points[0]},{x:.5,y:.4});
  p.newFrame();p.fire('classpointer:interactive',{});
  p.reply({id:'m1',x:10,y:10,k:3});assert.equal(m.px,24);assert.equal(m.clip,undefined);
});
test('on an enlarged workbook the words are pinned, moved and sized in the workbook’s own pixels (owner, 15 Dec)',()=>{
  const p=teacherPage();p.zoom=1.6;
  assert.equal(p.scaleAt(300,300),1.6,'over the activity');assert.equal(p.scaleAt(50,300),1,'beside it');
  const m={id:'m1',tool:'text',px:25.6,points:[{x:.42,y:.42}]};p.sync([m]);
  assert.deepEqual([p.told[0].type,Math.round(p.told[0].x*1e6)/1e6,Math.round(p.told[0].y*1e6)/1e6],['b3-words-pin',200,200]);
  p.reply({id:'m1',x:200,y:200,k:1});
  assert.deepEqual([m.points[0].x,m.points[0].y,m.px].map(v=>Math.round(v*1e6)/1e6),[.42,.42,25.6],'nothing moved');
  p.reply({id:'m1',x:200,y:150,k:1});assert.equal(Math.round(m.points[0].y*1e6)/1e6,.34,'scrolled 50 of its pixels: 80 on the screen');
  // Full screen: enlarged more, and the spot in the workbook is the same.
  p.zoom=2.4;p.tick();
  assert.deepEqual([m.points[0].x,m.points[0].y,m.px].map(v=>Math.round(v*1e6)/1e6),[.58,.46,38.4]);
  // Its own Fit page: not enlarged, and the page half as big.
  p.zoom=1;p.reply({id:'m1',x:150,y:80,k:.5});
  assert.deepEqual([m.points[0].x,m.points[0].y,m.px].map(v=>Math.round(v*1e6)/1e6),[.25,.18,8]);
});
test('Small / Medium / Large follow the enlargement, so Medium stays the size of the workbook’s own words',()=>{
  const box={Number,wordsScale:(x,y)=>x===250&&y===100?1.6:1};
  vm.runInNewContext(between(toolbar,'  function wordsZoom(','  const pickedWordsItem=')+';this.wordsZoom=wordsZoom;',box);
  const s={pagePixels:true,rect:()=>({left:0,top:0,width:1000,height:500})};
  assert.equal(box.wordsZoom(s,{x:.25,y:.2}),1.6);assert.equal(box.wordsZoom(s,{x:.5,y:.2}),1);assert.equal(box.wordsZoom({...s,pagePixels:false},{x:.25,y:.2}),1);
  assert.match(toolbar,/textPx\(\)\*wordsZoom\(s,at\)/);assert.match(toolbar,/px\*wordsZoom\(s,item\.points\[0\]\)/);
});
// Owner, 15 Dec 2026: typed words reopened 30 pixels too low. A row that opens above the workbook ("Not seeing it: ...", when a boy joins)
// pushes it down; the words followed up to 200 ms later, and words being typed at that moment stayed behind for good.
test('a row that opens above the workbook: the words move with it before the next painting, not some time later',()=>{
  const p=teacherPage(),m={id:'m1',tool:'text',px:16,points:[{x:.3,y:.3}]};p.sync([m]);p.reply({id:'m1',x:200,y:200,k:1});p.frames();
  p.painted.length=0;p.down=30;p.frames();   // no timer has run
  assert.equal(Math.round(m.points[0].y*1000),330);assert.deepEqual(p.painted,[true],'and they are painted at once');
  p.frames();assert.equal(p.painted.length,1,'nothing moved: nothing is painted again');
  p.down=0;p.frames();assert.equal(Math.round(m.points[0].y*1000),300);
});
test('words being typed are held to the page too, and their helper is let go when he is done',()=>{
  const p=teacherPage(),typing={id:'t1',typing:true,tool:'text',px:16,points:[{x:.3,y:.3}]};p.sync([typing]);p.reply({id:'t1',x:200,y:200,k:1});
  p.down=30;p.frames();assert.equal(Math.round(typing.points[0].y*1000),330);
  p.sync([]);assert.equal(p.told.at(-1).type,'b3-words-drop');assert.equal(p.told.at(-1).id,'t1');
  // The toolbar: the box opens with that helper, follows it, and the words are saved where it is.
  const box={Math,Object,window:{innerWidth:1000,innerHeight:1000},editor:{at:{x:.3,y:.3},px:16,ta:{style:{}},grow(){this.grew=true},anchor:{px:24,points:[{x:.3,y:.33}]}}};
  vm.runInNewContext(between(toolbar,'  function moveEditor(','  function finishEditor(')+';moveEditor();',box);
  assert.deepEqual([box.editor.ta.style.left,box.editor.ta.style.top,box.editor.ta.style.fontSize,box.editor.at.y,box.editor.px,box.editor.grew],['294px','326px','24px',.33,24,true]);
  const finish=between(toolbar,'function finishEditor(','const items=itemsOf(s);');
  assert.ok(finish.indexOf('moveEditor()')>0&&finish.indexOf('moveEditor()')<finish.indexOf('=editor;'),'the last move counts');
  assert.match(toolbar,/anchor:px&&s===viewport\?/);assert.match(toolbar,/frame=0;if\(root\.hidden\)return;\s+moveEditor\(\);/);
});
test('Undo after the workbook moved: the erased words come back on their spot of the page',()=>{
  const p=teacherPage(),m={id:'m1',tool:'text',px:16,points:[{x:.3,y:.3}]};p.sync([m]);p.reply({id:'m1',x:200,y:200,k:1});
  p.sync([]);assert.equal(p.told.some(t=>t.type==='b3-words-drop'),false,'still followed');
  p.down=30;p.frames();p.sync([m]);assert.equal(Math.round(m.points[0].y*1000),330);
  // Not forever: at most 60 erased words.
  const many=Array.from({length:70},(_,i)=>({id:'e'+i,tool:'text',px:16,points:[{x:.3,y:.3}]}));p.sync([m,...many]);p.sync([m]);
  assert.equal(p.told.filter(t=>t.type==='b3-words-drop').length,10);
});
test('words dragged off the activity are not cut at its edge',()=>{
  const p=teacherPage(),m={id:'m2',tool:'text',px:16,points:[{x:.05,y:.05}],clip:{left:100,top:100,right:900,bottom:600}};
  p.sync([m]);assert.equal(m.clip,undefined);assert.equal(p.told.length,0);
});

test('a size button stays the same button when the toolbar refreshes, so a tap made while typing is not lost',()=>{
  // Pressing S while typing finishes the words, which refreshes the toolbar before the mouse is let go.
  const node=()=>({dataset:{},style:{setProperty(){}},attrs:{},setAttribute(k,v){this.attrs[k]=v},querySelector(){return node()}});
  const sizeBox={dataset:{},children:[],replaceChildren(...list){this.children=list}};
  const box={Array,Math,Number,String,sizeBox,TEXT_PX:[12,16,24],st:{tool:'text',sizeIndex:1},now:16,btn:(cls,html,title,on)=>Object.assign(node(),{on}),wordsPxNow:()=>box.now,pickWordsSize:px=>{box.now=px}};
  vm.runInNewContext('this.refresh=(words,sizes)=>{const s={};'+between(toolbar,'    const sizeKey=','    const mine=')+'}',box);
  const pressed=()=>sizeBox.children.map(b=>b.attrs['aria-pressed']).join();
  box.refresh(true,[1,2,3]);const small=sizeBox.children[0];assert.equal(pressed(),'false,true,false');
  box.refresh(true,[1,2,3]);assert.equal(sizeBox.children[0],small,'the same button after a refresh');
  small.on();box.refresh(true,[1,2,3]);assert.equal(pressed(),'true,false,false');assert.equal(sizeBox.children[0],small);
  // The thickness dots of the other tools: built again for other sizes, otherwise left alone.
  box.refresh(false,[1,2,3]);const dot=sizeBox.children[0];assert.notEqual(dot,small);assert.equal(pressed(),'false,true,false');
  box.st.sizeIndex=2;box.refresh(false,[1,2,3]);assert.equal(sizeBox.children[0],dot);assert.equal(pressed(),'false,false,true');
  box.refresh(false,[4,5,6]);assert.notEqual(sizeBox.children[0],dot);
  box.refresh(true,[4,5,6]);assert.equal(sizeBox.children[0].dataset.px,'12');
});

test('the typing box takes the cursor as it opens: letters typed right away on a slow computer are not lost',()=>{
  // Waiting for a timer lost the first letters (staging, 15 Dec 2026; 12 of 12 times in a browser slowed down 20 times, 0 of 12 now).
  const open=between(toolbar,'function startEditor(','function finishEditor(');
  const shown=open.indexOf('root.append(ta)'),cursor=open.indexOf('ta.focus('),timer=open.indexOf('setTimeout(()=>{try{ta.focus(');
  assert.ok(shown>0&&cursor>shown,'it is on the page first');
  assert.ok(timer<0||cursor<timer,'and the cursor goes in before any timer');
});
