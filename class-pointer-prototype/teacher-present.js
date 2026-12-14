'use strict';
/* Show to class (teacher's side). The teacher picks ONE boy; that boy's live page (or whiteboard) is then shown, large, on every
   other boy's page with his name on top, until the teacher presses Stop. Only the teacher can start or stop it.
   It reuses the Live Screens stream: the boy's page already sends rrweb events to the teacher (live-mirror-student.js). This page
   does NOT decode them: it forwards each message, untouched, to every other boy on the lesson connection that already exists, so the
   teacher's computer does almost no extra work. Each boy's page replays it with live-mirror-teacher.js, a few times a second.
   Boys can ask ("I want to show"); the teacher approves or declines in the bar at the top of Student Screens. Nothing is stored. */
(function(){
  if(window.ClassPointerPresent)return;
  const SNAP_GAP_MS=4000,TICK_MS=5000,BACKED_UP=1000000,MAX_REQUESTS=40;
  const bridge=()=>window.ClassPointerBridge||null;
  let cur=null;                       // {studentId,name,token,epoch,source,snapAt,needSnap}
  const requests=new Map();           // studentId -> {name,at}
  const listeners=new Set();
  let bar=null,timer=0,seq=0;
  const now=()=>Date.now();
  const entries=()=>{const b=bridge();try{return b&&b.presence?Array.from(b.presence().values()):[]}catch{return[]}};
  const open=p=>!!(p&&p.admitted&&p.connection&&p.connection.open);
  const tell=(p,message)=>{try{const b=bridge();if(b&&open(p))b.send(p.connection,message)}catch{}};
  const changed=()=>{render();for(const f of listeners){try{f()}catch{}}};
  const same=(p,id)=>!!id&&p.studentId===id;

  // The tab of this boy that stands for him (the one he is looking at, as Student Screens does).
  function repOf(studentId){
    return entries().filter(p=>open(p)&&same(p,studentId)&&p.activity!=='Screen sharing window')
      .sort((a,b)=>(b.lookAt||0)-(a.lookAt||0)||(b.connectedAt||0)-(a.connectedAt||0))[0]||null;
  }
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
  function announce(){
    if(!cur)return;let fresh=false;
    for(const p of entries().filter(open)){
      const self=same(p,cur.studentId);
      if(p.presentToken===cur.token&&p.presentSeen&&now()-p.presentSeen<TICK_MS-500)continue;   // repeated every few seconds: a boy who reconnects hears it
      if(p.presentToken!==cur.token&&!self)fresh=true;
      p.presentToken=cur.token;p.presentSeen=now();
      tell(p,{type:'present-start',name:cur.name,self,epoch:cur.epoch});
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
    if(!cur&&!requests.size){clearInterval(timer);timer=0;return}
    for(const [id] of requests)if(!repOf(id))requests.delete(id);   // a boy who left is no longer asking
    if(cur){announce();keepStreaming();if(cur.needSnap)snapshot(false)}
    if(requests.size||cur)render();
  }
  const ensureTimer=()=>{if(!timer)timer=setInterval(tick,TICK_MS)};

  function start(m){
    if(!canPresent(m)){try{bridge()?.status?.((m&&m.name||'This boy')+'’s page is not connected to the lesson, so it cannot be shown to the class.')}catch{}return false}
    if(cur&&cur.studentId!==m.studentId)for(const p of audience())tell(p,{type:'present-stop'});
    // Class Pointer closed for the boys: nobody would see him; ask the teacher to open it (class-pointer-open-check.js).
    void window.ClassPointerOpenCheck?.check?.('show');
    requests.delete(m.studentId);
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
    const id=cur.studentId;cur=null;
    for(const p of entries().filter(open)){tell(p,{type:'present-stop'});delete p.presentToken;if(same(p,id)){p.mirrorLevel='off';p.mirrorSentAt=now();tell(p,{type:'mirror-ctl',level:'off'})}}
    changed();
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
    if(message.type==='present-request'){
      if(cur&&cur.studentId===member.studentId)return;
      if(requests.size>=MAX_REQUESTS&&!requests.has(member.studentId))return;
      const fresh=!requests.has(member.studentId);
      requests.set(member.studentId,{name:String(member.name||'A student').slice(0,60),at:now()});
      ensureTimer();changed();
      if(fresh){try{bridge()?.status?.(member.name+' wants to show the class. Approve or decline in Student Screens.')}catch{}}
    }else if(message.type==='present-need'){
      if(cur&&cur.studentId!==member.studentId)snapshot(false);   // a boy's page has no picture yet: everybody gets a fresh one (at most every few seconds)
    }else if(message.type==='present-cancel'){
      if(requests.delete(member.studentId))changed();
    }
  }
  function approve(studentId){const m=repOf(studentId);if(!m){requests.delete(studentId);changed();return false}return start(m)}
  function decline(studentId){
    requests.delete(studentId);
    for(const p of entries().filter(p=>open(p)&&same(p,studentId)))tell(p,{type:'present-declined'});
    changed();
  }
  // A boy who just connected (or reconnected) while somebody is presenting.
  function joined(){if(cur)announce()}

  // ---- The bar at the top of Student Screens: who is being shown, and who is asking ----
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
    const list=Array.from(requests.entries());
    for(const [id,r] of list.slice(0,3)){
      const row=el('div','present-row ask');
      row.append(el('span','present-text','✋ '+r.name+' wants to show the class'),btn('✅ Approve','Show '+r.name+' to the class'+(cur?' instead of '+cur.name:''),()=>approve(id),'present-btn go'),btn('✖ Not now','Decline '+r.name+'’s request',()=>decline(id)));
      rows.push(row);
    }
    if(list.length>3)rows.push(el('div','present-row more','+ '+(list.length-3)+' more boys want to show'));
    bar.append(...rows);bar.hidden=!rows.length;
  }

  window.ClassPointerPresent={bar:getBar,render,start,stop,approve,decline,relay,fromStudent,joined,canPresent,isPresenter,current,requestOf:id=>requests.has(id),onChange:f=>{listeners.add(f);return()=>listeners.delete(f)},
    pending:()=>requests.size,_state:()=>({cur:current(),requests:Array.from(requests.keys())})};
  if(typeof window.addEventListener==='function')window.addEventListener('pagehide',()=>{try{stop()}catch{}});
})();
