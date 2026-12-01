'use strict';
// Fill-in worksheets, the teacher's side: put answer boxes on a PDF.
//   1. Pick a kind of box (typed answer, checkbox, drawing area).   2. Drag on the page where the students answer.
//   3. Save (it goes in your PDF Library to use again) or Save and send to class.
// Click a box to move it, drag its corner to resize it, type a label for it, or delete it. The boxes are saved inside the
// PDF itself (worksheet-fields-core.js), so a sent worksheet carries them to every student and the PDF still opens anywhere.
// pdf-library.js opens this from the "Fill-in worksheet" menu item and from the rows of the library.
(function(){
  const Fields=window.FTTWorksheetFields;
  if(!Fields||new URL(location.href).searchParams.get('dashboard')!=='teacher'||!window.ClassPointerBridge?.isTeacher||window.FTTWorksheetEditor)return;
  const KINDS={
    text:{icon:'✏️',name:'Typed answer',help:'The student types here, in Hebrew or English.',color:'#2563eb',w:.32,h:.045},
    check:{icon:'☑️',name:'Checkbox',help:'The student ticks it.',color:'#059669',w:.035,h:.025},
    draw:{icon:'🖍',name:'Drawing area',help:'The student draws here with the mouse, a finger or a pen.',color:'#d97706',w:.4,h:.2}
  };
  const css=`
#fttWsEditor{position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;background:#e8eef8;color:#172d49;font:16px system-ui,"Segoe UI",sans-serif}
#fttWsEditor *{box-sizing:border-box}
#fttWsEditor .we-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 14px;background:#fff;box-shadow:0 2px 8px #1720331a}
#fttWsEditor button{font:inherit;min-height:40px;padding:6px 14px;border-radius:10px;border:1px solid #9fb0c9;background:#fff;color:#172d49;cursor:pointer}
#fttWsEditor button:hover:enabled{background:#eef4ff}
#fttWsEditor button:disabled{opacity:.5;cursor:default}
#fttWsEditor button.we-main{background:#1d5cb2;border-color:#1d5cb2;color:#fff;font-weight:700}
#fttWsEditor button.we-main:hover:enabled{background:#184d96}
#fttWsEditor input[type=text]{font:inherit;min-height:40px;padding:6px 10px;border:1px solid #9fb0c9;border-radius:10px;background:#fff;color:#172d49}
#fttWsEditor .we-name{flex:1;min-width:160px;max-width:380px;font-weight:700}
#fttWsEditor .we-body{flex:1;display:flex;min-height:0}
#fttWsEditor aside{width:270px;flex:none;overflow:auto;padding:14px;background:#f7faff;border-right:1px solid #c9d4e4;display:flex;flex-direction:column;gap:10px}
#fttWsEditor aside h3{margin:6px 0 0;font-size:15px}
#fttWsEditor .we-kind{display:flex;gap:10px;align-items:center;width:100%;text-align:left;min-height:54px;border-width:2px}
#fttWsEditor .we-kind b{display:block}#fttWsEditor .we-kind small{display:block;color:#475569;font-size:12.5px;line-height:1.25}
#fttWsEditor .we-kind[aria-pressed=true]{background:#dbeafe;border-color:#1d5cb2}
#fttWsEditor .we-ico{font-size:24px}
#fttWsEditor .we-steps{margin:0;padding-left:20px;font-size:14px;line-height:1.45}
#fttWsEditor .we-main-area{flex:1;overflow:auto;padding:16px;text-align:center}
#fttWsEditor .we-stage{position:relative;display:inline-block;background:#fff;box-shadow:0 2px 14px #17203340;touch-action:none;user-select:none;text-align:left}
#fttWsEditor .we-stage canvas{display:block}
#fttWsEditor .we-layer{position:absolute;inset:0}
#fttWsEditor .we-layer.we-arm{cursor:crosshair}
#fttWsEditor .we-box{position:absolute;border:2px solid var(--c);background:color-mix(in srgb,var(--c) 18%,transparent);border-radius:4px;cursor:move;overflow:hidden;font:600 12px system-ui,sans-serif;color:#0f172a;padding:1px 4px;line-height:1.2}
#fttWsEditor .we-box.we-on{outline:3px solid #0f172a;outline-offset:1px;background:color-mix(in srgb,var(--c) 30%,transparent)}
#fttWsEditor .we-handle{position:absolute;right:0;bottom:0;width:14px;height:14px;background:var(--c);cursor:nwse-resize;border-top-left-radius:4px}
#fttWsEditor .we-sel{padding:10px;border:1px solid #c9d4e4;border-radius:12px;background:#fff;display:flex;flex-direction:column;gap:8px}
#fttWsEditor .we-sel[hidden]{display:none}
#fttWsEditor .we-status{margin-left:auto;font-weight:600;color:#334155}
#fttWsEditor .we-status.we-bad{color:#b91c1c}
@media (max-width:760px){#fttWsEditor .we-body{flex-direction:column}#fttWsEditor aside{width:auto;max-height:38%;border-right:0;border-bottom:1px solid #c9d4e4}}
`;
  let styled=false;
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
  const btn=(text,on,cls)=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',on);return b};

  // opts: {bytes (the PDF), name, onSave({bytes,fields,name}) -> Promise<result>, onSend(result,name) -> Promise}
  async function open(opts){
    if(document.getElementById('fttWsEditor'))return false;
    const pdfjs=window.pdfjsLib;
    if(!pdfjs){alert('The PDF reader is not ready yet. Wait a moment and try again.');return false}
    if(!styled){styled=true;const s=el('style');s.textContent=css;document.head.append(s)}
    pdfjs.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js?v=3.11.174';
    const input=opts.bytes instanceof Uint8Array?opts.bytes:new Uint8Array(opts.bytes);
    let doc;
    try{doc=await pdfjs.getDocument({data:Fields.stripFields(input).slice(),isEvalSupported:false,enableXfa:false}).promise}
    catch(_){alert('This PDF could not be opened. It may be damaged or have a password.');return false}
    if(doc.numPages>Fields.MAX_PAGES){alert('This PDF has more than '+Fields.MAX_PAGES+' pages. Worksheets can have up to '+Fields.MAX_PAGES+'.');try{doc.destroy()}catch(_){}return false}
    const base=Fields.stripFields(input);
    let fields=Fields.cleanFields(Fields.readFields(input)),page=1,tool=null,selected=null,dirty=false,busy=false,drag=null,renderToken=0,savedResult=null;

    const root=el('div');root.id='fttWsEditor';root.setAttribute('role','dialog');root.setAttribute('aria-label','Put answer boxes on a worksheet');
    // Typing here must never reach the classroom's own shortcuts.
    for(const type of ['keyup','keypress'])root.addEventListener(type,event=>event.stopPropagation());

    const bar=el('div','we-bar'),back=btn('← Close',()=>close(false)),name=el('input','we-name');
    name.type='text';name.maxLength=100;name.value=String(opts.name||'Worksheet').slice(0,100);name.setAttribute('aria-label','Worksheet name');name.setAttribute('dir','auto');
    const prev=btn('◀',()=>go(page-1)),next=btn('▶',()=>go(page+1)),count=el('span',null,''),status=el('span','we-status');status.setAttribute('role','status');
    prev.setAttribute('aria-label','Previous page');next.setAttribute('aria-label','Next page');
    const save=btn('💾 Save',()=>doSave(false),null),send=btn('📤 Save and send to class',()=>doSave(true),'we-main');
    save.title='Keeps it in your PDF Library, so you can use it again';
    bar.append(back,name,prev,count,next,status,save,send);

    const body=el('div','we-body'),aside=el('aside'),area=el('div','we-main-area'),stage=el('div','we-stage'),layer=el('div','we-layer');
    stage.append(layer);area.append(stage);body.append(aside,area);root.append(bar,body);

    aside.append(el('h3',null,'Add a box'));
    const kindButtons={};
    for(const [type,k] of Object.entries(KINDS)){
      const b=el('button','we-kind');b.type='button';b.setAttribute('aria-pressed','false');
      const ico=el('span','we-ico',k.icon),words=el('span');words.append(el('b',null,k.name),el('small',null,k.help));
      b.append(ico,words);b.addEventListener('click',()=>arm(tool===type?null:type));kindButtons[type]=b;aside.append(b);
    }
    const steps=el('ol','we-steps');
    for(const text of ['Pick a kind of box above.','Drag on the page where the students should answer.','Press Save and send to class.'])steps.append(el('li',null,text));
    aside.append(steps);
    const sel=el('div','we-sel');sel.hidden=true;
    const labelInput=el('input');labelInput.type='text';labelInput.maxLength=60;labelInput.placeholder='Label, for example Question 1 (optional)';labelInput.setAttribute('dir','auto');labelInput.setAttribute('aria-label','Label for this box');
    const selTitle=el('strong'),selRow=el('div');selRow.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
    selRow.append(btn('🗑 Delete',()=>removeSelected()),btn('⧉ Copy',()=>copySelected()));
    sel.append(selTitle,labelInput,selRow,el('small',null,'Drag the box to move it. Drag its corner to make it bigger or smaller.'));
    aside.append(sel);
    const tally=el('p');tally.style.cssText='margin:0;font-size:14px;color:#334155';aside.append(tally);

    function say(text,bad){status.textContent=text||'';status.classList.toggle('we-bad',!!bad)}
    function arm(next){tool=next;for(const [t,b] of Object.entries(kindButtons))b.setAttribute('aria-pressed',String(t===tool));layer.classList.toggle('we-arm',!!tool);say(tool?'Drag on the page to draw the box.':'')}
    function select(id){selected=id;paintBoxes();updateSelected()}
    function updateSelected(){
      const f=fields.find(x=>x.id===selected);
      sel.hidden=!f;
      if(f){selTitle.textContent=KINDS[f.type].icon+' '+KINDS[f.type].name;if(document.activeElement!==labelInput)labelInput.value=f.label||''}
    }
    function paintTally(){
      const here=Fields.onPage(fields,page).length;
      tally.textContent=fields.length?here+' box'+(here===1?'':'es')+' on this page · '+fields.length+' in all':'No boxes yet.';
      count.textContent='Page '+page+' of '+doc.numPages;prev.disabled=page<=1;next.disabled=page>=doc.numPages;
    }
    function paintBoxes(){
      layer.querySelectorAll('.we-box').forEach(n=>n.remove());
      for(const f of Fields.onPage(fields,page)){
        const k=KINDS[f.type],box=el('div','we-box'+(f.id===selected?' we-on':''));
        box.dataset.id=f.id;box.style.setProperty('--c',k.color);
        Object.assign(box.style,{left:f.x*100+'%',top:f.y*100+'%',width:f.w*100+'%',height:f.h*100+'%'});
        box.title=k.name+(f.label?': '+f.label:'');
        box.textContent=f.type==='check'?'':(k.icon+' '+(f.label||''));
        box.setAttribute('dir','auto');
        if(f.id===selected){const h=el('div','we-handle');h.dataset.handle='1';box.append(h)}
        layer.append(box);
      }
      paintTally();
    }
    async function go(n){
      page=Math.min(doc.numPages,Math.max(1,n));selected=null;paintBoxes();updateSelected();await render();
    }
    async function render(){
      const token=++renderToken;
      const sheet=await doc.getPage(page),b=sheet.getViewport({scale:1}),room=Math.max(240,area.clientWidth-32),want=Math.min(room,1000,Math.max(300,(area.clientHeight-32)*b.width/b.height*1.6));
      const dpr=Math.min(window.devicePixelRatio||1,2),viewport=sheet.getViewport({scale:want*dpr/b.width});
      const canvas=el('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width=want+'px';canvas.style.height=want*b.height/b.width+'px';
      await sheet.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport}).promise;
      if(token!==renderToken)return;
      stage.querySelector('canvas')?.remove();stage.prepend(canvas);
    }
    const stageBox=()=>stage.getBoundingClientRect();
    const frac=(event,box)=>[(event.clientX-box.left)/Math.max(1,box.width),(event.clientY-box.top)/Math.max(1,box.height)];
    function mark(){dirty=true;savedResult=null;say('')}

    layer.addEventListener('pointerdown',event=>{
      if(event.button>0)return;
      const box=stageBox(),hit=event.target.closest?.('.we-box');
      if(tool&&!hit){
        event.preventDefault();layer.setPointerCapture(event.pointerId);
        const [x,y]=frac(event,box);drag={mode:'new',x0:x,y0:y,x1:x,y1:y,pointer:event.pointerId,ghost:null};
        return;
      }
      if(!hit){select(null);return}
      event.preventDefault();
      const f=fields.find(x=>x.id===hit.dataset.id);if(!f)return;
      select(f.id);
      layer.setPointerCapture(event.pointerId);
      const [x,y]=frac(event,box);
      drag={mode:event.target.dataset?.handle?'size':'move',id:f.id,x0:x,y0:y,orig:{x:f.x,y:f.y,w:f.w,h:f.h},pointer:event.pointerId};
    });
    layer.addEventListener('pointermove',event=>{
      if(!drag||drag.pointer!==event.pointerId)return;
      const box=stageBox(),[x,y]=frac(event,box);
      if(drag.mode==='new'){
        drag.x1=x;drag.y1=y;
        if(!drag.ghost){drag.ghost=el('div','we-box');drag.ghost.style.setProperty('--c',KINDS[tool].color);drag.ghost.style.pointerEvents='none';layer.append(drag.ghost)}
        const l=Math.min(drag.x0,x),t=Math.min(drag.y0,y);
        Object.assign(drag.ghost.style,{left:l*100+'%',top:t*100+'%',width:Math.abs(x-drag.x0)*100+'%',height:Math.abs(y-drag.y0)*100+'%'});
        return;
      }
      const f=fields.find(v=>v.id===drag.id);if(!f)return;
      const dx=x-drag.x0,dy=y-drag.y0,min=Fields.MIN_SIZE[f.type];
      if(drag.mode==='move'){f.x=Math.min(1-f.w,Math.max(0,drag.orig.x+dx));f.y=Math.min(1-f.h,Math.max(0,drag.orig.y+dy))}
      else{f.w=Math.min(1-f.x,Math.max(min,drag.orig.w+dx));f.h=Math.min(1-f.y,Math.max(min,drag.orig.h+dy))}
      const node=layer.querySelector('.we-box[data-id="'+f.id+'"]');
      if(node)Object.assign(node.style,{left:f.x*100+'%',top:f.y*100+'%',width:f.w*100+'%',height:f.h*100+'%'});
      mark();
    });
    const finish=event=>{
      if(!drag||drag.pointer!==event.pointerId)return;
      const d=drag;drag=null;d.ghost?.remove();
      if(d.mode!=='new'){fields=Fields.cleanFields(fields);return}
      const box=stageBox();
      if(fields.length>=Fields.MAX_FIELDS){say('That is the most boxes a worksheet can have ('+Fields.MAX_FIELDS+').',true);return}
      const k=KINDS[tool],type=tool;
      let x=Math.min(d.x0,d.x1),y=Math.min(d.y0,d.y1),w=Math.abs(d.x1-d.x0),h=Math.abs(d.y1-d.y0);
      // A click (or a tiny drag) makes a box of a usual size, with the click in its middle.
      if(w*box.width<8||h*box.height<8){
        w=k.w;h=type==='check'?k.w*box.width/Math.max(1,box.height):k.h;
        x=d.x0-w/2;y=d.y0-h/2;
      }else if(type==='check'){h=w*box.width/Math.max(1,box.height)}
      const field=Fields.cleanField({id:Fields.newId(),page,type,x,y,w,h,label:''});
      if(!field)return;
      fields.push(field);arm(null);mark();select(field.id);
      labelInput.focus();
    };
    layer.addEventListener('pointerup',finish);layer.addEventListener('pointercancel',finish);
    labelInput.addEventListener('input',()=>{
      const f=fields.find(x=>x.id===selected);if(!f)return;
      f.label=labelInput.value.slice(0,60);mark();
      const node=layer.querySelector('.we-box[data-id="'+f.id+'"]');
      if(node){const handle=node.querySelector('.we-handle');node.textContent=f.type==='check'?'':(KINDS[f.type].icon+' '+f.label);if(handle)node.append(handle);node.title=KINDS[f.type].name+(f.label?': '+f.label:'')}
    });
    function removeSelected(){
      if(!selected)return;
      fields=fields.filter(f=>f.id!==selected);selected=null;mark();paintBoxes();updateSelected();
    }
    function copySelected(){
      const f=fields.find(x=>x.id===selected);if(!f||fields.length>=Fields.MAX_FIELDS)return;
      const copy=Fields.cleanField({...f,id:Fields.newId(),x:Math.min(1-f.w,f.x+.02),y:Math.min(1-f.h,f.y+.03)});
      if(!copy)return;fields.push(copy);mark();select(copy.id);
    }
    root.addEventListener('keydown',event=>{
      event.stopPropagation();
      if(event.target.closest?.('input,textarea')){if(event.key==='Escape')event.target.blur();return}
      if(event.key==='Escape'){if(tool)arm(null);else select(null);return}
      const f=fields.find(x=>x.id===selected);if(!f)return;
      if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();removeSelected();return}
      const step=event.shiftKey?.02:.004,move={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[event.key];
      if(move){event.preventDefault();f.x=Math.min(1-f.w,Math.max(0,f.x+move[0]));f.y=Math.min(1-f.h,Math.max(0,f.y+move[1]));mark();paintBoxes()}
    });
    root.tabIndex=-1;

    async function doSave(thenSend){
      if(busy)return;
      const nameText=name.value.replace(/\s+/g,' ').trim().slice(0,100);
      if(!nameText){say('Type a name for the worksheet first.',true);name.focus();return}
      if(thenSend&&!fields.length&&!confirm('This worksheet has no answer boxes yet. Send it anyway?'))return;
      busy=true;save.disabled=send.disabled=true;say('Saving…');
      try{
        if(dirty||!savedResult){
          savedResult=await opts.onSave({bytes:Fields.writeFields(base,fields),fields:Fields.cleanFields(fields),name:nameText});
          dirty=false;
        }
        if(thenSend){say('Sending…');await opts.onSend?.(savedResult,nameText);say('✓ Sent to the class')}
        else say('✓ Saved in your PDF Library');
        if(thenSend&&savedResult)close(true);
      }catch(error){say(String(error?.message||error||'It could not be saved.').slice(0,160),true)}
      finally{busy=false;save.disabled=send.disabled=false}
    }
    function close(force){
      if(!force&&dirty&&!confirm('You have changes that are not saved. Close without saving?'))return;
      renderToken++;try{doc.destroy()}catch(_){}
      root.remove();document.removeEventListener('keydown',trap,true);
    }
    // The classroom's own key shortcuts must not run behind the editor.
    const trap=event=>{if(root.isConnected&&!root.contains(event.target)){event.stopPropagation()}};
    document.addEventListener('keydown',trap,true);
    window.addEventListener('beforeunload',event=>{if(root.isConnected&&dirty){event.preventDefault();event.returnValue=''}});

    document.body.append(root);
    paintBoxes();updateSelected();
    await render();
    root.focus();
    return true;
  }
  window.FTTWorksheetEditor={open};
})();
