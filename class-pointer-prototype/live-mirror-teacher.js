'use strict';
/* Live Screens, teacher's side. Each boy's page streams its changes (rrweb events, not video) over the existing lesson
   connection; this file replays them inside his tile. Small tiles apply what arrived a few times a second; the tile the
   teacher opened large applies it about 20 times a second. Nothing is stored. */
(function(){
  if(window.ClassPointerLiveMirror)return;
  const here=document.currentScript?.src||'';
  const GAP_MS={light:350,full:45},MAX_PENDING=6000,MAX_MESSAGE=6000000,MAX_EVENTS=3000;
  const sessions=new Map(); // student id -> session
  let libPromise=null;

  function loadLib(){
    if(window.rrweb&&window.rrweb.Replayer)return Promise.resolve();
    if(libPromise)return libPromise;
    libPromise=new Promise((resolve,reject)=>{
      const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('vendor/rrweb.min.css',here).href;document.head.appendChild(link);
      const s=document.createElement('script');s.src=new URL('vendor/rrweb.umd.min.js',here).href;s.onload=resolve;s.onerror=()=>{libPromise=null;reject(new Error('rrweb'))};document.head.appendChild(s);
    });
    return libPromise;
  }
  function keyOf(m){return String(m.studentId||m.id)}
  function sessionOf(m,create){
    const key=keyOf(m);let s=sessions.get(key);
    if(!s&&create){s={key,connId:'',pending:[],replayer:null,root:null,host:null,big:false,timer:0,lastAt:0,shown:false,w:0,h:0,ro:null};sessions.set(key,s)}
    return s;
  }
  async function unpack(message){
    if(message.c===1&&message.d){
      const bytes=message.d instanceof Uint8Array?message.d:new Uint8Array(message.d);
      if(bytes.length>MAX_MESSAGE||typeof DecompressionStream!=='function')return null;
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const text=await new Response(stream).text();
      if(text.length>MAX_MESSAGE*8)return null;
      return JSON.parse(text);
    }
    if(typeof message.d==='string'&&message.d.length<=MAX_MESSAGE)return JSON.parse(message.d);
    return null;
  }
  // Only plain rrweb event objects are accepted (a boy's computer is never trusted to send anything else).
  function clean(list){
    if(!Array.isArray(list)||list.length>MAX_EVENTS)return [];
    return list.filter(e=>e&&typeof e==='object'&&Number.isInteger(e.type)&&e.type>=0&&e.type<=6&&Number.isFinite(e.timestamp));
  }
  function fromStudent(m,message){
    if(!message||message.type!=='mirror-data'||!m)return;
    const s=sessionOf(m,true);s.stat=s.stat||{msgs:0,events:0,added:0,rebuilds:0,err:''};s.stat.msgs++;
    if(s.connId!==m.id){s.connId=m.id;reset(s)}
    // Messages are unpacked one after the other, so events can never be applied out of order.
    s.chain=(s.chain||Promise.resolve()).then(async()=>{
      let events;
      try{events=clean(await unpack(message))}catch{return}
      if(!events.length||sessions.get(s.key)!==s||s.connId!==m.id)return;
      s.stat.events+=events.length;s.pending.push(...events);
      if(s.pending.length>MAX_PENDING){
        // Too far behind (tile hidden for a long time): keep only from the newest full picture.
        const at=lastFull(s.pending);s.pending=at>=0?s.pending.slice(at):[];
      }
      schedule(s);
    });
  }
  function lastFull(list){
    for(let i=list.length-1;i>=0;i--)if(list[i].type===2)return i>0&&list[i-1].type===4?i-1:i;
    return -1;
  }
  function reset(s){
    if(s.root){s.root.remove()}
    s.root=null;s.replayer=null;s.pending=[];s.shown=false;
  }
  function schedule(s){
    if(s.timer)return;
    s.timer=setTimeout(()=>{s.timer=0;flush(s)},GAP_MS[s.big?'full':'light']);
  }
  function flush(s){
    if(!s.pending.length||!s.host||document.hidden)return;
    if(!window.rrweb||!window.rrweb.Replayer){loadLib().then(()=>flush(s)).catch(()=>{});return}
    const list=s.pending;s.pending=[];
    const at=lastFull(list);
    try{
      if(at>=0){rebuild(s,list.slice(at))}   // a fresh full picture: start the replay over from it (also drops old history)
      else if(s.replayer){{const now=Math.max(Date.now(),s.lastStamp||0);s.lastStamp=now;for(const e of list){e.timestamp=now;s.replayer.addEvent(e);s.stat.added++}}}
      else s.pending=list.slice(-MAX_PENDING);  // no full picture yet
    }catch(err){s.stat.err=String(err&&err.message||err);reset(s)}
  }
  function rebuild(s,events){s.stat.rebuilds++;
    const root=document.createElement('div');root.className='lm-root';
    root.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;background:#fff;visibility:hidden';
    s.host.appendChild(root);
    const replayer=new window.rrweb.Replayer([],{root,liveMode:true,mouseTail:false,showWarning:false,UNSAFE_replayCanvas:true,triggerFocus:false,speed:1});
    // Every event is re-stamped with this computer's own clock when it arrives, so the replayer plays it right away and a
    // clock difference between the two computers can never delay anything.
    const base=Date.now();replayer.startLive(base);
    replayer.on('resize',size=>{if(s.replayer===replayer&&size&&size.width&&size.height){s.w=size.width;s.h=size.height;fit(s)}});
    for(const e of events){e.timestamp=base;replayer.addEvent(e)}
    const old=s.root;
    s.root=root;s.replayer=replayer;
    // Show the new picture, then remove the old one, so the tile never flashes empty.
    setTimeout(()=>{if(s.root===root){root.style.visibility='visible';s.shown=true;fit(s);if(old)old.remove();document.dispatchEvent(new Event('classpointer:mirror-ready'))}else root.remove()},120);
  }
  function fit(s){
    if(!s.replayer||!s.host||!s.w||!s.h)return;
    const hw=s.host.clientWidth,hh=s.host.clientHeight;if(!hw||!hh)return;
    const scale=Math.min(hw/s.w,hh/s.h),wrapper=s.replayer.wrapper;if(!wrapper)return;
    wrapper.style.transformOrigin='top left';
    wrapper.style.transform='translate('+Math.round((hw-s.w*scale)/2)+'px,'+Math.round((hh-s.h*scale)/2)+'px) scale('+scale+')';
  }
  // Put this boy's mirror inside `host` (a tile, or the large view). big=true: smooth.
  function attach(m,host,big){
    const s=sessionOf(m,true);
    const moved=s.host!==host;
    s.big=!!big;
    if(moved){
      s.host=host;
      if(s.ro){s.ro.disconnect();s.ro=null}
      if(typeof ResizeObserver==='function'){s.ro=new ResizeObserver(()=>fit(s));s.ro.observe(host)}
      if(s.root){host.appendChild(s.root);fit(s)}
    }
    if(s.pending.length)schedule(s);
    return s.shown;
  }
  function detach(m,host){
    const s=sessionOf(m,false);if(!s||(host&&s.host!==host))return;
    if(s.ro){s.ro.disconnect();s.ro=null}
    s.host=null;
  }
  function ready(m){const s=sessionOf(m,false);return !!(s&&s.shown)}
  function forget(m){const s=sessionOf(m,false);if(!s)return;detach(m);reset(s);clearTimeout(s.timer);sessions.delete(s.key)}
  function forgetAll(){for(const s of Array.from(sessions.values())){if(s.ro)s.ro.disconnect();reset(s);clearTimeout(s.timer)}sessions.clear()}
  // Start loading the library as soon as Live Screens is about to be used.
  function preload(){return loadLib().catch(()=>{})}
  window.ClassPointerLiveMirror={fromStudent,attach,detach,ready,forget,forgetAll,preload,count:()=>sessions.size,stats:()=>Array.from(sessions.values()).map(x=>({key:x.key,hasHost:!!x.host,pending:x.pending.length,hidden:document.hidden,...(x.stat||{})}))};
})();
