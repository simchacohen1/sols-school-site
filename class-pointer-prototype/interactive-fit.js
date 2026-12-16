'use strict';
/* Class Pointer "Interactive": a workbook page fills the width of its window, like "fit to width" in a PDF (owner, 15 Dec 2026).
   A workbook file often limits its own page (the Chayei Sarah one: 840 px), so on a big or full screen the page stayed small with
   empty space beside it. The activity's frame is made narrower and then scaled up to fill the same place. The browser itself turns
   every tap, drag and key into the right spot of a scaled frame, so nothing inside the activity changes. Boys who WATCH get the
   picture at the teacher's frame width (interactive-view.js), so their copy fills too; boys with their OWN copy use this same file.
   Two halves:
   - frameAgent runs INSIDE the locked frame. It measures how wide the page is and tells the page around it (numbers only).
     After the workbook's own "Fit page" it makes that whole page as big as the screen allows (owner, 15 Dec: never small again).
   - mount() runs on the teacher's or boy's page: it decides the scale (next) and sizes the frame.
   An activity that fits itself to the window (its own "Fit page"), or already fills the width, is left alone.
   Anything placed over the frame by position must divide by scaleOf(frame) to get a position inside the activity. */
(function(root){
  const MIN=.4,MAX=5,PROBE=1.12;

  // ---------- Inside the activity ----------
  function frameAgent(){
    if(window.parent===window||window.__b3Fit)return;window.__b3Fit=true;
    const up=window.parent,session=String(window.__b3IaSession||''),doc=document.documentElement;
    let page=null,last='',timer=0,ro=null,mo=null,whole=false,forced=null,seat='';
    const media=el=>/^(IMG|CANVAS|VIDEO|svg)$/.test(el.tagName);
    // The whole width, edge to edge: the window itself, not a page in it.
    const spans=r=>r.left<=2&&r.right>=doc.clientWidth-2;
    function shaped(el,r){
      if(r.width<300||r.height<200)return false;
      if(r.height>=r.width*1.1)return true;
      // A wide (landscape) page counts only when it is a picture of a page.
      return r.height>=r.width*.5&&(media(el)||Array.from(el.children).some(c=>{if(!media(c))return false;const k=c.getBoundingClientRect();return k.width*k.height>=r.width*r.height*.8}));
    }
    function surface(el,cs){
      if(media(el)||Array.from(el.children).some(media))return true;
      return (cs.backgroundColor!=='transparent'&&!/, 0\)$/.test(cs.backgroundColor))||cs.boxShadow!=='none'||parseFloat(cs.borderTopWidth)>0;
    }
    const shown=(el,cs)=>cs.visibility!=='hidden'&&cs.position!=='fixed';
    function pick(){
      if(page&&page.isConnected){const r=page.getBoundingClientRect();if(r.width>=10&&r.height>=10&&shown(page,getComputedStyle(page)))return page}
      let best=null,score=0;
      const all=document.body?document.body.getElementsByTagName('*'):[];
      for(let i=0;i<all.length&&i<6000;i++){
        const el=all[i],r=el.getBoundingClientRect();
        if(spans(r)||!shaped(el,r))continue;
        const cs=getComputedStyle(el);if(!shown(el,cs))continue;
        // A sheet with its own color, edge or picture is the page; a plain box around it is only a holder.
        const s=r.width*r.height*(surface(el,cs)?1e6:1);
        if(s>score){score=s;best=el}
      }
      if(page!==best){page=best;if(ro){ro.disconnect();ro.observe(doc);if(page)ro.observe(page)}}
      return page;
    }
    const n=v=>parseFloat(v)||0,small=v=>{v=n(v);return v>0&&v<=40?v:0};
    // ---------- One whole page, as big as fits ----------
    function unforce(){if(forced){forced.el.style.setProperty('width',forced.width,forced.prio);if(!forced.width)forced.el.style.removeProperty('width');forced=null}}
    function force(el){
      const r=el.getBoundingClientRect();if(!(r.width>1&&r.height>1))return;
      let box=null;for(let a=el.parentElement;a&&a!==doc&&a!==document.body;a=a.parentElement)if(/auto|scroll/.test(getComputedStyle(a).overflowY)&&a.scrollHeight>a.clientHeight+1){box=a;break}
      const top=()=>box?box.getBoundingClientRect().top+box.clientTop:0,room=box?box.clientHeight:innerHeight;
      // Bars that stay on top while the activity scrolls (its buttons).
      let bar=0;
      for(const b of Array.from((box||document.body).getElementsByTagName('*')).slice(0,6000)){
        const cs=getComputedStyle(b);if(cs.position!=='sticky'&&!(cs.position==='fixed'&&!box))continue;
        const k=b.getBoundingClientRect();if(n(cs.top)<=4&&cs.top!=='auto'&&k.width>=doc.clientWidth*.5&&k.height<room*.4)bar=Math.max(bar,k.height+n(cs.top));
      }
      const ratio=r.height/r.width,gap=6,size=px=>el.style.setProperty('width',Math.floor(px)+'px','important');
      const want=Math.min((room-bar-2*gap)/ratio,(box||doc).clientWidth-2*gap);
      if(want<=r.width*1.02)return;
      forced={el,width:el.style.getPropertyValue('width'),prio:el.style.getPropertyPriority('width')};size(want);
      // Its top goes right under the buttons, once (he may scroll afterwards).
      const now=[innerWidth,innerHeight,Math.floor(want)].join();
      const move=()=>(box||window).scrollBy(0,el.getBoundingClientRect().top-top()-bar-gap);
      if(seat!==now){
        seat=now;move();
        // Not enough below to scroll that far: a little smaller, so that the whole page is still on the screen.
        const past=el.getBoundingClientRect().bottom-top()-room;if(past>0)size(Math.max(r.width,want-past/ratio));
      }
      const after=el.getBoundingClientRect();if(Math.abs(after.height/after.width/ratio-1)>.03)unforce();   // its height does not follow its width
    }
    function measure(){
      timer=0;
      unforce();
      const el=pick(),m={w:innerWidth,h:innerHeight,page:null,need:0,over:1};
      if(el){
        const r=el.getBoundingClientRect(),own=getComputedStyle(el);
        // What the window must hold for this page: the page, the space its holders keep around it, and the scroll bars.
        let need=r.width+small(own.marginLeft)+small(own.marginRight)+(innerWidth-doc.clientWidth),over=doc.scrollWidth/Math.max(1,doc.clientWidth);
        for(let a=el.parentElement;a&&a!==doc;a=a.parentElement){
          const cs=getComputedStyle(a);
          need+=n(cs.paddingLeft)+n(cs.paddingRight)+small(cs.marginLeft)+small(cs.marginRight)+Math.max(0,a.offsetWidth-a.clientWidth);
          if(/auto|scroll/.test(cs.overflowX)&&a.clientWidth)over=Math.max(over,a.scrollWidth/a.clientWidth);
        }
        m.page={w:r.width,h:r.height};m.need=need;m.over=over;
      }
      if(whole&&el)force(el);
      if(mo)mo.takeRecords();   // these were our own changes
      const now=JSON.stringify(m);if(now===last)return;last=now;
      try{up.postMessage({type:'b3-ia-fit',session,m},'*')}catch(_){}
    }
    const soon=ms=>{if(!timer)timer=setTimeout(measure,ms)};
    function start(){
      try{ro=new ResizeObserver(()=>soon(60));ro.observe(doc)}catch(_){}
      try{mo=new MutationObserver(()=>soon(whole?30:250));mo.observe(doc,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden']})}catch(_){}
      soon(0);
    }
    window.addEventListener('message',event=>{
      const d=event.data;if(event.source!==up||!d||d.type!=='b3-ia-whole'||d.session!==session)return;
      if(whole===(d.on===true))return;whole=d.on===true;seat='';clearTimeout(timer);measure();
    });
    window.addEventListener('resize',()=>soon(60));
    window.addEventListener('load',()=>soon(30));
    document.addEventListener('load',()=>soon(60),true);
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
  }

  // ---------- The decision (no browser needed; tests/class-pointer-interactive-fit-width.test.cjs) ----------
  // phase: new = not decided; probe = the whole page is on the screen already: a slightly smaller window shows whether the activity
  //        fits it there by itself (then it shrinks along), before anything big happens; try = scaled, waiting to see that the page kept its size; on = scaled and right;
  //        fills = nothing to do; own = the activity sizes its page by itself (Fit page), so it is left as it made it.
  const fresh=(keep)=>({z:1,phase:'new',base:0,ratio:0,need:0,natural:0,hold:0,tries:keep&&keep.tries||0,fixes:0});
  const clamp=z=>Math.max(MIN,Math.min(MAX,z));
  const near=z=>Math.abs(z-1)<.04;
  function cleanMeasure(m){
    const ok=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<1e6;
    if(!m||typeof m!=='object'||!ok(m.w)||!ok(m.h)||m.w<1||!ok(m.need)||!ok(m.over))return null;
    if(!m.page)return {w:m.w,h:m.h,page:null,need:0,over:m.over};
    if(!ok(m.page.w)||!ok(m.page.h)||m.page.w<1||m.page.h<1||m.need<m.page.w)return null;
    return {w:m.w,h:m.h,page:{w:m.page.w,h:m.page.h},need:m.need,over:m.over};
  }
  // s: the state now, m: what the frame measured, W: the width there is. -> the new state (the same object when nothing changes).
  function next(s,m,W){
    if(!m||!W||Math.abs(m.w-Math.round(W/s.z))>2)return s;   // measured before the last change of size
    // The page is gone while its window was made smaller: that did not suit this activity, so go back.
    const back=base=>({...fresh(s),phase:'own',hold:base,tries:s.tries+1});
    if(!m.page)return s.phase==='try'||s.phase==='probe'?back(s.base):s;
    const p=m.page.w,ratio=m.page.h/p,newShape=s.ratio&&Math.abs(ratio/s.ratio-1)>.05&&Math.abs(p/s.base-1)>.03;
    if(s.phase==='own'){
      // His own Fit page: until the page is back at its full size (or, if that was never seen, taller than the window).
      const again=s.natural?p>=s.natural*.97:p>s.hold*1.03&&m.page.h>m.h&&s.tries<3;
      if(!again)return s;
    }else if(s.phase==='on'){
      if(p<s.base*.97&&m.page.h<=m.h&&!newShape)return {...fresh(s),phase:'own',natural:s.base,hold:p,ratio};
      return newShape?fresh(s):s;
    }else if(s.phase==='try'){
      // The page shrank with its window: the activity fits it by itself, so leave it as it was.
      if(p<s.base*.97)return {...back(s.base),ratio};
      if(m.over>1.005&&s.fixes<3){const z=clamp(s.z/m.over);return near(z)?{...s,z:1,phase:'fills'}:{...s,z,need:W/z,fixes:s.fixes+1}}
      return {...s,phase:'on'};
    }else if(s.phase==='probe'){
      if(p<s.base*.97)return {...back(s.base),ratio};
      return {...s,z:clamp(W/s.need),phase:'try'};
    }else if(s.phase==='fills'){
      return newShape?fresh(s):s;
    }
    const z=clamp(W/m.need);
    return near(z)||(s.phase==='own'&&z<1)?{...fresh(s),phase:'fills',base:p,ratio}:z>PROBE&&m.page.h<=m.h&&!s.natural?{...fresh(s),z:PROBE,phase:'probe',base:p,ratio,need:m.need}:{...fresh(s),z,phase:'try',base:p,ratio,need:m.need};
  }
  // The window around the frame got another width (full screen, the Answers list, a resized window).
  function resized(s,W){
    if(s.phase==='probe')return fresh(s);
    if(s.phase==='on'||s.phase==='try'){const z=clamp(W/s.need);return near(z)?{...fresh(s)}:{...s,z}}
    return s.phase==='fills'?fresh(s):s;
  }

  // He pressed Fit page (or zoomed out until the whole page was on the screen) after it filled the width.
  const wholePage=s=>s.phase==='own'&&s.natural>0;

  // ---------- Around the frame ----------
  const scales=new WeakMap();
  const scaleOf=frame=>scales.get(frame)||1;
  // Puts the frame in its place (first in `holder`) and keeps its page as wide as that place. Remove it with unmount(frame).
  function mount(holder,frame,session){
    const box=document.createElement('div');box.className='cpia-fit';
    box.style.cssText='position:relative;flex:1;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden;background:#fff';
    let s=fresh(),W=0,latest=null;
    function paint(){
      const w=box.clientWidth,h=box.clientHeight;if(!w||!h)return;
      const iw=Math.max(1,Math.round(w/s.z)),z=s.z===1?1:w/iw;
      frame.style.position='absolute';frame.style.inset='auto';frame.style.left='0';frame.style.top='0';frame.style.flex='none';
      frame.style.width=z===1?'100%':iw+'px';frame.style.height=z===1?'100%':h/z+'px';
      frame.style.transformOrigin='0 0';frame.style.transform=z===1?'none':'scale('+z+')';
      scales.set(frame,z);frame.dataset.fit=s.phase;
    }
    function settle(state){
      if(state===s)return;const was=wholePage(s);s=state;paint();
      if(wholePage(s)!==was)try{frame.contentWindow.postMessage({type:'b3-ia-whole',session,on:!was},'*')}catch(_){}
    }
    const onMessage=event=>{
      const d=event.data;
      if(event.source!==frame.contentWindow||!d||typeof d!=='object'||d.type!=='b3-ia-fit'||d.session!==session)return;
      latest=cleanMeasure(d.m);
      let state=next(s,latest,box.clientWidth);
      // Another kind of page, and the frame keeps its size (so it will not measure again by itself): decide now.
      if(state!==s&&state.phase==='new'&&state.z===s.z)state=next(state,latest,box.clientWidth);
      settle(state);
    };
    const ro=new ResizeObserver(()=>{
      const w=box.clientWidth;if(!w)return;
      if(w!==W){W=w;s=resized(s,w)}
      paint();
    });
    window.addEventListener('message',onMessage);
    box.append(frame);holder.prepend(box);ro.observe(box);paint();
    frame.__b3Unfit=()=>{window.removeEventListener('message',onMessage);ro.disconnect();box.remove()};
    return frame;
  }
  function unmount(frame){if(!frame)return;if(frame.__b3Unfit)frame.__b3Unfit();else frame.remove()}

  const api={fresh,next,resized,wholePage,cleanMeasure,frameAgent,frameCode:()=>'\n;('+frameAgent.toString()+')();',mount,unmount,scaleOf};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ClassPointerInteractiveFit=api;
})(typeof window==='undefined'?globalThis:window);
