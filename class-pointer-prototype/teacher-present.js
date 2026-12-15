'use strict';
/* Show to class (teacher's side). The teacher picks ONE boy; that boy's live page (or whiteboard) is then shown, large, on every
   other boy's page with his name on top, until the teacher presses Stop. Only the teacher can start or stop it.
   It reuses the Live Screens stream: the boy's page already sends rrweb events to the teacher (live-mirror-student.js). This page
   does NOT decode them: it forwards each message, untouched, to every other boy on the lesson connection that already exists, so the
   teacher's computer does almost no extra work. Each boy's page replays it with live-mirror-teacher.js, a few times a second.
   Boys cannot ask to be shown (owner, 2026-12-15): the teacher alone picks a boy with 📺 Show on his tile. A present-request from an old,
   cached boy's page is ignored. Nothing is stored. */
(function(){
  if(window.ClassPointerPresent)return;
  const SNAP_GAP_MS=4000,TICK_MS=5000,STOP_REPEAT_MS=60000,BACKED_UP=300000;
  const bridge=()=>window.ClassPointerBridge||null;
  let cur=null;                       // {studentId,name,token,epoch,source,snapAt,needSnap}
  let ended=null;                     // {token,until}: the showing that was just stopped (see sendStop)
  const listeners=new Set();
  let bar=null,timer=0,seq=0;
  const now=()=>Date.now();
  const entries=()=>{const b=bridge();try{return b&&b.presence?Array.from(b.presence().values()):[]}catch{return[]}};
  const open=p=>!!(p&&p.admitted&&p.connection&&p.connection.open);
  const tell=(p,message)=>{try{const b=bridge();if(b&&open(p))b.send(p.connection,message)}catch{}};
  const changed=()=>{render();for(const f of listeners){try{f()}catch{}}};
  const same=(p,id)=>!!id&&p.studentId===id;

  const canPresent=m=>!!(m&&m.presence===true&&m.studentId&&open(m));
  const isPresenter=m=>!!(cur&&m&&m.studentId&&m.studentId===cur.studentId);
  const current=()=>cur?{studentId:cur.studentId,name:cur.name,epoch:cur.epoch}:null;

  // A fresh full picture for everybody: the presenter's page starts recording again from scratch (off, then on), which makes rrweb send
  // a complete snapshot. Boys who just joined, a boy who fell behind, or a presenter who moved to another page all need one.
  function snapshot(force){
    if(!cur)return;
    if(!force&&now()-cur.snapAt<SNAP_GAP_MS){cur.needSnap=true;return}
    cur.snapAt=now();cur.needSnap=false;cur.epoch++;
    for(const p of entries().filter(p=>open(p)&&same(p,cur.studentId))){
      tell(p,{type:'mirror-ctl',level:'off'});tell(p,{type:'mirror-ctl',level:p.mirrorLevel==='full'?'full':'light'});
      p.mirrorSentAt=now();
    }
  }
  const audience=()=>entries().filter(p=>open(p)&&!(cur&&same(p,cur.studentId)));
  // Stop must reach every boy, also one who was reconnecting, or whose slow connection was still bringing the picture, when the teacher
  // pressed it (14 Dec 2026: the showing stayed on a boy's screen). So it is repeated for a minute, and to every boy who joins.
  // The token says WHICH showing ended: a boy's page never closes a newer one, and never opens an ended one from a late message.
  function sendStop(){if(ended)for(const p of entries().filter(open))tell(p,{type:'present-stop',token:ended.token})}
  function announce(){
    if(!cur)return;let fresh=false;
    for(const p of entries().filter(open)){
      const self=same(p,cur.studentId);
      if(p.presentToken===cur.token&&p.presentSeen&&now()-p.presentSeen<TICK_MS-500)continue;   // repeated every few seconds: a boy who reconnects hears it
      if(p.presentToken!==cur.token&&!self)fresh=true;
      p.presentToken=cur.token;p.presentSeen=now();
      tell(p,{type:'present-start',name:cur.name,self,epoch:cur.epoch,token:cur.token});
    }
    if(fresh)snapshot(false);
  }
  // Keep the presenter's page streaming even when Student Screens is not open.
  function keepStreaming(){
    if(!cur)return;
    for(const p of entries().filter(p=>open(p)&&same(p,cur.studentId))){
      if(now()-(p.mirrorSentAt||0)<TICK_MS+1000)continue;   // Student Screens is already asking
      p.mirrorSentAt=now();p.mirrorLevel=p.mirrorLevel==='full'?'full':'light';tell(p,{type:'mirror-ctl',level:p.mirrorLevel});
    }
  }
  function tick(){
    if(ended&&now()>ended.until)ended=null;
    if(!cur&&!ended){clearInterval(timer);timer=0;return}
    if(!cur){sendStop();return}
    announce();keepStreaming();if(cur.needSnap)snapshot(false);
    render();
  }
  const ensureTimer=()=>{if(!timer)timer=setInterval(tick,TICK_MS)};

  function start(m){
    if(!canPresent(m)){try{bridge()?.status?.((m&&m.name||'This boy')+'’s page is not connected to the lesson, so it cannot be shown to the class.')}catch{}return false}
    if(cur&&cur.studentId!==m.studentId)for(const p of audience())tell(p,{type:'present-stop',token:cur.token});
    ended=null;
    cur={studentId:m.studentId,name:String(m.name||'A student').slice(0,60),token:'p'+(++seq)+'-'+now(),epoch:0,source:'',snapAt:0,needSnap:false};
    for(const p of entries())delete p.presentToken;
    announce();   // every other boy is new to this presentation, so this also asks for the fresh full picture (snapshot)
    for(const p of entries())if(same(p,cur.studentId))p.mirrorSentAt=0;
    keepStreaming();ensureTimer();
    try{bridge()?.status?.(cur.name+' is now shown to the whole class. Press Stop showing to end it.')}catch{}
    changed();return true;
  }
  function stop(){
    if(!cur)return;
    const id=cur.studentId;ended={token:cur.token,until:now()+STOP_REPEAT_MS};cur=null;
    for(const p of entries().filter(open)){tell(p,{type:'present-stop',token:ended.token});delete p.presentToken;if(same(p,id)){p.mirrorLevel='off';p.mirrorSentAt=now();tell(p,{type:'mirror-ctl',level:'off'})}}
    ensureTimer();changed();
  }
  // Forward one of the presenter's Live Screens messages to every other boy. mirror-data / mirror-ptr / mirror-menu become
  // present-data / present-ptr / present-menu. The bytes are passed on as they are.
  function relay(member,message){
    if(!cur||!member||!message||!same(member,cur.studentId))return;
    const kind=/^mirror-(data|ptr|menu)$/.exec(String(message.type||''));if(!kind)return;
    if(member.id!==cur.source){
      // He opened another page (a new connection): his new page sends a new full picture, and everybody starts over from it.
      const had=!!cur.source;cur.source=member.id;if(had){cur.epoch++}
    }
    const out={...message,type:'present-'+kind[1],epoch:cur.epoch};
    for(const p of audience()){
      const channel=p.connection&&p.connection.dataChannel;
      if(channel&&channel.bufferedAmount>BACKED_UP){cur.needSnap=true;p.presentBehind=true;continue}   // never send a gap: he gets a fresh picture instead
      tell(p,out);
    }
    if(cur.needSnap&&now()-cur.snapAt>=SNAP_GAP_MS)snapshot(false);
  }
  function fromStudent(member,message){
    if(!member||!message||!member.studentId)return;
    if(message.type==='present-need'){
      if(cur&&cur.studentId!==member.studentId)snapshot(false);   // a boy's page has no picture yet: everybody gets a fresh one (at most every few seconds)
    }
    // Anything else from a boy (an old page's present-request / present-cancel included) is ignored: only the teacher decides.
  }
  // A boy who just connected (or reconnected) while somebody is presenting.
  function joined(){if(cur)announce();else sendStop()}

  // ---- The bar at the top of Student Screens: who is being shown, with Stop ----
  function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
  function btn(text,title,onclick,cls){const b=el('button',cls||'present-btn',text);b.type='button';b.title=title;b.setAttribute('aria-label',title);b.addEventListener('click',event=>{event.stopPropagation();onclick()});return b}
  function getBar(){
    if(!bar){bar=el('div','present-bar');bar.hidden=true;bar.setAttribute('role','status');bar.setAttribute('aria-live','polite')}
    return bar;
  }
  function render(){
    if(!bar)return;
    bar.replaceChildren();
    const rows=[];
    if(cur){
      const row=el('div','present-row on');
      row.append(el('span','present-text','📺 '+cur.name+' is showing the class'),btn('⏹ Stop showing','Stop showing '+cur.name+' to the class',stop,'present-btn stop'));
      rows.push(row);
    }
    bar.append(...rows);bar.hidden=!rows.length;
  }

  window.ClassPointerPresent={bar:getBar,render,start,stop,relay,fromStudent,joined,canPresent,isPresenter,current,onChange:f=>{listeners.add(f);return()=>listeners.delete(f)},
    _state:()=>({cur:current()})};
  if(typeof window.addEventListener==='function')window.addEventListener('pagehide',()=>{try{stop()}catch{}});
})();
