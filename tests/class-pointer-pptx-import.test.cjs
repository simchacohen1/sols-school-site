'use strict';
// Class Pointer "Import slides": a PowerPoint (.pptx) deck becomes whiteboard pages whose text boxes, pictures and shapes are
// separate pieces. The reading of the file (pptx-import-core.js) runs here in node with a fictional Hebrew deck; the wiring
// into the Insert panel, the whiteboard and the Send to students step is checked in the sources.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const dir=path.join(__dirname,'../class-pointer-prototype');
const Pptx=require(path.join(dir,'pptx-import-core.js'));
const {makeSamplePptx,zip}=require('./helpers/make-sample-pptx.cjs');
const read=f=>fs.readFileSync(path.join(dir,f),'utf8');
const inflate=async bytes=>new Uint8Array(zlib.inflateRawSync(bytes));
const parse=buf=>Pptx.parsePptx(new Uint8Array(buf),{inflate});
const near=(a,b,eps=.002)=>assert.ok(Math.abs(a-b)<eps,a+' is not near '+b);

test('every slide is read, in order, with Hebrew kept as written and marked right to left',async()=>{
  const deck=await parse(makeSamplePptx());
  assert.equal(deck.slides.length,2);
  assert.equal(deck.slidePt,960);
  const title=deck.slides[0].items[0];
  assert.equal(title.kind,'text');
  assert.equal(title.paragraphs[0].runs[0].t,'פרשת בראשית');
  assert.equal(title.paragraphs[0].rtl,true);
  const words=deck.slides[0].items[1];
  assert.equal(words.paragraphs[0].align,'r');
  assert.equal(words.paragraphs[0].runs.map(r=>r.t).join(''),'בראשית ברא אלקים את השמים ואת הארץ');
  assert.equal(words.paragraphs[1].rtl,false,'the English line stays left to right');
});

test('a placeholder takes its place and look from the layout and the master',async()=>{
  const deck=await parse(makeSamplePptx());
  const title=deck.slides[0].items[0];
  // The layout puts the title at 60,30 and 840 x 90 points on a 960 x 540 slide.
  near(title.x,60/960);near(title.y,30/540);near(title.w,840/960);near(title.h,90/540);
  assert.equal(title.paragraphs[0].runs[0].size,44,'size from the master title style');
  assert.equal(title.paragraphs[0].runs[0].bold,true);
  assert.equal(title.paragraphs[0].align,'ctr');
  const body=deck.slides[1].items[1];
  assert.equal(body.paragraphs[0].runs[0].t,'• ','body text gets the master bullet');
  near(body.paragraphs[0].runs[1].size,28.8,.05);   // 32 pt with the 90% fit-to-box scale
});

test('text boxes keep their place, size, colors and bold',async()=>{
  const deck=await parse(makeSamplePptx());
  const box=deck.slides[0].items[1];
  near(box.x,500/960);near(box.y,150/540);near(box.w,400/960);near(box.h,150/540);
  const runs=box.paragraphs[0].runs;
  assert.deepEqual(runs.map(r=>r.size),[28,28,28]);
  assert.equal(runs[1].color,'#c00000');assert.equal(runs[1].bold,true);assert.equal(runs[0].bold,false);
  assert.equal(runs[0].color,'#000000','default text color is the theme text color');
});

test('shapes keep theme colors, kind and group placement; shape text is its own piece',async()=>{
  const deck=await parse(makeSamplePptx());
  const items=deck.slides[0].items;
  const shapes=items.filter(i=>i.kind==='shape');
  assert.deepEqual(shapes.map(s=>s.shape),['rect','ellipse','triangle']);
  assert.equal(shapes[0].fill,'#1d4ed8','accent1 comes from the theme');
  assert.equal(shapes[1].fill,'#2e7d32');
  // The triangle sits inside a group that is drawn twice as big: child 0,0 100x50 -> 500,330 200x100 points.
  near(shapes[2].x,500/960);near(shapes[2].y,330/540);near(shapes[2].w,200/960);near(shapes[2].h,100/540);
  const label=items.find(i=>i.kind==='text'&&i.paragraphs[0].runs[0].t==='תיבה כחולה');
  assert.ok(label,'the words inside the blue box are a separate text piece');
  assert.equal(label.anchor,'ctr');assert.equal(label.paragraphs[0].runs[0].color,'#ffffff');
  // Pieces are listed back to front: the blue box is below its words.
  assert.ok(items.indexOf(shapes[0])<items.indexOf(label));
});

test('pictures come with their bytes, and a colored slide background is kept',async()=>{
  const deck=await parse(makeSamplePptx());
  const pic=deck.slides[0].items.find(i=>i.kind==='picture');
  assert.equal(pic.mime,'image/png');
  assert.deepEqual(Array.from(pic.bytes.slice(0,4)),[137,80,78,71]);
  near(pic.x,60/960);near(pic.w,192/960);near(pic.h,108/540);
  assert.equal(deck.slides[0].bg,'#fff8e1');
  assert.equal(deck.slides[1].bg,null);
});

