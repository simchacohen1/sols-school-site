'use strict';
// Fill-in worksheets, the student's side: the answer boxes laid over one page of the PDF.
//   • A typed answer is an ordinary text box (right to left or left to right by what is typed, so Hebrew and English both work).
//   • A checkbox is a big button that ticks and unticks.
//   • A drawing area is a small canvas: draw with the mouse, a finger or a pen; 🧽 clears it.
// The boxes sit in their own layer above the page and above the drawing toolbar (which would otherwise catch every click),
// and move with the page when it is scrolled, zoomed or the window changes size.
// The rules (what a box is, what an answer may be) are in worksheet-fields-core.js.
(function(root){
  const Fields=root.FTTWorksheetFields;
  if(!Fields)return;
  const INK='#1d4ed8';
  const css=`
.ftt-ws-layer{position:fixed;z-index:2147483646;pointer-events:none;overflow:hidden}
.ftt-ws-box{position:absolute;box-sizing:border-box;pointer-events:auto;margin:0;padding:2px 6px;border:2px solid #3b82f6;border-radius:5px;background:rgba(219,234,254,.55);color:${INK};font-family:system-ui,"Segoe UI","Arial Hebrew",Arial,sans-serif;font-weight:600;line-height:1.25;resize:none;overflow:hidden}
.ftt-ws-box:focus,.ftt-ws-box:focus-within{outline:3px solid #1d4ed8;outline-offset:1px;background:rgba(255,255,255,.8)}
.ftt-ws-box.ftt-ws-done{border-color:#93c5fd;background:rgba(239,246,255,.3)}
.ftt-ws-box::placeholder{color:#64748b;font-weight:500;opacity:.8}
button.ftt-ws-box{cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center;color:${INK}}
.ftt-ws-draw{padding:0;touch-action:none;cursor:crosshair}
.ftt-ws-draw canvas{display:block;width:100%;height:100%;touch-action:none}
.ftt-ws-clear{position:absolute;right:3px;top:3px;min-width:30px;min-height:30px;border:1px solid #93c5fd;border-radius:8px;background:#fff;cursor:pointer;font-size:15px;line-height:1;padding:0}
.ftt-ws-hint{position:absolute;left:8px;top:6px;font:600 13px system-ui,sans-serif;color:#64748b;pointer-events:none}
`;
  let styled=false;
  function addStyle(){
    if(styled||typeof document==='undefined')return;styled=true;
    const node=document.createElement('style');node.textContent=css;document.head.append(node);
  }

  // opts: rect() = where the page picture is on the screen (or null); clip() = the part of the screen that shows pages;
  //       onChange(field) is called after every change the student makes.
  function createLayer(opts){
    addStyle();
    const layer=document.createElement('div');layer.className='ftt-ws-layer';layer.hidden=true;
    document.body.append(layer);
    let rows=[],answers=Fields.emptyAnswers(),page=0;

    function sizeText(el,boxW,boxH){
      // One line when the box is short, a paragraph when it is tall; the letters follow the box so they stay readable when zoomed.
      const single=boxH<46;
      el.style.fontSize=Math.round(Math.max(11,Math.min(28,single?boxH*.58:Math.min(boxW*.05,22))))+'px';
      el.style.paddingTop=single?Math.max(0,Math.round((boxH-parseFloat(el.style.fontSize)*1.25)/2-2))+'px':'3px';
    }
    function paintDraw(row){
      const canvas=row.canvas,box=row.el.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
      const w=Math.max(1,Math.round(box.width*dpr)),h=Math.max(1,Math.round(box.height*dpr));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      const ctx=canvas.getContext('2d');ctx.clearRect(0,0,w,h);
      ctx.strokeStyle=INK;ctx.lineWidth=Math.max(1.5,2*dpr);ctx.lineCap='round';ctx.lineJoin='round';
      const strokes=(answers.draw[row.field.id]||[]).concat(row.live?[row.live]:[]);
      for(const s of strokes){
        ctx.beginPath();
        s.p.forEach((pt,i)=>{const x=pt[0]*w,y=pt[1]*h;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)});
        if(s.p.length===1)ctx.lineTo(s.p[0][0]*w+.1,s.p[0][1]*h);
        ctx.stroke();
      }
      if(row.hint)row.hint.hidden=strokes.length>0;
    }
    function markDone(row){
      row.el.classList.toggle('ftt-ws-done',Fields.isAnswered(row.field,answers));
    }
    function reposition(){
      const clip=opts.clip?.(),r=opts.rect?.();
      if(!clip||!r||!rows.length||!clip.width){layer.hidden=true;return}
      layer.hidden=false;
      Object.assign(layer.style,{left:clip.left+'px',top:clip.top+'px',width:clip.width+'px',height:clip.height+'px'});
      for(const row of rows){
        const f=row.field,w=f.w*r.width,h=f.h*r.height;
        Object.assign(row.el.style,{left:(r.left-clip.left+f.x*r.width)+'px',top:(r.top-clip.top+f.y*r.height)+'px',width:w+'px',height:h+'px'});
        if(f.type==='text')sizeText(row.el,w,h);
        else if(f.type==='check')row.el.style.fontSize=Math.round(Math.max(14,Math.min(w,h)*.85))+'px';
        else paintDraw(row);
      }
    }
    function build(field){
      const row={field,el:null,canvas:null,live:null,hint:null};
      const label=field.label||(field.type==='text'?'Your answer':field.type==='check'?'Tick the box':'Draw here');
      if(field.type==='text'){
        const el=document.createElement('textarea');
        el.className='ftt-ws-box';el.setAttribute('dir','auto');el.setAttribute('aria-label',label);el.placeholder=field.label||'';
        el.rows=1;el.spellcheck=false;el.autocomplete='off';el.maxLength=Fields.MAX_TEXT;
        el.value=answers.text[field.id]||'';
        el.addEventListener('input',()=>{
          if(el.value.trim())answers.text[field.id]=el.value;else delete answers.text[field.id];
          markDone(row);opts.onChange?.(field);
        });
        row.el=el;
      }else if(field.type==='check'){
        const el=document.createElement('button');el.type='button';el.className='ftt-ws-box';el.setAttribute('role','checkbox');el.setAttribute('aria-label',label);
        const show=()=>{const on=answers.check[field.id]===true;el.setAttribute('aria-checked',String(on));el.textContent=on?'✔':''};
        show();
        el.addEventListener('click',()=>{if(answers.check[field.id])delete answers.check[field.id];else answers.check[field.id]=true;show();markDone(row);opts.onChange?.(field)});
        row.el=el;
      }else{
        const el=document.createElement('div');el.className='ftt-ws-box ftt-ws-draw';el.setAttribute('role','group');el.setAttribute('aria-label',label);
        const canvas=document.createElement('canvas'),hint=document.createElement('div');
        hint.className='ftt-ws-hint';hint.textContent='✏️ '+(field.label||'Draw here');
        const clear=document.createElement('button');clear.type='button';clear.className='ftt-ws-clear';clear.textContent='🧽';clear.title='Clear this drawing';clear.setAttribute('aria-label','Clear this drawing');
        clear.addEventListener('click',()=>{if(!answers.draw[field.id])return;delete answers.draw[field.id];paintDraw(row);markDone(row);opts.onChange?.(field)});
        let pointer=null;
        const point=event=>{const b=el.getBoundingClientRect();return[Math.min(1,Math.max(0,(event.clientX-b.left)/Math.max(1,b.width))),Math.min(1,Math.max(0,(event.clientY-b.top)/Math.max(1,b.height)))].map(v=>Math.round(v*1e3)/1e3)};
        canvas.addEventListener('pointerdown',event=>{
          if(event.button>0)return;
          event.preventDefault();pointer=event.pointerId;try{canvas.setPointerCapture(pointer)}catch(_){}
          row.live={p:[point(event)]};paintDraw(row);
        });
        canvas.addEventListener('pointermove',event=>{
          if(pointer!==event.pointerId||!row.live)return;
          const p=point(event),last=row.live.p[row.live.p.length-1];
          if(Math.abs(p[0]-last[0])+Math.abs(p[1]-last[1])<.003||row.live.p.length>=Fields.MAX_POINTS)return;
          row.live.p.push(p);paintDraw(row);
        });
        const finish=event=>{
          if(pointer!==event.pointerId)return;pointer=null;
          const stroke=row.live;row.live=null;
          if(stroke){
            const list=answers.draw[field.id]||(answers.draw[field.id]=[]);
            // The oldest line goes when there are too many, so drawing never stops working.
            list.push(stroke);while(list.length>Fields.MAX_STROKES)list.shift();
            markDone(row);opts.onChange?.(field);
          }
          paintDraw(row);
        };
        canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);
        el.append(canvas,hint,clear);row.canvas=canvas;row.hint=hint;row.el=el;
      }
      markDone(row);
      return row;
    }
    return{
      // Show the boxes of one page. `list` = all boxes, `data` = the answers object (kept and changed in place).
      show(list,data,pageNumber){
        answers=data;page=pageNumber;
        layer.replaceChildren();rows=[];
        for(const field of Fields.sortFields(Fields.onPage(list,pageNumber))){const row=build(field);rows.push(row);layer.append(row.el)}
        reposition();
      },
      reposition,
      count:()=>rows.length,
      focusFirst(){const el=rows[0]?.el;if(el&&el.focus)el.focus({preventScroll:true})},
      clear(){layer.replaceChildren();rows=[];layer.hidden=true},
      destroy(){layer.remove();rows=[]}
    };
  }
  root.FTTWorksheetFill={createLayer,INK};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.FTTWorksheetFill;
})(typeof window==='undefined'?globalThis:window);
