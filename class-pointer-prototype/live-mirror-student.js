'use strict';
/* Live Screens, boy's side. While the teacher has the Student Screens grid open, this page streams its own changes
   (not video) to the teacher over the existing lesson connection. Nothing is stored, and only sols.tools pages ever
   run this. When the teacher is not asking, nothing is recorded and nothing is sent.
   Private things never leave this computer: password fields, passcode / PIN / e-mail / phone style fields and the
   login boxes are masked or blocked here, before anything is sent. */
(function(){
  if(window.ClassPointerLiveMirrorStudent)return;
  const here=document.currentScript?.src||'';
  const FLUSH_MS={light:500,full:60},SLOW_MS=3000,STALE_MS=20000,CHECKOUT_MS=45000,BIG_CHECKOUT_MS=180000,FRAME_WAIT_MS=700;
  // MAX_BUFFERED_BYTES is for a backlog of CHANGES only. The page's full picture is never counted in it: a big page (Halacha is about
  // 6 MB before it is compressed to about 0.6 MB) used to go over this limit at once, start over, and go over it again for ever, so
  // nothing was ever sent and the teacher's tile stayed on the boy's previous page (16 Dec 2026).
  // How much may wait on the line before this page holds its next changes back. While it waits, pictures and moves that a newer one replaces
  // are dropped, so on a slow line the teacher sees what the boy does now and not a queue of what he did (1 MB used to wait: 16 seconds at half
  // a megabit; 22 Dec 2026).
  const MAX_WAITING={light:64000,full:32000};
  const MAX_BUFFER=4000,MAX_BUFFERED_BYTES=1500000,BIG_PAGE=1500000,MAX_FULL=40000000;
  const BLOCK='.rr-block,[data-private-block],#cpMirrorNote,#loginCard,#loginView,#loginGate,#login,#classPinInput,#passcodeInput,#managedStudentPasscode,#password,#adminPasswordInput';
  const MASK_TEXT='[data-private],.rr-mask,[data-passcode],.student-passcode';
  const SENSITIVE=/pass|secret|ssn|social|card|cvv|e-?mail|phone|address|birth|token|key|(?:^|[^a-z])pin(?:[^a-z]|$)/i,CAMEL_PIN=/[a-z]Pin(?:[^a-z]|$)/;
  let level='off',send=null,stopFn=null,buf=[],timer=0,staleTimer=0,note=null,starting=false,bytes=0,fullSize=0,fullAt=0,fullTimer=0,connAlive=null,flushing=false,frameTimer=0,slow=false,since=0,holding=false,framed=false;

  function sensitive(el){
    try{
      if(!el||el.nodeType!==1)return true;
      const type=String(el.type||'').toLowerCase();
      if(['password','tel','email'].includes(type))return true;
      if(el.closest&&el.closest('[data-private],.rr-mask,[data-passcode]'))return true;
      const blob=[el.id,el.name,el.getAttribute&&el.getAttribute('autocomplete'),el.getAttribute&&el.getAttribute('placeholder'),el.getAttribute&&el.getAttribute('aria-label')].join(' ');
      return SENSITIVE.test(blob)||CAMEL_PIN.test(blob);
    }catch{return true}
  }
  // Every input type is "maskable"; maskInputFn then decides per field, so ordinary answers are shown and private fields never are.
  const MASK_ALL={color:true,date:true,'datetime-local':true,email:true,month:true,number:true,range:true,search:true,tel:true,text:true,time:true,url:true,week:true,textarea:true,select:true,password:true};

  function loadLib(){
    if(window.rrweb&&window.rrweb.record)return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src=new URL('vendor/rrweb.umd.min.js?v=20261208-tiles1',here).href;s.onload=resolve;s.onerror=reject;document.head.appendChild(s);
    });
  }
  let reserve=null;
  function showNote(on){
    if(!on){if(note)note.remove();note=null;if(reserve){reserve.remove();reserve=null}return}
    if(note)return;
    note=document.createElement('div');note.id='cpMirrorNote';note.className='rr-block';note.setAttribute('role','status');
    note.textContent='Your teacher or principal can see your sols.tools screen';
    note.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:2px;z-index:2147483000;max-width:calc(100vw - 12px);white-space:nowrap;padding:3px 9px;border-radius:999px;background:#1e293b;color:#fff;font:12px/1.4 system-ui,sans-serif;opacity:.88;pointer-events:none';
    // The note gets its own strip along the bottom edge: the page body is made 20px shorter so nothing sits under it.
    reserve=document.createElement('style');reserve.id='cpMirrorReserve';reserve.textContent='html{overflow:hidden!important;height:100%!important}body{height:calc(100% - 20px)!important;overflow:auto!important;box-sizing:border-box!important}';
    (document.head||document.documentElement).appendChild(reserve);
    // Child of <html>, not <body>: some pages hide every body child while a login gate is up, and the boy must still see the note.
    document.documentElement.appendChild(note);
  }
  async function pack(events){
    const text=JSON.stringify(events);
    if(text.length>3000&&typeof CompressionStream==='function'){
      try{
        const stream=new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
        const buffer=await new Response(stream).arrayBuffer();
        return {type:'mirror-data',c:1,d:new Uint8Array(buffer)};
      }catch{}
    }
    return {type:'mirror-data',c:0,d:text};
  }
  // A big picture goes in small parts, and the next part waits until the line has room. His page's "I am here" (every 4 seconds) travels on the
  // same line: behind a whole Halacha page (660 KB) it waited over 20 seconds on weak Wi-Fi, so his page thought the connection was dead, dropped
  // it and started the same picture again, for ever (measured 27 Dec 2026: 5 pictures sent in 100 seconds, none arrived). Now at most about
  // PART_ROOM is ever ahead of it. Only for a teacher's page that says it can put the parts together (see activity-share.js).
  const PART=12000,PART_ROOM=24000,HIDDEN_ROOM=200000;let parts=false,partNo=0,line=null,run=0,fulls=0,skipped=0;
  async function sendInParts(message){
    const d=message.d,n=Math.ceil(d.length/PART),id=++partNo,mine=run,on=line,was=fulls;
    for(let i=0;i<n;i++){
      // (timers of a page in the background run once a second, so more may wait on the line there)
      while(connAlive&&connAlive(document.hidden?HIDDEN_ROOM:PART_ROOM)===false){await new Promise(r=>setTimeout(r,15));if(run!==mine||line!==on||!send)return}
      if(run!==mine||line!==on||!send)return;   // switched off, or a new connection: the rest is of no use
      // A newer whole picture is waiting: the rest of this one would only hold it up. (Not for ever: the third one is always finished.)
      if(fulls!==was&&i<n*.7&&skipped<2){skipped++;return}
      send({type:'mirror-part',id,i,n,c:message.c,t:message.t,q:message.q,d:d.slice(i*PART,(i+1)*PART)});
    }
    skipped=0;
  }
  const clogged=()=>!!connAlive&&connAlive(MAX_WAITING[level])===false;
  // Only what a later event replaces completely is dropped: an older picture of the same canvas, an older scroll of the same box, older mouse moves.
  function thin(events){
    const seen=new Set(),out=[];
    for(let i=events.length-1;i>=0;i--){
      let e=events[i];const d=e.data;
      if(e.type===5&&d&&d.tag==='b3-canvas'&&d.payload&&Array.isArray(d.payload.pics)){
        const pics=d.payload.pics.filter(p=>{const k='c'+d.payload.fr+':'+p.i;if(seen.has(k))return false;seen.add(k);return true});
        if(!pics.length)continue;
        if(pics.length<d.payload.pics.length)e={...e,data:{...d,payload:{...d.payload,pics}}};
      }else if(e.type===3&&d&&(d.source===3||d.source===1||d.source===6)){
        const k=d.source===3?'s'+d.id:'m';if(seen.has(k))continue;seen.add(k);
      }
      out.push(e);
    }
    return out.reverse();
  }
  async function flush(){
    timer=0;holding=false;
    if(flushing||level==='off'||!(buf.length||redo)||!send)return;
    // The connection is backed up: keep collecting and send later. A very long backlog starts over from a fresh picture instead.
    if(clogged()){schedule();return}
    if(left.length||redo)if(opened()){freshPicture();return}   // a part that was switched off is on show now
    if(!buf.length){schedule();return}
    if(buf.length>MAX_BUFFER||bytes>MAX_BUFFERED_BYTES){restart();return}
    flushing=true;
    const events=thin(buf),from=since;buf=[];bytes=0;since=0;
    // t = when it was sent, q = how long its oldest change waited here: the teacher's page works out how many seconds behind his tile is.
    try{const message=await pack(events);if(level!=='off'&&send){const now=Date.now();message.t=now;message.q=from?now-from:0;if(parts&&message.d.length>PART)await sendInParts(message);else send(message)}}catch{}
    flushing=false;
    if(buf.length||redo)schedule();
  }
  function schedule(){if(!timer)timer=setTimeout(flush,slow&&level==='light'?SLOW_MS:FLUSH_MS[level]||500)}
  // A frame's own file (srcdoc) is never sent: an Interactive workbook of 4 MB made the picture too big, so it started over for ever and
  // nothing was sent ("Connecting to their page…", 16 Dec 2026). What the boy sees in such a frame comes from the recorder inside it.
  function dropFrameFiles(node,depth){
    if(!node||typeof node!=='object'||depth>400)return;
    if(node.tagName==='iframe'&&node.attributes&&node.attributes.srcdoc!==undefined)delete node.attributes.srcdoc;
    if(Array.isArray(node.childNodes))for(const c of node.childNodes)dropFrameFiles(c,depth+1);
  }
  // ---- What the teacher cannot see is not sent. 96% of the Halacha page is parts that are switched off (other chapters, answers, with their
  // pictures): 660 KB for a tile that shows none of it, over a minute on weak Wi-Fi (measured 27 Dec 2026). A big switched-off part keeps its
  // own element but goes without what is inside; when it is switched on, a fresh picture goes instead of that change (see flush).
  // Styles, frames and canvases inside it stay: they count for the rest of the page, or are found by their order.
  const KEEP=/^(style|link|iframe|canvas|symbol|defs|lineargradient|radialgradient|filter|clippath|mask|pattern|marker)$/i,HIDDEN_MIN=8000;
  let left=[],closed=new Set(),dropped=new Set(),redo=false;   // left: the elements that went without their inside; closed / dropped: rrweb ids
  const keeps=n=>KEEP.test(n.tagName||'')||(n.childNodes||[]).some(keeps);
  const drop=n=>{dropped.add(n.id);for(const c of n.childNodes||[])drop(c)};
  const longer=(n,room)=>{   // is there more than `room` characters in it? (stops counting as soon as it knows)
    let k=0;const walk=x=>{k+=40+(x.textContent||'').length;const a=x.attributes;if(a)for(const y in a)k+=y.length+String(a[y]).length;for(const c of x.childNodes||[]){if(k>room)return;walk(c)}};
    walk(n);return k>room;
  };
  function empty(n){
    closed.add(n.id);
    n.childNodes=(n.childNodes||[]).filter(c=>{if(!keeps(c)){drop(c);return false}if(!KEEP.test(c.tagName||''))empty(c);return true});
  }
  function leaveHidden(root){
    left=[];closed=new Set();dropped=new Set();redo=false;
    const mirror=window.rrweb&&window.rrweb.record&&window.rrweb.record.mirror;if(!mirror||!mirror.getNode||typeof getComputedStyle!=='function')return;
    const walk=(n,inBody)=>{
      if(inBody&&n.type===2&&!KEEP.test(n.tagName||'')&&n.childNodes&&n.childNodes.length){
        const el=mirror.getNode(n.id);
        if(el&&el.nodeType===1&&getComputedStyle(el).display==='none'){if(longer(n,HIDDEN_MIN)){left.push(el);empty(n)}return}
      }
      for(const c of n.childNodes||[])walk(c,inBody||n.tagName==='body');
    };
    try{walk(root,false)}catch{redo=false}
  }
  // Changes inside a part that was left out are of no use to the teacher's page (it does not have those elements). False = nothing is left of it.
  function dropHidden(d){
    if(!closed.size)return true;
    if(d.source===3||d.source===5||d.source===7)return !dropped.has(d.id);
    if(d.source!==0)return true;
    if(Array.isArray(d.adds))d.adds=d.adds.filter(a=>{
      if(closed.has(a.parentId)||dropped.has(a.parentId)){if(keeps(a.node))redo=true;drop(a.node);return false}
      if(dropped.has(a.node.id))redo=true;   // something moved out of a hidden part into sight: the teacher's page never had it
      return true;
    });
    for(const k of ['attributes','texts','removes'])if(Array.isArray(d[k]))d[k]=d[k].filter(x=>!dropped.has(x.id));
    return !!(d.isAttachIframe||[d.adds,d.attributes,d.texts,d.removes].some(x=>x&&x.length));
  }
  function opened(){
    if(redo&&Date.now()-fullAt>2000)return true;
    try{return left.some(el=>el.isConnected&&getComputedStyle(el).display!=='none')}catch{return false}
  }
  function slim(event){
    const d=event&&event.data;if(!d||typeof d!=='object')return true;
    if(event.type===2){dropFrameFiles(d.node,0);leaveHidden(d.node)}
    else if(event.type===3&&d.source===0){
      if(Array.isArray(d.adds))for(const a of d.adds)dropFrameFiles(a&&a.node,0);
      if(Array.isArray(d.attributes))for(const a of d.attributes)if(a&&a.attributes&&a.attributes.srcdoc!==undefined)delete a.attributes.srcdoc;
    }
    return event.type!==3||dropHidden(d);
  }
  function emit(event){
    if(!slim(event))return;if(!since)since=Date.now();
    if(event.type===2){
      // A full picture makes every change waiting before it pointless: only its own page note (type 4) and canvas pictures (type 5) stay.
      fullAt=Date.now();fulls++;try{fullSize=JSON.stringify(event).length}catch{fullSize=0}
      if(fullSize>MAX_FULL){buf=[];bytes=0;return}
      const last=buf[buf.length-1],pics=buf.filter(e=>e.type===5);
      buf=last&&last.type===4?[last,event,...pics]:[event,...pics];bytes=0;
      // A whole picture (he just opened this page, or the teacher just started looking) goes at once, not with the next round.
      clearTimeout(timer);timer=setTimeout(flush,holding?FRAME_WAIT_MS:20);return;
    }
    buf.push(event);
    // The activity's own page and then its game picture are here too: send everything together, now.
    if(holding&&event.type===3&&event.data&&event.data.isAttachIframe)framed=true;
    else if(holding&&framed&&event.type===5&&event.data&&event.data.payload&&event.data.payload.fr===1){holding=false;clearTimeout(timer);timer=setTimeout(flush,20)}
    try{bytes+=event.type===3&&event.data&&event.data.source===9?JSON.stringify(event).length:80}catch{}
    if(event.type===3)freshLater();
    schedule();
  }
  // A fresh full picture now and then while the page is changing (a big page less often: it costs his computer more).
  function freshLater(){
    if(flushing||fullTimer||!fullAt||Date.now()-fullAt<(fullSize>BIG_PAGE?BIG_CHECKOUT_MS:CHECKOUT_MS))return;
    fullTimer=setTimeout(()=>{fullTimer=0;if(stopFn&&level!=='off')freshPicture()},0);
  }
  // A full picture of this page always holds an EMPTY activity frame (the page cannot see inside it), so every activity must send its own
  // picture again right after it, and every canvas too. Without this the tile was white until the activity happened to start over by itself
  // (24 Dec 2026: 5 of 11 tiles). The page's picture waits a moment for the activity's, so the tile does not flash white in between.
  function freshPicture(){
    holding=sealedFrames();framed=false;
    try{window.rrweb.record.takeFullSnapshot(true)}catch{}
    askFrames(true);picsStart();
  }
  function sealedFrames(){
    try{return Array.from(document.querySelectorAll('iframe')).some(f=>{try{return !f.contentDocument}catch{return true}})}catch{return false}
  }
  // Class Activity frames (sandboxed, so this page cannot see inside) record themselves when asked and send their changes up here
  // by postMessage, where rrweb merges them into this stream. The ask carries only the level; '*' because a sandboxed frame has no origin.
  function askFrames(restart){
    try{
      for(const f of Array.from(document.querySelectorAll('iframe'))){
        try{f.contentWindow&&f.contentWindow.postMessage({type:'b3-mirror-ask',level,restart:!!restart},'*')}catch{}
      }
    }catch{}
  }
  function onFrameLoad(event){if(level!=='off'&&event&&event.target&&event.target.tagName==='IFRAME')setTimeout(()=>askFrames(true),0)}
  // ---- Pointer and open dropdowns (small separate messages, not part of the rrweb picture) ----
  // rrweb cannot draw a native <select> popup or a date/color picker, and its own cursor sat a little off. So the boy's page
  // sends where his pointer is as a FRACTION of his browser window (x / innerWidth, y / innerHeight). The teacher draws it over
  // the same fraction of the replayed window, so it lines up at every tile size, after scrolling, and under any top bar or banner.
  const MENU_MAX_OPTIONS=80,PICKERS=['date','color','time','month','week','datetime-local'];
  let ptrAt=0,menuEl=null,menuHi=-1,menuOpen=false,listening=false;
  const sendNow=m=>{try{if(level!=='off'&&send)send(m)}catch{}};
  const frac=(v,total)=>total>0?Math.round(Math.max(-1,Math.min(2,v/total))*10000)/10000:0;
  // Moves are throttled, but the LAST move is always sent after a short wait, so the teacher's dot never stops short of where
  // the boy's pointer really rests.
  let ptrTrail=0,ptrLast=null;
  function pointer(event,kind){
    const now=Date.now(),gap=level==='full'?40:200;
    const msg={type:'mirror-ptr',x:frac(event.clientX,window.innerWidth),y:frac(event.clientY,window.innerHeight),d:kind};
    if(kind===0&&clogged())return;
    if(kind===0&&now-ptrAt<gap){
      ptrLast=msg;
      if(!ptrTrail)ptrTrail=setTimeout(()=>{ptrTrail=0;if(ptrLast){const m=ptrLast;ptrLast=null;ptrAt=Date.now();sendNow(m)}},gap);
      return;
    }
    ptrLast=null;ptrAt=now;
    sendNow(msg);
  }
  function rectOf(el){
    const r=el.getBoundingClientRect();
    return{x:frac(r.left,window.innerWidth),y:frac(r.top,window.innerHeight),w:frac(r.width,window.innerWidth),h:frac(r.height,window.innerHeight)};
  }
  const hidden=el=>{try{return !el||sensitive(el)||!!(el.closest&&el.closest(BLOCK))}catch{return true}};
  function selectOf(t){return t&&t.nodeType===1&&t.tagName==='SELECT'&&!t.multiple&&!(t.size>1)?t:null}
  function pickerOf(t){return t&&t.nodeType===1&&t.tagName==='INPUT'&&PICKERS.includes(String(t.type).toLowerCase())?t:null}
  function menuMessage(el,open){
    if(hidden(el))return null;
    if(selectOf(el)){
      const options=Array.from(el.options).slice(0,MENU_MAX_OPTIONS).map(o=>({t:String(o.text||o.label||'').slice(0,80),d:o.disabled?1:0}));
      menuHi=Math.max(0,Math.min(options.length-1,menuHi>=0?menuHi:el.selectedIndex));
      return{type:'mirror-menu',kind:'select',open,...rectOf(el),options,hi:menuHi,sel:el.selectedIndex};
    }
    return{type:'mirror-menu',kind:'picker',ptype:String(el.type).toLowerCase(),open,...rectOf(el),value:String(el.value||'').slice(0,40)};
  }
  function menuUpdate(el,open){
    menuEl=open?el:null;menuOpen=open;
    if(!open)menuHi=-1;
    const m=menuMessage(el,open);if(m)sendNow(m);
  }
  function onDown(e){
    pointer(e,1);
    const t=e.target,sel=selectOf(t)||pickerOf(t);
    if(sel){
      if(menuEl===sel&&menuOpen)menuUpdate(sel,false);
      else{menuHi=selectOf(sel)?sel.selectedIndex:-1;menuUpdate(sel,true)}
    }else if(menuOpen&&menuEl){menuUpdate(menuEl,false)}
  }
  function onKey(e){
    const t=e.target,sel=selectOf(t)||pickerOf(t);if(!sel)return;
    const k=e.key;
    if(selectOf(sel)){
      const n=sel.options.length;
      if(!menuOpen&&(k==='F4'||(e.altKey&&(k==='ArrowDown'||k==='ArrowUp'))||k===' ')){menuHi=sel.selectedIndex;menuUpdate(sel,true);return}
      if(menuOpen){
        let i=menuHi<0?sel.selectedIndex:menuHi;
        const step=d=>{let j=i;do{j+=d}while(j>=0&&j<n&&sel.options[j].disabled);if(j>=0&&j<n)i=j};
        if(k==='ArrowDown')step(1);else if(k==='ArrowUp')step(-1);else if(k==='Home')i=0;else if(k==='End')i=n-1;else if(k==='PageDown')i=Math.min(n-1,i+10);else if(k==='PageUp')i=Math.max(0,i-10);
        else if(k==='Enter'||k==='Escape'||k==='Tab'){menuUpdate(sel,false);return}
        else return;
        menuHi=i;menuUpdate(sel,true);
      }
    }else if(!menuOpen&&(k==='Enter'||k===' '||(e.altKey&&k==='ArrowDown'))){menuUpdate(sel,true)}
    else if(menuOpen&&(k==='Enter'||k==='Escape'||k==='Tab'))menuUpdate(sel,false);
  }
  function onFocus(e){const t=e.target,el=selectOf(t)||pickerOf(t);if(el&&!hidden(el)){menuHi=selectOf(el)?el.selectedIndex:-1;menuEl=el;menuOpen=false;const m=menuMessage(el,false);if(m)sendNow(m)}}
  function onChange(e){const t=e.target,el=selectOf(t)||pickerOf(t);if(el){menuHi=-1;menuUpdate(el,false)}}
  function onBlur(e){const el=selectOf(e.target)||pickerOf(e.target);if(el&&menuOpen)menuUpdate(el,false)}
  const L={pointermove:e=>pointer(e,0),pointerdown:onDown,pointerup:e=>pointer(e,2),keydown:onKey,focusin:onFocus,focusout:onBlur,change:onChange,input:onChange};
  function listen(on){
    if(on===listening)return;listening=on;
    const f=window[on?'addEventListener':'removeEventListener'];
    if(typeof f==='function')for(const k of Object.keys(L))f.call(window,k,L[k],true);
    if(!on){menuEl=null;menuOpen=false;menuHi=-1}
  }
  // ---- Canvas pictures. Games draw on <canvas>, and rrweb's own canvas recording misses a canvas that was already running when the
  // teacher opened Student Screens (the tile showed a black box). So a small picture of each visible canvas is sent as a custom event, only when it
  // changed: about 2 a second for a small tile, 6 for the one opened large, at most 360 / 640 px wide. The teacher paints it behind the replayed canvas.
  const PIC_MS={light:600,full:160},PIC_W={light:360,full:640};
  let picTimer=0,picLast=[],picTmp=null;
  function picsOnce(){
    picTimer=0;
    if(level==='off'||!stopFn||typeof document==='undefined')return;
    try{
      const out=[];
      Array.from(document.querySelectorAll('canvas')).filter(c=>!(c.closest&&c.closest(BLOCK))).forEach((c,i)=>{
        const r=c.getBoundingClientRect();
        if(c.width<40||c.height<40||r.width<20||r.height<20||r.bottom<0||r.right<0||r.top>window.innerHeight||r.left>window.innerWidth)return;
        const w=Math.min(PIC_W[level]||360,c.width),h=Math.max(1,Math.round(c.height*w/c.width));
        picTmp=picTmp||document.createElement('canvas');picTmp.width=w;picTmp.height=h;
        const x=picTmp.getContext('2d');x.clearRect(0,0,w,h);x.drawImage(c,0,0,w,h);
        const u=picTmp.toDataURL('image/webp',0.5);
        if(picLast[i]===u)return;picLast[i]=u;out.push({i,w,h,u});
      });
      if(out.length&&window.rrweb.record.addCustomEvent)window.rrweb.record.addCustomEvent('b3-canvas',{fr:window.parent===window?0:1,pics:out});
    }catch{}
    if(level!=='off'&&stopFn)picTimer=setTimeout(picsOnce,PIC_MS[level]||600);
  }
  function picsStart(){picLast=[];clearTimeout(picTimer);picTimer=setTimeout(picsOnce,300)}
  function picsStop(){clearTimeout(picTimer);picTimer=0;picLast=[]}
  function startRecording(){
    listen(true);
    if(stopFn||!window.rrweb||!window.rrweb.record)return;
    buf=[];bytes=0;
    stopFn=window.rrweb.record({
      emit,
      blockClass:'rr-block',blockSelector:BLOCK,maskTextClass:'rr-mask',maskTextSelector:MASK_TEXT,
      maskInputOptions:MASK_ALL,maskInputFn:(text,el)=>sensitive(el)?'•'.repeat(Math.min(String(text||'').length,12)):text,
      inlineStylesheet:true,inlineImages:false,collectFonts:false,
      recordCanvas:false,sampling:{mousemove:100,scroll:120,input:'last'},
      dataURLOptions:{type:'image/webp',quality:0.45},
      slimDOMOptions:{script:true,comment:true,headFavicon:true,headWhitespace:true,headMetaSocial:true,headMetaRobots:true,headMetaHttpEquiv:true,headMetaAuthorship:true,headMetaVerification:true},
      recordCrossOriginIframes:window.parent===window  // (top-level page only) a Class Activity frame (sandboxed) sends its own changes up to this page: see live-mirror-frame.js
    })||null;
    picsStart();
    // This page's full picture is already queued, so a frame's picture (sent after this) always lands after it.
    askFrames(true);
    clearInterval(frameTimer);frameTimer=setInterval(()=>askFrames(false),5000);
    try{document.addEventListener('load',onFrameLoad,true)}catch{}
  }
  function stopRecording(){
    run++;
    picsStop();
    try{if(stopFn)stopFn()}catch{}
    if(stopFn){const was=level;level='off';askFrames(false);level=was}
    clearInterval(frameTimer);frameTimer=0;
    try{document.removeEventListener('load',onFrameLoad,true)}catch{}
    listen(false);
    left=[];closed=new Set();dropped=new Set();redo=false;
    stopFn=null;buf=[];bytes=0;since=0;fullAt=0;holding=false;clearTimeout(timer);timer=0;clearTimeout(fullTimer);fullTimer=0;
  }
  function restart(){stopRecording();if(level!=='off')startRecording()}
  function off(){level='off';slow=false;send=null;stopRecording();clearTimeout(staleTimer);staleTimer=0;showNote(false)}
  // The teacher asks for 'light' (small tile), 'full' (the boy he opened large) or 'off'. His page repeats the ask every few seconds;
  // if the asking stops (he closed the page, the connection dropped) this page switches itself off.
  // nextSlow: another boy is open large, so this one's small tile is not on show and is sent only every few seconds.
  // more: {parts: the teacher's page can put parts together, line: this connection, fresh: his replay broke, send a whole picture again}
  async function ask(next,sendFn,aliveFn,nextSlow,more){
    if(!['light','full','off'].includes(next))next='off';
    if(next==='off'){off();return}
    send=sendFn;connAlive=aliveFn||null;parts=!!more&&more.parts===true;line=more&&more.line||null;
    clearTimeout(staleTimer);staleTimer=setTimeout(off,STALE_MS);
    if(more&&more.fresh===true&&stopFn&&!flushing&&Date.now()-fullAt>5000)freshPicture();
    const changed=next!==level||slow!==(nextSlow===true);
    level=next;slow=nextSlow===true;showNote(true);
    if(!stopFn&&!starting){
      starting=true;
      try{await loadLib();if(level!=='off')startRecording()}catch{off()}
      starting=false;
    }else if(changed&&stopFn){
      // Only the pace changes; the recording goes on. It used to start over with a whole new picture (up to 0.6 MB) each time a boy was opened large.
      clearTimeout(timer);timer=0;if(buf.length)schedule();
      askFrames(false);picsStart();
    }
  }
  window.addEventListener('pagehide',off);
  window.ClassPointerLiveMirrorStudent={ask,off,state:()=>({level,recording:!!stopFn}),sensitive};
})();
