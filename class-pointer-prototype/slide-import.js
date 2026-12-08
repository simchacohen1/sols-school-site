'use strict';
// Class Pointer: "Import slides" in the whiteboard's Insert panel. A PowerPoint (.pptx) deck becomes whiteboard pages: one page per
// slide, and every text box, picture and shape on it becomes its own piece (a mark), keeping its place, size, colors and
// Hebrew (right to left) direction. The pieces are ordinary board marks, so the teacher can pick, move, resize and edit each one,
// and "Send to students" gives every student the same pieces to move.
//
// Google Slides: the teacher pastes the share link and we open Google's own ".pptx" download; or uses File > Download > Microsoft
// PowerPoint (.pptx) in Google Slides. Either way the file is chosen here. (Reading a Google deck straight from its link would need
// a server in the middle, because Google does not let other websites read it, so that is not done.)
//
// The plain reading of the file is pptx-import-core.js. This file draws the dialog and turns slides into marks.
(function(){
  const Pptx=window.ClassPointerPptx,Pdf=()=>window.ClassPointerPdf;
  if(!Pptx||!document.getElementById('stage'))return;
  // Students receive pictures of at most 150,000 characters each, and at most 900,000 together on a board, as pieces they can
  // move (student-boards.js). Each picture is made to fit its share of that, so every one stays movable.
  const PICTURE_CHARS=148000,TEXT_MIN=.003,TEXT_MAX=.08,SIZES=[.008,.016,.028],MAX_FILE=80*1024*1024,STUDENT_PICTURES=40,STUDENT_PICTURE_TOTAL=880000;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v)),round=v=>Math.round(v*1e5)/1e5;
  const isRtl=text=>/[֐-׿؀-ۿ]/.test(text);

  // ---------- Reading the zip in the browser ----------
  async function inflate(bytes,limit){
    if(typeof DecompressionStream!=='function')throw Object.assign(new Error('This browser cannot open PowerPoint files. Please use Chrome or Edge.'),{friendly:true});
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')),reader=stream.getReader(),parts=[];
    let total=0;
    for(;;){
      const{value,done}=await reader.read();
      if(done)break;
      total+=value.length;
      if(total>limit){try{await reader.cancel()}catch(_){}throw Object.assign(new Error('A part of that PowerPoint file is too big.'),{friendly:true})}
      parts.push(value);
    }
    const out=new Uint8Array(total);let at=0;for(const part of parts){out.set(part,at);at+=part.length}
    return out;
  }

  // ---------- Pictures: crop, turn, and shrink until the piece is small enough to send ----------
  function loadImage(blob){
    return new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(blob),image=new Image();
      image.onload=()=>{URL.revokeObjectURL(url);resolve(image)};
      image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('picture'))};
      image.src=url;
    });
  }
  // item.bytes -> a data: URL no longer than PICTURE_CHARS, drawn at about `wantPx` across (after the crop), or null.
  async function encodePicture(item,wantPx,turn,maxChars=PICTURE_CHARS){
    let image;
    try{image=await loadImage(new Blob([item.bytes],{type:item.mime}))}catch(_){return null}
    const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
    if(!iw||!ih)return null;
    const c=item.crop||{l:0,t:0,r:0,b:0},sx=clamp(c.l,0,.95)*iw,sy=clamp(c.t,0,.95)*ih,sw=Math.max(1,iw*(1-clamp(c.l,0,.95)-clamp(c.r,0,.95))),sh=Math.max(1,ih*(1-clamp(c.t,0,.95)-clamp(c.b,0,.95)));
    const alpha=item.mime!=='image/jpeg';
    // The picture as shown is sw x sh pixels, turned by 90 or 270 degrees when the slide turned it.
    const shownW=turn?sh:sw,shownH=turn?sw:sh;
    let width=Math.max(24,Math.min(wantPx,shownW,1100)),attempt=0;
    for(;attempt<7;attempt++,width=Math.round(width*.78)){
      const w=Math.max(8,Math.round(width)),h=Math.max(8,Math.round(width*shownH/shownW)),canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d');
      if(!alpha){ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h)}
      ctx.save();ctx.translate(w/2,h/2);
      if(turn)ctx.rotate(turn*Math.PI/180);
      if(item.flipH||item.flipV)ctx.scale(item.flipH?-1:1,item.flipV?-1:1);
      const dw=turn?h:w,dh=turn?w:h;
      ctx.drawImage(image,sx,sy,sw,sh,-dw/2,-dh/2,dw,dh);ctx.restore();
      const tries=alpha?['image/png','image/webp:0.85','image/webp:0.6']:['image/jpeg:0.85','image/jpeg:0.7','image/jpeg:0.52','image/jpeg:0.38'];
      for(const spec of tries){
        const[type,q]=spec.split(':'),data=canvas.toDataURL(type,q?Number(q):undefined);
        if(data.startsWith('data:'+type)&&data.length<=maxChars){canvas.width=0;return data}
      }
      // A flat picture with see-through parts is still better as a JPEG on white than not at all, on the last tries.
      if(alpha&&attempt>=4){
        const flat=document.createElement('canvas');flat.width=w;flat.height=h;const f=flat.getContext('2d');f.fillStyle='#fff';f.fillRect(0,0,w,h);f.drawImage(canvas,0,0);
        const data=flat.toDataURL('image/jpeg',.6);flat.width=0;
        if(data.length<=maxChars){canvas.width=0;return data}
      }
      canvas.width=0;
    }
    return null;
  }

  // ---------- A slide as marks ----------
  const nearestSize=value=>SIZES.reduce((a,b)=>Math.abs(b-value)<Math.abs(a-value)?b:a);
  const solid=color=>/^#[0-9a-f]{6}$/i.test(color||'')?color.toLowerCase():'#1f2937';
  const lightBg=color=>{const n=parseInt(String(color||'#ffffff').slice(1),16);return((n>>16)&255)>245&&((n>>8)&255)>245&&(n&255)>245};

  // The paragraphs of a text box that read the same way (same direction and alignment) are one piece. A box that mixes Hebrew and
  // English lines, or left and right aligned lines, becomes one piece for each stretch, stacked in the box in their order.
  function paragraphGroups(paragraphs){
    const groups=[];
    for(const p of paragraphs){
      const text=p.runs.map(r=>r.t).join(''),rtl=isRtl(text)||(p.rtl&&!/[A-Za-z]/.test(text)),last=groups[groups.length-1];
      if(last&&last.rtl===rtl&&last.align===(p.align||'')&&!(p.empty&&!last.paras.length))last.paras.push(p);
      else groups.push({rtl,align:p.align||'',paras:[p]});
    }
    return groups;
  }
  function groupMarks(group,item,frame,deck,info,top){
    const pdf=Pdf(),paras=group.paras;
    let text='';const spans=[];
    const first=paras.flatMap(p=>p.runs).find(run=>run.t.trim())||paras[0].runs[0];
    if(!first)return null;
    const baseSize=first.size,baseColor=first.color,baseBold=first.bold;
    paras.forEach((p,i)=>{
      if(i)text+='\n';
      for(const run of p.runs){
        const start=text.length;text+=run.t;
        const span={start,end:text.length};let any=false;
        if(run.color&&run.color!==baseColor){span.c=run.color;any=true}
        if(Math.abs(run.size/baseSize-1)>.03){span.s=Math.round(clamp(run.size/baseSize,.4,4)*100)/100;any=true}
        if(run.bold!==baseBold){span.b=run.bold;any=true}
        if(any)spans.push(span);
      }
    });
    text=text.replace(/[\u0000-\u0009\u000b-\u001f]/g,'');
    if(!text.trim())return null;
    const size=clamp(baseSize/deck.slidePt*frame.sw/info.textScale,TEXT_MIN,TEXT_MAX),ins=item.insets;
    const left=frame.ox+(item.x+ins.l/deck.size.w)*frame.sw,right=frame.ox+(item.x+item.w-ins.r/deck.size.w)*frame.sw;
    const align={r:'right',ctr:'center',l:'left'}[group.align]||(group.rtl?'right':'left');
    const opts={size,color:solid(baseColor),bold:baseBold,font:first.font==='serif'?'serif':'sans',spans,align,margin:0,
      ...(item.wrap!==false?{boxW:Math.max(.05,right-left)}:{}),...(group.rtl?{right}:{left}),top:clamp(top,0,1)};
    const made=pdf.flowText(text,opts);
    return{strokes:made.strokes||[],height:made.frame&&made.frame.height||0};
  }
  function textMarks(item,frame,deck,info){
    const groups=paragraphGroups(item.paragraphs),ins=item.insets;
    const boxTop=frame.oy+(item.y+ins.t/deck.size.h)*frame.sh,boxH=(item.h-(ins.t+ins.b)/deck.size.h)*frame.sh;
    // First pass from the top of the box tells how tall the pieces are; the second puts them where the anchor says.
    let top=boxTop,used=0;
    for(const group of groups){const made=groupMarks(group,item,frame,deck,info,top);if(made){top+=made.height;used+=made.height}}
    let start=boxTop;
    if(item.anchor==='ctr'&&boxH>used)start=boxTop+(boxH-used)/2;
    else if(item.anchor==='b'&&boxH>used)start=boxTop+boxH-used;
    const strokes=[];top=start;
    for(const group of groups){const made=groupMarks(group,item,frame,deck,info,top);if(made){strokes.push(...made.strokes);top+=made.height}}
    return strokes;
  }

  function shapeMark(item,frame){
    const x1=clamp(frame.ox+item.x*frame.sw,0,1),y1=clamp(frame.oy+item.y*frame.sh,0,1),x2=clamp(frame.ox+(item.x+item.w)*frame.sw,0,1),y2=clamp(frame.oy+(item.y+item.h)*frame.sh,0,1);
    if(item.shape==='line'||item.shape==='arrow'){
      const a={x:round(item.flipH?x2:x1),y:round(item.flipV?y2:y1)},b={x:round(item.flipH?x1:x2),y:round(item.flipV?y1:y2)};
      return{tool:item.shape==='arrow'?'pen-arrow':'line',color:solid(item.line),size:nearestSize(item.lineW*frame.sw),points:[a,b]};
    }
    const tool=item.shape==='ellipse'?'ellipse':item.shape==='triangle'?'triangle':'rectangle';
    return{tool,color:solid(item.fill||item.line),size:nearestSize(item.lineW*frame.sw),points:[{x:round(x1),y:round(y1)},{x:round(x2),y:round(y2)}],...(item.fill?{fill:true}:{})};
  }

  // slide -> {strokes, notes:{pictures,dropped,...}}
  async function slideMarks(slide,deck,info,frame){
    const strokes=[],notes={dropped:0,pictureFail:0,pictures:0};
    const share=Math.max(12000,Math.min(PICTURE_CHARS,Math.floor(STUDENT_PICTURE_TOTAL/Math.max(1,slide.items.filter(i=>i.kind==='picture').length))));
    const full={x:frame.ox,y:frame.oy,w:frame.sw,h:frame.sh};
    if(slide.bg&&!lightBg(slide.bg))strokes.push({tool:'rectangle',color:solid(slide.bg),size:.008,fill:true,points:[{x:round(full.x),y:round(full.y)},{x:round(full.x+full.w),y:round(full.y+full.h)}]});
    for(const item of slide.items){
      let made=[];
      if(item.kind==='text')made=textMarks(item,frame,deck,info);
      else if(item.kind==='shape')made=[shapeMark(item,frame)];
      else if(item.kind==='picture'){
        const turn=[90,270].includes(Math.round(item.rot%360))?Math.round(item.rot%360):0;
        // A picture turned a quarter turn shows with its width and height swapped around its center.
        const cx=item.x+item.w/2,cy=item.y+item.h/2,w=turn?item.h*deck.size.h/deck.size.w:item.w,h=turn?item.w*deck.size.w/deck.size.h:item.h;
        const x1=clamp(frame.ox+(cx-w/2)*frame.sw,0,1),y1=clamp(frame.oy+(cy-h/2)*frame.sh,0,1),x2=clamp(frame.ox+(cx+w/2)*frame.sw,0,1),y2=clamp(frame.oy+(cy+h/2)*frame.sh,0,1);
        if(x2-x1<.012||y2-y1<.012)continue;
        const data=await encodePicture(item,Math.ceil((x2-x1)*1280*1.2),turn,share);
        if(!data){notes.pictureFail++;continue}
        notes.pictures++;
        made=[{tool:'picture',color:'#1f2937',size:.016,points:[{x:round(x1),y:round(y1)},{x:round(x2),y:round(y2)}],image:data}];
      }
      for(const mark of made){if(strokes.length<info.maxMarks)strokes.push(mark);else notes.dropped++}
    }
    return{strokes,notes};
  }

  async function importDeck(bytes,say,fileName){
    const pdf=Pdf(),info=pdf&&pdf.importInfo&&pdf.importInfo();
    if(!info)throw Object.assign(new Error('Open the whiteboard first, then use Import slides.'),{friendly:true});
    say('Reading the file…');
    const deck=await Pptx.parsePptx(bytes,{inflate});
    const room=info.room;
    if(room<1)throw Object.assign(new Error('This whiteboard has no room for more pages (the most is 20). Start new slides or delete a page first.'),{friendly:true});
    const slideAspect=deck.size.w/deck.size.h,sw=Math.min(1,slideAspect/info.ratio),sh=Math.min(1,sw*info.ratio/slideAspect);
    const frame={sw,sh,ox:(1-sw)/2,oy:(1-sh)/2},pages=[],total={pieces:0,pictures:0,dropped:0,pictureFail:0,manyPictures:0};
    const use=deck.slides.slice(0,room);
    for(let i=0;i<use.length;i++){
      say('Turning slide '+(i+1)+' of '+use.length+' into pieces…');
      await new Promise(resolve=>setTimeout(resolve,0));
      const made=await slideMarks(use[i],deck,info,frame);
      pages.push({strokes:made.strokes});
      total.pieces+=made.strokes.length;total.pictures+=made.notes.pictures;total.dropped+=made.notes.dropped;total.pictureFail+=made.notes.pictureFail;
      if(made.notes.pictures>STUDENT_PICTURES)total.manyPictures++;
    }
    say('Adding the pages to the whiteboard…');
    const result=await pdf.addImportedPages(pages);
    if(!result||!result.added)throw Object.assign(new Error('The slides could not be added. Please try again.'),{friendly:true});
    try{window.B3UsageLog?.mark('sl')}catch{}
    const notes=[];
    if(deck.slides.length>use.length||deck.tooMany)notes.push('Only the first '+use.length+' of '+(deck.tooMany||deck.slides.length)+' slides fit on a whiteboard (the most is 20 pages).');
    for(const key in deck.skipped)notes.push(deck.skipped[key]+' '+key+(deck.skipped[key]===1?'':'s')+' left out.');
    if(total.pictureFail)notes.push(total.pictureFail+' picture'+(total.pictureFail===1?'':'s')+' could not be read and '+(total.pictureFail===1?'was':'were')+' left out.');
    if(total.dropped)notes.push(total.dropped+' piece'+(total.dropped===1?'':'s')+' left out because a page holds at most '+info.maxMarks+'.');
    if(total.manyPictures)notes.push('Students can move the first '+STUDENT_PICTURES+' pictures on a page; any more are shown to them as a fixed picture.');
    return{slides:result.added,pieces:total.pieces,notes,fileName};
  }

  // ---------- The dialog ----------
  let overlay=null;
  const el=(tag,css,text)=>{const node=document.createElement(tag);if(css)node.style.cssText=css;if(text!=null)node.textContent=text;return node};
  function close(){if(overlay){overlay.remove();overlay=null}}
  function open(){
    if(!(Pdf()?.importInfo?.())){const note=document.querySelector('.pdfNote,#status');if(note)note.textContent='Open the whiteboard first, then use Import slides.';return}
    close();
    overlay=el('div','position:fixed;inset:0;z-index:2147483000;background:#0b1837a8;display:flex;align-items:center;justify-content:center;padding:18px');
    overlay.id='slideImportDialog';overlay.dataset.stageUi='true';
    const card=el('div','background:#fff;color:#142642;border-radius:15px;padding:20px;width:min(560px,96vw);max-height:92vh;overflow:auto;box-shadow:0 16px 55px #0005;display:grid;gap:12px;font:500 15px system-ui,sans-serif');
    card.setAttribute('role','dialog');card.setAttribute('aria-label','Import slides');
    const head=el('div','display:flex;justify-content:space-between;align-items:center;gap:10px');
    head.append(el('h2','margin:0;font-size:20px','🎞️ Import slides'));
    const x=el('button','border:0;background:#e5ebf5;border-radius:8px;font:700 16px system-ui;padding:6px 12px;cursor:pointer','✕');x.type='button';x.title='Close';x.addEventListener('click',close);head.append(x);
    const intro=el('p','margin:0;color:#334155','Each slide becomes a page of this whiteboard. Every text box, picture and shape becomes its own piece you can move and change. Hebrew stays right to left.');
    const btn='border:0;border-radius:10px;font:700 15px system-ui,sans-serif;padding:10px 14px;cursor:pointer;';
    const choose=el('button',btn+'background:#1d4ed8;color:#fff','📁 Choose a PowerPoint file (.pptx)');choose.type='button';choose.id='slideImportChoose';
    const input=el('input');input.type='file';input.accept='.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation';input.id='slideImportFile';input.hidden=true;
    const google=el('div','border:2px solid #cbd5e1;border-radius:12px;padding:12px;display:grid;gap:8px');
    google.append(el('strong',null,'From Google Slides'));
    google.append(el('span','color:#334155;font-size:14px','Paste the link to your slides. We open Google’s download for you; save the .pptx, then choose it above. Or, in Google Slides, use File › Download › Microsoft PowerPoint (.pptx).'));
    const row=el('div','display:flex;gap:8px;flex-wrap:wrap');
    const link=el('input','flex:1 1 220px;padding:9px;border:2px solid #94a3b8;border-radius:9px;font:500 15px system-ui');link.type='url';link.placeholder='https://docs.google.com/presentation/d/…';link.id='slideImportLink';link.setAttribute('aria-label','Google Slides link');
    const get=el('button',btn+'background:#e5ebf5;color:#142642','⬇ Get .pptx from Google');get.type='button';get.id='slideImportGoogle';
    row.append(link,get);google.append(row);
    const status=el('p','margin:0;min-height:1.4em;font-weight:600;color:#475569');status.setAttribute('role','status');status.id='slideImportStatus';
    const say=(text,bad)=>{status.style.color=bad?'#b91c1c':'#475569';status.textContent=text||''};
    get.addEventListener('click',()=>{
      const id=Pptx.googleSlidesId(link.value);
      if(!id){say('Paste the address of your Google Slides, like https://docs.google.com/presentation/d/…/edit','bad');return}
      window.open(Pptx.googleExportUrl(id),'_blank','noopener');
      say('Google is downloading the .pptx. When it has finished, press “Choose a PowerPoint file” and pick it. (If Google says you need access, open the slides while signed in, or use File › Download.)');
    });
    let busy=false;
    async function run(file){
      if(busy)return;
      if(!/\.pptx$/i.test(file.name||'')){say('Please choose a .pptx file. (An older .ppt file: open it in PowerPoint or Google Slides and save as .pptx.)',true);return}
      if(file.size>MAX_FILE){say('That file is too big. The biggest is 80 MB.',true);return}
      busy=true;choose.disabled=get.disabled=true;
      try{
        const result=await importDeck(new Uint8Array(await file.arrayBuffer()),say,file.name);
        say('Added '+result.slides+' slide'+(result.slides===1?'':'s')+' ('+result.pieces+' pieces). '+result.notes.join(' '));
        window.setTimeout(()=>{if(overlay&&!result.notes.length)close()},1500);
      }catch(error){
        say(error&&error.friendly?error.message:'That file could not be imported. Please check that it is a PowerPoint (.pptx) file.',true);
        if(!(error&&error.friendly))console.warn('Import slides failed',error);
      }finally{busy=false;choose.disabled=get.disabled=false}
    }
    choose.addEventListener('click',()=>input.click());
    input.addEventListener('change',()=>{const file=input.files&&input.files[0];input.value='';if(file)void run(file)});
    overlay.addEventListener('click',event=>{if(event.target===overlay)close()});
    overlay.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape')close()});
    card.append(head,intro,choose,input,google,status);overlay.append(card);document.body.appendChild(overlay);
    choose.focus();
  }

  window.ClassPointerSlideImport={open,close,importDeck,slideMarks,encodePicture};
})();
