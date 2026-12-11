'use strict';
// Teacher Labs browser-side helpers: the file joiner (labs/bundle.js), the page's answer to the tool helper (labs/bridge.js)
// and the helper itself (labs/sols-lab.js).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {bundle}=require('../labs/bundle.js');
const bridge=require('../labs/bridge.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const HELPER=read('labs/sols-lab.js');

test('bundle joins scripts, styles, pictures and the SOLS helper into one page',()=>{
  const r=bundle([
    {name:'mytool/index.html',text:'<!doctype html><html><head><link rel="stylesheet" href="style.css"><script src="sols-lab.js"></script></head><body><img src="img/cat.png"><script src="./game.js"></script><script>new Audio("ding.mp3")</script></body></html>'},
    {name:'mytool/style.css',text:'body{background:url(img/cat.png)}'},
    {name:'mytool/game.js',text:'var s="</script>";var p="img/cat.png";'},
    {name:'mytool/img/cat.png',dataUrl:'data:image/png;base64,AAAA'},
    {name:'mytool/ding.mp3',dataUrl:'data:audio/mpeg;base64,BBBB'}
  ],{helper:HELPER});
  assert.equal(r.main,'mytool/index.html');
  assert.ok(!/src="(\.\/)?game\.js"/.test(r.html));
  assert.ok(!/href="style\.css"/.test(r.html));
  assert.match(r.html,/<style>body\{background:url\("data:image\/png;base64,AAAA"\)\}/);
  assert.match(r.html,/<img src="data:image\/png;base64,AAAA">/);
  assert.match(r.html,/var p="data:image\/png;base64,AAAA"/);
  assert.match(r.html,/new Audio\("data:audio\/mpeg;base64,BBBB"\)/);
  assert.match(r.html,/<script data-sols-lab="1">/);
  assert.match(r.html,/window\.SolsLab = \{/);
  assert.match(r.html,/<\\\/script>/,'a closing script tag inside a script is made safe');
  assert.deepEqual(r.missing,[]);assert.deepEqual(r.outside,[]);
});

test('bundle reports missing files and outside addresses, and picks the main page',()=>{
  const r=bundle([{name:'a.html',text:'<script src="lib.js"></script><script src="https://cdn.example.com/x.js"></script><img src="nope.png">'}],{helper:HELPER});
  assert.deepEqual(r.missing.sort(),['lib.js','nope.png']);
  assert.deepEqual(r.outside,['https://cdn.example.com/x.js']);
  assert.throws(()=>bundle([{name:'x.js',text:'1'}]),/\.html page/);
  assert.throws(()=>bundle([{name:'a.html',text:'1'},{name:'b.html',text:'2'}]),/index\.html/);
  assert.equal(bundle([{name:'a.html',text:'1'},{name:'index.html',text:'2'}]).html,'2');
});

function fakeWindows(){
  const listeners=[];const sent=[];
  const toolWin={postMessage:(m)=>sent.push(m)};
  const win={addEventListener:(t,f)=>listeners.push(f),removeEventListener:(t,f)=>{const i=listeners.indexOf(f);if(i>=0)listeners.splice(i,1)}};
  const fire=(data,source=toolWin)=>listeners.forEach(f=>f({source,data}));
  return{win,frame:{contentWindow:toolWin},sent,fire};
}
const tick=()=>new Promise(r=>setTimeout(r,5));

test('bridge answers only its own frame, checks keys and sizes, and limits saves',async()=>{
  const w=fakeWindows();const saved={};let t=0;const paused=[];let serverSays=true;
  bridge.attach({frame:w.frame,win:w.win,now:()=>t,ops:{paused:r=>paused.push(r),me:()=>({role:'student',firstName:'Moshe'}),save:(k,j)=>{if(serverSays===false)return false;saved[k]=j},load:k=>saved[k]||null,classList:()=>{throw new Error('Only for teachers.')},allWork:()=>Promise.reject(new Error('Only for teachers.'))}});
  w.fire({solsLab:1,id:1,op:'me'},{postMessage(){}});await tick();
  assert.equal(w.sent.length,0,'a message from another window is ignored');
  w.fire({solsLab:1,id:2,op:'me'});await tick();
  assert.deepEqual(w.sent.pop(),{solsLab:1,id:2,ok:true,result:{role:'student',firstName:'Moshe'}});
  w.fire({solsLab:1,id:3,op:'save',args:{key:'score',value:{n:5}}});await tick();
  assert.equal(saved.score,'{"n":5}');assert.equal(w.sent.pop().ok,true);
  w.fire({solsLab:1,id:4,op:'load',args:{key:'score'}});await tick();
  assert.deepEqual(w.sent.pop().result,{n:5});
  w.fire({solsLab:1,id:5,op:'save',args:{key:'bad key!',value:1}});await tick();
  assert.match(w.sent.pop().error,/key/);
  // over 100 KB: answered false (not an error, so the tool keeps running) and the page shows "Saving paused"
  t+=5000;w.fire({solsLab:1,id:6,op:'save',args:{key:'big',value:'x'.repeat(110*1024)}});await tick();
  assert.deepEqual(w.sent.pop(),{solsLab:1,id:6,ok:true,result:false});assert.deepEqual(paused,['size']);assert.equal(saved.big,undefined);
  w.fire({solsLab:1,id:7,op:'deleteEverything'});await tick();
  assert.match(w.sent.pop().error,/Unknown/);
  w.fire({solsLab:1,id:8,op:'classList'});await tick();
  assert.match(w.sent.pop().error,/teachers/);
  // a flood: only the first save in 2 seconds goes to the server, the rest answer false
  t+=5000;w.sent.length=0;
  for(let i=0;i<40;i++)w.fire({solsLab:1,id:100+i,op:'save',args:{key:'k',value:i}});await tick();
  assert.equal(w.sent.filter(m=>m.result===true).length,1,'one save reaches the server');
  assert.equal(w.sent.filter(m=>m.ok===true&&m.result===false).length,39,'the rest are paused, none is an error');
  assert.equal(saved.k,'0');
  t+=2000;w.fire({solsLab:1,id:999,op:'save',args:{key:'k',value:1}});await tick();
  assert.equal(w.sent.pop().result,true,'allowed again after 2 seconds');
  // the server pauses it (its own limits): false too
  t+=2000;serverSays=false;w.fire({solsLab:1,id:1000,op:'save',args:{key:'k',value:2}});await tick();
  assert.deepEqual(w.sent.pop(),{solsLab:1,id:1000,ok:true,result:false});
});

test('the helper talks to its parent page, and works on its own with pretend data',async()=>{
  // in a frame: requests go to the parent and answers come back
  const posted=[];const handlers=[];
  const parent={postMessage:(m)=>{posted.push(m);setTimeout(()=>handlers.forEach(h=>h({source:parent,data:{solsLab:1,id:m.id,ok:true,result:m.op==='me'?{role:'teacher'}:null}})),1)}};
  const win={addEventListener:(t,h)=>handlers.push(h)};win.parent=parent;
  vm.runInNewContext(HELPER,{window:win,setTimeout,clearTimeout,Promise});
  assert.equal(win.SolsLab.inSols,true);
  assert.equal(JSON.stringify(await win.SolsLab.me()),'{"role":"teacher"}');
  await assert.rejects(win.SolsLab.save('bad key',1),/key/);
  // alone: pretend data, saved in this browser
  const ls={};const alone={addEventListener(){}};alone.parent=alone;
  vm.runInNewContext(HELPER,{window:alone,localStorage:{getItem:k=>ls[k]||null,setItem:(k,v)=>{ls[k]=v}},setTimeout,clearTimeout,Promise});
  assert.equal((await alone.SolsLab.me()).test,true);
  await alone.SolsLab.save('a',{x:1});
  assert.equal(JSON.stringify(await alone.SolsLab.load('a')),'{"x":1}');
});

test('the top bar count ("N open" / "All closed") counts open lab tools, and a closed one is not open', () => {
  const policy = require('../arcade-open-policy.js');
  const status = require('../boys-panel-status.js');
  const now = Date.now();
  const lab = 'lab-abcdefgh12345678', other = 'lab-zzzzzzzz99999999';
  const base = status.summarize(policy, {}, now);
  assert.equal(base.text, 'All closed');
  const one = status.summarize(policy, { itemAccess: { openUntil: { [lab]: now + 600000 } } }, now);
  assert.equal(one.open, 1); assert.equal(one.text, '1 open'); assert.equal(one.total, base.total + 1);
  const closed = status.summarize(policy, { itemAccess: { closedUntil: { [other]: now + 600000 }, openUntil: { [lab]: now - 1 } } }, now);
  assert.equal(closed.text, 'All closed');
  assert.equal(closed.total, base.total + 2);
});

test('My lab tool cards: the name and class line get the full card width, the buttons go on their own row', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'labs', 'style.css'), 'utf8');
  assert.match(css, /\.tool>\.grow\{flex:1 1 calc\(100% - 50px\);min-width:0/);
  assert.match(css, /\.tool\{display:flex;[^}]*flex-wrap:wrap/);
});
