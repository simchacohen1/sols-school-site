'use strict';
/* Live Screens, teacher's side. Each boy's page streams its changes (rrweb events, not video) over the existing lesson
   connection; this file replays them inside his tile. Small tiles apply what arrived a few times a second; the tile the
   teacher opened large applies it about 20 times a second. Nothing is stored. */
(function(){
  if(window.ClassPointerLiveMirror)return;
  const here=document.currentScript?.src||'';
  const GAP_MS={light:350,full:45},MAX_PENDING=6000,MAX_MESSAGE=6000000,MAX_EVENTS=5000;   // more than a boy's page ever sends at once (MAX_BUFFER there), or a whole batch would be thrown away
  const sessions=new Map(); // student id -> session
  let libPromise=null;

  function loadLib(){
    if(window.rrweb&&window.rrweb.Replayer)return Promise.resolve();
    if(libPromise)return libPromise;
    libPromise=new Promise((resolve,reject)=>{
      const css=document.createElement('style');css.textContent='.lm-root .replayer-mouse,.lm-root .replayer-mouse-tail{display:none!important}';document.head.appendChild(css);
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
  // A Class Activity runs in a sandboxed frame, and the recorded frame element still says so. A replay frame with that sandbox
  // (no same-origin) cannot be filled in, so the tile would show an empty box. In the replay the frame holds only a static copy of
  // the boy's page (no scripts run in a replay), so it is given the one permission a replay needs and nothing else.
  function openFrames(node,depth){
    if(!node||typeof node!=='object'||depth>400)return;
    if(Array.isArray(node)){for(const x of node)openFrames(x,depth+1);return}
    if(node.tagName==='iframe'&&node.attributes&&typeof node.attributes==='object'&&node.attributes.sandbox!==undefined)node.attributes.sandbox='allow-same-origin';
    if(Array.isArray(node.childNodes))for(const c of node.childNodes)openFrames(c,depth+1);
    if(node.node)openFrames(node.node,depth+1);
    if(node.data&&typeof node.data==='object'){openFrames(node.data.node,depth+1);if(Array.isArray(node.data.adds))for(const a of node.data.adds)openFrames(a&&a.node,depth+1)}
  }
  // A replay is always SILENT. When a boy plays a recording on his own screen, rrweb would play the same file here too, so his voice
  // came out of the teacher's computer with nobody pressing Play. The picture is unchanged; every sound in it is muted.
  function silence(node,depth){
    if(!node||typeof node!=='object'||depth>400)return;
    if(Array.isArray(node)){for(const x of node)silence(x,depth+1);return}
    const tag=String(node.tagName||'').toLowerCase();
    if((tag==='audio'||tag==='video')&&node.attributes&&typeof node.attributes==='object')node.attributes.rr_mediaMuted=true;
    if(Array.isArray(node.childNodes))for(const c of node.childNodes)silence(c,depth+1);
  }
  function silenceEvent(e){
    const d=e.data;if(!d||typeof d!=='object')return;
    if(e.type===2){silence(d.node,0);return}
    if(d.source===7)d.muted=true;                                              // he pressed play / pause / changed the volume
    if(Array.isArray(d.adds))for(const a of d.adds)silence(a&&a.node,0);
    if(Array.isArray(d.attributes))for(const a of d.attributes)if(a&&a.attributes&&typeof a.attributes==='object'&&'rr_mediaMuted' in a.attributes)a.attributes.rr_mediaMuted=true;
  }
  function clean(list){
    if(!Array.isArray(list)||list.length>MAX_EVENTS)return [];
    const out=list.filter(e=>e&&typeof e==='object'&&Number.isInteger(e.type)&&e.type>=0&&e.type<=6&&Number.isFinite(e.timestamp));
    for(const e of out)if(e.type===2||e.type===3){openFrames(e,0);silenceEvent(e)}
    return out;
  }
  // ---- The boy's pointer and his open dropdown / date / color picker, drawn over his replay ----
  // Positions arrive as fractions of HIS browser window and are drawn at the same fraction of the replayed window
  // (s.w x s.h, scaled and centred exactly like the picture), so they line up at any tile size, after scrolling, and under any banner.
  const MENU_ROWS=12,MENU_STALE_MS=60000;
  const num=(v,lo,hi)=>Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):0;
  function layerOf(s){
    if(!s.host)return null;
    if(!s.layer){
      const l=document.createElement('div');l.className='lm-layer';l.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;z-index:3';
      l.setAttribute('data-overlap-ok','pointer and open dropdown drawn over the boy\'s mirrored page');
      const dot=document.createElement('div');dot.className='lm-ptr';dot.style.cssText='position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:2px solid #fff;background:#e11d48cc;box-shadow:0 0 0 1px #0006;display:none';
      const menu=document.createElement('div');menu.className='lm-menu';menu.style.cssText='position:absolute;display:none;background:#fff;color:#111;border:1px solid #767676;box-shadow:0 2px 8px #0005;font-family:system-ui,sans-serif;overflow:hidden;box-sizing:border-box';
      l.appendChild(menu);l.appendChild(dot);s.layer=l;s.dot=dot;s.menu=menu;
    }
    if((s.layer.parentNode||s.layer.parent)!==s.host)s.host.appendChild(s.layer);
    return s.layer;
  }
  // Where the replayed window sits inside the tile (same maths as fit()).
  function frameOf(s){
    if(!s.host||!s.w||!s.h)return null;
    const hw=s.host.clientWidth,hh=s.host.clientHeight;if(!hw||!hh)return null;
    const scale=Math.min(hw/s.w,hh/s.h);
    return{scale,ox:Math.round((hw-s.w*scale)/2),oy:Math.round((hh-s.h*scale)/2),w:s.w*scale,h:s.h*scale};
  }
  function drawOverlay(s){
    if(!s.layer)return;
    const f=frameOf(s);
    if(!f||!s.shown){s.dot.style.display='none';s.menu.style.display='none';return}
    const p=s.ptr;
    if(p&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1){
      s.dot.style.display='block';s.dot.style.left=(f.ox+p.x*f.w)+'px';s.dot.style.top=(f.oy+p.y*f.h)+'px';
      const k=Math.max(.6,Math.min(1.4,f.scale+.35));s.dot.style.transform='scale('+(p.down?k*1.5:k)+')';
    }else s.dot.style.display='none';
    const m=s.menuState;
    if(!m||!m.open||Date.now()-m.at>MENU_STALE_MS){s.menu.style.display='none';return}
    const x=f.ox+m.x*f.w,y=f.oy+m.y*f.h,w=Math.max(m.w*f.w,40*f.scale),h=m.h*f.h,fs=Math.max(7,14*f.scale),row=Math.max(9,fs*1.5);
    const menu=s.menu,sel=m.kind==='select',rh=sel?row:row*1.4;
    menu.replaceChildren();menu.style.fontSize=fs+'px';
    let rows;
    if(sel){
      const n=m.options.length,hi=m.hi,start=Math.max(0,Math.min(n-MENU_ROWS,hi-Math.floor(MENU_ROWS/2))),end=Math.min(n,start+MENU_ROWS);
      rows=[];for(let i=start;i<end;i++)rows.push({text:m.options[i].t,hi:i===hi,dis:!!m.options[i].d});
    }else{
      const label=m.ptype==='color'?m.value:(m.ptype==='date'?'📅 ':m.ptype==='time'?'🕒 ':'')+(m.value||'—');
      rows=[{text:label,swatch:m.ptype==='color'?m.value:''}];
    }
    for(const r of rows){
      const d=document.createElement('div');d.textContent=r.text||' ';
      d.style.cssText='height:'+rh+'px;line-height:'+rh+'px;padding:0 '+Math.round(6*f.scale+2)+'px;white-space:nowrap;'+(r.hi?'background:#1a73e8;color:#fff;':'')+(r.dis?'color:#9a9a9a;':'');
      if(r.swatch)d.style.borderLeft=Math.round(10*f.scale+4)+'px solid '+(/^#[0-9a-f]{3,8}$/i.test(r.swatch)?r.swatch:'#000');
      menu.appendChild(d);
    }
    // Under the field; above it when there is no room below (like the real popup).
    const total=rows.length*rh,hostH=s.host.clientHeight;let top=y+h;if(top+total>hostH&&y-total>=0)top=y-total;
    menu.style.left=Math.round(x)+'px';menu.style.top=Math.round(top)+'px';// At least as wide as the field, and as wide as its longest option (up to the edge of the tile): no option is cut short.
    menu.style.minWidth=Math.round(w)+'px';menu.style.width='max-content';menu.style.maxWidth=Math.max(Math.round(w),Math.floor(s.host.clientWidth-x))+'px';menu.style.display='block';
  }
  function cleanMenu(m){
    const out={kind:m.kind==='select'?'select':m.kind==='picker'?'picker':'',open:m.open===true,at:Date.now(),x:num(m.x,-1,2),y:num(m.y,-1,2),w:num(m.w,0,2),h:num(m.h,0,2)};
    if(!out.kind)return null;
    if(out.kind==='select'){
      if(!Array.isArray(m.options)||m.options.length>200)return null;
      out.options=m.options.map(o=>({t:String(o&&o.t||'').slice(0,80),d:o&&o.d?1:0}));
      if(!out.options.length)return null;
      out.hi=Math.max(0,Math.min(out.options.length-1,Number.isInteger(m.hi)?m.hi:0));
    }else{out.ptype=String(m.ptype||'').slice(0,20);out.value=String(m.value||'').slice(0,40)}
    return out;
  }
  // A boy with two sols.tools tabs: only the tab his tile follows is asked to stream, so only its messages are used. A late message
  // from his other tab would otherwise flip this session back and forth and throw away the picture (a blank tile that never fills).
  function setRep(m){sessionOf(m,true).rep=m}
  // (only while that tab's connection is still open: a tab that reconnected has a new id and must be heard at once)
  const foreign=(s,m)=>!!s.rep&&s.rep.id!==m.id&&!!s.rep.connection&&s.rep.connection.open===true;
  function overlayFromStudent(m,message){
    const s=sessionOf(m,true);if(foreign(s,m))return;
    if(s.connId!==m.id){s.connId=m.id;s.pending=[];s.awaitFull=true;s.ptr=null;s.menuState=null}
    if(message.type==='mirror-ptr'){
      const down=message.d===1?true:message.d===2?false:!!(s.ptr&&s.ptr.down);
      s.ptr={x:num(message.x,-1,2),y:num(message.y,-1,2),down};
    }else s.menuState=cleanMenu(message);
    layerOf(s);drawOverlay(s);
  }
  // How many ms behind this boy's picture is, or 0 when that is not known (nothing came lately). His clock and this one differ, so the fastest
  // message so far counts as "no delay"; what is slower than that, plus the time a change waited on his computer, is how late it is.
  const LAG_FRESH_MS=6000;
  function noteLag(s,m,message){
    if(!Number.isFinite(message.t))return;
    const now=Date.now(),off=now-message.t,q=num(message.q,0,120000);
    if(s.lagId!==m.id){s.lagId=m.id;s.minOff=off}
    s.minOff=Math.min(s.minOff,off);
    s.lag=Math.min(120000,Math.max(off-s.minOff,num(m.rtt,0,60000)/2)+q);s.lagAt=now;
  }
  function lagMs(m){const s=sessionOf(m,false);return s&&s.lagAt&&s.lagId===m.id&&Date.now()-s.lagAt<LAG_FRESH_MS+s.lag?s.lag:0}
  // A big picture comes in small parts (see sendInParts in live-mirror-student.js). Gives the whole message back when its last part is here,
  // otherwise null. m.mirrorIn = how far it is, so his tile can say that his new screen is on the way.
  const MAX_PARTS=1200,MAX_PART=16000;
  function join(m,p){
    const len=p&&p.d?(typeof p.d==='string'?p.d.length:p.d.byteLength):0;   // (bytes arrive as an ArrayBuffer, which has no length)
    if(!m||!Number.isInteger(p.i)||!Number.isInteger(p.n)||p.n<1||p.n>MAX_PARTS||!len||len>MAX_PART||!(typeof p.d==='string'||p.d.byteLength>0))return null;
    let x=m.mirrorIn;const now=Date.now();
    if(p.i===0)x=m.mirrorIn={id:p.id,n:p.n,got:0,since:now,at:now,list:[]};
    if(!x||x.id!==p.id||x.n!==p.n||p.i!==x.got){m.mirrorIn=null;return null}
    x.list.push(typeof p.d==='string'?p.d:new Uint8Array(p.d));x.got++;x.at=now;
    if(x.got<x.n)return null;
    m.mirrorIn=null;
    let d;
    if(p.c===1){d=new Uint8Array(x.list.reduce((a,y)=>a+y.length,0));let at=0;for(const y of x.list){d.set(y,at);at+=y.length}}else d=x.list.join('');
    return{type:'mirror-data',c:p.c===1?1:0,d,t:p.t,q:p.q};
  }
  // His replay broke: ask his page for a whole picture now, instead of an empty tile until the next one is due (45 seconds to 3 minutes).
  // A page whose picture breaks every time is asked at most 3 times.
  function wantsFresh(m){
    const s=sessionOf(m,false);if(!s||!s.broken||s.asks>=3||Date.now()-(s.askedAt||0)<10000)return false;
    s.broken=false;s.asks=(s.asks||0)+1;s.askedAt=Date.now();return true;
  }
  function fromStudent(m,message){
    if(message&&(message.type==='mirror-ptr'||message.type==='mirror-menu')&&m){overlayFromStudent(m,message);return}
    if(!message||message.type!=='mirror-data'||!m)return;
    const s=sessionOf(m,true);if(foreign(s,m))return;s.stat=s.stat||{msgs:0,events:0,added:0,rebuilds:0,err:''};s.stat.msgs++;noteLag(s,m,message);
    // A boy's page reconnected or moved to another page: keep his last picture on screen until his new page sends a fresh
    // full picture (the tile must never go blank or vanish for a blip). Anything older than that picture is thrown away.
    if(s.connId!==m.id){s.connId=m.id;s.pending=[];s.awaitFull=true;s.pics=null}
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
      if(s.awaitFull&&lastFull(s.pending)>=0){clearTimeout(s.timer);s.timer=0;flush(s)}   // his new page: draw it now
      else schedule(s);
    });
  }
  // ---- Canvas pictures sent by the boy's page (see picsOnce in live-mirror-student.js): painted behind the replayed canvases (same order). ----
  function onCustom(s,ev){
    const d=ev&&ev.data;if(!d||d.tag!=='b3-canvas'||!d.payload||!Array.isArray(d.payload.pics))return;
    const fr=d.payload.fr===1?1:0;s.pics=s.pics||{0:{},1:{}};
    for(const p of d.payload.pics.slice(0,12)){
      if(!p||!Number.isInteger(p.i)||p.i<0||p.i>50||typeof p.u!=='string'||p.u.length>400000||!(p.u.startsWith('data:image/webp;base64,')||p.u.startsWith('data:image/png;base64,')))continue;
      s.pics[fr][p.i]=p.u;
    }
    applyPics(s);
  }
  function canvasesOf(s,fr){
    const doc=s.replayer&&s.replayer.iframe&&s.replayer.iframe.contentDocument;if(!doc)return [];
    if(fr===0)return Array.from(doc.querySelectorAll('canvas'));
    const out=[];
    for(const f of Array.from(doc.querySelectorAll('iframe')))try{const d=f.contentDocument;if(d)out.push(...Array.from(d.querySelectorAll('canvas')))}catch{}
    return out;
  }
  // In the replay of an activity no scripts may run, and a browser then lays a <canvas> out as if it were empty text: 0 wide, so the game's
  // picture had no room and the tile was white. This gives such a canvas its own size back. The rule is as weak as a rule can be
  // (:where), so any size the activity itself sets still wins.
  function roomFor(c){
    const doc=c.ownerDocument,w=c.width,h=c.height;if(!doc||!doc.head||!(w>0&&h>0))return;
    const size=w+'x'+h;if(c.__b3size===size)return;c.__b3size=size;c.setAttribute('data-b3-canvas',size);
    const style=doc.createElement('style');style.textContent=':where(canvas[data-b3-canvas="'+size+'"]){display:inline-block;width:'+w+'px;height:auto;aspect-ratio:'+w+'/'+h+'}';
    doc.head.insertBefore(style,doc.head.firstChild);
  }
  function applyPics(s){
    if(!s.pics)return;
    try{
      for(const fr of [0,1]){
        const list=canvasesOf(s,fr),pics=s.pics[fr];
        for(const i of Object.keys(pics)){
          const c=list[Number(i)];if(!c||!c.style)continue;
          if(fr===1)roomFor(c);
          if(c.__b3pic===pics[i]&&c.style.backgroundImage)continue;
          c.__b3pic=pics[i];c.style.backgroundImage='url("'+pics[i]+'")';c.style.backgroundSize='100% 100%';c.style.backgroundRepeat='no-repeat';
        }
      }
    }catch{}
  }
  function lastFull(list){
    for(let i=list.length-1;i>=0;i--)if(list[i].type===2)return i>0&&list[i-1].type===4?i-1:i;
    return -1;
  }
  function reset(s){
    if(s.root){s.root.remove()}
    for(const x of s.old||[])x.remove();s.old=[];
    s.root=null;s.replayer=null;s.log=null;s.pending=[];s.shown=false;s.awaitFull=false;
    if(s.layer){s.layer.remove();s.layer=null;s.dot=null;s.menu=null}s.ptr=null;s.menuState=null;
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
    if(s.awaitFull){
      // New connection: events that belong to the old page's picture are useless; wait for the new page's full picture.
      if(at<0){s.pending=list.length&&list[list.length-1].type===4?list.slice(-1):[];return}
      s.awaitFull=false;
    }
    try{
      if(at>=0){rebuild(s,list.slice(at))}   // a fresh full picture: start the replay over from it (also drops old history)
      else if(s.replayer){{const now=Math.max(Date.now(),s.lastStamp||0);s.lastStamp=now;for(const e of list){e.timestamp=now;s.replayer.addEvent(e);s.log.push(e);s.stat.added++}applyPics(s)}}
      else s.pending=list.slice(-MAX_PENDING);  // no full picture yet
    }catch(err){s.stat.err=String(err&&err.message||err);reset(s);s.broken=true}
  }
  function rebuild(s,events,picId){s.stat.rebuilds++;
    const root=document.createElement('div');root.className='lm-root';
    root.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;background:#fff;visibility:hidden';
    s.host.appendChild(root);
    const replayer=new window.rrweb.Replayer([],{root,liveMode:true,insertStyleRules:['.ftt-mirror-hide{display:none!important}'],mouseTail:false,showWarning:false,UNSAFE_replayCanvas:true,triggerFocus:false,speed:1});
    // Every event is re-stamped with this computer's own clock when it arrives, so the replayer plays it right away and a
    // clock difference between the two computers can never delay anything.
    const base=Date.now();replayer.startLive(base);
    replayer.on('custom-event',ev=>{if(s.replayer===replayer)onCustom(s,ev)});
    replayer.on('resize',size=>{if(s.replayer===replayer&&size&&size.width&&size.height){s.w=size.width;s.h=size.height;fit(s)}});
    for(const e of events){e.timestamp=base;replayer.addEvent(e)}
    // Two redraws can come within the 120 ms below (opened large, then his fresh picture): every earlier picture is remembered, so none stays behind.
    if(s.root)(s.old=s.old||[]).push(s.root);
    s.root=root;s.replayer=replayer;s.log=events;s.picId=picId||s.connId;   // which of his pages (connections) this picture came from
    // Show the new picture, then remove the old one, so the tile never flashes empty.
    setTimeout(()=>{if(s.root===root){root.style.visibility='visible';s.shown=true;fit(s);applyPics(s);for(const x of s.old||[])x.remove();s.old=[];document.dispatchEvent(new Event('classpointer:mirror-ready'))}else root.remove()},120);
  }
  function fit(s){
    if(!s.replayer||!s.host||!s.w||!s.h)return;
    const hw=s.host.clientWidth,hh=s.host.clientHeight;if(!hw||!hh)return;
    const scale=Math.min(hw/s.w,hh/s.h),wrapper=s.replayer.wrapper;if(!wrapper)return;
    wrapper.style.transformOrigin='top left';
    wrapper.style.transform='translate('+Math.round((hw-s.w*scale)/2)+'px,'+Math.round((hh-s.h*scale)/2)+'px) scale('+scale+')';
    drawOverlay(s);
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
      if(s.root&&(s.root.parentNode||s.root.parent)!==host){
        // A browser empties a frame that moves to another place on the page. Opening a tile large (or going back) therefore draws his
        // last picture again from what already came; before, a boy whose page sent nothing new showed a blank page.
        host.appendChild(s.root);fit(s);
        if(s.log&&window.rrweb&&window.rrweb.Replayer)try{rebuild(s,s.log,s.picId)}catch(err){s.stat.err=String(err&&err.message||err);reset(s)}
      }
      if(s.layer)host.appendChild(s.layer);
    }
    if(s.pending.length)schedule(s);
    return s.shown;
  }
  function detach(m,host){
    const s=sessionOf(m,false);if(!s||(host&&s.host!==host))return;
    if(s.ro){s.ro.disconnect();s.ro=null}
    s.host=null;
  }
  // The connection (one page in one tab) the picture on show came from, or '' when there is none. Student Screens compares it with the
  // tab the boy is looking at: when they differ, the picture is old and the tile says so.
  function pictureFrom(m){const s=sessionOf(m,false);return s&&s.shown?s.picId||'':''}
  function ready(m){const s=sessionOf(m,false);return !!(s&&s.shown)}
  function forget(m){const s=sessionOf(m,false);if(!s)return;detach(m);reset(s);clearTimeout(s.timer);sessions.delete(s.key)}
  function forgetAll(){for(const s of Array.from(sessions.values())){if(s.ro)s.ro.disconnect();reset(s);clearTimeout(s.timer)}sessions.clear()}
  // Start loading the library as soon as Live Screens is about to be used.
  function preload(){return loadLib().catch(()=>{})}
  window.ClassPointerLiveMirror={fromStudent,join,wantsFresh,setRep,attach,detach,ready,pictureFrom,lagMs,forget,forgetAll,preload,count:()=>sessions.size,stats:()=>Array.from(sessions.values()).map(x=>({key:x.key,hasHost:!!x.host,pending:x.pending.length,hidden:document.hidden,...(x.stat||{})}))};
})();