test('table cells become text pieces in the right cells',async()=>{
  const deck=await parse(makeSamplePptx());
  const cells=deck.slides[1].items.filter(i=>i.kind==='text').slice(2);
  assert.deepEqual(cells.map(c=>c.paragraphs[0].runs[0].t),['א','ב','ג','ד']);
  near(cells[1].x-cells[0].x,200/960);near(cells[2].y-cells[0].y,40/540);
});

test('the XML reader handles entities, CDATA and quotes; the zip reader refuses what is not a deck',async()=>{
  const doc=Pptx.parseXml('<?xml version="1.0"?><a:r x="1 &gt; 0"><a:t>A &amp; B &#x5D0;<![CDATA[<c>]]></a:t><!-- skip --></a:r>');
  assert.equal(doc.a.x,'1 > 0');assert.equal(doc.c[0].text,'A & B א<c>');
  await assert.rejects(()=>parse(Buffer.from('this is not a zip file at all, only some words '.repeat(5))),e=>e.friendly===true);
  const notDeck=zip([['hello.txt','hi']]);
  await assert.rejects(()=>parse(notDeck),e=>e.friendly===true&&/PowerPoint/.test(e.message));
  // A part whose name climbs out of the folder is ignored.
  const evil=Pptx.readZip(new Uint8Array(zip([['../evil.xml','x'],['ok.xml','y']])),inflate);
  assert.equal(evil.has('../evil.xml'),false);assert.equal(evil.has('ok.xml'),true);
});

test('a Google Slides link gives the .pptx download address, and only for docs.google.com presentations',()=>{
  const id='1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  assert.equal(Pptx.googleSlidesId('https://docs.google.com/presentation/d/'+id+'/edit#slide=id.p'),id);
  assert.equal(Pptx.googleExportUrl(id),'https://docs.google.com/presentation/d/'+id+'/export/pptx');
  for(const bad of ['','not a link','https://evil.example/presentation/d/'+id,'http://docs.google.com/presentation/d/'+id,'https://docs.google.com/document/d/'+id,'https://docs.google.com/presentation/d/short/edit'])assert.equal(Pptx.googleSlidesId(bad),'',bad);
  assert.equal(Pptx.googleExportUrl(''),'');
});

test('Import slides is in the teacher Insert panel and loads before the toolbar code',()=>{
  const html=read('classroom.html'),annotate=read('classroom-annotate.js');
  const core=html.indexOf('pptx-import-core.js'),ui=html.indexOf('slide-import.js'),tool=html.indexOf('classroom-annotate.js');
  assert.ok(core>0&&ui>core&&tool>ui);
  assert.match(annotate,/label:'Import slides'[^\n]*ClassPointerSlideImport/);
  assert.match(annotate,/function insertItems\(\)/);
});

test('the importer only uses the board through the pieces API and keeps pieces inside the board',()=>{
  const ui=read('slide-import.js'),pdf=read('pdf-mode.js');
  assert.match(pdf,/importInfo,addImportedPages,flowText/);
  assert.match(pdf,/async function addImportedPages\(list\)/);
  // Every imported mark is checked by the same function that checks pasted and sent marks.
  assert.match(pdf,/addImportedPages[\s\S]*C\.cleanStroke\(value\)/);
  assert.match(ui,/PICTURE_CHARS=148000/,'pictures stay under the size students can move (150000)');
  assert.match(ui,/dialog\.close|Escape/);
});

test('sending to students merges a block of lines into one piece at the teacher\'s size',()=>{
  const src=read('student-boards.js');
  const start=src.indexOf('const TEACHER_TEXT_SCALE'),end=src.indexOf('async function sendPieces');
  assert.ok(start>0&&end>start);
  const mergeTextBlocks=new Function(src.slice(start,end)+';return mergeTextBlocks;')();
  const line=(text,y,extra={})=>({tool:'text',owner:'teacher',color:'#1d4ed8',size:.01,block:'b1',text,points:[{x:.8,y},{x:.5,y:y+.03}],...extra});
  const out=mergeTextBlocks([line('שורה ראשונה',.2),line('ממשיכה',.25,{soft:true}),line('שורה שנייה',.3),{tool:'rectangle',owner:'teacher',points:[{x:.1,y:.1},{x:.2,y:.2}]}]);
  assert.equal(out.length,2);
  assert.equal(out[0].text,'שורה ראשונה ממשיכה\nשורה שנייה','soft lines join with a space, hard lines stay lines');
  assert.equal(out[0].size,.024,'0.01 x 2.4: students draw words at the size the teacher sees');
  // Hebrew lines line up on the right, so the box grows on the left (students measure words a little wider than the teacher).
  assert.ok(Math.abs(out[0].points[0].x-(.5-.3*.16))<1e-9);assert.equal(out[0].points[1].x,.8);
  assert.equal(out[1].tool,'rectangle');
  // A long block continues in a second piece; nothing is cut off.
  const long=mergeTextBlocks(Array.from({length:12},(_,i)=>line('מילה '+i,.1+i*.02)));
  assert.equal(long.length,2);assert.equal(long.map(p=>p.text.split('\n').length).reduce((a,b)=>a+b),12);
  // Words that did not come from the teacher's board are left as they are.
  const plain={tool:'text',color:'#1f2937',size:.05,text:'hello',points:[{x:.1,y:.4},{x:.9,y:.4}]};
  assert.deepEqual(mergeTextBlocks([plain]),[plain]);
});
