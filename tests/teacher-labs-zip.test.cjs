'use strict';
// Teacher Labs: a tool uploaded as a ZIP (labs/zip.js), opened only in the browser and joined by labs/bundle.js.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const Zip=require('../labs/zip.js');
const {bundle}=require('../labs/bundle.js');
const {makeZip}=require('./helpers/make-zip.cjs');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const PAGE={name:'index.html',data:'<!doctype html><title>T</title><p>hi</p>'};
const PNG=Buffer.from([0x89,0x50,0x4E,0x47,1,2,3]);
const refused=(entries,re,opts,limits)=>assert.rejects(Zip.open(makeZip(entries,opts),limits),e=>e.zip===true&&re.test(e.message)||assert.fail(e.stack));

test('a normal ZIP gives the joiner the same files as choosing them one by one',async()=>{
  const z=await Zip.open(makeZip([
    {name:'mytool/',data:'',store:true},
    {name:'mytool/index.html',data:'<!doctype html><link rel="stylesheet" href="style.css"><img src="img/cat.png"><script src="sols-lab.js"></script><script src="game.js"></script>'},
    {name:'mytool/style.css',data:'body{background:url(img/cat.png)}'},
    {name:'mytool/game.js',data:'var s="שלום";'},
    {name:'mytool/img/cat.png',data:PNG,store:true},
    {name:'mytool/README.md',data:'how to'},
    {name:'__MACOSX/mytool/._index.html',data:'x'},{name:'mytool/.DS_Store',data:'x'}
  ],{comment:'made by a teacher'}));
  assert.equal(z.main,'mytool/index.html');
  assert.deepEqual(z.skipped,['mytool/README.md']);
  const data='data:image/png;base64,'+PNG.toString('base64');
  const same=bundle([
    {name:'mytool/index.html',text:z.files[0].text},{name:'mytool/style.css',text:'body{background:url(img/cat.png)}'},
    {name:'mytool/game.js',text:'var s="שלום";'},{name:'mytool/img/cat.png',dataUrl:data}],{helper:'HELPER'});
  const r=bundle(z.files,{helper:'HELPER',main:z.main});
  assert.equal(r.html,same.html);assert.match(r.html,/שלום/);assert.match(r.html,/HELPER/);assert.ok(r.html.includes(data));
  assert.deepEqual(r.missing,[]);assert.deepEqual(r.outside,[]);
});

test('Windows folder marks (\\) are read as folders, and then checked like any other',async()=>{
  assert.equal((await Zip.open(makeZip([{...PAGE,name:'tool\\index.html'}]))).main,'tool/index.html');
  await refused([{...PAGE,name:'..\\index.html'}],/outside its folder/);
});

test('unsafe names are refused',async()=>{
  for(const name of ['../a.js','x/../../a.js','x/./a.js','x//a.js'])await refused([PAGE,{name,data:'1'}],/outside its folder/);
  for(const name of ['/etc/a.js','\\\\server\\a.js','C:/a.js','C:\\a.js','a.js:evil.js'])await refused([PAGE,{name,data:'1'}],/full computer path/);
  for(const name of ['a\u0000.js','a\u202Egnp.js','a\u200B.js'])await refused([PAGE,{name,data:'1'}],/hidden characters/);
  await refused([PAGE,{name:Buffer.from([0x81,0xff,0x2e,0x6a,0x73]),data:'1'}],/cannot be read/);
  await refused([PAGE,{name:'a'.repeat(300)+'.js',data:'1'}],/too long/);
  await refused([PAGE,{name:'d/'.repeat(12)+'a.js',data:'1'}],/too many folders/);
  // also when the entry would have been skipped anyway
  await refused([PAGE,{name:'__MACOSX/../../a',data:'1'}],/outside its folder/);
});

test('double and unclear names are refused',async()=>{
  await refused([PAGE,PAGE],/same file name twice/);
  await refused([PAGE,{...PAGE,name:'INDEX.html'}],/same file name twice/);
  await refused([PAGE,{name:'a\\b.js',data:'1'},{name:'a/b.js',data:'2'}],/same file name twice/);
  await refused([PAGE,{name:'\u00e9.js',data:'1'},{name:'e\u0301.js',data:'2'}],/same file name twice/);
  await refused([PAGE,{name:'a.js',data:'1'},{name:'a.js/b.js',data:'2'}],/a file and a folder/);
});

test('the main page is never a guess',async()=>{
  const p=(...n)=>Zip.open(makeZip(n.map(name=>({name,data:'<p>1</p>'}))));
  assert.equal((await p('b.html')).main,'b.html');
  assert.equal((await p('b.html','index.html','sub/index.html')).main,'index.html');
  assert.equal((await p('t/help.html','t/index.html')).main,'t/index.html');
  await assert.rejects(p('a.html','b.html'),/more than one/);
  await assert.rejects(p('a/index.html','b/index.html'),/more than one/);
  await refused([{name:'a.js',data:'1'}],/no \.html page/);
  await refused([{name:'README.md',data:'1'}],/no tool files/);
});

