'use strict';
// #1587: the line that tells a boy his teacher or principal may look is always there and never depends on who is looking.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',f),'utf8');
const share=read('activity-share.js'),mirror=read('live-mirror-student.js');
const block=share.slice(share.indexOf('  const NOTICE_H=26;'),share.indexOf('  const endpoint='));

function page({signedIn=true,share=false,view=false,framed=false}={}){
  const store=new Map(signedIn?[['b3Games_studentId','boy1']]:[]),ticks=[],kids=[];let changes=0;
  const el=()=>({style:{},attrs:{},setAttribute(k,v){this.attrs[k]=v},appendChild(c){changes++;c.isConnected=true;c.parent=this;kids.push(c);return c},remove(){changes++;this.isConnected=false;kids.splice(kids.indexOf(this),1)}});
  const html=el(),head=el(),body=Object.assign(el(),{scrollTop:0,moved:[],scrollTo(...a){this.moved.push(a)},scrollBy(){},scroll(){}});
  const window={scrollTo(){window.own=true},addEventListener(){},removeEventListener(){}};window.top=framed?{}:window;
  const ctx={window,document:{documentElement:html,head,body,createElement:el,scrollingElement:{scrollTop:120}},sessionStorage:{getItem:k=>store.get(k)??null},setInterval:f=>{ticks.push(f);return{}},persistentShareWindow:share,presentationView:view};
  vm.createContext(ctx);vm.runInContext(block,ctx);
  return{window,body,store,tick:()=>ticks.forEach(f=>f()),note:()=>kids.find(k=>k.id==='cpMirrorNote'),css:()=>kids.find(k=>k.id==='cpMirrorReserve')?.textContent||'',changes:()=>changes};
}

test('a signed-in boy has the line at once, with nobody looking, and it stays the same',()=>{
  const p=page();
  assert.equal(p.note().textContent,'Your teacher or principal may view your SOLS Tools screen.');
  assert.equal(p.note().className,'rr-block ftt-mirror-hide','left out of the picture, and no dark bar in its place on the teacher\'s side');
  assert.equal(p.note().attrs.role,'note','not read out again and again');
  const first=p.note(),before=p.changes();
  for(let i=0;i<5;i++){p.tick();p.window.ClassPointerScreenNotice.show()}
  assert.equal(p.note(),first);assert.equal(p.changes(),before,'nothing on the page changes afterwards');
});
test('it follows the sign-in only: signed out has no line, signing in on the same page brings it, and he stays where he was',()=>{
  const p=page({signedIn:false});assert.equal(p.note(),undefined);assert.equal(p.css(),'');
  p.store.set('b3Games_studentId','boy1');p.tick();assert.ok(p.note());assert.equal(p.body.scrollTop,120);
  p.window.scrollTo(0,0);assert.deepEqual(p.body.moved,[[0,0]],'a page that scrolls the window scrolls its content');
  p.store.clear();p.tick();assert.equal(p.note(),undefined);assert.equal(p.css(),'');p.window.scrollTo(0,0);assert.equal(p.window.own,true);
});
test('not on the sharing window, the class view or inside a frame',()=>{
  for(const o of [{share:true},{view:true},{framed:true}])assert.equal(page(o).note(),undefined);
});
test('it has its own strip, not in print, and Class Pointer\'s full-window layers end above it',()=>{
  const css=page().css();
  assert.match(css,/@media screen\{[^@]*body\{height:calc\(100% - 26px\)!important;min-height:0!important/);
  assert.match(css,/@media print\{#cpMirrorNote\{display:none!important\}\}/);
  for(const id of ['fttEmbeddedPointerStage','fttPresentOverlay','cpIaView','fttTeacherLessonOverlay'])assert.ok(css.includes('#'+id));
  assert.match(read('student-present.js'),/RESERVE_H=26;/,'the same height as "You are showing the class", so that does not move the page either');
  assert.match(read('student-present.js'),/:not\(#fttPresentOverlay\):not\(#cpMirrorNote\)/);
});
test('starting, stopping or enlarging the picture cannot add, remove or move the line',()=>{
  assert.doesNotMatch(mirror,/createElement\('div'\)[^\n]*cpMirrorNote|cpMirrorReserve|showNote|height:calc/);
  assert.doesNotMatch(block,/mirror-ctl|liveMirror|level/);
  assert.match(mirror,/if\(next==='off'\)\{off\(\);return\}\r?\n\s+ensureNotice\(\);/);
});
