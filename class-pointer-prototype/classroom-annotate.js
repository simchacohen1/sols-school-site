'use strict';
/* Class Pointer classroom page: the shared drawing toolbar (annotation-toolbar.js) is the only toolbar.
   The lesson is the toolbar's surface. Choosing a tool on the toolbar just picks the matching tool in the
   lesson's own (hidden) tool, color and size menus, so everything goes to the class exactly as before
   (same permissions, same limits).

   Teacher: the toolbar opens by itself whenever a lesson is live. Besides the drawing tools it has
   • kinds of a tool: pointer shapes, highlight box, triangle (click the chosen tool again);
   • Clear: my drawings, my pointer, everyone's drawings, all pointers;
   • Students (who can point and draw), a red Stop in full screen, Switch presentation (what students see, zoom
     the shared screen) and More (full screen, spotlight);
   • keys: P pointer, H highlight, B highlight box, D pen, E eraser, U undo.
   It sits in its own strip on the left, so it never covers the lesson.

   Student who joined with a class link (?room=): the same toolbar, with only the tools the teacher allowed.
   It shows only while the teacher allows at least one tool. */
(function(){
  const B=window.ClassPointerBridge,FA=window.FTTAnnotate;
  if(!B||!FA)return;
  const $=id=>document.getElementById(id);
  const teacher=!!B.isTeacher;
  const toolSel=$(teacher?'teacherTool':'studentTool'),colorSel=$(teacher?'teacherColor':'studentColor'),sizeSel=$(teacher?'teacherSize':'studentSize'),stage=$('stage');
  if(!toolSel||!colorSel||!sizeSel||!stage)return;
  const usable=id=>{const node=$(id);return !!node&&!node.disabled};
  const click=id=>{if(usable(id))$(id).click()};
  const hasClass=name=>document.body.classList.contains(name);

  // ---------- Toolbar tools <-> the lesson's own tool menu ----------
  // [toolbar kind, icon, name, value in the lesson's tool menu (when it differs)]
  const POINTERS=[['target','◎','Target'],['arrow','➤','Arrow'],['star','★','Star'],['heart','♥','Heart'],['paw','🐾','Paw print'],['sparkle','✦','Sparkle']];
  const HIGHLIGHTS=[['highlight','🖍','Freehand'],['box','▨','Box highlighter']];
  // Each closed shape comes twice: an outline and a filled one (the filled one is the same tool, drawn filled with its color).
  // [toolbar kind, icon, name, value in the lesson's tool menu, filled?]
  const SHAPES=[['rect','▭','Rectangle','rectangle'],['rectf','▬','Filled rectangle','rectangle',true],['ellipse','◯','Circle','ellipse'],['ellipsef','⬤','Filled circle','ellipse',true],['triangle','△','Triangle','triangle'],['trianglef','▲','Filled triangle','triangle',true],['line','━','Line','line'],['arrow','➜','Arrow','pen-arrow']];
  const HIGHLIGHT_SHAPES=[['highlight-rectangle','▧','Highlight box'],['highlight-ellipse','◉','Highlight ellipse']];
  const SELECTABLE=['whiteboard','pdf','webpage'];
  // The Highlight box and ellipse are in Shapes on every lesson, a shared screen too.
  const highlightShapes=()=>[...SELECTABLE,'screen'].includes(B.lessonKind?.())?HIGHLIGHT_SHAPES:[];
  const lessonShapes=()=>[...SHAPES.slice(0,2),...highlightShapes().slice(0,1),...SHAPES.slice(2,4),...highlightShapes().slice(1),...SHAPES.slice(4)];
  // The Highlight tool's menu: Freehand, Box, Ellipse (the same see-through shapes as in Shapes), then the old box highlighter.
  const highlightKinds=()=>[HIGHLIGHTS[0],...highlightShapes().map(([id,icon,name])=>[id,icon,name.replace('Highlight ','').replace(/^./,c=>c.toUpperCase())]),HIGHLIGHTS[1]];
  let shapeVariant='rect';
  const shapeNamed=(value,filled)=>SHAPES.find(kind=>valueOf(kind)===value&&(kind[4]===true)===filled);
  const valueOf=kind=>kind[3]||kind[0];
  // The teacher's choices show up as disabled options in the student's tool menu.
  const allowed=value=>{if(toolSel.disabled)return false;const o=Array.from(toolSel.options).find(o=>o.value===value);return !!o&&!o.disabled};
  const kinds=list=>list.filter(kind=>allowed(valueOf(kind))).map(kind=>kind.slice(0,3));
  // Students can select their own highlight shapes on the whiteboard and PDF.
  const canSelect=()=>allowed('select')&&(teacher?['whiteboard','pdf','webpage'].includes(B.lessonKind?.()):(highlightShapes().length>0&&SELECTABLE.includes(B.lessonKind?.()))||!!B.selectsPieces?.());
  // The arrow: where Select works it is also the mouse (scroll, drag the page, click a link), so there is one
  // button for both. A shared screen keeps the plain Mouse.
  const arrow=tool=>tool==='pointer'||tool==='hand'||tool==='select';
  function tools(){
    // One Pointer for the mouse and the dot (clicks, typing and scrolling work as usual), then Select for marks.
    const out=['pointer'];
    if(canSelect())out.push('select');
    if(kinds(highlightKinds()).length)out.push('highlight');
    if(allowed('text'))out.push('text');
    if(kinds(lessonShapes()).length)out.push('shape');
    if(allowed('eraser'))out.push('eraser');
    if(allowed('pen'))out.push('pen');
    return out;
  }
  let fromLesson=false;
  function set(select,value){
    if(value==null||select.disabled)return;value=String(value);
    if(select.value===value)return;
    const option=Array.from(select.options).find(o=>o.value===value);if(!option||option.disabled)return;
    select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  // A color the teacher picked with the custom picker becomes a choice of the lesson's own color menu, so everything goes to the class as before.
  function setColor(color){
    if(teacher&&/^#[0-9a-f]{6}$/i.test(color||'')&&!Array.from(colorSel.options).some(o=>o.value.toLowerCase()===color.toLowerCase())){const o=document.createElement('option');o.value=color.toLowerCase();o.textContent='Custom '+color;colorSel.append(o)}
    set(colorSel,color);
  }
  // '' in the student's color menu is the class color the teacher gave him.
  const colors=Array.from(colorSel.options).filter(o=>!o.value||/^#[0-9a-f]{6}$/i.test(o.value)).map(o=>[o.value.toLowerCase(),o.textContent.trim()]);
  const sizes=Array.from(sizeSel.options).map(o=>Number(o.value)).filter(Number.isFinite);
  const black=colors.find(c=>/black/i.test(c[1]))?.[0];
  const expanded=()=>stage.classList.contains('lesson-fullscreen')||document.fullscreenElement===stage;
  // The lesson is in front (not the Student screens or Student whiteboards gallery, not the student's own whiteboard).
  const inFront=()=>!hasClass('cp-student-workspace')&&!(!teacher&&hasClass('boards-on'));
  const studentMay=()=>!!(B.allowed?.()||B.writingAllowed?.('highlight')||B.writingAllowed?.('pen')||B.writingAllowed?.('select'));
  const lessonOn=()=>teacher?!!B.lessonKind?.():studentMay();
  const lesson={id:'classroom',
    get defaultTool(){return teacher&&B.lessonKind?.()==='whiteboard'?(canSelect()?'select':'pen'):'pointer'},
    get tools(){return tools()},
    get variants(){return{pointer:kinds(POINTERS),highlight:kinds(highlightKinds()),shape:kinds(lessonShapes())}},
    // On the lesson the Pointer is also the mouse: click, type and scroll as usual while the class sees a dot where you point.
    toolLabels:{pointer:['🔴','Pointer',teacher?'Use the page normally: click, type, scroll and move the shared screen. The class sees a dot where you point.':'Use the page normally: click, type and scroll. Your teacher sees a dot where you point.'],
      select:['🖱️','Select','Click one of your marks to pick it: drag to move it, drag a corner to resize it, click a color or a size. Click words again to type in them. Everything else works like a normal mouse: scroll, drag the page, click a link to open it for the class.',6]},
    // Only the tools this lesson has are shown; words have their own size control under the lesson.
    hideUnused:true,ownTextSize:true,
    // Teacher: the tools in the order of the classroom layout; no floating pencil, no Hide, and Clear lives in the More menu.
    alwaysLabels:teacher,toolOrder:teacher?{pointer:1,pen:2,highlight:3,shape:4,text:5,select:6,eraser:7}:undefined,
    fixedIcons:teacher?{shape:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="12" width="9" height="9" rx="1.5"/><circle cx="16" cy="8" r="5"/><path d="M15 21l3-6 3 6z"/></svg>'}:undefined,
    toolPanelExtras:teacher?{pointer:()=>pointerExtras(),text:()=>textExtras()}:undefined,toolNames:teacher?{highlight:'Highlighter'}:undefined,noPencil:teacher,noHide:teacher,noClear:teacher,
    // A color of your own, and Fill for shapes (the teacher's whiteboard, PDF and webpage marks).
    customColor:teacher,
    keys:{p:{tool:'pointer'},h:{tool:'highlight',variant:'highlight'},b:{tool:'highlight',variant:'box'},d:{tool:'pen'},e:{tool:'eraser'},u:'undo'},
    get label(){return !teacher?'Your tools for the lesson. Your teacher chooses which ones you can use.':canSelect()?'Drawing on your lesson. Students see it. The arrow picks your marks and works as your mouse.':'Drawing on your lesson. Students see it. (Select is not available on a shared screen.)'},
    rect:()=>lessonOn()&&inFront()?stage.getBoundingClientRect():null,
    colors:colors.length?colors:undefined,
    variantColor:(tool,variant)=>tool==='highlight'||(tool==='shape'&&HIGHLIGHT_SHAPES.some(kind=>kind[0]===variant))?{key:'highlight',defaultColor:'#ffcc00'}:null,
    defaultColor:teacher?undefined:'',
    sizes:()=>sizes.length?sizes:undefined,
    delegate:{
      apply({tool,variant,color,size,open}){
        if(fromLesson)return;
        B.setNavigation?.(arrow(tool)&&open,tool==='pointer');
        if(tool==='pointer'||tool==='highlight')set(toolSel,variant);
        else if(tool==='shape'){shapeVariant=variant;set(toolSel,valueOf(lessonShapes().find(kind=>kind[0]===variant)||[]))}
        else if(['text','eraser','pen','select'].includes(tool))set(toolSel,tool);
        if(tool!=='hand'&&tool!=='eraser'&&tool!=='select'){setColor(color);set(sizeSel,size)}
        // A filled kind of shape draws filled with its color.
        window.ClassPointerPdf?.setFill?.(tool==='shape'&&SHAPES.find(kind=>kind[0]===variant)?.[4]===true);
      },
      minimized(){B.setNavigation?.(false)},
      // Select: a color click recolors the picked mark (true = handled, the tool stays Select).
      recolor:color=>!!window.ClassPointerPdf?.recolorSelected?.(color),
      // Select: a size click makes the picked mark (words too) smaller or bigger.
      resize:size=>!!window.ClassPointerPdf?.resizeSelected?.(size),
      // Words: Small, Medium, Large under the colors, for the next words or the picked ones (teacher).
      pickedText:()=>!!window.ClassPointerPdf?.pickedTextPx?.(),
      textPx:()=>window.ClassPointerPdf?.pickedTextPx?.()||(window.ClassPointerPdf?.isOpen?.()?window.ClassPointerPdf.newTextPx?.():0)||0,
      resizeText:px=>!!window.ClassPointerPdf?.resizePickedText?.(px),
      // Select: a picked shape can be an outline or filled (the same two icons as in the Shapes menu). null when no shape is picked.
      shapeStyle:()=>{const p=window.ClassPointerPdf?.pickedShape?.();if(!p)return null;return{outline:shapeNamed(p.tool,false)?.[1]||'▭',filled:shapeNamed(p.tool,true)?.[1]||'▬',filledNow:p.filled}},
      setShapeStyle:filled=>!!window.ClassPointerPdf?.fillSelected?.(filled),
      undo(){click(teacher?'undoTeacherHighlight':'undoStudentHighlight')},
      // A student can only clear his own drawings. The teacher gets the four choices.
      clear:teacher?undefined:()=>click('clearStudentHighlights'),
      clearMenu:teacher?()=>[
        {heading:'Mine'},
        {icon:'✏️',label:'My drawings',onClick:()=>click('clearTeacherHighlights')},
        {icon:'🔴',label:'My pointer',onClick:()=>click('clearTeacher')},
        {heading:'Whole class'},
        {icon:'🧽',label:'Everyone’s drawings',danger:true,onClick:()=>click('clearAllHighlights')},
        {icon:'🧹',label:'All pointers',danger:true,onClick:()=>click('clearAll')}
      ]:undefined
    }};
  // Something else changed the lesson's tool (for example the teacher took a tool away): show it on the toolbar.
  toolSel.addEventListener('change',()=>{
    const v=toolSel.value;let tool=null,variant;
    if(POINTERS.some(kind=>kind[0]===v)){tool='pointer';variant=v}
    else if(HIGHLIGHTS.some(kind=>kind[0]===v)){tool='highlight';variant=v}
    else if(HIGHLIGHT_SHAPES.some(kind=>kind[0]===v)){tool=FA.state().tool==='highlight'?'highlight':'shape';variant=v}
    else if(SHAPES.some(kind=>valueOf(kind)===v)){tool='shape';const current=SHAPES.find(kind=>kind[0]===shapeVariant);variant=current&&valueOf(current)===v?current[0]:SHAPES.find(kind=>valueOf(kind)===v)[0]}
    else if(['pen','text','eraser','select'].includes(v))tool=v;
    if(!tool||FA.state().surface!=='classroom')return;
    fromLesson=true;try{FA.select(tool,{variant})}finally{fromLesson=false}
  });

  // ---------- Student (class link): the toolbar shows while the teacher allows a tool ----------
  if(!teacher){
    let pushed=false,lastSig='';
    const check=()=>{
      const on=studentMay()&&inFront();
      if(on&&!pushed){pushed=true;FA.push(lesson)}
      else if(!on&&pushed){pushed=false;FA.release(lesson)}
      FA.setReason('lesson',on);
      const sig=on?tools().join()+'|'+[POINTERS,highlightKinds(),lessonShapes()].map(list=>kinds(list).length).join():'';
      if(sig!==lastSig){lastSig=sig;FA.refresh()}
      const s=FA.state();
      if(pushed&&s.surface==='classroom'&&s.mode==='open'&&arrow(s.tool)&&!B.navigating?.())B.setNavigation?.(true,s.tool==='pointer');
    };
    setInterval(()=>{if(!document.hidden)check()},400);check();
    return;
  }

  // ---------- Teacher ----------
  FA.setRole('teacher');
  FA.setHidePencil?.(true);
  const live=()=>hasClass('cp-is-live');
  const stopLabel=()=>$('cpStopBtn')?.textContent.trim()||'Stop';
  const SOURCES=[['shareScreen','🖥','Share my screen'],['openBrowserTab','📷','Share a still picture instead'],['openWhiteboard','📝','Whiteboard'],['openPdf','📄','PDF'],['pointerPdfLibrary','📚','My library'],['pointerWorksheet','📝','Fill-in worksheet'],['openWebpage','🌐','Webpage'],['openInteractive','👆','Interactive']];
  // While a screen is shared, viewport.js adds these buttons (kept hidden in #tbViewSlot).
  const VIEW=[['viewChooseArea','✂️','Choose the part to share'],['viewShareFull','🖥','Share the whole screen'],['viewZoomIn','➕','Zoom in',true],['viewZoomOut','➖','Zoom out',true],['viewMove','✋','Move the zoomed view',true]];
  function lessonItems(){
    const out=[{heading:live()?'Switch to':'Teach from'}];
    for(const [id,icon,label] of SOURCES)if($(id))out.push({icon,label,hidden:!usable(id),onClick:()=>click(id)});
    if($('viewChooseArea')){
      out.push({heading:'What students see'+($('viewZoomLabel')?' · '+$('viewZoomLabel').textContent:'')});
      for(const [id,icon,label,keepOpen] of VIEW)if($(id))out.push({icon,label,keepOpen,hidden:!usable(id),pressed:id==='viewMove'?$(id).getAttribute('aria-pressed')==='true':undefined,onClick:()=>click(id)});
    }
    if(live())out.push({heading:'Finished'},{icon:'⏹',label:stopLabel(),danger:true,onClick:()=>click('cpStopBtn')});
    return out;
  }
  function sendItems(){
    // A PDF is open: send this PDF itself. (There is no whiteboard then: "This whiteboard" only said to open one first.)
    if(window.ClassPointerPdf?.active?.()&&!isBoard()&&window.PointerPdfLibrary?.hasCurrent?.())return [
      {icon:'📄',label:'This PDF',onClick:()=>void window.PointerPdfLibrary.sendCurrent()},
      {icon:'📚',label:'Another PDF from my library',onClick:()=>window.PointerPdfLibrary.openForSend?.()}
    ];
    // A whiteboard with several pages: send the page on the screen (one picture, as always) or every page (one page each).
    const pages=window.ClassPointerPdf?.pagesInfo?.(),send=window.FTTSavedWork?.sendCurrent;
    const board=pages&&pages.count>1?[
      {icon:'📝',label:'This page (page '+(pages.current+1)+')',hidden:!send,onClick:()=>window.FTTSavedWork?.sendCurrent?.({page:pages.current+1})},
      {icon:'📚',label:'All '+pages.count+' pages',hidden:!send,onClick:()=>window.FTTSavedWork?.sendCurrent?.({all:true})}
    ]:[{icon:'📝',label:'This whiteboard',hidden:!window.FTTSavedWork?.sendCurrent,onClick:()=>window.FTTSavedWork?.sendCurrent?.()}];
    return [
      ...board,
      {icon:'📄',label:'A PDF from my library',hidden:!window.PointerPdfLibrary?.openForSend,onClick:()=>window.PointerPdfLibrary?.openForSend?.()}
    ];
  }
  // ---------- The bottom bar (Pages, Share) and the class buttons on the top bar ----------
  const pdfApi=()=>window.ClassPointerPdf;
  const isBoard=()=>B.lessonKind?.()==='whiteboard';
  const panelApi=()=>window.ClassPointerStudentsPanel;
  // "📋 Paste" -> icon 📋, label Paste. A glyph-only button (－ ＋) takes its label from its title.
  function iconAndLabel(node){
    const text=node.textContent.trim(),m=/^([^\p{L}\p{N}\s]+)\s+(\S.*)$/u.exec(text);
    if(m)return{icon:m[1],label:m[2]};
    if(!/[\p{L}\p{N}]/u.test(text))return{icon:text,label:(node.title||'').split(/[.(]/)[0].trim()};
    return{icon:'',label:text};
  }
  // The page controls of the bottom bar: ◀ [number / total] ▶. Typing a number and pressing Enter jumps to that page.
  function pageItems(){
    const api=pdfApi(),nav=api?.pageNav?.(),out=[];
    if(!(nav&&nav.count>0))return out;
    const n=nav.count,go=index=>{index=Math.max(0,Math.min(n-1,index));if(nav.kind==='board')void api.showPage?.(index);else api.goToPage?.(index)};
    out.push({id:'page-prev',icon:'◀',label:'Back',title:'Previous page',disabled:nav.current<=0,onClick:()=>go(nav.current-1)});
    out.push({id:'page-box',label:(nav.current+1)+'/'+n,render(){
      const box=document.createElement('span');box.className='fa-pagebox';
      const input=document.createElement('input');input.type='number';input.min='1';input.max=String(n);input.step='1';input.inputMode='numeric';
      input.value=String(nav.current+1);input.title='Type a page number and press Enter';input.setAttribute('aria-label','Page number, 1 to '+n);
      const jump=()=>{const v=Math.round(Number(input.value));if(input.value===''||!Number.isFinite(v)){input.value=String(nav.current+1);return}go(v-1)};
      input.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();jump();input.blur()}else if(e.key==='Escape'){input.value=String(nav.current+1);input.blur()}});
      for(const type of ['keyup','keypress'])input.addEventListener(type,e=>e.stopPropagation());
      input.addEventListener('change',jump);
      const total=document.createElement('span');total.className='fa-pagetotal';total.textContent='/ '+n;
      box.append(input,total);return box;
    }});
    out.push({id:'page-next',icon:'▶',label:'Next',title:'Next page',disabled:nav.current>=n-1,onClick:()=>go(nav.current+1)});
    return out;
  }
  // The buttons of the old row under the lesson (zoom, Paste, Copy board, two pages...), read live from that row so they stay the same buttons.
  const SKIP_NAV=/^(Previous page|Next page|Jump to this page|Hide these buttons)/;
  function navButtons(){
    const nav=document.getElementById('pdfNav');if(!nav)return[];
    const spread=!!pdfApi()?.getLayout?.().spread;
    return Array.from(nav.children).filter(b=>b.tagName==='BUTTON'&&!SKIP_NAV.test(b.title||'')&&!b.classList.contains('pdf-upload-btn')&&!b.classList.contains('pdf-close')&&(spread||!b.classList.contains('pdf-spread-only')));
  }
  function navItems(){
    return navButtons().filter(b=>!b.hidden).map(b=>({...iconAndLabel(b),title:b.title,disabled:b.disabled,hidden:b.disabled,onClick:()=>b.click()}));
  }
  // Export PDF: every page as a picture, through the browser's own print window (choose "Save as PDF" there).
  async function exportPdf(){
    const api=pdfApi();
    let blobs=null;
    try{blobs=await api?.exportPagePngs?.()}catch(_){blobs=null}
    if(!blobs||!blobs.length){B.status('Open the whiteboard first, then try Export PDF.');return}
    const urls=blobs.map(blob=>URL.createObjectURL(blob));
    const frame=document.createElement('iframe');frame.setAttribute('aria-hidden','true');frame.style.cssText='position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none';
    document.body.append(frame);
    const d=frame.contentDocument;d.open();
    d.write('<!doctype html><title>Whiteboard</title><style>@page{size:landscape;margin:0}html,body{margin:0}img{display:block;width:100%;page-break-after:always}</style>'+urls.map(u=>'<img src="'+u+'" alt="">').join(''));d.close();
    await Promise.all(Array.from(d.images).map(img=>img.complete?1:new Promise(done=>{img.onload=img.onerror=done})));
    frame.contentWindow.focus();frame.contentWindow.print();
    B.status('In the print window, choose Save as PDF.');
    setTimeout(()=>{frame.remove();urls.forEach(u=>URL.revokeObjectURL(u))},120000);
  }
  function groupItems(){
    const groups=window.ClassPointerBoards?.groups,active=!!groups?.active?.();
    return [
      {icon:'\u{1F3B2}',label:active?'Change groups':'Make groups',title:'Split the students into groups, move a student, or rename a group',onClick:()=>groups?.open?.()},
      {icon:'\u{1F4BE}',label:'Save group boards',title:'Save every group’s board in your whiteboard files',hidden:!active,onClick:()=>groups?.save?.()}
    ];
  }
  // What am I teaching from: a new whiteboard, a PDF, a webpage or my screen (and, while a screen is shared, what students see of it).
  function slidesItems(){
    const api=pdfApi(),items=lessonItems().map((item,i)=>i===0&&item.heading?{heading:'Teach from'}:item);
    // Add slide / Duplicate slide / View slides (the overview: drag to reorder, duplicate, delete) come first, on a whiteboard.
    const nav=isBoard()?api?.pageNav?.():null,mine=[];
    if(nav&&nav.kind==='board'){
      mine.push({heading:'This whiteboard'},
        {icon:'➕',label:'Add slide',title:'Add a blank slide after this one',disabled:nav.count>=nav.max,onClick:()=>void api.addPage?.(false)},
        {icon:'⧉',label:'Duplicate slide',title:'Copy this slide, with everything on it, right after it',disabled:nav.count>=nav.max,onClick:()=>void api.duplicateCurrentPage?.()},
        {icon:'🗂️',label:'View slides',title:'Small pictures of every slide: drag to put them in a different order, duplicate or delete a slide',onClick:()=>api.openSlidesOverview?.()});
    }
    if(isBoard()&&api?.newSlides)mine.push({icon:'🆕',label:'New slides',title:'Start a new, blank whiteboard for the class. This one is saved in My files first.',onClick:()=>void api.newSlides()});
    return [...mine,...items];
  }
  function clearItems(){
    const board=isBoard();
    return [
      {icon:'🧽',label:board?'Clear whiteboard':'Clear my drawings',title:'Erase all my drawings here',onClick:()=>click('clearTeacherHighlights')},
      {icon:'🔴',label:'Clear my pointer',onClick:()=>click('clearTeacher')},
      {icon:'👥',label:'Clear students’ drawings',title:'Erase everyone’s drawings on my lesson',danger:true,onClick:()=>click('clearAllHighlights')},
      {icon:'🧹',label:'Clear all pointers',danger:true,onClick:()=>click('clearAll')}
    ];
  }
  // Items that moved out of the old More menu, each to where it belongs.
  const navBtn=prefix=>navButtons().find(b=>(b.title||'').startsWith(prefix));
  const tile=(b,extra)=>b&&!b.hidden&&!b.disabled?{...iconAndLabel(b),title:b.title,onClick:()=>b.click(),...extra}:null;
  // Insert: a picture or PDF, Import slides, Paste, and (when there are pictures) Move pictures.
  function insertItems(){
    return [
      {icon:'🖼️',label:'Picture or PDF',title:'Insert pictures (jpg, png, gif, webp) or a PDF onto the whiteboard',hidden:!pdfApi()?.openUpload,onClick:()=>pdfApi()?.openUpload?.()},
      {icon:'📖',label:'Pasuk or Mishnah',title:'Put pesukim or mishnayos on your whiteboard as large, clear text',hidden:!window.ClassPointerBoards?.pickWords,onClick:()=>window.ClassPointerBoards?.pickWords?.()},
      {icon:'🎞️',label:'Import slides',title:'Bring in a PowerPoint or Google Slides deck: each slide becomes a page, and every text box, picture and shape can be moved',hidden:!window.ClassPointerSlideImport||!pdfApi()?.importInfo,onClick:()=>window.ClassPointerSlideImport?.open()},
      tile(navBtn('Put the picture or words'),{icon:'📋',label:'Paste'}),
      tile(navBtn('Move, resize or remove pictures'),{icon:'🖼️',label:'Move pictures'})
    ].filter(Boolean);
  }
  // Pointer: Spotlight sits with the kinds of pointer.
  function pointerExtras(){
    const spot=$('spotlight');
    return spot?[{icon:'🔦',label:spot.checked?'Spotlight: on':'Spotlight',title:'Dim the lesson around your pointer',pressed:spot.checked,
      onClick(){spot.checked=!spot.checked;spot.dispatchEvent(new Event('change',{bubbles:true}))}}]:[];
  }
  // Text: change the words added last.
  function textExtras(){return [tile(navBtn('Change the words you added last'),{icon:'✏️',label:'Edit latest text'})].filter(Boolean)}
  // Zoom: − / Whole page / Fit width / + (the page layouts moved into the ⋯ menu).
  function zoomItems(){
    const api=pdfApi();
    if(!api?.isOpen?.())return[];
    const out=[];
    const add=(prefix,extra)=>{const t=tile(navBtn(prefix),{...extra});if(t)out.push(t)};
    add('Zoom out',{icon:'－',label:'Zoom out',id:'zoom-out'});
    add('Fit the page',{icon:'⤢',label:'Whole page',id:'zoom-fit'});
    add('Fit width',{icon:'↔',label:'Fit width',id:'zoom-fit-width'});
    add('Zoom in',{icon:'＋',label:'Zoom in',id:'zoom-in'});
    return out;
  }
  // Is the teacher showing something to the students right now (PDF, whiteboard, webpage or screen)?
  const presenting=()=>!!pdfApi()?.isOpen?.()||usable('stopScreen');
  function stopPresenting(){
    const stop=$('cpStopBtn');
    if(stop){stop.click();return}
    if(pdfApi()?.isOpen?.())pdfApi().close?.();
    click('stopScreen');
  }
  // An Interactive is open: the same Share place as a whiteboard. Whether the boys see it (and how many really do), Send to students
  // (to every boy who does not have it yet) and ⏹ Stop sharing / ▶ Show to students (owner, 14 Dec 2026).
  const ia=()=>!!window.ClassPointerInteractive?.active?.();
  function iaItems(){
    const I=window.ClassPointerInteractive,on=!!I?.isShared?.(),sum=on?I?.seeing?.():null;
    const text=on?('📡 Shared with the boys'+(sum&&sum.total?' · '+(sum.notYet.length?'⚠ ':'✓ ')+sum.seeing+'/'+sum.total+' see it':'')):'🔒 Only you see it';
    return [
      {id:'ia-share-state',label:text,render(){
        const tag=document.createElement('span');tag.className='fa-sharestate'+(on?' fa-shared':' fa-private');tag.id='cpiaShareState';
        tag.setAttribute('role','status');tag.textContent=text;tag.title=on?'The boys in the lesson see this Interactive.':'The boys do not see this Interactive now.';
        tag.style.cssText='display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;font:700 13px system-ui,sans-serif;white-space:nowrap;'+(on?'background:#dcfce7;color:#166534':'background:#fee2e2;color:#991b1b');
        return tag;
      }},
      {id:'quick-send',icon:'📤',label:'Send to students',title:on?'Send the Interactive again to every boy who does not see it yet':'Show the Interactive to every boy in the lesson',cls:'fa-main',onClick:()=>{if(on)I?.sendAgain?.();else I?.share?.(true)}},
      on?{id:'quick-stop',icon:'⏹',label:'Stop sharing',title:'Stop showing the Interactive to the boys. It stays open for you.',danger:true,onClick:()=>I?.share?.(false)}
        :{id:'quick-stop',icon:'▶',label:'Show to students',title:'Start showing the Interactive to the whole class. Right now only you can see it.',cls:'fa-main fa-go',onClick:()=>I?.share?.(true)}
    ];
  }
  // The ⋯ menu: layouts, saving, templates and clearing.
  function moreItems(){
    const board=isBoard(),api=pdfApi(),spread=!!api?.getLayout?.().spread,out=[];
    const raw=prefix=>Array.from(document.getElementById('pdfNav')?.children||[]).find(b=>b.tagName==='BUTTON'&&(b.title||'').startsWith(prefix));
    if(api?.isOpen?.()&&!board){
      out.push({heading:'Page layout'});
      const two=raw('Show two pages'),flip=raw('Swap which side'),one=raw('Show page 1');
      if(two)out.push({icon:'⧉',label:spread?'Two pages: on':'Two pages',title:two.title,pressed:spread,onClick:()=>two.click()});
      if(flip)out.push({icon:'⇄',label:'Flip sides',title:flip.title,disabled:!spread,onClick:()=>flip.click()});
      if(one)out.push({icon:'◧',label:'Page 1 alone',title:one.title,disabled:!spread,onClick:()=>one.click()});
    }
    out.push({heading:'Files'});
    if(window.FTTSavedWork){
      out.push({icon:'💾',label:'Save',title:'Save this whiteboard in My files',onClick:()=>window.FTTSavedWork?.saveCurrent?.()},
        {icon:'📂',label:'My files',title:'Open your saved whiteboards',onClick:()=>window.FTTSavedWork?.open?.()},
        {icon:'▦',label:'Templates',title:'Start from one of your whiteboard templates',onClick:()=>window.FTTSavedWork?.open?.({templates:true})});
    }
    if(board){
      if(api?.pagesInfo?.())out.push({icon:'⬇️',label:'Export PDF',title:'Every page as a PDF (the print window opens: choose Save as PDF)',onClick:()=>void exportPdf()});
      const copy=navBtn('Copy a picture');
      if(copy&&!copy.hidden)out.push({icon:'📄',label:'Copy board',title:copy.title,onClick:()=>copy.click()});
    }
    out.push({heading:'Clear'},...clearItems());
    return out;
  }
  // The Lock button opens the "What can the boys use?" pop-up (the quick bar's own button, hidden on this page). Its status ("3 open" / "All closed") comes from there.
  function boysNote(open){const t=document.getElementById?.('fttBoysStatus')?.textContent||'';return t?open+t+')':''}
  // The class buttons: on the top bar normally, on the bottom bar in full screen (the top bar is hidden there).
  function classSpecs(){
    const groups=window.ClassPointerBoards?.groups,zones=window.ClassPointerZoneTools,panel=panelApi(),full=expanded();
    return [
      {id:'students',icon:'👥',label:'Let students draw',title:'Choose who can point and draw on your lesson',primary:true,fullOnly:true,hidden:!panel,pressed:!!panel?.isOpen?.(),badge:(panel?.waiting?.()||0)?String(panel.waiting()):'',onClick:()=>panel?.toggle()},
      {id:'share',icon:'🖥️',label:'Share screen',title:'Share your screen with the class',fullOnly:true,hidden:!usable('shareScreen'),onClick:()=>click('shareScreen')},
      {id:'poll',icon:'📊',label:'Poll',title:'Ask the class a poll',onClick:()=>window.ClassPointerPoll?.open()},
      {id:'groups',icon:'\u{1F9D1}\u200D\u{1F91D}\u200D\u{1F9D1}',label:'Groups',title:'Put the students in small groups. Each group shares one board',pressed:!!groups?.active?.(),items:groupItems},
      {id:'zones',icon:'▦',label:'Zones',title:'Give each student their own box on the whiteboard',hidden:!zones?.available?.(),pressed:!!zones?.active?.(),items:()=>zones?.items?.()||[]},
      {id:'slides',icon:'🎞️',label:'Slides',title:'What you are teaching from: a whiteboard, PDF, webpage or your screen',items:slidesItems},
      {id:'lock',icon:'🔒',label:'Lock',title:'What can the boys use? Open or close tools and games'+boysNote(' ('),hidden:!document.getElementById?.('fttTeacherQuickLock'),onClick:()=>document.getElementById('fttTeacherQuickLock')?.click()},
      {id:'fullscreen',icon:full?'⤢':'⛶',label:full?'Exit full screen':'Full screen',title:'Show the lesson across the whole screen',last:true,onClick:()=>$(full?'exitFullScreenLesson':'fullScreenLesson')?.click()}
    ];
  }
  // The bottom bar: one slim row. ◀ page ▶ · zoom · Send to students · Stop sharing · ⋯
  // Boys in a game or an activity see the lesson in a small window beside it. This opens it large on every boy's screen.
  let largeUntil=0;
  function showLarge(){
    if(!window.ClassPointerBridge?.showLessonLarge?.())return;
    largeUntil=Date.now()+3000;FA.refresh?.();setTimeout(()=>FA.refresh?.(),3100);
  }
  function actions(){
    const full=expanded();
    return [
      ...pageItems(),
      ...(pageItems().length?[{spacer:true,cls:'fa-divider'}]:[]),
      ...zoomItems(),
      {spacer:true},
      ...(ia()?iaItems():[
      {id:'quick-large',icon:'⛶',label:Date.now()<largeUntil?'✓ Large for everyone':'Show large to everyone',title:'Boys in a game or an activity see your lesson in a small window. Press to open it large on every boy’s screen.',cls:'fa-main',hidden:!window.ClassPointerBridge?.lessonReachesStudents?.(),onClick:showLarge},
      {id:'quick-send',icon:'📤',label:'Send to students',title:'Send to class: every student gets their own copy',cls:'fa-main',hidden:!window.FTTSavedWork?.sendCurrent&&!window.PointerPdfLibrary?.openForSend,items:sendItems},
      ...(boardShare()==='private'
        ?[{id:'quick-stop',icon:'▶',label:'Show to students',title:'Start showing this to the whole class. Right now only you can see it.',cls:'fa-main fa-go',hidden:!presenting(),onClick:()=>pdfApi()?.shareBoard?.(true)}]
        :boardShare()==='shared'
        ?[{id:'quick-stop',icon:'⏹',label:'Stop sharing',title:'Stop showing this to the students. It stays open for you with all your work.',danger:true,hidden:!presenting(),onClick:()=>pdfApi()?.shareBoard?.(false)}]
        :[{id:'quick-stop',icon:'⏹',label:'Stop sharing',title:'Stop showing your PDF, webpage or screen to the students',danger:true,hidden:!presenting(),onClick:()=>stopPresenting()}])]),
      {id:'quick-stop-students',icon:'⏹',label:'Stop students sharing',title:'Stop every student’s screen or whiteboard share at once',danger:true,hidden:!(full&&window.ClassPointerBoards?.anyStudentSharing?.()),onClick:()=>window.ClassPointerBoards?.stopAllStudentShares?.()},
      {id:'quick-more',icon:'⋯',label:'More',title:'Two pages, Flip sides, Page 1 alone, Save, My files, Templates and Clear',items:moreItems},
      // Full screen hides the top bar, so its buttons come along here.
      ...(full?classSpecs().map(spec=>({...spec,group:undefined,fullOnly:undefined})):[])
    ];
  }
  FA.setActions?.(actions,{anchor:()=>{
    // The bar runs along the bottom of the window, as wide as the board.
    const r=stage.getBoundingClientRect();
    return r.width?{left:r.left,width:r.width}:null;
  }});
  // The Insert tool sits with the other tools: pictures and PDFs go on the whiteboard.
  // Clear all sits right after the Eraser (teacher only): every drawing on this board or PDF goes, mine and every student's.
  // The classroom's tool order ends with the Eraser at 7, so Clear all is 8 and Insert 9.
  function clearAllDrawings(){
    if(!confirm('Clear all drawings?\n\nThis erases every drawing on this page, yours and every student\u2019s. Pictures stay. Undo brings them back.'))return;
    click('clearAllHighlights');
  }
  FA.setToolActions?.(()=>[{id:'clear-all',icon:'\u{1F5D1}\uFE0F',label:'Clear all',order:8,title:'Clear all drawings on this page: yours and every student\u2019s',hidden:!teacher,onClick:clearAllDrawings},{id:'insert',icon:'🖼️',label:'Insert',order:9,title:'Insert a picture or PDF, or paste',hidden:!(isBoard()&&pdfApi()?.openUpload),items:insertItems}]);

  // Class buttons on the top bar (Poll, Groups, Zones, Slides). Each opens a small labeled panel right under its button.
  function placeTopButtons(){
    const bar=document.querySelector?.('.cp-topbar'),menu=document.querySelector?.('.cp-topmenu-wrap');
    if(!bar)return;
    for(const spec of classSpecs()){
      if(spec.fullOnly)continue;
      let b=bar.querySelector('[data-top="'+spec.id+'"]');
      if(!b){
        b=document.createElement('button');b.type='button';b.className='cp-topbar-btn cp-top-class';b.dataset.top=spec.id;
        const ico=document.createElement('span');ico.className='cp-ico';ico.setAttribute('aria-hidden','true');ico.textContent=spec.icon;
        const lbl=document.createElement('span');lbl.className='cp-lbl';lbl.textContent=spec.label;
        b.append(ico,lbl);b.title=spec.title||spec.label;
        b.addEventListener('click',()=>{
          const now=classSpecs().find(item=>item.id===spec.id);
          // Groups belong to the student whiteboards: from anywhere else, go there first.
          if(spec.id==='groups'&&!window.ClassPointerBoards?.groups?.available?.()){
            document.querySelector?.('[data-workspace=whiteboards]')?.click();
            setTimeout(()=>FA.openPanel?.('top:groups',b,()=>groupItems()),900);return;
          }
          if(now?.items)FA.openPanel?.('top:'+spec.id,b,()=>classSpecs().find(item=>item.id===spec.id)?.items?.()||[]);
          else now?.onClick?.();
        });
        const holder=bar.querySelector('.cp-topbar-holder');
        if(spec.last)bar.insertBefore(b,holder||null);else if(menu)bar.insertBefore(b,menu);else bar.append(b);
      }
      const ico=b.querySelector('.cp-ico'),lbl=b.querySelector('.cp-lbl');
      if(ico&&ico.textContent!==spec.icon)ico.textContent=spec.icon;if(lbl&&lbl.textContent!==spec.label)lbl.textContent=spec.label;
      b.hidden=!!spec.hidden;b.setAttribute('aria-pressed',String(!!spec.pressed));
      if(spec.id==='lock'){
        // The small status beside the label ("3 open" / "All closed"); the hover text says the same.
        let pill=b.querySelector('.cp-boys-pill');
        if(!pill){pill=document.createElement('span');pill.className='cp-boys-pill';b.append(pill)}
        const note=boysNote('');if(pill.textContent!==note.replace(/[()]/g,''))pill.textContent=note.replace(/[()]/g,'');
        pill.hidden=!pill.textContent;if(b.title!==spec.title)b.title=spec.title;
      }
    }
    fitTopBar(bar);
  }
  // The top bar must show every button whole on one line (owner, 13 Dec: at 1366 wide "⋯ Menu" was cut off and Full screen
  // was off the screen). If the last button does not fit, step down: cp-fit1 smaller text, cp-fit2 smaller still, cp-fit3
  // the icon above its label. Labels are never dropped. Measured again only when the window width or the buttons change.
  let topFitKey='';
  function topBarOverflows(bar){
    const box=bar.getBoundingClientRect(),pad=parseFloat(getComputedStyle(bar).paddingRight)||0;
    const kids=Array.from(bar.children).filter(k=>k.offsetWidth>0);
    const last=kids[kids.length-1];
    return bar.scrollWidth>bar.clientWidth+1||(!!last&&last.getBoundingClientRect().right>box.right-pad+1);
  }
  function fitTopBar(bar){
    if(!bar||!bar.offsetWidth)return;
    const key=window.innerWidth+'|'+Array.from(bar.querySelectorAll('button,a,select,.cp-joined')).filter(k=>k.offsetWidth>0||k.classList.contains('cp-topbar-btn')).map(k=>(k.hidden?'h':'')+k.textContent).join('~');
    if(key===topFitKey)return;topFitKey=key;
    const levels=['cp-fit1','cp-fit2','cp-fit3'];
    bar.classList.remove(...levels);
    for(const level of levels){if(!topBarOverflows(bar))break;bar.classList.add(level)}
  }
  window.addEventListener('resize',()=>{topFitKey='';const bar=document.querySelector?.('.cp-topbar');if(bar)fitTopBar(bar)});
  // The board fills the room between the tabs and the bottom bar: its height is what is left of the window under its top edge.
  let fill=0;
  function fillStage(on){
    if(!on){if(fill){fill=0;document.body.style.removeProperty('--cp-stage-fill');setTimeout(()=>window.dispatchEvent(new Event('resize')),60)}return}
    const top=stage.getBoundingClientRect().top+(window.scrollY||0),rowHeight=FA.actionsRect?.()?.height||74;
    const next=Math.max(320,Math.floor(window.innerHeight-top-rowHeight-14));
    if(Math.abs(next-fill)<2)return;
    fill=next;document.body.style.setProperty('--cp-stage-fill',next+'px');
    setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
  }
  function placeRow(){
    const on=!!FA.actionsRect?.()&&!expanded()&&hasClass('teacher-view');
    if(document.body.classList.contains('cp-actions-row')!==on){
      document.body.classList.toggle('cp-actions-row',on);
      setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
    }
    fillStage(on);
    placeTopButtons();
  }
  window.addEventListener('resize',()=>{if(hasClass('cp-actions-row'))fillStage(true)});
  // Everything the buttons and menus show, as one string: the toolbar is redrawn only when it changes.
  // A whiteboard is private until the teacher shows it: 'private', 'shared', or '' when no whiteboard is open.
  function boardShare(){const api=window.ClassPointerPdf;return api?.isDocOpen?.()?(api.isBoardShared?.()?'shared':'private'):''}
  function signature(){
    const panel=window.ClassPointerStudentsPanel,api=window.ClassPointerPdf;
    return [JSON.stringify(window.ClassPointerPdf?.pickedShape?.()||null),B.lessonKind?.()||'',Math.round(window.ClassPointerPdf?.pickedTextPx?.()||0),boardShare(),window.ClassPointerInteractive?.shareSig?.()||'',expanded(),live(),stopLabel(),!!panel,!!panel?.isOpen?.(),panel?.waiting?.()||0,!!$('spotlight')?.checked,!!window.FTTSavedWork,!!api?.openUpload,!!window.PointerPdfLibrary?.openForSend,
      !!window.ClassPointerBoards?.groups?.available?.(),!!window.ClassPointerBoards?.groups?.active?.(),window.ClassPointerZoneTools?.signature?.()||'',
      JSON.stringify(api?.pageNav?.()||null),!!api?.pagesPanelOpen?.(),usable('shareScreen'),
      navButtons().map(b=>(b.hidden?'h':'')+(b.disabled?'d':'')+b.textContent).join('~'),document.getElementById('pdfNav')?.querySelector('.pdf-zoom-label')?.textContent||'',
      SOURCES.map(s=>$(s[0])?usable(s[0]):'-').join(),VIEW.map(v=>$(v[0])?usable(v[0]):'-').join(),$('viewZoomLabel')?.textContent||'',$('viewMove')?.getAttribute('aria-pressed')||''].join('|');
  }

  // Full screen: the bottom toolbar floats over the lesson. --cp-float-bottom is the room it takes, so an Interactive
  // (and its own "Fit page") ends above the toolbar instead of under it (owner, 13 Dec: the workbook page was cut off).
  let floatRoom=-1;
  function placeFloatRoom(){
    let room=0;
    if(expanded()){
      const r=FA.actionsRect?.(),box=stage.getBoundingClientRect();
      if(r&&r.width>0&&r.height>0&&r.top<box.bottom&&r.bottom>box.top+box.height/2&&r.right>box.left&&r.left<box.right)room=Math.max(0,Math.ceil(box.bottom-r.top+6));
    }
    if(room!==floatRoom){floatRoom=room;stage.style.setProperty('--cp-float-bottom',room+'px')}
  }
  window.addEventListener('resize',()=>placeFloatRoom());
  // The toolbar gets its own strip on the left: the page (in full screen: the lesson) is made a little narrower
  // instead of being covered. The lesson itself moves, not the things inside it, so pointers and drawings stay
  // exactly where they are. If the teacher drags the toolbar away from the left edge, the full width comes back.
  let gutter=0;
  function placeGutter(){
    const r=FA.barRect?.(),main=stage.parentElement;
    let next=0;
    if(r&&r.left<=24&&main&&hasClass('teacher-view')){
      next=Math.max(0,Math.round(r.right+8-(expanded()?0:main.getBoundingClientRect().left)));if(next>200)next=0;
    }
    if(next===gutter)return;gutter=next;
    document.body.classList.toggle('cp-tool-gutter',next>0);
    document.body.style.setProperty('--cp-tool-gutter',next+'px');
    // Let the PDF, whiteboard and pointer layers measure the lesson again.
    setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
  }

  // Back on My screen: a whiteboard goes back to the pointer/Select arrow (the default tool when a whiteboard opens), anything else to the pointer.
  document.addEventListener('class-pointer-workspace',event=>{if(event.detail==='teach')FA.select(teacher&&B.lessonKind?.()==='whiteboard'?(canSelect()?'select':'pen'):'pointer')});

  // While a lesson is open the message line sits in the free room of the tabs row (one line; hover shows all of
  // it), so the lesson gets its row. Without a lesson it goes back to where it was.
  const statusLine=$('connectionStatus'),statusHome=statusLine?{parent:statusLine.parentNode,next:statusLine.nextSibling}:null;
  function placeStatus(open){
    if(!statusLine||!statusHome?.parent)return;
    const spacer=document.querySelector?.('.cp-tabs-spacer');
    if(open&&spacer){if(statusLine.parentNode!==spacer)spacer.appendChild(statusLine);if(statusLine.title!==statusLine.textContent)statusLine.title=statusLine.textContent}
    else if(statusLine.parentNode!==statusHome.parent){statusHome.parent.insertBefore(statusLine,statusHome.next&&statusHome.next.parentNode===statusHome.parent?statusHome.next:null);statusLine.removeAttribute('title')}
  }

  let pushed=false,lastKind=null,lastSig='',wasExpanded=false;
  function check(){
    const kind=B.lessonKind?.()||null,ended=!kind&&!!lastKind;
    if(kind&&!pushed){pushed=true;FA.push(lesson)}
    else if(!kind&&pushed){pushed=false;FA.release(lesson)}
    if(kind!==lastKind){
      lastKind=kind;
      // The toolbar opens by itself for every kind of lesson and shrinks to the pencil when the lesson ends.
      FA.setReason('lesson',!!kind);
      if(kind==='whiteboard')FA.select(canSelect()?'select':'pen',{color:black});
      // A webpage starts on the arrow, so it can be scrolled and its links clicked right away.
      else if(kind==='webpage')FA.select('select');
      FA.setReason('sharing',kind==='screen');
      FA.setReason('whiteboard',kind==='whiteboard');
    }
    // Full screen hides the top bar and the tabs, so the toolbar is the way out: keep it open when full screen starts or the lesson ends there.
    const full=expanded();
    if(full&&(!wasExpanded||ended)&&FA.state().mode!=='open')FA.open();
    wasExpanded=full;
    const sig=signature();
    if(sig!==lastSig){lastSig=sig;FA.refresh()}
    // An Interactive in a window puts its control line in the tabs row, so the message line shares that row too (no row of its own).
    placeStatus(!!kind||document.body.classList.contains('cp-ia-inline'));
    placeGutter();placeRow();placeFloatRoom();
    // Hand = the lesson's mouse mode. A key press there turns it off, so keep it on while Hand is chosen.
    const s=FA.state();
    if(pushed&&s.surface==='classroom'&&s.mode==='open'&&arrow(s.tool)&&!B.navigating?.())B.setNavigation?.(true,s.tool==='pointer');
  }
  setInterval(()=>{if(!document.hidden)check()},400);check();
  // An Interactive's "x/y see it" changed: the bottom bar says it now, not on the next check.
  document.addEventListener('classpointer:interactive-seen',()=>check());
})();
