'use strict';
/* Class Pointer "Interactive", the boy's side. Runs on the boy's Class Pointer page and on his own activity pages (activity-share.js
   loads it). It shows the teacher's activity as a still, script-free copy (rrweb replay; the replay frame has no permission to run
   scripts), full screen, while the teacher has it open. Only while the teacher gave HIM control does a tap on the copy send the
   teacher a position (x, y from 0 to 1), with a big "Your turn — tap your answer" banner on top. Nothing is stored.
   Messages from the teacher: ia-start, ia-data, ia-control, ia-alive, ia-stop (fromTeacher returns true when it used one).
   "Each boy gets his own copy" (ia-own): the activity itself comes from the teacher's page and runs HERE in the same locked frame
   as on the teacher's computer (sandbox allow-scripts only, no network), with the Teacher Labs helper inside it (labs/sols-lab.js,
   labs/bridge.js). His answers are saved through the server (teacherLabs iaSave / iaLoad: his own only). Follow me (ia-follow,
   labs/follow.js): while it is on his copy is locked to the teacher's page but he can answer; he tells the teacher only his own
   page number (ia-page). Only messages from the teacher's connection reach this file.
   Who really sees it (2026-12-14): every few seconds his page tells the teacher's page whether the activity is really on his
   screen, and if not, why, as one code (ia-shown; interactive-core.js SHOW_CODES).
   A big activity comes as a file (2026-12-15): ia-start / ia-own then carry its address and fingerprint (link); he downloads it from
   the school's own storage, and if that fails or stalls he asks for it over the lesson instead (ia-resync nofile).
   A page that was sent the activity but has no copy open (it closed or broke) asks for it again (ia-resync). The same codes go to the
   live log, with no name or student id. */
