'use strict';
/* Live Screens, boy's side. While the teacher has the Student Screens grid open, this page streams its own changes
   (not video) to the teacher over the existing lesson connection. Nothing is stored, and only sols.tools pages ever
   run this. When the teacher is not asking, nothing is recorded and nothing is sent.
   Private things never leave this computer: password fields, passcode / PIN / e-mail / phone style fields and the
   login boxes are masked or blocked here, before anything is sent. */
(function(){
  if(window.ClassPointerLiveMirrorStudent)return;
  const here=document.currentScript?.src||'';
  const FLUSH_MS={light:500,full:60},CANVAS_FPS={light:2,full:8},STALE_MS=20000,CHECKOUT_MS=45000;
  const MAX_BUFFER=4000,MAX_BUFFERED_BYTES=1500000;
  const BLOCK='.rr-block,[data-private-block],#cpMirrorNote,#loginCard,#loginView,#loginGate,#login,#classPinInput,#passcodeInput,#managedStudentPasscode,#password,#adminPasswordInput';
  const MASK_TEXT='[data-private],.rr-mask,[data-passcode],.student-passcode';
  const SENSITIVE=/pass|secret|ssn|social|card|cvv|e-?mail|phone|address|birth|token|key|(?:^|[^a-z])pin(?:[^a-z]|$)/i,CAMEL_PIN=/[a-z]Pin(?:[^a-z]|$)/;
  let level='off',send=null,stopFn=null,buf=[],timer=0,staleTimer=0,note=null,starting=false,bytes=0,connAlive=null,flushing=false;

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
      const s=document.createElement('script');s.src=new URL('vendor/rrweb.umd.min.js',here).href;s.onload=resolve;s.onerror=reject;document.head.appendChild(s);
    });
  }
  let reserve=null;
  function showNote(on){
    if(!on){if(note)note.remove();note=null;if(reserve){reserve.remove();reserve=null}return}
    if(note)return;
    note=document.createElement('div');note.id='cpMirrorNote';note.className='rr-block';note.setAttribute('role','status');
    note.textContent='Your teacher can see your sols.tools screen';
    note.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:2px;z-index:2147483000;max-width:260px;padding:3px 9px;border-radius:999px;background:#1e293b;color:#fff;font:12px/1.4 system-ui,sans-serif;opacity:.88;pointer-events:none';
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
  async function flush(){
    timer=0;
    if(flushing||level==='off'||!buf.length||!send)return;
    // The connection is backed up: keep collecting and send later. A very long backlog starts over from a fresh picture instead.
    if(connAlive&&connAlive()===false){schedule();return}
    if(buf.length>MAX_BUFFER||bytes>MAX_BUFFERED_BYTES){restart();return}
    flushing=true;
    const events=buf;buf=[];bytes=0;
    try{const message=await pack(events);if(level!=='off'&&send)send(message)}catch{}
    flushing=false;
    if(buf.length)schedule();
  }
  function schedule(){if(!timer)timer=setTimeout(flush,FLUSH_MS[level]||500)}
  function emit(event){
    buf.push(event);
    try{bytes+=(event.type===2||(event.type===3&&event.data&&event.data.source===9))?JSON.stringify(event).length:80}catch{}
    schedule();
  }
  function startRecording(){
    if(stopFn||!window.rrweb||!window.rrweb.record)return;
    buf=[];bytes=0;
    stopFn=window.rrweb.record({
      emit,checkoutEveryNms:CHECKOUT_MS,
      blockClass:'rr-block',blockSelector:BLOCK,maskTextClass:'rr-mask',maskTextSelector:MASK_TEXT,
      maskInputOptions:MASK_ALL,maskInputFn:(text,el)=>sensitive(el)?'•'.repeat(Math.min(String(text||'').length,12)):text,
      inlineStylesheet:true,inlineImages:false,collectFonts:false,
      recordCanvas:true,sampling:{mousemove:100,scroll:120,input:'last',canvas:CANVAS_FPS[level]||2},
      dataURLOptions:{type:'image/webp',quality:0.45},
      slimDOMOptions:{script:true,comment:true,headFavicon:true,headWhitespace:true,headMetaSocial:true,headMetaRobots:true,headMetaHttpEquiv:true,headMetaAuthorship:true,headMetaVerification:true},
      recordCrossOriginIframes:false
    })||null;
  }
  function stopRecording(){
    try{if(stopFn)stopFn()}catch{}
    stopFn=null;buf=[];bytes=0;clearTimeout(timer);timer=0;
  }
  function restart(){stopRecording();if(level!=='off')startRecording()}
  function off(){level='off';send=null;stopRecording();clearTimeout(staleTimer);staleTimer=0;showNote(false)}
  // The teacher asks for 'light' (small tile), 'full' (the boy he opened large) or 'off'. His page repeats the ask every few seconds;
  // if the asking stops (he closed the page, the connection dropped) this page switches itself off.
  async function ask(next,sendFn,aliveFn){
    if(!['light','full','off'].includes(next))next='off';
    if(next==='off'){off();return}
    send=sendFn;connAlive=aliveFn||null;
    clearTimeout(staleTimer);staleTimer=setTimeout(off,STALE_MS);
    const changed=next!==level;
    level=next;showNote(true);
    if(!stopFn&&!starting){
      starting=true;
      try{await loadLib();if(level!=='off')startRecording()}catch{off()}
      starting=false;
    }else if(changed&&stopFn){restart()}
  }
  window.addEventListener('pagehide',off);
  window.ClassPointerLiveMirrorStudent={ask,off,state:()=>({level,recording:!!stopFn}),sensitive};
})();
