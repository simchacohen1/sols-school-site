'use strict';
// Owner report 13 Dec: a workbook PDF in Class Pointer opened zoomed in so far that the page never showed whole, even in
// full screen; only zooming the whole browser out helped (and that shrank every toolbar). A PDF now opens with one whole
// page fitted to the lesson area (100% = whole page), the teacher's Zoom + still goes in closer, the bar of buttons keeps
// its size and the page ends above it. Boys see the same: their own copy uses the same rule, and the picture they are sent
// is exactly the teacher's visible page.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const P=require('../class-pointer-prototype/pdf-core.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

const A4=297/210,LETTER=11/8.5;
const pages=(n,ratio)=>Array.from({length:n},()=>ratio);

test('a portrait workbook page fits whole at 1366x768, normal window and full screen',()=>{
  for(const [cw,ch] of [[1366,560],[1366,620],[1366,768],[1920,950],[1280,600]]){
    for(const ratio of [A4,LETTER]){
      const lay=P.layout(pages(12,ratio));
      const W=P.fitBase(lay,cw,ch,'page');
      assert.ok(W<=cw,'never wider than the lesson');
      assert.ok(W*ratio<=ch,`whole page shows at ${cw}x${ch}: page ${Math.round(W*ratio)}px tall`);
      assert.ok(W*ratio>ch-3,'and it is as big as fits (no wasted room)');
    }
  }
});

test('zoom + still goes closer than the whole page',()=>{
  assert.equal(P.nextZoom(1,1),1.25);
  assert.ok(P.MAX_ZOOM>=4);
});

test('two pages side by side: the pair fits whole',()=>{
  const lay=P.layout(pages(10,A4),{spread:true,rtl:true,shift:true});
  const W=P.fitBase(lay,1366,620,'page');
  const rowHeight=Math.max(...lay.heights);
  assert.ok(W*rowHeight<=620);
  assert.ok(W<=1366);
});

test('one odd tall page does not shrink every other page',()=>{
  const ratios=pages(9,A4);ratios[4]=3; // a fold-out
  const lay=P.layout(ratios);
  assert.equal(P.fitBase(lay,1366,620,'page'),Math.floor(620/A4));
});

test('a landscape page is limited by the width, never wider than the lesson',()=>{
  const lay=P.layout(pages(3,0.5));
  assert.equal(P.fitBase(lay,1000,700,'page'),1000);
});

test('whiteboard (whole) and webpage (width) keep their old sizes',()=>{
  const board=P.layout([9/16]);
  assert.equal(P.fitBase(board,1200,500,'whole'),Math.min(1200,Math.floor(500/board.total)));
  const web=P.layout([4]);
  assert.equal(P.fitBase(web,1200,500,'width'),1200);
});