test('programs, other archives, links and passwords are refused',async()=>{
  for(const name of ['run.exe','a.bat','a.ps1','a.sh','a.php','a.jar','a.wasm','inner.zip','Makefile','a.html.exe','x.constructor'])await refused([PAGE,{name,data:'1'}],/cannot use/);
  await refused([PAGE,{name:'cat.png',data:'MZ\u0000\u0000'}],/program or another ZIP/);
  await refused([PAGE,{name:'cat.png',data:makeZip([PAGE])}],/program or another ZIP/);
  await refused([PAGE,{name:'a.js',data:'/etc/passwd',attrs:0xA1FF0000}],/link/);
  await refused([PAGE,{name:'a.js',data:'1',flags:0x801}],/password/);
  await refused([PAGE,{name:'a.js',data:'1',method:12,packed:Buffer.from('1')}],/unusual/);
});

test('ZIP bombs and oversize ZIPs are refused',async()=>{
  const zeros=n=>Buffer.alloc(n);
  await refused([PAGE,{name:'a.txt',data:zeros(6*1024*1024)}],/too big: a\.txt/);
  await refused([PAGE,{name:'a.txt',data:zeros(4*1024*1024)},{name:'b.txt',data:zeros(4*1024*1024)}],/too big when opened/);
  await refused(Array.from({length:301},(_,i)=>({name:'f'+i+'.js',data:''})),/too many files/);
  await assert.rejects(Zip.open(new Uint8Array(8*1024*1024)),/too big/);
  // says 10 bytes, holds 200 MB: stopped while unpacking, far before the end
  const packed=zlib.deflateRawSync(zeros(200*1024*1024)),before=process.memoryUsage().arrayBuffers;
  const zip=makeZip([PAGE,{name:'a.txt',data:'',packed,size:10}]);
  await assert.rejects(Zip.open(zip),/lies about its size/);
  assert.ok(process.memoryUsage().arrayBuffers-before<60*1024*1024,'it was not unpacked in full');
  // two list lines for the same bytes
  await refused([PAGE,{name:'a.js',data:'1'},{name:'b.js',data:'1',at:1,local:{name:'a.js'}}],/damaged/);
});

test('a ZIP whose parts do not agree is refused',async()=>{
  await refused([PAGE,{name:'a.js',data:'1',local:{name:'b.js'}}],/damaged/);
  await refused([PAGE,{name:'a.js',data:'1',local:{size:9}}],/damaged/);
  await refused([PAGE,{name:'a.js',data:'1',crc:5}],/damaged/);
  await refused([PAGE,{name:'a.js',data:'123',size:9}],/damaged/);
  await refused([PAGE,{name:'a.js',data:'1',packed:Buffer.from([255,255,255])}],/damaged/);
  await refused([PAGE],/damaged/,{count:2});
  await refused([PAGE],/damaged/,{gap:'zzzz'});
  await refused([PAGE],/not a ZIP/,{after:'extra'});
  await assert.rejects(Zip.open(Buffer.from('hello')),/not a ZIP/);
  await refused([],/empty/);
  const cut=makeZip([PAGE,{name:'a.js',data:'1'}]);
  for(let i=0;i<cut.length;i+=7)await assert.rejects(Zip.open(cut.subarray(0,i)),e=>e.zip===true);
});

test('no change of one byte makes the reader crash or return other contents',async()=>{
  const good=makeZip([PAGE,{name:'a.js',data:'var a=1;'}]);
  for(let i=0;i<good.length;i++)for(const x of [1,0x80,0xff]){
    const b=Buffer.from(good);b[i]^=x;
    try{const z=await Zip.open(b);for(const f of z.files)assert.ok([PAGE.data,'var a=1;'].includes(f.text))}catch(e){assert.equal(e.zip,true,'byte '+i+': '+e.stack)}
  }
});

test('one picture used many times cannot grow the page without limit (only when a limit is given)',()=>{
  const files=[{name:'index.html',text:'<img src="a.png">'.repeat(500)},{name:'a.png',dataUrl:'data:image/png;base64,'+'A'.repeat(10000)}];
  assert.throws(()=>bundle(files,{maxChars:1024*1024}),/too big/);
  assert.ok(bundle(files,{}).html.length>4e6,'separate files work as before');
});

test('the upload page: ZIP goes through zip.js, one ZIP alone, and nothing about the ZIP is sent to the server',()=>{
  const page=read('labs/manage.html');
  assert.match(page,/<script src="zip\.js\?v=/);
  assert.match(page,/accept="\.zip,\.html/);
  assert.match(page,/Choose the ZIP by itself/);
  assert.match(page,/action: 'upload', name: name, icon: icon, classIds: classIds, html: state\.bundled\.html/);
  assert.ok(!/fetch\(|XMLHttpRequest|eval\(|localStorage/.test(read('labs/zip.js')));
});
