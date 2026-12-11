'use strict';
/* Class Pointer "Interactive", the teacher's side (teacher classroom only). See interactive-core.js for how it works and why it
   is safe. This file:
   - adds the Interactive choice (a hidden #openInteractive button that the "What are you teaching from?" card and the Switch
     presentation menu press), which picks an HTML file, keeps it in My files and opens it;
   - shows the activity full size in the lesson area, in a frame sandboxed with "allow-scripts" only, with a thin bar on top:
     "Interactive · Control: You", the names of the boys in the lesson now, Take back, Stop;
   - sends the activity's picture to every boy in the lesson, and passes taps in from the ONE boy holding control.
   Nothing about the lesson is stored, and nothing is written to the database. */
(function(){
  const params=new URL(location.href).searchParams;
  const Core=window.ClassPointerInteractiveCore,B=window.ClassPointerBridge;
  if(!Core||!B||!B.isTeacher||params.get('dashboard')!=='teacher'||window.ClassPointerInteractive)return;
  const here=document.currentScript?.src||location.href;
  const $=id=>document.getElementById(id);
  const h=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
  const SWC=()=>window.FTTSavedWorkCore;

  const style=h('style',null,`
#cpInteractive{position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;background:#fff;cursor:auto}
#cpInteractive[hidden]{display:none}
.cpia-bar{flex:none;display:flex;align-items:center;gap:8px;min-height:44px;padding:4px 8px;background:#14324f;color:#fff;font:600 14px system-ui,sans-serif;overflow:hidden}
.cpia-title{flex:none;white-space:nowrap;font-weight:800}
.cpia-title b{color:#fde68a}
.cpia-names{flex:1;min-width:0;display:flex;gap:6px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;padding:2px 0}
.cpia-names:empty::before{content:'No boys in the lesson yet';color:#c7d4e6;font-weight:600;white-space:nowrap;align-self:center}
.cpia-bar button{flex:none;min-height:34px;padding:4px 12px;border-radius:999px;border:1px solid #8fb0d8;background:#21476f;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.cpia-bar button:hover:not(:disabled){background:#2d5c8f}
.cpia-bar button:disabled{opacity:.45;cursor:default}
.cpia-bar button.cpia-on{background:#f59e0b;border-color:#fcd34d;color:#1f2937}
.cpia-bar button.cpia-stop{background:#b91c1c;border-color:#fca5a5}
.cpia-bar button:focus-visible{outline:3px solid #fde68a;outline-offset:1px}
.cpia-frame{flex:1;min-height:0;width:100%;border:0;background:#fff;display:block}
.cpia-note{flex:none;margin:0;padding:3px 10px;background:#fff7dc;color:#6b4a00;font:600 13px system-ui,sans-serif}
.cpia-note:empty{display:none}
`);
  document.head.append(style);

  // ---------- The Interactive choice ----------
  const controls=document.querySelector('.session-controls');
  const openBtn=h('button',null,'👆 Interactive');openBtn.id='openInteractive';openBtn.type='button';openBtn.disabled=true;
  openBtn.title='Open an HTML activity. Every boy sees it live; give one boy a turn to tap';
  const fileInput=h('input');fileInput.type='file';fileInput.accept='.html,.htm,text/html';fileInput.hidden=true;fileInput.id='interactiveFile';
  (controls||document.body).append(openBtn,fileInput);
  // Ready at the same time as the other choices (Whiteboard is enabled once the lesson has started).
  const wb=$('openWhiteboard');
  const syncReady=()=>{openBtn.disabled=!wb||wb.disabled};
  if(wb)new MutationObserver(syncReady).observe(wb,{attributes:true,attributeFilter:['disabled']});syncReady();
  openBtn.addEventListener('click',()=>{if(!openBtn.disabled)fileInput.click()});
  fileInput.addEventListener('change',async()=>{
    const file=fileInput.files&&fileInput.files[0];fileInput.value='';
    if(!file)return;
    if(!Core.isHtmlFile(file)){fail('Please choose an HTML (webpage) file, ending in .html.');return}
    let html='';try{html=await file.text()}catch(_){fail('This file could not be read.');return}
    const problem=Core.sizeProblem(html);if(problem){fail(problem);return}
    const name=Core.nameFromFile(file.name);
    if(await open({html,name}))void keep(name,html);
  });
  function fail(text){try{B.fail(text)}catch(_){alert(text)}}
  function say(text){try{B.status(text)}catch(_){}}

  // ---------- My files: an Interactive is one small file in the teacher's own private My files folder ----------
  async function me(){
    const user=window.firebase?.auth?.().currentUser;
    if(!user||!window.firebase.storage||!SWC())throw Error('Sign in as a teacher to use My files.');
    return {user,prefix:SWC().teacherPrefix(user.uid)};
  }
  // strict (My files Upload): errors are thrown to the caller instead of shown in the lesson status line.
  async function keep(name,html,opts){
    const strict=!!(opts&&opts.strict);
    try{
      const problem=Core.sizeProblem(html);if(problem)throw Error(problem);
      const who=await me(),id=SWC().newId(),blob=new Blob([Core.savedFile(name,html)],{type:'application/json'});
      const found=await firebase.storage().ref(who.prefix).listAll();
      const limit=SWC().LIMITS.teacherBoards;
      if(found.items.filter(ref=>!ref.name.endsWith('.png')&&ref.name!==SWC().PREFS_ID+'.json').length>=limit)throw Error('you already have '+limit+' files in My files');
      await firebase.storage().ref(who.prefix+SWC().objectName(id,'json')).put(blob,{contentType:'application/json',customMetadata:{displayName:Core.cleanName(name)||'Interactive',kind:'interactive',savedAt:String(Date.now())}});
      try{window.dispatchEvent(new CustomEvent('ftt-myfiles-changed',{detail:{from:'interactive'}}))}catch(_){}
      document.dispatchEvent(new CustomEvent('pointer-files-changed',{detail:{added:'interactive'}}));
      return id;
    }catch(error){if(strict)throw error;say('This activity is open, but it could not be kept in My files ('+(error&&error.message||'error')+').');return null}
  }
  async function readSaved(file){
    const who=await me(),ref=firebase.storage().ref(who.prefix+SWC().objectName(file.id,'json'));
    const url='https://firebasestorage.googleapis.com/v0/b/'+encodeURIComponent(ref.bucket)+'/o/'+encodeURIComponent(ref.fullPath)+'?alt=media';
    const response=await fetch(url,{headers:{Authorization:'Firebase '+await who.user.getIdToken()},cache:'no-store'});
    if(!response.ok)throw Error(response.status===404?'This activity is not in My files any more.':'This activity could not be opened.');
    const text=await response.text();
    if(text.length>Core.MAX_HTML_BYTES*1.2)throw Error('This activity is too big to open.');
    const saved=Core.parseSaved(text);
    if(!saved)throw Error('This activity could not be opened.');
    return saved;
  }
  // My files "Open": file is a row from the teacher's My files list ({id,name,kind:'interactive'}).
  async function openSaved(file){
    const saved=await readSaved(file);
    return open({html:saved.html,name:file.name||saved.name});
  }

  // ---------- The lesson area ----------
  const stage=$('stage');
  const box=h('div');box.id='cpInteractive';box.hidden=true;box.dataset.stageUi='true';
  const bar=h('div','cpia-bar');bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Interactive controls');
  const title=h('span','cpia-title');
  const names=h('div','cpia-names');names.setAttribute('role','group');names.setAttribute('aria-label','Give a boy control');
  const backBtn=h('button',null,'↩ Take back');backBtn.type='button';backBtn.title='Only you control the activity again';
  const stopBtn=h('button','cpia-stop','■ Stop');stopBtn.type='button';stopBtn.title='Close the activity for everyone';
  bar.append(title,names,backBtn,stopBtn);
  const noteLine=h('p','cpia-note');noteLine.setAttribute('role','status');
  box.append(bar,noteLine);
  stage?.append(box);
  backBtn.addEventListener('click',()=>setController(''));
  stopBtn.addEventListener('click',()=>stop());

  let state={active:false,id:'',name:'',controller:''},frame=null,libText=null,agentText=null,lastRosterSig='',present=[];
  let history=[],pending=[],chain=Promise.resolve(),flushTimer=0,aliveTimer=0,rosterTimer=0;
  const synced=new WeakMap(),rates=new Map();
  const active=()=>state.active;

  async function code(){
    if(!libText||!agentText){
      const get=async path=>{const r=await fetch(new URL(path,here).href,{cache:'force-cache'});if(!r.ok)throw Error('load');return r.text()};
      [libText,agentText]=await Promise.all([get('vendor/rrweb.umd.min.js?v=20261208-tiles1'),get('interactive-agent.js?v=20261210-ia2')]);
    }
  }
  // Whatever is on show now (whiteboard, PDF, webpage, shared screen) is put away first: the red Stop above the lesson does that
  // (a whiteboard is saved to My files before it closes).
  async function clearStage(){
    const busy=()=>(stage&&stage.classList.contains('pdf-open'))||(!!$('stopScreen')&&!$('stopScreen').disabled);
    if(!busy())return true;
    $('cpStopBtn')?.click();
    for(let i=0;i<50&&busy();i++)await new Promise(r=>setTimeout(r,100));
    return !busy();
  }
  async function open({html,name}){
    const problem=Core.sizeProblem(html);if(problem){fail(problem);return false}
    if(!stage||openBtn.disabled&&!active()){fail('Start the lesson first.');return false}
    try{await code()}catch(_){fail('Interactive could not start. Check the internet connection and try again.');return false}
    if(active())stop(true);
    if(!await clearStage()){fail('Close what is on show first, then open the activity.');return false}
    const id=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random()).replace(/[^A-Za-z0-9-]/g,'').slice(0,40);
    state={active:true,id,name:Core.cleanName(name)||'Interactive',controller:''};
    history=[];pending=[];rates.clear();lastRosterSig='';
    frame=h('iframe','cpia-frame');frame.title='Interactive: '+state.name;
    frame.setAttribute('sandbox',Core.SANDBOX);
    frame.referrerPolicy='no-referrer';
    frame.setAttribute('allow','');
    frame.srcdoc=Core.buildSrcdoc(html,{lib:libText,agent:agentText,session:id});
    box.append(frame);box.hidden=false;noteLine.textContent='';
    document.body.classList.add('cp-interactive-on');
    // Boys watching from their own activity pages were shown the lesson as a video; that video stops (they get this instead).
    document.dispatchEvent(new CustomEvent('class-pointer-document-presentation',{detail:{stream:null}}));
    clearInterval(aliveTimer);aliveTimer=setInterval(alive,4000);
    clearInterval(rosterTimer);rosterTimer=setInterval(()=>{renderBar();schedule()},1000);
    renderBar();
    say('Interactive is open and every boy in the lesson sees it. Tap a boy’s name to give him a turn.');
    document.dispatchEvent(new CustomEvent('classpointer:interactive',{detail:{active:true}}));
    return true;
  }
  function stop(quiet){
    if(!active())return;
    const id=state.id;
    state={active:false,id:'',name:'',controller:''};
    clearInterval(aliveTimer);clearInterval(rosterTimer);clearTimeout(flushTimer);flushTimer=0;
    pending=[];history=[];
    for(const entry of entries())send(entry,{type:'ia-stop',id});
    if(frame){frame.remove();frame=null}
    box.hidden=true;names.replaceChildren();
    document.body.classList.remove('cp-interactive-on');
    if(!quiet)say('Interactive closed.');
    document.dispatchEvent(new CustomEvent('classpointer:interactive',{detail:{active:false}}));
  }

  // ---------- Boys in the lesson ----------
  function entries(){
    const out=[];
    try{for(const m of B.members().values())out.push(m)}catch(_){}
    try{for(const m of B.presence().values())out.push(m)}catch(_){}
    return out.filter(m=>m&&m.admitted===true&&m.connection&&m.connection.open===true);
  }
  function send(entry,message){try{B.send(entry.connection,message);return true}catch(_){return false}}
  function renderBar(){
    if(!active())return;
    present=Core.roster(entries());
    const kept=Core.keepControl(state,present);
    if(kept.controller!==state.controller){
      const gone=present.find(p=>p.key===state.controller);
      state=kept;tellControl();noteLine.textContent=(gone?gone.name:'The boy who had a turn')+' left the lesson, so control came back to you.';
      setTimeout(()=>{if(/left the lesson/.test(noteLine.textContent))noteLine.textContent=''},6000);
    }
    const holder=present.find(p=>p.key===state.controller);
    title.replaceChildren('👆 Interactive · Control: ',h('b',null,holder?holder.name:'You'));
    backBtn.disabled=!state.controller;
    const sig=present.map(p=>p.key+'|'+p.name).join(',')+'#'+state.controller;
    if(sig===lastRosterSig)return;lastRosterSig=sig;
    names.replaceChildren();
    for(const p of present){
      const b=h('button',p.key===state.controller?'cpia-on':'',p.name);b.type='button';b.dataset.key=p.key;
      b.setAttribute('aria-pressed',String(p.key===state.controller));
      b.title=p.key===state.controller?p.name+' has control now. Tap again to take it back':'Give '+p.name+' control: his taps go into the activity';
      b.addEventListener('click',()=>setController(p.key===state.controller?'':p.key));
      names.append(b);
    }
  }
  function setController(key){
    if(!active())return;
    present=Core.roster(entries());
    state=Core.giveControl(state,key,present);
    rates.clear();lastRosterSig='';tellControl();renderBar();
    const holder=present.find(p=>p.key===state.controller);
    say(holder?holder.name+' has control. Everyone sees what he taps.':'You have control again.');
  }
  // Every boy is told whether he may tap now; the boy whose turn ended is told at once.
  function tellControl(){
    for(const entry of entries())if(synced.get(entry.connection)===state.id)send(entry,{type:'ia-control',id:state.id,on:Core.controlFor(state,Core.studentKey(entry))});
  }
  function alive(){if(active())for(const entry of entries())if(synced.get(entry.connection)===state.id)send(entry,{type:'ia-alive',id:state.id})}

  // ---------- The picture: from the frame to every boy ----------
  window.addEventListener('message',event=>{
    if(!frame||event.source!==frame.contentWindow)return;
    const data=event.data;
    if(!data||typeof data!=='object'||data.session!==state.id||!active())return;
    if(data.type==='b3-ia-events'){
      const events=Core.cleanEvents(data.events);if(!events.length)return;
      history=Core.historyAfter(history,events);pending.push(...events);
      // A long stream with no full picture in it: ask for a new one, so a boy who joins late never needs a huge catch-up.
      if(history.length>3000)askFresh();
      schedule();
    }
  });
  let freshAt=0;
  function askFresh(){const now=Date.now();if(now-freshAt<3000||!frame)return;freshAt=now;try{frame.contentWindow.postMessage({type:'b3-ia-fresh',session:state.id},'*')}catch(_){}}
  function schedule(){if(!flushTimer&&active())flushTimer=setTimeout(()=>{flushTimer=0;flush()},120)}
  async function pack(list){
    const text=JSON.stringify(list);
    if(typeof CompressionStream==='function'){
      try{const stream=new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));return {c:1,d:new Uint8Array(await new Response(stream).arrayBuffer())}}catch(_){}
    }
    return {c:0,d:text};
  }
  function busy(entry){const ch=entry.connection&&entry.connection.dataChannel;return !!(ch&&ch.bufferedAmount>6000000)}
  function flush(){
    if(!active())return;
    const batch=pending;pending=[];const hist=history.slice(),id=state.id;
    chain=chain.then(async()=>{
      if(state.id!==id)return;
      const targets=entries();
      const late=targets.filter(e=>synced.get(e.connection)!==id),current=targets.filter(e=>synced.get(e.connection)===id);
      if(batch.length&&current.length)sendAll(current,await pack(batch),id);
      // No full picture to start a late boy from (yet): ask the frame for one; he is caught up on the next round.
      if(late.length&&Core.lastFull(hist)<0){askFresh();return}
      if(late.length&&hist.length){
        const packed=await pack(hist);if(state.id!==id)return;
        for(const e of late){
          if(busy(e))continue;
          send(e,{type:'ia-start',id,name:state.name,control:Core.controlFor(state,Core.studentKey(e))});
          send(e,{type:'ia-data',id,...packed});
          synced.set(e.connection,id);
        }
      }
    }).catch(()=>{});
  }
  function sendAll(list,packed,id){
    if(state.id!==id)return;
    for(const e of list){
      // A boy whose connection is badly behind is caught up from a full picture later instead.
      if(busy(e)){synced.delete(e.connection);continue}
      send(e,{type:'ia-data',id,...packed});
    }
  }

  // ---------- From the boys ----------
  // classroom.js passes only 'ia-tap' and 'ia-resync' here, with the boy's verified connection (member).
  function fromStudent(member,message){
    if(!active()||!member||!message||message.id!==state.id)return;
    if(message.type==='ia-resync'){
      // His copy broke (or he reloaded): send him the whole picture again.
      const r=rates.get('resync:'+Core.studentKey(member))||0;if(Date.now()-r<5000)return;
      rates.set('resync:'+Core.studentKey(member),Date.now());synced.delete(member.connection);schedule();return;
    }
    if(message.type!=='ia-tap')return;
    const key=Core.studentKey(member);
    let rate=rates.get(key);if(!rate){rate={};rates.set(key,rate)}
    const tap=Core.cleanTap(state,member,message,Date.now(),rate);
    if(!tap||!frame)return;
    try{frame.contentWindow.postMessage({type:'b3-ia-tap',session:state.id,x:tap.x,y:tap.y},'*')}catch(_){}
  }

  // ---------- Something else is put on show: Interactive closes ----------
  if(stage)new MutationObserver(()=>{if(active()&&stage.classList.contains('pdf-open'))stop(true)}).observe(stage,{attributes:true,attributeFilter:['class']});
  document.addEventListener('class-pointer-capture-ready',()=>{if(active())stop(true)});
  document.addEventListener('class-pointer-teacher-signed-out',()=>stop(true));
  window.addEventListener('pagehide',()=>stop(true));

  window.ClassPointerInteractive={active,open,openSaved,keep,stop,fromStudent,setController,
    // For tests and the bar: who is in the lesson and who holds control.
    state:()=>({active:state.active,name:state.name,controller:state.controller,boys:present.map(p=>p.name)})};
})();
