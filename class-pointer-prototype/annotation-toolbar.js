'use strict';
/* Fun Torah annotation toolbar: one shared overlay that sits on top of any screen.
   Tools: Pointer, Hand, Select, Highlighter, Text box, Shapes, Eraser and Pen.

   Who sees it
   • Students: nothing at all, unless a "reason" is on. "whiteboard" (the student's own whiteboard, or a worksheet
     they fill in) always gives the full toolbar. "sharing" (the student is sharing their screen) gives NO toolbar by
     default: sharing is for showing a program, not for drawing. It gives one only when the teacher has turned drawing
     on for that student (setStudentLevel: none, point, highlight or pen, the same per-student control the teacher uses
     for the lesson), and then only the tools that level allows. When every reason ends it disappears completely and
     all of its marks are removed. There is no other way for a student to open it.
   • Teachers (setRole('teacher')): the pencil button is always there. The toolbar opens by itself on the
     teacher whiteboard, while sharing, and when the teacher opens a student's shared screen large.

   Where marks go ("surfaces")
   The toolbar draws on the top surface in a small stack. The default surface is the whole browser window (marks
   stay on this page only; a shared screen shows them because they are on the screen). Other scripts push their
   own surface while it is in use:
   • student-boards.js  — the student's own whiteboard (marks become normal board lines the teacher sees live);
   • screen-annotate.js — a student's shared screen, open large on the teacher's page (marks are sent to that
                          student and appear on his own screen);
   • classroom-annotate.js — the teacher's Class Pointer lesson (the toolbar drives the lesson's own tools).

   Pass-through: while the toolbar is shrunk to the pencil, or the Hand or Pointer tool is chosen, this overlay
   catches no clicks at all, so the page underneath works normally.

   Extras a page can add (the Class Pointer lesson uses all of them, see classroom-annotate.js)
   • surface.variants — more kinds of one tool (pointer shapes, highlight box, triangle). A tool with kinds shows a
     small corner mark; clicking the chosen tool again opens a little menu beside the toolbar.
   • surface.delegate.clearMenu — Clear opens a little menu of choices instead of clearing right away.
   • surface.keys — one-letter keyboard shortcuts.
   • setActions(fn) — page buttons under the drawing tools (Students, Lesson, More...). A button may open a menu.

   Full screen: the browser hides everything outside the full-screen element, so the toolbar moves inside it.

   Marks: {id, tool, color, size, points:[{x,y}], text?}. x and y are 0..1 across and down the surface; size is a
   fraction of the surface width. tool is pen | highlight | rect | ellipse | line | arrow | text.
   Words the teacher types straight on a page (the whole-window surface) also carry px, their letter size in page pixels, so they
   grow and shrink with the page like the page's own words. */
