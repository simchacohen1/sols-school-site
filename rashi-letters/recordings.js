/* Rashi Letters: "Record Reading" activity (2026-10-23).
   At the end of each word section the student reads that section's Rashi words
   aloud, sends the recording, and earns exactly 2 Student Rewards points only
   after a teacher approves it. All saving happens on the server
   (studentRewardsAutoAward): the page never writes points or approval state. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.RashiRecordings=api;
})(typeof self!=='undefined'?self:this,function(root){
  'use strict';
  const STAGING=()=>root.B3_STAGING_FIREBASE_CONFIG?.projectId==='fun-torah-tools-staging';
  const API_URL='https://us-central1-b3-games.cloudfunctions.net/studentRewardsAutoAward';
  const POINTS=2;
  const MAX_MS=5*60*1000;       // generous: eight words never need this long
  const MIN_MS=2000;            // only to avoid accidental taps
  const STATUS_CACHE_MS=30*1000;
  const MIMES=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'];

  const BANNERS={
    none:{icon:'📖',text:'Read all the words out loud, slowly and clearly.',cls:'rr-none'},
    pending:{icon:'⏳',text:'Waiting for Teacher Approval',cls:'rr-pending'},
    approved:{icon:'✅',text:'Approved! +'+POINTS+' Points',cls:'rr-approved'},
    rejected:{icon:'🔄',text:'Your teacher asked you to try again. Record a new reading!',cls:'rr-rejected'}
  };
  // A student may record when nothing is waiting or approved yet.
  const canRecord=status=>status==='none'||status==='rejected'||status==='rerecord'||!status;
  const bannerFor=(status,entry)=>{
    if(status==='rerecord'&&entry&&entry.redo)return {icon:'↩',text:'Your teacher asked you to record this again'+(entry.redoNote?' — “'+entry.redoNote+'”':'')+'. Your '+(Number(entry.points)||0)+' of 5 points still count. Sending costs '+POINTS+' points as usual.',cls:'rr-rejected'};
    if(status==='rerecord')return {icon:'🔁',text:'Graded: you earned '+(Number(entry&&entry.points)||0)+' of 5 points. You can record it again to earn more (sending costs '+POINTS+' points).',cls:'rr-approved'};
    if(status==='approved'&&entry&&entry.letterMode)return {icon:'✅',text:'Graded! You earned '+(Number(entry.points)||0)+' of 5 points',cls:'rr-approved'};
    return BANNERS[status]||BANNERS.none;
  };
  const formatTime=ms=>{const s=Math.floor(Math.max(0,ms)/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
  const pickMime=()=>MIMES.find(m=>root.MediaRecorder&&root.MediaRecorder.isTypeSupported&&root.MediaRecorder.isTypeSupported(m))||'';

  let cfg={isPreview:()=>false,onBack:()=>{},hideOthers:()=>{}};
  let statusMap=null,statusAt=0,statusPromise=null,dailyCount=0,dailyLimit=3,dailyDate='';
  // Practice only unless the teacher opened this section for sending (the server checks too). Unknown = practice only.
  let openMap={};
  const sendOpen=id=>openMap[id]===true;
  const todayNY=()=>new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const dailyFull=()=>dailyCount>=dailyLimit;
  // Whole-Rashi passages, one catalog per parsha. Passage ids are <key>-<perek>-<pasuk> (same as the server's rashi-recording-core.cjs).
  const PARSHA_HUBS={
    vayeira:{file:'data/vayeira-rashi.json',name:'Parshas Vayeira'},
    chayeisarah:{file:'data/chayei-sarah-rashi.json',name:'Parshas Chayei Sarah'}
  };
  const isPassageId=id=>/^([a-z]+)-\d+-\d+$/.test(String(id||''))&&Object.prototype.hasOwnProperty.call(PARSHA_HUBS,String(id).split('-')[0]);
  const catalogPromises={};
  let ui=null;                       // screen elements
  const openedNotes={};              // graded readings already marked as seen on this page
  let session=null;                  // the section currently on screen

  async function idToken(){
    if(root.B3GameGateAuthReady)await root.B3GameGateAuthReady;
    const user=root.firebase&&root.firebase.auth&&root.firebase.auth().currentUser;
    if(!user)throw new Error('Please sign in again on Fun Torah Tools.');
    return user.getIdToken();
  }
  async function loadStatus(force){
    if(cfg.isPreview())return {};
    if(dailyDate&&dailyDate!==todayNY()){statusMap=null;statusAt=0;dailyCount=0;dailyDate='';}
    if(!force&&statusMap&&Date.now()-statusAt<STATUS_CACHE_MS)return statusMap;
    if(statusPromise)return statusPromise;
    statusPromise=(async()=>{
      try{
        const res=await fetch(API_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+await idToken()},body:JSON.stringify({action:'rashi-student-status'})});
        const data=await res.json().catch(()=>({}));
        if(!res.ok)throw new Error(data.error||'Could not check your recordings.');
        statusMap=data.sections||{};openMap=data.open||{};dailyCount=Number(data.dailyCount)||0;dailyLimit=Number(data.dailyLimit)||3;dailyDate=todayNY();statusAt=Date.now();
      }catch(err){console.warn('Rashi recording status unavailable',err);if(!statusMap)statusMap={};statusAt=0;}
      finally{statusPromise=null;}
      return statusMap;
    })();
    return statusPromise;
  }
  const statusOf=id=>(statusMap&&statusMap[id]&&statusMap[id].status)||'none';
  // A reading graded below 5 points can be sent again: it counts as its own state, 'rerecord'.
  const effStatus=id=>{const e=statusMap&&statusMap[id];return e&&e.canRerecord&&e.status==='approved'?'rerecord':statusOf(id);};

  async function sendRecording(sectionId,words,blob,durationMs){
    if(STAGING())throw new Error('Recording rewards are disabled on staging.');
    const sentWords=isPassageId(sectionId)?'':(words||[]).join('|');
    const qs='rashi=submit&section='+encodeURIComponent(sectionId)+'&durationMs='+Math.round(durationMs)+'&words='+encodeURIComponent(sentWords);
    const res=await fetch(API_URL+'?'+qs,{method:'POST',headers:{'Content-Type':(blob.type||'audio/webm').split(';')[0],'Authorization':'Bearer '+await idToken()},body:blob});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.error||'Could not send the recording.');
    return data;
  }

  /* ---------- screen ---------- */
  const CSS='#recordScreen{text-align:center}#recordScreen h2{margin:0 0 4px}.rr-sub{color:#475675;font-weight:700;margin:0 0 12px}'
    +'.rr-words{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;direction:rtl;margin:12px 0 16px}'
    +".rr-word{font-family:'Mekorot Rashi',serif;font-size:42px;line-height:1.2;background:#fff;border:2px solid #c9bff5;border-radius:16px;padding:8px 16px;color:#342773}"
    +'.rr-banner{border-radius:16px;padding:12px 14px;font-weight:800;font-size:19px;margin:10px 0}'
    +'.rr-none{background:#eef1ff;color:#2d266f}.rr-pending{background:#fff4d6;color:#7a5200}.rr-approved{background:#dcf5e5;color:#176447}.rr-rejected{background:#ffe8d9;color:#8a3b00}'
    +'.rr-big{font-size:24px!important;padding:16px 28px!important;min-width:min(100%,320px)}.rr-rec{background:#d93b3b!important}'
    +'.rr-row{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:10px 0}.rr-timer{font-size:30px;font-weight:900;color:#d93b3b}'
    +'.rr-msg{min-height:1.4em;font-weight:700;margin:6px 0}.rr-err{color:#a12b2b}.rr-note{color:#536180;font-size:14px;font-weight:700}'
    +'.rr-review{margin:14px 0;text-align:center}.rr-review h3{margin:10px 0 6px}.rr-miss{background:#ffd0d0;color:#b00020;font-weight:900;border-radius:6px;text-decoration:underline wavy #b00020;text-underline-offset:5px}'
    +'.rr-parts{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:8px 0}.rr-part{border-radius:12px;padding:6px 12px;font-weight:800;font-size:15px}.rr-part-ok{background:#dcf5e5;color:#176447}.rr-part-bad{background:#ffe1e1;color:#a12b2b}'
    +'.rr-legend{color:#536180;font-size:14px;font-weight:700}.rr-letters{display:grid;grid-template-columns:repeat(auto-fill,minmax(74px,1fr));gap:8px;margin:8px 0}'
    +".rr-ltr{background:#fff;border:2px solid #e1dcfb;border-radius:12px;padding:6px 4px}.rr-ltr b{display:block;font-family:'Mekorot Rashi',serif;font-size:30px;line-height:1.2}.rr-ltr span{font-size:13px;font-weight:800}.rr-ltr-bad{background:#ffe8e8;border-color:#e08b8b;color:#a12b2b}.rr-ltr-ok{color:#176447}"
    +'.rr-pulse{animation:rrpulse 1s infinite}@keyframes rrpulse{50%{opacity:.55}}'
    +'.rr-chip{display:inline-block;border-radius:999px;padding:2px 10px;font-size:13px;font-weight:800}.rr-redo-tag{background:#dc2626;color:#fff}'
    +'.rr-open{border-radius:14px;padding:8px 12px;font-weight:800;margin:6px 0}.rr-open:empty{display:none}.rr-open-yes{background:#e3f6e8;color:#14532d}.rr-open-no{background:#f1f1f6;color:#40405a}'
    +'.rr-menu-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;background:#fff;border:2px solid #e1dcfb;border-radius:14px;padding:8px 12px;margin:8px 0}'
    +'.rr-passage{font-family:"Mekorot Rashi",serif;font-size:30px;line-height:1.85;display:block;width:100%;white-space:pre-wrap;text-align:right;padding:16px 20px;background:white;border-radius:18px;border:2px solid #c9bff5}'
    +'.rr-vayeira-title{font-size:24px;font-weight:800;margin:10px 0}.rr-vayeira-select{font-size:18px;min-height:44px;padding:8px;border-radius:9px}';
  function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  // The teacher's marks: the Rashi text with the letters marked "not recognized" in red, the points and which parts were perfect.
  function reviewBlock(review,passage){
    const LM=root.B3RashiLetterMarks,box=el('div','rr-review');
    if(!review||!LM)return null;
    const missed=new Set(review.missed||[]);
    const text=el('div',passage?'rr-words':'rr-words');text.setAttribute('dir','rtl');text.setAttribute('lang','he');
    let offset=0;
    const wordBox=passage?el('span','rr-passage'):null;
    for(const w of review.words||[]){
      const tk=LM.tokenize(w),holder=passage?wordBox:el('span','rr-word');
      if(passage&&holder.childNodes.length)holder.append(' ');
      tk.words.forEach((word,wi)=>{
        if(wi)holder.append(' ');
        for(const p of word){
          if(!p.letter){holder.append(p.text);continue;}
          if(missed.has(p.i+offset)){const m=el('span','rr-miss',p.text);m.title='Not read right';holder.append(m);}else holder.append(p.text);
        }
      });
      offset+=tk.total;
      if(!passage)text.append(holder);
    }
    if(passage)text.append(wordBox);
    const parts=el('div','rr-parts');
    (review.partsClean||[]).forEach((ok,k)=>parts.append(el('span','rr-part '+(ok?'rr-part-ok':'rr-part-bad'),'Part '+(k+1)+(ok?' ✅ perfect':' ❌ a letter was missed'))));
    box.append(el('h3',null,'You earned '+review.points+' of 5 points'),parts,text,
      el('p','rr-legend',review.missed&&review.missed.length?"Letters in red: you didn't read these right.":'You read every letter right. Great reading!'));
    return box;
  }
  let letterScores=null,letterScoresAt=0,letterScoresPromise=null;
  async function loadLetterScores(){
    if(cfg.isPreview())return null;
    if(letterScoresPromise)return letterScoresPromise;
    if(letterScores&&Date.now()-letterScoresAt<STATUS_CACHE_MS)return letterScores;
    letterScoresPromise=(async()=>{
      try{
        const res=await fetch(API_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+await idToken()},body:JSON.stringify({action:'rashi-student-letters'})});
        const data=await res.json().catch(()=>({}));
        if(!res.ok)throw new Error(data.error||'Could not load your letter scores.');
        letterScores=data;letterScoresAt=Date.now();
      }catch(err){console.warn('Rashi letter scores unavailable',err);letterScores=null;}
      finally{letterScoresPromise=null;}
      return letterScores;
    })();
    return letterScoresPromise;
  }
  function lettersBlock(data){
    const LM=root.B3RashiLetterMarks;
    if(!data||!LM||!data.readings)return null;
    const box=el('div','rr-review');
    const rows=LM.LETTER_KEYS.map(k=>({k,row:data.letters&&data.letters[k],pct:LM.letterPct(data.letters&&data.letters[k])})).filter(r=>r.pct!=null);
    const need=rows.filter(r=>r.pct<100).sort((a,b)=>a.pct-b.pct);
    box.append(el('h3',null,'📊 My letters'),el('p','rr-legend',need.length?'Letters to practice (from '+data.readings+' graded reading'+(data.readings===1?'':'s')+')':'You read every letter right in your '+data.readings+' graded reading'+(data.readings===1?'':'s')+'. Amazing!'));
    const grid=el('div','rr-letters');
    (need.length?need:rows).forEach(r=>{const t=el('div','rr-ltr '+(r.pct<100?'rr-ltr-bad':'rr-ltr-ok'));t.append(el('b',null,r.k),el('span',null,r.pct+'% ('+(r.row.seen-r.row.missed)+'/'+r.row.seen+')'));grid.append(t);});
    box.append(grid);
    return box;
  }
  function ensureScreen(){
    if(ui)return ui;
    const style=document.createElement('style');style.textContent=CSS;document.head.appendChild(style);
    const card=el('div','card');card.id='recordScreen';card.style.display='none';
    ui={card,title:el('h2',null,'🎤 Read Your Words!'),sub:el('p','rr-sub'),quota:el('p','rr-note'),openNote:el('p','rr-open'),words:el('div','rr-words'),banner:el('div','rr-banner'),
      review:el('div'),letters:el('div'),timer:el('div','rr-timer hidden'),controls:el('div','rr-row'),msg:el('div','rr-msg'),audio:null,
      note:el('p','rr-note','Sending costs '+POINTS+' points. After your teacher listens you earn up to 5 points: 1 for each fifth of the reading with every letter read right.'),footer:el('div','rr-row')};
    ui.words.setAttribute('dir','rtl');ui.words.setAttribute('lang','he');ui.msg.setAttribute('role','status');ui.msg.setAttribute('aria-live','polite');
    card.append(ui.title,ui.sub,ui.openNote,ui.quota,ui.words,ui.banner,ui.review,ui.letters,ui.timer,ui.controls,ui.msg,ui.note,ui.footer);
    const anchor=document.getElementById('closedScreen');
    (anchor&&anchor.parentNode?anchor.parentNode:document.body).insertBefore(card,anchor||null);
    return ui;
  }
  function button(label,cls,onclick){const b=el('button','btn '+(cls||''),label);b.type='button';b.onclick=onclick;return b;}
  function stopTracks(){if(session&&session.stream){session.stream.getTracks().forEach(t=>t.stop());session.stream=null;}}
  function clearTimer(){if(session&&session.tick){clearInterval(session.tick);session.tick=null;}}
  function dropAudio(){if(session){if(session.player){session.player.pause();session.player=null;}if(session.url){URL.revokeObjectURL(session.url);session.url=null;}}}
  function hasUnsent(){return !!(session&&session.blob&&canRecord(effStatus(session.id)));}

  function render(){
    const u=ensureScreen(),s=session;if(!s)return;
    const status=effStatus(s.id),b=bannerFor(status,statusMap&&statusMap[s.id]);
    u.sub.textContent=s.label||'';
    u.title.textContent=isPassageId(s.id)?'🎤 Read This Rashi!':'🎤 Read Your Words!';
    u.quota.textContent=sendOpen(s.id)?'Readings sent today: '+dailyCount+' / '+dailyLimit:'';
    u.openNote.className='rr-open '+(sendOpen(s.id)?'rr-open-yes':'rr-open-no');
    u.openNote.textContent=cfg.isPreview()?'':sendOpen(s.id)?'✅ Open for sending — you can send this reading to your teacher':'🎧 Practice only — your teacher has not opened this for sending yet. You can still record and listen as much as you like.';
    u.words.replaceChildren(...s.words.map(w=>el('span',isPassageId(s.id)?'rr-passage':'rr-word',w)));
    u.banner.className='rr-banner '+b.cls;u.banner.textContent=b.icon+' '+b.text;
    const result=statusMap?.[s.id];
    // Opening a graded reading counts as seeing it: clear its badge on the home page.
    if(!cfg.isPreview()&&result&&root.B3GradeSeen&&root.B3GradeAlerts){
      const note=root.B3GradeAlerts.rashiSeen(s.id,result,Date.now());
      if(note&&!openedNotes[note.key+'|'+note.value.sig]){openedNotes[note.key+'|'+note.value.sig]=1;root.B3GradeSeen.markOpened(root.B3GradeSeen.studentId(),[note]);}
    }
    if(result&&result.grade!=null&&status==='approved')u.banner.textContent+=' · Grade: '+result.grade+'/100';
    if(result?.feedback)u.banner.textContent+=' · Teacher feedback: '+result.feedback;
    const passage=isPassageId(s.id),block=(status==='approved'||status==='rerecord')?reviewBlock(result&&result.review,passage):null;
    u.review.replaceChildren(...(block?[block]:[]));
    u.words.style.display=block?'none':'';
    u.letters.replaceChildren();
    if(block)loadLetterScores().then(data=>{if(session===s&&u.review.contains(block)){const lb=lettersBlock(data);u.letters.replaceChildren(...(lb?[lb]:[]));}});
    u.controls.replaceChildren();u.footer.replaceChildren();
    u.timer.classList.toggle('hidden',s.state!=='recording');
    u.note.classList.toggle('hidden',status==='approved');
    if(cfg.isPreview()){
      u.controls.append(el('p','rr-note','Preview only — students record here. Nothing is saved.'));
    }else if(dailyFull()&&sendOpen(s.id)){
      u.controls.append(el('p','rr-note','You completed your 3 Rashi readings for today. Come back tomorrow!'));
    }else if(!canRecord(status)){
      // pending or approved: nothing more to do for this section
    }else if(s.state==='recording'){
      u.controls.append(button('⏹ Stop','rr-big rr-rec',stopRecording));
    }else if(s.blob){
      u.controls.append(button(s.playing?'⏸ Pause':'▶ Play','',togglePlay),button('🔁 Rerecord','gold',rerecord));
      if(sendOpen(s.id))u.controls.append(button(s.sending?'Sending…':'📤 Submit','rr-big',submit));
      else u.controls.append(el('span','rr-chip rr-open-no','🎧 Practice only'));
      if(s.sending)u.controls.querySelectorAll('button').forEach(x=>x.disabled=true);
    }else{
      u.controls.append(button('🎤 Record Reading','rr-big rr-rec',startRecording));
    }
    const done=status==='pending'||status==='approved'||cfg.isPreview();
    if(s.onDone)u.footer.append(button(done?'Continue →':'Skip for now →','gold',()=>leave(s.onDone)));
    u.footer.append(button(s.back?'⬅ All readings':'⬅ Menu','gold',()=>leave(s.back||cfg.onBack)));
  }
  function setMsg(text,isErr){const u=ensureScreen();u.msg.textContent=text||'';u.msg.className='rr-msg'+(isErr?' rr-err':'');}

  async function startRecording(){
    const s=session;if(!s||s.state==='recording'||(dailyFull()&&sendOpen(s.id)))return;
    setMsg('');
    if(!(root.navigator&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)||!root.MediaRecorder){setMsg('This device cannot record. Ask your teacher for help.',true);return;}
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(session!==s){stream.getTracks().forEach(t=>t.stop());return;}
      const mime=pickMime(),rec=new MediaRecorder(stream,mime?{mimeType:mime,audioBitsPerSecond:48000}:undefined);
      const chunks=[];s.stream=stream;s.rec=rec;s.startedAt=Date.now();s.state='recording';
      rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
      rec.onstop=()=>{
        stopTracks();clearTimer();
        const ms=Date.now()-s.startedAt;
        if(session!==s)return;
        s.state='idle';
        if(ms<MIN_MS){setMsg('That was very short. Tap Record and read all the words.',true);render();return;}
        s.blob=new Blob(chunks,{type:rec.mimeType||mime||'audio/webm'});s.durationMs=ms;
        dropAudio();s.url=URL.createObjectURL(s.blob);
        setMsg('Listen to your reading, then tap Submit.');render();
      };
      rec.start(1000);
      s.tick=setInterval(()=>{const ms=Date.now()-s.startedAt;ensureScreen().timer.textContent='● '+formatTime(ms);if(ms>=MAX_MS)stopRecording();},250);
      ensureScreen().timer.textContent='● 0:00';
      setMsg('Recording… read the words, then tap Stop.');render();
    }catch(err){console.warn(err);setMsg('Please allow the microphone so you can record.',true);}
  }
  function stopRecording(){const s=session;if(s&&s.rec&&s.state==='recording'){try{s.rec.stop();}catch(_){}}}
  function togglePlay(){
    const s=session;if(!s||!s.url)return;
    if(!s.player){s.player=new Audio(s.url);s.player.onended=()=>{s.playing=false;render();};}
    if(s.playing){s.player.pause();s.playing=false;}else{s.player.play().catch(()=>setMsg('Could not play the recording.',true));s.playing=true;}
    render();
  }
  function rerecord(){
    const s=session;if(!s||s.sending)return;
    dropAudio();s.blob=null;s.playing=false;s.state='idle';setMsg('');render();
  }
  async function submit(){
    const s=session;if(!s||!s.blob||s.sending||!sendOpen(s.id))return;       // one send at a time (no double-click); practice-only sections cannot be sent
    s.sending=true;setMsg('Sending your recording…');render();
    try{
      const out=await sendRecording(s.id,s.words,s.blob,s.durationMs);
      statusMap=statusMap||{};statusMap[s.id]={status:out.status||'pending'};
      if(out.dailyCount!=null)dailyCount=Number(out.dailyCount);
      else if(!out.alreadySubmitted)dailyCount=Math.min(dailyLimit,dailyCount+1);
      dailyDate=todayNY();statusAt=Date.now();
      s.blob=null;dropAudio();s.playing=false;
      setMsg(out.alreadySubmitted?'This reading was already sent.':'Sent! Now your teacher will listen.');
    }catch(err){
      // keep the recording so he can simply press Submit again
      if(err&&/not opened this for sending/.test(err.message||'')){openMap[s.id]=false;setMsg(err.message,true);return;}
      const limitHit=err&&/3 Rashi readings/.test(err.message||'');
      if(limitHit){dailyCount=dailyLimit;dailyDate=todayNY();}
      setMsg((err&&err.message?err.message:'Could not send.')+(limitHit?'':' Your recording is still saved here — tap Submit to try again.'),true);
    }finally{s.sending=false;if(session===s)render();}
  }
  function leave(next){
    if(hasUnsent()&&!root.confirm('Your recording has not been sent yet. Leave without sending it?'))return;
    stopTracks();clearTimer();dropAudio();session=null;
    if(ui)ui.card.style.display='none';
    if(next)next();
  }

  /* ---------- public ---------- */
  async function open(section,onDone,back){
    const u=ensureScreen();
    cfg.hideOthers();
    if(hub)hub.style.display='none';
    if(session)leave();
    session={id:section.id,label:section.label,words:(section.words||[]).slice(),onDone,back,state:'idle',blob:null};
    u.card.style.display='block';render();setMsg('Checking…');
    await loadStatus(false);
    if(session&&session.id===section.id){setMsg('');render();}
  }
  // After finishing a section: show the recording screen unless it is already sent.
  async function offer(section,onDone){
    if(cfg.isPreview()||(root.B3Guest&&root.B3Guest.isGuest&&root.B3Guest.isGuest())){onDone&&onDone();return;}
    await loadStatus(false);
    // Practice-only sections are not pushed at the boy after a lesson; he can still record them from "Reading with Mic".
    if(!sendOpen(section.id)||dailyFull()||!canRecord(statusOf(section.id))){onDone&&onDone();return;}
    return open(section,onDone);
  }
  // "Reading with Mic" page: every section is a choice, each with its status.
  // Green / grey-with-a-lock colours on the section rows, and the teacher's "Choose what's open" mode (shared/open-for-sending-ui.js).
  let ofs=null,ofsItems=[],ofsUni=[],ofsScope='what is shown';
  function ofsMount(parent,before,items,uni,scope){
    const B=root.B3OpenForSending;if(!B||!parent)return;
    const classId=cfg.teacherClassId?cfg.teacherClassId():'',teacher=!!(cfg.isPreview()&&classId);
    if(cfg.isPreview()&&!teacher)return;
    ofsItems=items;ofsUni=uni;ofsScope=scope;
    if(!ofs){
      const base={getItems:()=>ofsItems,universe:()=>ofsUni,scopeLabel:()=>ofsScope,controlStyle:'wide'};
      ofs=B.create(teacher?Object.assign(base,{mode:'teacher',classId,className:(/^(et|wt)$/.test(classId)?'B3 ':'')+classId.toUpperCase(),call:B.teacherCall(classId),students:()=>B.loadRoster(classId)}):Object.assign(base,{mode:'student'}));
    }
    parent.insertBefore(ofs.el,before&&before.parentNode===parent?before:null);
    if(teacher)ofs.paint();else ofs.setStatus({all:false,rules:Object.keys(openMap).filter(id=>openMap[id]===true).map(id=>'r:'+id)});
  }
  let hub=null;
  async function openHub(sections){
    if(root.B3Guest&&root.B3Guest.isGuest&&root.B3Guest.isGuest()){if(root.B3Guest.unlock)root.B3Guest.unlock('Sign in to unlock','Sign in to record your reading and earn points.');return;}
    ensureScreen();
    if(session)leave();
    cfg.hideOthers();
    if(!hub){hub=el('div','card');hub.id='recordHub';hub.style.textAlign='center';ui.card.parentNode.insertBefore(hub,ui.card);}
    hub.style.display='block';
    hub.replaceChildren(el('h2',null,'🎤 Reading with Mic'),el('p','rr-sub','Pick a set of Rashi words, read them out loud, and send it to your teacher. Sending a reading costs '+POINTS+' points, and you earn up to 5 back (1 for each fifth read perfectly).'));
    const list=el('div'),rows=sections.map(sec=>{
      const row=el('div','rr-menu-row'),name=el('strong',null,sec.label),chip=el('span','rr-chip','…'),openChip=el('span','rr-chip',''),go=button('🎤 Record','',()=>open(sec,()=>openHub(sections),()=>openHub(sections)));
      row.append(name,openChip,chip,go);list.append(row);return {sec,chip,openChip,go,row};});
    hub.append(list,el('p','rr-note','Readings today: '+dailyCount+' / '+dailyLimit),button('⬅ Menu','gold',()=>{hub.style.display='none';cfg.onBack();}));
    const map=cfg.isPreview()?{}:await loadStatus(false);
    ofsMount(hub,list,rows.map(r=>({el:r.row,rule:'r:'+r.sec.id})),rows.map(r=>'r:'+r.sec.id),'these sections');
    rows.forEach(r=>{const isOpen=sendOpen(r.sec.id);if(!cfg.isPreview()){r.openChip.textContent=isOpen?'✅ Open for sending':'🎧 Practice only';r.openChip.className='rr-chip '+(isOpen?'rr-open-yes':'rr-open-no');}
      if(dailyFull()&&isOpen)r.go.disabled=true;const e=map[r.sec.id],st=e&&e.canRerecord&&e.status==='approved'?'rerecord':(e&&e.status)||'none',b=bannerFor(st,e);
      r.chip.textContent=st==='none'?'Not recorded yet':b.icon+' '+b.text;r.chip.className='rr-chip '+b.cls;
      if(st==='pending'||st==='approved')r.go.textContent='View';else if(st==='rerecord')r.go.textContent=e&&e.redo?'↩ Redo — record again':'🔁 Record again';
      // A redo goes to the top of the list with a red tag.
      if(e&&e.redo===true){r.row.prepend(el('span','rr-chip rr-redo-tag','↩ Redo'));list.prepend(r.row);}
      // A graded reading can always be opened to see the teacher's marks, even when today's 3 readings are used up.
      if(e&&e.review&&(st==='approved'||st==='rerecord')&&r.go.textContent!=='View'){
        const see=button('👀 See my marks','gold',()=>open(r.sec,()=>openHub(sections),()=>openHub(sections)));r.go.before(see);}
    });
  }
  
  // A standalone passage browser for one parsha. Each source Rashi has its own record ID and status.
  const openVayeiraHub=()=>openParshaHub('vayeira');
  async function openParshaHub(key){
    const book=PARSHA_HUBS[key];if(!book)return;
    if(root.B3Guest&&root.B3Guest.isGuest&&root.B3Guest.isGuest()){
      root.B3Guest.unlock?.('Sign in to unlock','Sign in to record your Rashi reading.');return;
    }
    ensureScreen();
    if(session&&hasUnsent()&&!root.confirm('Your recording has not been sent yet. Leave without sending it?'))return;
    if(session)leave();
    cfg.hideOthers();
    if(!hub){hub=el('div','card');hub.id='recordHub';hub.style.textAlign='center';ui.card.parentNode.insertBefore(hub,ui.card);}
    hub.style.display='block';
    hub.replaceChildren(el('h2','rr-vayeira-title','📖 '+book.name+' — Rashi Readings'),el('p','rr-sub','Pick a perek and a Rashi, then record yourself reading it.'));
    const msg=el('p','rr-note','Loading passages…');hub.append(msg);
    try{
      if(!catalogPromises[key])catalogPromises[key]=fetch(book.file).then(r=>{if(!r.ok)throw Error('Could not load Rashis.');return r.json();}).catch(e=>{catalogPromises[key]=null;throw e;});
      const data=await catalogPromises[key];
      if(!hub||hub.style.display==='none')return;
      const map=cfg.isPreview()?{}:await loadStatus(false);
      const sections=data.passages||[];
      msg.remove();
      const quota=el('p','rr-note','Readings today: '+dailyCount+' / '+dailyLimit),select=el('select','rr-vayeira-select');
      select.setAttribute('aria-label','Choose perek');
      [...new Set(sections.map(p=>p.perek))].forEach(p=>{const op=el('option',null,'Perek '+p);op.value=String(p);select.append(op);});
      const list=el('div');
      function show(){
        list.replaceChildren();
        const shown=[];
        sections.filter(p=>String(p.perek)===select.value).sort((a,b)=>(map[b.id]?.redo===true)-(map[a.id]?.redo===true)).forEach(p=>{
          const status=map[p.id]?.status||'none',redo=map[p.id]?.redo===true,row=el('div','rr-menu-row');
          const details=el('div'),name=el('strong',null,'Perek '+p.perek+', Pasuk '+p.pasuk),preview=el('div','rr-note',p.text.slice(0,110)+(p.text.length>110?'…':''));
          preview.setAttribute('dir','rtl');preview.setAttribute('lang','he');details.append(name,preview);
          if(!cfg.isPreview()){const isOpen=sendOpen(p.id);details.append(el('span','rr-chip '+(isOpen?'rr-open-yes':'rr-open-no'),isOpen?'✅ Open for sending':'🎧 Practice only'));}
          if(redo)details.prepend(el('span','rr-chip rr-redo-tag','↩ Redo'));
          const go=button(status==='pending'?'⏳ Waiting':redo?'↩ Redo — record again':status==='approved'?'✅ View':'🎤 Record Reading','',()=>open({id:p.id,label:book.name+' · '+p.perek+':'+p.pasuk,words:[p.text]},()=>openParshaHub(key),()=>openParshaHub(key)));
          if(dailyFull()&&sendOpen(p.id)&&status!=='pending'&&status!=='approved')go.disabled=true;
          row.append(details,go);list.append(row);shown.push({el:row,rule:'r:'+p.id});
        });
        ofsMount(hub,quota,shown,sections.map(p=>'r:'+p.id),'Perek '+select.value);
      }
      select.onchange=show;
      hub.append(quota,select,list,button('⬅ Menu','gold',()=>{hub.style.display='none';cfg.onBack();}));
      show();
    }catch(err){msg.textContent=err.message||'Could not load the Rashi passages.';}
  }

  function hideHub(){if(hub)hub.style.display='none';}
  function init(options){cfg=Object.assign(cfg,options||{});}
  function reset(){statusMap=null;statusAt=0;dailyCount=0;dailyDate='';letterScores=null;}
  return {init,open,offer,openHub,openVayeiraHub,openParshaHub,isPassageId,PARSHA_HUBS,hideHub,loadStatus,reset,canRecord,bannerFor,formatTime,POINTS,MAX_MS,MIN_MS};
});
