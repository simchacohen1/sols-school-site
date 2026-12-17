'use strict';
/* Two teacher tabs: one shares, one watches Student Screens (2026-12-17). Only one tab runs the lesson; any other Class Pointer tab of the
   class is a Student Screens window (teacher-tabs.js) that cannot reach a boy with a whiteboard, a PDF or an Interactive. B3 ET's teacher
   opened his Interactive in such a tab: "0/9 see it", and no word about why.
   The rule now: the tab that SHARES runs the lesson, whichever tab was opened first.
   - He starts to share in a tab that only watches, and the other tab shows nothing: the lesson moves here by itself, with no question.
   - The teaching tab was closed and this is the one that is left: the same, at once (live 17 Dec 2026: the last tab went on watching nobody).
   - The other tab is showing something (or has the boys' whiteboards open): it stays in charge, and he is asked first.
   The tab that gave the lesson away becomes the Student Screens window. The boys' pages follow by themselves in a few seconds, and what he
   opened is sent to each boy as he arrives. A tab that only watches never asks for the lesson.
   The tabs talk over a same-computer BroadcastChannel. Nothing leaves this computer and nothing is stored. */
(function(){
  if(window.ClassPointerTeachHere)return;
  const params=new URL(location.href).searchParams;
  const classId=params.get('class')||'',ws=(window.B3_APP_CONTEXT&&window.B3_APP_CONTEXT.workspaceId)||'';
  const NAME='cp-teach-here:'+ws+':'+classId,tab='h'+Math.random().toString(36).slice(2,10);
  // How long the other tab may take to say what it shows, and to save and end. After that this tab goes ahead: the newest lesson of a class
  // wins (dashboard-session.js). A file or screen chooser must open within 5 seconds of his click, so his choice opens after RUN_MS at most.
  const USED_MS=1200,SAVE_MS=3000,ANSWER_MS=9000,RUN_MS=3500,START_MS=20000;
  // What shows something to the boys. My files and Fill-in worksheet also work without a lesson, so they open as usual.
  const SCREEN='#shareScreen,#openBrowserTab,.cp-source-tile[data-source="shareScreen"]';
  const TEACHES=SCREEN+',#openWhiteboard,#openPdf,#openWebpage,#openInteractive,.cp-source-tile:not([data-source="pointerPdfLibrary"]):not([data-source="pointerWorksheet"]),.cp-mode-btn[data-mode="board"]';
  const $=id=>document.getElementById(id),tabs=()=>window.ClassPointerTeacherTabs,companion=()=>tabs()?.isCompanion?.()===true;
  const teaching=()=>!companion()&&window.ClassPointerBridge?.started?.()===true;
  const sleep=ms=>new Promise(r=>setTimeout(r,ms)),wait=(promise,ms)=>Promise.race([Promise.resolve(promise).catch(()=>{}),sleep(ms)]);
  const until=async(done,ms)=>{const end=Date.now()+ms;while(!done()&&Date.now()<end)await sleep(50);return done()};
  // A Student Screens window replaces a few of these with "ask the other tab"; a tab that takes the lesson needs its own back.
  const dash=window.ClassPointerDashboard,ownDash=dash?{...dash}:null;
  let chan=null,veil=null,busy=false,hear=null;
  const post=m=>{try{chan?.postMessage({...m,from:tab})}catch{}};
  // Waits for one answer to this tab: its message, or null when no tab answered.
  const answer=(type,ms)=>new Promise(resolve=>{const timer=setTimeout(()=>{hear=null;resolve(null)},ms);hear=m=>{if(m.t!==type)return;clearTimeout(timer);hear=null;resolve(m)}});
  const save=()=>{try{return wait(window.FTTSavedWork?.auto?.flush?.(),SAVE_MS)}catch{return Promise.resolve()}};

  // ---------- the tab that runs the lesson ----------
  // Is it showing anything? Also a presentation he put aside to look at Student Screens ("Resume presenting"), and the boys' own whiteboards.
  function used(){
    const held=$('cpResumePresenting');
    return !!(window.ClassPointerBridge?.lessonKind?.()||window.ClassPointerInteractive?.active?.()||window.ClassPointerBoards?.workspace?.()==='boards'||held&&!held.hidden);
  }
  async function give(to){
    if(busy||!teaching())return;
    busy=true;
    try{
      await save();
      let ended=null;
      document.dispatchEvent(new CustomEvent('class-pointer-taken-over',{detail:{movedHere:true,quiet:true,ended:p=>{ended=p}}}));
      await wait(ended,ANSWER_MS-SAVE_MS-1000);
      const started=answer('teaching',START_MS);
      post({t:'given',to});
      // This tab is the Student Screens window from now on. The other one never started: say so, with a button to go on here.
      document.dispatchEvent(new CustomEvent('class-pointer-watch-only',{detail:{ok:!!await started}}));
    }finally{busy=false}
  }
  function onMessage(m){
    if(!m||typeof m!=='object'||m.from===tab)return;
    if(m.t==='used?'){if(teaching())post({t:'used',to:m.from,used:used()})}
    else if(m.t==='take')void give(m.from);
    else if(m.to===tab)hear?.(m);
  }
  if(classId&&typeof BroadcastChannel==='function'){try{chan=new BroadcastChannel(NAME);chan.onmessage=event=>onMessage(event.data)}catch{chan=null}}

  // ---------- the tab that wants to share ----------
  async function take(run,needsLesson,alone){
    const clicked=Date.now();
    window.ClassPointerBridge?.status?.('Moving your lesson to this tab…');
    // Off Student Screens first: while that is open, a lesson is not shown to the boys.
    if(window.ClassPointerBoards?.workspace?.())document.querySelector('.cp-workspace-tab[data-workspace="teach"]')?.click();
    // No tab answers: there is nobody to wait for. A stuck one gives way by itself, because the newest lesson of a class wins.
    const given=alone?null:answer('given',ANSWER_MS);post({t:'take'});
    const from=(await given)?.from;
    tabs()?.stopCompanion?.();
    if(dash)Object.assign(dash,ownDash);
    // It was opened as "Student Screens": from now on it is the teaching tab, also after a refresh.
    const url=new URL(location.href);for(const k of ['view','sendEveryoneShare','sendEveryoneBoards'])url.searchParams.delete(k);
    try{history.replaceState(history.state,'',url.href)}catch{}
    document.dispatchEvent(new CustomEvent('class-pointer-teach-here'));
    const started=until(teaching,START_MS);
    await (needsLesson?started:wait(started,Math.max(0,RUN_MS-(Date.now()-clicked))));
    if(!companion())try{run?.()}catch{}
    if(await started&&from)post({t:'teaching',to:from});
  }
  async function want(run,needsLesson){
    if(busy||veil)return;
    busy=true;
    try{
      const reply=answer('used',USED_MS);post({t:'used?'});
      const other=await reply;
      if(other?other.used===false:tabs()?.ownerClosed?.()===true)await take(run,needsLesson,!other);
      else if(await question(!other))await take(run,needsLesson,!other);
    }finally{busy=false}
  }
  function question(silent){
    return new Promise(resolve=>{
      const done=v=>{veil?.remove();veil=null;resolve(v)};
      veil=document.createElement('div');veil.id='cpTeachHere';veil.setAttribute('role','alertdialog');veil.setAttribute('aria-modal','true');veil.setAttribute('aria-labelledby','cpTeachHereTitle');
      veil.style.cssText='position:fixed;inset:0;z-index:2147483600;display:flex;align-items:center;justify-content:center;background:#0f172acc;font:16px/1.5 system-ui,sans-serif';
      const box=document.createElement('div');box.style.cssText='max-width:480px;margin:16px;padding:22px;border-radius:16px;background:#fff;color:#0f172a;box-shadow:0 20px 60px #0006';
      const h=document.createElement('h2');h.id='cpTeachHereTitle';h.style.cssText='margin:0 0 8px;font-size:20px';h.textContent=silent?'Your other Class Pointer tab does not answer':'You are sharing from another tab';
      const p=document.createElement('p');p.style.cssText='margin:0 0 16px';
      p.textContent=silent?'If it is closed or stuck, go on here. The boys then follow this tab.':'The boys follow that tab. Share from this tab instead? What is open in the other tab closes (a whiteboard is saved in My files), and that tab shows Student Screens.';
      const row=document.createElement('div');row.style.cssText='display:flex;gap:10px;flex-wrap:wrap';
      const yes=document.createElement('button');yes.type='button';yes.id='cpTeachHereYes';yes.textContent='Share from this tab';
      yes.style.cssText='min-height:44px;padding:0 18px;border:0;border-radius:10px;background:#1d4ed8;color:#fff;font:800 16px system-ui;cursor:pointer';
      const no=document.createElement('button');no.type='button';no.textContent='Cancel';
      no.style.cssText='min-height:44px;padding:0 18px;border:1px solid #94a3b8;border-radius:10px;background:#fff;color:#0f172a;font:700 16px system-ui;cursor:pointer';
      yes.addEventListener('click',()=>done(true));no.addEventListener('click',()=>done(false));
      row.append(yes,no);box.append(h,p,row);veil.append(box);document.body.append(veil);
      try{yes.focus()}catch{}
    });
  }
  // false: go on as usual. true: this tab has no lesson yet; `run` is done once it has (or not at all, when he cancels).
  function ask(run,needsLesson){if(!companion())return false;void want(run,needsLesson===true);return true}
  // First in line, before the buttons' own handlers. The same button is pressed again when the lesson is here.
  window.addEventListener('click',event=>{
    const button=companion()&&event.target?.closest?.(TEACHES);if(!button)return;
    event.preventDefault();event.stopImmediatePropagation();
    ask(()=>button.click(),button.matches(SCREEN));
  },true);
  // Anything else that starts to show a board or a PDF to the boys from here (My files, ▶ Show to students). It is open already.
  document.addEventListener('class-pointer-document-presentation',event=>{if(event.detail?.stream)ask(null)});
  // Sharing a screen is off until a lesson runs; here the click moves the lesson first.
  document.addEventListener('classpointer:companion',()=>{for(const id of ['shareScreen','openBrowserTab'])if($(id))$(id).disabled=false});
  window.ClassPointerTeachHere={ask};
})();
