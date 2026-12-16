'use strict';
// Class Pointer "Interactive": a workbook page fills the width of its window, like fit to width in a PDF (owner, 15 Dec 2026).
// The real Chayei Sarah workbook limits its page to 840 px, so it stayed small in full screen.
// Run: node --test tests/class-pointer-interactive-fit-width.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const Fit=require('../class-pointer-prototype/interactive-fit.js');

// Plays an activity: pageWidth(w,h) is how wide its page is in a window of that size; pad is the space around it.
function play(state,W,H,pageWidth,{pad=39,aspect=792/612}={}){
  for(let i=0;i<12;i++){
    const w=Math.round(W/state.z),h=H/state.z,p=pageWidth(w,h);
    const after=Fit.next(state,Fit.cleanMeasure({w,h,page:{w:p,h:p*aspect},need:p+pad,over:Math.max(1,(p+pad)/w)}),W);
    if(after===state)return state;state=after;
  }
  assert.fail('the size never settles');
}
const capped=w=>Math.min(w-39,840);           // the real workbook: width:min(100%,840px)
const fitPage=(w,h)=>Math.min(w-39,Math.max(220,(h-200)*612/792));  // its Fit page: the whole page in the window's height
const filled=(s,W,p)=>p*s.z/W;

test('a page limited to 840 px fills the width at 1366, 1920 and on a 2560 screen',()=>{
  for(const [W,H] of [[1250,560],[1366,640],[1920,950],[2560,1300],[3840,2000]]){
    const s=play(Fit.fresh(),W,H,capped);
    assert.equal(s.phase,'on',W+': scaled');
    assert.ok(filled(s,W,840)>.94&&filled(s,W,840+39)<=1.001,W+': fills the width, nothing past the edge');
  }
});
test('a fixed-width page never goes past the edge, also when its window is smaller than the page',()=>{
  for(const W of [700,1366,1920]){const s=play(Fit.fresh(),W,640,()=>816);assert.ok(filled(s,W,816+39)<=1.001&&filled(s,W,816)>.9,String(W))}
});
test('a page that already fills the width is left alone',()=>{
  const s=play(Fit.fresh(),1366,640,w=>w-39);assert.equal(s.z,1);assert.equal(s.phase,'fills');
});
test('an activity that fits its own page to the window height is left alone (the workbook fit that is already live)',()=>{
  for(const [W,H] of [[1366,640],[1920,950]]){const s=play(Fit.fresh(),W,H,fitPage);assert.equal(s.z,1);assert.equal(s.phase,'own')}
});
test('a self-fitting page is never blown up, not for a moment, and not when it gets too small to find (staging, 15 Dec)',()=>{
  // Its page has no smallest size: in a much smaller window it is tiny, or the helper cannot see it at all.
  for(const lost of [false,true])for(const [W,H] of [[1328,503],[1366,640],[1920,950]]){
    let s=Fit.fresh(),most=1;
    for(let i=0;i<12;i++){
      const w=Math.round(W/s.z),h=H/s.z,p=Math.max(50,Math.min(w-16,(h-110)/(11/8.5))),seen=!(lost&&s.z>1);
      const after=Fit.next(s,Fit.cleanMeasure({w,h,page:seen?{w:p,h:p*11/8.5}:null,need:seen?p+16:0,over:1}),W);
      if(after===s)break;s=after;most=Math.max(most,s.z);
    }
    assert.equal(s.z,1);assert.equal(s.phase,'own');assert.ok(most<1.2,'largest size tried: '+most);
  }
});
test('Fit page inside the workbook shows the whole page; Fit width fills the screen again',()=>{
  let s=play(Fit.fresh(),1366,640,capped);assert.equal(s.phase,'on');
  assert.equal(Fit.wholePage(s),false);
  s=play(s,1366,640,fitPage);assert.equal(s.z,1);assert.equal(Fit.wholePage(s),true,'Fit page: one whole page, as big as fits');
  assert.equal(Fit.wholePage(Fit.resized(s,1920)),true,'also after going into full screen');
  s=play(s,1366,640,capped);assert.equal(s.phase,'on');assert.ok(s.z>1.4);assert.equal(Fit.wholePage(s),false);
});
test('into and out of full screen: the page fills the new width each time',()=>{
  let s=play(Fit.fresh(),1250,560,capped);
  for(const [W,H] of [[1920,950],[1250,560],[1366,640]]){s=play(Fit.resized(s,W),W,H,capped);assert.ok(filled(s,W,840)>.94&&filled(s,W,879)<=1.001,String(W))}
  // Started where it just fits, then full screen.
  s=play(Fit.fresh(),870,500,capped);assert.equal(s.z,1);
  s=play(Fit.resized(s,1366),1366,640,capped);assert.ok(filled(s,1366,840)>.94);
});
test('zooming in with the workbook\'s own + button is not undone',()=>{
  const s=play(Fit.fresh(),1366,640,capped);
  assert.equal(play(s,1366,640,()=>1260),s);
});
test('a wider page later in the workbook (another shape) is fitted again',()=>{
  let s=play(Fit.fresh(),1366,640,()=>816);const before=s.z;
  s=play(s,1366,640,()=>1056,{aspect:816/1056});
  assert.ok(s.z<before&&1056*s.z<=1366);
});
test('only clean numbers from the frame are used',()=>{
  for(const bad of [null,5,{},{w:1,h:1,page:{w:'x',h:1},need:1,over:1},{w:900,h:600,page:{w:800,h:NaN},need:900,over:1},{w:900,h:600,page:{w:800,h:900},need:10,over:1}])assert.equal(Fit.cleanMeasure(bad),null);
  const s=Fit.fresh();assert.equal(Fit.next(s,null,1366),s);
});
test('the teacher and the boy with his own copy both use it, and the frame is still locked',()=>{
  const mode=read('class-pointer-prototype/interactive-mode.js'),view=read('class-pointer-prototype/interactive-view.js'),fit=read('class-pointer-prototype/interactive-fit.js');
  assert.match(mode,/Fit\.mount\(body,frame,id\)/);assert.match(mode,/agent:labsText\+wordsCode\+fitText/);assert.match(mode,/agent:agentText\+wordsCode\+fitText/);
  assert.match(view,/ClassPointerInteractiveFit\.mount\(v\.host,frame,v\.id\)/);assert.match(view,/agent:labsText\+\(fitText\|\|''\)/);
  assert.match(fit,/event\.source!==frame\.contentWindow/);assert.match(fit,/d\.session!==session/);
  assert.doesNotMatch(fit,/sandbox|allow-/);
  assert.doesNotThrow(()=>new Function(Fit.frameCode()));
  // If it cannot load, the activity still opens.
  assert.match(mode,/else body\.prepend\(frame\)/);assert.match(view,/else v\.host\.append\(frame\)/);
});
