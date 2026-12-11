/* Class Pointer "Interactive": the helper INSIDE the teacher's sandboxed activity frame. The teacher's page puts this file's text
   (and the rrweb library) inline at the top of the activity (interactive-core.js buildSrcdoc); it is never loaded any other way.
   It talks only to the page that holds the frame (window.parent), with postMessage, and nothing else:
   - it records how the activity looks (rrweb events) and hands them to the teacher's page, which sends them to the boys;
   - it takes a tap from the teacher's page ({type:'b3-ia-tap', x, y}: a position from 0 to 1, nothing else) and clicks there,
     exactly like a finger would, and shows a small ring where it landed so the whole class sees the tap;
   - alert() / confirm() / prompt() would freeze the teacher's lesson, so they show a short note inside the activity instead. */
(function(){
  'use strict';
  if(window.__b3IaAgent||window.parent===window)return;
  window.__b3IaAgent=true;
  const session=String(window.__b3IaSession||'');
  const parentWin=window.parent;
  const post=data=>{try{parentWin.postMessage({...data,session},'*')}catch(_){}};
  let buf=[],timer=0,stopFn=null;

  function flush(){timer=0;if(!buf.length)return;const events=buf;buf=[];post({type:'b3-ia-events',events})}
  function emit(event){buf.push(event);if(event&&event.type===2){clearTimeout(timer);flush();return}if(!timer)timer=setTimeout(flush,70)}

  // ---- Canvas pictures: drawings on <canvas> are sent as small pictures (the copy boys see runs no scripts, so it cannot draw). ----
  let picTimer=0,picLast=[],picTmp=null;
  function picsOnce(){
    picTimer=0;
    try{
      const out=[];
      Array.from(document.querySelectorAll('canvas')).forEach((c,i)=>{
        const r=c.getBoundingClientRect();
        if(c.width<20||c.height<20||r.width<10||r.height<10||r.bottom<0||r.right<0||r.top>innerHeight||r.left>innerWidth)return;
        const w=Math.min(900,c.width),h=Math.max(1,Math.round(c.height*w/c.width));
        picTmp=picTmp||document.createElement('canvas');picTmp.width=w;picTmp.height=h;
        const x=picTmp.getContext('2d');x.clearRect(0,0,w,h);x.drawImage(c,0,0,w,h);
        const u=picTmp.toDataURL('image/webp',0.6);
        if(picLast[i]===u)return;picLast[i]=u;out.push({i,w,h,u});
      });
      if(out.length&&window.rrweb.record.addCustomEvent)window.rrweb.record.addCustomEvent('b3-canvas',{fr:0,pics:out});
    }catch(_){}
    picTimer=setTimeout(picsOnce,250);
  }

  function start(){
    if(stopFn||!window.rrweb||!window.rrweb.record)return;
    try{
      stopFn=window.rrweb.record({
        emit,
        blockClass:'rr-block',maskTextClass:'rr-mask',
        inlineStylesheet:true,inlineImages:false,collectFonts:false,recordCanvas:false,
        sampling:{mousemove:60,scroll:80,input:'last'},
        slimDOMOptions:{script:true,comment:true,headFavicon:true,headWhitespace:true,headMetaSocial:true,headMetaRobots:true,headMetaHttpEquiv:true,headMetaAuthorship:true,headMetaVerification:true}
      })||null;
      picLast=[];clearTimeout(picTimer);picTimer=setTimeout(picsOnce,300);
    }catch(_){stopFn=null}
    hideHelperFrames();
  }
  // The recorder borrows small blank frames of its own; the activity's policy blocks frames, so they can stay behind as empty
  // boxes at the bottom of the page. Hide them (they are not removed: the recorder may still use them). An activity's own
  // frames always have a src or srcdoc.
  function hideHelperFrames(){
    try{for(const f of Array.from(document.querySelectorAll('iframe:not([src]):not([srcdoc])')))if(f.style.display!=='none')f.style.setProperty('display','none','important')}catch(_){}
  }
  try{new MutationObserver(hideHelperFrames).observe(document.documentElement,{childList:true,subtree:true})}catch(_){}
  // A new full picture for a boy who just joined (it goes to everyone; the stream starts over from it).
  function fresh(){
    try{
      if(stopFn&&window.rrweb.record.takeFullSnapshot){picLast=[];window.rrweb.record.takeFullSnapshot(true);return}
    }catch(_){}
    try{if(stopFn)stopFn()}catch(_){}stopFn=null;start();
  }

  // ---- A tap from the boy who has control ----
  function ring(x,y){
    try{
      const d=document.createElement('div');
      d.setAttribute('aria-hidden','true');
      d.style.cssText='position:fixed;left:'+(x-22)+'px;top:'+(y-22)+'px;width:44px;height:44px;border:4px solid #f59e0b;border-radius:50%;box-sizing:border-box;pointer-events:none;z-index:2147483647;background:#f59e0b33;transition:opacity .6s ease .5s,transform .6s ease .5s';
      (document.body||document.documentElement).appendChild(d);
      requestAnimationFrame(()=>{d.style.opacity='0';d.style.transform='scale(1.6)'});
      setTimeout(()=>d.remove(),1400);
    }catch(_){}
  }
  function fire(target,type,x,y,Ctor){
    const init={bubbles:true,cancelable:true,composed:true,view:window,clientX:x,clientY:y,screenX:x,screenY:y,button:0,buttons:/down/.test(type)?1:0,detail:1};
    let event;
    try{event=Ctor==='pointer'&&typeof PointerEvent==='function'?new PointerEvent(type,{...init,pointerId:1,pointerType:'mouse',isPrimary:true}):new MouseEvent(type,init)}catch(_){event=new MouseEvent(type,init)}
    target.dispatchEvent(event);
  }
  function tap(fx,fy){
    const x=Math.max(0,Math.min(innerWidth-1,fx*innerWidth)),y=Math.max(0,Math.min(innerHeight-1,fy*innerHeight));
    let target=document.elementFromPoint(x,y);
    ring(x,y);
    if(!target)return;
    try{
      fire(target,'pointerover',x,y,'pointer');fire(target,'mouseover',x,y);
      fire(target,'pointerdown',x,y,'pointer');fire(target,'mousedown',x,y);
      if(typeof target.focus==='function'&&/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(target.tagName||''))try{target.focus({preventScroll:true})}catch(_){}
      fire(target,'pointerup',x,y,'pointer');fire(target,'mouseup',x,y);
      // A click event runs the element's own action too (ticks a checkbox, picks a radio, follows a label, presses a button).
      fire(target,'click',x,y);
    }catch(_){}
  }

  // ---- alert / confirm / prompt: a short note inside the activity, so the lesson never freezes ----
  function note(text){
    try{
      const n=document.createElement('div');n.setAttribute('role','status');
      n.textContent=String(text==null?'':text).slice(0,300);
      n.style.cssText='position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:80vw;padding:14px 22px;border-radius:14px;background:#14324f;color:#fff;font:700 22px system-ui,sans-serif;text-align:center;box-shadow:0 6px 24px #0006;z-index:2147483646';
      (document.body||document.documentElement).appendChild(n);
      setTimeout(()=>n.remove(),2600);
    }catch(_){}
  }
  try{window.alert=note;window.confirm=text=>{note(text);return true};window.prompt=text=>{note(text);return null}}catch(_){}

  window.addEventListener('message',event=>{
    const data=event.data;
    if(event.source!==parentWin||!data||typeof data!=='object'||data.session!==session)return;
    if(data.type==='b3-ia-tap'&&Number.isFinite(data.x)&&Number.isFinite(data.y)&&data.x>=0&&data.x<=1&&data.y>=0&&data.y<=1){tap(data.x,data.y);return}
    if(data.type==='b3-ia-fresh'){fresh();return}
  });
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{start();post({type:'b3-ia-ready'})});
  else{start();post({type:'b3-ia-ready'})}
})();
