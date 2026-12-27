'use strict';
// Student Screens, 27 Dec 2026: on weak Wi-Fi a boy who opened a big page (Halacha, 660 KB) showed "Reconnecting" and an old picture for ever.
// His "I am here" waited behind the picture, his page took the connection for dead, dropped it and started the same picture again.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const read=f=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',f),'utf8').replace(/\r\n/g,'\n');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const el=()=>({nodeType:1,style:{},children:[],setAttribute(){},appendChild(c){this.children.push(c);return c},append(){},remove(){},closest:()=>null,clientWidth:200,clientHeight:112});
function boy(){
  const recs=[],body=el(),window={rrweb:{record:o=>{recs.push(o);return()=>{}}},addEventListener(){}};
  window.rrweb.record.takeFullSnapshot=()=>recs.push('full');
  const document={currentScript:{src:'https://sols.tools/x.js'},body,head:body,documentElement:body,createElement:el,hidden:false,querySelectorAll:()=>[],addEventListener(){},removeEventListener(){}};
  const ctx={window,document,URL,JSON,Blob,Response,CompressionStream,setTimeout,clearTimeout,setInterval,clearInterval,Promise,Uint8Array};
  vm.createContext(ctx);vm.runInContext(read('live-mirror-student.js'),ctx);return{api:window.ClassPointerLiveMirrorStudent,recs,window,ctx};
}
function teacher(){
  const window={},ctx={window,document:{createElement:el,head:el(),dispatchEvent(){}},URL,JSON,Date,Map,Uint8Array,ArrayBuffer,Number,Array,Promise,setTimeout,clearTimeout};
  vm.createContext(ctx);vm.runInContext(read('live-mirror-teacher.js'),ctx);return window.ClassPointerLiveMirror;
}
const page=()=>({type:2,timestamp:2,data:{node:{type:0,childNodes:[],x:crypto.randomBytes(300000).toString('base64')}}});

