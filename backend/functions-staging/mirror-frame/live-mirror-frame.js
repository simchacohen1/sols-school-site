'use strict';
/* Live Screens, inside a Class Activity frame. A Class Activity runs in a sandboxed frame (no same-origin, no network), so the
   boy's own page cannot see into it. This script is added to the activity page by the server when it is served (together with
   the rrweb library, inline: the page may not load anything). It records only when the boy's page (the parent) asks, and its
   changes travel to the parent with postMessage; the parent merges them into the boy's mirror stream (rrweb "cross-origin
   iframes"). Nothing is stored and nothing is sent anywhere else: no network, no new sandbox permission.
   The privacy settings below MUST stay identical to live-mirror-student.js (a test compares them). */
(function(){
  if(window.__b3FrameMirror||window.parent===window)return;
  window.__b3FrameMirror=true;
  const STALE_MS=20000,CHECKOUT_MS=45000;
  const BLOCK='.rr-block,[data-private-block],#cpMirrorNote,#loginCard,#loginView,#loginGate,#login,#classPinInput,#passcodeInput,#managedStudentPasscode,#password,#adminPasswordInput';
  const MASK_TEXT='[data-private],.rr-mask,[data-passcode],.student-passcode';
  const SENSITIVE=/pass|secret|ssn|social|card|cvv|e-?mail|phone|address|birth|token|key|(?:^|[^a-z])pin(?:[^a-z]|$)/i,CAMEL_PIN=/[a-z]Pin(?:[^a-z]|$)/;
  const MASK_ALL={color:true,date:true,'datetime-local':true,email:true,month:true,number:true,range:true,search:true,tel:true,text:true,time:true,url:true,week:true,textarea:true,select:true,password:true};
  let stopFn=null,level='off',staleTimer=0;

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
  function start(){
    if(stopFn||!window.rrweb||!window.rrweb.record)return;
    try{
      stopFn=window.rrweb.record({
        emit(){},recordCrossOriginIframes:true,checkoutEveryNms:CHECKOUT_MS,
        blockClass:'rr-block',blockSelector:BLOCK,maskTextClass:'rr-mask',maskTextSelector:MASK_TEXT,
        maskInputOptions:MASK_ALL,maskInputFn:(text,el)=>sensitive(el)?'•'.repeat(Math.min(String(text||'').length,12)):text,
        inlineStylesheet:true,inlineImages:false,collectFonts:false,
        recordCanvas:false,sampling:{mousemove:100,scroll:120,input:'last'},
        dataURLOptions:{type:'image/webp',quality:0.45},
        slimDOMOptions:{script:true,comment:true,headFavicon:true,headWhitespace:true,headMetaSocial:true,headMetaRobots:true,headMetaHttpEquiv:true,headMetaAuthorship:true,headMetaVerification:true}
      })||null;
      if(stopFn)picsStart();
    }catch{stopFn=null}
  }
  function stop(){picsStop();try{if(stopFn)stopFn()}catch{}stopFn=null}
  function off(){level='off';clearTimeout(staleTimer);staleTimer=0;stop()}
  // Only the page that holds this frame may ask. If its asking stops (page closed, teacher left the grid) this switches itself off.
  window.addEventListener('message',event=>{
    const data=event.data;
    if(event.source!==window.parent||!data||data.type!=='b3-mirror-ask')return;
    if(!['light','full'].includes(data.level)){off();return}
    const changed=data.level!==level;
    level=data.level;clearTimeout(staleTimer);staleTimer=setTimeout(off,STALE_MS);
    // A new full picture is wanted (the boy's page started over, or the size changed): record again from the start.
    if(stopFn&&(data.restart||changed))stop();
    start();
  });
  window.addEventListener('pagehide',off);
})();
