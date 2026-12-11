'use strict';
/* Class Pointer "Interactive", the boy's side. Runs on the boy's Class Pointer page and on his own activity pages (activity-share.js
   loads it). It shows the teacher's activity as a still, script-free copy (rrweb replay; the replay frame has no permission to run
   scripts), full screen, while the teacher has it open. Only while the teacher gave HIM control does a tap on the copy send the
   teacher a position (x, y from 0 to 1), with a big "Your turn — tap your answer" banner on top. Nothing is stored.
   Messages from the teacher: ia-start, ia-data, ia-control, ia-alive, ia-stop (fromTeacher returns true when it used one). */
(function(){
  if(window.ClassPointerInteractiveView)return;
  const here=document.currentScript?.src||location.href;
  let Core=window.ClassPointerInteractiveCore;
  const SILENT_MS=16000,MAX_MESSAGE=12000000;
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
    return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL('interactive-core.js?v=20261210-ia1',here).href;s.onload=()=>resolve(window.ClassPointerInteractiveCore);s.onerror=reject;document.head.appendChild(s)});
  }
  async function unpack(message){
    if(message.c===1&&message.d){
      const bytes=message.d instanceof Uint8Array?message.d:new Uint8Array(message.d);
      if(bytes.length>MAX_MESSAGE||typeof DecompressionStream!=='function')return null;
      const text=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      if(text.length>MAX_MESSAGE*8)return null;
      return JSON.parse(text);
    }
    if(typeof message.d==='string'&&message.d.length<=MAX_MESSAGE)return JSON.parse(message.d);
    return null;
  }
  const sendTeacher=message=>{try{return !!window.ClassPointerBridge?.sendTeacher?.(message)}catch(_){return false}};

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
    const waiting=document.createElement('div');waiting.textContent='Loading your teacher’s activity…';
    waiting.style.cssText='position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:700 22px system-ui,sans-serif;color:#33465f';
    stageBox.append(waiting,host,catcher);root.append(banner,stageBox);
    (document.body||document.documentElement).append(root);
    const v={id,name:String(name||'Interactive').slice(0,100),root,banner,host,catcher,waiting,replayer:null,frameRoot:null,w:0,h:0,pending:[],chain:Promise.resolve(),control:false,lastAt:Date.now(),ro:null,pics:null,awaitFull:true};
    catcher.addEventListener('pointerup',event=>tap(v,event));
    catcher.addEventListener('pointerdown',event=>event.preventDefault());
    if(typeof ResizeObserver==='function'){v.ro=new ResizeObserver(()=>fit(v));v.ro.observe(stageBox)}
    paintBanner(v);
    v.watch=setInterval(()=>{if(Date.now()-v.lastAt>SILENT_MS)close()},2000);
    return v;
  }
  function paintBanner(v){
    const b=v.banner;
    if(v.control){
      b.textContent='👆 Your turn — tap your answer';
      b.style.cssText='flex:none;padding:14px 18px;background:#f59e0b;color:#1f2937;font:900 clamp(22px,3.6vw,38px) system-ui,sans-serif;text-align:center;letter-spacing:.01em;box-shadow:0 3px 0 #b45309';
      v.catcher.style.display='block';
    }else{
      b.textContent='👀 '+v.name+' — watch your teacher';
      b.style.cssText='flex:none;padding:6px 14px;background:#14324f;color:#fff;font:700 16px system-ui,sans-serif;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      v.catcher.style.display='none';
    }
  }
  // Where the copy sits (scaled to fit, centred), so a tap becomes a position on the teacher's activity.
  function frameBox(v){
    const hw=v.host.clientWidth,hh=v.host.clientHeight;if(!hw||!hh||!v.w||!v.h)return null;
    const scale=Math.min(hw/v.w,hh/v.h);
    // Centred left to right, at the top (right under the banner).
    return {scale,ox:(hw-v.w*scale)/2,oy:0,w:v.w*scale,h:v.h*scale};
  }
  function fit(v){
    const f=frameBox(v),wrapper=v.replayer&&v.replayer.wrapper;if(!f||!wrapper)return;
    wrapper.style.transformOrigin='top left';
    wrapper.style.transform='translate('+Math.round(f.ox)+'px,'+Math.round(f.oy)+'px) scale('+f.scale+')';
  }
  let lastTap=0;
  function tap(v,event){
    if(!v.control||view!==v)return;
    const now=Date.now();if(now-lastTap<150)return;lastTap=now;
    const f=frameBox(v);if(!f)return;
    const r=v.host.getBoundingClientRect();
    const x=(event.clientX-r.left-f.ox)/f.w,y=(event.clientY-r.top-f.oy)/f.h;
    if(!(x>=0&&x<=1&&y>=0&&y<=1))return;
    sendTeacher({type:'ia-tap',id:v.id,x,y});
    // A quick ring where he tapped, on his own screen, until the teacher's copy shows the result.
    const d=document.createElement('div');d.setAttribute('aria-hidden','true');
    d.style.cssText='position:absolute;left:'+(event.clientX-r.left-20)+'px;top:'+(event.clientY-r.top-20)+'px;width:40px;height:40px;border:4px solid #f59e0b;border-radius:50%;box-sizing:border-box;pointer-events:none;transition:opacity .5s ease .3s';
    v.catcher.append(d);requestAnimationFrame(()=>{d.style.opacity='0'});setTimeout(()=>d.remove(),1000);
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
    replayer.on('resize',size=>{if(v.replayer===replayer&&size&&size.width&&size.height){v.w=size.width;v.h=size.height;fit(v)}});
    for(const e of events){e.timestamp=base;replayer.addEvent(e)}
    const old=v.frameRoot;v.frameRoot=frameRoot;v.replayer=replayer;v.pics=null;
    setTimeout(()=>{if(v.frameRoot===frameRoot){frameRoot.style.visibility='visible';v.waiting.style.display='none';fit(v);if(old)old.remove()}else frameRoot.remove()},100);
  }
  function apply(v,events){
    if(!events.length)return;
    const at=Core.lastFull(events);
    if(at>=0){v.awaitFull=false;rebuild(v,events.slice(at));return}
    if(v.awaitFull||!v.replayer)return;
    const now=Date.now();for(const e of events){e.timestamp=now;v.replayer.addEvent(e)}
    applyPics(v);
  }
  function data(v,message){
    v.chain=v.chain.then(async()=>{
      if(view!==v)return;
      if(!window.rrweb||!window.rrweb.Replayer)await loadLib();
      let events;try{events=Core.scrubEvents(await unpack(message))}catch(_){events=[]}
      if(view!==v)return;
      try{apply(v,events)}catch(_){v.awaitFull=true;sendTeacher({type:'ia-resync',id:v.id})}
    }).catch(()=>{});
  }
  function close(){
    const v=view;view=null;if(!v)return;
    clearInterval(v.watch);if(v.ro)v.ro.disconnect();
    v.root.remove();
  }
  function fromTeacher(message){
    if(!message||typeof message!=='object'||typeof message.type!=='string'||!message.type.startsWith('ia-'))return false;
    const id=typeof message.id==='string'&&message.id.length<=80?message.id:'';
    if(!id)return true;
    if(message.type==='ia-stop'){if(view&&view.id===id)close();return true}
    if(message.type==='ia-start'){
      if(!view||view.id!==id){close();view=build(id,message.name)}
      view.lastAt=Date.now();view.control=message.control===true;paintBanner(view);
      void loadLib().catch(()=>{});
      return true;
    }
    if(!view||view.id!==id)return true;
    view.lastAt=Date.now();
    if(message.type==='ia-control'){view.control=message.on===true;paintBanner(view);return true}
    if(message.type==='ia-data'){
      if(!Core){void loadCore().then(c=>{Core=c;if(c&&view)data(view,message)});return true}
      data(view,message);return true;
    }
    return true;
  }
  window.ClassPointerInteractiveView={fromTeacher,reset:close,active:()=>!!view,control:()=>!!view&&view.control,id:()=>view?view.id:''};
})();