test('a big picture never keeps his heartbeat waiting, and arrives whole',async()=>{
  const b=boy(),T=teacher(),m={id:'a',studentId:'a'};
  // A line of 400 KB a second: what is sent waits in `queue`, like the browser's own bufferedAmount.
  const queue=[],arrived=[];let waiting=0,worst=0;
  const send=x=>{const n=x.d?x.d.length:50;queue.push([x,n]);waiting+=n;worst=Math.max(worst,waiting)};
  const line=setInterval(()=>{let room=4000;while(queue.length&&room>0){const q=queue[0],k=Math.min(room,q[1]);q[1]-=k;room-=k;waiting-=k;if(!q[1])arrived.push(queue.shift()[0])}},10);
  try{
    await b.api.ask('light',send,max=>waiting<=max,false,{parts:true,line:'c1'});
    const ev=page();b.recs[0].emit(ev);
    let whole=null,looked=0;
    for(const end=Date.now()+15000;Date.now()<end&&!whole;){await sleep(10);while(arrived.length){const p=arrived.shift();if(p.d.buffer)p.d=p.d.buffer.slice(p.d.byteOffset,p.d.byteOffset+p.d.byteLength);   // PeerJS hands bytes over as an ArrayBuffer
      assert.equal(p.type,'mirror-part');whole=T.join(m,p)||whole;if(m.mirrorIn)looked=Math.max(looked,m.mirrorIn.got/m.mirrorIn.n)}}
    assert.ok(whole,'the picture arrived');assert.ok(worst<=40000,'at most a little is ever ahead of his heartbeat: '+worst);
    assert.ok(looked>.5,'the tile can say how far it is');assert.equal(m.mirrorIn,null);
    const text=await new Response(new Blob([whole.d]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    assert.equal(JSON.parse(text)[0].data.node.x,ev.data.node.x,'exactly the same picture');
  }finally{clearInterval(line);b.api.off()}
});
test('a teacher page from before this still gets one whole message',async()=>{
  const b=boy(),sent=[];await b.api.ask('light',x=>sent.push(x),()=>true,false);b.recs[0].emit(page());await sleep(400);b.api.off();
  assert.deepEqual(sent.map(x=>x.type),['mirror-data']);
});
test('a new connection drops the rest of the old picture',async()=>{
  const b=boy(),sent=[];let open=false;await b.api.ask('light',x=>sent.push(x),()=>open||sent.length<3,false,{parts:true,line:'c1'});b.recs[0].emit(page());await sleep(300);
  const n=sent.length;b.api.off();open=true;await sleep(100);assert.equal(sent.length,n);
});
test('parts that do not fit together, or are too many, are thrown away',()=>{
  const T=teacher(),m={id:'a'},p=(i,x)=>({type:'mirror-part',id:1,i,n:3,c:0,d:'ab',...x});
  assert.equal(T.join(m,p(0)),null);assert.equal(T.join(m,p(2)),null);assert.equal(m.mirrorIn,null,'one is missing');
  assert.equal(T.join(m,p(0,{n:99999})),null);assert.equal(T.join(m,p(0,{d:'x'.repeat(20000)})),null);assert.equal(T.join(m,p(0,{d:{length:3}})),null);
  T.join(m,p(0));T.join(m,p(1));assert.equal(T.join(m,p(2)).d,'ababab');
});
test('a tile never passes an old picture off as live',()=>{
  const env={window:{},isBlocked:()=>false,excluded:()=>false,streamOf:()=>null,STALE_PING_MS:12000,from:'p'};env.window.ClassPointerLiveMirror={pictureFrom:()=>env.from};
  const age=new Function('env','with(env){'+cut(read('student-boards.js'),'  const agoText=','  function showAges()')+';return pictureAge}')(env);
  const now=1e12,m={id:'p',lastPing:now,tabVisible:true},t=()=>({goodAt:now-7000,heldAt:0});
  assert.equal(age(t(),m,now),'');assert.equal(age(t(),{...m,lastPing:now-7000},now),'','a normal gap between two heartbeats');
  assert.equal(age(t(),{...m,lastPing:now-9000},now),'⏳ 9 sec behind');
  const coming={n:10,got:4,since:now-6000,at:now-500};
  assert.equal(age(t(),{...m,mirrorIn:coming},now),'⏳ 6 sec behind','a new whole picture of the same page is on its way');
  assert.equal(age(t(),{...m,recOff:now-8000},now),'🕒 Old picture · 5 sec ago','his page stopped sending');
  env.from='before';assert.equal(age(t(),{...m,mirrorIn:coming},now),'📥 New screen coming · 40% · 5 sec ago');
  env.from='';assert.equal(age(t(),{...m,mirrorIn:coming},now),'📥 New screen coming · 40%');
});
test('wiring: the parts are put together before anyone else gets them, and only when both pages can',()=>{
  const c=read('classroom.js'),a=read('activity-share.js');
  assert.match(c,/type:'present',mirrorParts:!!window\.ClassPointerLiveMirror\?\.join/);
  assert.ok(c.indexOf("message.type==='mirror-part'")<c.indexOf('window.ClassPointerTeacherTabs?.fromStudent(member,message)'));
  assert.match(c,/if\(message\.type==='mirror-part'\)\{if\(!member\?\.presence\|\|presence\.get\(member\.id\)!==member\)return;/,'only a boy who was let in');
  assert.match(a,/mirrorParts=message\.mirrorParts===true/);
  assert.match(read('teacher-tabs.js'),/mirrorIn:row\.mirrorIn/,'the second teacher tab says it too');
});
test('a big part of the page that is switched off is left out, and a newer whole picture replaces one still on its way',async()=>{
  const b=boy(),sent=[];let room=true;const w=b.window,shown={};
  // Elements stand in for the recorder's own list: id -> element, with its display.
  w.rrweb.record.mirror={getNode:id=>({nodeType:1,isConnected:true,id})};b.ctx.getComputedStyle=e=>({display:shown[e.id]===false?'none':'block'});
  await b.api.ask('light',x=>sent.push(x),()=>room,false,{parts:true,line:'c1'});
  const el=(id,tagName,childNodes,attributes={})=>({type:2,id,tagName,attributes,childNodes}),text=(id,textContent)=>({type:3,id,textContent});
  const page=big=>({type:2,timestamp:2,data:{node:{type:0,id:1,childNodes:[el(2,'html',[el(3,'body',[el(4,'p',[text(5,'on show')]),el(6,'div',[el(7,'p',[text(8,big)]),el(9,'style',[text(10,'.x{}')])]),el(11,'div',[text(12,'little')])])])]}}});
  const read1=async m=>JSON.parse(m.c?await new Response(new Blob([m.d]).stream().pipeThrough(new DecompressionStream('gzip'))).text():m.d);
  shown[6]=false;shown[11]=false;b.recs[0].emit(page('y'.repeat(50000)));await sleep(300);
  let json=JSON.stringify(await read1(sent.at(-1)));
  assert.ok(!json.includes('yyyy')&&json.includes('.x{}')&&json.includes('on show')&&json.includes('little'),'only the big hidden part is empty, and its style stays');
  const n=sent.length;b.recs[0].emit({type:3,timestamp:3,data:{source:0,adds:[],removes:[],attributes:[],texts:[{id:8,value:'z'}]}});await sleep(700);
  assert.equal(sent.length,n,'a change inside it is not sent');
  shown[6]=true;b.recs[0].emit({type:3,timestamp:4,data:{source:0,adds:[],removes:[],texts:[],attributes:[{id:6,attributes:{class:'on'}}]}});await sleep(700);
  assert.ok(b.recs.includes('full'),'switched on: a whole new picture is taken');
  // A big picture is on its way and a newer one is taken: the old one stops.
  b.api.off();b.recs.length=0;sent.length=0;room=()=>sent.length<3;const ok=()=>typeof room==='function'?room():room;
  await b.api.ask('light',x=>sent.push(x),ok,false,{parts:true,line:'c2'});
  const noise=()=>crypto.randomBytes(200000).toString('base64');b.recs[0].emit(page(noise()));await sleep(400);const first=sent[0].id,got=sent.length;
  b.recs[0].emit(page(noise()));room=true;await sleep(700);b.api.off();
  assert.equal(sent.filter(x=>x.id===first).length,got,'the old picture was dropped');const last=sent.filter(x=>x.id!==first);assert.equal(last.length,last[0].n,'the newer one came whole');
});
