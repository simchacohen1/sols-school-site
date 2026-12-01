'use strict';
// Fill-in worksheets: the rules that need no browser.
//   • A teacher puts boxes on a PDF: a typed answer (Hebrew or English), a checkbox, or a drawing area. The boxes
//     ("fields") are kept INSIDE the PDF file itself, after its last %%EOF, as one comment line. Every PDF reader
//     ignores that line, so the file still opens anywhere, and a worksheet that is sent to the class, copied into a
//     student's My files or saved in the teacher's PDF Library carries its boxes with it. No server or rules change.
//   • A student's answers are three small maps (text, check, draw) saved next to his marks in his own worksheet file.
// Positions are fractions of the page (0..1 across and down), so they stay on the same words at any zoom.
(function(root){
  const MAX_FIELDS=120,MAX_PAGES=60,MAX_LABEL=60,MAX_TEXT=1500,MAX_STROKES=60,MAX_POINTS=300;
  const TYPES=['text','check','draw'];
  const MIN_SIZE={text:.03,check:.012,draw:.05};
  const MARK='\n%FTTFIELDS1 ',TAIL=2048,SEARCH=400*1024;
  const ID=/^[A-Za-z0-9_-]{1,24}$/;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const round=(v,k=1e4)=>Math.round(v*k)/k;
  const clean=(value,max)=>String(value==null?'':value).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
  const newId=()=>'f'+Date.now().toString(36).slice(-4)+Math.random().toString(36).slice(2,8);

  // ---------- The boxes ----------
  function cleanField(raw,seen){
    if(!raw||typeof raw!=='object')return null;
    const type=TYPES.includes(raw.type)?raw.type:null,page=Math.floor(Number(raw.page));
    if(!type||!Number.isFinite(page)||page<1||page>MAX_PAGES)return null;
    const id=typeof raw.id==='string'&&ID.test(raw.id)?raw.id:null;
    if(!id||(seen&&seen.has(id)))return null;
    let x=Number(raw.x),y=Number(raw.y),w=Number(raw.w),h=Number(raw.h);
    if(![x,y,w,h].every(Number.isFinite))return null;
    w=clamp(w,MIN_SIZE[type],1);h=clamp(h,MIN_SIZE[type],1);
    x=clamp(x,0,1-w);y=clamp(y,0,1-h);
    if(seen)seen.add(id);
    return{id,page,type,x:round(x),y:round(y),w:round(w),h:round(h),label:clean(raw.label,MAX_LABEL)};
  }
  function cleanFields(list){
    if(!Array.isArray(list))return[];
    const seen=new Set(),out=[];
    for(const raw of list){if(out.length>=MAX_FIELDS)break;const f=cleanField(raw,seen);if(f)out.push(f)}
    return out;
  }
  // Reading order: page, then top to bottom, then left to right (right to left is not assumed).
  function sortFields(list){return list.slice().sort((a,b)=>a.page-b.page||a.y-b.y||a.x-b.x)}
  function onPage(list,page){return list.filter(f=>f.page===page)}

  // ---------- Boxes inside the PDF bytes ----------
  const toBytes=value=>value instanceof Uint8Array?value:new Uint8Array(value);
  const latin1=bytes=>{let out='';for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode.apply(null,bytes.subarray(i,Math.min(bytes.length,i+8192)));return out};
  const encodeJson=text=>{const bytes=new TextEncoder().encode(text);let bin='';for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));return btoa(bin)};
  const decodeJson=b64=>{const bin=atob(b64),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return new TextDecoder().decode(bytes)};
  // Where the boxes line starts, and how long the copy of the file's end after it is. null when this PDF has no boxes.
  function locate(bytes){
    const start=Math.max(0,bytes.length-SEARCH-TAIL-8),text=latin1(bytes.subarray(start)),at=text.lastIndexOf(MARK);
    if(at<0)return null;
    const lineEnd=text.indexOf('\n',at+MARK.length);
    if(lineEnd<0)return null;
    const body=text.slice(at+MARK.length,lineEnd),space=body.indexOf(' ');
    const tail=Number(body.slice(0,space)),b64=body.slice(space+1);
    if(!Number.isInteger(tail)||tail<0||tail>TAIL||!/^[A-Za-z0-9+/=]*$/.test(b64))return null;
    return{from:start+at,tail,end:start+lineEnd+1,b64};
  }
  // The PDF exactly as it was before any boxes were added.
  function stripFields(input){
    const bytes=toBytes(input),found=locate(bytes);
    return found?bytes.slice(0,found.from):bytes;
  }
  // The boxes in this PDF (a checked list; empty when there are none or the line cannot be read).
  function readFields(input){
    try{
      const found=locate(toBytes(input));
      if(!found)return[];
      const data=JSON.parse(decodeJson(found.b64));
      return data&&data.v===1?cleanFields(data.fields):[];
    }catch(_){return[]}
  }
  // A copy of the PDF with these boxes in it (any boxes it had are replaced). With no boxes the plain PDF comes back.
  // The end of the original file is repeated after the boxes line, so a reader that looks for "startxref" near the end
  // of the file still finds it where it always did (every offset in the file is unchanged).
  function writeFields(input,fields){
    const original=stripFields(input),list=cleanFields(fields);
    if(!list.length)return original;
    const line=new TextEncoder().encode(MARK+Math.min(TAIL,original.length)+' '+encodeJson(JSON.stringify({v:1,fields:list}))+'\n');
    const tail=original.subarray(Math.max(0,original.length-TAIL));
    const out=new Uint8Array(original.length+line.length+tail.length);
    out.set(original,0);out.set(line,original.length);out.set(tail,original.length+line.length);
    return out;
  }

  // ---------- A student's answers ----------
  const emptyAnswers=()=>({text:{},check:{},draw:{}});
  function cleanStroke(raw){
    if(!raw||typeof raw!=='object'||!Array.isArray(raw.p))return null;
    const p=[];
    for(const pt of raw.p){
      if(p.length>=MAX_POINTS)break;
      if(!Array.isArray(pt)||pt.length<2)continue;
      const x=Number(pt[0]),y=Number(pt[1]);
      if(Number.isFinite(x)&&Number.isFinite(y))p.push([round(clamp(x,0,1),1e3),round(clamp(y,0,1),1e3)]);
    }
    return p.length?{p}:null;
  }
  // Only answers to boxes that exist, of the right kind, of a sensible size.
  function cleanAnswers(raw,fields){
    const out=emptyAnswers(),source=raw&&typeof raw==='object'?raw:{},byId=new Map((fields||[]).map(f=>[f.id,f]));
    for(const [id,value] of Object.entries(source.text&&typeof source.text==='object'?source.text:{})){
      const f=byId.get(id);
      if(f&&f.type==='text'&&typeof value==='string'){const text=value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').slice(0,MAX_TEXT);if(text.trim())out.text[id]=text}
    }
    for(const [id,value] of Object.entries(source.check&&typeof source.check==='object'?source.check:{})){
      const f=byId.get(id);if(f&&f.type==='check'&&value===true)out.check[id]=true;
    }
    for(const [id,list] of Object.entries(source.draw&&typeof source.draw==='object'?source.draw:{})){
      const f=byId.get(id);if(!f||f.type!=='draw'||!Array.isArray(list))continue;
      const strokes=list.slice(0,MAX_STROKES).map(cleanStroke).filter(Boolean);
      if(strokes.length)out.draw[id]=strokes;
    }
    return out;
  }
  const isAnswered=(field,answers)=>field.type==='text'?!!(answers.text[field.id]||'').trim():field.type==='check'?answers.check[field.id]===true:!!(answers.draw[field.id]&&answers.draw[field.id].length);
  // {done, total, pages:{1:{done,total}}} for the "3 of 5 answered" line. A checkbox counts when it is ticked.
  function progress(fields,answers){
    const out={done:0,total:fields.length,pages:{}};
    for(const f of fields){
      const row=out.pages[f.page]||(out.pages[f.page]={done:0,total:0});
      row.total+=1;if(isAnswered(f,answers)){row.done+=1;out.done+=1}
    }
    return out;
  }

  // ---------- Drawing the answers onto a picture of a page (this is what the teacher sees) ----------
  const RTL=/[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
  const isRtl=text=>RTL.test(text);
  // Breaks the text into lines that fit `width`. measure(text) gives a width. Explicit line breaks are kept.
  function wrapText(text,width,measure){
    const lines=[];
    for(const paragraph of String(text).split(/\r?\n/)){
      let line='';
      for(const word of paragraph.split(/\s+/).filter(Boolean)){
        const next=line?line+' '+word:word;
        if(!line||measure(next)<=width)line=next;else{lines.push(line);line=word}
      }
      lines.push(line);
    }
    return lines;
  }
  const INK='#1d4ed8';
  function drawAnswers(ctx,W,H,fields,answers,page){
    for(const f of onPage(fields,page)){
      const x=f.x*W,y=f.y*H,w=f.w*W,h=f.h*H;
      if(f.type==='text'){
        const text=answers.text[f.id];if(!text)continue;
        let size=clamp(h*.62,10,Math.max(10,W*.03));
        ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
        ctx.fillStyle=INK;ctx.textBaseline='top';
        const measure=t=>ctx.measureText(t).width;
        let lines;
        for(;;){
          ctx.font='600 '+size+'px system-ui,"Segoe UI","Arial Hebrew",Arial,sans-serif';
          lines=wrapText(text,w-6,measure);
          if(lines.length*size*1.25<=h-4||size<=9)break;
          size-=1;
        }
        lines.forEach((line,i)=>{
          const rtl=isRtl(line);ctx.direction=rtl?'rtl':'ltr';ctx.textAlign=rtl?'right':'left';
          ctx.fillText(line,rtl?x+w-3:x+3,y+2+i*size*1.25);
        });
        ctx.restore();
      }else if(f.type==='check'){
        if(!answers.check[f.id])continue;
        ctx.save();ctx.strokeStyle=INK;ctx.lineWidth=Math.max(2,Math.min(w,h)*.12);ctx.lineCap='round';ctx.lineJoin='round';
        ctx.beginPath();ctx.moveTo(x+w*.18,y+h*.55);ctx.lineTo(x+w*.42,y+h*.8);ctx.lineTo(x+w*.84,y+h*.2);ctx.stroke();ctx.restore();
      }else{
        const strokes=answers.draw[f.id];if(!strokes)continue;
        ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
        ctx.strokeStyle=INK;ctx.lineWidth=Math.max(1.5,W*.0025);ctx.lineCap='round';ctx.lineJoin='round';
        for(const s of strokes){
          ctx.beginPath();
          s.p.forEach((pt,i)=>{const px=x+pt[0]*w,py=y+pt[1]*h;if(i)ctx.lineTo(px,py);else ctx.moveTo(px,py)});
          if(s.p.length===1)ctx.lineTo(x+s.p[0][0]*w+.1,y+s.p[0][1]*h);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  const api={MAX_FIELDS,MAX_PAGES,MAX_TEXT,MAX_STROKES,MAX_POINTS,TYPES,MIN_SIZE,newId,cleanField,cleanFields,sortFields,onPage,readFields,writeFields,stripFields,emptyAnswers,cleanAnswers,cleanStroke,isAnswered,progress,wrapText,isRtl,drawAnswers};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FTTWorksheetFields=api;
})(typeof window==='undefined'?globalThis:window);
