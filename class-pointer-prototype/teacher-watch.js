'use strict';
/* Principal watch-only view, teacher's side. The boys' pages never talk to the principal: the teacher's lesson page passes the Live Screens
   stream it already gets (live-mirror-student.js) on to him, untouched and not decoded, like Show to class (teacher-present.js).
   - He gets in only with a pass the school server checked (own school, own class, this lesson, this connection), asked again every minute.
   - He is never a member of the lesson: not in the boys' list, not counted, not logged.
   - From his page only two things are read: whether he is looking, and which boy he opened large. Everything else he sends is dropped.
   - The teacher sees "Principal is viewing" in the top bar while he is looking. Nothing is stored. */
(function(){
  if(window.ClassPointerWatchers)return;
  const MAX=5,TICK_MS=2000,ASK_MS=6000,SNAP_GAP_MS=4000,STAGGER_MS=120,RECHECK_MS=60000,BACKED_UP=2000000,DRAINED=200000;
  const watchers=new Map();   // connection -> {connection,key,visible,focus,list,behind}
  const snaps=new Map();      // boy's connection id -> when his page was last asked for a fresh full picture
  let timer=0,checkedAt=0,tag=null,shown=false,epoch=0;
  const now=()=>Date.now();
  const B=()=>window.ClassPointerBridge||null;
  const params=new URLSearchParams(window.location?window.location.search:'');
  const classId=params.get('class')||'';
  const open=c=>!!(c&&c.open);
  const tell=(c,message)=>{try{if(open(c))c.send(message)}catch{}};
  const room=()=>{try{return new URL(document.getElementById('joinLink').value).searchParams.get('room')}catch{return null}};
  const looking=()=>Array.from(watchers.values()).filter(w=>w.visible&&open(w.connection));

  // One page per boy: with two sols.tools tabs open, the one he is looking at (or looked at last).
  function boys(){
    const best=new Map();let list=[];
    try{list=Array.from(B()?.presence?.().values()||[])}catch{}
    for(const p of list){
      if(!p||!p.admitted||!p.studentId||!open(p.connection))continue;
      const old=best.get(p.studentId);
      if(!old||(p.lookAt||0)>(old.lookAt||0)||((p.lookAt||0)===(old.lookAt||0)&&(p.connectedAt||0)>(old.connectedAt||0)))best.set(p.studentId,p);
    }
    return best;
  }
  // What the watchers need from this boy's page: 'full' (opened large), 'light' (a tile) or '' (nothing).
  function wantOf(p){
    const on=looking();if(!on.length)return '';
    return on.some(w=>w.focus===p.studentId)?'full':'light';
  }
  function want(id){
    if(!looking().length)return '';
    for(const p of boys().values())if(p.id===id)return wantOf(p);
    return '';
  }
  function ask(p,level){p.mirrorLevel=level;p.mirrorSentAt=now();tell(p.connection,{type:'mirror-ctl',level})}
  // Off and on again makes the boy's page send a complete picture: needed by somebody who starts watching in the middle.
  function snapshot(p){
    const level=wantOf(p);if(!level||!open(p.connection))return;
    if(now()-(snaps.get(p.id)||0)<SNAP_GAP_MS)return false;
    snaps.set(p.id,now());
    const teacherFull=p.mirrorLevel==='full';
    tell(p.connection,{type:'mirror-ctl',level:'off'});ask(p,teacherFull?'full':level);
    for(const w of watchers.values())w.behind.delete(p.id);
    return true;
  }
  function snapshotAll(){
    let i=0;const mine=++epoch;
    for(const p of boys().values())setTimeout(()=>{if(mine===epoch&&snapshot(p)===false)for(const w of looking())w.behind.add(p.id)},STAGGER_MS*i++);
  }
  function roster(){
    if(!watchers.size)return;
    const list=Array.from(boys().values()).map(p=>({id:p.id,sid:p.studentId,name:String(p.name||'').slice(0,60),activity:String(p.activity||'').slice(0,40)})).slice(0,120);
    const key=JSON.stringify(list);
    for(const w of watchers.values())if(w.list!==key){
      const before=w.ids||new Set();w.list=key;w.ids=new Set(list.map(x=>x.id));
      tell(w.connection,{type:'watch-roster',list});
      if(w.started)for(const x of list)if(!before.has(x.id))w.behind.add(x.id);   // a boy (or another of his tabs) who just appeared: he needs a full picture
      w.started=true;
    }
  }
  function tick(){
    for(const w of Array.from(watchers.values()))if(!open(w.connection))left(w.connection);
    if(!watchers.size){clearInterval(timer);timer=0;snaps.clear();return}
    roster();
    if(looking().length)for(const p of boys().values()){
      const level=wantOf(p),fresh=now()-(p.mirrorSentAt||0)<ASK_MS;
      const waiting=looking().some(w=>w.behind.has(p.id)&&!((w.connection.dataChannel?.bufferedAmount||0)>DRAINED));
      if(waiting&&snapshot(p))continue;
      // The teacher may be looking at him too (his own ask is repeated every 5 seconds): never turn that down.
      if(fresh&&(p.mirrorLevel===level||p.mirrorLevel==='full'))continue;
      ask(p,level);
    }
    render();
    if(now()-checkedAt>RECHECK_MS){checkedAt=now();void recheck()}
  }
  async function recheck(){
    const keys=Array.from(new Set(Array.from(watchers.values()).map(w=>w.key)));if(!keys.length)return;
    let allowed;
    try{allowed=(await window.ClassPointerWatchAuth.post({action:'recheck',classId,room:room(),viewers:keys})).allowed}
    catch{return}   // a network blip must not end his view; the next minute asks again
    for(const w of Array.from(watchers.values()))if(keys.includes(w.key)&&!(allowed||[]).includes(w.key))end(w,'removed');
  }
  function end(w,reason){tell(w.connection,{type:'watch-ended',reason});const c=w.connection;left(c);setTimeout(()=>{try{c.close()}catch{}},300)}

  // Called by classroom.js for a connection that says watch-join. Resolves true only when the server accepted the pass.
  async function admit(connection,ticket){
    if(!window.ClassPointerJoinGate?.required||!window.ClassPointerWatchAuth||typeof ticket!=='string'||!/^[a-f0-9]{96}$/.test(ticket)||watchers.size>=MAX)return false;
    const here=room();if(!here)return false;
    let answer;
    try{answer=await window.ClassPointerWatchAuth.post({action:'verify',classId,room:here,token:ticket,peerId:connection.peer})}catch{return false}
    if(!answer||typeof answer.viewer!=='string'||!open(connection)||room()!==here||B()?.started?.()!==true)return false;
    watchers.set(connection,{connection,key:answer.viewer,visible:true,focus:'',list:'',behind:new Set()});
    if(!checkedAt||watchers.size===1)checkedAt=now();
    tell(connection,{type:'watch-ok'});
    if(!timer)timer=setInterval(tick,TICK_MS);
    roster();snapshotAll();render();
    return true;
  }
  function fromWatcher(connection,message){
    const w=watchers.get(connection);if(!w||!message||typeof message!=='object')return;
    if(message.type==='ping'){tell(connection,{type:'pong'});return}
    if(message.type!=='watch-view')return;   // watch only: nothing else he sends is ever used
    const visible=message.visible===true,focus=typeof message.focus==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(message.focus)?message.focus:'';
    const back=visible&&!w.visible;w.visible=visible;w.focus=focus;
    if(back)snapshotAll();
    render();tick();
  }
  // Pass one Live Screens message of a boy on to everybody who is looking.
  function relay(member,message){
    if(!watchers.size||!member||!message)return;
    const on=looking();if(!on.length)return;
    if(boys().get(member.studentId)?.id!==member.id)return;
    for(const w of on){
      if(w.behind.has(member.id))continue;   // he has a gap: wait for the fresh full picture
      if((w.connection.dataChannel?.bufferedAmount||0)>BACKED_UP){w.behind.add(member.id);continue}
      tell(w.connection,{type:'watch-data',id:member.id,sid:member.studentId,m:message});
    }
  }
  function left(connection){if(watchers.delete(connection)){render();window.ClassPointerTeacherTabs?.pushRoster?.(true)}}
  function endClass(){for(const w of Array.from(watchers.values())){tell(w.connection,{type:'watch-ended',reason:'ended'});try{w.connection.close()}catch{}}watchers.clear();snaps.clear();clearInterval(timer);timer=0;render()}

  // ---- The small tag in the teacher's top bar, in its own place right after "3 of 12 joined" ----
  // The bar must still show every button whole: after the tag comes or goes the bar is measured again (fitTopBar in classroom-annotate.js, on
  // resize). When the bar is at its tightest the tag takes two short lines, and in a small window it takes the place of the page's name.
  const CSS='#cpWatchTag{flex:0 0 auto;white-space:nowrap;font:700 12px/1.4 system-ui,sans-serif;color:#172033;background:#fde68a;border-radius:999px;padding:2px 9px}'
    +'.cp-topbar.cp-fit3 #cpWatchTag{white-space:normal;width:82px;box-sizing:border-box;font-size:10.5px;line-height:1.15;text-align:center;border-radius:10px;padding:3px 4px}'
    +'@media(max-width:1300px){.cp-topbar.cp-fit3:has(#cpWatchTag) .cp-topbar-title h1{display:none}}'
    // 1024 wide: with Back and Home in the bar too, Full screen was cut off beside the tag (27 Dec 2026). Every button stays, with less empty room in it.
    +'@media(max-width:1100px){body.teacher-view .cp-topbar.cp-fit3:has(#cpWatchTag) .cp-topbar-btn{padding:2px}'
    +'body.teacher-view .cp-topbar.cp-fit3:has(#cpWatchTag) .pointer-class-picker select{max-width:96px}'
    +'.cp-topbar.cp-fit3:has(#cpWatchTag) #b3BackNav .b3-nav-btn{padding:0 5px!important;font-size:12px!important;gap:2px}}';
  let styled=false;
  function refit(){try{window.dispatchEvent(new Event('resize'))}catch{}}
  function showTag(on){
    if(on&&!styled&&document.head){styled=true;const css=document.createElement('style');css.textContent=CSS;document.head.append(css)}
    if(on&&!tag){
      const after=document.querySelector('.cp-topbar .cp-joined');if(!after)return;
      tag=document.createElement('span');tag.id='cpWatchTag';tag.setAttribute('role','status');tag.title='Your principal is looking at the students’ sols.tools screens. Watch only: nothing in your lesson changes.';
      tag.textContent='👁 Principal is viewing';
      after.after(tag);refit();
    }else if(!on&&tag){tag.remove();tag=null;refit()}
  }
  function render(){
    const on=looking().length>0;showTag(on);
    if(on!==shown){shown=on;window.ClassPointerTeacherTabs?.pushRoster?.(true)}   // a second teacher tab shows the tag too
  }
  document.addEventListener('classpointer:roster',roster);
  document.addEventListener('class-pointer-teacher-signed-out',endClass);
  window.ClassPointerWatchers={admit,fromWatcher,relay,left,endClass,want,showTag,viewing:()=>looking().length>0,count:()=>watchers.size,_tick:tick,_recheck:recheck};
})();
