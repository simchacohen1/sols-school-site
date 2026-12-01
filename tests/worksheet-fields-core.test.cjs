'use strict';
// Fill-in worksheets: the boxes kept inside a PDF, the checks on boxes and answers, and the picture of an answered page.
const test=require('node:test');
const assert=require('node:assert/strict');
const F=require('../class-pointer-prototype/worksheet-fields-core.js');

// A tiny but real one-page PDF (offsets computed, so a strict reader accepts it).
function tinyPdf(pages=1){
  const objs=[];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  const kids=[];for(let i=0;i<pages;i++)kids.push((3+i)+' 0 R');
  objs.push('<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+pages+' >>');
  for(let i=0;i<pages;i++)objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >>');
  let out='%PDF-1.4\n';const offsets=[];
  objs.forEach((body,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+body+'\nendobj\n'});
  const xref=out.length;
  out+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return new Uint8Array(Buffer.from(out,'latin1'));
}
const f=(extra={})=>({id:'a1',page:1,type:'text',x:.1,y:.2,w:.5,h:.08,label:'Name',...extra});

test('a box is checked: kind, page, size and place are kept inside the page',()=>{
  assert.deepEqual(F.cleanField(f()),{id:'a1',page:1,type:'text',x:.1,y:.2,w:.5,h:.08,label:'Name'});
  assert.equal(F.cleanField(f({type:'script'})),null);
  assert.equal(F.cleanField(f({page:0})),null);
  assert.equal(F.cleanField(f({page:61})),null);
  assert.equal(F.cleanField(f({id:'bad id!'})),null);
  assert.equal(F.cleanField(f({x:'x'})),null);
  const big=F.cleanField(f({x:.9,y:.95,w:3,h:3}));
  assert.ok(big.w<=1&&big.h<=1&&big.x+big.w<=1.00001&&big.y+big.h<=1.00001);
  const tiny=F.cleanField(f({w:0,h:0}));
  assert.ok(tiny.w>=.03&&tiny.h>=.03);
  assert.equal(F.cleanField(f({label:'a\u0000b\n\nc'.repeat(40)})).label.length,60);
});

test('a list of boxes drops repeats and anything wrong, and stops at the limit',()=>{
  const list=F.cleanFields([f(),f(),f({id:'a2',type:'check',w:.05,h:.03}),null,'x',{}]);
  assert.deepEqual(list.map(x=>x.id),['a1','a2']);
  const many=Array.from({length:300},(_,i)=>f({id:'f'+i}));
  assert.equal(F.cleanFields(many).length,F.MAX_FIELDS);
  assert.deepEqual(F.cleanFields('nope'),[]);
});

test('boxes go into a PDF and come back out; the PDF itself is not changed',()=>{
  const pdf=tinyPdf(),fields=[f(),f({id:'c1',type:'check',x:.2,y:.4,w:.05,h:.03}),f({id:'d1',type:'draw',x:.1,y:.5,w:.6,h:.3,label:'שרטט כאן'})];
  const withBoxes=F.writeFields(pdf,fields);
  assert.ok(withBoxes.length>pdf.length);
  assert.deepEqual(F.readFields(withBoxes),F.cleanFields(fields));
  assert.deepEqual(Buffer.from(F.stripFields(withBoxes)),Buffer.from(pdf));
  // Hebrew in a label survives.
  assert.equal(F.readFields(withBoxes)[2].label,'שרטט כאן');
});

test('putting boxes in again replaces the old ones; no boxes gives the plain PDF back',()=>{
  const pdf=tinyPdf(),one=F.writeFields(pdf,[f()]),two=F.writeFields(one,[f({id:'z9',type:'check',w:.05,h:.03})]);
  assert.deepEqual(F.readFields(two).map(x=>x.id),['z9']);
  assert.deepEqual(Buffer.from(F.stripFields(two)),Buffer.from(pdf));
  assert.deepEqual(Buffer.from(F.writeFields(two,[])),Buffer.from(pdf));
  assert.deepEqual(F.readFields(pdf),[]);
});

test('the end of the file is repeated after the boxes, so a reader still finds startxref',()=>{
  const pdf=tinyPdf(),out=F.writeFields(pdf,[f()]);
  const tail=Buffer.from(out.slice(-300)).toString('latin1');
  assert.match(tail,/startxref\n\d+\n%%EOF\n$/);
  assert.equal(tail.match(/startxref\n(\d+)/)[1],Buffer.from(pdf).toString('latin1').match(/startxref\n(\d+)/)[1]);
});

test('a damaged boxes line is ignored, not trusted',()=>{
  const pdf=tinyPdf(),out=Buffer.from(F.writeFields(pdf,[f()]));
  const text=out.toString('latin1').replace(/%FTTFIELDS1 (\d+) [A-Za-z0-9+/=]+/,'%FTTFIELDS1 $1 !!!notbase64!!!');
  assert.deepEqual(F.readFields(new Uint8Array(Buffer.from(text,'latin1'))),[]);
  const json=Buffer.from(JSON.stringify({v:1,fields:[{id:'x',page:1,type:'evil',x:0,y:0,w:.1,h:.1}]})).toString('base64');
  const bad=out.toString('latin1').replace(/%FTTFIELDS1 (\d+) [A-Za-z0-9+/=]+/,'%FTTFIELDS1 $1 '+json);
  assert.deepEqual(F.readFields(new Uint8Array(Buffer.from(bad,'latin1'))),[]);
});

test('answers: only to boxes that exist, of the right kind, of a sensible size',()=>{
  const fields=F.cleanFields([f(),f({id:'c1',type:'check',w:.05,h:.03}),f({id:'d1',type:'draw',w:.4,h:.2})]);
  const raw={text:{a1:'  שלום  ',c1:'wrong kind',nope:'gone',d1:'x'},check:{c1:true,a1:true,zz:true},draw:{d1:[{p:[[0,0],[.5,.5],[2,-1],['x',1]]},{p:[]},null],a1:[{p:[[0,0]]}]}};
  const clean=F.cleanAnswers(raw,fields);
  assert.deepEqual(clean.text,{a1:'  שלום  '});
  assert.deepEqual(clean.check,{c1:true});
  assert.deepEqual(clean.draw.d1,[{p:[[0,0],[.5,.5],[1,0]]}]);
  assert.equal(clean.draw.a1,undefined);
  assert.equal(F.cleanAnswers({text:{a1:'x'.repeat(5000)}},fields).text.a1.length,F.MAX_TEXT);
  assert.deepEqual(F.cleanAnswers(null,fields),F.emptyAnswers());
  assert.deepEqual(F.cleanAnswers({text:{a1:'   '}},fields).text,{});
});

test('strokes and points are limited',()=>{
  const fields=F.cleanFields([f({id:'d1',type:'draw',w:.4,h:.2})]);
  const stroke={p:Array.from({length:900},(_,i)=>[i/900,.5])};
  const out=F.cleanAnswers({draw:{d1:Array.from({length:200},()=>stroke)}},fields);
  assert.equal(out.draw.d1.length,F.MAX_STROKES);
  assert.equal(out.draw.d1[0].p.length,F.MAX_POINTS);
});

test('progress counts answered boxes per page',()=>{
  const fields=F.cleanFields([f(),f({id:'a2',y:.4}),f({id:'c1',page:2,type:'check',w:.05,h:.03})]);
  const answers=F.cleanAnswers({text:{a1:'hi'},check:{c1:true}},fields);
  const p=F.progress(fields,answers);
  assert.deepEqual([p.done,p.total],[2,3]);
  assert.deepEqual(p.pages[1],{done:1,total:2});
  assert.deepEqual(p.pages[2],{done:1,total:1});
});

test('boxes are read in order: page, top to bottom, left to right',()=>{
  const list=F.cleanFields([f({id:'b',y:.5}),f({id:'a',y:.1,x:.6}),f({id:'c',y:.1,x:.1}),f({id:'d',page:2,y:0})]);
  assert.deepEqual(F.sortFields(list).map(x=>x.id),['c','a','b','d']);
});

test('text is wrapped to the box, and Hebrew is known to be right to left',()=>{
  const measure=t=>t.length*10;
  assert.deepEqual(F.wrapText('aa bb cc dd',50,measure),['aa bb','cc dd']);
  assert.deepEqual(F.wrapText('one\ntwo',500,measure),['one','two']);
  assert.equal(F.isRtl('שלום'),true);assert.equal(F.isRtl('hello'),false);
});

test('answers are drawn on the page picture: text, tick and drawing, inside their boxes',()=>{
  const calls=[];
  const ctx=new Proxy({measureText:t=>({width:String(t).length*6}),save(){calls.push('save')},restore(){calls.push('restore')}},{
    get:(t,k)=>k in t?t[k]:(...a)=>{calls.push(String(k))},
    set:(t,k,v)=>{t[k]=v;if(k==='direction')calls.push('dir:'+v);return true}
  });
  const fields=F.cleanFields([f(),f({id:'c1',type:'check',w:.05,h:.03}),f({id:'d1',type:'draw',w:.4,h:.2})]);
  const answers=F.cleanAnswers({text:{a1:'שלום עולם'},check:{c1:true},draw:{d1:[{p:[[.1,.1],[.9,.9]]}]}},fields);
  F.drawAnswers(ctx,1000,1400,fields,answers,1);
  assert.ok(calls.includes('fillText'));assert.ok(calls.includes('dir:rtl'));assert.ok(calls.includes('stroke'));assert.ok(calls.includes('clip'));
  calls.length=0;
  F.drawAnswers(ctx,1000,1400,fields,answers,2);
  assert.equal(calls.length,0);
});
