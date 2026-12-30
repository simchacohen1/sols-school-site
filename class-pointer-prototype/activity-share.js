'use strict';
/* Class-scoped activity sharing: keep a student on his learning page for
   screen requests and teacher-controlled individual whiteboards.
   Browser screen capture always requires an explicit student click. */
(async function(){
  if(window.__classPointerActivityShareLoaded)return;
  // Staging runs this like live: classPointerShareAuth and the session rules are deployed to the staging project,
  // and the staging build already points the endpoints below at it.
  window.__classPointerActivityShareLoaded=true;
  // The student classroom already has its working central share control in Screens mode.
  // Do not cover it with a second floating share prompt.
  if(/\/class-pointer-prototype\/classroom\.html$/.test(location.pathname))return;
  const src=document.currentScript?.src||'';
  const root=new URL('../',src);
  const persistentShareWindow=new URL(location.href).searchParams.get('pointerShare')==='1';
  const presentationView=/\/class-pointer-prototype\/student-view\.html$/.test(location.pathname);
  // ---------- "Your teacher or principal may view your SOLS Tools screen." (#1587, 27 Dec 2026) ----------
  // One small line in its own strip along the bottom of every signed-in boy's page, from the moment the page opens. It says "may", and it is the
  // same whether or not anybody is looking: it used to come and go with Student Screens, and each time the page changed height and jumped to its
  // top in the middle of a game. Nothing here depends on the teacher. The live picture (live-mirror-student.js) starts only with this line on the page.
  const NOTICE_H=26;   // the same strip as "You are showing the class" (student-present.js), so that tag does not move the page either
  const screenNotice=(()=>{
    const TEXT='Your teacher or principal may view your SOLS Tools screen.',own={};
    let note=null,style=null;
    const signedIn=()=>{try{return !!sessionStorage.getItem('b3Games_studentId')}catch{return false}};
    // The page scrolls inside <body> while the strip is there. A page that asks the window to scroll means its own content.
    function forwardScroll(on){
      for(const name of ['scrollTo','scrollBy','scroll']){
        if(on){if(own[name]||typeof window[name]!=='function')continue;own[name]=window[name];window[name]=(...a)=>document.body[name](...a)}
        else if(own[name]){window[name]=own[name];delete own[name]}
      }
      window[on?'addEventListener':'removeEventListener']?.('keydown',scrollKeys);
    }
    // Page Down, the arrows and the space bar scroll the page, as they did before (the browser would try the window, which does not scroll now).
    function scrollKeys(e){
      const b=document.body;
      if(e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||(e.target!==b&&e.target!==document.documentElement)||getComputedStyle(b).overflowY!=='auto')return;
      const page=b.clientHeight*.875,by={ArrowDown:40,ArrowUp:-40,PageDown:page,PageUp:-page,' ':e.shiftKey?-page:page,Home:-b.scrollHeight,End:b.scrollHeight}[e.key];
      if(!by||b.scrollHeight<=b.clientHeight)return;
      e.preventDefault();b.scrollBy({top:by});
    }
    function show(){
      if(note&&note.isConnected!==false)return;
      const html=document.documentElement;if(!html||typeof html.appendChild!=='function')return;
      const at=document.scrollingElement?.scrollTop||0;
      note=document.createElement('div');note.id='cpMirrorNote';note.className='rr-block ftt-mirror-hide';note.setAttribute('role','note');note.textContent=TEXT;
      note.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:2px;z-index:2147483642;box-sizing:border-box;height:22px;max-width:calc(100vw - 12px);white-space:nowrap;padding:0 min(10px,1.5vw);border-radius:999px;background:#1e293b;color:#fff;font:600 clamp(9px,2.65vw,12.5px)/22px system-ui,sans-serif;pointer-events:none';
      if(!style){
        style=document.createElement('style');style.id='cpMirrorReserve';
        style.textContent='@media screen{html{overflow:hidden!important;height:100%!important}body{height:calc(100% - '+NOTICE_H+'px)!important;min-height:0!important;max-height:calc(100% - '+NOTICE_H+'px)!important;overflow:auto!important;box-sizing:border-box!important}'+
          // Class Pointer's own full-window layers keep the strip free too (a plain edge under their content), so the line covers none of their buttons.
          '#fttEmbeddedPointerStage,#fttPresentOverlay,#cpIaView,#fttTeacherLessonOverlay:not([style*="position: relative"]){border-bottom:'+NOTICE_H+'px solid #e8eef7!important;box-sizing:border-box!important}}'+
          '@media print{#cpMirrorNote{display:none!important}}';
      }
      (document.head||html).appendChild(style);
      // Child of <html>, not <body>: some pages hide every body child while a login gate is up, and the boy must still see the line.
      html.appendChild(note);forwardScroll(true);if(at&&document.body)document.body.scrollTop=at;
    }
    function hide(){if(note){note.remove();note=null}if(style){style.remove();style=null}forwardScroll(false)}
    return{show,sync:()=>{try{signedIn()?show():hide()}catch{}}};
  })();
  if(!persistentShareWindow&&!presentationView){
    window.ClassPointerScreenNotice=screenNotice;
    const topPage=(()=>{try{return window.top===window}catch{return false}})();   // a page inside a frame: the page around it has the line
    // He signs in or out on the same page: this follows the sign-in only.
    if(topPage)screenNotice.sync();
    if(topPage&&typeof setInterval==='function'){const timer=setInterval(screenNotice.sync,1000);timer?.unref?.()}
  }
  const endpoint='https://us-central1-b3-games.cloudfunctions.net/classPointerShareAuth';
  const studentAuth='https://us-central1-b3-games.cloudfunctions.net/funTorahStudentAuth';
  const ws='b3-2026';
  // Failure log: which reason a boy hits when he cannot connect, and for how long. See link-log.js for exactly what is sent
  // (no name, no student id, no passcode, no IP address). If link-log.js does not load, nothing is logged and nothing else changes.
  let linkTracker=null,logClass='';
  const logAnon=(()=>{try{return Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(16).padStart(2,'0')).join('')}catch{return 'anon'+Math.random().toString(16).slice(2,10)}})();
  function startLinkLog(){
    try{
      const lib=window.ClassPointerLinkLog;if(!lib||linkTracker||persistentShareWindow)return;
      const version=(()=>{try{return new URL(src).searchParams.get('v')||''}catch{return ''}})().slice(0,24);
      const browser=lib.browserFamily();
      linkTracker=lib.createTracker({
        meta:()=>({cls:/^[A-Za-z0-9_-]{1,100}$/.test(logClass)?logClass:'unknown',anon:logAnon,v:version,ua:browser.ua,mobile:browser.mobile}),
        send:record=>{try{fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({action:'linkLog'},record)),keepalive:true}).catch(()=>{})}catch{}}
      });
      if(typeof setInterval==='function'){const timer=setInterval(()=>linkTracker.tick(),15000);timer?.unref?.()}
      window.addEventListener('pagehide',()=>linkTracker?.hide());
    }catch{/* logging must never break the page */}
  }
  function linkNote(kind,text){
    try{if(!linkTracker)return;if(kind==='ok')linkTracker.connected();else linkTracker.note(window.ClassPointerLinkLog.codeFor(kind,text))}catch{}
  }
  const load=(url)=>new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=url;script.onload=resolve;script.onerror=reject;
    document.head.appendChild(script);
  });
  // <script-retry>
  // Class Pointer's own scripts (polls, whiteboard, tools) are tried up to 3 times with a short wait, like the Firebase fallback. If one still
  // cannot load it is remembered in classPointerScriptFailures, and the page tells the teacher (see reportScriptFailures) so he knows which boy
  // cannot get polls. A failed script never stops the rest of the page.
  const classPointerScriptFailures=[];
  const loadRetry=async(url,waits=[1000,2500])=>{
    for(let attempt=0;;attempt++){
      try{return await load(attempt?url+(url.includes('?')?'&':'?')+'retry='+attempt:url)}
      catch(error){
        if(attempt>=waits.length){
          const name=(String(url).split('?')[0].split('/').pop()||'').toLowerCase();
          if(/^[a-z0-9.-]+\.js$/.test(name)&&!classPointerScriptFailures.includes(name))classPointerScriptFailures.push(name);
          throw error;
        }
        await new Promise(r=>setTimeout(r,waits[attempt]));
      }
    }
  };
  // </script-retry>
  // Tells the teacher which of Class Pointer's scripts could not load on this page. Called after loading and again each time the class connection
  // is admitted (a reconnect is a new connection), so the teacher always has the current answer.
  const reportScriptFailures=()=>{try{if(classPointerScriptFailures.length)window.ClassPointerBridge?.sendTeacher?.({type:'scripts-failed',scripts:classPointerScriptFailures.slice(0,8)})}catch{}};
  // Our own identical copy first (home filters block gstatic.com, 21 Dec 2026); Firebase's own copy only if ours fails.
  const loadFb=(file)=>load(new URL('vendor/firebase/12.15.0/'+file,root).href).catch(()=>load('https://www.gstatic.com/firebasejs/12.15.0/'+file));
  // Connection settings for the PeerJS server (our own server when healthy, else the free public one). Never blocks for long:
  // if the settings file cannot load or the check hangs, the page carries on with the default settings.
  const peerOptions=async(teacherSide)=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    try{
      if(!window.ClassPointerPeerOptions&&document.readyState)await Promise.race([load(new URL('class-pointer-prototype/peer-config.js?v=20261206-noflip1',root).href).catch(()=>{}),wait(4000)]);
      await Promise.race([window.ClassPointerPeerReady,wait(4000)]);
      // The teacher's lesson record says which service he is on: go straight there.
      if(teacherSide==='ours'||teacherSide==='public')window.ClassPointerPeerUseSide?.(teacherSide);
    }catch{}
    try{return window.ClassPointerPeerOptions?.()}catch{return undefined}
  };
  // The teacher and this page can be on different connection services; after a failure the next try uses the other one.
  const flipPeerSide=()=>{try{window.ClassPointerPeerFlip?.()}catch{}};
  // A boy in two classes (for example B5 Morning and B5 Afternoon) sees a lesson from each. The highest-ranked one is his lesson, but a
  // leftover lesson whose teacher page is gone must not hold him away from the live one. A lesson whose teacher cannot be reached twice
  // in a row is skipped for 5 minutes, IF another live lesson exists (with no alternative he keeps trying it). Reaching the teacher clears it.
  const badRooms=new Map(),unreachableCount=new Map();let reevaluateLessons=()=>{};
  function noteUnreachable(room){
    try{
      const n=(unreachableCount.get(room)||0)+1;unreachableCount.set(room,n);
      if(n>=2){unreachableCount.set(room,0);badRooms.set(room,Date.now()+300000);reevaluateLessons()}
    }catch{}
  }
  function noteReached(room){unreachableCount.delete(room);badRooms.delete(room)}
  // ---------- Class connection status (shown to the student, and logged for support) ----------
  // Every step that used to fail silently now says what is wrong: "Connected to class" or "Can't connect – <reason>".
  // Good news fades after 3 seconds; a problem stays on screen. Not shown in the sharing tab.
  let linkKey='';
  // ONE small banner for everything about the class connection (never two, never stacked). Normal connecting shows nothing:
  // the banner only appears once the trouble has lasted BANNER_DELAY, and it goes away the moment the boy is connected.
  const BANNER_DELAY=5000;
  let bannerEl=null,bannerWant=null,bannerSince=0,bannerTimer=null;
  function paintBanner(){
    try{
      if(!bannerWant||persistentShareWindow||typeof document.body?.appendChild!=='function'){if(bannerEl)bannerEl.style.display='none';return}
      if(!bannerEl){
        bannerEl=document.createElement('div');bannerEl.id='fttConnectionSign';bannerEl.setAttribute('role','status');bannerEl.setAttribute('aria-live','polite');
        // A small row of its own at the very top of the page (the page flows below it), never floating over the content.
        bannerEl.style.cssText='display:none;box-sizing:border-box;width:100%;padding:6px 12px;font:700 14px/1.35 system-ui,sans-serif;color:#fff;text-align:center';
        if(typeof document.body.insertBefore==='function'&&document.body.firstChild)document.body.insertBefore(bannerEl,document.body.firstChild);else document.body.appendChild(bannerEl);
      }
      bannerEl.textContent=bannerWant.text;bannerEl.style.background=bannerWant.color;bannerEl.style.display='block';
    }catch{/* a status line must never break the page */}
  }
  // banner(text,color) = trouble right now; banner(null) = connected. keep=true: only start the clock, do not replace words already there.
  function banner(text,color,keep){
    try{
      if(!text){bannerWant=null;bannerSince=0;clearTimeout(bannerTimer);bannerTimer=null;paintBanner();return}
      if(!bannerSince)bannerSince=Date.now();
      if(!(keep&&bannerWant))bannerWant={text,color};
      const left=BANNER_DELAY-(Date.now()-bannerSince);
      if(left>0){if(!bannerTimer){bannerTimer=setTimeout(()=>{bannerTimer=null;paintBanner()},left);bannerTimer?.unref?.()}return}
      paintBanner();
    }catch{}
  }
  // What a boy reads for a problem: plain words, no technical terms. Messages that are already plain and say what to do pass through.
  const WAITING_TEACHER='Waiting for your teacher…';
  const tone=text=>text===WAITING_TEACHER?'#b45309':'#b91c1c';   // waiting is amber; real problems are red
  function friendlyLink(text){
    const t=String(text||'');
    if(/removed you|already connected|class is full|sign-in was not accepted|no internet/i.test(t))return t.replace(/ \(.*?\)/g,'').replace(/ – no internet or the school server can’t be reached\./,' – no internet. Check your Wi‑Fi.');
    // The teacher's page is gone for a moment (a drop, a refresh, a sleeping laptop): that is waiting, not a failure on the boy's side.
    if(/teacher’s lesson is not reachable|teacher’s page did not (answer|accept)/i.test(t))return WAITING_TEACHER;
    if(/not in a class/i.test(t))return 'Can’t connect – you are not in a class that is meeting now. Tell your teacher.';
    if(/PERMISSION_DENIED|passcode|401/.test(t))return 'Can’t reach your teacher’s class. Sign out and sign in again. If it keeps happening, tell your teacher.';
    return 'Can’t reach your teacher’s class right now. Trying again…';
  }
  function classLink(kind,text){
    try{
      const key=kind+'|'+text;
      window.ClassPointerLinkStatus={kind,text,at:Date.now()};
      if(key===linkKey)return;
      linkKey=key;linkNote(kind,text);
      (kind==='bad'?console.warn:console.info)('[Class Pointer] '+text);
      // Boys see plain words; the full technical text stays in the console and window.ClassPointerLinkStatus for support.
      if(kind==='ok')banner(null);
      else if(kind==='bad'){const plain=friendlyLink(text);banner(plain,tone(plain))}
      else banner('Connecting to your teacher…','#b45309',true);   // "wait": normal connecting; only the clock starts
    }catch{/* a status line must never break the page */}
  }
  // Plain-language reason for a refused request to the class server.
  function classLinkWhy(status,serverText){
    const said=String(serverText||'').slice(0,160);
    if(status===401)return 'the class server did not accept your passcode (error 401). Sign out and sign in again. If this keeps happening, tell your teacher the code: JOIN-401.';
    if(status===429)return 'too many tries. Wait a few minutes, then reload.';
    if(status===404)return 'the class connection service was not found (wrong or old link).';
    if(status>=500)return 'the class server is busy or down. It will try again.';
    if(status===403)return said||'you are not allowed in this class right now.';
    return said||'the class server refused the request ('+(status||'no answer')+').';
  }
  try{
    // The homepage may load before a boy signs in. Start listening as soon as
    // the confirmed sign-in completes, without requiring a page refresh.
    let id=sessionStorage.getItem('b3Games_studentId');
    let pin=sessionStorage.getItem('b3Games_classPin');
    if(!id||!pin){
      // Some tools initialize the student session after this deferred script runs.
      // Listen for the homepage event and for same-tab session initialization;
      // never copy student credentials into persistent cross-tab storage.
      await new Promise(resolve=>{
        const timer=setInterval(()=>{
          if(sessionStorage.getItem('b3Games_studentId')&&sessionStorage.getItem('b3Games_classPin'))finish();
        },500);
        // Stay subscribed for the lifetime of this page: pupils often leave
        // the sign-in screen open before class. A timeout loses the only
        // listener that can start their classroom connection after signing in.
        function finish(){clearInterval(timer);window.removeEventListener('fttStudentSignedIn',finish);window.removeEventListener('pagehide',finish);resolve()}
        window.addEventListener('fttStudentSignedIn',finish,{once:true});
        window.addEventListener('pagehide',finish,{once:true});
      });
      id=sessionStorage.getItem('b3Games_studentId');
      pin=sessionStorage.getItem('b3Games_classPin');
    }
    if(!id||!pin||!(/^[A-Za-z0-9_-]{1,100}$/).test(id))return;
    // Not awaited: if the log script is slow or missing, the page carries on exactly as before.
    load(new URL('class-pointer-prototype/link-log.js?v=20261202-log1',root).href).then(startLinkLog,()=>{});
    // game-gate owns Firebase startup on activity/presentation pages. Waiting
    // here prevents two app SDK loads from replacing each other's services.
    if(window.B3GameGateAuthReady)await window.B3GameGateAuthReady;
    // The sharing tab has no game-gate.js, which is what signs the student in on the activity pages. Without that
    // sign-in the database refuses to read the lesson and the student's class (the rules need a signed-in student),
    // so the tab could never start. It loads Firebase's sign-in part itself and waits for the saved sign-in below.
    let ownSignIn=false;
    if(!window.firebase?.database){
      if(!window.firebase)await loadFb('firebase-app-compat.js');
      await loadFb('firebase-database-compat.js');
      if(persistentShareWindow&&!window.firebase.auth){await loadFb('firebase-auth-compat.js');ownSignIn=true}
    }
    if(!window.B3_FIREBASE_CONFIG)await load(new URL('firebase-config.js',root).href);
    if(!firebase.apps.length)firebase.initializeApp(window.B3_FIREBASE_CONFIG);
    if(ownSignIn){
      // The saved student sign-in is restored from the browser a moment after start. Do not read anything before it
      // is back (but never wait forever).
      const auth0=firebase.auth();
      await Promise.race([
        typeof auth0.authStateReady==='function'?auth0.authStateReady():new Promise(resolve=>{const off=auth0.onAuthStateChanged(()=>{off();resolve()})}),
        new Promise(resolve=>setTimeout(resolve,8000))
      ]);
    }
    // A school-network hiccup, a busy server or a slow start must never leave this page without its Share My Screen button
    // until the boy reloads: the sign-in check and the class lookup are simply tried again (slowly, for as long as the page is open).
    // Only a clear "no" ends it.
    let scope=null;
    for(let attempt=0;!scope;attempt++){
      if(attempt&&typeof setTimeout!=='function')return;
      if(attempt)await new Promise(resolve=>setTimeout(resolve,Math.min(30000,2000*2**Math.min(attempt-1,4))));
      if(sessionStorage.getItem('b3Games_studentId')!==id)return;
      let auth;
      try{auth=await fetch(studentAuth,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'verify',studentId:id,pin}),...(typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(15000)}:{})})}
      catch{classLink('bad','Can’t connect – no internet or the school server can’t be reached.');if(typeof setTimeout!=='function')return;continue}
      if(auth.status===429||auth.status>=500){classLink('bad','Can’t reach your teacher’s class right now. Trying again…');if(typeof setTimeout!=='function')return;continue}
      if(!auth.ok||!(await auth.json().catch(()=>null))?.ok){classLink('bad','Can’t connect – your sign-in was not accepted. Sign out and sign in again.');return}
      // Use the same class resolver as the existing student dashboard.
      // It respects a selected class and never revives a removed membership.
      try{
        if(!window.FunTorahStudentClass)await load(new URL('student-class.js',root).href);
        scope=await window.FunTorahStudentClass.resolve(firebase.database(),id);
      }catch{classLink('bad','Can’t reach your teacher’s class right now. Trying again…')}
    }
    let classId=scope.classId;logClass=classId;
    let classIdSet=new Set([classId]);
    if(scope.workspaceId!==ws||!/^[A-Za-z0-9_-]{1,100}$/.test(classId||'')){classLink('bad','Can’t connect – you are not in a class that uses Class Pointer (class: '+(classId||'none')+').');return}
    function sameStudent(){return sessionStorage.getItem('b3Games_studentId')===id &&
      (!sessionStorage.getItem('b3Games_studentClass')||classIdSet.has(sessionStorage.getItem('b3Games_studentClass')))}
    // Mount the existing student whiteboard on real browser pages. Synthetic
    // auth-only tests use deliberately minimal DOM mocks without append().
    // The dedicated sharing tab only holds the screen capture: the whiteboard,
    // lesson view and class connection stay in the tab the student works in.
    if(!persistentShareWindow&&typeof document.body?.append==='function'){
    const boardStage=document.createElement('div');
    boardStage.id='fttEmbeddedPointerStage';
    boardStage.style.cssText='position:fixed;inset:0;z-index:2147483636;display:none;background:#e8eef7';
    document.body.append(boardStage);
    const boardCss=document.createElement('link');boardCss.rel='stylesheet';
    boardCss.href=new URL('class-pointer-prototype/student-boards.css?v=20261227-notice1',root).href;
    document.head.append(boardCss);
    window.ClassPointerBridge={isTeacher:false,embedded:true,embeddedStage:boardStage,
      sendTeacher:message=>{
        if(admitted&&presenceConn?.open&&latestSession?.roomId===presenceTarget){
          try{presenceConn.send(message);return true}catch{}
        }
        return false;
      },status:()=>{},callTeacher:null};
    // Shared drawing toolbar: shown only while this student shares his screen or has his whiteboard open.
    // The whiteboard's fonts (a student sees the teacher's words in the font the teacher chose).
    await loadRetry(new URL('class-pointer-prototype/classroom-core.js?v=20261230-trop1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/annotation-toolbar.js?v=20261230-trop1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/poll-core.js?v=3',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/poll.js?v=20261222-tabs1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/interactive-core.js?v=20261223-word1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/interactive-view.js?v=20261223-word1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/board-tiles-core.js?v=20261230-marks1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/board-pages-core.js?v=20261227-keep1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/student-boards.js?v=20261230-marks1',root).href).catch(()=>{});
    // Save and My files for the student's own whiteboard.
    await loadRetry(new URL('class-pointer-prototype/saved-work-core.js?v=20261215-copy1',root).href).catch(()=>{});
    await loadRetry(new URL('class-pointer-prototype/saved-work.js?v=20261227-keep1',root).href).catch(()=>{});
    reportScriptFailures();
    }
    // ---------- A student in more than one class joins whichever of his classes has a live lesson ----------
    // His class list is NOT changed: this page only listens to the lesson list of every class he is an active member
    // of, and follows the newest live lesson among them. classId then names that lesson's class, so every later request
    // (join ticket, permissions, sharing ticket) is made for the class that is actually teaching.
    async function activeClassIds(studentId,primary){
      const out=[primary];
      try{
        const memberships=(await firebase.database().ref('b3Games/students/'+studentId+'/memberships').once('value')).val()||{};
        for(const m of Object.values(memberships))
          if(m&&m.active!==false&&m.workspaceId===ws&&/^[A-Za-z0-9_-]{1,100}$/.test(m.classId||'')&&!out.includes(m.classId))out.push(m.classId);
      }catch{/* keep the one class we already know */}
      return out;
    }
    function makeSessionsSource(classIdList){
      const refs=classIdList.map(c=>[c,firebase.database().ref('b3Games/workspaces/'+ws+'/classes/'+c+'/classPointerSessions')]);
      const rowsBy={},failed=new Set(),subs=[];
      const combined=()=>{
        const out={};
        for(const [c,rows] of Object.entries(rowsBy))for(const [key,row] of Object.entries(rows||{}))if(row&&typeof row==='object')out[key]={...row,__classId:c};
        return out;
      };
      return {
        on(_event,callback,errorCallback){
          this.off();
          for(const [c,ref] of refs){
            const onValue=snapshot=>{rowsBy[c]=snapshot.val()||{};failed.delete(c);return callback({val:()=>combined()})};
            const onError=error=>{
              rowsBy[c]={};failed.add(c);
              // One class refusing (for example Class Pointer is not turned on there) must not hide a lesson in another.
              if(failed.size<refs.length)return callback({val:()=>combined()});
              errorCallback(error);
            };
            ref.on('value',onValue,onError);subs.push([ref,onValue]);
          }
        },
        off(){for(const [ref,fn] of subs.splice(0))try{ref.off('value',fn)}catch{}}
      };
    }
    const startClassIds=await activeClassIds(id,classId);classIdSet=new Set(startClassIds);
    let sessions=makeSessionsSource(startClassIds);
    const holder=document.createElement('div');
    holder.id='fttActivityScreenShare';
    // One small pill at the bottom-right edge (a spacer below keeps page content clear of it, see fttShareRoom).
    holder.style.cssText='position:fixed;right:8px;bottom:6px;z-index:2147483640;display:none;align-items:center;gap:6px;padding:3px;border-radius:999px;background:#f8fbff;border:1px solid #2563eb;box-shadow:0 2px 10px #15284655;font:700 13px system-ui,sans-serif';
    const btn=document.createElement('button');btn.type='button';btn.textContent='🖥 Share My Screen';
    // The sharing tab is for young students: one big button, almost no words. After the sharing tab itself is refreshed
    // the capture is gone (a browser ends it when its page reloads), so the button reads Resume sharing.
    const BTN_BASE=persistentShareWindow
      ?'background:#1d4ed8;color:#fff;border:0;border-radius:18px;padding:26px 34px;width:100%;cursor:pointer;font:800 30px system-ui,sans-serif'
      :'background:#1d4ed8;color:#fff;border:0;border-radius:999px;padding:5px 12px;cursor:pointer;font:700 13px system-ui,sans-serif';
    const BTN_RESUME=BTN_BASE;
    btn.style.cssText=BTN_BASE;
    const label=document.createElement('span');label.setAttribute('role','status');label.style.cssText='font-size:12px;color:#1e3a8a;max-width:190px';
    const IDLE_TEXT=persistentShareWindow?'':'Click to show your teacher your screen. Choose Entire Screen.';label.textContent=IDLE_TEXT;
    label.hidden=true;   // only real messages are shown (see syncLabel)
    // Screen-sharing errors must never send a student into the retired Pointer page.
    const fallback=document.createElement('button');fallback.type='button';
    fallback.textContent='Try again';fallback.hidden=true;
    fallback.style.cssText='border:1px solid #1d4ed8;background:white;color:#1d4ed8;border-radius:9px;padding:8px 10px;cursor:pointer;font:700 13px system-ui';
    fallback.addEventListener('click',()=>{if(persistentShareWindow)void beginShare();else openHolder()});
    holder.append(btn,label,fallback);
    // The pill stays small: long explanations (idle hint, "you're sharing") are not shown, only real messages are.
    const QUIET_LABELS=new Set(['',IDLE_TEXT,'✅ Your teacher can see your screen. Stay on this page: leaving it stops sharing.','📺 You’re sharing your screen. Keep working here.']);
    const syncLabel=()=>{if(!persistentShareWindow){const quiet=QUIET_LABELS.has(label.textContent);label.hidden=quiet;if(quiet&&label.textContent)btn.title=label.textContent}};
    if(!persistentShareWindow&&typeof MutationObserver==='function'){try{new MutationObserver(syncLabel).observe(label,{childList:true,characterData:true,subtree:true});syncLabel()}catch{}}
    const shareArea=persistentShareWindow&&typeof document.querySelector==='function'?document.querySelector('#fttShareControlArea'):null;
    if(shareArea){
      // Plain and centred: the page itself is the control. The start-up placeholder button (see student-share-window.html)
      // stays until this control is actually shown (setHolderDisplay), so there is never a moment with no button.
      holder.style.cssText='position:static;display:none;justify-content:center;align-items:center;flex-wrap:wrap;gap:12px;width:100%;padding:0;border:0;background:none;box-shadow:none;font:700 20px system-ui,sans-serif';
      shareArea.appendChild(holder);
    }
    else{
      document.body.appendChild(holder);
      // Room for the pill: an empty strip at the end of the page, present only while the pill is on screen.
      try{
        const room=document.createElement('div');room.id='fttShareRoom';room.setAttribute('aria-hidden','true');room.style.cssText='height:44px;display:none;pointer-events:none';
        document.body.appendChild(room);
        if(typeof MutationObserver==='function'){const sync=()=>{room.style.display=holder.style.display==='none'?'none':'block'};new MutationObserver(sync).observe(holder,{attributes:true,attributeFilter:['style']})}
      }catch{}
    }
    // The Share My Screen button stays hidden until the teacher asks THIS boy to share (Student Screens > Ask to share). Student Screens
    // already shows his sols.tools page without sharing. The teacher's page repeats the ask every 5 s (so a reconnect gets it); it also ends when the lesson connection closes.
    let askedToShare=false;
    // A clear prompt (not only the small corner button) so a boy who is asked cannot miss it, on whatever sols.tools page he is on.
    // It is a real dialog: it needs an answer. It says why when he cannot share yet, and is never empty while sharing is still being checked.
    let askDismissed=false,askBox=null,askBtn=null,askNote=null;
    function renderAskPrompt(){
      if(persistentShareWindow||typeof document.createElement!=='function'||typeof document.body?.appendChild!=='function')return;
      const s=holderState,busyNow=!!stream||s?.sharing===true||s?.open===true;
      if(!askedToShare||askDismissed||busyNow){if(askBox)askBox.style.display='none';return}
      if(!askBox){
        askBox=document.createElement('div');askBox.id='fttAskShareDialog';askBox.setAttribute('role','alertdialog');askBox.setAttribute('aria-label','Your teacher asked you to share your screen');
        askBox.setAttribute('data-overlap-ok','teacher asked this boy to share: a dialog that needs an answer');
        askBox.style.cssText='position:fixed;left:50%;top:14%;transform:translateX(-50%);z-index:2147483641;display:none;flex-direction:column;gap:10px;align-items:center;max-width:min(420px,92vw);padding:18px 22px;border-radius:16px;background:#fff;color:#14284b;border:2px solid #1d4ed8;box-shadow:0 10px 40px #0005;font:700 17px system-ui,sans-serif;text-align:center';
        const head=document.createElement('div');head.textContent='Your teacher asked you to share your screen';
        askNote=document.createElement('div');askNote.style.cssText='font:600 14px system-ui,sans-serif;color:#334b78';
        const row=document.createElement('div');row.style.cssText='display:flex;gap:10px;flex-wrap:wrap;justify-content:center';
        askBtn=document.createElement('button');askBtn.type='button';askBtn.textContent='🖥 Share my screen';
        askBtn.style.cssText='background:#1d4ed8;color:#fff;border:0;border-radius:999px;padding:10px 20px;cursor:pointer;font:800 16px system-ui,sans-serif';
        const notNow=document.createElement('button');notNow.type='button';notNow.textContent='Not now';
        notNow.style.cssText='background:#fff;color:#1d4ed8;border:1px solid #1d4ed8;border-radius:999px;padding:10px 16px;cursor:pointer;font:700 15px system-ui,sans-serif';
        askBtn.addEventListener('click',()=>{if(askBtn.disabled)return;askBox.style.display='none';btn.click()});
        notNow.addEventListener('click',()=>{askDismissed=true;askBox.style.display='none'});
        row.append(askBtn,notNow);askBox.append(head,askNote,row);document.body.appendChild(askBox);
      }
      const held=lessonOnAir||boardShown,ready=!!(active&&permissionReady)&&!held;
      askBtn.disabled=!ready;askBtn.style.opacity=ready?'':'.55';
      askNote.textContent=held?(lessonOnAir?'Your teacher is showing the lesson right now. You can share as soon as they stop.':'Close your whiteboard first, then share your screen.')
        :ready?'Click Share, then choose Entire Screen.'
        :permission?.screenSharingDenied===true?'Sharing is not turned on for you. Tell your teacher.'
        :'Getting ready… one moment.';
      askBox.style.display='flex';
    }
    function setAsked(on){
      on=on===true;
      if(askedToShare===on)return;askedToShare=on;
      if(!on)askDismissed=false;   // a new ask from the teacher shows the prompt again
      // The ask can arrive before this page has confirmed his permission (or after a failed check): check again now instead of waiting for a timer.
      if(on&&!permissionReady&&latestSession){try{void watchPermission(latestSession,true)}catch{}}
      try{showLinked()}catch{}
    }
    // Same switch for pages that do not hold a lesson connection (and for tests): a page script can show or hide the button.
    document.addEventListener?.('classpointer:share-ask',event=>setAsked(event?.detail?.on===true));
    let boardShown=false;   // this student's own whiteboard is on display (student-boards.js tells us)
    let lessonOnAir=false,sharePaused=false;   // teacher presenting (own tab) / told to pause by the own tab (sharing tab)
    let active=null,peer=null,call=null,stream=null,busy=false,latestSession=null,permission={},permissionKey='',permissionRequest=0,permissionReady=false;
    // permissionPending: sharing is on for the class but this boy's own permission has not been confirmed yet (being asked, or the school
    // server did not answer). The button then stays on screen, greyed, instead of vanishing: a slow check must never look like "no button".
    let permissionPending=false,oneMomentTimer=null;
    // Remembered per tab (sessionStorage survives a refresh of the same tab): this student was sharing from this tab
    // when the page was unloaded. A deliberate stop, the end of the lesson or a "no" from the teacher clear it.
    const RESUME_KEY='fttShareTabWasSharing';
    let resumeNeeded=false;
    if(persistentShareWindow){try{resumeNeeded=!!id&&sessionStorage.getItem(RESUME_KEY)===id}catch{}}
    const clearResume=()=>{try{sessionStorage.removeItem(RESUME_KEY)}catch{}};
    // In the sharing tab the real control replaces the start-up placeholder button in the same step it is shown or hidden.
    function setHolderDisplay(value){
      holder.style.display=sharePaused?'none':value;
      if(persistentShareWindow){try{document.getElementById('fttShareShell')?.remove()}catch{}}
    }
    const rememberSharing=()=>{try{sessionStorage.setItem(RESUME_KEY,id)}catch{}};
    function styleIdleButton(){
      btn.textContent=resumeNeeded?'▶ Resume sharing':'🖥 Share My Screen';
      btn.style.cssText=resumeNeeded?BTN_RESUME:BTN_BASE;
      holder.style.flexWrap=resumeNeeded?'wrap':'nowrap';
    }
    function styleSharingButton(){
      btn.textContent=persistentShareWindow?'⏹ Stop Sharing':'🔴 Sharing · Stop';btn.style.cssText=BTN_BASE;btn.style.background='#a91f37';holder.style.flexWrap='nowrap';
    }
    if(resumeNeeded){styleIdleButton();setHolderDisplay('flex')}   // right away, before the lesson record has loaded
    const SHARING_TEXT='';   // the sharing tab's title says it ("Sharing your screen"); no extra sentence
    // Shown when the browser would not open the sharing tab and this page shares by itself (see openHolder).
    const PAGE_SHARING_TEXT='✅ Your teacher can see your screen. Stay on this page: leaving it stops sharing.';
    const sharingText=()=>persistentShareWindow?SHARING_TEXT:PAGE_SHARING_TEXT;
    // ---------- Dedicated sharing tab ----------
    // Capturing inside an activity page ends the share as soon as the student opens another page.
    // So Share My Screen opens one small sharing tab (student-share-window.html) that asks for the
    // screen itself and holds the capture. The student keeps working in his own tab, which shows a
    // small "sharing" banner with Stop. The two tabs talk over a same-origin BroadcastChannel, so the
    // banner follows him from page to page. Only one sharing tab exists: it is opened by name.
    // Both tabs follow the lesson record by themselves (see "Teacher connection drops" below), so the
    // sharing tab ends its capture when the lesson ends even if the student's own tab is closed.
    const HOLDER_NAME='classPointerStudentShare';
    /* share-window-open:start */
    // Opens the sharing window by name WITHOUT ever reloading one that already exists. window.open(url, name) would
    // navigate an existing window to url, and a page reload ends a screen capture. window.open('', name) only
    // returns the existing window, which is then just brought to the front; a window that did not exist yet comes
    // back blank and is sent to the sharing page once.
    function openShareWindowOnce(win,url,name){
      let target=null;
      try{target=win.open('',name)}catch{}
      if(!target)return{win:null,existing:false};
      let existing=false;
      try{existing=/\/student-share-window\.html$/.test(String(target.location.pathname))}catch{}
      if(existing){try{target.focus?.()}catch{}return{win:target,existing:true}}
      try{target.location.href=url}catch{try{target.close?.()}catch{}return{win:null,existing:false}}
      return{win:target,existing:false};
    }
    /* share-window-open:end */
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('ftt-class-pointer-share'):null;
    // settled: this page has had its first answer about the lesson and this student's permission.
    let holderState=null,holderSeen=0,autoTried=false,settled=false;
    const tell=message=>{try{channel?.postMessage({...message,studentId:id})}catch{}};
    // Whatever the teacher presents (whiteboard, screen, PDF, webpage) comes first for everybody: while it is on, no Share My Screen
    // button is offered, and a share already running is paused (its picture stops being sent, nothing is torn down) until the teacher stops.
    function applyPause(){
      const paused=persistentShareWindow?sharePaused:lessonOnAir;
      try{stream?.getVideoTracks?.().forEach(t=>{t.enabled=!paused})}catch{}
    }
    function setPresenting(on){
      on=!!on;if(lessonOnAir===on)return;lessonOnAir=on;
      try{document.dispatchEvent(new CustomEvent('classpointer:teacher-presenting',{detail:{on}}))}catch{}
      if(persistentShareWindow)return;
      tell({type:'presenting',on});applyPause();showLinked();
    }
    const headline=persistentShareWindow&&typeof document.getElementById==='function'?document.getElementById('fttShareHeadline'):null;
    const shareLine=persistentShareWindow&&typeof document.getElementById==='function'?document.getElementById('fttShareLine'):null;
    function report(){
      if(!persistentShareWindow)return;
      // Once there is nothing to share to (lesson over, sharing turned off) this tab no longer counts as
      // open, so the student's own tab goes back to its ordinary button instead of showing Cancel.
      tell({type:'holder',open:!settled||!!stream||!!active||busy,sharing:!!stream});
      // While sharing: a title and one short line. Otherwise nothing but the big button.
      if(headline)headline.textContent=sharePaused?'Paused ⏸':stream?'Sharing your screen ✅':'';
      if(shareLine)shareLine.textContent=sharePaused?'Your teacher is presenting. Keep this tab open: sharing continues when they stop.':stream?'Keep this tab open':(settled&&permissionReady&&!active&&!resumeNeeded&&!busy?'Screen sharing is not on right now. You can close this tab.':'');
      try{document.title=(sharePaused?'⏸ Sharing paused':stream?'📺 Sharing':'Screen Share')+' · SOLS'}catch{}
    }
    // The student ended it (Stop here, Stop in his other tab, or the browser's own Stop sharing bar).
    function studentStop(){
      resumeNeeded=false;
      stop();
      if(!persistentShareWindow)return;
      tell({type:'holder',open:false,sharing:false});
      later(()=>{
        try{window.close()}catch{}
        // A browser that does not let the tab close itself must not leave a dead page: it goes back to a ready, clickable button
        // (the next Share My Screen finds this very tab and brings it forward).
        later(()=>{
          if(window.closed===true||stream||busy)return;
          busy=false;btn.disabled=false;resumeNeeded=false;clearResume();autoTried=true;styleIdleButton();status('');fallback.hidden=true;
          setHolderDisplay(active?'flex':'none');report();
        },500);
      },150);
    }
    // Tell the teacher's page now, so the screen tile goes away at once instead of waiting for a reconnect.
    function tellTeacherStopped(){if(admitted&&presenceConn?.open){try{presenceConn.send({type:'board-screen',sharing:false,from:'share-tab'})}catch{}}}
    function showLinked(){
      if(persistentShareWindow)return;
      try{renderAskPrompt()}catch{}
      const s=holderState;
      fallback.hidden=true;
      // No sharing tab could be opened, so this page is sharing by itself: keep its Stop button and its status line.
      if(stream){btn.textContent='🔴 Sharing · Stop';btn.style.background='#a91f37';holder.style.display=lessonOnAir?'none':'flex';return}
      if(s?.sharing){btn.textContent='🔴 Sharing · Stop';btn.style.background='#a91f37';label.textContent='📺 You’re sharing your screen. Keep working here.'}
      else if(s?.open){btn.textContent='✖ Cancel';btn.style.background='#64748b';label.textContent='Choose Entire Screen in the sharing tab that opened.'}
      else{btn.textContent='🖥 Share My Screen';btn.style.background='#1d4ed8';label.textContent=IDLE_TEXT}
      // A sharing tab that is open keeps its Stop / Cancel button here whatever else happens.
      // The button is on the screen whenever the teacher has allowed sharing. While the teacher is showing the lesson (it always comes
      // first) or the boy's own whiteboard is open it cannot be used yet: it stays visible but greyed, and says why, instead of vanishing.
      const offered=(active&&permissionReady&&askedToShare)||s?.open,held=!!offered&&!s?.open&&(lessonOnAir||boardShown);
      holder.style.display=offered?'flex':'none';
      if(held||busy||btn.disabled)btn.disabled=held||busy;
      if(held)label.textContent=lessonOnAir?'Your teacher is showing the lesson right now. You can share your screen as soon as they stop.':'Close your whiteboard to share your screen.';
      // Sharing is on but this boy's own permission is not confirmed yet: the button stays, greyed, instead of vanishing.
      const checking=!offered&&!active&&askedToShare&&permissionPending&&latestSession?.studentScreenSharing===true;
      btn.style.opacity=checking?'.55':'';
      if(checking){holder.style.display='flex';label.textContent='Checking with your teacher. One moment…'}
    }
    // While the student's whiteboard is on display there is no Share My Screen button (as while the teacher presents).
    // A share or a sharing tab that is already open keeps its Stop / Cancel button.
    document.addEventListener?.('classpointer:student-board',event=>{
      const on=event.detail?.on===true;if(boardShown===on)return;boardShown=on;
      try{showLinked()}catch{}
    });
    function openHolder(){
      if(busy||!active||!sameStudent()||lessonOnAir)return;
      // Opened straight from the click so the browser allows the new tab.
      const opened=openShareWindowOnce(window,new URL('class-pointer-prototype/student-share-window.html?pointerShare=1',root).href,HOLDER_NAME);
      // The browser would not open the sharing tab (pop-ups blocked): share from this page as before, so the
      // student is never left unable to share. That share ends when he leaves this page.
      if(!opened.win){void beginShare();return}
      // A sharing tab that is already open is only brought to the front (never reloaded, which would end its share).
      // This page may have just been refreshed and not heard from it yet, so ask it how it is.
      if(opened.existing){holderState=holderState||{open:true,sharing:false};holderSeen=Date.now();showLinked();tell({type:'ping'});label.textContent='Your sharing tab is already open. Click its tab to see it.';return}
      holderState={open:true,sharing:false};holderSeen=Date.now();showLinked();
    }
    if(channel){
      channel.onmessage=event=>{
        const m=event?.data;
        if(!m||typeof m!=='object'||!id)return;
        if(m.studentId!==id){
          // Another student is now signed in on this computer: the screen in front of the sharing tab is no
          // longer its own student's, so it stops and closes rather than show someone else's work under his name.
          if(persistentShareWindow&&m.type==='ping'&&typeof m.studentId==='string'&&m.studentId)studentStop();
          return;
        }
        if(persistentShareWindow){
          if(m.type==='ping')report();
          else if(m.type==='stop')studentStop();
          else if(m.type==='quality')applyQuality(m.level);
          else if(m.type==='presenting'&&typeof m.on==='boolean'&&m.on!==sharePaused){sharePaused=m.on;applyPause();setHolderDisplay(stream||active||resumeNeeded?'flex':'none');report()}
          return;
        }
        if(m.type!=='holder')return;
        if(m.open&&lessonOnAir)tell({type:'presenting',on:true});
        const wasSharing=holderState?.sharing===true;
        holderState=m.open?{open:true,sharing:m.sharing===true}:null;holderSeen=Date.now();
        // My screen is no longer shared: take the teacher's marks off this page.
        if(wasSharing&&!holderState?.sharing){
          window.ClassPointerBoards?.clearScreenMarks?.();
          tellTeacherStopped();
        }
        showLinked();
      };
      if(!persistentShareWindow){
        // Ask straight away (a new page should show the banner at once), then keep checking: a sharing
        // tab that was closed without saying goodbye stops counting after a short while.
        tell({type:'ping'});
        const pinger=typeof setInterval==='function'?setInterval(()=>{
          tell({type:'ping'});
          if(holderState?.open)tell({type:'presenting',on:lessonOnAir});
          if(holderState&&Date.now()-holderSeen>15000){const was=holderState.sharing;holderState=null;if(was)window.ClassPointerBoards?.clearScreenMarks?.();showLinked()}
        },5000):null;
        pinger?.unref?.();
      }
    }
    // ---------- Background class connection ----------
    // While the teacher has Classroom Pointer open, a signed-in student is connected to his own class
    // from whichever Fun Torah Tools page he is on, so he shows as joined without pressing anything.
    // The teacher's page admits him only with a fresh server-issued ticket for this class and lesson,
    // gives him no lesson data here, and a deliberate removal by the teacher stops it.
    let presencePeer=null,presenceConn=null,presenceTimer=null,presenceDelay=0,presenceTarget='',presenceFailures=0,connectingSince=0;
    // The ordinary activity gate stays locked. Only server-admitted teaching
    // surfaces and explicitly permitted share controls can receive interaction.
    window.B3PointerAssignedUI={allowsEvent(target){
      if(!sameStudent())return false;
      if(window.FTTAnnotate?.owns?.(target))return true;
      // The teacher's poll shows on a closed page too, so its buttons must work there (22 Dec 2026: the boy pressed and nothing happened).
      if(window.ClassPointerPoll?.owns?.(target))return true;
      // "Tap to join" and its ✕ also work on a page the teacher locked (it only opens Class Pointer; the page behind stays locked).
      if(document.getElementById('fttJoinCard')?.contains?.(target))return true;
      if(holder.contains?.(target) && ((active && permissionReady && permission.screenSharingDenied!==true) || holderState?.open))return true;
      return admitted && ((lessonActive && lessonOverlay.contains?.(target)) ||
        document.getElementById('fttEmbeddedPointerStage')?.contains?.(target) ||
        document.getElementById('fttReturnPointerBoard')?.contains?.(target) || reopen.contains?.(target));
    }};
    const later=(fn,ms)=>typeof setTimeout==='function'?setTimeout(fn,ms):0,cancelLater=t=>{if(t&&typeof clearTimeout==='function')clearTimeout(t)};
    // A long background wait.
    const quietLater=(fn,ms)=>{const t=later(fn,ms);t?.unref?.();return t};
    const removedRoom=()=>{try{return sessionStorage.getItem('classPointerRemovedRoom')||''}catch{return''}};
    function activityName(){
      if(persistentShareWindow)return 'Screen sharing window';
      const path=location.pathname.replace(/\/index\.html$/,'/');
      if(path==='/'||/\/B3-games\/$/.test(path))return 'Home page';
      return String(document.title||'').split(/\s[|·–-]\s/)[0].trim().slice(0,40)||'Another activity';
    }
    // Teacher media sits above the activity; its DOM, answers and scroll stay intact.
    let admitted=false,lessonId='',lessonActive=false,lessonCall=null,pendingLessonCall=null,pendingLessonTimer=null,lessonRetryTimer=null,lessonReceiveTimer=null,lessonRetries=0;
    const lessonOverlay=document.createElement('section');lessonOverlay.id='fttTeacherLessonOverlay';
    lessonOverlay.setAttribute('aria-label','Teacher lesson');
    lessonOverlay.style.cssText='position:fixed;inset:0;z-index:2147483638;background:#071426;display:none;flex-direction:column;font:700 16px system-ui,sans-serif;color:white';
    const lessonToolbar=document.createElement('div');lessonToolbar.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 16px;background:#102748';
    const lessonStatus=document.createElement('span');lessonStatus.setAttribute('role','status');lessonStatus.textContent='Connecting to your teacher…';
    const back=document.createElement(presentationView?'a':'button');back.type='button';back.textContent='Back to Activity';
    if(presentationView)back.href=new URL('index.html',root).href;
    back.style.cssText='padding:10px 16px;border:0;border-radius:9px;background:white;color:#102748;font:inherit;cursor:pointer';
    const lessonVideo=document.createElement('video');lessonVideo.autoplay=true;lessonVideo.muted=true;lessonVideo.playsInline=true;
    lessonVideo.style.cssText='display:block;position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#071426';
    const reopen=document.createElement('button');reopen.type='button';reopen.id='fttShowTeacherLesson';reopen.textContent='Show Lesson';
    reopen.style.cssText='display:none;position:fixed;left:14px;bottom:14px;z-index:2147483638;padding:12px 18px;border:2px solid white;border-radius:12px;background:#1d4ed8;color:white;font:700 16px system-ui;cursor:pointer';
    // The embedded activity presence view must have its own tools: the retired Pointer page is never opened.
    const drawTools=document.createElement('div');drawTools.id='fttLessonDrawTools';
    drawTools.style.cssText='display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;max-width:100%';
    const highlightMenu=document.createElement('div');highlightMenu.id='fttHighlightKinds';highlightMenu.setAttribute('role','group');highlightMenu.setAttribute('aria-label','Highlight kinds');highlightMenu.style.cssText='flex-basis:100%;display:none;gap:8px;justify-content:center;';
    const highlightKindButtons=new Map();
    const setHighlightMenu=open=>{highlightMenu.style.display=open?'flex':'none'};
    const highlightShapes=[['highlight-rectangle','▧','Highlight box'],['highlight-ellipse','◉','Highlight ellipse']];
    const isHighlightShape=tool=>highlightShapes.some(([id])=>id===tool);
    // The Highlight tool has kinds (Freehand, Box, Ellipse); the last choice is remembered and all of them use the same highlight color.
    const isHighlightKind=tool=>tool==='highlight'||isHighlightShape(tool);
    const highlightKinds=[['highlight','Freehand'],['highlight-rectangle','Box'],['highlight-ellipse','Ellipse']];
    let lastHighlight='highlight',viaHighlight=false;
    const toolOn=mode=>mode==='highlight'?viaHighlight&&isHighlightKind(lessonTool):mode===lessonTool&&!(viaHighlight&&isHighlightKind(lessonTool));
    const lessonModes=[['select','🖱️','Select'],['point','☝','Pointer'],['highlight','🖍','Highlight'],['box','▨','Box highlighter'],['pen','✎','Pen'],['line','━','Line'],['pen-arrow','➜','Arrow'],['rectangle','▭','Rectangle'],['ellipse','◯','Oval'],...highlightShapes,['triangle','△','Triangle'],['text','T','Text']];
    const toolButtons=new Map();let lessonLevel='none',lessonTool='point',lessonColor='#57b8ff',lessonSize=.016,lessonMarks={points:{},strokes:[],members:[]},lessonDraft=null;
    let selIds=[],selDrag=null,selPreview=new Map(),selSendAt=0;
    const lessonStage=document.createElement('div');
    lessonStage.style.cssText='position:relative;flex:1;min-height:0;overflow:hidden;touch-action:auto';
    const markLayer=typeof document.createElementNS==='function'?document.createElementNS('http://www.w3.org/2000/svg','svg'):document.createElement('svg');
    markLayer.style.cssText='position:absolute;pointer-events:none;overflow:hidden';
    markLayer.setAttribute('viewBox','0 0 1000 1000');
    markLayer.setAttribute('preserveAspectRatio','none');
    const pointerLayer=document.createElement('div');
    pointerLayer.style.cssText='position:absolute;pointer-events:none';
    const hitLayer=document.createElement('div');
    hitLayer.style.cssText='position:absolute;cursor:crosshair;touch-action:none';
    const viewOnly=document.createElement('span');viewOnly.textContent='View only';viewOnly.style.cssText='font-size:13px;opacity:.85';
    const undo=document.createElement('button');undo.type='button';undo.textContent='↶ Undo';undo.style.cssText='padding:7px 10px;border-radius:8px;border:1px solid #86a6df;background:#193b6c;color:white;cursor:pointer';
    const allowedMode=mode=>mode==='point'?lessonLevel!=='none':lessonLevel==='pen'||lessonLevel==='highlight'&&(['select','highlight','box'].includes(mode)||isHighlightShape(mode));
    function redrawToolbar(){
      // The same permission also decides whether the drawing toolbar shows while this student shares their screen.
      window.FTTAnnotate?.setStudentLevel?.(lessonLevel);
      if(!allowedMode(lessonTool))lessonTool=lessonLevel==='none'?'point':lessonLevel==='highlight'?'highlight':lessonLevel==='pen'?'pen':'point';
      for(const [mode,button] of toolButtons){button.hidden=!allowedMode(mode);button.setAttribute('aria-pressed',String(toolOn(mode)));button.style.background=toolOn(mode)?'#fef08a':'#193b6c';button.style.color=toolOn(mode)?'#102748':'white';button.style.borderColor=toolOn(mode)?'#facc15':'#86a6df'}
      for(const [id,kindButton] of highlightKindButtons){const on=viaHighlight&&lessonTool===id;kindButton.setAttribute('aria-pressed',String(on));kindButton.style.background=on?'#fef08a':'#193b6c';kindButton.style.color=on?'#102748':'white'}
      if(!allowedMode('highlight')||!isHighlightKind(lessonTool))setHighlightMenu(false);
      viewOnly.textContent=lessonLevel==='none'?'👀 Watch only':lessonLevel==='point'?'You may point':lessonLevel==='highlight'?'You may point and highlight':'You may point, highlight and write';
      viewOnly.title=lessonLevel==='none'?'Your teacher has not turned on pointing or drawing for you.':'Pick a tool, then use it on the lesson. Everyone sees it.';
      undo.hidden=lessonLevel==='none';clear.hidden=lessonLevel==='none';for(const button of [...colorButtons,...sizeButtons])button.disabled=lessonLevel==='none';colorSelect.style.display=sizeSelect.style.display=lessonLevel==='none'?'none':'flex';
      hitLayer.style.pointerEvents=lessonLevel==='none'?'none':'auto';
      hitLayer.style.cursor=({select:'default',text:'text',eraser:'cell'})[lessonTool]||'crosshair';
      if(lessonTool!=='text')finishTextEditor(true);
      if(lessonTool!=='select'){selIds=[];selDrag=null;selPreview=new Map()}
      textOptions.style.display=lessonLevel!=='none'&&lessonTool==='text'&&allowedMode('text')?'flex':'none';
    }
    for(const [mode,symbol,name] of lessonModes){
      // Icon plus a visible name, so a student never has to guess what a tool does.
      const button=document.createElement('button');button.type='button';button.title=name;button.setAttribute('aria-label',name);
      const icon=document.createElement('span');icon.textContent=symbol;icon.setAttribute('aria-hidden','true');icon.style.cssText='display:block;font:900 22px/1 system-ui';
      const caption=document.createElement('span');caption.textContent=name.replace('Highlight box','Box');caption.setAttribute('aria-hidden','true');caption.style.cssText='display:block;margin-top:2px;font:700 10px/1.1 system-ui;white-space:nowrap';
      button.append(icon,caption);
      button.style.cssText='min-width:52px;height:50px;padding:3px 5px;border-radius:12px;border:3px solid #86a6df;background:#193b6c;color:white;cursor:pointer;line-height:1;touch-action:manipulation';
      button.addEventListener('click',()=>{if(mode==='highlight'&&viaHighlight&&isHighlightKind(lessonTool)){setHighlightMenu(highlightMenu.style.display==='none');redrawToolbar();return}const entering=isHighlightKind(mode==='highlight'?lastHighlight:mode)&&!isHighlightKind(lessonTool);viaHighlight=mode==='highlight';lessonTool=viaHighlight?lastHighlight:mode;if(entering)selectColor(highlightColor);setHighlightMenu(viaHighlight);redrawToolbar()});drawTools.append(button);toolButtons.set(mode,button);
    }
    for(const [id,name] of highlightKinds){
      const kindButton=document.createElement('button');kindButton.type='button';kindButton.textContent=name;kindButton.title='Highlight: '+name;kindButton.dataset.kind=id;
      kindButton.style.cssText='min-width:72px;height:36px;padding:3px 12px;border-radius:10px;border:3px solid #86a6df;background:#193b6c;color:white;cursor:pointer;font:700 13px system-ui;touch-action:manipulation';
      kindButton.addEventListener('click',()=>{const entering=!isHighlightKind(lessonTool);lastHighlight=id;viaHighlight=true;lessonTool=id;if(entering)selectColor(highlightColor);setHighlightMenu(false);redrawToolbar()});
      highlightMenu.append(kindButton);highlightKindButtons.set(id,kindButton);
    }
    drawTools.append(highlightMenu);
    undo.addEventListener('click',()=>{if(admitted&&presenceConn?.open&&allowedMode(lessonTool))presenceConn.send({type:'edit-highlights',action:'undo'})});
    const colors=[['#57b8ff','Sky blue'],['#ffcc00','Yellow'],['#ff7979','Coral'],['#75df9a','Green'],['#dca0ff','Purple'],['#ffa65c','Orange'],['#7ce4dc','Teal'],['#1f2937','Black'],['#1d4ed8','Blue ink']];
    const colorSelect=document.createElement('div');colorSelect.setAttribute('role','group');colorSelect.setAttribute('aria-label','Choose drawing color');
    colorSelect.style.cssText='display:flex;gap:7px;flex-wrap:wrap;align-items:center;justify-content:center';
    const colorButtons=[];
    let highlightColor='#ffcc00';
    const selectColor=color=>{lessonColor=color;if(isHighlightKind(lessonTool))highlightColor=color;if(lessonTool==='select')recolorSelection(color);for(const b of colorButtons){const on=b.dataset.color===color;b.setAttribute('aria-pressed',String(on));b.style.border=on?'4px solid #fff':'3px solid #55739c';b.style.outline=on?'3px solid #facc15':'none';b.style.transform=on?'scale(1.09)':'none'}};
    for(const [color,name] of colors){const b=document.createElement('button');b.type='button';b.dataset.color=color;b.title=name;b.setAttribute('aria-label',name);b.style.cssText='width:39px;height:39px;border-radius:50%;background:'+color+';cursor:pointer;touch-action:manipulation;flex:none';b.addEventListener('click',()=>selectColor(color));colorButtons.push(b);colorSelect.append(b)}
    const sizeSelect=document.createElement('div');sizeSelect.setAttribute('role','group');sizeSelect.setAttribute('aria-label','Choose line thickness');sizeSelect.style.cssText='display:flex;gap:6px;align-items:center';
    const sizeButtons=[];
    const selectSize=value=>{lessonSize=value;for(const b of sizeButtons){const on=Number(b.dataset.size)===value;b.setAttribute('aria-pressed',String(on));b.style.background=on?'#fef08a':'#193b6c';b.style.borderColor=on?'#facc15':'#86a6df'}};
    for(const [size,name,thickness] of [[.008,'Thin',2],[.016,'Medium',5],[.028,'Thick',9]]){const b=document.createElement('button');b.type='button';b.dataset.size=String(size);b.title=name;b.setAttribute('aria-label',name+' line');b.style.cssText='width:47px;height:47px;display:flex;align-items:center;justify-content:center;border:3px solid #86a6df;border-radius:11px;background:#193b6c;cursor:pointer;touch-action:manipulation';const line=document.createElement('span');line.style.cssText='width:28px;height:'+thickness+'px;border-radius:10px;background:#fff';b.append(line);b.addEventListener('click',()=>selectSize(size));sizeButtons.push(b);sizeSelect.append(b)}
    undo.textContent='↶ Undo';undo.title='Undo my last drawing';undo.setAttribute('aria-label','Undo my last drawing');
    const clear=document.createElement('button');clear.type='button';clear.textContent='🧽 Clear mine';clear.title='Clear only my drawings';clear.setAttribute('aria-label','Clear only my drawings');
    for(const b of [undo,clear])b.style.cssText='height:47px;padding:0 10px;border:3px solid #86a6df;border-radius:11px;background:#193b6c;color:white;font:800 15px system-ui;white-space:nowrap;cursor:pointer;touch-action:manipulation';
    clear.addEventListener('click',()=>{if(admitted&&lessonActive&&presenceConn?.open&&lessonLevel!=='none')presenceConn.send({type:'edit-highlights',action:'clear'})});
    const bottomRow=document.createElement('div');bottomRow.style.cssText='display:flex;gap:8px;align-items:center;justify-content:center';
    bottomRow.append(sizeSelect,undo,clear);
    selectColor(lessonColor);selectSize(lessonSize);

    // Size (A-, a number box for any size from 10 to 200, A+) and bold (B), shown while the Text tool is chosen.
    let textLabel=24,textBold=false,textEditor=null;
    const textOptions=document.createElement('div');textOptions.setAttribute('role','group');textOptions.setAttribute('aria-label','Text size and bold');
    textOptions.style.cssText='display:none;gap:6px;align-items:center;justify-content:center;color:#dbeafe;font:700 14px system-ui';
    const textButton=(label,title,onClick)=>{
      const b=document.createElement('button');b.type='button';b.textContent=label;b.title=title;b.setAttribute('aria-label',title);
      b.style.cssText='min-width:44px;height:44px;padding:0 10px;border:3px solid #86a6df;border-radius:11px;background:#193b6c;color:white;font:800 18px system-ui;cursor:pointer;touch-action:manipulation';
      // Pressing these must not take the typing cursor out of the words.
      b.addEventListener('mousedown',event=>event.preventDefault());b.addEventListener('click',onClick);return b;
    };
    const textSizeBox=document.createElement('input');textSizeBox.type='number';textSizeBox.min='10';textSizeBox.max='200';textSizeBox.step='1';textSizeBox.inputMode='numeric';textSizeBox.value=String(textLabel);
    textSizeBox.setAttribute('aria-label','Text size in pixels, 10 to 200');textSizeBox.title='Type any size from 10 to 200';
    textSizeBox.style.cssText='width:68px;height:44px;box-sizing:border-box;text-align:center;border:3px solid #86a6df;border-radius:11px;background:#fff;color:#102748;font:800 17px system-ui';
    const boldButton=textButton('B','Bold (Ctrl+B)',()=>setTextBold(!textBold));boldButton.style.fontFamily='Georgia,serif';boldButton.style.fontWeight='900';boldButton.setAttribute('aria-pressed','false');
    function setTextLabel(value){textLabel=Math.max(10,Math.min(200,Math.round(value)));textSizeBox.value=String(textLabel);restyleTextEditor()}
    function stepTextLabel(direction){const next=direction>0?STUDENT_TEXT_STEPS.find(v=>v>textLabel):[...STUDENT_TEXT_STEPS].reverse().find(v=>v<textLabel);if(next)setTextLabel(next)}
    function setTextBold(on){
      textBold=on;boldButton.setAttribute('aria-pressed',String(on));boldButton.style.background=on?'#fef08a':'#193b6c';boldButton.style.color=on?'#102748':'white';restyleTextEditor();
    }
    const applyTypedSize=()=>{const typed=Number(textSizeBox.value);if(textSizeBox.value===''||!Number.isFinite(typed)){textSizeBox.value=String(textLabel);return}setTextLabel(typed)};
    textSizeBox.addEventListener('change',applyTypedSize);
    textSizeBox.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Enter'){event.preventDefault();applyTypedSize();textEditor?.box.focus()}});
    textOptions.append(textButton('A−','Smaller letters',()=>stepTextLabel(-1)),textSizeBox,textButton('A+','Bigger letters',()=>stepTextLabel(1)),boldButton);
    // The typing box: on the board where the student clicked, the size the words will have.
    function restyleTextEditor(){
      if(!textEditor)return;const b=picture(),box=textEditor.box;
      box.style.fontSize=(studentTextSize(textLabel)*2.4*b.width)+'px';box.style.fontWeight=textBold?'700':'400';
      box.style.height='auto';box.style.height=box.scrollHeight+'px';
    }
    function startTextEditor(p){
      finishTextEditor(true);
      const b=picture();if(!b.width||!b.height)return;
      // The box stays on the board: the picture can be wider or taller than the board, and words past its edge would be cut.
      const fit=lessonMarks.boardBox,right=fit&&fit.w>.2?Math.min(.96,fit.w-.02):.96,bottom=fit&&fit.h>.2?Math.min(1,fit.h):1;
      const left=Math.max(0,Math.min(p.x,right-.25)),maxW=right-left,step=studentTextSize(textLabel)*1.25*2.4*(b.width/b.height),top=Math.max(0,Math.min(bottom-step,p.y-step/2));
      const box=document.createElement('textarea');box.rows=1;box.maxLength=600;box.dir='auto';box.spellcheck=false;
      box.setAttribute('aria-label','Type your words. Click anywhere else when you are done. Escape cancels.');
      box.style.cssText='position:absolute;box-sizing:border-box;margin:0;padding:0 2px;resize:none;overflow:hidden;border:2px dashed #38bdf8;background:#ffffffd9;font-family:sans-serif;line-height:1.25;outline:none;z-index:3';
      Object.assign(box.style,{left:(b.left+left*b.width)+'px',top:(b.top+top*b.height)+'px',width:(maxW*b.width)+'px',color:lessonColor});
      textEditor={box,left,maxW,top,bottom};
      lessonStage.append(box);restyleTextEditor();box.focus();
      box.addEventListener('input',restyleTextEditor);
      box.addEventListener('keydown',event=>{
        event.stopPropagation();
        if(event.key==='Escape'){event.preventDefault();finishTextEditor(false)}
        else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();finishTextEditor(true)}
        else if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&String(event.key).toLowerCase()==='b'){event.preventDefault();setTextBold(!textBold)}
      });
      for(const type of ['keyup','paste','pointerdown','click','dblclick'])box.addEventListener(type,event=>event.stopPropagation());
      // Going to the size or bold buttons keeps the words open; anywhere else keeps what was typed.
      box.addEventListener('blur',event=>{if(event.relatedTarget&&textOptions.contains(event.relatedTarget))return;finishTextEditor(true)});
    }
    function finishTextEditor(save){
      const open=textEditor;if(!open)return;textEditor=null;
      const text=open.box.value;open.box.remove();
      if(!save||!text.trim()||!admitted||!lessonActive||!presenceConn?.open||!allowedMode('text'))return;
      const b=picture(),block='b'+Date.now().toString(36)+Math.floor(Math.random()*1296).toString(36);
      const made=studentTextStrokes({text,label:textLabel,bold:textBold,color:lessonColor,block,top:open.top,bottom:open.bottom,left:open.left,maxW:open.maxW,aspect:b.width/Math.max(1,b.height),measure:measureStudentText});
      for(const stroke of made.strokes)presenceConn.send({type:'highlight',stroke});
    }
    drawTools.append(colorSelect,textOptions,bottomRow,viewOnly);
        const ns='http://www.w3.org/2000/svg',svg=(name,attrs)=>{const el=typeof document.createElementNS==='function'?document.createElementNS(ns,name):document.createElement(name);for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));return el};
    function picture(){
      const rect=typeof lessonStage.getBoundingClientRect==='function'?lessonStage.getBoundingClientRect():{width:0,height:0},width=lessonVideo.videoWidth,height=lessonVideo.videoHeight;
      if(!width||!height||!rect.width||!rect.height)return{left:0,top:0,width:rect.width,height:rect.height};
      const scale=Math.min(rect.width/width,rect.height/height),w=width*scale,h=height*scale;
      return{left:(rect.width-w)/2,top:(rect.height-h)/2,width:w,height:h};
    }

    // ---------- Words a student types on the board ----------
    // The student clicks where the words go and types right there, like the teacher. Each line of the words is one text mark
    // (the lines share a block id; a line that only wrapped is "soft"), sized as a fraction of the picture's width, 2.4 times
    // the mark size, exactly as the teacher's board draws words. The teacher's page sees each mark as it is sent.
    function wrapStudentText(paragraph,widthOf,fit){
      const out=[];let line='';
      for(const part of paragraph.split(/(\s+)/)){
        if(!part)continue;
        const next=line+part;
        if(widthOf(next.replace(/\s+$/,''))<=fit&&next.length<=200){line=next;continue}
        if(line.trim())out.push(line.replace(/\s+$/,''));
        line='';
        if(!part.trim())continue;
        // One word wider than the box: break it between letters.
        for(const letter of Array.from(part)){if(line&&(widthOf(line+letter)>fit||line.length>=200)){out.push(line);line=''}line+=letter}
      }
      if(line.trim())out.push(line.replace(/\s+$/,''));
      return out;
    }
    // o: text, label (size in pixels on a board 1280 wide), bold, color, block, top and left (where the box starts), maxW (its
    // width), aspect (picture width / height) and measure(line,bold) (width of a line at a 100px font). All positions are
    // fractions of the picture. Returns {strokes,cut,size}.
    function studentTextStrokes(o){
      const round=value=>Math.round(value*1e4)/1e4;
      const size=round(Math.max(.003,Math.min(.08,o.label/(2.4*1280)))),step=size*1.25*2.4*o.aspect;
      const rtl=/[\u0590-\u08ff]/.test(o.text),right=Math.min(.96,o.left+o.maxW),fit=Math.max(.05,o.maxW-.008);
      const widthOf=line=>o.measure(line,o.bold)/100*size*2.4;
      const lines=[];
      for(const paragraph of String(o.text).replace(/\r/g,'').split('\n')){
        let first=true;
        for(const line of wrapStudentText(paragraph,widthOf,fit)){if(!line.trim())continue;lines.push({text:line,soft:!first});first=false}
      }
      const maxLines=Math.max(1,Math.floor(((o.bottom==null?1:o.bottom)-o.top)/step+1e-9)),cut=lines.length>maxLines;
      if(cut)lines.length=maxLines;
      const strokes=lines.map((line,index)=>{
        const y=Math.min(1,o.top+index*step),reach=Math.max(.02,Math.min(fit,widthOf(line.text))),start=rtl?right:o.left;
        const out={tool:'text',color:o.color,size,text:line.text.slice(0,240),block:o.block,
          points:[{x:round(start),y:round(y)},{x:round(rtl?Math.max(0,start-reach):Math.min(1,start+reach)),y:round(Math.min(1,y+step))}]};
        if(o.bold)out.bold=true;
        if(line.soft)out.soft=true;
        return out;
      });
      return{strokes,cut,size};
    }
    const STUDENT_TEXT_STEPS=[10,12,14,16,18,20,24,28,32,40,48,64,80,96,120,144,200];
    const studentTextSize=label=>Math.round(Math.max(.003,Math.min(.08,label/(2.4*1280)))*1e4)/1e4;
    let studentMeasure=null;
    function measureStudentText(line,bold){
      if(!studentMeasure)studentMeasure=document.createElement('canvas').getContext('2d');
      studentMeasure.font=(bold?'bold ':'')+'100px sans-serif';
      return studentMeasure.measureText(line).width;
    }

    // ---------- Select (a student's own marks only) ----------
    // Pure helpers: marks are {id,tool,size,points:[{x,y}]} with points as fractions of the picture; w and h are its size in pixels.
    function selectionBox(list){
      const xs=[],ys=[];
      for(const mark of list)for(const point of mark.points){xs.push(point.x);ys.push(point.y)}
      return xs.length?{x1:Math.min(...xs),y1:Math.min(...ys),x2:Math.max(...xs),y2:Math.max(...ys)}:null;
    }
    function segmentDistance(px,py,ax,ay,bx,by){
      const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/len)):0;
      return Math.hypot(px-(ax+t*dx),py-(ay+t*dy));
    }
    // The top mark under pixel (px,py): lines by their distance, everything else by the box around it.
    function markHit(list,px,py,w,h){
      for(let i=list.length-1;i>=0;i--){
        const mark=list[i],pts=mark.points.map(point=>[point.x*w,point.y*h]);
        if(['pen','highlight','underline','pencil','crayon','line','pen-arrow'].includes(mark.tool)){
          for(let k=0;k<pts.length;k++){const a=pts[k],c=pts[k+1]||a;if(segmentDistance(px,py,a[0],a[1],c[0],c[1])<=10)return mark}
        }else{
          const xs=pts.map(point=>point[0]),ys=pts.map(point=>point[1]);
          if(px>=Math.min(...xs)-6&&px<=Math.max(...xs)+6&&py>=Math.min(...ys)-6&&py<=Math.max(...ys)+6)return mark;
        }
      }
      return null;
    }
    // orig: Map id -> {points,size}. Moved as one piece, held back so none of it leaves the picture.
    function movedMarks(orig,box,dx,dy){
      dx=Math.max(-box.x1,Math.min(1-box.x2,dx));dy=Math.max(-box.y1,Math.min(1-box.y2,dy));
      return new Map([...orig].map(([id,o])=>[id,{points:o.points.map(q=>({x:q.x+dx,y:q.y+dy})),size:o.size}]));
    }
    // A corner dragged to p (fractions): everything scales about the opposite corner. Words scale evenly and change size.
    function resizedMarks(orig,box,handle,p,words){
      const ax=handle[1]==='w'?box.x2:box.x1,ay=handle[0]==='n'?box.y2:box.y1;
      const w0=Math.max(1e-4,box.x2-box.x1),h0=Math.max(1e-4,box.y2-box.y1);
      let kx=Math.abs(p.x-ax)/w0,ky=Math.abs(p.y-ay)/h0;
      if(words)kx=ky=Math.max(kx,ky);
      kx=Math.max(.05,kx);ky=Math.max(.05,ky);
      const pin=v=>Math.max(0,Math.min(1,v));
      return new Map([...orig].map(([id,o])=>[id,{size:words?Math.max(.003,Math.min(.08,o.size*kx)):o.size,
        points:o.points.map(q=>({x:pin(ax+(q.x-ax)*kx),y:pin(ay+(q.y-ay)*ky)}))}]));
    }

    // The student's own marks are the ones the teacher's page filed under this page's connection (see classroom.js).
    const myOwner=()=>presencePeer?.id?'presence:'+presencePeer.id:null;
    const ownMarks=()=>{const me=myOwner();return me?(Array.isArray(lessonMarks.strokes)?lessonMarks.strokes:[]).filter(m=>m&&m.owner===me&&(lessonLevel==='pen'||isHighlightShape(m.tool))&&typeof m.id==='string'&&Array.isArray(m.points)&&m.points.length):[]};
    const previewed=mark=>{const next=selPreview.get(mark.id);return next?{...mark,...next}:mark};
    const NUDGE={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    // Picked marks: words move and change together, every line of the block.
    const selectedMarks=()=>{const wanted=new Set(selIds);return ownMarks().filter(m=>wanted.has(m.id))};
    const groupOf=mark=>mark.tool==='text'&&mark.block?ownMarks().filter(m=>m.tool==='text'&&m.block===mark.block):[mark];
    const markFields=(mark,change)=>({tool:mark.tool,color:change.color||mark.color,size:change.size==null?mark.size:change.size,points:change.points||mark.points,
      ...(mark.tool==='text'?{text:mark.text,...(mark.block?{block:mark.block}:{}),...(mark.soft===true?{soft:true}:{}),...(mark.bold===true?{bold:true}:{})}:{})});
    // One message, only ever about this student's marks: the teacher's page checks the owner again.
    function sendChanges(map,color){
      if(!admitted||!lessonActive||!presenceConn?.open||!allowedMode('select'))return;
      const changes=selectedMarks().slice(0,60).map(mark=>({id:mark.id,stroke:markFields(mark,{...(map&&map.get(mark.id)||{}),...(color?{color}:{})})}));
      if(changes.length)presenceConn.send({type:'edit-highlights',action:'replace',changes});
    }
    function pointerFraction(event){
      const rect=hitLayer.getBoundingClientRect();
      return{x:Math.max(0,Math.min(1,(event.clientX-rect.left)/Math.max(1,rect.width))),y:Math.max(0,Math.min(1,(event.clientY-rect.top)/Math.max(1,rect.height)))};
    }
    function startSelect(event,point){
      const b=picture(),px=point.x*b.width,py=point.y*b.height,group=selectedMarks().map(previewed),box=group.length?selectionBox(group):null;
      let handle=null;
      if(box)for(const [id,hx,hy] of [['nw',box.x1,box.y1],['ne',box.x2,box.y1],['sw',box.x1,box.y2],['se',box.x2,box.y2]])if(Math.hypot(hx*b.width-px,hy*b.height-py)<=14)handle=id;
      if(!handle){
        const hit=markHit(ownMarks().map(previewed),px,py,b.width,b.height);
        if(hit)selIds=groupOf(hit).map(m=>m.id);
        else if(!(box&&px>=box.x1*b.width-6&&px<=box.x2*b.width+6&&py>=box.y1*b.height-6&&py<=box.y2*b.height+6)){selIds=[];selPreview=new Map();renderLessonMarks();return}
      }
      const picked=selectedMarks();
      selDrag={kind:handle?'resize':'move',handle,start:point,box:selectionBox(picked),words:picked.some(m=>m.tool==='text'),pid:event.pointerId,moved:false,
        orig:new Map(picked.map(m=>[m.id,{points:m.points.map(q=>({x:q.x,y:q.y})),size:m.size}]))};
      try{hitLayer.setPointerCapture(event.pointerId)}catch{}
      renderLessonMarks();
    }
    function moveSelect(event){
      const drag=selDrag;if(!drag||event.pointerId!==drag.pid)return;
      const p=pointerFraction(event),b=picture();
      if(!drag.moved&&Math.hypot((p.x-drag.start.x)*b.width,(p.y-drag.start.y)*b.height)<3)return;
      drag.moved=true;
      selPreview=drag.kind==='move'?movedMarks(drag.orig,drag.box,p.x-drag.start.x,p.y-drag.start.y):resizedMarks(drag.orig,drag.box,drag.handle,p,drag.words);
      // The teacher sees it while it is dragged (a few times a second), and once more when it is let go.
      const now=Date.now();if(now-selSendAt>=90){selSendAt=now;sendChanges(selPreview)}
      renderLessonMarks();
    }
    function endSelect(commit){
      const drag=selDrag;selDrag=null;
      if(drag&&commit&&drag.moved)sendChanges(selPreview);else if(drag&&!commit){selPreview=new Map();renderLessonMarks()}
    }
    function eraseSelection(){
      const ids=selectedMarks().map(m=>m.id);selIds=[];selPreview=new Map();
      if(ids.length&&presenceConn?.open&&allowedMode('select'))presenceConn.send({type:'edit-highlights',action:'erase',ids:ids.slice(0,60)});
      renderLessonMarks();
    }
    function nudgeSelection(direction,px){
      const picked=selectedMarks();if(!picked.length)return;
      const b=picture(),box=selectionBox(picked);if(!b.width||!b.height||!box)return;
      const orig=new Map(picked.map(m=>[m.id,{points:m.points,size:m.size}]));
      selPreview=movedMarks(orig,box,direction[0]*px/b.width,direction[1]*px/b.height);
      sendChanges(selPreview);renderLessonMarks();
    }
    function recolorSelection(color){if(selectedMarks().length)sendChanges(null,color)}
    // The dashed frame and corner handles of the picked marks, in the layer that is not stretched.
    function drawSelection(){
      const picked=selectedMarks().map(previewed),box=picked.length?selectionBox(picked):null;if(!box)return;
      const frame=document.createElement('div');
      frame.style.cssText='position:absolute;box-sizing:border-box;border:2px dashed #2563eb;pointer-events:none;left:calc('+(box.x1*100)+'% - 4px);top:calc('+(box.y1*100)+'% - 4px);width:calc('+((box.x2-box.x1)*100)+'% + 8px);height:calc('+((box.y2-box.y1)*100)+'% + 8px)';
      pointerLayer.appendChild(frame);
      for(const [x,y] of [[box.x1,box.y1],[box.x2,box.y1],[box.x1,box.y2],[box.x2,box.y2]]){
        const knob=document.createElement('div');
        knob.style.cssText='position:absolute;width:12px;height:12px;box-sizing:border-box;background:#fff;border:2px solid #2563eb;pointer-events:none;transform:translate(-50%,-50%);left:'+(x*100)+'%;top:'+(y*100)+'%';
        pointerLayer.appendChild(knob);
      }
    }
    if(typeof document.addEventListener==='function')document.addEventListener('keydown',event=>{
      if(lessonTool!=='select'||!selIds.length||!admitted||!lessonActive)return;
      if(event.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
      if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();event.stopPropagation();eraseSelection();return}
      if(event.key==='Escape'){selIds=[];selPreview=new Map();renderLessonMarks();return}
      const direction=NUDGE[event.key];
      if(!direction||event.ctrlKey||event.metaKey||event.altKey)return;
      event.preventDefault();event.stopPropagation();nudgeSelection(direction,event.shiftKey?10:1);
    },true);
    function renderLessonMarks(){
      if(typeof markLayer.replaceChildren!=='function'||typeof pointerLayer.replaceChildren!=='function')return;
      const b=picture(),textRatio=b.width/Math.max(1,b.height);
      for(const layer of [markLayer,pointerLayer,hitLayer])Object.assign(layer.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px'});
      markLayer.replaceChildren();pointerLayer.replaceChildren();
      for(const stroke of [...(Array.isArray(lessonMarks.strokes)?lessonMarks.strokes:[]).map(previewed),...(lessonDraft?[lessonDraft]:[])]){
        if(!stroke||!Array.isArray(stroke.points)||!stroke.points.length||stroke.points.length>256)continue;
        // The whiteboard picture already has every word painted in. Drawing them again made each word show twice.
        if(stroke.tool==='text'&&lessonMarks.marksInVideo===true)continue;
        // A mark partly outside the teacher's view keeps its off-view points (the layer clips them); dropping them
        // bent the shape or hid the whole mark.
        const points=stroke.points.filter(p=>Number.isFinite(p?.x)&&Number.isFinite(p?.y)&&Math.abs(p.x)<=8&&Math.abs(p.y)<=8);
        if(!points.length)continue;
        const color=/^#[0-9a-fA-F]{6}$/.test(stroke.color)?stroke.color:'#57b8ff';
        const highlightShape=isHighlightShape(stroke.tool);
        if(highlightShape&&lessonMarks.marksInVideo===true&&stroke!==lessonDraft&&!selPreview.has(stroke.id))continue;
        const alpha=highlightShape?.35:['highlight','box'].includes(stroke.tool)?.4:1,width=Math.max(2,Math.min(30,(Number(stroke.size)||.016)*450));
        const a=points[0],b=points[points.length-1],x1=a.x*1000,y1=a.y*1000,x2=b.x*1000,y2=b.y*1000;
        const x=Math.min(x1,x2),y=Math.min(y1,y2),w=Math.abs(x2-x1),h=Math.abs(y2-y1);
        const attrs={stroke:color,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round',fill:stroke.fill===true&&['rectangle','ellipse','triangle'].includes(stroke.tool)?color:'none',opacity:alpha};
        if(highlightShape)Object.assign(attrs,{fill:color,stroke:'none'});
        let mark;
        if(stroke.tool==='box')mark=svg('rect',{x,y,width:w,height:h,fill:color,opacity:alpha});
        else if(stroke.tool==='rectangle'||stroke.tool==='highlight-rectangle')mark=svg('rect',{x,y,width:w,height:h,...attrs});
        else if(stroke.tool==='ellipse'||stroke.tool==='highlight-ellipse')mark=svg('ellipse',{cx:x+w/2,cy:y+h/2,rx:w/2,ry:h/2,...attrs});
        else if(stroke.tool==='triangle')mark=svg('polygon',{points:`${x+w/2},${y} ${x+w},${y+h} ${x},${y+h}`,...attrs});
        else if(stroke.tool==='line')mark=svg('line',{x1,y1,x2,y2,...attrs});
        else if(stroke.tool==='pen-arrow'){mark=svg('g',{});mark.append(svg('line',{x1,y1,x2,y2,...attrs}));const angle=Math.atan2(y2-y1,x2-x1),radius=Math.max(width*3,10);mark.append(svg('path',{d:`M${x2-radius*Math.cos(angle-.5)} ${y2-radius*Math.sin(angle-.5)} L${x2} ${y2} L${x2-radius*Math.cos(angle+.5)} ${y2-radius*Math.sin(angle+.5)}`,...attrs}));}
        // Words are drawn at the teacher's size: 2.4 times the mark size, as a fraction of the board width.
        // This layer is 1000 x 1000 stretched over the picture, so the text is scaled back up by the
        // picture's width/height to keep its letters undistorted.
        else if(stroke.tool==='text'&&window.ClassPointerCore?.richLine?.(stroke)){mark=window.ClassPointerCore.richSvgText(svg,stroke,{x:0,y:0,px:Math.max(4,(Number(stroke.size)||.016)*1000*2.4),fill:color,attrs:{transform:`translate(${x1} ${y1}) scale(1 ${textRatio})`,direction:/[\u0590-\u08ff]/.test(stroke.text||'')?'rtl':'ltr'}})}
        else if(stroke.tool==='text'){mark=svg('text',{x:0,y:0,'font-family':window.ClassPointerCore?.fontStack?.(stroke.font)||'sans-serif',...(stroke.bold?{'font-weight':'700'}:{}),transform:`translate(${x1} ${y1}) scale(1 ${textRatio})`,'font-size':Math.max(4,(Number(stroke.size)||.016)*1000*2.4),fill:color,'dominant-baseline':'hanging',direction:/[\u0590-\u08ff]/.test(stroke.text||'')?'rtl':'ltr'});mark.textContent=stroke.text||'';}
        else {const drawn=stroke.tool==='underline'?[a,{x:b.x,y:a.y}]:points;mark=svg('path',{d:drawn.map((p,i)=>(i?'L':'M')+(p.x*1000)+' '+(p.y*1000)).join(' '),...attrs})}
        markLayer.appendChild(mark);
      }
      for(const [id,point] of Object.entries(lessonMarks.points||{})){
        if(!Number.isFinite(point?.x)||!Number.isFinite(point?.y)||point.x<0||point.x>1||point.y<0||point.y>1)continue;
        const who=id==='teacher'?{name:'Teacher',color:'#ffcc00'}:(lessonMarks.members||[]).find(m=>m.id===id);
        const color=/^#[0-9a-fA-F]{6}$/.test(point.color||'')?point.color:/^#[0-9a-fA-F]{6}$/.test(who?.color||'')?who.color:'#ffcc00';
        const tag=document.createElement('span');tag.title=who?.name||'Pointer';
        tag.style.cssText='position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;pointer-events:none';
        const dot=document.createElement('span');dot.textContent='●';dot.style.cssText='color:'+color+';font:900 26px/1 system-ui;text-shadow:0 1px 4px #000';
        const name=document.createElement('span');name.textContent=String(who?.name||'').slice(0,32);
        name.style.cssText='margin-top:2px;padding:1px 6px;border-radius:6px;background:#0f172acc;color:#fff;font:700 12px system-ui;white-space:nowrap';
        tag.append(dot);if(name.textContent)tag.append(name);
        tag.style.left=(point.x*100)+'%';tag.style.top=(point.y*100)+'%';pointerLayer.appendChild(tag);
      }
      drawSelection();
    }
    const normalized=e=>{const rect=hitLayer.getBoundingClientRect();const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;return Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<=1&&y>=0&&y<=1?{x,y}:null};
    let lastPointSend=0;
    hitLayer.addEventListener('pointerdown',e=>{
      if(!admitted||!lessonActive||!allowedMode(lessonTool)||e.button!==0)return;
      const p=normalized(e);if(!p)return;e.preventDefault();
      if(lessonTool==='point'){presenceConn?.send({type:'point',point:{...p,tool:'target'}});return}
      if(lessonTool==='text'){startTextEditor(p);return}
      if(lessonTool==='select'){startSelect(e,p);return}
      lessonDraft={tool:lessonTool,color:lessonColor,size:lessonSize,points:[p,p]};
      try{hitLayer.setPointerCapture(e.pointerId)}catch{}renderLessonMarks();
    });
    hitLayer.addEventListener('pointermove',e=>{
      if(!admitted||!lessonActive||!allowedMode(lessonTool))return;
      if(lessonTool==='select'){moveSelect(e);return}
      const p=normalized(e);if(!p)return;
      if(lessonTool==='point'){if(Date.now()-lastPointSend>=75){lastPointSend=Date.now();presenceConn?.send({type:'point',point:{...p,tool:'target'}})}return}
      if(!lessonDraft)return;
      const pts=lessonDraft.points,last=pts[pts.length-1];
      if(!['pen','highlight'].includes(lessonDraft.tool)){lessonDraft.points=[pts[0],p];renderLessonMarks()}else if(pts.length<256&&Math.hypot(p.x-last.x,p.y-last.y)>.003){pts.push(p);renderLessonMarks()}
    });
    function finishDrawing(e){
      if(lessonTool==='select'){endSelect(true);return}
      if(!lessonDraft)return;
      const stroke=lessonDraft;lessonDraft=null;renderLessonMarks();
      if(admitted&&lessonActive&&allowedMode(stroke.tool)&&presenceConn?.open&&stroke.points.length>=2)presenceConn.send({type:'highlight',stroke});
    }
    hitLayer.addEventListener('pointerup',finishDrawing);
    hitLayer.addEventListener('pointercancel',()=>{if(lessonTool==='select'){endSelect(false);return}lessonDraft=null;renderLessonMarks()});
    hitLayer.addEventListener('pointerleave',()=>{if(lessonTool==='point'&&presenceConn?.open)presenceConn.send({type:'pointer-hide'})});
    lessonVideo.addEventListener('loadedmetadata',renderLessonMarks);
    // The teacher's picture can change size or shape in the middle of a lesson (he zooms the page, resizes his window, or shows a bigger
    // board). The video then reports a new size ("resize"): lay the pointer and drawings out again at once so they stay on the right spot
    // and the picture keeps fitting this boy's own screen.
    lessonVideo.addEventListener('resize',renderLessonMarks);
    if(typeof window.addEventListener==='function'){window.addEventListener('resize',renderLessonMarks);window.addEventListener('orientationchange',renderLessonMarks)}
    try{window.visualViewport?.addEventListener?.('resize',renderLessonMarks)}catch{}
    if(typeof ResizeObserver==='function')new ResizeObserver(renderLessonMarks).observe(lessonStage);
    lessonToolbar.append(lessonStatus,drawTools,back);
    // A plain dark window is what students called "a black or blue screen": the window was open but there was no picture in it
    // (the teacher stopped, switched or closed, or the picture never arrived). Whenever there is no live picture this panel says so.
    const lessonWait=document.createElement('div');lessonWait.id='fttLessonWaiting';lessonWait.setAttribute('role','status');
    lessonWait.style.cssText='position:absolute;inset:0;z-index:3;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:24px;background:#071426;color:white;pointer-events:none';
    const lessonWaitTitle=document.createElement('strong');lessonWaitTitle.style.cssText='font:800 30px system-ui,sans-serif';
    const lessonWaitNote=document.createElement('span');lessonWaitNote.style.cssText='font:600 17px/1.4 system-ui,sans-serif;opacity:.88;max-width:460px';
    lessonWait.append(lessonWaitTitle,lessonWaitNote);
    lessonStage.append(lessonVideo,lessonWait,markLayer,pointerLayer,hitLayer);
    lessonOverlay.append(lessonToolbar,lessonStage);document.body.appendChild(lessonOverlay);document.body.appendChild(reopen);
    redrawToolbar();
    function followingPresentation(){return presentationView && !!window.FTTFollowStudent?.activityPolicy('class-pointer');}
    function refreshPresentationLock(){
      back.hidden=followingPresentation();syncIdleButtons();
      back.textContent=presentationView?'Back to Fun Torah Tools':'Back to Activity';
      if(followingPresentation() && lessonActive && !(idleOffer&&(smallMode||idleDismissed))){lessonOverlay.style.display='flex';reopen.style.display='none'}
    }
    window.addEventListener('ftt:follow-activity-changed',refreshPresentationLock);
    window.addEventListener('ftt:follow-policy-changed',refreshPresentationLock);
    back.addEventListener('click',event=>{
      if(followingPresentation()){event.preventDefault();return}
      if(presentationView)return;
      if(activityPage){chooseView('hidden');return}
      userClosed=true;lessonOverlay.style.display='none';reopen.style.display=lessonActive?'block':'none';saveView({closed:lessonId});
    });
    reopen.addEventListener('click',()=>{if(lessonActive){userClosed=false;saveView({closed:''});lessonOverlay.style.display='flex';reopen.style.display='none';watchWaiting();lessonVideo.play?.().catch(()=>{})}});
    function closeLessonCall(){cancelLater(lessonReceiveTimer);lessonReceiveTimer=null;const old=lessonCall;lessonCall=null;try{old?.close()}catch{}lessonVideo.srcObject=null;syncWaiting()}
    // ---------- What the student sees when there is no picture, and the connection sign ----------
    let connState='ok',rtt=0,lastPong=0,pingTimer=null,waitTimer=null,connSince=0,connTick=null,everConnected=false;
    // ---------- The teacher may have left the share on ----------
    // While the teacher is actively sharing, the picture stays in front (locked, as before). When the teacher's own
    // check says it may have been left on (lesson.shareMayBeLeftOn), the student is offered two buttons: shrink it into a
    // small corner window, or close it. He stays in his class; the next thing the teacher pushes opens again by itself.
    let idleOffer=false,smallMode=false,idleDismissed=false;
    const idleBtnCss='padding:10px 14px;border:0;border-radius:9px;font:inherit;cursor:pointer';
    const shrinkBtn=document.createElement('button');shrinkBtn.type='button';shrinkBtn.id='fttShrinkTeacherShare';shrinkBtn.hidden=true;shrinkBtn.style.cssText=idleBtnCss+';background:#fef08a;color:#102748';
    const closeShareBtn=document.createElement('button');closeShareBtn.type='button';closeShareBtn.id='fttCloseTeacherShare';closeShareBtn.hidden=true;closeShareBtn.textContent='Close';closeShareBtn.style.cssText=idleBtnCss+';background:white;color:#102748';
    const hideShareBtn=document.createElement('button');hideShareBtn.type='button';hideShareBtn.id='fttHideTeacherShare';hideShareBtn.hidden=true;hideShareBtn.style.cssText=idleBtnCss+';background:white;color:#102748';
    lessonToolbar.append(shrinkBtn,hideShareBtn,closeShareBtn);
    // ---------- On a game or an activity the share starts small (owner, 23 Dec 2026: "Could you stop your share? It's messing me up") ----------
    // There it is a small window in a column of its own at the right edge: the page is made narrower, so it covers nothing. Hide leaves
    // only a thin "Show lesson" tab. What the boy picks (big, small, hidden) is remembered for the whole lesson, on every page.
    // Pages that are only a list to choose from, and Class Pointer's own pages, still open the lesson large. The teacher's
    // "Show large to everyone" (lesson-presentation with a new large number) opens it large everywhere and replaces the boy's pick.
    const SIDE_W=250,TAB_W=46,SIDE_MIN=1000,VIEW_KEY='fttLessonView';
    const COVER_PAGES=/^(?:|index\.html|(?:multiplayer|class-activities|labs|class-gallery)\/(?:index\.html)?|student-rewards\/.*|class-pointer-prototype\/.*)$/;
    const sitePath=location.pathname.indexOf(new URL(root).pathname)===0?location.pathname.slice(new URL(root).pathname.length):location.pathname.replace(/^\//,'');
    const activityPage=!presentationView&&!persistentShareWindow&&!COVER_PAGES.test(sitePath);
    let lessonHidden=false,sideMode=false,sideBad=false,sideRoom=null,sideTimer=null,sideShifted=[];
    function savedView(){try{const v=JSON.parse(sessionStorage.getItem(VIEW_KEY)||'null');return v&&v.room===presenceTarget?v:{}}catch{return{}}}
    function saveView(change){try{sessionStorage.setItem(VIEW_KEY,JSON.stringify({...savedView(),...change,room:presenceTarget}))}catch{}}
    // He pressed Back to Activity on this same share (24 Dec 2026: it covered his page again after every reload or reconnect). It stays closed,
    // with the button to open it, until the teacher shares something new or presses "Show large to everyone".
    function closedBefore(id){return !presentationView&&!activityPage&&savedView().closed===id}
    function wantedView(){if(presentationView)return 'big';const v=savedView().view;return ['big','small','hidden'].includes(v)?v:activityPage?'small':'big'}
    function applyView(){const v=wantedView();if(v==='big'){if(smallMode)applySmall(false)}else applySmall(true,v==='hidden')}
    function chooseView(view){saveView({view});applyView();if(document.activeElement&&lessonOverlay.contains(document.activeElement))document.activeElement.blur()}   // the keys go back to the game
    function sideFits(){return activityPage&&!sideBad&&innerWidth>=SIDE_MIN}
    function sideStyles(){
      const s=lessonOverlay.style;
      s.position='fixed';s.top='0';s.right='0';s.bottom='0';s.left='auto';s.height='auto';s.width=(lessonHidden?TAB_W:SIDE_W)+'px';s.flexDirection='column';s.background='#dbe4f0';
      lessonStage.style.flex=lessonHidden?'0 0 1px':'0 0 150px';lessonStage.style.height='';lessonStage.style.margin='0';lessonStage.style.order='-1';
      lessonToolbar.style.flex='0 0 auto';lessonToolbar.style.padding=lessonHidden?'6px 4px':'10px';lessonToolbar.style.justifyContent='center';
      hideShareBtn.style.writingMode=lessonHidden?'vertical-rl':'';hideShareBtn.style.padding=lessonHidden?'12px 7px':'10px 14px';
    }
    // The column's room: the page itself is made narrower (right padding on <html>), and what the page pins to the window's right edge
    // (or stretches over the whole window) is moved in beside the column. Same idea as the class timer's strip (class-timer-student.js).
    function unshiftSide(){for(const x of sideShifted.splice(0)){x.el.removeAttribute('data-ftt-side-shifted');for(const k of ['left','right','width'])x.el.style[k]=x[k]}}
    function againstWindow(el,cs){
      if(cs.position!=='fixed'&&cs.position!=='absolute')return false;
      for(let p=el.parentElement;p&&p!==document.documentElement;p=p.parentElement){const ps=getComputedStyle(p);if(ps.transform!=='none'||ps.filter!=='none'||(cs.position==='absolute'&&ps.position!=='static'))return false}
      return true;
    }
    function shiftSide(width){
      const full=document.documentElement.clientWidth,edge=full-width,list=[...document.body.children],deep=document.body.getElementsByTagName('*');
      for(let i=0;i<deep.length&&i<4000;i++)if(deep[i].parentElement!==document.body)list.push(deep[i]);
      for(const el of list){
        if(el===lessonOverlay||lessonOverlay.contains(el)||!el.style||el.id==='b3-report-bug-root')continue;   // Report a bug finds its own free spot (data-bug-avoid)
        const cs=getComputedStyle(el);if((cs.position!=='fixed'&&cs.position!=='absolute')||cs.display==='none')continue;
        const r=el.getBoundingClientRect();if(r.width<=0||r.height<=0||r.right<=edge+.5||r.left>=full||!againstWindow(el,cs))continue;
        const right=parseFloat(cs.right);if(!Number.isFinite(right))continue;
        if(!el.hasAttribute('data-ftt-side-shifted')){sideShifted.push({el,left:el.style.left,right:el.style.right,width:el.style.width});el.setAttribute('data-ftt-side-shifted','1')}
        if(r.width>full*.5)el.style.width='auto';else el.style.left='auto';
        el.style.right=(right+r.right-edge)+'px';
      }
    }
    function syncSideRoom(){
      const on=smallMode&&sideMode&&getComputedStyle(lessonOverlay).display!=='none',width=on?(lessonHidden?TAB_W:SIDE_W):0,h=document.documentElement;
      if(width===(sideRoom?sideRoom.width:0)){if(on)shiftSide(width);return}
      const wasWide=document.body.scrollWidth>document.body.clientWidth+1;
      unshiftSide();if(sideRoom){h.style.paddingRight=sideRoom.pad;h.style.boxSizing=sideRoom.box}
      const before=sideRoom;sideRoom=null;clearInterval(sideTimer);sideTimer=null;
      if(on){
        sideRoom={width,pad:h.style.paddingRight,box:h.style.boxSizing};
        h.style.boxSizing='border-box';h.style.paddingRight=((parseFloat(getComputedStyle(h).paddingRight)||0)+width)+'px';
        shiftSide(width);sideTimer=setInterval(syncSideRoom,1000);
        // A page that cannot get narrower would reach under the column: there the lesson is a row at the top instead.
        if(!before&&!wasWide&&document.body.scrollWidth>document.body.clientWidth+1){sideBad=true;applySmall(true,lessonHidden);syncSideRoom();return}
      }
      window.dispatchEvent(new Event('resize'));   // games size their picture again
    }
    if(typeof MutationObserver==='function')new MutationObserver(syncSideRoom).observe(lessonOverlay,{attributes:true,attributeFilter:['style']});
    window.addEventListener('resize',()=>{if(smallMode&&sideFits()!==sideMode)applySmall(true,lessonHidden)});
    hideShareBtn.addEventListener('click',()=>chooseView(lessonHidden?'small':'hidden'));
    // "Make it small" is always there (not only when the share may be idle), so a student can never be stuck behind the
    // lesson picture: the small corner window leaves the whole page (Cancel, poll buttons, games) clickable. Only the
    // teacher-led presentation view that follows the teacher stays locked. Close stays idle-only.
    function syncIdleButtons(){shrinkBtn.hidden=followingPresentation()&&!idleOffer;closeShareBtn.hidden=!idleOffer;shrinkBtn.textContent=smallMode?'Make it big':'Make it small';
      if(lessonHidden)shrinkBtn.hidden=true;hideShareBtn.hidden=!smallMode||presentationView;if(smallMode&&!presentationView)closeShareBtn.hidden=true;
      hideShareBtn.textContent=lessonHidden?'📺 Show lesson':'Hide';if(activityPage)back.hidden=smallMode}
    // Small mode is a ROW at the top of the page (in the page's flow, not floating), so it pushes the page down and
    // never sits on the student's name card, My files or any other content, at any window size.
    // On a game or an activity in a wide window it is a column at the right edge instead (sideStyles above).
    function applySmall(on,hide){
      smallMode=on;lessonOverlay.toggleAttribute('data-bug-avoid',on);lessonHidden=on&&hide===true;sideMode=on&&sideFits();const s=lessonOverlay.style;
      s.top='';s.left='';s.background='#071426';lessonStage.style.order='';lessonToolbar.style.padding='10px 16px';hideShareBtn.style.writingMode='';hideShareBtn.style.padding='10px 14px';
      lessonWaitTitle.style.fontSize=on?'15px':'30px';lessonWaitNote.style.display=on?'none':'';lessonWait.style.padding=on?'6px':'24px';
      if(on){
        s.position='relative';s.inset='auto';s.right='';s.bottom='';s.width='100%';s.height='132px';s.boxSizing='border-box';s.flexDirection='row';s.borderRadius='0';s.boxShadow='none';s.overflow='hidden';
        lessonToolbar.style.flex='1 1 auto';lessonToolbar.style.flexWrap='wrap';lessonToolbar.style.justifyContent='flex-start';lessonToolbar.style.alignContent='center';
        lessonStage.style.flex='0 0 236px';lessonStage.style.height='100%';lessonStage.style.margin='0 160px 0 0';   // leaves the page's own top-right pill (Teacher Tools) its space
        drawTools.style.display='none';lessonStatus.style.display='none';hitLayer.style.pointerEvents='none';
        if(lessonHidden){s.height='48px';lessonStage.style.flex='0 0 1px';lessonToolbar.style.padding='4px 10px'}
        if(sideMode)sideStyles();
        else try{if(document.body.firstChild!==lessonOverlay)document.body.insertBefore(lessonOverlay,document.body.firstChild)}catch{}
      }else{
        s.position='fixed';s.inset='0';s.width='';s.height='';s.boxSizing='';s.flexDirection='column';s.borderRadius='';s.boxShadow='';s.overflow='';
        lessonToolbar.style.flex='';lessonToolbar.style.flexWrap='';lessonToolbar.style.justifyContent='space-between';lessonToolbar.style.alignContent='';
        lessonStage.style.flex='1';lessonStage.style.height='';lessonStage.style.margin='';
        try{document.body.appendChild(lessonOverlay)}catch{}
        drawTools.style.display='flex';lessonStatus.style.display='';redrawToolbar();
      }
      try{lessonVideo.play?.()?.catch?.(()=>{})}catch{}
      syncIdleButtons();
    }
    function setShareIdleOffer(flag){
      const on=flag===true;if(on===idleOffer)return;
      idleOffer=on;
      // The teacher kept sharing or pushed something new: back to how this boy has the lesson on this page.
      if(!on){idleDismissed=false;applyView()}
      syncIdleButtons();
    }
    shrinkBtn.addEventListener('click',()=>{if(idleOffer)idleDismissed=true;if(presentationView)applySmall(!smallMode);else chooseView(smallMode?'big':'small')});
    syncIdleButtons();
    closeShareBtn.addEventListener('click',()=>{
      idleDismissed=true;userClosed=true;saveView({closed:lessonId});applySmall(false);
      lessonOverlay.style.display='none';reopen.style.display=lessonActive?'block':'none';
    });
    let overlayShownAt=0,playBlocked=false,userClosed=false;   // userClosed: the student pressed Back to Activity himself
    // Read only, for checking the sign from a test or the console.
    window.FTTConnectionSign={state:()=>({sign:connState,rtt,sinceLastAnswerMs:Date.now()-lastPong})};
    function liveVideo(){
      const stream=lessonVideo.srcObject,track=stream&&stream.getVideoTracks?stream.getVideoTracks()[0]:null;
      if(lessonHidden)return !!track&&track.readyState==='live';   // hidden by the boy: the browser may rest the picture, the tab stays
      return !!track&&track.readyState==='live'&&lessonVideo.readyState>=2&&!lessonVideo.paused;
    }
    // The lesson window is shown only while there is a picture to show. It never sits there dark and empty with only the other
    // students' pointer dots: with no picture the dots are hidden too, and after a few seconds the window closes completely, so the
    // student sees their own page. When a picture arrives it opens again by itself.
    const NO_PICTURE_CLOSE_MS=8000;
    function showLayers(on){const v=on?'':'none';markLayer.style.display=v;pointerLayer.style.display=v;hitLayer.style.display=v}
    function tryPlay(){
      try{const p=lessonVideo.play&&lessonVideo.play();if(p&&p.catch)p.catch(error=>{if(error&&error.name==='NotAllowedError'){playBlocked=true;syncWaiting()}/* anything else: a newer picture replaced this one, which plays by itself */})}catch(_){}
    }
    function syncWaiting(){
      if(lessonOverlay.style.display==='none'){overlayShownAt=0;return}
      if(!overlayShownAt)overlayShownAt=Date.now();
      if(liveVideo()){lessonWait.style.display='none';lessonWait.style.pointerEvents='none';showLayers(true);return}
      showLayers(false);
      lessonWait.style.display='flex';
      // The browser refused to start the picture by itself (rare): one tap anywhere starts it, and the whole screen says so.
      if(lessonVideo.srcObject&&playBlocked&&lessonVideo.paused){
        lessonWait.style.pointerEvents='auto';
        lessonWaitTitle.textContent='Tap to show your teacher’s lesson';
        lessonWaitNote.textContent='Your browser needs one tap to start the picture. Tap anywhere on this screen.';
        return;
      }
      lessonWait.style.pointerEvents='none';
      const lost=connState==='reconnecting';
      lessonWaitTitle.textContent=lost?'Reconnecting…':presentationView?'Waiting for your teacher…':'Connecting to your teacher…';
      lessonWaitNote.textContent=lost?'Your connection dropped for a moment. The lesson comes back by itself.':'It will appear here by itself.';
      if(!presentationView&&Date.now()-overlayShownAt>NO_PICTURE_CLOSE_MS){lessonOverlay.style.display='none';reopen.style.display='none';overlayShownAt=0}
    }
    function tickWaiting(){
      if(lessonOverlay.style.display==='none'){waitTimer=null;overlayShownAt=0;return}
      if(lessonVideo.srcObject&&lessonVideo.paused)tryPlay();   // start it for the student; a blocked start is shown by syncWaiting
      syncWaiting();
      waitTimer=later(tickWaiting,1000);
    }
    function watchWaiting(){if(!waitTimer){overlayShownAt=Date.now();waitTimer=later(tickWaiting,1000)}syncWaiting()}
    if(typeof lessonVideo.addEventListener==='function')lessonVideo.addEventListener('playing',()=>{playBlocked=false;syncWaiting()});
    if(typeof lessonWait.addEventListener==='function')lessonWait.addEventListener('click',tryPlay);
    // The first tap or key press anywhere starts a picture the browser would not start by itself.
    if(typeof document.addEventListener==='function')for(const type of ['pointerdown','keydown','touchend'])document.addEventListener(type,()=>{if(lessonVideo.srcObject&&lessonVideo.paused)tryPlay()},true);
    // The sign for a weak or lost connection: on any page, as long as this student is meant to be connected to a lesson.
    // Why the student is not connected, in plain words, with what to do. Never just "Reconnecting…" with no reason.
    function connAdvice(){
      if(typeof navigator!=='undefined'&&navigator.onLine===false)return 'No internet. Check your Wi‑Fi. It reconnects by itself.';
      const l=window.ClassPointerLinkStatus;
      if(l&&l.kind==='bad'&&Date.now()-l.at<180000)return friendlyLink(l.text);
      if(presenceFailures>=3)return 'Can’t reach your teacher’s class right now. Try refreshing the page. If it keeps happening, tell your teacher.';
      return WAITING_TEACHER;
    }
    // The sign is amber while it is still trying (first 20 seconds), and red with a reason only if it really is stuck.
    function showConn(state){
      if(state==='ok'){connSince=0}else if(connState==='ok'||!connSince){connSince=Date.now()}
      // For the failure log: the connection dropped after it had worked, or the boy's internet is off.
      if(state==='reconnecting'){if(typeof navigator!=='undefined'&&navigator.onLine===false)linkNote('bad','No internet');else if(connState==='ok'&&everConnected)linkNote('bad','dropped')}
      connState=state;
      // The one banner: nothing while connected, and nothing for the first few seconds of normal connecting (see banner()).
      if(state==='ok')banner(null);
      else if(state==='reconnecting'){
        const stuck=Date.now()-connSince>20000||(typeof navigator!=='undefined'&&navigator.onLine===false);
        const l=window.ClassPointerLinkStatus,recentBad=l&&l.kind==='bad'&&Date.now()-l.at<30000;
        const said=stuck?connAdvice():recentBad?friendlyLink(l.text):(everConnected?'Reconnecting…':'Connecting to your teacher…');
        banner(said,stuck||recentBad?tone(said):'#b45309');
      }else banner('Weak connection','#b45309');
      cancelLater(connTick);connTick=null;
      if(state!=='ok'){connTick=later(()=>{connTick=null;if(connState!=='ok')showConn(connState)},3000);connTick?.unref?.()}
      syncWaiting();
    }
    // Every 4 seconds the student pings the teacher's page. No answer for 12 seconds, or a closed connection, is "Reconnecting…";
    // a slow answer (over 2 seconds) is a "Weak connection". The teacher sees the same as a dot next to the student's name.
    function stopHeartbeat(){cancelLater(pingTimer);pingTimer=null}
    // Read-only view of the connection, for support and browser tests: is he connected, and did his teacher answer him recently?
    window.ClassPointerConn={state:()=>({conn:connState,admitted,open:!!presenceConn?.open,pongAgeMs:lastPong?Date.now()-lastPong:null,lastPongAt:lastPong,failures:presenceFailures,secondTry,steps,delayMs:presenceDelay,retryWaiting:!!presenceTimer}),
      // Browser tests only: ends his direct connection to the teacher, the way a real network loss eventually does (the page then rebuilds it).
      simulateDrop:()=>{try{presenceConn?.close()}catch{}}};
    function startHeartbeat(conn){
      stopHeartbeat();lastPong=Date.now();rtt=0;
      let lastTickAt=Date.now();
      const tick=()=>{
        pingTimer=null;
        if(presenceConn!==conn)return;
        const age=Date.now()-lastPong,gap=Date.now()-lastTickAt;lastTickAt=Date.now();
        // No answer at all for 20 seconds (and this check itself was not held up by a sleeping tab): the connection is dead.
        // Build a new one now, instead of waiting for the browser to notice.
        if(age>20000&&gap<9000){rebuildPresence();return}
        if(!conn.open||age>12000)showConn('reconnecting');
        else if(rtt>2000||age>7000)showConn('weak');
        else showConn('ok');
        try{if(conn.open)conn.send({type:'ping',t:Date.now(),rtt,weak:connState!=='ok'})}catch{}
        sendTabState();
        pingTimer=later(tick,4000);
      };
      tick();
    }
    function clearLesson(){
      lessonLevel='none';lessonDraft=null;lessonMarks={points:{},strokes:[],members:[]};redrawToolbar();renderLessonMarks();
      admitted=false;lessonActive=false;setPresenting(false);lessonId='';cancelLater(pendingLessonTimer);cancelLater(lessonRetryTimer);pendingLessonTimer=null;lessonRetryTimer=null;
      const waiting=pendingLessonCall;pendingLessonCall=null;try{waiting?.close()}catch{}closeLessonCall();lessonOverlay.style.display='none';reopen.style.display='none';
    }
    function retryLesson(){
      if(!admitted||!lessonActive||!presenceConn?.open||lessonRetryTimer)return;
      // The picture stopped and did not come back (the teacher stopped showing it, or the connection is poor). Do not sit on
      // "Reconnecting…" forever: say what is going on and let the student go back to work.
      if(lessonRetries>=6){lessonStatus.textContent='Waiting for your teacher… Nothing is showing right now. Press Back to Activity to keep working; the lesson comes back by itself.';return}
      lessonStatus.textContent='Reconnecting to your teacher…';
      lessonRetryTimer=later(()=>{lessonRetryTimer=null;if(admitted&&lessonActive&&presenceConn?.open){lessonRetries++;presenceConn.send({type:'lesson-retry',id:lessonId});lessonReceiveTimer=later(retryLesson,15000)}},1500);
    }
    function acceptLesson(incoming){
      if(!admitted||!lessonActive||incoming.peer!==presenceTarget||incoming.metadata?.presentationId!==lessonId){try{incoming.close()}catch{}return}
      cancelLater(lessonRetryTimer);lessonRetryTimer=null;closeLessonCall();lessonCall=incoming;
      incoming.on('stream',media=>{
        if(lessonCall!==incoming)return;cancelLater(lessonReceiveTimer);lessonReceiveTimer=null;
        lessonVideo.srcObject=media;lessonStatus.textContent='Your teacher’s lesson';tryPlay();
        // A picture is here: the lesson shows by itself (no button to press), unless the student chose Back to Activity.
        if(admitted&&lessonActive&&!userClosed){lessonOverlay.style.display='flex';reopen.style.display='none'}
        for(const type of ['pause','emptied','waiting','stalled'])lessonVideo.addEventListener(type,syncWaiting,{once:true});
        watchWaiting();
        media.getVideoTracks?.().forEach(track=>track.addEventListener('ended',()=>{if(lessonCall===incoming){closeLessonCall();retryLesson()}},{once:true}));
      });
      const lost=()=>{if(lessonCall===incoming){closeLessonCall();retryLesson()}};
      incoming.on('close',lost);incoming.on('error',lost);
      // Receiving needs no camera, microphone or screen capture permission.
      try{incoming.answer();if(!lessonVideo.srcObject)lessonReceiveTimer=later(()=>{if(lessonCall===incoming){closeLessonCall();retryLesson()}},15000)}catch{lost()}
    }
    function incomingLesson(incoming){
      if(!sameStudent()||incoming.peer!==presenceTarget||incoming.metadata?.kind!=='activity-lesson'||typeof incoming.metadata?.presentationId!=='string'||incoming.metadata.presentationId.length>120){try{incoming.close()}catch{}return}
      if(admitted&&lessonActive&&incoming.metadata.presentationId===lessonId){acceptLesson(incoming);return}
      // Signalling may beat the reliable announcement. Never answer before admission.
      try{pendingLessonCall?.close()}catch{}pendingLessonCall=incoming;cancelLater(pendingLessonTimer);
      pendingLessonTimer=later(()=>{if(pendingLessonCall===incoming){pendingLessonCall=null;try{incoming.close()}catch{}}},5000);
    }
    function announceLesson(message){
      refreshPresentationLock();
      if(!admitted||typeof message.id!=='string'||!message.id||message.id.length>120||typeof message.active!=='boolean')return;
      if(!message.active){if(message.id===lessonId){lessonActive=false;setPresenting(false);cancelLater(lessonRetryTimer);lessonRetryTimer=null;cancelLater(pendingLessonTimer);const waiting=pendingLessonCall;pendingLessonCall=null;try{waiting?.close()}catch{}closeLessonCall();lessonOverlay.style.display='none';reopen.style.display='none'}return}
      if(lessonId!==message.id||!lessonActive){closeLessonCall();lessonId=message.id;lessonActive=true;setPresenting(true);userClosed=closedBefore(message.id);idleDismissed=false;applyView();lessonRetries=0;cancelLater(lessonRetryTimer);lessonRetryTimer=null;lessonReceiveTimer=later(retryLesson,15000);lessonStatus.textContent='Connecting to your teacher…';lessonOverlay.style.display=userClosed?'none':'flex';watchWaiting();reopen.style.display=userClosed?'block':'none'}
      // "Show large to everyone": a number this boy has not seen yet for this share. It opens large here and on his next pages, until he picks again.
      if(Number.isInteger(message.large)&&message.large>0&&!presentationView&&savedView().large!==lessonId+':'+message.large){
        saveView({view:'big',closed:'',large:lessonId+':'+message.large});userClosed=false;idleDismissed=false;applyView();
        lessonOverlay.style.display='flex';reopen.style.display='none';watchWaiting();
      }
      if(pendingLessonCall?.metadata?.presentationId===lessonId){const waiting=pendingLessonCall;pendingLessonCall=null;cancelLater(pendingLessonTimer);acceptLesson(waiting)}
    }
    // Show to class (see student-present.js): the boy the teacher is showing, drawn large on this page (boys cannot ask to be shown).
    // Never on the sharing window, the classroom page or the teacher's own presentation view.
    async function presentStudent(message,conn){
      // (The Class Pointer page shows it too: a boy who tapped “join” lands there. It only never offers to show itself.)
      if(persistentShareWindow||(presentationView&&!message)||!conn)return;
      try{
        if(!window.ClassPointerPresentStudent)await loadRetry(new URL('class-pointer-prototype/student-present.js?v=20261227-steady1',root).href);
        const api=window.ClassPointerPresentStudent;if(!api||presenceConn!==conn)return;
        const sendFn=m=>{if(presenceConn===conn&&conn.open){conn.send(m);return true}return false};
        if(message)api.message(message,sendFn);else api.connect(sendFn);
      }catch{}
    }
    // Live Screens (see live-mirror-student.js). Never on the sharing window, the classroom page or the teacher's own presentation view.
    let mirrorParts=false;   // the teacher's page can put a picture that comes in parts together again (it says so when it lets him in)
    async function liveMirror(level,conn,slow,fresh){
      if(level!=='off')step('asked');
      if(persistentShareWindow||presentationView||!conn)return;
      try{
        if(!window.ClassPointerLiveMirrorStudent){if(level==='off')return;await loadRetry(new URL('class-pointer-prototype/live-mirror-student.js?v=20261227-steady1',root).href)}
        const send=message=>{if(presenceConn===conn&&conn.open){step('picture');conn.send(message)}};
        const alive=max=>{const channel=conn.dataChannel;return !(channel&&channel.bufferedAmount>(max||1000000))};
        await window.ClassPointerLiveMirrorStudent.ask(level,send,alive,slow,{parts:mirrorParts,line:conn,fresh:fresh===true});
      }catch{}
    }
    // Which of his sols.tools tabs the boy is looking at: the teacher's Student Screens shows that tab on his tile (and "2 tabs open").
    // Sent when it changes and again with every heartbeat (4 seconds), so one lost or early message can never leave his tile on the wrong tab.
    // ago: how long ago he last turned to this tab. left: how long ago he left it. They are the same after a reconnect, so a hidden tab
    // that joins again is never taken for the one he is looking at.
    const tabVisible=()=>document.visibilityState==='visible';
    let lookFrom=tabVisible()?Date.now():0,lookEnd=0;
    function sendTabState(){
      if(persistentShareWindow||!admitted||!presenceConn?.open)return;
      const now=Date.now();
      try{presenceConn.send({type:'tab-state',visible:document.visibilityState==='visible',focused:typeof document.hasFocus==='function'&&document.hasFocus(),ago:lookFrom?now-lookFrom:null,left:lookEnd?now-lookEnd:null,closed:window.B3GameGate?.isLocked?.()===true,rec:window.ClassPointerLiveMirrorStudent?.state?.().recording===true})}catch{}
    }
    function looked(){if(tabVisible()){lookFrom=Date.now();lookEnd=0}else if(lookFrom&&!lookEnd)lookEnd=Date.now();sendTabState()}
    if(!persistentShareWindow){
      document.addEventListener?.('visibilitychange',looked);
      window.addEventListener?.('focus',looked);window.addEventListener?.('blur',()=>sendTabState());
    }
    function stopPresence(keepPollVote){
      if(!keepPollVote)connectingSince=0;
      window.ClassPointerPoll?.reset(keepPollVote?{keepVote:true}:undefined);
      window.ClassPointerInteractiveView?.reset?.();
      window.ClassPointerBoards?.reset?.();
      clearLesson();cancelLater(presenceTimer);presenceTimer=null;
      try{window.ClassPointerLiveMirrorStudent?.off()}catch{}
      try{window.ClassPointerPresentStudent?.disconnect()}catch{}
      if(!keepPollVote)setAsked(false);   // a short drop (retry) keeps the ask; the teacher's page repeats it and says off if he was un-asked meanwhile
      const conn=presenceConn;presenceConn=null;try{conn?.close()}catch{}
      const old=presencePeer;presencePeer=null;try{old?.destroy()}catch{}
      stopHeartbeat();
      // Lost while the lesson is still on: say so. A lesson that really ended (no session) clears the sign.
      showConn(latestSession?'reconnecting':'ok');
    }
    // A whole class that loses the Wi-Fi together must not come back through the teacher's door in the same instant (and must not retry in
    // lock-step): the first rejoin is spread over a few seconds, and every retry delay varies by up to a quarter either way.
    const REJOIN_SPREAD_MS=2500,OPEN_WAIT_MS=12000,ADMIT_WAIT_MS=15000;
    // A connection normally opens in well under a second. One that has not after this long is probably lost, so a second one is tried next to
    // it, with the SAME pass (no new call to the school server, no extra database reading); the first to open is used (22 Dec 2026).
    const SECOND_TRY_MS=3000;let secondTry=false,followedOnce=false;
    // When each step of joining was reached, in ms since this page opened (read by the browser timing test only).
    const steps={ready:Math.round(globalThis.performance?.now?.()||0)},step=k=>{if(!(k in steps))steps[k]=Math.round(globalThis.performance?.now?.()||0)};
    function jittered(ms){return Math.round(ms*(0.75+Math.random()*0.5))}
    // Safety net: whatever the cause, a boy who has a lesson to join but no working connection for 30 seconds, with nothing waiting
    // to retry, starts again (an attempt that never opened and never failed used to leave him on "Can't reach your teacher" for good).
    if(typeof setInterval==='function'){const watchdog=setInterval(()=>{
      if(!latestSession||persistentShareWindow||presenceTimer||!connectingSince)return;
      if(Date.now()-connectingSince>30000&&!(presenceConn&&presenceConn.open&&admitted))rebuildPresence();
    },10000);watchdog?.unref?.()}
    // ---------- "Your teacher is sharing. Tap to join" (2026-12-15) ----------
    // A boy whose page is connected sees whatever the teacher shares (Interactive, whiteboard, PDF, Show to class) right on the page he
    // is on. A boy whose page has not been able to connect for JOIN_CARD_MS would see nothing and know nothing: he gets one big card, on
    // any sols.tools page, that opens the Class Pointer page with a fresh connection. It goes away by itself when he is connected; ✕ keeps
    // it away for this lesson on this page.
    const JOIN_CARD_MS=20000;
    let teacherSharing=false,joinCard=null,joinSince=0,joinClosed='';
    function noteSharing(message){
      const type=message.type;
      if(type==='ia-start'||type==='ia-own'||type==='ia-part'||type==='present-start'||(type==='lesson-presentation'&&message.active===true))teacherSharing=true;
      else if(type==='ia-stop'||type==='present-stop'||type==='ended'||(type==='lesson-presentation'&&message.active===false))teacherSharing=false;
    }
    function closeJoinCard(){if(joinCard){joinCard.remove();joinCard=null}}
    function checkJoinCard(){
      const s=latestSession,connected=admitted&&presenceConn?.open;
      // Only a live lesson (the teacher's page stamped it in the last 3 minutes) that this page is trying to join and cannot.
      const live=!!s&&sameStudent()&&Number.isFinite(s.lastSeenAt)&&serverNow()-s.lastSeenAt<180000;
      const wanted=!connected&&live&&!!connectingSince&&!window.ClassPointerInteractiveView?.active?.()&&!window.B3UnsavedWork?.busy?.();   // never over a boy who is recording: its button leaves the page
      if(!wanted){joinSince=0;if(connected||!live)closeJoinCard();return}
      if(!joinSince)joinSince=Date.now();
      if(joinCard||joinClosed===s.roomId||Date.now()-joinSince<JOIN_CARD_MS)return;
      const say=teacherSharing?'Your teacher is sharing':'Your teacher’s lesson is on',room=s.roomId;
      joinCard=document.createElement('div');joinCard.id='fttJoinCard';joinCard.setAttribute('role','dialog');joinCard.setAttribute('aria-modal','true');joinCard.setAttribute('aria-label',say);
      joinCard.setAttribute('data-overlap-ok','a real dialog: the boy joins his teacher’s lesson or closes it');
      joinCard.style.cssText='position:fixed;inset:0;z-index:2147483641;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(15,23,42,.6);font-family:system-ui,sans-serif';
      const box=document.createElement('div');box.style.cssText='box-sizing:border-box;width:min(560px,100%);padding:20px 24px 28px;border-radius:22px;background:#fff;color:#14324f;text-align:center;box-shadow:0 18px 50px #0007';
      const top=document.createElement('div');top.style.cssText='display:flex;justify-content:flex-end';
      const x=document.createElement('button');x.type='button';x.textContent='✕';x.setAttribute('aria-label','Close and stay on this page');
      x.style.cssText='width:40px;height:40px;border:0;border-radius:50%;background:#e2e8f0;color:#14324f;font:800 18px system-ui;cursor:pointer';
      x.addEventListener('click',()=>{joinClosed=room;closeJoinCard()});top.append(x);
      const h=document.createElement('h2');h.textContent='📺 '+say;h.style.cssText='margin:4px 0 8px;font:900 clamp(26px,4vw,36px)/1.2 system-ui,sans-serif;color:#14324f';
      const p=document.createElement('p');p.textContent='This page is not connected to the class.';p.style.cssText='margin:0 0 20px;font:600 18px/1.4 system-ui,sans-serif;color:#33465f';
      const go=document.createElement('button');go.type='button';go.id='fttJoinGo';go.textContent='Tap to join';
      go.style.cssText='min-height:64px;padding:0 44px;border:0;border-radius:999px;background:#15803d;color:#fff;font:900 26px system-ui,sans-serif;cursor:pointer';
      go.addEventListener('click',()=>{location.href=new URL('class-pointer-prototype/student-view.html',root).href});
      box.append(top,h,p,go);joinCard.append(box);document.body.append(joinCard);go.focus();
    }
    // Not on the Class Pointer page itself (he is there already: it keeps trying by itself) and never in the sharing window.
    if(!persistentShareWindow&&!presentationView&&typeof setInterval==='function'&&typeof document.body?.append==='function'){const joinTimer=setInterval(()=>{try{checkJoinCard()}catch{}},2000);joinTimer?.unref?.()}
    function schedulePresence(ms){cancelLater(presenceTimer);presenceTimer=later(connectPresence,ms)}
    // Give up after repeated failures until the teacher's lesson changes; never retry in a tight loop.
    // Never retry in a tight loop, and never give up for good: a poor connection keeps trying, slowly, while the lesson is on.
    // Waits between tries: 4, 8, then 15 seconds at most for the first few minutes; only a long run of failures slows to 30–60 seconds.
    function retryPresence(){if(!latestSession)return;stopPresence(true);presenceFailures++;presenceDelay=Math.min(presenceFailures>8?60000:15000,(presenceDelay||2000)*2);schedulePresence(jittered(presenceDelay))}
    // Throw away a connection that is dead or unsure, and build a new one now (no waiting for a retry timer).
    function rebuildPresence(){const old=presenceConn;presenceConn=null;try{old?.close()}catch{}stopHeartbeat();presenceFailures=0;presenceDelay=0;schedulePresence(300+Math.floor(Math.random()*REJOIN_SPREAD_MS))}
    // The internet came back, or the screen woke up: do not wait out a retry timer. A connection that still looks fine must prove it
    // (his teacher answers a ping within 3 seconds), otherwise it is replaced.
    function reconnectNow(){
      if(!latestSession||persistentShareWindow)return;
      const conn=presenceConn;
      if(conn&&conn.open){
        const asked=Date.now();try{conn.send({type:'ping',t:asked,rtt:0,weak:connState!=='ok'})}catch{}
        const check=later(()=>{if(presenceConn===conn&&lastPong<asked)rebuildPresence()},3000);check?.unref?.();
        return;
      }
      rebuildPresence();
    }
    window.addEventListener('online',reconnectNow);
    window.addEventListener('offline',()=>{if(latestSession)showConn('reconnecting')});
    // Self-heal: a tab that was in the background (timers are paused there) or a screen that woke up tries again at once.
    if(typeof document.addEventListener==='function')document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')reconnectNow()});
    function showRemovedNotice(){
      const note=document.createElement('div');note.setAttribute('role','status');
      note.style.cssText='position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483641;padding:12px 18px;border-radius:12px;background:#fff2ef;color:#8a2119;border:1px solid #e4a69e;font:700 15px system-ui,sans-serif;box-shadow:0 6px 24px #0003';
      note.textContent='Your teacher removed you from the class.';document.body.appendChild(note);later(()=>note.remove(),9000);
    }
    async function connectPresence(){
      presenceTimer=null;connectingSince=Date.now();
      const session=latestSession;
      if(!session||!sameStudent()){stopPresence();return}
      const room=session.roomId;
      if(removedRoom()===room||(presenceConn&&presenceConn.peer===room))return;
      stopPresence(true);
      try{
        if(!window.Peer)await loadRetry(new URL('class-pointer-prototype/vendor/peerjs-1.5.5.min.js',root).href);
        const peerOpts=await peerOptions(session.peerSide);step('options');const ownId='class-pointer-student-'+crypto.randomUUID(),own=new Peer(ownId,peerOpts);
        if(typeof own.on!=='function'||typeof own.connect!=='function'){try{own.destroy?.()}catch{}return}
        presencePeer=own;secondTry=false;
        // The first try asks for the pass while the connection service is still answering (both are needed; waiting in a row only cost time).
        // After a failure it waits again, so a service that is down never causes a pass to be asked for over and over.
        const askPass=()=>fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'joinIssue',room,classId,studentId:id,pin,peerId:ownId}),signal:AbortSignal.timeout(15000)});
        const early=presenceFailures?null:askPass();early?.catch?.(()=>{});
        own.on('call',incoming=>{if(presencePeer!==own){try{incoming.close()}catch{}return}incomingLesson(incoming)});
        classLink('wait','Connecting to your teacher’s class…');
        try{await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('timeout')),15000);own.once('open',()=>{clearTimeout(t);resolve()});own.once('error',e=>{clearTimeout(t);reject(e)})})}
        catch(e){if(presencePeer===own){flipPeerSide();}if(presencePeer===own)classLink('bad','Can’t connect – the classroom connection service could not be reached ('+(e?.type||e?.message||'error')+'). The school network may block it (0.peerjs.com, port 443). Trying again.');throw e}
        if(presencePeer!==own||latestSession?.roomId!==room)return;
        // The teacher's room may not be registered yet (student page opened as the lesson starts):
        // retry with backoff instead of giving up until a reload.
        own.on('error',e=>{if(presencePeer!==own)return;flipPeerSide();if(e?.type==='peer-unavailable')noteUnreachable(room);classLink('bad',e?.type==='peer-unavailable'?'Can’t connect – your teacher’s lesson is not reachable yet. Trying again.':'Can’t connect – classroom connection problem ('+(e?.type||'error')+'). Trying again.');retryPresence()});
        own.on('disconnected',()=>{if(presencePeer===own&&!own.destroyed){try{own.reconnect()}catch{}}});
        step('service');const response=await (early||askPass());step('pass');
        const ticket=await response.json().catch(()=>({}));
        if(presencePeer!==own)return;
        // Not in this class or signed out: stop (but say why). Server trouble: try again later.
        if(!response.ok||!ticket.ok){classLink('bad','Can’t connect – '+classLinkWhy(response.status,ticket.error));if(response.status>=400&&response.status<500&&response.status!==429){stopPresence();return}throw Error('ticket')}
        const first=own.connect(room,{reliable:true});presenceConn=first;
        const wire=conn=>{
        // PeerJS never reports a connection that simply does not open (ICE that fails right after the internet returns, a teacher page that
        // is busy): without a time limit that left the boy waiting for good. Give it OPEN_WAIT_MS, then try again like any other failure.
        const openTimer=later(()=>{if(presenceConn===conn&&!conn.open){presenceConn=null;try{conn.close()}catch{}classLink('bad','Can’t connect – your teacher’s page did not answer in time. Trying again.');retryPresence()}},OPEN_WAIT_MS);
        conn.on('open',()=>{cancelLater(openTimer);if(presenceConn===conn){step('open');conn.send({type:'join',presence:true,ticket:ticket.token,activity:activityName(),name:ticket.studentName,parts:true});startHeartbeat(conn);
          // Open but never admitted (no 'present' answer): same thing.
          later(()=>{if(presenceConn===conn&&!admitted){presenceConn=null;try{conn.close()}catch{}retryPresence()}},ADMIT_WAIT_MS)}});
        conn.on('data',message=>{
          if(presenceConn!==conn||!sameStudent()||!message||typeof message!=='object')return;
          noteSharing(message);
          if(message.type==='pong'){if(Number.isFinite(message.t)){rtt=Math.max(0,Date.now()-message.t);lastPong=Date.now()}return}
          if(message.type==='poll-state'){if(admitted)window.ClassPointerPoll?.fromTeacher(message);return}
          if(typeof message.type==='string'&&message.type.startsWith('present-')){if(admitted)void presentStudent(message,conn);return}
          // Interactive: the teacher's live activity, shown full screen; only the boy given control can tap it (interactive-view.js).
          if(typeof message.type==='string'&&message.type.startsWith('ia-')){if(admitted)window.ClassPointerInteractiveView?.fromTeacher(message);return}
          if(message.type==='present'){noteReached(room);admitted=true;connectingSince=0;reportScriptFailures();step('admitted');everConnected=true;presenceDelay=0;presenceFailures=0;classLink('ok','Connected to class (lesson …'+String(room).slice(-4)+')'+(latestSession?.studentScreenSharing===true?' – screen sharing is ON':''));mirrorParts=message.mirrorParts===true;setAsked(false);sendTabState();void presentStudent(null,conn);return}
          if(typeof message.type==='string'&&message.type.startsWith('board-')){
            if(admitted)window.ClassPointerBoards?.fromTeacher(message);
            return;
          }
          // The teacher's page refused a mark (too many marks, or not allowed): say so instead of letting it vanish quietly.
          if(message.type==='highlight-error'){
            if(admitted){const before=lessonStatus.textContent;lessonStatus.textContent='That mark could not be added. Try a shorter one, or ask your teacher.';setTimeout(()=>{if(lessonStatus.textContent.startsWith('That mark could not'))lessonStatus.textContent=before},4000)}
            return;
          }
          if(message.type==='lesson-tools'){if(admitted&&['none','point','highlight','pen','select'].includes(message.level)){const level=message.level==='select'?'pen':message.level,raised=level!==lessonLevel&&(level==='highlight'||level==='pen');lessonLevel=level;if(raised)lessonTool=level;lessonDraft=null;redrawToolbar();renderLessonMarks()}return}
          if(message.type==='lesson-marks'){if(admitted&&Array.isArray(message.strokes)&&message.strokes.length<=1500){if(!selDrag)selPreview=new Map();lessonMarks={points:message.points||{},strokes:message.strokes,members:Array.isArray(message.members)?message.members:[],marksInVideo:message.marksInVideo===true,boardBox:Number.isFinite(message.boardBox?.w)&&Number.isFinite(message.boardBox?.h)?{w:message.boardBox.w,h:message.boardBox.h}:null};renderLessonMarks()}return}
          if(message.type==='lesson-presentation'){if(!persistentShareWindow)announceLesson(message);return}
          // The teacher pressed Stop viewing on this student's screen: end the share in his sharing tab.
          // The teacher's Student Screens grid asks this student's picture to be light, full or paused.
          if(message.type==='share-quality'){if(admitted&&['light','full','paused'].includes(message.level)){if(stream)applyQuality(message.level);else if(holderState?.open)tell({type:'quality',level:message.level})}return}
          if(message.type==='share-stop'){if(admitted&&holderState?.open)tell({type:'stop'});return}
          // Live Screens: the teacher has the Student Screens grid open and asks this page to stream its own changes (light, full or off).
          if(message.type==='mirror-ctl'){if(admitted)void liveMirror(message.level,conn,message.slow===true,message.fresh===true).then(sendTabState);sendTabState();return}
          // Ask to share: the teacher asked this boy to share his screen, so his Share My Screen button is shown (see setAsked).
          if(message.type==='share-ask'){if(admitted&&!persistentShareWindow)setAsked(message.on===true);return}
          if(message.type==='removed'){try{sessionStorage.setItem('classPointerRemovedRoom',room)}catch{}if(holderState?.open)tell({type:'stop'});stopPresence();classLink('bad','Can’t connect – your teacher removed you from this lesson.');showRemovedNotice();return}
          // Already connected in the lesson or another window, or the lesson ended: check again later.
          if(['elsewhere','replaced','full'].includes(message.type)){classLink('bad',message.type==='full'?'Can’t connect – the class is full right now. Trying again soon.':'Can’t connect – you are already connected to this class in another window or tab.');stopPresence();schedulePresence(60000);return}
          if(message.type==='ended'){classLink('wait','Your teacher ended the lesson.');stopPresence()}
        });
        const lost=()=>{if(presenceConn===conn){presenceConn=null;if(!admitted)classLink('bad','Can’t connect – your teacher’s page did not accept the connection (your teacher may have refreshed). Trying again.');retryPresence()}};
        conn.on('close',lost);conn.on('error',lost);
        };
        wire(first);
        later(()=>{
          if(presencePeer!==own||presenceConn!==first||first.open||own.destroyed||own.disconnected)return;
          secondTry=true;const spare=own.connect(room,{reliable:true});if(!spare)return;
          spare.on('open',()=>{
            if(presencePeer===own&&presenceConn===first&&!first.open){presenceConn=spare;try{first.close()}catch{}}
            else if(presenceConn!==spare)try{spare.close()}catch{}
          });
          wire(spare);
        },jittered(SECOND_TRY_MS));
      }catch{if(latestSession?.roomId===room)retryPresence()}
    }
    function followSession(next){
      // The sharing tab never joins the class itself; the student's own tab does that.
      if(persistentShareWindow)return;
      if(!next){presenceTarget='';presenceDelay=0;stopPresence();return}
      if(next.roomId!==presenceTarget){presenceTarget=next.roomId;presenceDelay=0;presenceFailures=0;admitted=false;classLink('wait','Your teacher’s class moved to a new lesson. Joining it…');step('lesson');schedulePresence(followedOnce?400:50);followedOnce=true}
    }
    window.addEventListener('pagehide',stopPresence);
    // He is opening another page: tell the teacher's page, so his tile says so while his next page connects. (The connection itself ends at pagehide.)
    if(!persistentShareWindow)window.addEventListener('beforeunload',()=>{try{if(admitted&&presenceConn?.open)presenceConn.send({type:'leaving'})}catch{}});
    // The teacher locked Class Pointer for this class (Locks panel): leave the lesson and stop sharing at once. When it opens
    // again the normal follow of the lesson record starts the connection again (the server also refuses new tickets while locked).
    window.addEventListener('b3lock:class-pointer',event=>{
      if(event?.detail?.locked){
        try{stopPresence()}catch{}
        if(persistentShareWindow)studentStop();else if(stream)stop();
      }
      // Locked or unlocked, ask the school server again for this boy's permission: while it was locked the answer was "no", and a
      // lock that ends (or is lifted by the teacher) must bring the button back without anyone doing anything.
      try{if(latestSession&&sameStudent())void watchPermission(latestSession,true);else if(lastRows)void onSessions({val:()=>lastRows})}catch{}
    });
    // Another boy (or another class) signing in on this same page must not leave the old connection
    // running, and must not leave the new boy waiting for a refresh: drop everything that belonged to
    // the old identity, then adopt the new one in place and listen for his class's lesson.
    let switching=false,failedAttempt='';
    async function adoptNewIdentity(){
      if(switching)return;
      switching=true;
      try{
        stopPresence();stop();
        // A different student now uses this browser tab: end the previous student's sharing tab too.
        if(!persistentShareWindow&&holderState?.open)tell({type:'stop'});
        holderState=null;
        cancelLater(permissionRetryTimer);permissionRetryTimer=null;
        try{sessions.off('value',onSessions)}catch{}
        cancelLater(graceTimer);graceTimer=null;cancelLater(resubscribeTimer);resubscribeTimer=null;lastRows=null;
        latestSession=null;active=null;presenceTarget='';presenceDelay=0;presenceFailures=0;
        permissionKey='';permissionRequest++;permission={};permissionReady=false;permissionPending=false;holder.style.display='none';
        // The "removed from this lesson" note belongs to the previous boy's browser session only.
        try{sessionStorage.removeItem('classPointerRemovedRoom')}catch{}
        // Until a new boy is confirmed, nobody owns this connection (so the same boy signing back in is picked up too).
        id='';
        const nextId=sessionStorage.getItem('b3Games_studentId'),nextPin=sessionStorage.getItem('b3Games_classPin');
        if(!nextId||!nextPin||!(/^[A-Za-z0-9_-]{1,100}$/).test(nextId))return; // signed out: the timer tries again once someone signs in
        const attempt=nextId+':'+nextPin;
        if(attempt===failedAttempt)return;
        failedAttempt=attempt;
        const verified=await fetch(studentAuth,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'verify',studentId:nextId,pin:nextPin})});
        if(!verified.ok||!(await verified.json()).ok)return;
        const nextScope=await window.FunTorahStudentClass.resolve(firebase.database(),nextId);
        if(nextScope.workspaceId!==ws||!/^[A-Za-z0-9_-]{1,100}$/.test(nextScope.classId||''))return;
        // He may have switched again while this was checking.
        if(sessionStorage.getItem('b3Games_studentId')!==nextId)return;
        failedAttempt='';id=nextId;pin=nextPin;classId=nextScope.classId;
        const nextIds=await activeClassIds(nextId,classId);classIdSet=new Set(nextIds);
        sessions=makeSessionsSource(nextIds);
        sessions.on('value',onSessions,onSessionsError);
      }catch(error){console.warn('Class Pointer could not switch student',error)}
      finally{switching=false}
    }
    const identityTimer=typeof setInterval==='function'?setInterval(()=>{if(!switching&&!sameStudent())void adoptNewIdentity()},1000):null;
    identityTimer?.unref?.();
    window.addEventListener('pagehide',()=>{if(identityTimer)clearInterval(identityTimer)},{once:true});

    // A failed check (school network hiccup, busy server) must never end a share that is running. Only a clear
    // "no" from the school server, or the teacher turning sharing off, does. A failed check is tried again quietly.
    let permissionRetryTimer=null,permissionRetries=0,lockedRecheckTimer=null;
    function retryPermission(key){
      cancelLater(permissionRetryTimer);permissionRetryTimer=null;
      // Never gives up: a school network that is busy for ten minutes must not leave a boy without the button for the rest of the lesson.
      permissionRetryTimer=quietLater(()=>{
        permissionRetryTimer=null;
        if(permissionKey===key&&latestSession)void watchPermission(latestSession,true);
      },Math.min(30000,3000*2**Math.min(permissionRetries++,4)));
    }
    // Calling the teacher again after a dropped connection (see connectShare).
    const RECALL_DELAYS=[1000,2000,4000,8000,15000,30000,30000,30000];
    let recallTimer=null,recallAttempts=0,watchTimer=null,everLinked=false;
    async function watchPermission(session,again){
      const request=session?.destinationRequest,at=request?.at||session?.shareRequest?.at;
      const hasRequest=(request&&['screens','boards'].includes(request.mode))||(session?.studentScreenSharing===true&&Number.isFinite(at));
      // Sharing enabled without a request: the student may start sharing himself.
      const enabledOnly=!hasRequest&&session?.studentScreenSharing===true;
      if(!hasRequest&&!enabledOnly){permissionKey='';permission={};permissionReady=false;permissionPending=false;refreshSessionState();return}
      const key=session.roomId+':'+String(session.permissionRevision||'')+':'+(enabledOnly?'enabled':String(at||''));
      if(permissionKey===key&&permissionReady&&again!==true)return;
      if(permissionKey!==key){permissionRetries=0;cancelLater(permissionRetryTimer);permissionRetryTimer=null}
      // Until his own permission is confirmed the button is hidden, so a teacher's change hides it at once.
      // (A share already running is not interrupted while the check is in progress.)
      const keep=permission;permissionKey=key;permission={};permissionReady=false;permissionPending=true;const current=++permissionRequest;
      // (In the sharing tab the button stays while this is checked, so it never blinks out on a refresh. In the boy's own tab it is greyed.)
      if(stream){permission=keep;permissionReady=true}
      else if(!persistentShareWindow&&!holderState?.open)showLinked();
      // unsure: no clear answer came back (no internet, time-out, busy or broken server).
      let unsure=false,failedStatus=0,failedText='';
      try{
        let response,result;
        try{
          response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({action:'permissions',studentId:id,pin,classId,room:session.roomId}),signal:AbortSignal.timeout(10000)});
          result=await response.json();
        }catch(error){unsure=true;throw error}
        if(current!==permissionRequest||latestSession?.roomId!==session.roomId||permissionKey!==key)return;
        if(response.ok&&result?.ok){
          permission={screenSharingDenied:result.screenSharingDenied===true,whiteboardDenied:result.whiteboardDenied===true,locked:result.locked===true};permissionReady=true;permissionPending=false;permissionRetries=0;
          // Class Pointer is locked for now: ask again every so often, so the button is back by itself when the lock ends.
          if(result.locked===true){cancelLater(lockedRecheckTimer);lockedRecheckTimer=quietLater(()=>{lockedRecheckTimer=null;if(permissionKey===key&&latestSession)void watchPermission(latestSession,true)},20000)}
        }else if(enabledOnly&&response.status===403&&/no active student activity request/i.test(result?.error||'')){
          // The sharing service in use does not answer this question without a request yet; it still
          // refuses a student the teacher turned off when he tries to share.
          permission={};permissionReady=true;permissionPending=false;
        }else{
          unsure=response.status===429||response.status>=500;
          failedStatus=response.status;failedText=result?.error;
          throw Error(result?.error||'Could not check your sharing permissions.');
        }
      }catch{
        if(current===permissionRequest&&permissionKey===key){
          if(enabledOnly){permission={};permissionReady=true;permissionPending=false}
          // A share that is running keeps its last known permission; the check is simply tried again.
          else if(unsure&&(stream||holderState?.sharing)){permission=keep;permissionReady=true;permissionPending=false}
          else{permission={};permissionReady=false;permissionPending=unsure;status(unsure?'Checking with your teacher. One moment…':'Could not check sharing permissions. Ask your teacher to resend.');
            if(!unsure)classLink('bad','Screen sharing is ON but you can’t share – '+classLinkWhy(failedStatus,failedText));}
          if(unsure&&!enabledOnly)retryPermission(key);
        }
      }
      refreshSessionState();
    }
    function stop(){
      cancelLater(recallTimer);recallTimer=null;recallAttempts=0;cancelLater(watchTimer);watchTimer=null;everLinked=false;
      const prior=stream;stream=null;wantedQuality='full';try{call?.close()}catch{}call=null;
      // My screen is no longer shared: take the teacher's marks off it.
      if(prior){window.ClassPointerBoards?.clearScreenMarks?.();window.FTTAnnotate?.setReason('sharing',false)}
      try{peer?.destroy()}catch{}peer=null;
      prior?.getTracks().forEach(t=>t.stop());
      // The student's own tab shows what his sharing tab is doing.
      if(!persistentShareWindow){if(prior)tellTeacherStopped();showLinked();return}
      if(!resumeNeeded)clearResume();   // still waiting to resume: keep it, so a second refresh also offers Resume
      styleIdleButton();
      status(IDLE_TEXT);
      fallback.hidden=true;
      if(prior)report();
    }
    function status(text){label.textContent=text;if(persistentShareWindow)label.hidden=!text}
    function refreshSessionState(){
      const next=latestSession;
      settled=true;
      if(!permissionReady){
        const was=stream;active=null;if(was)stop();
        if(!persistentShareWindow){showLinked();return}
        // A lesson that is gone cannot be resumed; otherwise keep the Resume button while the permission is checked.
        if(!latestSession&&resumeNeeded){resumeNeeded=false;clearResume();styleIdleButton()}
        // Still being confirmed (sharing is on, the school server has not answered yet): the button, or its start-up stand-in, stays
        // on the page. A blank page with nothing to click is what a boy reads as "stuck".
        const confirming=permissionPending&&latestSession?.studentScreenSharing===true;
        if(confirming&&!resumeNeeded&&!(shareArea&&shareArea.children.length>1))setHolderDisplay('flex');
        else if(!confirming)setHolderDisplay(resumeNeeded?'flex':'none');
        if(!was)report();
        return;
      }
      const shareable=next?.studentScreenSharing===true&&permission?.screenSharingDenied!==true&&permission?.locked!==true?next:null;
      if(!shareable||!active||shareable.roomId!==active.roomId){if(stream)stop()}
      active=shareable;
      if(!persistentShareWindow){showLinked();return}
      // Permission is known and there is nothing to share to (sharing turned off, a "no" for this student): nothing to resume.
      if(resumeNeeded&&!active){resumeNeeded=false;clearResume();styleIdleButton()}
      setHolderDisplay(active||resumeNeeded?'flex':'none');
      if(active&&/One moment/.test(label.textContent))status('');
      report();
      // The sharing tab asks for the screen by itself as soon as it knows sharing is allowed.
      if(active&&!autoTried&&!stream&&!busy&&!sharePaused){autoTried=true;void beginShare()}
    }
    // ---------- Teacher connection drops (issue #801) ----------
    // When the teacher's page loses its database connection, the lesson is stamped teacherOfflineAt
    // instead of being deleted. A short drop must not end every boy's share or hide his button, so the
    // lesson still counts for a grace period. If the teacher has not returned by then, it counts as
    // over: this page stops its own capture and hides the button, exactly as when a lesson ends.
    // When the teacher returns the stamp is cleared and the button comes back without a refresh.
    const TEACHER_GRACE_MS=120000;
    let serverOffset=0,lastRows=null,graceTimer=null,resubscribeTimer=null,resubscribeDelay=0,lastStampRoom='',lastStampAt=0;
    try{firebase.database().ref('.info/serverTimeOffset').on('value',snapshot=>{serverOffset=Number(snapshot.val())||0})}catch{}
    const serverNow=()=>Date.now()+serverOffset;
    const teacherGone=v=>Number.isFinite(v.teacherOfflineAt)&&serverNow()-v.teacherOfflineAt>=TEACHER_GRACE_MS;
    function current(rows){
      // When two lessons compete (a boy in two classes), a lesson whose teacher page stopped stamping "I am alive" for 3 minutes ranks
      // below one that is still stamping. This is ONLY used to choose between lessons: a lesson is never ended because of it.
      const frozen=v=>Number.isFinite(v.lastSeenAt)&&serverNow()-v.lastSeenAt>=180000;
      const eligible=Object.entries(rows||{}).filter(([key,v])=>v&&v.roomId===key&&/^class-pointer-[a-f0-9-]{36}$/.test(key)
        &&Number.isFinite(v.createdAt)&&Date.now()-v.createdAt<14400000&&Date.now()-v.createdAt>=-60000&&!teacherGone(v));
      // Skip a lesson whose teacher could not be reached (see noteUnreachable), but only when another live lesson exists.
      const usable=eligible.filter(([key])=>!(badRooms.get(key)>Date.now()));
      const pool=usable.length?usable:eligible;
      // Inside ONE class the class's own teacher (lead) beats an administrator, then the newest lesson wins (as always).
      const inClass=(a,b)=>(frozen(a[1])-frozen(b[1]))||((b[1].leadTeacher!==false)-(a[1].leadTeacher!==false))||b[1].createdAt-a[1].createdAt||(a[0]<b[0]?1:-1);
      const bestOfClass=new Map();
      for(const entry of pool){const c=entry[1].__classId||'';const best=bestOfClass.get(c);if(!best||inClass(entry,best)<0)bestOfClass.set(c,entry)}
      // BETWEEN classes (a boy in two classes, e.g. B5 Morning and B5 Afternoon) the lesson opened most recently wins: a teacher's
      // older lesson in the other class, left open, must not hold the boys away from the class that is teaching now.
      const ranked=[...bestOfClass.values()].sort((a,b)=>(frozen(a[1])-frozen(b[1]))||b[1].createdAt-a[1].createdAt||(a[0]<b[0]?1:-1));
      return ranked[0]?.[1]||null;
    }
    reevaluateLessons=()=>{if(lastRows)void onSessions({val:()=>lastRows})};
    // No database event arrives when the grace period runs out, so look again at that moment.
    function watchGrace(next){
      cancelLater(graceTimer);graceTimer=null;
      if(!next||!Number.isFinite(next.teacherOfflineAt))return;
      const rows=lastRows;
      graceTimer=later(()=>{graceTimer=null;if(lastRows===rows)void onSessions({val:()=>rows})},Math.max(250,next.teacherOfflineAt+TEACHER_GRACE_MS-serverNow()+250));
      graceTimer?.unref?.();
    }
    async function onSessions(snapshot){
      // Student switching must never reuse another boy's classroom invitation.
      if(sessionStorage.getItem('b3Games_studentId')!==id){
        if(stream)stop();
        latestSession=null;active=null;permissionKey='';permissionRequest++;permission={};permissionReady=false;permissionPending=false;holder.style.display='none';
        followSession(null);
        return;
      }
      resubscribeDelay=0;
      lastRows=snapshot.val();
      const next=current(lastRows);
      // The lesson that is live right now decides which of his classes this page is working in.
      if(next&&next.__classId&&next.__classId!==classId){classId=next.__classId;logClass=classId}
      // Tell the lock check which class is teaching now: that class's locks govern his tools (not another class's).
      try{const liveClass=next?(next.__classId||classId):'';if((window.ClassPointerLiveClass||'')!==liveClass){window.ClassPointerLiveClass=liveClass;window.dispatchEvent(new Event('b3:live-class'))}}catch{}
      watchGrace(next);
      latestSession=next;
      try{setShareIdleOffer(next?.shareMayBeLeftOn===true)}catch{}
      if(!next)classLink('wait',lastRows&&Object.keys(lastRows).length?'No open lesson right now (the last one is old or ended). Waiting for your teacher.':'Waiting for your teacher to open Class Pointer for your class ('+classId+').');
      else if(!admitted)classLink('wait','Found your teacher’s lesson. Connecting…');
      // The teacher stamped "I am alive" while this boy is waiting between tries: try now (spread over a couple of seconds so a whole
      // class does not knock in the same moment) instead of waiting out a long retry delay.
      if(next&&Number.isFinite(next.lastSeenAt)&&next.roomId===presenceTarget&&next.roomId===lastStampRoom&&next.lastSeenAt!==lastStampAt&&!admitted&&presenceTimer&&presenceDelay>3000){presenceDelay=2000;schedulePresence(300+Math.floor(Math.random()*REJOIN_SPREAD_MS))}
      lastStampRoom=next?.roomId||'';lastStampAt=Number.isFinite(next?.lastSeenAt)?next.lastSeenAt:0;
      followSession(next);
      if(next)await watchPermission(next);else{permissionKey='';permissionRequest++;permission={};permissionReady=false;permissionPending=false;refreshSessionState()}
    }
    // The database refuses a student who is signed in for another class, or whose class does not have Class Pointer turned on.
    // Say which, instead of showing a scary error to every student of a class that simply does not use Class Pointer.
    function explainRefusal(error,forClass){
      const code=error?.code||error?.message||'database refused';
      const denied=/permission_denied/i.test(String(code));
      if(!denied){classLink('bad','Can’t connect – your class’s lesson list could not be read ('+code+'). Retrying.');return}
      const generic=()=>{if(forClass===classId)classLink('bad','Can’t connect – the lesson list is blocked for your sign-in (PERMISSION_DENIED). Either Class Pointer is not turned on for your class ('+forClass+'), or you are signed in for a different class. Sign out and sign in again, or tell your teacher.')};
      try{
        firebase.database().ref('b3Games/workspaces/'+ws+'/classes/'+forClass+'/toolGrants/class-pointer').once('value').then(snapshot=>{
          if(forClass!==classId)return;
          if(snapshot.val()!==true&&!['et','wt'].includes(forClass))classLink('wait','Class Pointer is not turned on for your class ('+forClass+'), so there is no class lesson to join.');
          else generic();
        },generic);
      }catch{generic()}
    }
    function onSessionsError(error){
      explainRefusal(error,classId);
      stopPresence();latestSession=null;permissionKey='';permissionRequest++;permission={};permissionReady=false;permissionPending=false;active=null;holder.style.display='none';stop();
      // The database cancelled this listener. Without listening again this boy would have no
      // Share My Screen button for the rest of the day, so try again, slowly.
      cancelLater(graceTimer);graceTimer=null;lastRows=null;
      cancelLater(resubscribeTimer);resubscribeDelay=Math.min(60000,(resubscribeDelay||5000)*2);
      const watched=sessions;
      resubscribeTimer=later(()=>{resubscribeTimer=null;if(sessions===watched&&sameStudent())sessions.on('value',onSessions,onSessionsError)},resubscribeDelay);
      resubscribeTimer?.unref?.();
    }
    sessions.on('value',onSessions,onSessionsError);
    // ---------- Keeping a running share connected ----------
    // The picture travels over a direct connection that a school network can drop for a moment. While the
    // screen is still being captured and sharing is still allowed, the sharing tab quietly gets a fresh
    // ticket and calls the teacher again (a few tries, waiting longer each time) instead of ending the share.
    // The tries add up to about two minutes, the same time a lesson survives a teacher who went offline;
    // after that, or as soon as the lesson counts as over, the capture is released.
    function dropCall(){
      cancelLater(watchTimer);watchTimer=null;
      const oldCall=call;call=null;try{oldCall?.close()}catch{}
      const oldPeer=peer;peer=null;try{oldPeer?.destroy()}catch{}
    }
    async function issueTicket(lesson){
      // A missing, blocked or unavailable Cloud Function can surface as a
      // generic "Failed to fetch" after the student approves screen capture.
      let response;
      try{
        response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({action:'issue',studentId:id,pin,classId,room:lesson.roomId}),
          signal:AbortSignal.timeout(15000)});
      }catch{
        const error=new Error('Activity sharing service unavailable. Please retry or ask your teacher.');
        error.code='ACTIVITY_SHARE_NETWORK';throw error;
      }
      let ticket;
      try{ticket=await response.json()}catch{
        const error=new Error('Activity sharing service returned an invalid response. Please retry or ask your teacher.');
        error.code='ACTIVITY_SHARE_NETWORK';throw error;
      }
      if(!response.ok||!ticket?.ok){
        const error=new Error(ticket?.error||'Screen sharing is not allowed.');
        error.status=response.status;
        if(response.status===404||response.status>=500)error.code='ACTIVITY_SHARE_NETWORK';
        if(response.status===403&&/turned off your screen sharing/i.test(ticket?.error||''))error.code='ACTIVITY_SHARE_DENIED';
        throw error;
      }
      return ticket;
    }
    // The teacher's Student Screens grid asks for less: 'light' (about 480p, 3 pictures a second), 'full' (the sharp
    // picture, used when the teacher opens this screen large) or 'paused' (nobody is looking, so nothing is sent).
    // This is applied to what this computer sends, so the teacher's computer has less to decode, not just less to draw.
    let wantedQuality='full';
    function applyQuality(level){
      if(['light','full','paused'].includes(level))wantedQuality=level;
      try{
        const sender=call?.peerConnection?.getSenders?.().find(item=>item.track?.kind==='video');
        if(!sender?.getParameters||!sender?.setParameters)return;
        const parameters=sender.getParameters();
        if(!parameters.encodings||!parameters.encodings.length)parameters.encodings=[{}];
        const encoding=parameters.encodings[0],height=Number(sender.track?.getSettings?.().height)||1080;
        if(wantedQuality==='paused')encoding.active=false;
        else{
          encoding.active=true;
          if(wantedQuality==='light'){encoding.maxFramerate=3;encoding.maxBitrate=300000;encoding.scaleResolutionDownBy=Math.max(1,height/480)}
          else{encoding.maxFramerate=8;encoding.maxBitrate=2500000;encoding.scaleResolutionDownBy=1}
        }
        sender.setParameters(parameters).catch(()=>{});
      }catch{}
    }
    // resume: calling again for a share that is already running (the teacher's page keeps the same tile).
    async function connectShare(lesson,captured,resume){
      const usable=()=>active?.roomId===lesson.roomId&&captured.active&&(!resume||stream===captured);
      const ticket=await issueTicket(lesson);
      if(!usable())throw Error('The lesson ended or sharing permission changed.');
      if(!window.Peer)await loadRetry(new URL('class-pointer-prototype/vendor/peerjs-1.5.5.min.js',root).href);
      const peerOpts=await peerOptions(lesson?.peerSide);const connection=new Peer('class-pointer-activity-'+crypto.randomUUID(),peerOpts);
      peer=connection;
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('Connection timed out')),15000);
        connection.once('open',()=>{clearTimeout(timeout);resolve()});
        connection.once('error',e=>{clearTimeout(timeout);reject(e)});
      });
      if(peer!==connection||!usable())throw Error('The lesson ended or sharing permission changed.');
      const media=connection.call(lesson.roomId,captured,{metadata:{kind:'activity-screen',token:ticket.token,...(resume?{resume:true}:{})}});
      if(!media)throw Error('The teacher is not connected.');
      call=media;if(!resume)stream=captured;
      const lost=()=>{if(call===media)connectionLost()};
      media.on('close',lost);media.on('error',lost);
      // The connection service socket may drop while the picture keeps flowing: reconnect it, do not end the share.
      connection.on?.('disconnected',()=>{if(peer===connection&&!connection.destroyed){try{connection.reconnect()}catch{}}});
      // The teacher's page could not be reached at all (its own connection is down for a moment): call again later.
      connection.on?.('error',error=>{if(peer===connection&&error?.type==='peer-unavailable'){flipPeerSide();lost()}});
      let linked=false,dropTimer=null;
      const isLinked=()=>['connected','completed'].includes(media.peerConnection?.iceConnectionState);
      media.on('iceStateChanged',state=>{
        if(call!==media)return;
        if(state==='connected'||state==='completed'){
          linked=true;everLinked=true;recallAttempts=0;cancelLater(watchTimer);watchTimer=null;cancelLater(dropTimer);dropTimer=null;
          if(wantedQuality!=='full')applyQuality();
          if(stream===captured)status(sharingText());
        }else if(state==='disconnected'&&!dropTimer){
          // The browser gives up by itself only after a long while. If the picture is still cut off after a
          // few seconds, call again now; the teacher keeps seeing the last picture meanwhile.
          dropTimer=quietLater(()=>{dropTimer=null;if(call===media&&!isLinked())lost()},12000);
        }
      });
      // The call never connected (teacher unreachable or the school network blocked it): try again.
      // (Only where the connection state can be read at all; otherwise a share is never dropped on a guess.)
      watchTimer=quietLater(()=>{watchTimer=null;if(call===media&&media.peerConnection&&!linked&&!isLinked())lost()},25000);
    }
    function connectionLost(){
      if(!stream)return;
      // A brand-new share that never reached the teacher is not retried in the background: say so plainly.
      if(!everLinked){giveUp('Your screen did not reach your teacher. Click Share My Screen to try again.');return}
      dropCall();
      scheduleRecall();
    }
    function giveUp(text){stop();status(text||(persistentShareWindow?'Sharing stopped.':'Sharing stopped. Click Share My Screen to share again, or close this tab.'))}
    function scheduleRecall(){
      if(recallTimer||!stream)return;
      if(!active||!stream.active||!sameStudent()||recallAttempts>=RECALL_DELAYS.length){giveUp();return}
      status('Reconnecting to your teacher…');
      recallTimer=quietLater(async()=>{
        recallTimer=null;
        const captured=stream,lesson=active;
        if(!captured)return;
        if(!lesson||!captured.active||!sameStudent()){giveUp();return}
        recallAttempts++;
        try{await connectShare(lesson,captured,true)}
        catch(error){
          if(stream!==captured)return; // stopped in the meantime
          dropCall();
          // The teacher turned this student off: a clear no. Everything else is tried again.
          if(error?.code==='ACTIVITY_SHARE_DENIED'){giveUp(error.message);permission={...permission,screenSharingDenied:true};refreshSessionState();return}
          if(error?.status===401){giveUp('Please sign in again, then share your screen.');return}
          scheduleRecall();
        }
      },RECALL_DELAYS[recallAttempts]);
    }
    async function beginShare(){
      if(stream){studentStop();return}
      if(sharePaused||lessonOnAir)return;   // the teacher's presentation comes first
      if(!active&&!busy&&(resumeNeeded||permissionPending)){
        // Sharing is not confirmed for this boy yet. Say so, and never leave that sentence on the page once it is: it is cleared
        // the moment sharing is confirmed (or given up after a few seconds), so the button is simply ready to click again.
        status('One moment…');
        cancelLater(oneMomentTimer);oneMomentTimer=quietLater(()=>{oneMomentTimer=null;if(label.textContent==='One moment…'){status('');if(!active&&resumeNeeded&&!permissionPending){resumeNeeded=false;clearResume();styleIdleButton()}}},6000);
        return;
      }
      if(busy||!active||!sameStudent())return;
      const lesson=active;
      busy=true;btn.disabled=true;
      let captured=null;
      try{
        if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Use Chrome or Edge on a computer.');
        // Capture must be called synchronously from the user click, before any await.
        const capturePromise=navigator.mediaDevices.getDisplayMedia({
          video:{displaySurface:'monitor',frameRate:{ideal:5,max:8}},audio:false,
          selfBrowserSurface:'exclude',surfaceSwitching:'exclude',monitorTypeSurfaces:'include'
        });
        captured=await capturePromise;
        const displaySurface=captured.getVideoTracks()[0]?.getSettings?.().displaySurface;
        if(displaySurface&&displaySurface!=='monitor')throw Error('Please choose Entire Screen in the browser picker.');
        if(!sameStudent()||active?.roomId!==lesson.roomId||!captured.active)throw Error('The lesson ended or sharing permission changed.');
        status('Connecting to teacher…');
        await connectShare(lesson,captured,false);
        captured.getVideoTracks()[0]?.addEventListener('ended',studentStop,{once:true});
        resumeNeeded=false;clearResume();
        styleSharingButton();
        status(sharingText());
        window.FTTAnnotate?.setReason('sharing',true);
      }catch(error){
        captured?.getTracks().forEach(t=>t.stop());
        // A failure must release media/peer resources without erasing the error or reopening a blocking dialog.
        stop();
        const networkFailure=error?.code==='ACTIVITY_SHARE_NETWORK';
        // InvalidStateError: this browser only opens its screen picker after a click in this tab.
        // In the sharing tab the big button is the whole instruction: no sentence for "needs a click" or "cancelled".
        const justClick=persistentShareWindow&&(error?.name==='NotAllowedError'||error?.name==='InvalidStateError');
        status(justClick?'':error?.name==='NotAllowedError'?'Sharing canceled. Click Share My Screen to try again.':error?.name==='InvalidStateError'?'Click Share My Screen to choose your screen.':error.message||'Could not share.');
        if(networkFailure)fallback.hidden=false;
        // The teacher has turned this student off: hide the button until the teacher changes it.
        if(error?.code==='ACTIVITY_SHARE_DENIED'){permission={...permission,screenSharingDenied:true};refreshSessionState()}
      }
      finally{busy=false;btn.disabled=false;report()}
    }
    function shareClick(){
      if(persistentShareWindow){void beginShare();return}
      // This page is sharing by itself (no sharing tab could be opened): the button stops it.
      if(stream){stop();return}
      // In the student's own tab the button opens the sharing tab, or ends it.
      if(holderState?.open){
        tell({type:'stop'});label.textContent='Stopping…';
        // The sharing tab normally answers within a moment. If it does not (it was closed, or frozen in the background) this
        // page must not wait on it: after a few seconds it counts as gone and the boy can share again.
        const waitedFor=holderState;
        quietLater(()=>{if(holderState===waitedFor&&Date.now()-holderSeen>=2500){holderState=null;window.ClassPointerBoards?.clearScreenMarks?.();showLinked()}},3000);
        return;
      }
      if(!active&&!busy&&permissionPending){label.textContent='Checking with your teacher. One moment…';return}
      openHolder();
    }
    btn.addEventListener('click',shareClick);
    window.addEventListener('pagehide',()=>{
      // Changing pages in the student's own tab never stops the sharing tab.
      const wasSharing=!!stream;
      stop();
      // This sharing tab itself is being refreshed or closed: the capture ends with the page, so remember that it was
      // sharing and offer Resume when it loads again.
      if(persistentShareWindow&&wasSharing)rememberSharing();
      if(persistentShareWindow)tell({type:'holder',open:false,sharing:false});
    });
    report();
  }catch(error){console.warn('Class Pointer activity sharing unavailable',error)}
})();