(function(){
  if(window.ClassPointerInteractiveView)return;
  const here=document.currentScript?.src||location.href;
  let Core=window.ClassPointerInteractiveCore;
  // SILENT_MS: nothing from the teacher's page for this long = he is gone, close it. While it is still on its way to him a slow connection
  // gets much longer (GETTING_MS): closing then threw away what had come and started it all again (B3 ET, 15 Dec 2026).
  const SILENT_MS=16000,GETTING_MS=60000,STALL_MS=10000,MAX_MESSAGE=12000000,REPORT_MS=4000,VERSION='20261215-parts1';
  const LOG='https://us-central1-b3-games.cloudfunctions.net/classPointerShareAuth';
  const anon=(()=>{try{return Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(16).padStart(2,'0')).join('')}catch(_){return Math.random().toString(16).slice(2,14)}})();
  let view=null,libPromise=null;

  function loadLib(){
    if(window.rrweb&&window.rrweb.Replayer)return Promise.resolve();
    if(libPromise)return libPromise;
    libPromise=new Promise((resolve,reject)=>{
      const css=document.createElement('style');css.textContent='#cpIaView .replayer-mouse,#cpIaView .replayer-mouse-tail{display:none!important}#cpIaView iframe{border:0!important;display:block}';document.head.appendChild(css);
      const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('vendor/rrweb.min.css',here).href;document.head.appendChild(link);
      const s=document.createElement('script');s.src=new URL('vendor/rrweb.umd.min.js?v=20261208-tiles1',here).href;s.onload=resolve;s.onerror=()=>{libPromise=null;reject(new Error('rrweb'))};document.head.appendChild(s);
    });
    return libPromise;
  }
  function loadCore(){
    if(window.ClassPointerInteractiveCore)return Promise.resolve(window.ClassPointerInteractiveCore);
    return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL('interactive-core.js?v=20261223-word1',here).href;s.onload=()=>resolve(window.ClassPointerInteractiveCore);s.onerror=reject;document.head.appendChild(s)});
  }
  async function unpackText(message){
    if(message.c===1&&message.d){
      const bytes=message.d instanceof Uint8Array?message.d:new Uint8Array(message.d);
      if(bytes.length>MAX_MESSAGE||typeof DecompressionStream!=='function')return null;
      const text=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      return text.length>MAX_MESSAGE*8?null:text;
    }
    if(typeof message.d==='string'&&message.d.length<=MAX_MESSAGE)return message.d;
    return null;
  }
  const sendTeacher=message=>{try{return !!window.ClassPointerBridge?.sendTeacher?.(message)}catch(_){return false}};

  // ---------- The file ----------
  let kept=null;   // {h,text}: the last one, so showing it again on this page needs nothing
  // His browser keeps the last few activities by their fingerprint, so the same one comes up at once in the next lesson, also when the
  // teacher added it again. Only the teacher's activity is kept, nothing of the boy's.
  const STORE='ftt-activities',KEEP=5,storeKey=h=>new URL('kept-activity/'+h,here).href;
  async function fromStore(h){
    try{
      const r=await(await caches.open(STORE)).match(storeKey(h));if(!r)return null;
      const text=await unpackText({c:1,d:new Uint8Array(await r.arrayBuffer())});
      return typeof text==='string'&&await Core.fingerprint(text)===h?text:null;
    }catch(_){return null}
  }
  async function toStore(h,text){
    try{
      const bytes=await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      const store=await caches.open(STORE);await store.put(storeKey(h),new Response(bytes));
      const keys=await store.keys();for(const k of keys.slice(0,Math.max(0,keys.length-KEEP)))await store.delete(k);
    }catch(_){}
  }
  async function getFile(v,link){
    if(kept&&kept.h===link.h)return kept.text;
    const had=await fromStore(link.h);if(had!=null){kept={h:link.h,text:had};return had}
    if(typeof DecompressionStream!=='function'||typeof AbortController!=='function'||!window.crypto||!crypto.subtle)throw Error('browser');
    const stop=new AbortController();let last=Date.now();
    const timer=setInterval(()=>{if(view!==v||Date.now()-last>STALL_MS)stop.abort()},500);
    try{
      v.pct=0;
      const r=await fetch(link.u,{signal:stop.signal,cache:'force-cache',credentials:'omit',referrerPolicy:'no-referrer'});
      if(!r.ok||!r.body)throw Error('file');
      const reader=r.body.getReader(),list=[];let got=0;
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        got+=value.byteLength;if(got>link.n)throw Error('size');
        list.push(value);last=v.lastAt=Date.now();
        const pct=Math.floor(100*got/link.n);
        if(pct!==v.pct){v.pct=pct;if(!v.shown)v.waiting.textContent='📺 Your teacher is sharing\n'+v.name+'\n'+pct+'%'}
      }
      const all=new Uint8Array(got);let at=0;for(const x of list){all.set(x,at);at+=x.byteLength}
      const text=link.saved?(Core.parseSaved(new TextDecoder().decode(all))||{}).html:await unpackText({c:1,d:all});
      if(typeof text!=='string'||await Core.fingerprint(text)!==link.h)throw Error('fingerprint');
      kept={h:link.h,text};void toStore(link.h,text);return text;
    }finally{clearInterval(timer);v.pct=undefined}
  }
  // No file for him: the teacher's page sends it over the lesson connection instead.
  function noFile(v){if(view!==v)return;v.link=null;v.file=null;v.waiting.textContent='📺 Your teacher is sharing\n'+v.name+'\nLoading…';v.askPieces=true;askPieces(v)}
  // Asked until it gets through: his lesson connection may be down at the very moment the download fails.
  function askPieces(v){if(v.askPieces&&sendTeacher({type:'ia-resync',id:v.id,nofile:true}))v.askPieces=false}

  // ---------- Does he really see it? ----------
  function status(v){
    if(v.failed)return v.failed;
    if(typeof document.hidden==='boolean'&&document.hidden)return 'tab-hidden';
    if((v.parts||v.pct!==undefined)&&!v.shown)return 'loading';
    if(!v.shown)return !v.own&&v.awaitFull&&Date.now()-v.startAt>10000?'no-picture':'loading';
    // Something on top of the copy (a lock screen, another full-screen layer) hides it from him.
    try{
      const r=v.host.getBoundingClientRect();
      if(!v.root.isConnected||r.width<20||r.height<20)return 'covered';
      const top=document.elementFromPoint(r.left+r.width/2,r.top+Math.min(r.height/2,200));
      if(top&&!v.root.contains(top))return 'covered';
    }catch(_){}
    return 'shown';
  }
  function report(v,force){
    if(view!==v)return;
    askPieces(v);
    const why=status(v),now=Date.now();
    if(force||why!==v.sentWhy||now-v.sentAt>=REPORT_MS){if(sendTeacher({type:'ia-shown',id:v.id,why,...(v.pct!==undefined?{pct:v.pct}:{})})){v.sentWhy=why;v.sentAt=now}}
    log(v,why);
  }
  // The live log (classPointerShareAuth iaLog): when it came up for him and how long it took, or the first real problem, or a
  // copy still loading after 20 seconds. At most a few records per activity; no name, no student id, only the class id.
  function log(v,why){
    const ms=Date.now()-v.startAt;
    const kind=why==='shown'?'shown':why==='loading'||why==='no-picture'?(ms>20000?'slow':''):why==='tab-hidden'?'':'problem';
    if(!kind||v.logged[kind]||Object.keys(v.logged).length>=3)return;
    v.logged[kind]=true;
    try{fetch(LOG,{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
      body:JSON.stringify({action:'iaLog',who:'boy',mode:v.own?'own':'watch',why,ms,cls:v.cls,v:VERSION+(v.link?'-f':''),anon})}).catch(()=>{})}catch(_){}
  }
  const cleanCls=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value)?value:'';
  let askedAt=0;
  // The teacher's page thinks he has this activity, but his page has no copy open (it closed or broke): ask for it again.
  function askAgain(id){const now=Date.now();if(now-askedAt<5000)return;askedAt=now;sendTeacher({type:'ia-resync',id})}

  // ---------- The screen: a banner row on top, the copy below (nothing floats over the copy) ----------
  function build(id,name){
    const root=document.createElement('div');root.id='cpIaView';
    root.setAttribute('data-overlap-ok','the teacher’s live activity takes over the whole screen, like the lesson video');
    root.setAttribute('role','region');root.setAttribute('aria-label','Your teacher’s activity');
    root.style.cssText='position:fixed;inset:0;z-index:2147483638;display:flex;flex-direction:column;background:#eef3fa;font-family:system-ui,sans-serif';
    const banner=document.createElement('div');banner.className='cpia-banner';banner.setAttribute('role','status');banner.setAttribute('aria-live','assertive');
    const stageBox=document.createElement('div');stageBox.className='cpia-stage';
    stageBox.style.cssText='position:relative;flex:1;min-height:0;overflow:hidden';
    const host=document.createElement('div');host.style.cssText='position:absolute;inset:0;overflow:hidden';
    const catcher=document.createElement('div');catcher.className='cpia-catch';
    catcher.setAttribute('data-overlap-ok','invisible layer that takes the boy’s taps while it is his turn');
    catcher.style.cssText='position:absolute;inset:0;display:none;cursor:pointer;touch-action:manipulation';
    const waiting=document.createElement('div');waiting.textContent='📺 Your teacher is sharing\nLoading…';
    waiting.style.cssText='position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;white-space:pre-line;line-height:1.5;padding:20px;font:800 clamp(24px,4vw,44px) system-ui,sans-serif;color:#14324f';
    stageBox.append(waiting,host,catcher);root.append(banner,stageBox);
    (document.body||document.documentElement).append(root);
    const v={id,name:String(name||'Interactive').slice(0,100),root,banner,host,catcher,waiting,replayer:null,frameRoot:null,w:0,h:0,pending:[],chain:Promise.resolve(),control:false,lastAt:Date.now(),ro:null,pics:null,awaitFull:true,
      startAt:Date.now(),shown:false,failed:'',sentWhy:'',sentAt:0,logged:{},cls:'',mode:'watch'};
    catcher.addEventListener('pointerup',event=>tap(v,event));
    catcher.addEventListener('pointerdown',event=>event.preventDefault());
    // His turn: his mouse wheel scrolls the teacher's activity (B3 WT 17 Dec 2026: he could not turn the workbook pages himself).
    catcher.tabIndex=-1;catcher.addEventListener('wheel',event=>wheel(v,event),{passive:false});
    if(typeof ResizeObserver==='function'){v.ro=new ResizeObserver(()=>fit(v));v.ro.observe(stageBox)}
    paintBanner(v);
    v.watch=setInterval(()=>{if(Date.now()-v.lastAt>(v.shown?SILENT_MS:GETTING_MS)){close();return}report(v)},2000);
    return v;
  }
  function paintBanner(v){
    const b=v.banner;
    if(v.control){
      b.textContent='👆 Your turn — tap your answer, type or scroll';
      b.style.cssText='flex:none;padding:14px 18px;background:#f59e0b;color:#1f2937;font:900 clamp(22px,3.6vw,38px) system-ui,sans-serif;text-align:center;letter-spacing:.01em;box-shadow:0 3px 0 #b45309';
      v.catcher.style.display='block';
      // Keys go to his copy at once (keydown below), without a tap first.
      try{v.catcher.focus({preventScroll:true})}catch(_){}
    }else{
      b.textContent='👀 '+v.name+' — watch your teacher';
      b.style.cssText='flex:none;padding:6px 14px;background:#14324f;color:#fff;font:700 16px system-ui,sans-serif;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      v.catcher.style.display='none';
    }
    // His turn starts or ends: the copy changes between his window's shape and the teacher's exact frame (see frameSize).
    fit(v);
  }
  // Where the copy sits (scaled to fit, centred), so a tap becomes a position on the teacher's activity.
  // The copy fills the boy's window (owner, 14 Dec 2026: a boy with Zoom beside it, about 700 px wide, saw the workbook tiny at the
  // top and half his screen empty). Watching, his copy keeps the teacher's width (so the activity's own layout is the same) but takes
  // the SHAPE of his window: taller than the teacher's frame on a narrow window (the workbook page goes on below the teacher's view,
  // so he sees more of it), wider on a very wide one. It is then scaled to fill his window exactly, nothing cut off.
  // While it is his turn to tap, the copy is exactly the teacher's frame (scaled to fit), so a tap lands where he sees it.
  function frameSize(v,hw,hh){
    if(v.control)return {w:v.w,h:v.h};
    const byWidth=Math.round(v.w*hh/hw);
    return byWidth>=v.h?{w:v.w,h:byWidth}:{w:Math.round(v.h*hw/hh),h:v.h};
  }
  function frameBox(v){
    const hw=v.host.clientWidth,hh=v.host.clientHeight;if(!hw||!hh||!v.w||!v.h)return null;
    const s=frameSize(v,hw,hh),scale=Math.min(hw/s.w,hh/s.h);
    // Centred left to right, at the top (right under the banner).
    return {scale,ox:(hw-s.w*scale)/2,oy:0,w:s.w*scale,h:s.h*scale,fw:s.w,fh:s.h};
  }
  function fit(v){
    const f=frameBox(v),wrapper=v.replayer&&v.replayer.wrapper;if(!f||!wrapper)return;
    const frame=v.replayer.iframe;
    if(frame&&(frame.getAttribute('width')!==String(f.fw)||frame.getAttribute('height')!==String(f.fh))){frame.setAttribute('width',String(f.fw));frame.setAttribute('height',String(f.fh));rescroll(v)}
    wrapper.style.transformOrigin='top left';
    wrapper.style.transform='translate('+Math.round(f.ox)+'px,'+Math.round(f.oy)+'px) scale('+f.scale+')';
  }
  // Where the teacher's page, and every box in it that scrolls, stands now. Watching, his taller copy cannot scroll as far down as the
  // teacher's; when his turn began the copy took the teacher's exact size but stayed at the wrong place, so he saw other lines than the
  // teacher and his taps landed beside what he meant (22 Dec 2026). So the places are kept, and set again whenever the size changes.
  function noteScroll(v,events){
    const spots=v.spots||(v.spots=new Map());
    const walk=(n,depth)=>{
      if(!n||typeof n!=='object'||depth>400)return;
      const a=n.attributes;
      if(a&&(a.rr_scrollTop||a.rr_scrollLeft))spots.set(n.id,{x:Number(a.rr_scrollLeft)||0,y:Number(a.rr_scrollTop)||0});
      if(Array.isArray(n.childNodes))for(const c of n.childNodes)walk(c,depth+1);
    };
    for(const e of events){
      const d=e&&e.data;if(!d)continue;
      if(e.type===2&&d.node){
        spots.clear();walk(d.node,0);
        if(d.initialOffset)spots.set(d.node.id,{x:Number(d.initialOffset.left)||0,y:Number(d.initialOffset.top)||0});
      }else if(e.type===3&&d.source===3)spots.set(d.id,{x:Number(d.x)||0,y:Number(d.y)||0});
    }
  }
  function rescroll(v){
    const r=v.replayer;if(!r||!v.spots||typeof r.getMirror!=='function')return;
    const mirror=r.getMirror();
    v.spots.forEach((p,id)=>{
      try{
        const n=mirror.getNode(id);if(!n)return;
        (n.nodeType===9?n.defaultView:n).scrollTo({left:p.x,top:p.y,behavior:'instant'});
      }catch(_){}
    });
  }
  // WHAT he tapped, not only where (Posuk Practice "find the word", 23 Dec 2026): lines can wrap differently on the teacher's screen, so
  // the same spot there can be the word below. n = the recorder's number of the thing he tapped (the same number on the teacher's page),
  // fx/fy = where inside it; for a word in a line of plain text also s/e = its letters. w = its first letters, so the teacher's page
  // can check it is still the same thing; if not, only the spot is used, as before.
  const WORD=/[^\s\u05BE]/;
  function tapped(v,px,py){
    try{
      const r=v.replayer,doc=r&&r.iframe&&r.iframe.contentDocument;if(!doc||typeof r.getMirror!=='function')return {};
      const mirror=r.getMirror(),el=doc.elementFromPoint(px,py);if(!el)return {};
      const inside=b=>b.width>0&&b.height>0&&px>=b.left&&px<=b.right&&py>=b.top&&py<=b.bottom;
      const part=(b,o)=>({...o,fx:(px-b.left)/b.width,fy:(py-b.top)/b.height});
      const c=doc.caretRangeFromPoint?doc.caretRangeFromPoint(px,py):null,t=c&&c.startContainer;
      if(t&&t.nodeType===3&&el.contains(t)){
        const text=t.data;let s=c.startOffset,e=s;
        while(s>0&&WORD.test(text[s-1]))s--;while(e<text.length&&WORD.test(text[e]))e++;
        if(e>s){
          const range=doc.createRange();range.setStart(t,s);range.setEnd(t,e);
          const b=Array.from(range.getClientRects()).find(inside),n=mirror.getId(t);
          if(b&&n>0)return part(b,{n,s,e,w:text.slice(s,e).slice(0,40)});
        }
      }
      const n=mirror.getId(el),b=el.getBoundingClientRect();
      if(!(n>0)||!inside(b)||el===doc.body||el===doc.documentElement)return {};
      return part(b,{n,w:String(el.textContent||'').trim().slice(0,40)});
    }catch(_){return {}}
  }
  let lastTap=0;
  function tap(v,event){
    if(!v.control||view!==v)return;
    const now=Date.now();if(now-lastTap<150)return;lastTap=now;
    const f=frameBox(v);if(!f)return;
    const r=v.host.getBoundingClientRect();
    const x=(event.clientX-r.left-f.ox)/f.w,y=(event.clientY-r.top-f.oy)/f.h;
    if(!(x>=0&&x<=1&&y>=0&&y<=1))return;
    sendTeacher({type:'ia-tap',id:v.id,x,y,...tapped(v,x*f.fw,y*f.fh)});
    try{v.catcher.focus({preventScroll:true})}catch(_){}
    // A quick ring where he tapped, on his own screen, until the teacher's copy shows the result.
    const d=document.createElement('div');d.setAttribute('aria-hidden','true');
    d.style.cssText='position:absolute;left:'+(event.clientX-r.left-20)+'px;top:'+(event.clientY-r.top-20)+'px;width:40px;height:40px;border:4px solid #f59e0b;border-radius:50%;box-sizing:border-box;pointer-events:none;transition:opacity .5s ease .3s';
    v.catcher.append(d);requestAnimationFrame(()=>{d.style.opacity='0'});setTimeout(()=>d.remove(),1000);
  }

  // ---------- His typing and scrolling while it is his turn (B3 ET 16 Dec 2026: he could click but not type) ----------
  // Only plain letters, a few editing keys (Core.KEYS) and the wheel; the teacher's page checks each again (Core.cleanInput).
  const KEYS=['Backspace','Delete','Enter','Tab','Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'];
  const ownBox=(v,a)=>!!a&&a!==v.catcher&&!v.root.contains(a)&&(/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)||a.isContentEditable===true);
  function onKey(event){
    const v=view;if(!v||!v.control||v.own||event.defaultPrevented||event.isComposing)return;
    if(event.ctrlKey||event.metaKey||event.altKey)return;   // his browser's own shortcuts (copy, paste, zoom) stay his
    if(ownBox(v,document.activeElement))return;              // a box on his own page keeps its typing
    const key=String(event.key||'');
    if(Array.from(key).length===1)sendTeacher({type:'ia-text',id:v.id,text:key});
    else if(KEYS.includes(key))sendTeacher({type:'ia-key',id:v.id,key,shift:event.shiftKey===true});
    else return;
    event.preventDefault();event.stopPropagation();
  }
  function onPaste(event){
    const v=view;if(!v||!v.control||v.own||ownBox(v,document.activeElement))return;
    const text=String(event.clipboardData?.getData('text')||'').replace(/[\u0000-\u001f\u007f]+/g,' ').slice(0,400);if(!text)return;
    event.preventDefault();
    for(let i=0;i<text.length;i+=40)sendTeacher({type:'ia-text',id:v.id,text:text.slice(i,i+40)});
  }
  try{document.addEventListener('keydown',onKey,true);document.addEventListener('paste',onPaste,true)}catch(_){}
  let roll={dx:0,dy:0,x:0,y:0,timer:0};
  function wheel(v,event){
    if(!v.control||view!==v)return;
    event.preventDefault();
    const f=frameBox(v);if(!f)return;
    const r=v.host.getBoundingClientRect();
    const x=(event.clientX-r.left-f.ox)/f.w,y=(event.clientY-r.top-f.oy)/f.h;
    if(!(x>=0&&x<=1&&y>=0&&y<=1))return;
    // His copy is scaled to fit his window: a turn of his wheel moves the teacher's page as far as it moves what he sees.
    const k=(event.deltaMode===1?40:event.deltaMode===2?600:1)/(f.scale||1);
    roll.dx+=event.deltaX*k;roll.dy+=event.deltaY*k;roll.x=x;roll.y=y;
    if(!roll.timer)roll.timer=setTimeout(()=>{
      const w=roll;roll={dx:0,dy:0,x:0,y:0,timer:0};
      if(view===v&&v.control&&(Math.round(w.dx)||Math.round(w.dy)))sendTeacher({type:'ia-wheel',id:v.id,x:w.x,y:w.y,dx:Math.round(w.dx),dy:Math.round(w.dy)});
    },50);
  }

  // ---------- The copy ----------
  function onCustom(v,ev){
    const d=ev&&ev.data;if(!d||d.tag!=='b3-canvas'||!d.payload||!Array.isArray(d.payload.pics))return;
    v.pics=v.pics||{};
    for(const p of d.payload.pics.slice(0,12)){
      if(!p||!Number.isInteger(p.i)||p.i<0||p.i>50||typeof p.u!=='string'||p.u.length>600000||!(p.u.startsWith('data:image/webp;base64,')||p.u.startsWith('data:image/png;base64,')))continue;
      v.pics[p.i]=p.u;
    }
    applyPics(v);
  }
  function applyPics(v){
    if(!v.pics)return;
    try{
      const doc=v.replayer&&v.replayer.iframe&&v.replayer.iframe.contentDocument;if(!doc)return;
      const list=Array.from(doc.querySelectorAll('canvas'));
      for(const i of Object.keys(v.pics)){const c=list[Number(i)];if(!c||c.__b3pic===v.pics[i])continue;c.__b3pic=v.pics[i];c.style.backgroundImage='url("'+v.pics[i]+'")';c.style.backgroundSize='100% 100%';c.style.backgroundRepeat='no-repeat'}
    }catch(_){}
  }
  function rebuild(v,events){
    const frameRoot=document.createElement('div');
    frameRoot.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;visibility:hidden';
    v.host.append(frameRoot);
    // No UNSAFE_replayCanvas: the replay frame then has NO permission to run scripts (rrweb also turns <script> into <noscript>).
    const replayer=new window.rrweb.Replayer([],{root:frameRoot,liveMode:true,mouseTail:false,showWarning:false,triggerFocus:false,speed:1});
    const base=Date.now();replayer.startLive(base);
    replayer.on('custom-event',ev=>{if(v.replayer===replayer)onCustom(v,ev)});
    replayer.on('resize',size=>{if(v.replayer===replayer&&size&&size.width&&size.height){v.w=size.width;v.h=size.height;fit(v);setTimeout(()=>fit(v),0)}});
    for(const e of events){e.timestamp=base;replayer.addEvent(e)}
    const old=v.frameRoot;v.frameRoot=frameRoot;v.replayer=replayer;v.pics=null;
    setTimeout(()=>{if(v.frameRoot===frameRoot){frameRoot.style.visibility='visible';v.waiting.style.display='none';fit(v);rescroll(v);if(old)old.remove();v.shown=true;v.failed='';report(v,true)}else frameRoot.remove()},100);
  }
  function apply(v,events){
    if(!events.length)return;
    noteScroll(v,events);
    const at=Core.lastFull(events);
    if(at>=0){v.awaitFull=false;rebuild(v,events.slice(at));return}
    if(v.awaitFull||!v.replayer)return;
    const now=Date.now();for(const e of events){e.timestamp=now;v.replayer.addEvent(e)}
    applyPics(v);
  }
  function data(v,message){
    v.chain=v.chain.then(async()=>{
      if(view!==v)return;
      if(!window.rrweb||!window.rrweb.Replayer){try{await loadLib()}catch(_){v.failed='load-failed';report(v,true);return}}
      if(message.c===1&&typeof DecompressionStream!=='function'){v.failed='old-browser';report(v,true);return}
      let pictures=null;
      if(message.a===1){
        const html=v.file?await v.file:null;if(view!==v)return;
        if(html==null)return;   // he could not download it: the whole picture is on its way instead
        pictures=v.pictures||(v.pictures=Core.picturesOf(html));
      }
      let events;try{
        const text=await unpackText(message);
        events=Core.scrubEvents(text==null?null:JSON.parse(pictures?Core.unsqueeze(text,pictures,v.id):text));
      }catch(_){events=[];if(!v.shown){v.failed='unpack-failed';report(v,true)}}
      if(view!==v)return;
      try{apply(v,events)}catch(_){v.awaitFull=true;sendTeacher({type:'ia-resync',id:v.id})}
    }).catch(()=>{});
  }
  function close(){
    const v=view;view=null;if(!v)return;
    clearInterval(v.watch);if(v.ro)v.ro.disconnect();
    if(v.follow){try{v.follow.stop()}catch(_){}}
    if(v.bridge){try{v.bridge.detach()}catch(_){}}
    if(v.frame&&window.ClassPointerInteractiveFit)window.ClassPointerInteractiveFit.unmount(v.frame);
    v.root.remove();
  }

  // ---------- "Each boy gets his own copy" ----------
  const FN='https://us-central1-b3-games.cloudfunctions.net/teacherLabs';
  let labsText=null;
  const script=src=>new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=()=>reject(Error('load'));document.head.appendChild(s)});
  async function labsCode(){
    if(!window.B3LabBridge)await script(new URL('../labs/bridge.js?v=20261212-own1',here).href);
    if(!window.B3LabFollow)await script(new URL('../labs/follow.js?v=20261212-own1',here).href);
    if(!labsText){const r=await fetch(new URL('../labs/sols-lab.js?v=20261212-own1',here).href,{cache:'force-cache'});if(!r.ok)throw Error('load');labsText=await r.text()+await mirrorText()}
  }
  // Student Screens (16 Dec 2026): his copy runs in a locked frame, so his own page cannot see into it and the teacher's tile had no
  // workbook page in it. The same recorder Class Activities have goes in with the helper: it is silent until his page asks (the
  // teacher has Student Screens open), keeps the same private fields hidden, and tells only his own page. Without it his copy still works.
  async function mirrorText(){
    const get=async path=>{const r=await fetch(new URL(path,here).href,{cache:'force-cache'});if(!r.ok)throw Error('load');return r.text()};
    try{return '\n;'+(await Promise.all([get('vendor/rrweb.umd.min.js?v=20261208-tiles1'),get('live-mirror-frame.js?v=20261216-own1')])).join('\n;')}catch(_){return ''}
  }
  // His page fills the width, as on the teacher's screen (interactive-fit.js). If it cannot load, his copy opens at its own size.
  async function fitCode(){
    try{if(!window.ClassPointerInteractiveFit)await script(new URL('interactive-fit.js?v=20261215-fit1',here).href)}catch(_){}
    return window.ClassPointerInteractiveFit?window.ClassPointerInteractiveFit.frameCode():'';
  }
  // His own answers, through the server only (it checks he is a boy of a class this teacher teaches, and the lab limits).
  async function callServer(payload){
    const user=window.firebase&&window.firebase.auth&&window.firebase.auth().currentUser;
    if(!user)throw Error('Sign in again to save your answers.');
    const r=await fetch(FN,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw Object.assign(Error(d&&d.error||'Your answer could not be saved.'),{status:r.status});
    return d;
  }
  function paintOwn(v){
    const locked=v.locked===true;
    v.banner.textContent=(locked?'🔒 Following your teacher · ':'📘 Your own copy · ')+v.name+(v.paused?' · Saving paused, try again soon':v.save?'':' · Answers are not saved');
    v.banner.style.cssText='flex:none;padding:6px 14px;background:'+(locked?'#166534':'#14324f')+';color:#fff;font:700 16px system-ui,sans-serif;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  }
  function setPaused(v,on){if(v.paused!==on){v.paused=on;paintOwn(v)}}
  function ownStart(message){
    if(!Core){void loadCore().then(c=>{Core=c;if(c)ownStart(message)}).catch(()=>{});return}
    const s=Core.cleanOwnStart(message);if(!s)return;
    const link=Core.cleanLink(message.link);
    // He still has this activity (his connection came back): keep his copy and what he typed in it.
    if(view&&view.id===s.id&&view.own&&message.again!==true){view.lastAt=Date.now();report(view,true);return}
    const began=view&&view.id===s.id&&!view.own?view.startAt:0;
    close();
    const v=build(s.id,s.name);view=v;if(began)v.startAt=began;
    Object.assign(v,{own:true,save:s.save,teacher:s.teacher,file:s.file,locked:false,paused:false,frame:null,bridge:null,follow:null,followCb:null,followState:null,cls:cleanCls(message.cls),link});
    report(v,true);
    v.catcher.style.display='none';v.root.setAttribute('aria-label','Your own copy of your teacher’s activity');
    v.root.setAttribute('data-overlap-ok','the boy’s own copy of the activity takes over the whole screen, like the lesson video');
    paintOwn(v);
    v.chain=v.chain.then(async()=>{
      try{await labsCode()}catch(_){v.failed='load-failed';report(v,true);throw _}
      if(message.c===1&&typeof DecompressionStream!=='function'){v.failed='old-browser';v.waiting.textContent='Your teacher’s activity needs a newer browser.';report(v,true);return}
      const fitText=await fitCode();
      let html=null;
      if(message.link){
        try{if(link)html=await getFile(v,link)}catch(_){html=null}
        if(view!==v)return;
        if(html==null){noFile(v);return}
      }else{try{html=await unpackText(message)}catch(_){html=null}}
      if(view!==v)return;
      if(typeof html!=='string'||Core.sizeProblem(html)){v.failed=typeof html==='string'?'too-big':'unpack-failed';report(v,true);v.waiting.textContent='Your teacher’s activity could not be opened.';sendTeacher({type:'ia-resync',id:v.id});return}
      startOwnFrame(v,html,fitText);
    }).catch(()=>{if(view===v)v.waiting.textContent='Your teacher’s activity could not be opened. Check the internet connection.'});
  }
  function startOwnFrame(v,html,fitText){
    const frame=document.createElement('iframe');
    frame.setAttribute('sandbox',Core.SANDBOX);frame.referrerPolicy='no-referrer';frame.setAttribute('allow','');
    frame.title='Your copy: '+v.name;frame.id='cpIaOwnFrame';
    frame.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff';
    frame.srcdoc=Core.buildSrcdoc(html,{agent:labsText+(fitText||''),session:v.id});
    frame.addEventListener('load',()=>{if(view===v&&v.frame===frame){v.shown=true;report(v,true)}});
    if(fitText)window.ClassPointerInteractiveFit.mount(v.host,frame,v.id);else v.host.append(frame);
    v.frame=frame;v.waiting.style.display='none';
    v.bridge=window.B3LabBridge.attach({win:window,frame,ops:{
      me:()=>({role:'student',firstName:'',className:'',classId:'',test:false}),
      save:(key,json)=>{
        if(!v.save)return false;
        return callServer({action:'iaSave',teacher:v.teacher,file:v.file,key,value:json}).then(d=>{const ok=!!d&&d.saved===true;setPaused(v,!ok);return ok},
          e=>{if(e&&e.status===429){setPaused(v,true);return false}throw e});
      },
      load:key=>v.save?callServer({action:'iaLoad',teacher:v.teacher,file:v.file,key}).then(d=>d&&typeof d.value==='string'?d.value:null):null,
      classList:()=>Promise.reject(Error('Only a teacher can see the class list.')),
      allWork:()=>Promise.reject(Error('Only a teacher can see the answers.')),
      page:p=>{if(v.follow)v.follow.toolPage(p)},
      paused:()=>setPaused(v,true)
    }});
    v.follow=window.B3LabFollow.student({
      push:(type,data)=>{if(type==='lock'){v.locked=!!(data&&data.locked);paintOwn(v)}if(v.bridge)v.bridge.push(type,data)},
      store:{watchState:cb=>{v.followCb=cb;if(v.followState)cb(v.followState);return()=>{v.followCb=null}},
        writeSeen:page=>{sendTeacher({type:'ia-page',id:v.id,page})},clearSeen:()=>{}},
      now:Date.now
    });
  }
  // A big activity arrives in small pieces (interactive-core.js splitParts). Every piece shows that the line is alive, and he sees how
  // much has come. The last one makes the whole message, which is then used exactly as if it had come in one.
  function part(message,id){
    if(!Core){void loadCore().then(c=>{Core=c}).catch(()=>{});return}
    const head=message.i===0&&message.head&&typeof message.head==='object'?message.head:null;
    if(head&&head.type==='ia-own'){
      // He still has this activity (his connection came back): his copy and what he typed stay; the pieces are not needed.
      if(view&&view.id===id&&view.own&&head.again!==true){view.lastAt=Date.now();view.skip=message.t;report(view,true);return}
      close();view=build(id,Core.cleanName(head.name)||'Interactive');
      view.cls=cleanCls(head.cls);view.banner.textContent='📘 '+view.name;
    }
    const v=view;
    if(!v||v.id!==id){askAgain(id);return}
    v.lastAt=Date.now();
    if(v.skip===message.t)return;
    const got=Core.joinPart(v.parts||null,message);
    if(!got){v.parts=null;if(!v.shown||head)askAgain(id);return}
    v.parts=got.state;
    if(!v.shown)v.waiting.textContent='📺 Your teacher is sharing\n'+v.name+'\n'+got.pct+'%';
    if(!got.message){report(v,message.i===0);return}
    if(got.message.type==='ia-own')ownStart(got.message);else data(v,got.message);
  }
  // Watching: the download starts at once; the live pictures that follow wait for it (data).
  function startFile(v,raw){
    if(v.file)return;
    v.file=(async()=>{
      try{
        if(!Core)Core=await loadCore();
        const link=Core.cleanLink(raw);if(!link)throw Error('link');
        v.link=link;return await getFile(v,link);
      }catch(_){noFile(v);return null}
    })();
  }
  function fromTeacher(message){
    if(!message||typeof message!=='object'||typeof message.type!=='string'||!message.type.startsWith('ia-'))return false;
    const id=typeof message.id==='string'&&message.id.length<=80?message.id:'';
    if(!id)return true;
    if(message.type==='ia-stop'){if(view&&view.id===id)close();return true}
    if(message.type==='ia-own'){ownStart(message);return true}
    if(message.type==='ia-part'){part(message,id);return true}
    if(message.type==='ia-start'){
      if(!view||view.id!==id){close();view=build(id,message.name)}
      view.lastAt=Date.now();view.control=message.control===true;view.cls=cleanCls(message.cls)||view.cls;paintBanner(view);
      void loadLib().catch(()=>{});
      if(message.link)startFile(view,message.link);
      report(view,true);
      return true;
    }
    // Sent to him as if he had it, but no copy is open on his page: ask the teacher's page to send it again.
    if(!view||view.id!==id){if(message.type==='ia-alive'||message.type==='ia-follow'||message.type==='ia-data'||message.type==='ia-control')askAgain(id);return true}
    view.lastAt=Date.now();
    if(message.type==='ia-alive'){report(view);return true}
    if(message.type==='ia-follow'){
      if(view.own&&Core){const s=Core.cleanFollow(message,Date.now());if(s){view.followState=s;if(view.followCb)view.followCb(s)}}
      return true;
    }
    if(view.own)return true;
    if(message.type==='ia-control'){view.control=message.on===true;paintBanner(view);return true}
    if(message.type==='ia-data'){
      if(!Core){void loadCore().then(c=>{Core=c;if(c&&view)data(view,message)});return true}
      data(view,message);return true;
    }
    return true;
  }
  // He switched tabs or came back: tell the teacher's page at once.
  try{document.addEventListener('visibilitychange',()=>{if(view)report(view,true)})}catch(_){}
  window.ClassPointerInteractiveView={fromTeacher,reset:close,active:()=>!!view,control:()=>!!view&&view.control,id:()=>view?view.id:'',
    own:()=>!!view&&!!view.own,locked:()=>!!view&&view.locked===true,
    // For tests: what his page tells the teacher now.
    seen:()=>view?status(view):''};
})();
