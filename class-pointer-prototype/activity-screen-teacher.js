'use strict';
/* Accept separate activity-screen PeerJS calls only after server verifies a
   short-lived, class-scoped ticket for the authenticated session owner.
   One tile per student: the server-verified student id decides which tile a
   screen belongs to, so a boy sharing from two tabs never appears twice and a
   screen is never shown under another boy's name. */
(function(){
  const query=new URLSearchParams(location.search);
  if(query.get('dashboard')!=='teacher')return;
  const classId=query.get('class');
  const endpoint='https://us-central1-b3-games.cloudfunctions.net/classPointerShareAuth';
  const stage=document.getElementById('stage');
  const screens=new Map();   // call -> student id (every live call)
  const students=new Map();  // student id -> {card,video,heading,enlarge,name,calls:[{call,stream}]}
  const tray=document.createElement('aside');
  tray.id='activityScreenTray';tray.dataset.stageUi='true';tray.hidden=true;
  const TRAY='position:absolute;right:12px;bottom:52px;z-index:8;display:flex;gap:10px;flex-wrap:wrap;max-width:min(90%,700px);max-height:55%;overflow:auto;pointer-events:auto';
  const TRAY_BIG='position:absolute;inset:8px;z-index:30;display:flex;pointer-events:auto';
  tray.style.cssText=TRAY;
  stage.appendChild(tray);
  const help=document.createElement('div');
  help.id='activityScreenHelp';help.dataset.stageUi='true';
  help.style.cssText='position:absolute;right:12px;bottom:52px;z-index:7;max-width:320px;padding:10px 14px;background:#eaf3ff;color:#15345b;border-radius:10px;font:600 13px system-ui;pointer-events:none';
  help.textContent='Students sharing from Shorashim or another activity appear here after they accept the request. They do not need to join Pointer.';
  help.hidden=true;stage.appendChild(help);
  const observer=new MutationObserver(()=>{help.hidden=!tray.hidden||document.getElementById('endClass')?.disabled!==false});
  observer.observe(tray,{attributes:true,attributeFilter:['hidden']});
  const lessonButton=document.getElementById('endClass');if(lessonButton)observer.observe(lessonButton,{attributes:true,attributeFilter:['disabled']});

  const CARD_SMALL='background:#172033;color:white;padding:8px;border-radius:12px;width:min(320px,75vw);box-shadow:0 8px 28px #0006;display:flex;flex-direction:column;gap:6px';
  const CARD_BIG='background:#0b1222;color:white;padding:10px;border-radius:14px;flex:1;min-width:0;min-height:0;box-shadow:0 12px 40px #0008;display:flex;flex-direction:column;gap:8px';
  const VIDEO_SMALL='pointer-events:auto;position:static;width:100%;height:180px;object-fit:contain;background:#050a16;cursor:zoom-in';
  const VIDEO_BIG='pointer-events:auto;position:static;width:100%;flex:1;min-height:0;height:auto;object-fit:contain;background:#050a16;cursor:zoom-out';
  const WRAP_SMALL='position:relative;display:flex';
  const WRAP_BIG='position:relative;display:flex;flex-direction:column;flex:1;min-height:0';
  const BUTTON='min-height:40px;padding:0 14px;border-radius:10px;border:1px solid #ffffff55;background:#1d4ed8;color:#fff;font:700 15px system-ui;cursor:pointer';
  let focused=null; // student id shown large
  // A screen whose connection dropped by itself (network trouble) is kept for this long, because the student's
  // computer quietly calls again: the tile and the large view stay open instead of jumping back to the gallery.
  const GRACE=20000;
  const dismissed=new Set();  // students whose screen the teacher closed with Stop viewing
  const quiet=reason=>Object.assign(Error(reason),{quiet:true});
  const cancelWait=entry=>{if(entry.waitTimer&&typeof clearTimeout==='function')clearTimeout(entry.waitTimer);entry.waitTimer=null};

  function reportFailure(message){
    let notice=document.getElementById('activityScreenFailure');
    if(!notice){notice=document.createElement('div');notice.id='activityScreenFailure';notice.dataset.stageUi='true';notice.style.cssText='position:absolute;right:12px;bottom:52px;z-index:9;max-width:370px;padding:12px;background:#fff2ef;color:#8a2119;border:1px solid #e4a69e;border-radius:10px;font:600 13px system-ui';stage.appendChild(notice)}
    notice.textContent='Student screen connection failed: '+message;
    notice.hidden=false;
  }
  function close(call){try{call.close()}catch{}}
  // Tell the Student Screens gallery (student-boards.js) that a student's live screen changed.
  function notify(){document.dispatchEvent(new CustomEvent('classpointer:activity-screens'));window.ClassPointerScreenQuality?.sync()}

  // ---------- Enlarged view: one student's screen fills the lesson area ----------
  // Only the layout changes; every connection stays open.
  function setFocus(studentId){
    focused=studentId&&students.has(studentId)?studentId:null;
    tray.style.cssText=focused?TRAY_BIG:TRAY;
    tray.hidden=!students.size||!!(document.getElementById('boardsView')&&!document.getElementById('boardsView').hidden);
    for(const [id,entry] of students){
      const big=id===focused;
      entry.card.hidden=!!focused&&!big;
      entry.card.style.cssText=big?CARD_BIG:CARD_SMALL;
      entry.video.style.cssText=big?VIDEO_BIG:VIDEO_SMALL;
      entry.wrap.style.cssText=big?WRAP_BIG:WRAP_SMALL;
      entry.ink?.refresh();
      entry.enlarge.textContent=big?'◀ Back to gallery':'⤢ Enlarge';
      entry.enlarge.setAttribute?.('aria-pressed',String(big));
      entry.enlarge.title=big?'Return to all student screens (sharing continues)':'Show '+entry.name+'’s screen large';
    }
    if(focused)students.get(focused).enlarge.focus?.({preventScroll:true});
    // While a student's screen is open large, hide the lesson drawing tools so only one Point/Pen toolbar shows.
    document.body?.classList?.toggle('cp-viewing-student',!!focused);
    window.ClassPointerScreenQuality?.sync();
  }
  document.addEventListener?.('keydown',event=>{if(event.key==='Escape'&&focused){event.stopPropagation();setFocus(null)}},true);
  // The adaptive gallery owns the full lesson area; avoid a duplicate floating tray on top.
  document.addEventListener?.('classpointer:sharing-state',()=>setFocus(null));

  // Show the newest live screen this student is sharing (another tab's share replaces the picture, not the tile).
  // A tab that was just closed can take a while to report its call closed over the real PeerJS service; its video
  // stops first. Prefer the newest call whose video is still arriving, so the tile never goes blank.
  const liveVideo=stream=>!!stream?.getVideoTracks?.().some(track=>track.readyState==='live'&&!track.muted);
  // A call that has just arrived has no picture yet. It must never blank a tile that is showing a picture:
  // keep the last picture until the new one arrives.
  function pick(entry){
    const newestFirst=[...entry.calls].reverse();
    return (newestFirst.find(item=>liveVideo(item.stream))||newestFirst.find(item=>item.stream))?.stream||entry.lastStream||null;
  }
  function showLatest(entry){
    const stream=pick(entry);
    if(stream)entry.lastStream=stream;
    if(entry.video.srcObject!==stream){entry.video.srcObject=stream;if(stream)entry.video.play?.().catch?.(()=>{})}
    notify();
  }
  function tileFor(studentId,name){
    let entry=students.get(studentId);
    if(entry){if(name&&entry.name!==name){entry.name=name;entry.heading.textContent=name+' · Live screen'}return entry}
    const card=document.createElement('div');card.className='cp-activity-screen';card.dataset.studentId=studentId;
    const top=document.createElement('div');top.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap';
    const heading=document.createElement('strong');heading.textContent=name+' · Live screen';heading.style.cssText='flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    const enlarge=document.createElement('button');enlarge.type='button';enlarge.className='cp-screen-enlarge';enlarge.style.cssText=BUTTON;
    enlarge.onclick=()=>setFocus(focused===studentId?null:studentId);
    const xBtn=document.createElement('button');xBtn.type='button';xBtn.textContent='✕';xBtn.className='cp-screen-stop-x';
    xBtn.title='Stop '+name+'’s sharing';xBtn.setAttribute?.('aria-label','Stop '+name+'’s screen sharing');
    xBtn.style.cssText='min-width:34px;min-height:34px;border-radius:9px;border:0;background:#dc2626;color:#fff;font-size:17px;font-weight:800;cursor:pointer';
    xBtn.onclick=()=>stopViewing(studentId);
    top.append(heading,enlarge,xBtn);
    const video=document.createElement('video');video.autoplay=true;video.playsInline=true;video.muted=true;
    video.setAttribute?.('aria-label',name+'’s shared screen');
    // Clicking the screen itself enlarges it; clicking the large screen returns to the gallery.
    video.addEventListener?.('click',()=>setFocus(focused===studentId?null:studentId));
    const dismiss=document.createElement('button');dismiss.textContent='Stop viewing';dismiss.type='button';
    dismiss.title='Close this student’s screen (they can share again)';
    dismiss.style.cssText='align-self:flex-start;min-height:34px;padding:0 12px;border-radius:9px;border:1px solid #ffffff44;background:transparent;color:#fff;cursor:pointer';
    dismiss.onclick=()=>stopViewing(studentId);
    // Enlarged, the teacher can point or draw on this screen; the student sees it on his own screen.
    // Shown over the tile while this student's share has stopped (for example he refreshed his sharing tab), so the
    // teacher never mistakes the last picture for a live one.
    const notice=document.createElement('div');notice.hidden=true;notice.dataset.stageUi='true';notice.setAttribute?.('role','status');
    notice.style.cssText='position:absolute;inset:0;z-index:2;display:flex;align-items:center;justify-content:center;text-align:center;padding:12px;background:#0b1730f2;color:#fff;font:700 15px system-ui,sans-serif;pointer-events:none';
    const wrap=document.createElement('div');wrap.style.cssText=WRAP_SMALL;wrap.append(video,notice);
    card.append(top,wrap,dismiss);tray.appendChild(card);
    entry={card,video,wrap,heading,enlarge,notice,name,calls:[]};students.set(studentId,entry);
    entry.ink=window.ClassPointerScreenMarks?.attach?.(wrap,video,()=>focused===studentId&&students.get(studentId)===entry?{id:studentId,name:entry.name}:null)||null;
    setFocus(focused);
    return entry;
  }
  function removeEntry(studentId,entry){
    cancelWait(entry);
    entry.card.remove();students.delete(studentId);if(focused===studentId)focused=null;window.ClassPointerScreenMarks?.clearFor(studentId);
  }
  // deliberate: the teacher closed it, the student stopped, or sharing was turned off. Otherwise the connection
  // ended by itself, and the tile waits a short while for the student's computer to call again.
  function clear(call,deliberate){
    const studentId=screens.get(call);if(studentId===undefined)return;
    screens.delete(call);
    const entry=students.get(studentId);
    if(entry){
      entry.calls=entry.calls.filter(item=>item.call!==call);
      // Another tab of the same boy is still sharing: keep his tile and show that screen.
      if(entry.calls.length)showLatest(entry);
      else if(deliberate===true||!entry.lastStream||typeof setTimeout!=='function')removeEntry(studentId,entry);
      else{
        // The connection ended by itself: say so now. The tile stays a short while for the student to resume.
        entry.stopped=true;
        entry.heading.textContent=entry.name+' · Sharing stopped';
        entry.notice.textContent='⏸ '+entry.name+' stopped sharing. Waiting for them to resume…';entry.notice.hidden=false;
        if(entry.video.srcObject){try{entry.video.pause?.()}catch{}entry.video.srcObject=null}
        cancelWait(entry);
        entry.waitTimer=setTimeout(()=>{
          if(students.get(studentId)!==entry||entry.calls.length)return;
          removeEntry(studentId,entry);setFocus(focused);notify();
        },GRACE);
        entry.waitTimer?.unref?.();
      }
    }
    setFocus(focused);
    notify();
  }
  function closeStudent(studentId){
    const entry=students.get(studentId);if(!entry)return;
    for(const item of entry.calls.slice()){close(item.call);clear(item.call,true)}
    // A tile that was only waiting for its student to reconnect goes too.
    if(students.get(studentId)===entry){removeEntry(studentId,entry);setFocus(focused);notify()}
  }
  // "Stop viewing": the teacher ends this student's share. His computer is told to stop, so it does not call back.
  function stopViewing(studentId){
    dismissed.add(studentId);
    try{
      const bridge=window.ClassPointerBridge;
      for(const person of bridge?.presence?.().values()||[])if(person.admitted&&person.studentId===studentId)bridge.send(person.connection,{type:'share-stop'});
    }catch{}
    closeStudent(studentId);
  }
  async function incomingCall(call){
    if(call.metadata?.kind!=='activity-screen')return false;
    const token=call.metadata?.token;
    if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)){close(call);return true}
    try{
      const user=firebase.auth().currentUser;
      if(!user)throw Error('Teacher sign-in missing');
      const idToken=await user.getIdToken();
      const room=document.getElementById('joinLink')?.value;
      const peerRoom=room?new URL(room).searchParams.get('room'):null;
      if(!peerRoom||document.getElementById('endClass').disabled)throw Error('Lesson is closed');
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+idToken},body:JSON.stringify({action:'verify',room:peerRoom,classId,token})});
      const verified=await response.json();
      if(!response.ok||!verified.ok)throw Error(response.status===403?'Authorization rejected the student sharing ticket (403). Check class and session; the ticket may be expired or already used.':'Sharing authorization failed (HTTP '+response.status+').');
      if(document.getElementById('endClass').disabled)throw Error('Lesson ended');
      if(typeof verified.studentId!=='string'||!verified.studentId)throw Error('The server did not confirm which student this is.');
      // A student the teacher removed from this class session is not shown.
      // resume: the student's computer is calling again by itself after its connection dropped.
      const resume=call.metadata?.resume===true;
      if((window.ClassPointerRoster?.removedIds?.()||[]).includes(verified.studentId))throw (resume?quiet:Error)(verified.studentName+' was removed from this class.');
      if(resume&&dismissed.has(verified.studentId))throw quiet('The teacher stopped viewing this screen.');
      if(!resume)dismissed.delete(verified.studentId);
      const priorFailure=document.getElementById('activityScreenFailure');if(priorFailure)priorFailure.hidden=true;
      const entry=tileFor(verified.studentId,String(verified.studentName||'Student'));
      const item={call,stream:null};entry.calls.push(item);screens.set(call,verified.studentId);
      cancelWait(entry);
      call.on('stream',stream=>{
        if(!screens.has(call))return;item.stream=stream;entry.stopped=false;entry.notice.hidden=true;entry.heading.textContent=entry.name+' · Live screen';showLatest(entry);
        // Re-pick the picture whenever this screen's video stops or starts again.
        for(const track of stream.getVideoTracks?.()||[])for(const type of ['mute','unmute','ended'])track.addEventListener?.(type,()=>{if(screens.has(call))showLatest(entry)});
      });
      // Tidy up after the closing call has finished its own work (keeps this safe if close fires more than once).
      const later=()=>(typeof queueMicrotask==='function'?queueMicrotask:fn=>fn())(()=>clear(call));
      call.on('close',later);call.on('error',later);
      call.answer();
      tray.hidden=!!(document.getElementById('boardsView')&&!document.getElementById('boardsView').hidden);
    }catch(e){console.warn('Class Pointer activity screen rejected:',e?.message||e);if(e?.quiet!==true)reportFailure(e?.message||'Unknown connection error');close(call)}
    return true;
  }
  window.ClassPointerActivityShares={incomingCall,
    enlarge:studentId=>{if(!students.has(studentId))return false;setFocus(studentId);return true},
    showAll:()=>setFocus(null),
    count:()=>students.size,
    // Used by the light-grid quality control (student-boards.js): are these floating screens on show, and which one is large?
    floating:()=>!tray.hidden,
    focusedStudent:()=>focused,
    // The newest live MediaStream this verified student is sharing (null when none). The large Student Screens
    // viewer in student-boards.js uses this, because these students are not joined to Pointer.
    // True while this student's share has ended by itself (for example he refreshed his sharing tab) and the tile is
    // waiting for him to resume. The large viewer labels its last picture with this instead of passing it off as live.
    stopped:studentId=>!!(typeof studentId==='string'&&students.get(studentId)?.stopped),
    streamFor:studentId=>{
      const entry=typeof studentId==='string'?students.get(studentId):null;
      return entry?pick(entry):null;
    },
    // The student's own page says he stopped sharing: take his tile away now instead of waiting for the connection to time out.
    studentStopped(studentId){if(typeof studentId==='string')closeStudent(studentId)},
    revokeStudents(studentIds){
      const denied=new Set(Array.isArray(studentIds)?studentIds:[]);
      for(const id of Array.from(students.keys()))if(denied.has(id))closeStudent(id);
    },
    stopViewing:studentId=>{if(typeof studentId==='string'&&students.has(studentId))stopViewing(studentId)},
    stopAllViewing(){for(const id of Array.from(students.keys()))stopViewing(id)},
    closeAll(){for(const id of Array.from(students.keys()))closeStudent(id)}
  };
})();