(function(){
  if(window.FTTAnnotate)return;
  const ownSrc=document.currentScript?.src||'';
  const PALETTE=[['#1f2937','Black'],['#c62828','Red'],['#1d4ed8','Blue'],['#2e7d32','Green'],['#ef6c00','Orange'],['#7b1fa2','Purple'],['#fff176','Yellow'],['#ffffff','White']];
  const SIZE_SETS={pen:[.003,.006,.012],highlight:[.012,.02,.03],shape:[.003,.006,.012],text:[.02,.03,.045]};
  // The teacher's Text tool: Small, Medium and Large, as letter heights in pixels at normal zoom. Medium is the size of a worksheet's own
  // words. The choice is remembered for each teacher on this computer.
  const TEXT_PX=[12,16,24],TEXT_KEY='fttTextSize:';
  let textPxNow={uid:null,px:0};
  const teacherUid=()=>{try{return window.firebase?.auth?.().currentUser?.uid||''}catch{return ''}};
  function textPx(){
    const uid=teacherUid();
    if(textPxNow.px&&(textPxNow.uid===uid||!uid))return textPxNow.px;
    let saved=0;if(uid)try{saved=Number(localStorage.getItem(TEXT_KEY+uid))}catch{}
    const px=TEXT_PX.includes(saved)?saved:TEXT_PX[1];
    if(uid)textPxNow={uid,px};
    return px;
  }
  function saveTextPx(px){
    const uid=teacherUid();textPxNow={uid,px};
    if(uid)try{localStorage.setItem(TEXT_KEY+uid,String(px))}catch{}
    document.dispatchEvent(new CustomEvent('ftt-text-size',{detail:{px}}));
  }
  const KINDS=['pen','highlight','rect','ellipse','triangle','line','arrow','text'];
  // The Shapes menu: each closed shape twice, an outline and a filled one (the same menu the teacher's lesson has), then the line and the
  // arrow. A filled kind is the same shape drawn with fill:true.
  const SHAPES=[['rect','▭','Rectangle'],['rectf','▬','Filled rectangle'],['hlrect','▧','Highlight box'],['ellipse','◯','Circle'],['ellipsef','⬤','Filled circle'],['hlellipse','◉','Highlight ellipse'],['triangle','△','Triangle'],['trianglef','▲','Filled triangle'],['line','━','Line'],['arrow','➜','Arrow']];
  const CLOSED=['rect','ellipse','triangle'];
  // The Highlight tool's kinds: freehand, or a see-through box or ellipse (the same ones as in Shapes). They share the highlight color.
  const HIGHLIGHTS=[['highlight','🖍','Freehand'],['hlrect','▧','Box'],['hlellipse','◉','Ellipse']];
  // A menu choice as a mark: {tool, fill}.
  const shapeKind=id=>{if(id==='hlrect'||id==='hlellipse')return{tool:id==='hlrect'?'rect':'ellipse',fill:false,hl:true};const filled=/f$/.test(id)&&id!=='arrow';const tool=filled?id.slice(0,-1):id;return{tool:KINDS.includes(tool)?tool:'rect',fill:filled&&CLOSED.includes(tool)}};
  const TOOLS=[
    ['select','🖱️','Select','Click a mark to pick it. Drag to move it, drag a corner to resize it, click a color or a size to change it. Arrow keys move it 1 pixel (Shift: 10). Delete removes it. Double-click text to change it. Buttons and links on the page still work.'],
    ['pointer','🔴','Pointer','Use the page normally: click, type and scroll. Others see a dot where you point.'],
    ['highlight','🖍','Highlight','Highlight over words.'],
    ['text','T','Text','Click where the text should go, then type.'],
    ['shape','◻','Shapes','Drag to draw a rectangle, circle, line or arrow.'],
    ['eraser','🧽','Eraser','Drag over a mark to erase it.'],
    ['pen','✏️','Pen','Draw freehand.']];
  const CAPTURES=new Set(['select','highlight','text','shape','eraser','pen']);
  const MAX_TEXT=200,MAX_ITEMS_DEFAULT=200,MAX_POINTS_DEFAULT=600,HISTORY=40;
  // How the lines of a text mark line up inside its box (left is the usual, and is stored as nothing).
  const ALIGNS=['left','center','right'];
  const Z=2147483645;
  const round=v=>Math.round(v*1e4)/1e4;
  const clamp01=v=>Math.max(0,Math.min(1,v));
  const validPoint=p=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
  let seq=0;
  const newId=prefix=>(prefix||'a')+Date.now().toString(36)+'-'+(++seq).toString(36);

  // ---------- Shared drawing (also used by student-boards.js and screen-annotate.js) ----------
  // Checks a mark that came from somewhere else. Returns a clean copy or null.
  function cleanItem(raw,opts={}){
    if(!raw||typeof raw.id!=='string'||!/^[a-z0-9-]{2,44}$/i.test(raw.id))return null;
    if(opts.idPrefix&&raw.id[0]!==opts.idPrefix)return null;
    const tool=raw.tool==null?'pen':raw.tool;
    if(!KINDS.includes(tool)||typeof raw.color!=='string'||!/^#[0-9a-f]{6}$/i.test(raw.color))return null;
    if(!Number.isFinite(raw.size)||raw.size<.001||raw.size>.06)return null;
    const max=opts.maxPoints||MAX_POINTS_DEFAULT;
    if(!Array.isArray(raw.points)||!raw.points.length||raw.points.length>max||!raw.points.every(validPoint))return null;
    const out={id:raw.id,tool,color:raw.color.toLowerCase(),size:raw.size,points:raw.points.map(p=>({x:round(p.x),y:round(p.y)}))};
    if(['rect','ellipse','triangle','line','arrow'].includes(out.tool)){if(out.points.length!==2)return null}
    // A closed shape may be filled with its own color.
    if(raw.fill===true&&CLOSED.includes(out.tool))out.fill=true;
    // A highlight box / ellipse: see-through color, no outline.
    if(raw.hl===true&&(out.tool==='rect'||out.tool==='ellipse'))out.hl=true;
    if(tool==='text'){
      if(typeof raw.text!=='string'||!raw.text.trim()||raw.text.length>MAX_TEXT||out.points.length!==1)return null;
      out.text=raw.text;
      if(ALIGNS.includes(raw.align)&&raw.align!=='left')out.align=raw.align;
    }
    return out;
  }
  // Words: the font choices (the same as on the teacher's whiteboard) and the CSS font of one text mark.
  const TEXT_FONTS={
    sans:['Standard','Arial, "Segoe UI", sans-serif'],
    david:['David (Hebrew)','"David", "David CLM", "Times New Roman", serif'],
    frank:['Frank Ruehl (Hebrew)','"FrankRuehl", "Frank Ruehl CLM", "David", "Times New Roman", serif'],
    miriam:['Miriam (Hebrew)','"Miriam", "Miriam Libre", "Arial Hebrew", Arial, sans-serif'],
    serif:['Times','"Times New Roman", Times, serif'],
    mono:['Typewriter','"Courier New", "Miriam Fixed", monospace'],
    comic:['Handwriting','"Comic Sans MS", "Chalkboard SE", "Comic Neue", cursive']
  };
  // Words that show their trop. These are not in the font list: only words that came with trop have them. The fonts are Noto Serif
  // Hebrew (fonts/OFL-NotoSerifHebrew.txt); in a colored one only the trop has that color. The page is told where they are, and the
  // browser downloads one only when words on the page need it.
  const TROP_FONTS={trop:['With trop','FTT Trop','Regular'],tropblack:['With trop · black','FTT Trop Black','TropBlack'],tropblue:['With trop · blue','FTT Trop Blue','TropBlue'],troppurple:['With trop · purple','FTT Trop Purple','TropPurple'],tropbrown:['With trop · brown','FTT Trop Brown','TropBrown']};
  const known=(list,key)=>Object.prototype.hasOwnProperty.call(list,key);
  const isTextFont=key=>known(TEXT_FONTS,key)||known(TROP_FONTS,key);
  const familyOf=key=>known(TROP_FONTS,key)?'"'+TROP_FONTS[key][1]+'", "David Libre", "David", "Times New Roman", serif':(known(TEXT_FONTS,key)?TEXT_FONTS[key]:TEXT_FONTS.sans)[1];
  // plain: words a page made (a pasuk) in the regular weight, where nekudos are clearest. Bold on the strip still makes them bold.
  const textFontCss=(mark,px)=>(mark&&mark.bold===true?'bold ':mark&&mark.plain===true?'400 ':'600 ')+px+'px '+familyOf(mark&&mark.font);
  // The letter height of a text mark on a surface w pixels wide.
  const wordsPx=(s,w)=>Number.isFinite(s.px)?s.px:Math.max(9,s.size*w);
  // at(p) turns a 0..1 point into canvas pixels; w is the surface width in pixels.
  function drawItem(ctx,s,at,w){
    const tool=s.tool||'pen',pts=s.points;if(!pts||!pts.length)return;
    ctx.save();
    ctx.strokeStyle=s.color;ctx.fillStyle=s.color;ctx.lineCap='round';ctx.lineJoin='round';
    const lw=Math.max(1.5,s.size*w);ctx.lineWidth=lw;
    if(tool==='highlight')ctx.globalAlpha=.38;
    if(tool==='text'){
      const [x,y]=at(pts[0]),fs=wordsPx(s,w);
      ctx.font=textFontCss(s,fs);ctx.textBaseline='top';ctx.textAlign='left';
      const lines=String(s.text||'').split('\n').slice(0,8),share=s.align==='center'?.5:s.align==='right'?1:0;
      // The box is as wide as its longest line; the other lines sit left, centered or right inside it.
      const widest=share?Math.max(...lines.map(line=>ctx.measureText(line).width)):0;
      lines.forEach((line,i)=>ctx.fillText(line,x+(share?(widest-ctx.measureText(line).width)*share:0),y+i*fs*1.25));
    }else if(tool==='rect'||tool==='ellipse'||tool==='triangle'||tool==='line'||tool==='arrow'){
      const [x1,y1]=at(pts[0]),[x2,y2]=at(pts[pts.length-1]);ctx.beginPath();
      if(tool==='rect')ctx.rect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1));
      else if(tool==='ellipse')ctx.ellipse((x1+x2)/2,(y1+y2)/2,Math.abs(x2-x1)/2,Math.abs(y2-y1)/2,0,0,Math.PI*2);
      else if(tool==='triangle'){const left=Math.min(x1,x2),right=Math.max(x1,x2),top=Math.min(y1,y2),bottom=Math.max(y1,y2);ctx.moveTo((left+right)/2,top);ctx.lineTo(right,bottom);ctx.lineTo(left,bottom);ctx.closePath()}
      else{
        ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);
        if(tool==='arrow'){
          const a=Math.atan2(y2-y1,x2-x1),head=Math.max(10,lw*3.5);
          ctx.moveTo(x2,y2);ctx.lineTo(x2-head*Math.cos(a-.45),y2-head*Math.sin(a-.45));
          ctx.moveTo(x2,y2);ctx.lineTo(x2-head*Math.cos(a+.45),y2-head*Math.sin(a+.45));
        }
      }
      if(s.hl===true&&(tool==='rect'||tool==='ellipse')){ctx.globalAlpha=.35;ctx.fill()}
      else{if(s.fill===true&&CLOSED.includes(tool))ctx.fill();ctx.stroke()}
    }else{
      const xy=pts.map(at);
      if(xy.every(p=>p[0]===xy[0][0]&&p[1]===xy[0][1])){ctx.beginPath();ctx.arc(xy[0][0],xy[0][1],lw/2,0,Math.PI*2);ctx.fill()}
      else{
        ctx.beginPath();ctx.moveTo(xy[0][0],xy[0][1]);
        for(let i=1;i<xy.length-1;i++){const a=xy[i],b=xy[i+1];ctx.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2)}
        const last=xy[xy.length-1];ctx.lineTo(last[0],last[1]);ctx.stroke();
      }
    }
    ctx.restore();
  }
  const measurer=document.createElement('canvas').getContext('2d');
  if(ownSrc&&typeof FontFace!=='undefined'&&document.fonts)for(const [,family,file] of Object.values(TROP_FONTS)){
    try{document.fonts.add(new FontFace(family,'url('+new URL('fonts/NotoSerifHebrew-'+file+'.ttf',ownSrc).href+')',{weight:'400'}))}catch(_){}
  }
  // Box around a mark, in pixels of a surface w×h.
  function boxOf(s,w,h){
    const pts=s.points.map(p=>[p.x*w,p.y*h]);
    if(s.tool==='text'){
      const fs=wordsPx(s,w),lines=String(s.text||'').split('\n').slice(0,8);
      measurer.font=textFontCss(s,fs);
      const width=Math.max(8,...lines.map(l=>measurer.measureText(l).width));
      return{x1:pts[0][0],y1:pts[0][1],x2:pts[0][0]+width,y2:pts[0][1]+lines.length*fs*1.25};
    }
    const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),pad=Math.max(1.5,s.size*w)/2;
    return{x1:Math.min(...xs)-pad,y1:Math.min(...ys)-pad,x2:Math.max(...xs)+pad,y2:Math.max(...ys)+pad};
  }
  function segDist(px,py,ax,ay,bx,by){
    const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/len)):0;
    return Math.hypot(px-(ax+t*dx),py-(ay+t*dy));
  }
  // Is pixel point (px,py) on the mark? inside: a click anywhere inside a closed shape's box counts (Select).
  function hits(s,px,py,w,h,inside){
    if(s.clip&&(px<s.clip.left||px>s.clip.right||py<s.clip.top||py>s.clip.bottom))return false;   // scrolled out of sight
    const tool=s.tool||'pen',reach=Math.max(7,Math.max(1.5,s.size*w)/2+5),b=boxOf(s,w,h);
    if(px<b.x1-reach||px>b.x2+reach||py<b.y1-reach||py>b.y2+reach)return false;
    if(tool==='text')return true;
    const pts=s.points.map(p=>[p.x*w,p.y*h]);
    if(tool==='rect'||tool==='ellipse'||tool==='triangle'){
      if(inside||s.fill===true||s.hl===true)return true;
      const [a,c]=[pts[0],pts[1]];
      if(tool==='triangle'){
        const x1=Math.min(a[0],c[0]),x2=Math.max(a[0],c[0]),y1=Math.min(a[1],c[1]),y2=Math.max(a[1],c[1]),mid=(x1+x2)/2;
        return [[mid,y1,x2,y2],[x2,y2,x1,y2],[x1,y2,mid,y1]].some(e=>segDist(px,py,...e)<=reach);
      }
      if(tool==='rect'){
        const x1=Math.min(a[0],c[0]),x2=Math.max(a[0],c[0]),y1=Math.min(a[1],c[1]),y2=Math.max(a[1],c[1]);
        return [[x1,y1,x2,y1],[x2,y1,x2,y2],[x2,y2,x1,y2],[x1,y2,x1,y1]].some(e=>segDist(px,py,...e)<=reach);
      }
      const cx=(a[0]+c[0])/2,cy=(a[1]+c[1])/2,rx=Math.max(1,Math.abs(c[0]-a[0])/2),ry=Math.max(1,Math.abs(c[1]-a[1])/2);
      const d=Math.hypot((px-cx)/rx,(py-cy)/ry);return Math.abs(d-1)*Math.min(rx,ry)<=reach;
    }
    if(pts.length===1)return Math.hypot(px-pts[0][0],py-pts[0][1])<=reach;
    for(let i=1;i<pts.length;i++)if(segDist(px,py,pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1])<=reach)return true;
    return false;
  }

  // ---------- Changing a mark after it is drawn (Select) ----------
  // Pure helpers. pdf-mode.js uses the same ones for the teacher's lesson marks (FTTAnnotate.geometry).
  // Marks drawn from one end to the other are resized by their two ends; every other mark by the corners of its box.
  const END_TOOLS=['line','arrow','pen-arrow','underline'];
  // The handles of a mark, in 0..1: its two ends, or the four corners of its box. Text has none.
  function handlesOf(s){
    const pts=s&&s.points||[];if(pts.length<2||s.tool==='text')return [];
    if(END_TOOLS.includes(s.tool)&&pts.length===2)return [{id:'p0',x:pts[0].x,y:pts[0].y},{id:'p1',x:pts[1].x,y:pts[1].y}];
    const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);
    return [{id:'nw',x:x1,y:y1},{id:'ne',x:x2,y:y1},{id:'sw',x:x1,y:y2},{id:'se',x:x2,y:y2}];
  }
  // The mark's points after handle `id` is dragged to (x,y). The opposite corner (or the other end) stays put,
  // and a box can never be turned inside out or squeezed to nothing.
  function resizePoints(s,id,x,y){
    x=clamp01(x);y=clamp01(y);const pts=s.points;
    if(id==='p0'||id==='p1')return pts.map((p,i)=>i===(id==='p0'?0:1)?{x,y}:{x:p.x,y:p.y});
    const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys),MIN=.01;
    const west=id[1]==='w',north=id[0]==='n',ax=west?x2:x1,ay=north?y2:y1,ox=west?x1:x2,oy=north?y1:y2;
    const mx=west?Math.min(x,ax-MIN):Math.max(x,ax+MIN),my=north?Math.min(y,ay-MIN):Math.max(y,ay+MIN);
    const fx=Math.abs(ox-ax)<1e-6?null:(mx-ax)/(ox-ax),fy=Math.abs(oy-ay)<1e-6?null:(my-ay)/(oy-ay);
    return pts.map(p=>({x:clamp01(fx==null?p.x:ax+(p.x-ax)*fx),y:clamp01(fy==null?p.y:ay+(p.y-ay)*fy)}));
  }
  // The mark's points moved by (dx,dy), kept whole on the surface.
  function movePoints(s,dx,dy){
    const xs=s.points.map(p=>p.x),ys=s.points.map(p=>p.y);
    dx=Math.max(-Math.min(...xs),Math.min(1-Math.max(...xs),dx));dy=Math.max(-Math.min(...ys),Math.min(1-Math.max(...ys),dy));
    return s.points.map(p=>({x:p.x+dx,y:p.y+dy}));
  }
  // Which handle (if any) is within `reach` pixels of pixel point (px,py) on a surface w by h pixels.
  function handleAt(s,px,py,w,h,reach=11){
    return handlesOf(s).find(k=>Math.hypot(k.x*w-px,k.y*h-py)<=reach)||null;
  }
  const geometry={END_TOOLS,handlesOf,resizePoints,movePoints,handleAt};

  // ---------- Layers ----------
  // The list of marks is the pile: the last one is on top. `ids` are the marks to move (they keep their order among
  // themselves) and `how` is front | forward | backward | back. Returns the new list, or null when nothing would change.
  function reorder(list,ids,how){
    const want=new Set(ids),moving=list.filter(item=>want.has(item.id));
    if(!moving.length||moving.length===list.length)return null;
    let next;
    if(how==='front')next=list.filter(item=>!want.has(item.id)).concat(moving);
    else if(how==='back')next=moving.concat(list.filter(item=>!want.has(item.id)));
    else if(how==='forward'){next=list.slice();for(let i=next.length-2;i>=0;i--)if(want.has(next[i].id)&&!want.has(next[i+1].id))[next[i],next[i+1]]=[next[i+1],next[i]]}
    else if(how==='backward'){next=list.slice();for(let i=1;i<next.length;i++)if(want.has(next[i].id)&&!want.has(next[i-1].id))[next[i],next[i-1]]=[next[i-1],next[i]]}
    else return null;
    return next.every((item,i)=>item===list[i])?null:next;
  }

  // ---------- State ----------
  let role=null;                 // null | 'student' | 'teacher'
  let studentLevel='none';       // what the teacher allows this student off their own whiteboard: none | point | highlight | pen
  // The tools of each level on a student's own shared screen (a pen level also writes and erases).
  const LEVEL_TOOLS={none:[],point:['pointer'],highlight:['pointer','highlight'],pen:['select','pointer','highlight','text','shape','eraser','pen'],select:['select','pointer','highlight','text','shape','eraser','pen']};
  const reasons=new Set();       // 'sharing', 'whiteboard', ...
  const stack=[];                // surfaces pushed by other scripts (top = last)
  let mode='hidden';             // hidden | mini | open
  let autoOpened=false;
  const st={tool:'pointer',shape:'rect',variant:{},color:PALETTE[1][0],sizeIndex:1};
  const TOOL_ICON=Object.fromEntries(TOOLS.map(t=>[t[0],t[1]]));
  let actionsFn=null;            // page buttons under the tools (setActions)
  const toolColors={pen:PALETTE[1][0],highlight:PALETTE[6][0],shape:PALETTE[1][0],text:PALETTE[1][0]};
  const history=new Map();       // surface id -> [items snapshots]
  const seen=new WeakSet();     // surfaces that have been in use since they were pushed
  let selected=null,drag=null,draft=null,laser=null,editor=null,frame=0,lastSurface=null,lastRectKey='';
  const textFmt={size:0,bold:false,font:'sans'};    // what the next words typed look like (after the last change on the text strip)

  // The whole-window surface: marks stay on this page only.
  let wordsHolder=null,wordsScale=null;   // setWordsHolder: keeps typed words on the page under them, and says how enlarged that page is (interactive-words.js)
  const viewport={id:'viewport',idPrefix:'a',items:[],
    // A teacher's words are sized in page pixels here (see px at the top).
    get pagePixels(){return role==='teacher'},
    // A teacher's page keeps every tool. A student gets only the tools their level allows, and no greyed-out buttons.
    get defaultTool(){return 'pointer'},
    // (On the student's own whiteboard the whiteboard's own surface is on top; if it is ever not, they still have every tool.)
    get tools(){return role==='teacher'||ownDrawing()?undefined:LEVEL_TOOLS[studentLevel]},
    get hideUnused(){return role!=='teacher'&&!ownDrawing()},
    label:()=>role==='teacher'?'Drawing on your screen.':'Drawing on your screen. Your teacher sees it while you share.',
    rect:()=>({left:0,top:0,width:window.innerWidth,height:window.innerHeight}),
    getItems(){return this.items},setItems(list){this.items=list;holdWords()}};
  // The words being typed are held to the page too: a notice that pushes the page down while he types must not leave them behind.
  function holdWords(){try{wordsHolder?.(editor?.anchor?viewport.items.concat([editor.anchor]):viewport.items)}catch(e){console.warn('Drawing tools:',e)}}

  function surface(){
    for(let i=stack.length-1;i>=0;i--){const s=stack[i];let r=null;try{r=s.rect()}catch{}if(r&&r.width>4&&r.height>4)return s}
    return viewport;
  }
  const isDelegate=s=>!!s.delegate;
  function supports(s,tool){return !s.tools||s.tools.includes(tool)}
  // Kinds of one tool: [[id, icon, name], ...]. Shapes always have kinds; a surface may add its own for any tool.
  function variantsOf(s,tool){const v=s.variants&&s.variants[tool];return v&&v.length?v:tool==='shape'?SHAPES:tool==='highlight'?HIGHLIGHTS:null}
  const variantOf=tool=>tool==='shape'?st.shape:st.variant[tool];
  function setVariant(tool,id){if(tool==='shape')st.shape=id;else st.variant[tool]=id}
  // Undo history is kept per surface (and per student, for a student's screen).
  const hk=s=>{try{return s.historyKey?.()||s.id}catch{return s.id}};
  function itemsOf(s){try{return (s.getItems?.()||[]).slice()}catch{return[]}}
  function colorsOf(s){return s.colors||PALETTE}
  function sizesOf(s,tool){return s.sizes?.(tool)||SIZE_SETS[tool==='shape'?'shape':tool==='text'?'text':tool==='highlight'?'highlight':'pen']}
  // ---------- The teacher's Small / Medium / Large for words ----------
  // What a size in pixels is as a fraction of this surface: the real page, a board (its own sizes count in thousandths), or a screen 1280 wide.
  const wordsRef=s=>s.pagePixels?window.innerWidth:s.textFormat?1000:1280;
  const wordsSize=(s,px)=>round(px/wordsRef(s));
  // An Interactive shown enlarged: Small / Medium / Large there are that much bigger, so Medium is still the size of its own words.
  function wordsZoom(s,at){
    if(!s.pagePixels||!wordsScale)return 1;
    try{const r=s.rect(),z=wordsScale(r.left+at.x*r.width,r.top+at.y*r.height);return Number.isFinite(z)&&z>0?z:1}catch{return 1}
  }
  const pickedWordsItem=s=>st.tool==='select'&&selected&&!isDelegate(s)?itemsOf(s).find(i=>i.id===selected&&i.tool==='text')||null:null;
  // The size buttons are about words: the Text tool, or words picked with Select.
  const choosesWords=s=>role==='teacher'&&(st.tool==='text'||(isDelegate(s)?st.tool==='select'&&!!s.delegate.pickedText?.():!!pickedWordsItem(s)));
  function wordsPxNow(s){
    if(isDelegate(s))return s.delegate.textPx?.()||textPx();
    const item=pickedWordsItem(s);if(item)return Number.isFinite(item.px)?item.px/wordsZoom(s,item.points[0]):item.size*wordsRef(s);
    return s.textFormat&&textFmt.size?textFmt.size*wordsRef(s):textPx();
  }
  function pickWordsSize(px){
    const s=surface();
    if(st.tool==='select'){
      if(isDelegate(s))s.delegate.resizeText?.(px);
      else{const item=pickedWordsItem(s);if(item){const big=px*wordsZoom(s,item.points[0]);changeItem(s,item,{size:wordsSize(s,big),...(s.pagePixels?{px:big}:{})})}}
    }else{textFmt.size=0;saveTextPx(px)}
    sync();
  }
  function currentSize(s){if(role==='teacher'&&st.tool==='text'&&!isDelegate(s))return wordsSize(s,textPx());const list=sizesOf(s,st.tool);return list[Math.min(st.sizeIndex,list.length-1)]}
  // A student's own whiteboard or worksheet is on (any reason except sharing).
  function ownDrawing(){for(const name of reasons)if(name!=='sharing')return true;return false}
  // The teacher: always. A student: on their own whiteboard, or while sharing only when the teacher allowed drawing.
  function visible(){
    if(role==='teacher')return true;
    if(ownDrawing())return true;
    return reasons.has('sharing')&&studentLevel!=='none';
  }

  // ---------- DOM ----------
  const css=`
#fttAnnotate{position:fixed;inset:0;z-index:${Z};pointer-events:none;font:600 13px system-ui,"Segoe UI",sans-serif}
#fttAnnotate.fa-fly-open{z-index:2147483647}
#fttAnnotate .fa-tool[hidden]{display:none}
#fttAnnotate .fa-ico svg{display:block;width:1.15em;height:1.15em;margin:auto}
#fttAnnotate[hidden],#fttAnnotate [hidden]{display:none!important}
#fttAnnotate .fa-ink{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none}
#fttAnnotate .fa-capture{position:fixed;pointer-events:auto;touch-action:none;background:transparent}
#fttAnnotate .fa-capture[data-tool="pen"],#fttAnnotate .fa-capture[data-tool="highlight"],#fttAnnotate .fa-capture[data-tool="shape"]{cursor:crosshair}
#fttAnnotate .fa-capture[data-tool="text"]{cursor:text}
#fttAnnotate .fa-capture[data-tool="eraser"]{cursor:cell}
#fttAnnotate .fa-capture[data-tool="select"]{cursor:default}
#fttAnnotate .fa-bar{position:fixed;left:12px;top:50%;transform:translateY(-50%);pointer-events:auto;display:flex;flex-direction:column;align-items:center;gap:2px;padding:5px 5px;border-radius:16px;background:#fff;color:#1f2937;box-shadow:0 8px 30px #0f172a40,0 0 0 1px #0f172a1f;max-height:calc(100vh - 24px);overflow:auto;user-select:none}
#fttAnnotate .fa-grip{cursor:grab;color:#1e3a8a;font:800 13px system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;padding:0 0 3px;touch-action:none}
#fttAnnotate button{font:inherit;color:inherit;margin:0;box-shadow:none;text-transform:none;letter-spacing:normal}
#fttAnnotate .fa-tools{display:flex;flex-direction:column;align-items:center;gap:3px}
#fttAnnotate .fa-tool.fa-more::after{content:none}
#fttAnnotate .fa-tool{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;width:56px;min-height:40px;padding:2px 2px;border:0;border-radius:11px;background:transparent;cursor:pointer;line-height:1.05}
#fttAnnotate .fa-tool:hover:enabled{background:#eef2ff}
#fttAnnotate .fa-tool[aria-pressed="true"]{background:#2563eb;color:#fff;box-shadow:0 2px 0 #1e3a8a}
#fttAnnotate .fa-tool:disabled{opacity:.35;cursor:default}
#fttAnnotate .fa-ico{font-size:18px;line-height:20px}
#fttAnnotate .fa-tool[data-tool="text"] .fa-ico{font:800 20px Georgia,serif}
#fttAnnotate .fa-name{font-size:11px;font-weight:700;margin-top:1px}
#fttAnnotate .fa-sep{width:40px;height:1px;background:#e2e8f0;margin:3px 0;flex:none}
#fttAnnotate .fa-colors{display:grid;grid-template-columns:repeat(4,20px);gap:4px;padding:2px 0}
#fttAnnotate .fa-color{width:20px;height:20px;border-radius:50%;border:2px solid #cbd5e1;background:var(--c);padding:0;cursor:pointer}
#fttAnnotate .fa-colors.fa-many{grid-template-columns:repeat(4,20px);gap:4px}
#fttAnnotate .fa-colors.fa-many .fa-color{width:20px;height:20px}
#fttAnnotate .fa-custom{position:relative;box-sizing:border-box;display:block;overflow:hidden;background:conic-gradient(#f44336,#ffeb3b,#4caf50,#00bcd4,#3f51b5,#e91e63,#f44336)}
#fttAnnotate .fa-custom[data-active=true]{background:var(--c)}
#fttAnnotate .fa-custom input{position:absolute;inset:-6px;width:calc(100% + 12px);height:calc(100% + 12px);opacity:0;cursor:pointer;padding:0;border:0}
#fttAnnotate .fa-shapestyle{display:flex;flex-direction:column;gap:3px}
#fttAnnotate .fa-ctx{position:fixed;pointer-events:auto;min-width:190px;padding:5px;border-radius:12px;background:#fff;color:#1f2937;box-shadow:0 8px 30px #0f172a40,0 0 0 1px #0f172a1f}
#fttAnnotate .fa-ctx-item{display:block;width:100%;margin:0;padding:8px 12px;border:0;border-radius:8px;background:transparent;color:inherit;font:700 14px system-ui,"Segoe UI",sans-serif;text-align:left;cursor:pointer}
#fttAnnotate .fa-ctx-item:hover:not(:disabled),#fttAnnotate .fa-ctx-item:focus-visible{background:#e8f0ff;outline:none}
#fttAnnotate .fa-ctx-item:disabled{opacity:.4;cursor:default}
#fttAnnotate .fa-ctx-sep{height:1px;margin:4px 6px;background:#e2e8f0}
#fttAnnotate .fa-style[aria-pressed=true]{background:#dbe7ff;border-color:#2563eb}
#fttAnnotate .fa-color[aria-pressed="true"]{outline:3px solid #3b82f6;outline-offset:1px}
#fttAnnotate .fa-sizes{display:flex;gap:2px;flex-wrap:wrap;justify-content:center;width:62px}
#fttAnnotate .fa-colors::before,#fttAnnotate .fa-sizes::before{grid-column:1/-1;width:100%;text-align:center;font-size:11px;font-weight:700;color:#475569}
#fttAnnotate .fa-colors::before{content:"Color"}
#fttAnnotate .fa-sizes::before{content:"Thickness"}
#fttAnnotate .fa-sizes.fa-words::before{content:"Text size"}
#fttAnnotate .fa-sizes.fa-words .fa-size{width:19px;font-weight:800;color:#1f2937}
#fttAnnotate .fa-size{width:17px;height:24px;border:0;border-radius:6px;background:transparent;display:grid;place-items:center;cursor:pointer;padding:0}
#fttAnnotate .fa-size i{display:block;width:var(--d);height:var(--d);border-radius:50%;background:#1f2937}
#fttAnnotate .fa-size[aria-pressed="true"]{background:#dbeafe}
#fttAnnotate .fa-small{width:54px;min-height:30px;border:0;border-radius:9px;background:transparent;cursor:pointer;font-size:12px;font-weight:700}
#fttAnnotate .fa-small:hover:enabled{background:#f1f5f9}
#fttAnnotate .fa-small:disabled{opacity:.35;cursor:default}
#fttAnnotate .fa-min{background:#f1f5f9}
#fttAnnotate .fa-undo,#fttAnnotate .fa-clear,#fttAnnotate .fa-act{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2px 1px;line-height:1.1}
#fttAnnotate .fa-clear{width:54px;min-height:40px}
#fttAnnotate .fa-clear .fa-al{font-size:11px}
#fttAnnotate .fa-undo{width:56px;min-height:50px;margin:2px 0 0;border-radius:12px;background:#2563eb;color:#fff;box-shadow:0 2px 0 #1e3a8a}
#fttAnnotate .fa-undo:hover:enabled{background:#1d4ed8}
#fttAnnotate .fa-undo:disabled{opacity:.5;background:#64748b;box-shadow:none}
#fttAnnotate .fa-undo .fa-ai{font-size:26px;line-height:28px}
#fttAnnotate .fa-undo .fa-al{font-size:12px;font-weight:800}
#fttAnnotate .fa-actions{position:fixed;pointer-events:auto;box-sizing:border-box;display:flex;flex-direction:row;flex-wrap:wrap;align-items:flex-end;justify-content:flex-start;gap:4px 10px;min-height:66px;padding:5px 10px;border-radius:14px;background:#fff;color:#1f2937;box-shadow:0 4px 18px #0f172a30,0 0 0 1px #0f172a1f;user-select:none}
#fttAnnotate .fa-actions .fa-act{flex:none;width:auto;min-width:56px;min-height:44px;padding:2px 8px;border-radius:10px}
#fttAnnotate .fa-actions .fa-act .fa-al{font-size:12px;white-space:nowrap}
#fttAnnotate .fa-actions .fa-act .fa-ai{font-size:18px;line-height:20px}
#fttAnnotate .fa-act.fa-primary{background:#ffd60a;color:#17233b;box-shadow:inset 0 0 0 2px #17233b}
#fttAnnotate .fa-act.fa-primary:hover:enabled{background:#ffe45c}
#fttAnnotate .fa-act.fa-danger{background:#dc2626;color:#fff}
#fttAnnotate .fa-act[aria-pressed="true"]{box-shadow:inset 0 0 0 2px #3b82f6}
#fttAnnotate .fa-group{display:flex;flex-direction:column;gap:1px;padding-right:10px;border-right:1px solid #e2e8f0}
#fttAnnotate .fa-group:last-of-type{border-right:0}
#fttAnnotate .fa-group-title{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:#64748b;padding-left:4px}
#fttAnnotate .fa-group-row{display:flex;flex-wrap:nowrap;align-items:center;gap:3px}
#fttAnnotate .fa-spacer{flex:1 1 8px;min-width:4px}
#fttAnnotate .fa-actions .fa-act.fa-chip{min-width:34px;width:34px;padding:2px 0;border-radius:9px;background:#f1f5f9;font-weight:800}
#fttAnnotate .fa-actions .fa-act.fa-chip[aria-pressed="true"]{background:#dbeafe;color:#1e3a8a;box-shadow:inset 0 0 0 2px #3b82f6}
#fttAnnotate .fa-actions .fa-act.fa-step{min-width:34px;width:34px;padding:2px 0}
#fttAnnotate .fa-actions .fa-act.fa-plain{min-width:0;padding:2px 6px;pointer-events:none;background:transparent;font-weight:700}
#fttAnnotate .fa-actions .fa-act.fa-plain .fa-al{font-size:13px}
#fttAnnotate .fa-actions{align-items:center;flex-wrap:wrap}
#fttAnnotate .fa-actions .fa-act .fa-ai{font-size:22px;line-height:24px}
#fttAnnotate .fa-actions .fa-act .fa-al{font-size:12px;font-weight:700}
#fttAnnotate .fa-pagebox{display:inline-flex;align-items:center;gap:6px;font-size:16px;font-weight:800;color:#334155}
#fttAnnotate .fa-pagebox input{box-sizing:border-box;width:64px;height:44px;padding:0 6px;border-radius:10px;border:2px solid #94a3b8;background:#fff;color:#172033;font-size:20px;font-weight:800;text-align:center}
#fttAnnotate .fa-pagebox input:focus{outline:3px solid #3b82f6;outline-offset:1px}
#fttAnnotate .fa-actions .fa-act[data-action="quick-stop"]{min-width:128px;background:#dc2626;color:#fff;box-shadow:none}
#fttAnnotate .fa-actions .fa-act[data-action="quick-stop"]:hover:enabled{background:#b91c1c}
#fttAnnotate .fa-actions .fa-act[data-action="quick-stop"].fa-go{background:#16a34a;color:#fff;box-shadow:inset 0 0 0 2px #166534}
#fttAnnotate .fa-actions .fa-act[data-action="quick-stop"].fa-go:hover:enabled{background:#15803d}
#fttAnnotate .fa-actions .fa-act.fa-main{background:#eef4ff;box-shadow:inset 0 0 0 1px #bfd2f7}
#fttAnnotate .fa-tool .fa-ai{font-size:19px;line-height:22px}
#fttAnnotate .fa-tool .fa-al{font-size:11px;font-weight:700;margin-top:1px}
#fttAnnotate .fa-act.fa-danger{background:#dc2626;color:#fff}
#fttAnnotate .fa-act.fa-danger:hover:enabled{background:#b91c1c}
#fttAnnotate .fa-act[aria-pressed="true"]{box-shadow:inset 0 0 0 2px #3b82f6}
#fttAnnotate .fa-badge{position:absolute;top:-3px;right:-3px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:#dc2626;color:#fff;font-size:10px;line-height:17px;text-align:center;box-shadow:0 0 0 2px #fff}
#fttAnnotate .fa-fly{position:fixed;pointer-events:auto;display:flex;flex-wrap:wrap;gap:4px;max-width:min(300px,calc(100vw - 90px));max-height:calc(100vh - 12px);overflow:auto;padding:5px;border-radius:12px;background:#fff;color:#1f2937;box-shadow:0 8px 30px #0f172a40,0 0 0 1px #0f172a1f}
#fttAnnotate .fa-fly button{position:relative;min-width:42px;height:38px;padding:0 6px;border:0;border-radius:9px;background:transparent;font-size:18px;cursor:pointer}
#fttAnnotate .fa-fly button:hover:enabled{background:#eef2ff}
#fttAnnotate .fa-fly button:disabled{opacity:.4;cursor:default}
#fttAnnotate .fa-fly button[aria-pressed="true"]{background:#dbeafe;box-shadow:inset 0 0 0 2px #3b82f6}
#fttAnnotate .fa-fly.fa-tiles{display:grid;grid-template-columns:repeat(var(--cols,3),112px);gap:8px;padding:10px;max-width:none;max-height:calc(100vh - 12px);overflow:visible;border-radius:14px}
#fttAnnotate .fa-fly.fa-tiles button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:112px;height:84px;min-width:0;padding:6px;border-radius:12px;background:#f1f5f9;font-size:14px;font-weight:700;line-height:1.15;text-align:center;white-space:normal}
#fttAnnotate .fa-fly.fa-tiles button:hover:enabled{background:#e0e7ff}
#fttAnnotate .fa-fly.fa-tiles button[aria-pressed="true"]{background:#2563eb;color:#fff}
#fttAnnotate .fa-fly.fa-tiles .fa-ai{font-size:28px;line-height:32px;width:auto}
#fttAnnotate .fa-fly.fa-tiles .fa-al{font-size:13px}
#fttAnnotate .fa-fly.fa-tiles .fa-danger{color:#b91c1c}
#fttAnnotate .fa-fly.fa-tiles small{grid-column:1/-1;padding:2px 4px 0}
#fttAnnotate .fa-fly.fa-list{flex-direction:column;flex-wrap:nowrap;gap:2px;padding:6px;width:max-content;min-width:200px}
#fttAnnotate .fa-fly.fa-list button{display:flex;align-items:center;gap:8px;width:100%;height:auto;min-height:38px;padding:6px 10px;font-size:14px;font-weight:700;text-align:left;flex:none}
#fttAnnotate .fa-fly.fa-list .fa-ai{width:22px;text-align:center;flex:none}
#fttAnnotate .fa-fly.fa-list .fa-danger{color:#b91c1c}
#fttAnnotate .fa-fly small{padding:7px 10px 2px;color:#64748b;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em}
#fttAnnotate .fa-textbar{position:fixed;pointer-events:auto;z-index:3;display:flex;flex-wrap:wrap;align-items:center;gap:6px;max-width:min(780px,calc(100vw - 16px));padding:6px 8px;border-radius:12px;background:#101827f2;color:#fff;font:700 13px system-ui,"Segoe UI",sans-serif;box-shadow:0 8px 28px #0006}
#fttAnnotate .fa-tb-label{color:#cbd5e1;font-size:12px}
#fttAnnotate .fa-tb-size{min-width:30px;text-align:center;font-size:14px}
#fttAnnotate .fa-tb{min-width:36px;min-height:34px;padding:0 9px;border:1px solid #475569;border-radius:8px;background:#1f2a44;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer}
#fttAnnotate .fa-tb:hover{background:#2c3a5c}
#fttAnnotate .fa-tb[aria-pressed="true"]{background:#fff;color:#1d4ed8;border-color:#fff}
#fttAnnotate .fa-tb-bold{font-family:Georgia,serif;font-weight:900}
#fttAnnotate .fa-tb-font{min-height:34px;max-width:132px;padding:0 6px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#172033;font:600 13px system-ui,sans-serif}
#fttAnnotate .fa-tb-colors{display:inline-flex;flex-wrap:wrap;gap:3px;max-width:200px}
#fttAnnotate .fa-tb-swatch{width:20px;height:20px;padding:0;border-radius:50%;border:2px solid #fff;cursor:pointer;box-shadow:0 0 0 1px #0006}
#fttAnnotate .fa-tb-swatch[aria-pressed="true"]{outline:3px solid #60a5fa;outline-offset:1px}
#fttAnnotate .fa-tip{position:fixed;pointer-events:none;max-width:260px;padding:6px 10px;border-radius:10px;background:#0f172a;color:#fff;font-size:12px;box-shadow:0 4px 14px #0004}
#fttAnnotate .fa-pencil{position:fixed;left:12px;top:calc(50% - 26px);pointer-events:auto;width:52px;height:52px;border-radius:50%;border:3px solid #fff;background:#2563eb;color:#fff;font-size:24px;line-height:1;cursor:grab;box-shadow:0 6px 22px #0f172a55;display:grid;place-items:center;touch-action:none;user-select:none}
#fttAnnotate .fa-pencil:hover{background:#1d4ed8}
#fttAnnotate .fa-pencil.dragging{cursor:grabbing}
#fttAnnotate .fa-editor{position:fixed;pointer-events:auto;min-width:120px;min-height:1.4em;margin:0;padding:2px 4px;border:2px dashed #3b82f6;border-radius:4px;background:#ffffffd9;resize:none;overflow:hidden;font-family:Arial,"Segoe UI",sans-serif;font-weight:600;line-height:1.25;outline:none;unicode-bidi:plaintext}
#fttAnnotate.fa-labeled .fa-bar{top:98px;transform:none;max-height:calc(100vh - 110px)}
#fttAnnotate.fa-two .fa-tools{display:grid;grid-template-columns:repeat(2,56px);gap:1px 4px}
#fttAnnotate.fa-two .fa-bar{padding:5px 8px}
#fttAnnotate.fa-two .fa-undo{width:100%}
#fttAnnotate.fa-compact .fa-tools{display:grid;grid-template-columns:repeat(2,30px);gap:2px}
#fttAnnotate.fa-compact .fa-tool{width:30px;min-height:30px;padding:2px}
#fttAnnotate.fa-compact .fa-name{display:none}
#fttAnnotate.fa-compact .fa-colors{grid-template-columns:repeat(3,18px);gap:4px}
#fttAnnotate.fa-compact .fa-color{width:18px;height:18px}
#fttAnnotate.fa-compact .fa-clear{min-height:34px}
#fttAnnotate.fa-compact .fa-undo{min-height:46px}
#fttAnnotate.fa-compact .fa-act.fa-primary{min-height:40px}
@media print{#fttAnnotate{display:none!important}}`;
  const root=document.createElement('div');root.id='fttAnnotate';root.hidden=true;root.setAttribute('data-ftt-annotate','');
  // Pages that host the toolbar inside their own lesson area (full screen) treat it as a control, not as lesson content.
  root.dataset.stageUi='true';
  const ink=document.createElement('canvas');ink.className='fa-ink';ink.setAttribute('aria-hidden','true');
  const capture=document.createElement('div');capture.className='fa-capture';capture.hidden=true;
  capture.setAttribute('aria-label','Drawing area');
  const bar=document.createElement('div');bar.className='fa-bar';bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Drawing tools');bar.setAttribute('aria-orientation','vertical');
  const grip=document.createElement('div');grip.className='fa-grip';grip.textContent='Draw';grip.title='Draw: drag to move the toolbar';
  const pencil=document.createElement('button');pencil.type='button';pencil.className='fa-pencil';pencil.textContent='✏️';
  pencil.title='Open drawing tools (drag to move)';pencil.setAttribute('aria-label','Open drawing tools');
  const fly=document.createElement('div');fly.className='fa-fly';fly.hidden=true;fly.setAttribute('role','group');fly.setAttribute('aria-label','More choices');
  const tip=document.createElement('div');tip.className='fa-tip';tip.hidden=true;tip.setAttribute('role','status');
  const btn=(cls,html,title,on)=>{const b=document.createElement('button');b.type='button';b.className=cls;if(html!=null)b.innerHTML=html;b.title=title;b.setAttribute('aria-label',title);b.addEventListener('click',on);return b};
  const toolButtons=new Map();
  const toolBox=document.createElement('div');toolBox.className='fa-tools';
  for(const [tool,icon,name,help] of TOOLS){
    const b=btn('fa-tool','<span class="fa-ico"></span><span class="fa-name"></span>',name+': '+help,()=>chooseTool(tool,true));
    b.dataset.tool=tool;b.querySelector('.fa-ico').textContent=icon;b.querySelector('.fa-name').textContent=name;
    toolBox.append(b);toolButtons.set(tool,b);
  }
  // A button with an icon and a short name: the small toolbar buttons and every row of a little menu.
  function itemButton(item,cls,on){
    const b=btn(cls+(item.danger?' fa-danger':'')+(item.primary?' fa-primary':'')+(item.cls?' '+item.cls:''),'<span class="fa-ai"></span><span class="fa-al"></span>',item.title||item.label||'',on);
    b.querySelector('.fa-ai').textContent=item.icon||'';b.querySelector('.fa-al').textContent=item.label||'';
    // A screen reader says what the button shows; the longer title is the hover tip.
    if(item.label&&item.title&&!item.title.toLowerCase().includes(item.label.toLowerCase()))b.setAttribute('aria-label',item.label+': '+item.title);
    if(item.id)b.dataset.action=item.id;b.disabled=!!item.disabled;
    if(item.pressed!=null)b.setAttribute('aria-pressed',String(!!item.pressed));
    if(item.badge){const s=document.createElement('span');s.className='fa-badge';s.textContent=item.badge;b.append(s)}
    return b;
  }
  const sep1=document.createElement('div');sep1.className='fa-sep';
  const colorBox=document.createElement('div');colorBox.className='fa-colors';colorBox.setAttribute('role','group');colorBox.setAttribute('aria-label','Color');
  // A color of your own: a small button that opens the browser's color picker.
  const customBtn=document.createElement('label');customBtn.className='fa-color fa-custom';customBtn.title='Custom color';customBtn.setAttribute('aria-label','Custom color');customBtn.dataset.color='custom';
  const customInput=document.createElement('input');customInput.type='color';customInput.value='#e91e63';customInput.setAttribute('aria-label','Pick a custom color');
  customBtn.append(customInput);
  customInput.addEventListener('input',()=>pickColor(customInput.value.toLowerCase()));
  const sizeBox=document.createElement('div');sizeBox.className='fa-sizes';sizeBox.setAttribute('role','group');sizeBox.setAttribute('aria-label','Size');
  const sep2=document.createElement('div');sep2.className='fa-sep';
  // Undo is big and always at the top of the toolbar; Clear sits below the colors and sizes.
  const undoBtn=itemButton({icon:'↶',label:'Undo',title:'Undo my last change'},'fa-small fa-undo',()=>undo());
  const clearBtn=itemButton({icon:'🗑',label:'Clear',title:'Erase all my marks here'},'fa-small fa-clear',()=>clearClick());
  // The class buttons (Students, Save, Send, Poll...) are a row of their own along the top of the board, not part of the tool column.
  const actionBox=document.createElement('div');actionBox.className='fa-actions';actionBox.hidden=true;actionBox.setAttribute('role','toolbar');actionBox.setAttribute('aria-label','Class actions');
  let hidePencil=false;          // setHidePencil: a page that never wants the floating pencil
  let extraFn=null;               // setToolActions: extra buttons in the tool column (Insert)
  let actionsAnchor=null;        // setActions: where the row goes ({left,top,width} of the board), or null for the top of the screen
  const minBtn=btn('fa-small fa-min','➖ Hide','Shrink the toolbar to a pencil button. Clicks go to the page.',()=>minimize());
  // A picked shape: outline or filled (shown only with Select while a shape is picked).
  const styleBox=document.createElement('div');styleBox.className='fa-shapestyle';styleBox.setAttribute('role','group');styleBox.setAttribute('aria-label','The picked shape: outline or filled');styleBox.hidden=true;
  // A picked shape of the toolbar's own marks (a whiteboard, a worksheet): its two icons and whether it is filled now. A picture is not a shape.
  function pickedItemShape(s){
    const item=selected&&itemsOf(s).find(i=>i.id===selected);
    if(!item||!CLOSED.includes(item.tool)||item.image||item.hl)return null;
    const pair={rect:['▭','▬'],ellipse:['◯','⬤'],triangle:['△','▲']}[item.tool];
    return{outline:pair[0],filled:pair[1],filledNow:item.fill===true};
  }
  function setPickedShape(filled){
    const now=surface();
    if(isDelegate(now)){now.delegate.setShapeStyle?.(filled);sync();return}
    const item=selected&&itemsOf(now).find(i=>i.id===selected);
    if(item&&CLOSED.includes(item.tool)&&!item.image&&(item.fill===true)!==!!filled)changeItem(now,item,{fill:filled?true:undefined})
    sync();
  }
  const outlineBtn=btn('fa-small fa-act fa-style','<span class="fa-ai"></span><span class="fa-al">Outline</span>','Outline: only the line',()=>setPickedShape(false));
  const filledBtn=btn('fa-small fa-act fa-style','<span class="fa-ai"></span><span class="fa-al">Filled</span>','Filled with its color',()=>setPickedShape(true));
  styleBox.append(outlineBtn,filledBtn);
  // Words: left, center or right (a surface that says `arrange` has it). Marks: bring forward or send back, in the same pile.
  let textAlign='left';
  const alignBox=document.createElement('div');alignBox.className='fa-shapestyle fa-alignbox';alignBox.setAttribute('role','group');alignBox.setAttribute('aria-label','Line up the words');alignBox.hidden=true;
  const alignBtns=new Map();
  for(const [id,icon,name] of [['left','⯇','Left'],['center','☰','Center'],['right','⯈','Right']]){
    const b=btn('fa-small fa-act fa-style','<span class="fa-ai"></span><span class="fa-al"></span>','Line the words up on the '+name.toLowerCase()+(id==='center'?' (centered)':''),()=>setAlign(id));
    b.querySelector('.fa-ai').textContent=icon;b.querySelector('.fa-al').textContent=name;alignBox.append(b);alignBtns.set(id,b);
  }
  const LAYERS=[['front','⤒','To front','Bring to front: above everything else'],['forward','↑','Forward','Bring forward: one layer up'],['backward','↓','Backward','Send backward: one layer down'],['back','⤓','To back','Send to back: below everything else']];
  const layerBox=document.createElement('div');layerBox.className='fa-shapestyle fa-layerbox';layerBox.setAttribute('role','group');layerBox.setAttribute('aria-label','Layer: which mark is on top');layerBox.hidden=true;
  for(const [how,icon,name,title] of LAYERS){
    const b=btn('fa-small fa-act','<span class="fa-ai"></span><span class="fa-al"></span>',title,()=>arrangeSelected(how));
    b.querySelector('.fa-ai').textContent=icon;b.querySelector('.fa-al').textContent=name;layerBox.append(b);
  }
  bar.append(grip,toolBox,sep1,colorBox,sizeBox,styleBox,alignBox,layerBox,sep2,undoBtn,clearBtn,minBtn);
  root.append(ink,capture,fly,bar,actionBox,pencil,tip);
  pencil.addEventListener('click',()=>openBar());
  // Clicks and mouse moves on the toolbar never reach the page or the lesson underneath.
  for(const node of [bar,actionBox,pencil,fly])for(const type of ['pointerdown','pointermove','pointerup','click','dblclick','wheel','contextmenu'])node.addEventListener(type,e=>e.stopPropagation());

  // The toolbar lives on the page. While something is in real full screen the browser hides everything outside
  // that element, so the toolbar moves inside it and comes back afterwards.
  function host(){
    const f=document.fullscreenElement;
    return f&&!root.contains(f)&&!/^(VIDEO|IFRAME|CANVAS|IMG|OBJECT|EMBED)$/.test(f.tagName)?f:document.body;
  }
  function mount(){
    if(!document.body)return;
    if(!document.getElementById('fttAnnotateCss')){
      const style=document.createElement('style');style.id='fttAnnotateCss';style.textContent=css;
      (document.head||document.documentElement).append(style);
    }
    const home=host();if(root.parentNode!==home)home.append(root);
  }
  document.addEventListener('fullscreenchange',()=>sync());

  // ---------- Little menus beside the toolbar: kinds of a tool, Clear choices, page button menus ----------
  // An item: {id?, icon?, label?, title?, onClick?, heading?, danger?, primary?, pressed?, disabled?, badge?, hidden?, keepOpen?}
  let flyOpen=null,flySig='';    // flyOpen: {key, anchor(), items(), list}
  function listOf(value,arg){
    try{return ((typeof value==='function'?value(arg):value)||[]).filter(i=>i&&!i.hidden)}catch(e){console.warn('Drawing tools:',e);return[]}
  }
  const itemSig=list=>list.map(i=>[i.spacer,i.cls,i.order,i.id,i.icon,i.label,i.title,i.heading,!!i.disabled,i.pressed,!!i.danger,!!i.primary,i.badge||'',!!i.items].join('~')).join('|');
  function runItem(item){try{item.onClick?.()}catch(e){console.warn('Drawing tools:',e)}}
  function closeFly(){flyOpen=null;flySig='';fly.hidden=true;root.classList.remove('fa-fly-open')}
  // Opens a menu; asking for the menu that is already open closes it.
  function openFly(key,anchor,items,list,anyMode){
    if(flyOpen&&flyOpen.key===key)return closeFly();
    flyOpen={key,anchor,items,list:list||false,anyMode:!!anyMode};flySig='';renderFly();
  }
  function renderFly(){
    if(!flyOpen)return;
    const items=listOf(flyOpen.items),anchor=flyOpen.anchor();
    if((mode!=='open'&&!flyOpen.anyMode)||!items.length||!anchor||!anchor.isConnected)return closeFly();
    const sig=flyOpen.key+'#'+itemSig(items);
    if(sig!==flySig){
      flySig=sig;fly.className='fa-fly'+(flyOpen.list==='tiles'?' fa-tiles':flyOpen.list?' fa-list':'');
      fly.style.setProperty('--cols',String(Math.max(1,Math.min(3,items.filter(i=>!i.heading).length))));
      fly.replaceChildren(...items.map(item=>{
        if(item.heading){const h=document.createElement('small');h.textContent=item.heading;return h}
        return itemButton(item,'',()=>{if(!item.keepOpen)closeFly();runItem(item);sync()});
      }));
    }
    // On top of everything while the menu is open (a page's own bars may sit one layer above the toolbar).
    fly.hidden=false;root.classList.add('fa-fly-open');placeFly();
  }
  function placeFly(){
    if(fly.hidden||!flyOpen)return;
    const anchor=flyOpen.anchor();if(!anchor)return;
    const r=anchor.getBoundingClientRect(),b=bar.getBoundingClientRect(),w=fly.offsetWidth||190,h=fly.offsetHeight||40;
    const place=(left,top)=>{fly.style.left=Math.round(Math.max(4,Math.min(left,window.innerWidth-w-6)))+'px';fly.style.top=Math.round(Math.max(4,Math.min(top,window.innerHeight-h-6)))+'px'};
    // A bottom-bar button: the panel opens just above it. A top-bar button: just under it.
    // (above the whole bar, which may have wrapped to two rows)
    if(actionBox.contains(anchor)){place(r.left,actionBox.getBoundingClientRect().top-h-8);return}
    if(!bar.contains(anchor)){place(r.left,r.bottom+8);return}
    const left=b.left+b.width/2>window.innerWidth/2?b.left-w-8:b.right+8;
    place(left,r.top);
  }
  function variantItems(tool){
    const s=surface(),kinds=(variantsOf(s,tool)||[]).map(([id,icon,name])=>({id,icon,label:name,title:name,pressed:id===variantOf(tool),onClick(){setVariant(tool,id);chooseTool(tool)}}));
    const extras=listOf(s.toolPanelExtras&&s.toolPanelExtras[tool]);
    return extras.length&&kinds.length?[...kinds,...extras]:kinds.length?kinds:extras;
  }
  const hasPanel=(s,tool)=>!!variantsOf(s,tool)||listOf(s.toolPanelExtras&&s.toolPanelExtras[tool]).length>0;
  const openVariants=tool=>openFly('tool:'+tool,()=>toolButtons.get(tool),()=>variantItems(tool),'tiles');
  function actionClick(item){
    if(!item.items){closeFly();runItem(item);sync();return}
    // The menu is read again each time it is shown, so its rows are always up to date.
    openFly('act:'+item.id,()=>actionBox.querySelector('[data-action="'+item.id+'"]'),
      ()=>{const now=listOf(actionsFn,actionContext()).find(a=>a.id===item.id);return now?listOf(now.items):[]},'tiles');
  }
  const actionContext=()=>({surface:surface().id,role,mode});
  function clearClick(){
    const s=surface();
    if(isDelegate(s)&&s.delegate.clearMenu)openFly('clear',()=>clearBtn,()=>listOf(surface().delegate?.clearMenu),'tiles');
    else clearAll();
  }
  // A click anywhere else closes the little menu.
  document.addEventListener('pointerdown',e=>{
    if(!flyOpen)return;
    const opener=flyOpen.anchor?.();
    if((opener&&opener.contains&&opener.contains(e.target))||bar.contains(e.target)||actionBox.contains(e.target)||fly.contains(e.target))return;
    closeFly();
  },true);

  // ---------- Toolbar state ----------
  const colorKey=(s,tool)=>s.variantColor?.(tool,variantOf(tool))?.key||tool;
  function chooseTool(tool,fromClick){
    if(tool==='hand')tool='pointer';
    const s=surface();if(!supports(s,tool))return;
    // Clicking the chosen tool again shows its kinds (pointer shapes, highlight box, shapes).
    if(fromClick&&st.tool===tool&&hasPanel(s,tool)){openVariants(tool);return}
    finishEditor(true);
    if(st.tool!==tool){selected=tool==='select'?selected:null;laser=null;try{s.live?.(null,null)}catch{}}
    st.tool=tool;closeFly();
    // Each drawing tool keeps its own color (the highlighter starts yellow).
    const remembered=toolColors[colorKey(s,tool)],color=remembered&&colorsOf(s).some(c=>c[0]===remembered)?remembered:s.variantColor?.(tool,variantOf(tool))?.defaultColor||remembered;
    if(color&&colorsOf(s).some(c=>c[0]===color))st.color=color;
    applyDelegate();
    // A tool with kinds (shapes, highlighter, pointer) shows them in a labeled panel next to its button straight away.
    if(fromClick&&hasPanel(s,tool))openVariants(tool);
    sync();
  }
  // Choosing a color (a swatch or the custom picker). Select: the color goes to the picked mark and the tool stays Select.
  function pickColor(c){
    const now=surface();
    if(st.tool==='select'&&(isDelegate(now)?now.delegate.recolor?.(c):recolorSelected(now,c))){st.color=c;sync();return}
    // Picking a color while no drawing tool is chosen starts the pen. A lesson's pointer has a color of its own.
    if(['pointer','hand','select','eraser'].includes(st.tool)&&supports(now,'pen')&&!(st.tool==='pointer'&&isDelegate(now)))st.tool='pen';
    st.color=c;const key=colorKey(now,st.tool);if(toolColors[key]||key!==st.tool)toolColors[key]=c;applyDelegate();sync();
  }
  function applyDelegate(){
    const s=surface();if(!isDelegate(s))return;
    try{s.delegate.apply({tool:st.tool,shape:st.shape,variant:variantOf(st.tool),color:st.color,size:currentSize(s),open:mode==='open'})}catch(e){console.warn('Drawing tools:',e)}
  }
  function sync(){
    mount();
    const s=surface(),show=visible()&&mode!=='hidden';
    root.hidden=!show;
    if(!show){capture.hidden=true;pageCursor(lastSurface,'');scheduleRender();return}
    const fresh=lastSurface!==s;
    if(fresh){
      // A different surface: keep the tool when it works there, otherwise use the surface's own starting tool.
      if(lastSurface&&lastSurface!==s){pageCursor(lastSurface,'');selected=null;draft=null;laser=null;finishEditor(true);try{lastSurface.live?.(null,null)}catch{}}
      // The first time a surface is in use, start with its own tool (Pen on a whiteboard, Hand on a page).
      if(!seen.has(s)){seen.add(s);if(mode==='open'&&s.defaultTool&&supports(s,s.defaultTool))st.tool=s.defaultTool}
      lastSurface=s;
    }
    // A tool or a kind that is not allowed here (any more) gives way to one that is.
    let changed=false;
    if(!s.bare&&!supports(s,st.tool)){st.tool=s.defaultTool&&supports(s,s.defaultTool)?s.defaultTool:'pointer';changed=true}
    for(const [tool] of toolButtons){
      const kinds=variantsOf(s,tool);
      if(kinds&&!kinds.some(k=>k[0]===variantOf(tool))){setVariant(tool,kinds[0][0]);if(tool===st.tool)changed=true}
    }
    if(changed||fresh){
      const fallback=s.variantColor?.(st.tool,variantOf(st.tool))?.defaultColor;
      if(fallback)st.color=toolColors[colorKey(s,st.tool)]||fallback;
      applyDelegate();
    }
    const open=mode==='open';
    bar.hidden=!open||!!s.bare;pencil.hidden=open||!!s.bare||!!s.noPencil||hidePencil;if(!open||s.bare){closeFly();tip.hidden=true}
    for(const [tool,b] of toolButtons){
      const kinds=variantsOf(s,tool),kind=kinds&&kinds.find(k=>k[0]===variantOf(tool));
      b.disabled=!supports(s,tool);b.setAttribute('aria-pressed',String(tool===st.tool));
      // A surface that says so shows only the tools it has (no greyed-out buttons that do nothing).
      b.hidden=!!s.hideUnused&&b.disabled;
      b.classList.toggle('fa-more',!!kinds&&!b.disabled);
      const own=s.toolLabels?.[tool],usual=TOOLS.find(t=>t[0]===tool),name=own?own[1]:(s.toolNames?.[tool]||usual[2]);
      // A surface's own icon may be a small drawing (our own fixed SVG text, never anything from outside).
      const ico=b.querySelector('.fa-ico'),mark=s.fixedIcons&&s.fixedIcons[tool]?s.fixedIcons[tool]:kind?kind[1]:own?own[0]:TOOL_ICON[tool];
      if(String(mark).startsWith('<svg')){if(ico.dataset.mark!==mark){ico.dataset.mark=mark;ico.innerHTML=mark}}
      else{delete ico.dataset.mark;ico.textContent=mark}
      b.style.order=own&&own[3]!=null?String(own[3]):s.toolOrder&&s.toolOrder[tool]!=null?String(s.toolOrder[tool]):'';
      b.querySelector('.fa-name').textContent=name;b.title=name+': '+(own?own[2]:usual[3]);b.setAttribute('aria-label',name);
    }
    // Colors and sizes for this surface. A color of '' means "the page's own color" (shown as ↺).
    const colors=colorsOf(s);
    if(!colors.some(c=>c[0]===st.color)&&!(s.customColor&&/^#[0-9a-f]{6}$/i.test(st.color)))st.color=s.defaultColor!=null&&colors.some(c=>c[0]===s.defaultColor)?s.defaultColor:colors[Math.min(1,colors.length-1)][0];
    const colorKey=colors.map(c=>c[0]).join()+(s.customColor?'+custom':'');
    if(colorBox.dataset.key!==colorKey){
      colorBox.dataset.key=colorKey;
      // A long palette is laid out three across with smaller swatches.
      colorBox.classList.toggle('fa-many',colors.length>12);
      colorBox.replaceChildren(...colors.map(([c,name])=>{const b=btn('fa-color',null,name,()=>pickColor(c));
        b.dataset.color=c;b.style.setProperty('--c',c||'#fff');if(!c)b.textContent='↺';return b}),...(s.customColor?[customBtn]:[]));
    }
    // The custom color shows as the chosen swatch while the color is not one of the palette's.
    if(s.customColor){const custom=!colors.some(c=>c[0]===st.color)&&/^#[0-9a-f]{6}$/i.test(st.color);customBtn.dataset.active=String(custom);if(custom){customBtn.dataset.color=st.color;customBtn.style.setProperty('--c',st.color)}else customBtn.dataset.color='custom'}
    for(const b of colorBox.children)b.setAttribute('aria-pressed',String(b.dataset.color===st.color));
    // Select with a shape picked: a clear choice between outline and filled, with the same two icons as the Shapes menu.
    const shapeInfo=st.tool==='select'?(isDelegate(s)?s.delegate.shapeStyle?.():pickedItemShape(s)):null;
    styleBox.hidden=!shapeInfo;
    if(shapeInfo){
      outlineBtn.querySelector('.fa-ai').textContent=shapeInfo.outline;filledBtn.querySelector('.fa-ai').textContent=shapeInfo.filled;
      outlineBtn.setAttribute('aria-pressed',String(!shapeInfo.filledNow));filledBtn.setAttribute('aria-pressed',String(!!shapeInfo.filledNow));
    }
    // Words can be lined up, and any picked mark can move up or down the pile, on a surface that offers it.
    const picked=s.arrange&&!isDelegate(s)&&st.tool==='select'&&selected?itemsOf(s).find(i=>i.id===selected):null;
    alignBox.hidden=!(s.arrange&&!isDelegate(s)&&(picked?picked.tool==='text':st.tool==='text'));
    layerBox.hidden=!picked;
    if(!alignBox.hidden){const now=picked&&picked.tool==='text'?picked.align||'left':textAlign;for(const [id,b] of alignBtns)b.setAttribute('aria-pressed',String(id===now))}
    const drawing=['pen','highlight','shape','text'].includes(st.tool);
    colorBox.hidden=!drawing&&!isDelegate(s)&&st.tool!=='select';const words=choosesWords(s);sizeBox.hidden=(!drawing&&st.tool!=='select')||(st.tool==='text'&&!!s.ownTextSize&&!words);
    const sizes=sizesOf(s,st.tool);st.sizeIndex=Math.min(st.sizeIndex,sizes.length-1);
    sizeBox.classList.toggle('fa-words',words);sizeBox.setAttribute('aria-label',words?'Text size':'Size');
    // Built again only when the choices change: pressing a size while typing finishes the words first, and a button replaced
    // between the press and the release would lose the tap.
    const sizeKey=words?'words':sizes.join(),newSizes=sizeBox.dataset.key!==sizeKey;sizeBox.dataset.key=sizeKey;
    if(words){
      if(newSizes)sizeBox.replaceChildren(...TEXT_PX.map((px,i)=>{const name=['Small','Medium','Large'][i],b=btn('fa-size',name[0],name+' words',()=>pickWordsSize(px));b.style.fontSize=(11+i*3)+'px';b.dataset.px=String(px);return b}));
      const now=wordsPxNow(s);for(const b of sizeBox.children)b.setAttribute('aria-pressed',String(Math.abs(now-Number(b.dataset.px))<=1));
    }else{if(newSizes)sizeBox.replaceChildren(...sizes.map((v,i)=>{const b=btn('fa-size','<i></i>',['Small','Medium','Large'][i]||'Size',()=>{
        // Select: the size goes to the picked mark (thicker line, bigger words) and the tool stays Select.
        const now=surface();
        if(st.tool==='select'&&(isDelegate(now)?now.delegate.resize?.(v):resizeSelected(now,v))){st.sizeIndex=i;sync();return}
        st.sizeIndex=i;applyDelegate();sync()});b.querySelector('i').style.setProperty('--d',(5+i*4)+'px');return b}));
      Array.from(sizeBox.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===st.sizeIndex)))}
    const mine=isDelegate(s)?null:itemsOf(s);
    undoBtn.disabled=isDelegate(s)?!s.delegate.undo:!(history.get(hk(s))||[]).length;
    clearBtn.disabled=isDelegate(s)?!(s.delegate.clear||s.delegate.clearMenu):!mine.length;
    // Page buttons (Students, Lesson, More...). Rebuilt only when something about them changed.
    const acts=actionsFn?listOf(actionsFn,actionContext()):[],actSig=itemSig(acts);
    if(actionBox.dataset.sig!==actSig){
      actionBox.dataset.sig=actSig;
      // Items that say `group` sit together under a small title (Pages, Share); the others stand alone.
      const nodes=[];let groupName=null,groupRow=null;
      for(const item of acts){
        if(item.spacer){groupName=null;const sp=document.createElement('span');sp.className='fa-spacer';nodes.push(sp);continue}
        // A custom piece of the bar (the page number box): the page builds the node itself.
        if(typeof item.render==='function'){groupName=null;try{nodes.push(item.render())}catch(e){console.warn('Drawing tools:',e)}continue}
        const b=itemButton(item,'fa-small fa-act',()=>actionClick(item));if(item.items)b.setAttribute('aria-haspopup','true');
        if(item.group){
          if(groupName!==item.group){
            groupName=item.group;
            const box=document.createElement('div');box.className='fa-group';box.setAttribute('role','group');box.setAttribute('aria-label',item.group);
            const title=document.createElement('span');title.className='fa-group-title';title.textContent=item.group;
            groupRow=document.createElement('div');groupRow.className='fa-group-row';box.append(title,groupRow);nodes.push(box);
          }
          groupRow.append(b);
        }else{groupName=null;nodes.push(b)}
      }
      actionBox.replaceChildren(...nodes);
    }
    actionBox.hidden=!acts.length||!!s.bare||mode==='hidden';layoutActions();
    // Extra buttons in the tool column (a lesson's Insert), rebuilt only when something about them changed.
    const side=extraFn?listOf(extraFn,actionContext()):[],extraSig=itemSig(side);
    if(toolBox.dataset.extraSig!==extraSig){
      toolBox.dataset.extraSig=extraSig;
      for(const old of Array.from(toolBox.children))if(old.dataset.extra)old.remove();
      for(const item of side){
        const b=itemButton(item,'fa-tool fa-extra',()=>{
          if(item.items)return openFly('extra:'+item.id,()=>toolBox.querySelector('[data-action="'+item.id+'"]'),()=>{const now=listOf(extraFn,actionContext()).find(a=>a.id===item.id);return now?listOf(now.items):[]},'tiles');
          closeFly();runItem(item);sync();
        });b.dataset.extra='1';b.style.order=item.order!=null?String(item.order):'';toolBox.append(b)}
    }
    // A lesson can leave out Clear (it moves into its More menu) and the Hide button.
    clearBtn.hidden=!!s.noClear;minBtn.hidden=!!s.noHide;
    // On a short screen the tools sit two in a row with no names, so the toolbar still fits without scrolling.
    root.classList.remove('fa-compact','fa-two');
    root.classList.toggle('fa-labeled',!!open&&!!s.alwaysLabels);
    if(open&&!s.alwaysLabels&&bar.scrollHeight>bar.clientHeight+1)root.classList.add('fa-compact');
    // A panel that always keeps its labels fits a short window by putting the tools in two columns, never by scrolling.
    if(open&&s.alwaysLabels&&bar.scrollHeight>bar.clientHeight+1)root.classList.add('fa-two');
    renderFly();layoutCapture();scheduleRender();placeTextbar();
  }
  // The row of class buttons sits along the top of the board (or the top of the screen when the page gives no place).
  function layoutActions(){
    if(actionBox.hidden)return;
    let a=null;try{a=actionsAnchor?.()}catch(e){console.warn('Drawing tools:',e)}
    const box=actionBox.style;
    // Always along the bottom of the window, as wide as the board.
    box.top='auto';box.bottom='8px';
    if(a&&a.width>0){
      // The row never reaches past the window: a board wider than the window (or starting off to one side) must not push the right-hand
      // buttons (Show to students, Stop sharing, More) out of sight. Clamp it to what is on the screen.
      const vw=window.innerWidth||document.documentElement.clientWidth||0;
      let left=Math.round(a.left),right=Math.round(a.left+a.width);
      if(vw>0){left=Math.max(4,left);right=Math.min(vw-4,right);if(right-left<200){left=4;right=vw-4}}
      box.left=left+'px';box.width=Math.max(0,right-left)+'px';box.right='auto';
    }
    else{box.left='84px';box.right='12px';box.width='auto'}
  }
  window.addEventListener('resize',()=>layoutActions());
  window.addEventListener('scroll',()=>layoutActions(),true);
  function layoutCapture(){
    const s=surface(),r=s.rect?.();
    const on=mode==='open'&&!s.bare&&!isDelegate(s)&&CAPTURES.has(st.tool)&&!!r;
    capture.hidden=!on;capture.dataset.tool=st.tool;
    // Select lets every click through to the page except one on a mark (see the document pointerdown below).
    if(pid===null){capture.style.pointerEvents=st.tool==='select'?'none':'';setCursor(s,'')}
    if(on){
      const key=[r.left,r.top,r.width,r.height].map(Math.round).join();
      if(key!==lastRectKey){lastRectKey=key;Object.assign(capture.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'})}
    }else lastRectKey='';
  }
  // A surface with a place of its own for messages (`tip(text)`: true when the whole message fits there) shows them there, so
  // nothing floats over the work. The message of the toolbar opening never floats on such a surface, even when there is no room.
  function showTip(text,s=surface(),opening=false){
    if(!text||mode!=='open'){tip.hidden=true;return}
    if(typeof s.tip==='function'){
      let shown=false;try{shown=s.tip(text)===true}catch(e){console.warn('Drawing tools:',e)}
      if(shown||opening){tip.hidden=true;return}
    }
    tip.textContent=text;tip.hidden=false;
    const r=bar.getBoundingClientRect(),right=r.left+r.width/2>window.innerWidth/2;
    tip.style.left=Math.round(right?Math.max(4,r.left-270):r.right+10)+'px';tip.style.top=Math.max(8,Math.round(r.top+70))+'px';
    clearTimeout(showTip.timer);showTip.timer=setTimeout(()=>{tip.hidden=true},4500);
  }

  // ---------- The mouse arrow ----------
  // Each drawing tool has its own (the .fa-capture rules above). With Select the drawing layer lets the mouse through, so the board
  // under it shows the arrow: a surface that is a drawing board of its own has cursor(name), and '' gives it back its own.
  // Over something that can be picked up: move for a mark, a double arrow for its corner, a hand for a word tile.
  function pageCursor(s,name){try{s?.cursor?.(name)}catch(e){console.warn('Drawing tools:',e)}}
  function setCursor(s,over){
    capture.style.cursor=over;
    pageCursor(s,mode==='open'&&['select','pointer'].includes(st.tool)?over||'default':'');
  }
  const HANDLE_CURSOR={nw:'nwse-resize',se:'nwse-resize',ne:'nesw-resize',sw:'nesw-resize',n:'ns-resize',s:'ns-resize',e:'ew-resize',w:'ew-resize'};
  function cursorOver(e,s){
    if(st.tool==='select'){
      const found=markUnder(e);if(!found)return'';
      return found.kind==='handle'?HANDLE_CURSOR[found.handle]||'move':found.kind==='tile'?'grab':'move';
    }
    const p=s.grab?.hit&&insideSurface(e,s)&&rel(e,s);let tile=false;
    try{tile=!!p&&!!s.grab.hit({x:p.x,y:p.y})}catch{}
    return tile?'grab':'';
  }
  let hoverFrame=0,hoverAt=null;
  document.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'||mode!=='open'||pid!==null||!surface().cursor)return;
    hoverAt={clientX:e.clientX,clientY:e.clientY,target:e.target};if(hoverFrame)return;
    hoverFrame=requestAnimationFrame(()=>{hoverFrame=0;const s=surface();if(pid!==null||mode!=='open'||!s.cursor)return;setCursor(s,root.contains(hoverAt.target)&&hoverAt.target!==capture?'':cursorOver(hoverAt,s))});
  },{passive:true,capture:true});

  let openFor=null;   // the surface the toolbar is opening for, when it is not on the screen yet (a whiteboard about to appear)
  function openBar(auto){
    if(!visible())return;
    autoOpened=!!auto;mode='open';sync();
    const s=openFor||surface();if(!s.alwaysLabels)showTip(typeof s.label==='function'?s.label():s.label,s,true);
  }
  function minimize(){
    if(mode==='hidden')return;
    finishEditor(true);selected=null;draft=null;laser=null;try{surface().live?.(null,null)}catch{}
    mode='mini';autoOpened=false;
    const s=surface();if(isDelegate(s))try{s.delegate.minimized?.()}catch{}
    sync();
  }
  function hideAll(){
    finishEditor(false);selected=null;draft=null;laser=null;
    for(const s of [viewport,...stack])try{s.live?.(null,null)}catch{}
    // A student's marks leave with the toolbar.
    if(role!=='teacher'){viewport.items=[];history.delete('viewport')}
    mode='hidden';sync();
  }

  // ---------- Marks: change, undo, clear ----------
  function commit(s,next){
    const hist=history.get(hk(s))||[];hist.push(itemsOf(s));if(hist.length>HISTORY)hist.shift();history.set(hk(s),hist);
    try{s.setItems(next)}catch(e){console.warn('Drawing tools:',e)}
    sync();
  }
  function undo(){
    const s=surface();
    if(isDelegate(s)){try{s.delegate.undo?.()}catch{}return}
    const hist=history.get(hk(s))||[];if(!hist.length)return;
    selected=null;try{s.setItems(hist.pop())}catch{}sync();
  }
  function clearAll(){
    const s=surface();
    if(isDelegate(s)){try{s.delegate.clear?.()}catch{}return}
    if(!itemsOf(s).length)return;selected=null;commit(s,[]);
  }

  // ---------- Drawing input ----------
  function rel(e,s){
    const r=s.rect();if(!r||!r.width||!r.height)return null;
    return{x:round(clamp01((e.clientX-r.left)/r.width)),y:round(clamp01((e.clientY-r.top)/r.height)),px:e.clientX-r.left,py:e.clientY-r.top,w:r.width,h:r.height};
  }
  function topHit(s,p,inside){
    const items=itemsOf(s);
    for(let i=items.length-1;i>=0;i--)if(hits(items[i],p.px,p.py,p.w,p.h,inside))return items[i];
    return null;
  }
  let pid=null,liveTimer=0,lastLive=0;
  // A surface may carry movable things of its own (the Hebrew word tiles on a whiteboard): surface.grab = {down(p), move(p), up(p), cancel()}
  // with p = {x,y} from 0 to 1. When down() takes the press, the tool underneath (pen, text, select...) is left alone.
  let tileGrab=null;
  function sendLive(force){
    const s=surface();if(!s.live)return;
    const go=()=>{liveTimer=0;lastLive=Date.now();try{s.live(draft?{...draft,points:draft.points.slice()}:null,laser)}catch{}};
    clearTimeout(liveTimer);liveTimer=0;const wait=60-(Date.now()-lastLive);
    if(force||wait<=0)go();else liveTimer=setTimeout(go,wait);
  }
  function onCaptureDown(e){
    if(e.button!==0||pid!==null)return;
    const s=surface(),p=rel(e,s);if(!p)return;
    closeFly();
    e.preventDefault();e.stopPropagation();
    if(s.grab){
      let took=false;try{took=!!s.grab.down({x:p.x,y:p.y})}catch(err){console.warn('Drawing tools:',err)}
      if(took){if(editor)finishEditor(true);if(s.cursor)capture.style.cursor='grabbing';pid=e.pointerId;try{capture.setPointerCapture(pid)}catch{}tileGrab=s;return}
    }
    if(st.tool==='text'){
      const hit=topHit(s,p,true);
      if(hit&&hit.tool==='text'){startEditor(s,hit);return}
      if(editor){finishEditor(true);return}
      startEditor(s,null,p);return;
    }
    if(editor)finishEditor(true);
    pid=e.pointerId;try{capture.setPointerCapture(pid)}catch{}
    if(st.tool==='select'){
      // A handle of the mark that is already picked comes first: drag it to resize.
      const picked=selected&&itemsOf(s).find(i=>i.id===selected),handle=picked&&handleAt(picked,p.px,p.py,p.w,p.h);
      if(handle){drag={start:p,item:picked,resize:handle.id,points:picked.points,moved:false};scheduleRender();return}
      const hit=topHit(s,p,true);selected=hit?hit.id:null;sync();
      drag=hit?{start:p,item:hit,moved:false}:null;scheduleRender();return;
    }
    if(st.tool==='eraser'){drag={erased:new Set(),before:itemsOf(s)};eraseAt(s,p);return}
    const max=s.maxItems||MAX_ITEMS_DEFAULT;
    if(itemsOf(s).length>=max){showTip('That is a lot of marks. Use 🗑 Clear or the eraser first.');pid=null;return}
    const kind=st.tool==='shape'?shapeKind(st.shape):st.tool==='highlight'&&/^hl/.test(st.variant.highlight||'')?shapeKind(st.variant.highlight):{tool:st.tool,fill:false},tool=kind.tool;
    draft={id:newId(s.idPrefix),tool,color:st.color,size:currentSize(s),points:tool==='pen'||tool==='highlight'?[{x:p.x,y:p.y}]:[{x:p.x,y:p.y},{x:p.x,y:p.y}],...(kind.fill?{fill:true}:{}),...(kind.hl?{hl:true}:{})};
    sendLive();scheduleRender();
  }
  capture.addEventListener('pointerdown',onCaptureDown);
  // With Select chosen the drawing layer does not block the page: a press on one of your marks (or a handle, or a word tile)
  // is taken over here, any other press goes to the page as usual, so its buttons and links keep working.
  const insideSurface=(e,s)=>{const r=s.rect?.();return !!r&&e.clientX>=r.left&&e.clientX<=r.left+r.width&&e.clientY>=r.top&&e.clientY<=r.top+r.height};
  function markUnder(e){
    const s=surface();if(!insideSurface(e,s))return null;
    const p=rel(e,s);if(!p)return null;
    const picked=selected&&itemsOf(s).find(i=>i.id===selected);
    const handle=picked&&handleAt(picked,p.px,p.py,p.w,p.h);
    if(handle)return{s,p,kind:'handle',handle:handle.id};
    const hit=topHit(s,p,true);if(hit)return{s,p,kind:'mark',hit};
    let tile=false;try{tile=!!s.grab?.hit?.({x:p.x,y:p.y})}catch{}
    return tile?{s,p,kind:'tile'}:null;
  }
  // A question or a window on top of the board (a dialog, or a popover) gets its own clicks: what is on the board under it is not picked up.
  const inWindowOnTop=target=>!!target?.closest?.('dialog,[popover]');
  document.addEventListener('pointerdown',e=>{
    if(mode!=='open'||st.tool!=='select'||capture.hidden||pid!==null||e.button!==0)return;
    if(root.contains(e.target))return;
    if(inWindowOnTop(e.target))return;
    const found=markUnder(e);
    if(!found){
      if(selected){selected=null;sync()}
      // A drawing board (surface.solid) is itself a pen underneath: an empty press must do nothing there, never draw a line.
      const s=surface();
      if(s.solid&&!isDelegate(s)&&insideSurface(e,s)&&!root.contains(e.target)){e.preventDefault();e.stopImmediatePropagation()}
      return;
    }
    if(found.s.cursor)capture.style.cursor=found.kind==='handle'?HANDLE_CURSOR[found.handle]||'move':'move';
    capture.style.pointerEvents='auto';
    e.stopImmediatePropagation();
    onCaptureDown(e);
  },true);
  capture.addEventListener('pointermove',e=>{
    if(e.pointerId!==pid)return;
    if(tileGrab){const q=rel(e,tileGrab);e.stopPropagation();if(q)try{tileGrab.grab.move({x:q.x,y:q.y},false)}catch{}return}
    const s=surface(),p=rel(e,s);if(!p)return;e.stopPropagation();
    if(st.tool==='select'){
      if(!drag)return;const dx=p.x-drag.start.x,dy=p.y-drag.start.y;
      if(!drag.moved&&Math.hypot(p.px-drag.start.px,p.py-drag.start.py)<3)return;
      drag.moved=true;
      if(drag.resize)drag.points=resizePoints(drag.item,drag.resize,p.x,p.y);else{drag.dx=dx;drag.dy=dy}
      scheduleRender();return;
    }
    if(st.tool==='eraser'){if(drag)eraseAt(s,p);return}
    if(!draft)return;
    if(draft.tool==='pen'||draft.tool==='highlight'){
      const list=e.getCoalescedEvents?.()||[];
      for(const ev of list.length?list:[e]){
        const q=rel(ev,s);if(!q)continue;const last=draft.points[draft.points.length-1];
        if(Math.hypot((q.x-last.x)*q.w,(q.y-last.y)*q.h)<2)continue;
        if(draft.points.length>=(s.maxPoints||MAX_POINTS_DEFAULT)-1)break;
        draft.points.push({x:q.x,y:q.y});
      }
    }else draft.points[1]={x:p.x,y:p.y};
    sendLive();scheduleRender();
  });
  function endPointer(e,cancel){
    if(e&&e.pointerId!==pid)return;pid=null;
    setTimeout(()=>{if(pid===null){capture.style.pointerEvents=st.tool==='select'?'none':'';setCursor(surface(),'')}},0);
    if(tileGrab){
      const g=tileGrab;tileGrab=null;
      try{if(cancel)g.grab.cancel();else{const q=e&&rel(e,g);g.grab.up(q?{x:q.x,y:q.y}:null)}}catch(err){console.warn('Drawing tools:',err)}
      return;
    }
    const s=surface();
    if(st.tool==='select'){
      if(drag?.moved&&!cancel){if(drag.resize)changeItem(s,drag.item,{points:drag.points.map(q=>({x:round(q.x),y:round(q.y)}))});else moveItem(s,drag.item,drag.dx,drag.dy)}
      drag=null;scheduleRender();return;
    }
    if(st.tool==='eraser'){
      if(drag&&drag.erased.size){const before=drag.before;const hist=history.get(hk(s))||[];hist.push(before);if(hist.length>HISTORY)hist.shift();history.set(hk(s),hist)}
      drag=null;sync();return;
    }
    const d=draft;draft=null;
    if(d&&!cancel){
      const tiny=d.points.length===2&&['rect','ellipse','triangle','line','arrow'].includes(d.tool)&&Math.hypot(d.points[0].x-d.points[1].x,d.points[0].y-d.points[1].y)<.004;
      if(!tiny)commit(s,itemsOf(s).concat(d));
    }
    sendLive(true);scheduleRender();
  }
  capture.addEventListener('pointerup',e=>endPointer(e,false));
  capture.addEventListener('pointercancel',e=>endPointer(e,true));
  capture.addEventListener('lostpointercapture',e=>{if(e.pointerId===pid)endPointer(e,false)});
  function onDouble(e){
    if(st.tool!=='select')return;const s=surface(),p=rel(e,s);if(!p)return;
    const hit=topHit(s,p,true);if(hit?.tool==='text'){e.preventDefault();startEditor(s,hit)}
  }
  capture.addEventListener('dblclick',onDouble);
  document.addEventListener('dblclick',e=>{
    if(mode!=='open'||st.tool!=='select'||capture.hidden||root.contains(e.target)||e.target===capture)return;
    const s=surface();if(insideSurface(e,s))onDouble(e);
  },true);
  for(const type of ['click','contextmenu','wheel'])capture.addEventListener(type,e=>{if(type!=='wheel')e.preventDefault();e.stopPropagation()},{passive:false});
  // The browser moves focus on mouse down; a new text box must keep it so the typing goes into it.
  capture.addEventListener('mousedown',e=>e.preventDefault());
  capture.addEventListener('click',()=>{if(editor&&document.activeElement!==editor.ta)try{editor.ta.focus({preventScroll:true})}catch{}});

  function eraseAt(s,p){
    const items=itemsOf(s),keep=items.filter(it=>!hits(it,p.px,p.py,p.w,p.h,false));
    if(keep.length===items.length)return;
    for(const it of items)if(!keep.includes(it))drag.erased.add(it.id);
    try{s.setItems(keep)}catch{}if(selected&&!keep.some(i=>i.id===selected))selected=null;scheduleRender();
  }
  // Put a changed copy of a mark in its place (moved, resized or recolored) and keep it picked.
  function changeItem(s,item,patch){
    const next={...item,...patch,id:newId(s.idPrefix)};
    commit(s,itemsOf(s).map(i=>i.id===item.id?next:i));selected=next.id;scheduleRender();
  }
  function moveItem(s,item,dx,dy){
    changeItem(s,item,{points:movePoints(item,dx,dy).map(p=>({x:round(p.x),y:round(p.y)}))});
  }
  // Give the picked mark another size (line thickness, or the size of words). True when a mark is picked.
  function resizeSelected(s,size){
    const item=selected&&!isDelegate(s)&&itemsOf(s).find(i=>i.id===selected);
    if(!item||!Number.isFinite(size)||size<.001||size>.06)return false;
    if(item.size!==size)changeItem(s,item,{size});
    return true;
  }
  // Give the picked mark another color. True when a mark is picked (so the tool stays on Select).
  function recolorSelected(s,color){
    const item=selected&&!isDelegate(s)&&itemsOf(s).find(i=>i.id===selected);
    if(!item||!/^#[0-9a-f]{6}$/i.test(color||''))return false;
    if(item.color!==color.toLowerCase())changeItem(s,item,{color:color.toLowerCase()});
    return true;
  }
  // Line the words up left, center or right: the picked words, otherwise the next words typed.
  function setAlign(next){
    if(!ALIGNS.includes(next))return;
    const s=surface(),item=st.tool==='select'&&selected&&!isDelegate(s)?itemsOf(s).find(i=>i.id===selected):null;
    if(item&&item.tool==='text'){if((item.align||'left')!==next){const {align:_old,...rest}=item;changeItem(s,next==='left'?rest:{...rest,align:next},{})}}
    else textAlign=next;
    if(editor){editor.align=next;editor.ta.style.textAlign=next}
    sync();
  }
  // Move the picked mark up or down the pile (To front, Forward, Backward, To back).
  const LAYER_WORDS={front:'Brought to the front.',forward:'Brought forward one layer.',backward:'Sent back one layer.',back:'Sent to the back.'};
  function arrangeSelected(how){
    const s=surface();if(!s.arrange||isDelegate(s))return false;
    if(!selected){showTip('Pick a mark first (Select tool).');return false}
    const list=itemsOf(s),next=reorder(list,[selected],how);
    if(!next){showTip(how==='front'||how==='forward'?'It is already on top.':'It is already at the bottom.');return false}
    commit(s,next);showTip(LAYER_WORDS[how]);scheduleRender();return true;
  }
  // One arrow-key step of `px` screen pixels for the picked mark, as a fraction of the surface. True when a mark moved.
  const ARROW_STEP={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  function nudgeSelected(direction,px){
    const s=surface();if(!selected||isDelegate(s))return false;
    const item=itemsOf(s).find(i=>i.id===selected),r=s.rect();
    if(!item||!r||!r.width||!r.height)return false;
    moveItem(s,item,direction[0]*px/r.width,direction[1]*px/r.height);
    return true;
  }
  function deleteSelected(){
    const s=surface();if(!selected||isDelegate(s))return false;
    const items=itemsOf(s),next=items.filter(i=>i.id!==selected);selected=null;
    if(next.length!==items.length){commit(s,next);sync();return true}
    return false;
  }

  // ---------- Right-click menu (only on a surface that says `arrange`: the whiteboards) ----------
  // Cut, Copy and Paste keep one mark in memory here (pictures and words from outside come through surface.pasteFromClipboard).
  let itemClip=null,menu=null,pastedCount=0;
  const cloneItem=item=>JSON.parse(JSON.stringify(item));
  function closeMenu(){if(menu){menu.remove();menu=null}}
  function copySelected(cut){
    const s=surface(),item=selected&&!isDelegate(s)&&itemsOf(s).find(i=>i.id===selected);
    if(!item)return false;
    itemClip={item:cloneItem(item)};pastedCount=0;
    if(cut)deleteSelected();
    showTip(cut?'Cut. Right-click and choose Paste to put it back.':'Copied. Right-click and choose Paste.');
    return true;
  }
  function pasteClip(spot){
    const s=surface();if(!itemClip||isDelegate(s))return false;
    const items=itemsOf(s);
    if(items.length>=(s.maxItems||MAX_ITEMS_DEFAULT)){showTip('That is a lot of marks. Use 🗑 Clear first.');return false}
    const base=itemClip.item,xs=base.points.map(p=>p.x),ys=base.points.map(p=>p.y);
    pastedCount++;
    const dx=spot?spot.x-(Math.min(...xs)+Math.max(...xs))/2:.03*pastedCount,dy=spot?spot.y-(Math.min(...ys)+Math.max(...ys))/2:.03*pastedCount;
    const copy={...cloneItem(base),id:newId(s.idPrefix),points:movePoints(base,dx,dy).map(p=>({x:round(p.x),y:round(p.y)}))};
    commit(s,items.concat(copy));selected=copy.id;showTip('Pasted. Drag it where you want it.');scheduleRender();return true;
  }
  function openMenu(e,s,hit){
    closeMenu();
    const box=document.createElement('div');box.className='fa-ctx';box.setAttribute('role','menu');box.setAttribute('aria-label','Whiteboard');
    const add=(label,run,disabled)=>{const b=document.createElement('button');b.type='button';b.className='fa-ctx-item';b.setAttribute('role','menuitem');b.textContent=label;b.disabled=!!disabled;b.addEventListener('click',()=>{closeMenu();run()});box.append(b)};
    const p=rel(e,s),spot=p?{x:p.x,y:p.y}:null,has=!!hit;
    add('Cut',()=>copySelected(true),!has);
    add('Copy',()=>copySelected(false),!has);
    add('Paste',()=>{if(itemClip)pasteClip(spot);else try{s.pasteFromClipboard?.(spot)}catch{}},!itemClip&&!s.pasteFromClipboard);
    add('Delete',()=>deleteSelected(),!has);
    if(has){
      const sep=document.createElement('div');sep.className='fa-ctx-sep';box.append(sep);
      for(const [how,label] of [['front','Bring to Front'],['forward','Bring Forward'],['backward','Send Backward'],['back','Send to Back']])add(label,()=>arrangeSelected(how));
    }
    for(const type of ['pointerdown','pointerup','click','dblclick','wheel','contextmenu'])box.addEventListener(type,ev=>{ev.stopPropagation();if(type==='contextmenu')ev.preventDefault()});
    root.append(box);menu=box;
    const mw=box.offsetWidth,mh=box.offsetHeight;
    box.style.left=Math.max(4,Math.min(e.clientX,window.innerWidth-mw-4))+'px';box.style.top=Math.max(4,Math.min(e.clientY,window.innerHeight-mh-4))+'px';
    try{box.querySelector('button:not(:disabled)')?.focus({preventScroll:true})}catch{}
  }
  document.addEventListener('contextmenu',e=>{
    const s=surface();
    if(mode!=='open'||root.hidden||!s.arrange||isDelegate(s))return;
    if(root.contains(e.target)&&e.target!==capture)return;
    // Typing boxes keep the browser's own menu (spelling, paste of words).
    if(e.target?.closest?.('textarea,input'))return;
    if(!insideSurface(e,s))return;
    const p=rel(e,s);if(!p)return;
    e.preventDefault();e.stopImmediatePropagation();
    finishEditor(true);
    const hit=topHit(s,p,true);
    if(hit){if(st.tool!=='select')chooseTool('select');selected=hit.id}else selected=null;
    sync();openMenu(e,s,hit);
  },true);
  document.addEventListener('pointerdown',e=>{if(menu&&!menu.contains(e.target))closeMenu()},true);
  document.addEventListener('keydown',e=>{if(menu&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeMenu()}},true);
  for(const type of ['blur','resize'])window.addEventListener(type,closeMenu);

  // Text boxes: a real text field while typing, then a mark.
  function startEditor(s,item,p){
    finishEditor(true);
    const r=s.rect();if(!r)return;
    const format=!!s.textFormat,size=item?item.size:(format&&textFmt.size)||currentSize(s),color=item?item.color:st.color,at=item?item.points[0]:{x:p.x,y:p.y};
    const bold=format&&(item?item.bold===true:textFmt.bold),font=format?(item?(isTextFont(item.font)?item.font:'sans'):textFmt.font):'sans';
    const ta=document.createElement('textarea');ta.className='fa-editor';ta.maxLength=MAX_TEXT;ta.rows=1;ta.dir='auto';
    ta.setAttribute('aria-label','Type your text. Press Enter to finish, Shift+Enter for a new line.');
    const px=s.pagePixels?(item?wordsPx(item,r.width):textPx()*wordsZoom(s,at)):null,fs=px||Math.max(9,size*r.width);
    Object.assign(ta.style,{left:(r.left+at.x*r.width-6)+'px',top:(r.top+at.y*r.height-4)+'px',fontSize:fs+'px',color,maxWidth:Math.max(140,r.left+r.width-(r.left+at.x*r.width))+'px',fontWeight:bold?'700':'600',fontFamily:familyOf(font)});
    ta.value=item?item.text:'';
    const align=s.arrange?(item?item.align||'left':textAlign):'left';ta.style.textAlign=align;
    const grow=()=>{ta.style.height='auto';ta.style.height=ta.scrollHeight+'px';ta.style.width='auto';ta.style.width=Math.max(120,Math.min(ta.scrollWidth+8,r.width))+'px'};
    ta.addEventListener('input',()=>{grow();placeTextbar()});
    ta.addEventListener('keydown',e=>{
      e.stopPropagation();
      if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finishEditor(true)}
      else if(e.key==='Escape'){e.preventDefault();finishEditor(false)}
    });
    // Leaving for the text strip (a size, font or color choice) does not finish the words.
    ta.addEventListener('blur',()=>setTimeout(()=>{if(editor&&editor.ta===ta&&!textbar.contains(document.activeElement))finishEditor(true)},0));
    for(const type of ['pointerdown','click'])ta.addEventListener(type,e=>e.stopPropagation());
    editor={ta,s,item,at,size,px,color,align,bold,font,grow,anchor:px&&s===viewport?{id:newId('typing'),typing:true,tool:'text',px,points:[{x:at.x,y:at.y}]}:null};root.append(ta);grow();
    if(editor.anchor)holdWords();
    // The cursor goes in at once: on a slow computer, letters typed before the timer below would be lost.
    try{ta.focus({preventScroll:true})}catch{}
    if(item){selected=null;scheduleRender()}
    setTimeout(()=>{try{ta.focus({preventScroll:true})}catch{ta.focus()}},0);
    sync();
  }
  // The page under the typing box moved or was enlarged: the box goes with it.
  function moveEditor(){
    const a=editor&&editor.anchor;if(!a)return;const p=a.points[0];
    if(p.x===editor.at.x&&p.y===editor.at.y&&a.px===editor.px)return;
    const x=p.x*window.innerWidth,bigger=a.px!==editor.px;editor.at={x:p.x,y:p.y};editor.px=a.px;
    Object.assign(editor.ta.style,{left:(x-6)+'px',top:(p.y*window.innerHeight-4)+'px',fontSize:a.px+'px',maxWidth:Math.max(140,window.innerWidth-x)+'px'});
    if(bigger)editor.grow();
  }
  function finishEditor(save){
    if(!editor)return;if(editor.anchor){holdWords();moveEditor()}
    const {ta,s,item,at,size,px,color,align,bold,font,anchor}=editor;editor=null;if(anchor)holdWords();
    const text=ta.value.replace(/\r/g,'').split('\n').slice(0,8).join('\n').slice(0,MAX_TEXT);ta.remove();
    if(!save){scheduleRender();sync();return}
    const items=itemsOf(s);
    if(!text.trim()){if(item)commit(s,items.filter(i=>i.id!==item.id));sync();return}
    const same=item&&item.text===text&&(item.align||'left')===align&&item.color===color&&item.size===size&&(item.bold===true)===!!bold&&(item.font||'sans')===font;
    if(same){sync();return scheduleRender()}
    const mark={id:newId(s.idPrefix),tool:'text',color,size,...(px?{px}:{}),points:[{x:at.x,y:at.y}],text,...(s.arrange&&align!=='left'?{align}:{}),...(s.textFormat&&bold?{bold:true}:{}),...(s.textFormat&&font!=='sans'?{font}:{}),...(item?.plain===true?{plain:true}:{})};
    if(!item&&items.length>=(s.maxItems||MAX_ITEMS_DEFAULT)){showTip('That is a lot of marks. Use 🗑 Clear first.');return}
    commit(s,item?items.map(i=>i.id===item.id?mark:i):items.concat(mark));
    sync();
  }

  // ---------- The text strip: size, bold, font, color and left / center / right, right above the words ----------
  // It shows while words are being typed or picked (Select) on a surface that says `textFormat`, and changes the whole box.
  const textbar=document.createElement('div');textbar.className='fa-textbar';textbar.hidden=true;textbar.setAttribute('role','toolbar');textbar.setAttribute('aria-label','Text formatting');
  const SIZE_STEPS=[10,12,14,16,18,20,24,28,32,40,48,60,80];
  const tb={};
  (function buildTextbar(){
    const button=(text,title,on,cls)=>{const b=document.createElement('button');b.type='button';b.className='fa-tb'+(cls?' '+cls:'');b.textContent=text;b.title=title;b.setAttribute('aria-label',title);b.addEventListener('click',on);return b};
    const label=document.createElement('span');label.className='fa-tb-label';label.textContent='Text size';
    tb.smaller=button('A\u2212','Smaller letters',()=>stepText(-1));tb.size=document.createElement('span');tb.size.className='fa-tb-size';tb.bigger=button('A+','Bigger letters',()=>stepText(1));
    tb.bold=button('B','Bold',()=>formatText({bold:!(textTarget()||{}).bold}),'fa-tb-bold');tb.bold.setAttribute('aria-pressed','false');
    tb.font=document.createElement('select');tb.font.className='fa-tb-font';tb.font.setAttribute('aria-label','Font');tb.font.title='Font for the words';
    for(const key of Object.keys(TEXT_FONTS)){const o=document.createElement('option');o.value=key;o.textContent=TEXT_FONTS[key][0];tb.font.append(o)}
    for(const key of Object.keys(TROP_FONTS)){const o=document.createElement('option');o.value=key;o.textContent=TROP_FONTS[key][0];o.hidden=true;tb.font.append(o)}
    tb.font.addEventListener('change',()=>{formatText({font:tb.font.value});if(editor)try{editor.ta.focus({preventScroll:true})}catch{}});
    tb.colors=document.createElement('span');tb.colors.className='fa-tb-colors';tb.colors.setAttribute('role','group');tb.colors.setAttribute('aria-label','Word color');
    tb.aligns=ALIGNS.map(a=>button(a[0].toUpperCase()+a.slice(1),'Line the words up on the '+a,()=>formatText({align:a}),'fa-tb-align'));
    textbar.append(label,tb.smaller,tb.size,tb.bigger,tb.bold,tb.font,tb.colors,...tb.aligns);
    // Pressing the strip must not take the typing cursor out of the words.
    for(const type of ['pointerdown','mousedown'])textbar.addEventListener(type,e=>{if(!e.target.closest('select'))e.preventDefault();e.stopPropagation()});
    for(const type of ['pointermove','pointerup','click','dblclick','wheel','contextmenu','keydown'])textbar.addEventListener(type,e=>e.stopPropagation());
  })();
  // The words the strip is about: the box being typed, otherwise the picked words.
  function textTarget(){
    const s=surface();if(!s.textFormat||isDelegate(s))return null;
    if(editor&&editor.s===s)return{kind:'typing',size:editor.size,bold:!!editor.bold,font:editor.font||'sans',color:editor.color,align:editor.align||'left'};
    const item=st.tool==='select'&&selected?itemsOf(s).find(i=>i.id===selected&&i.tool==='text'):null;
    return item?{kind:'picked',item,size:item.size,bold:item.bold===true,font:isTextFont(item.font)?item.font:'sans',color:item.color,align:item.align||'left'}:null;
  }
  function formatText(patch){
    const s=surface(),now=textTarget();if(!now)return;
    const [minSize,maxSize]=s.textSizeRange||[.01,.08];
    if('size' in patch)patch.size=Math.min(maxSize,Math.max(minSize,Math.round(patch.size*1e4)/1e4));
    if(now.kind==='typing'){
      Object.assign(editor,patch);const ta=editor.ta,r=s.rect?.();
      if('size' in patch&&r)ta.style.fontSize=Math.max(9,patch.size*r.width)+'px';
      if('bold' in patch)ta.style.fontWeight=patch.bold?'700':'600';
      if('font' in patch)ta.style.fontFamily=familyOf(patch.font);
      if('color' in patch)ta.style.color=patch.color;
      if('align' in patch)ta.style.textAlign=patch.align;
      ta.dispatchEvent(new Event('input'));try{ta.focus({preventScroll:true})}catch{}
    }else{
      // Picked words: a changed copy takes their place. The usual look (left, not bold, standard font) is stored as nothing.
      const {align:_a,bold:_b,font:_f,...rest}=now.item,align='align' in patch?patch.align:now.item.align||'left',bold='bold' in patch?patch.bold:now.item.bold===true,font='font' in patch?patch.font:now.item.font||'sans';
      const made={...rest,...('size' in patch?{size:patch.size}:{}),...('color' in patch?{color:patch.color}:{}),
        ...(align!=='left'?{align}:{}),...(bold?{bold:true}:{}),...(font!=='sans'?{font}:{}),id:newId(s.idPrefix)};
      commit(s,itemsOf(s).map(i=>i.id===now.item.id?made:i));selected=made.id;scheduleRender();
    }
    // What was chosen is what the next words look like.
    if('size' in patch)textFmt.size=patch.size;
    if('bold' in patch)textFmt.bold=!!patch.bold;
    if('font' in patch)textFmt.font=patch.font;
    if('color' in patch)st.color=patch.color;
    if('align' in patch)textAlign=patch.align;
    sync();
  }
  function stepText(direction){
    const now=textTarget();if(!now)return;
    const px=Math.round(now.size*1000),next=direction>0?SIZE_STEPS.find(v=>v>px):[...SIZE_STEPS].reverse().find(v=>v<px);
    if(next)formatText({size:next/1000});
  }
  // Shown only while words are typed or picked; sits right above them (under them when there is no room above).
  function placeTextbar(){
    const s=surface(),now=mode==='open'&&!root.hidden?textTarget():null;
    if(!now){textbar.hidden=true;return}
    let box=null;
    if(now.kind==='typing')box=editor.ta.getBoundingClientRect();
    else{const r=s.rect?.();if(r){const b=boxOf(now.item,r.width,r.height);box={left:r.left+b.x1,top:r.top+b.y1,right:r.left+b.x2,bottom:r.top+b.y2}}}
    if(!box){textbar.hidden=true;return}
    // Colors of this surface; the chosen one is marked.
    const colors=colorsOf(s),key=colors.map(c=>c[0]).join();
    if(tb.colors.dataset.key!==key){
      tb.colors.dataset.key=key;
      tb.colors.replaceChildren(...colors.filter(c=>c[0]).map(([c,name])=>{const b=document.createElement('button');b.type='button';b.className='fa-tb-swatch';b.style.background=c;b.dataset.color=c;b.title=name;b.setAttribute('aria-label',name+' words');b.addEventListener('click',()=>formatText({color:c}));return b}));
    }
    for(const b of tb.colors.children)b.setAttribute('aria-pressed',String(b.dataset.color===now.color));
    tb.size.textContent=String(Math.round(now.size*1000));
    tb.bold.setAttribute('aria-pressed',String(now.bold));tb.font.value=now.font;
    tb.aligns.forEach((b,i)=>b.setAttribute('aria-pressed',String(ALIGNS[i]===now.align)));
    textbar.hidden=false;
    const w=textbar.offsetWidth||420,h=textbar.offsetHeight||44;
    let top=box.top-h-8;if(top<4)top=box.bottom+8;
    // Never over the Draw panel on the left.
    const barBox=!bar.hidden?bar.getBoundingClientRect():null,minLeft=barBox&&barBox.width?barBox.right+8:4;
    const left=Math.max(minLeft,Math.min(box.left+(box.right-box.left)/2-w/2,window.innerWidth-w-4));
    textbar.style.left=Math.round(left)+'px';textbar.style.top=Math.round(Math.max(4,Math.min(top,window.innerHeight-h-4)))+'px';
  }
  // A click anywhere else (not on the strip, not in the words) finishes the words.
  document.addEventListener('pointerdown',e=>{if(editor&&!textbar.contains(e.target)&&e.target!==editor.ta)finishEditor(true)},true);
  root.append(textbar);

  // Pointer tool: a dot follows the mouse, without catching any clicks.
  document.addEventListener('pointermove',e=>{
    if(mode!=='open'||st.tool!=='pointer')return;
    const s=surface();if(isDelegate(s))return;const r=s.rect();if(!r)return;
    const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    const next=x>=0&&x<=1&&y>=0&&y<=1?{x:round(x),y:round(y)}:null;
    if(!next&&!laser)return;laser=next;sendLive();scheduleRender();
  },{passive:true,capture:true});
  document.addEventListener('pointerleave',()=>{if(laser){laser=null;sendLive(true);scheduleRender()}});
  window.addEventListener('blur',()=>{if(laser){laser=null;sendLive(true);scheduleRender()}});

  // Keyboard: Delete removes the selected mark, Ctrl+Z undoes, Escape lets go.
  document.addEventListener('keydown',e=>{
    if(mode==='hidden'||root.hidden||surface().bare)return;
    if(e.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
    // One-letter shortcuts a surface asks for (the lesson: P, H, B, D, E, U). They also work while shrunk to the pencil.
    const s=surface(),hot=!e.ctrlKey&&!e.metaKey&&!e.altKey&&s.keys?s.keys[String(e.key).toLowerCase()]:null;
    if(hot){
      if(hot==='undo')undo();
      else if(supports(s,hot.tool)&&(!hot.variant||(variantsOf(s,hot.tool)||[]).some(k=>k[0]===hot.variant))){if(hot.variant)setVariant(hot.tool,hot.variant);chooseTool(hot.tool)}
      return;
    }
    if(mode!=='open')return;
    if((e.key==='Delete'||e.key==='Backspace')&&selected){if(deleteSelected()){e.preventDefault();e.stopPropagation()}}
    // Arrow keys move the picked mark 1 pixel (Shift: 10); the page does not scroll while a mark is picked.
    else if(selected&&ARROW_STEP[e.key]&&!e.ctrlKey&&!e.metaKey&&!e.altKey){if(nudgeSelected(ARROW_STEP[e.key],e.shiftKey?10:1)){e.preventDefault();e.stopPropagation()}}
    // Escape closes an open little menu first (and nothing else, so a full-screen lesson stays open).
    else if(e.key==='Escape'&&flyOpen){e.stopPropagation();closeFly()}
    else if(e.key==='Escape'&&selected){selected=null;scheduleRender();sync()}
    else if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&CAPTURES.has(st.tool)){e.preventDefault();e.stopPropagation();undo()}
  },true);

  // Moving the toolbar by its grip.
  (function(){
    let start=null;
    grip.addEventListener('pointerdown',e=>{
      e.preventDefault();e.stopPropagation();const r=bar.getBoundingClientRect();
      start={x:e.clientX,y:e.clientY,left:r.left,top:r.top};try{grip.setPointerCapture(e.pointerId)}catch{}grip.style.cursor='grabbing';
    });
    grip.addEventListener('pointermove',e=>{
      if(!start)return;const r=bar.getBoundingClientRect();
      const left=Math.max(4,Math.min(window.innerWidth-r.width-4,start.left+e.clientX-start.x));
      const top=Math.max(4,Math.min(window.innerHeight-r.height-4,start.top+e.clientY-start.y));
      Object.assign(bar.style,{left:left+'px',top:top+'px',right:'auto',bottom:'auto',transform:'none'});placeFly();
    });
    const end=()=>{start=null;grip.style.cursor=''};grip.addEventListener('pointerup',end);grip.addEventListener('pointercancel',end);
  })();

  // Dragging the pencil button — remembers position across sessions.
  (function(){
    const STORAGE_KEY='fttPencilPos';
    let pencilDrag=null,hasMoved=false;

    // Restore saved position.
    try{
      const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');
      if(saved&&Number.isFinite(saved.left)&&Number.isFinite(saved.top)){
        const left=Math.max(4,Math.min(window.innerWidth-56,saved.left));
        const top=Math.max(4,Math.min(window.innerHeight-56,saved.top));
        Object.assign(pencil.style,{left:left+'px',top:top+'px',right:'auto'});
      }
    }catch{}

    pencil.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      pencilDrag={id:e.pointerId,startX:e.clientX,startY:e.clientY,r:pencil.getBoundingClientRect()};
      hasMoved=false;
      try{pencil.setPointerCapture(e.pointerId)}catch{}
      pencil.classList.add('dragging');
    });
    pencil.addEventListener('pointermove',e=>{
      if(!pencilDrag||e.pointerId!==pencilDrag.id)return;
      const dx=e.clientX-pencilDrag.startX,dy=e.clientY-pencilDrag.startY;
      if(!hasMoved&&Math.hypot(dx,dy)<5)return; // ignore tiny jitter
      hasMoved=true;e.stopPropagation();
      const left=Math.max(4,Math.min(window.innerWidth-56,pencilDrag.r.left+dx));
      const top=Math.max(4,Math.min(window.innerHeight-56,pencilDrag.r.top+dy));
      Object.assign(pencil.style,{left:left+'px',top:top+'px',right:'auto'});
    });
    function endPencilDrag(e){
      if(!pencilDrag||e.pointerId!==pencilDrag.id)return;
      pencil.classList.remove('dragging');
      if(hasMoved){
        // Save position so it survives page refresh.
        try{const r=pencil.getBoundingClientRect();localStorage.setItem(STORAGE_KEY,JSON.stringify({left:r.left,top:r.top}))}catch{}
      }
      pencilDrag=null;
    }
    pencil.addEventListener('pointerup',e=>{
      endPencilDrag(e);
      // If the pointer didn't move, treat it as a click to open the bar.
      if(!hasMoved)openBar();
    });
    pencil.addEventListener('pointercancel',endPencilDrag);
    pencil.addEventListener('lostpointercapture',endPencilDrag);

    // Keep the pencil on-screen if the window resizes.
    window.addEventListener('resize',()=>{
      const r=pencil.getBoundingClientRect();
      const left=Math.max(4,Math.min(window.innerWidth-56,r.left));
      const top=Math.max(4,Math.min(window.innerHeight-56,r.top));
      if(left!==r.left||top!==r.top)Object.assign(pencil.style,{left:left+'px',top:top+'px',right:'auto'});
    });
  })();

  // ---------- Painting ----------
  function scheduleRender(){if(!frame)frame=requestAnimationFrame(render)}
  function render(){
    frame=0;if(root.hidden)return;
    moveEditor();
    placeTextbar();   // the text strip follows what is typed or picked
    const w=window.innerWidth,h=window.innerHeight,dpr=Math.min(window.devicePixelRatio||1,2);
    if(ink.width!==Math.round(w*dpr)||ink.height!==Math.round(h*dpr)){ink.width=Math.round(w*dpr);ink.height=Math.round(h*dpr)}
    const ctx=ink.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const s=surface(),r=s.rect?.();if(!r||isDelegate(s))return;
    layoutCapture();
    const at=p=>[r.left+p.x*r.width,r.top+p.y*r.height];
    ctx.save();ctx.beginPath();ctx.rect(r.left,r.top,r.width,r.height);ctx.clip();
    let items=s.renders?[]:itemsOf(s);
    // While a mark is dragged or resized, show where it will land.
    const moving=drag?.moved&&drag.item?{...drag.item,points:drag.resize?drag.points:drag.item.points.map(p=>({x:p.x+drag.dx,y:p.y+drag.dy}))}:null;
    if(moving){if(s.renders)items=[moving];else items=items.map(i=>i.id===drag.item.id?moving:i)}
    for(const it of items){
      if(!it.clip){drawItem(ctx,it,at,r.width);continue}
      ctx.save();ctx.beginPath();ctx.rect(it.clip.left,it.clip.top,it.clip.right-it.clip.left,it.clip.bottom-it.clip.top);ctx.clip();drawItem(ctx,it,at,r.width);ctx.restore();
    }
    if(draft&&!s.renders)drawItem(ctx,draft,at,r.width);
    // Selection box.
    const sel=selected&&itemsOf(s).find(i=>i.id===selected);
    if(sel&&mode==='open'){
      const shown=moving&&drag.item.id===sel.id?moving:sel;
      const b=boxOf(shown,r.width,r.height);
      ctx.setLineDash([6,4]);ctx.strokeStyle='#2563eb';ctx.lineWidth=1.5;ctx.strokeRect(r.left+b.x1-4,r.top+b.y1-4,b.x2-b.x1+8,b.y2-b.y1+8);ctx.setLineDash([]);
      // Handles: drag one to resize.
      if(st.tool==='select')for(const k of handlesOf(shown)){
        const [x,y]=at(k);ctx.fillStyle='#fff';ctx.fillRect(x-5,y-5,10,10);ctx.strokeRect(x-5,y-5,10,10);
      }
    }
    if(laser&&!s.drawsPoint&&mode==='open'&&st.tool==='pointer'){
      const [x,y]=at(laser);
      ctx.fillStyle='rgba(239,68,68,.35)';ctx.strokeStyle='#ef4444';ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(x,y,14,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle='#ef4444';ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }
  window.addEventListener('resize',()=>sync());
  // Pushed surfaces (a board or a video) can move or resize without telling us.
  setInterval(()=>{
    if(root.hidden||document.hidden)return;const s=surface();
    if(s!==lastSurface){sync();return}
    if(s!==viewport){const r=s.rect?.();const key=r?[r.left,r.top,r.width,r.height].map(Math.round).join():'';if(key!==(render.key||'')){render.key=key;layoutCapture();scheduleRender()}}
  },250);

  // ---------- Public API ----------
  window.FTTAnnotate={
    // The teacher's size for words (pixels at normal zoom) and its three choices.
    TEXT_PX,textPx,
    // fn(list) hears every change to the marks on the page; it may move a mark that has px. repaint() shows the change.
    // scaleAt(x,y): how enlarged the page under a spot of the window is (1: not).
    setWordsHolder(fn,scaleAt){wordsHolder=typeof fn==='function'?fn:null;wordsScale=typeof scaleAt==='function'?scaleAt:null},repaint(now){if(now){cancelAnimationFrame(frame);render()}else scheduleRender()},
    PALETTE,SIZE_SETS,KINDS,ALIGNS,cleanItem,drawItem,reorder,
    // role: 'teacher' shows the pencil everywhere. Anything else: only while a reason is on.
    setRole(next){
      const was=role;role=next==='teacher'?'teacher':next==='student'?'student':null;
      if(was===role)return;
      if(visible()&&mode==='hidden')mode='mini';
      if(!visible())return hideAll();
      sync();
    },
    // The teacher's permission for this student off their own whiteboard: 'none' (the default), 'point', 'highlight' or 'pen'.
    // While the student shares their screen, the toolbar appears, with only those tools, when this is not 'none'.
    setStudentLevel(next){
      const level=Object.prototype.hasOwnProperty.call(LEVEL_TOOLS,next)?next:'none';
      if(level===studentLevel)return;
      const before=studentLevel;studentLevel=level;
      if(role==='teacher')return;
      if(!visible())return hideAll();
      if(before==='none'&&reasons.has('sharing')){mount();st.tool=viewport.defaultTool;lastSurface=null;openBar(true);return}
      // A higher grant picks that tool for the student, so allowing Pen does not leave them on Pointer.
      if((level==='highlight'||level==='pen')&&LEVEL_TOOLS[level].includes(level))st.tool=level;
      sync();
    },
    // name: 'sharing' | 'whiteboard'. Turning a reason on opens the toolbar.
    setReason(name,on){
      on=!!on;if(reasons.has(name)===on)return;
      if(on){
        // Start with the surface's own tool: Hand on a page (the student keeps working), Pen on a whiteboard.
        reasons.add(name);mount();const s=stack[stack.length-1]||surface();st.tool=s.defaultTool&&supports(s,s.defaultTool)?s.defaultTool:'pointer';lastSurface=null;openFor=name==='whiteboard'?s:null;openBar(true);openFor=null;return}
      reasons.delete(name);
      if(!visible())return hideAll();
      if(!reasons.size&&autoOpened&&role==='teacher')mode='mini';
      sync();
    },
    // A surface: {id, label, rect(), getItems(), setItems(list), live?(draft,point), idPrefix, renders?, drawsPoint?,
    //   bare? (no toolbar, no drawing layer: the page underneath stays clickable), defaultTool?, tools?, colors?, defaultColor?, sizes?(tool), maxItems?, maxPoints?, autoOpen?, delegate?,
    //   variants?: {tool: [[id, icon, name], ...]}, keys?: {letter: 'undo' | {tool, variant?}}}
    // delegate: {apply({tool, shape, variant, color, size, open}), minimized?(), undo?(), clear?(), clearMenu?: items}
    push(s){
      if(!s||stack.includes(s))return;stack.push(s);mount();
      if(s.autoOpen&&visible()){mode='open';autoOpened=true;st.tool=s.defaultTool&&supports(s,s.defaultTool)?s.defaultTool:st.tool;lastSurface=null}
      sync();
    },
    release(s){
      const i=stack.indexOf(s);if(i<0)return;
      try{s.live?.(null,null)}catch{}
      stack.splice(i,1);seen.delete(s);if(lastSurface===s){selected=null;draft=null;laser=null;finishEditor(false)}
      if(s.autoOpen&&autoOpened&&role==='teacher'&&!reasons.size)mode='mini';
      sync();
    },
    refresh(){sync()},
    // Page buttons under the drawing tools. fn({surface, role, mode}) returns a list of items:
    //   {id, icon, label, title, onClick} or {id, icon, label, title, items} where items is a list (or a function
    //   that returns one) of menu rows: {icon, label, onClick, heading?, danger?, pressed?, disabled?, hidden?, keepOpen?}.
    // Extra item switches: primary (stands out), danger (red), badge (small count), disabled, hidden.
    // setActions(fn, {anchor}) — the optional anchor() says where the row goes: the board's {left, width} on the screen,
    // or null when the page gives no place (the row then sits at the top of the screen).
    // setToolActions(fn) — the same kind of items, as buttons in the tool column (after the tools, or in the order each item's `order` says).
    // setHidePencil(true) — never show the floating pencil button (the classroom has its own way back to the tools).
    // openPanel(key, anchorElement, items) — a small labeled panel of big tiles right next to any button of the page (items as in setActions).
    openPanel(key,anchorElement,items){openFly(key,()=>anchorElement,items,'tiles',true)},
    closePanel(){closeFly()},
    setHidePencil(on){hidePencil=!!on;sync()},
    setToolActions(fn){extraFn=typeof fn==='function'?fn:null;sync()},
    setActions(fn,opts){actionsFn=typeof fn==='function'?fn:null;actionsAnchor=opts&&typeof opts.anchor==='function'?opts.anchor:null;sync()},
    // Where the row of class buttons is on the screen (null while it is hidden).
    actionsRect(){return actionBox.hidden||root.hidden?null:actionBox.getBoundingClientRect()},
    // Where the open toolbar is on the screen (null while it is hidden or shrunk to the pencil).
    barRect(){return mode==='open'&&!root.hidden?bar.getBoundingClientRect():null},
    // Pick a tool from code (for example: a whiteboard starts with a black pen).
    select(tool,opts={}){if(opts.shape)st.shape=opts.shape;if(opts.variant)setVariant(tool,opts.variant);if(opts.color&&toolColors[tool])toolColors[tool]=opts.color;if(opts.color)st.color=opts.color;chooseTool(tool)},
    open(){openBar(false)},
    minimize,
    state:()=>({role,mode,tool:st.tool,reasons:[...reasons],surface:surface().id}),
    // Move / resize helpers for marks, shared with the teacher's lesson (pdf-mode.js).
    geometry,
    // The CSS font of one text mark (bold and font included), for pages that draw the words themselves.
    textFontCss,isTextFont,
    // True for the toolbar, the pencil and the drawing layer (pages with an activity lock let these through).
    owns(node){return !root.hidden&&!!node&&root.contains(node)}
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