test('pdf-mode uses the page fit, keeps room for the bar, and the toolbar Fit button still finds its button',()=>{
  const pdf=read('class-pointer-prototype/pdf-mode.js');
  assert.match(pdf,/const fitMode=\(\)=>fitWhole\?'whole':webMode\?'width':'page';/);
  assert.match(pdf,/const base=P\.fitBase\(lay,cw,ch,fitMode\(\)\);\s*W=base\*zoom;H=W\*lay\.total;/);
  assert.match(pdf,/syncFit\(\); \/\/ the room for the bar first/);
  assert.match(pdf,/stage\.classList\.toggle\('page-fit',pageFit\);/);
  // Full screen: the dashboard's bottom toolbar floats over the lesson, so the page ends above it (staging run 13 Dec).
  assert.match(pdf,/const actions=window\.FTTAnnotate\?\.actionsRect\?\.\(\);\s*if\(over\(actions\)\)room=Math\.max\(room,Math\.ceil\(box\.bottom-actions\.top\+6\)\);/);
  assert.match(pdf,/new ResizeObserver\(\(\)=>\{if\(lay&&fitMode\(\)==='page'\)syncFit\(\)\}\)\.observe\(tools\)/);
  // Fit after zooming in shows the whole page he is on, from its top (staging run 13 Dec: it came back half scrolled).
  assert.match(pdf,/const topKeep=scroller\.scrollTop\/H,pageKeep=currentPage\(\);/);
    assert.match(pdf,/scroller\.scrollTop=reset&&fitMode\(\)==='page'\?lay\.tops\[pageKeep\]\*W:reset\?topKeep\*H:midY\*H-ch\/2;/);
  // classroom-annotate.js finds the Fit button by a title starting with "Fit the page"; it must go back to 100% (whole page).
  assert.match(pdf,/button\('⤢ Whole page','Fit the page[^']*',\(\)=>setZoom\(1,true\)\);/);
  assert.match(read('class-pointer-prototype/classroom-annotate.js'),/add\('Fit the page',\{icon:'⤢',label:'Whole page',id:'zoom-fit'\}\);/);
  const css=read('class-pointer-prototype/classroom.css');
  assert.match(css,/#stage\.page-fit #pdfView\{bottom:var\(--pdf-page-nav-h,0px\)\}/);
  // The bar keeps its normal size for a PDF (only a whiteboard's bar is slim).
  assert.doesNotMatch(css,/#stage\.page-fit #pdfNav/);
});

// Owner, 13 Dec: also a Fit width button (the page as wide as the lesson; scroll down for the rest).
test('Fit width: the zoom that makes a page as wide as the lesson, from the top of the page he is on',()=>{
  const pdf=read('class-pointer-prototype/pdf-mode.js'),ann=read('class-pointer-prototype/classroom-annotate.js');
  assert.match(pdf,/fitWidthBtn=button\('↔ Fit width','Fit width:[^']*',\(\)=>setZoom\(widthZoom\(\),true\),'pdf-btn pdf-fit-width'\);/);
  assert.match(pdf,/const cw=Math\.max\(80,scroller\.clientWidth\),base=P\.fitBase\(lay,cw,scroller\.clientHeight,fitMode\(\)\);\s*return base>0\?Math\.round\(cw\/base\*1000\)\/1000:1;/);
  assert.match(pdf,/if\(fitWidthBtn\)fitWidthBtn\.hidden=fitMode\(\)!=='page'\|\|widthZoom\(\)<=1\.001;/,'hidden for a whiteboard, a webpage, or a page that already fills the width');
  assert.match(ann,/add\('Fit width',\{icon:'↔',label:'Fit width',id:'zoom-fit-width'\}\);/);
  // The numbers: a letter page in a 1150x380 lesson is 293 wide whole; Fit width is about 3.9x, inside the zoom range.
  const lay=P.layout(pages(4,LETTER)),base=P.fitBase(lay,1150,380,'page'),z=Math.round(1150/base*1000)/1000;
  assert.ok(z>1&&z<=P.MAX_ZOOM,'fit width zoom '+z);
  assert.ok(Math.abs(base*z-1150)<2);
});

// Owner, 13 Dec: at 1366 wide the teacher's top bar cut off "⋯ Menu" and pushed Full screen off the screen.
test('top bar: steps down (smaller text, then icon above label) until every button fits; labels never dropped',()=>{
  const ann=read('class-pointer-prototype/classroom-annotate.js'),css=read('class-pointer-prototype/teacher-dashboard.css');
  assert.match(ann,/fitTopBar\(bar\);\s*\}/,'run every time the top buttons are placed');
  assert.match(ann,/const levels=\['cp-fit1','cp-fit2','cp-fit3'\];\s*bar\.classList\.remove\(\.\.\.levels\);\s*for\(const level of levels\)\{if\(!topBarOverflows\(bar\)\)break;bar\.classList\.add\(level\)\}/);
  for(const lvl of ['cp-fit1','cp-fit2','cp-fit3'])assert.ok(css.includes('.cp-topbar.'+lvl+' '),lvl);
  assert.doesNotMatch(css,/\.cp-topbar\.cp-fit\d[^{]*\{[^}]*display:none/,'no level hides a button or label');
  // Run the real step-down against a pretend bar whose buttons shrink per level.
  const vm=require('vm');
  const grab=(src,head)=>{const i=src.indexOf(head);let d=0;for(let j=src.indexOf('{',i);j<src.length;j++){if(src[j]==='{')d++;else if(src[j]==='}'&&--d===0)return src.slice(i,j+1)}};
  const widths={'':1460,'cp-fit1':1400,'cp-fit2':1352,'cp-fit3':1180};
  const mk=room=>{const cls=new Set();const bar={classList:{remove:(...a)=>a.forEach(x=>cls.delete(x)),add:x=>cls.add(x),contains:x=>cls.has(x)},
    get scrollWidth(){const lv=['cp-fit3','cp-fit2','cp-fit1'].find(x=>cls.has(x))||'';return widths[lv]},clientWidth:room,offsetWidth:room,children:[],
    getBoundingClientRect:()=>({right:room}),querySelectorAll:()=>[]};return{bar,cls}};
  const run=(room)=>{const {bar,cls}=mk(room);const ctx={window:{innerWidth:room},getComputedStyle:()=>({paddingRight:'0'}),Array};
    vm.runInNewContext('let topFitKey="";'+grab(ann,'function topBarOverflows(bar)')+';'+grab(ann,'function fitTopBar(bar)')+';fitTopBar(bar)',{...ctx,bar});return [...cls]};
  assert.deepEqual(run(1500),[],'wide: nothing changes');
  assert.deepEqual(run(1420),['cp-fit1']);
  assert.deepEqual(run(1366),['cp-fit1','cp-fit2']);
  assert.deepEqual(run(1250),['cp-fit1','cp-fit2','cp-fit3']);
});
