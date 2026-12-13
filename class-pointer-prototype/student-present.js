'use strict';
/* Show to class (boy's side). Two jobs:
   1. "I want to show": a small button that asks the teacher to let this boy show his page to the class. Only the teacher decides.
   2. While the teacher is showing a boy, that boy's live page is drawn large over this page, with his name on top, until the teacher stops it.
      It replays the same Live Screens stream (rrweb events, not video) with live-mirror-teacher.js, a few times a second, so it is light on the CPU.
   Loaded by activity-share.js after the boy is admitted to the lesson. Nothing is stored. */
(function(){
  if(window.ClassPointerPresentStudent)return;
  const here=document.currentScript?.src||'';
  const STALE_MS=20000,ASK_GAP_MS=15000,NOTE_MS=5000,BAR_H=44,RESERVE_H=26;
  const KEY={studentId:'present'};
  let send=null,cur=null,staleTimer=0,asked=false,askedAt=0,noteTimer=0,note='',pill=null,reserve=null,overlay=null,title=null,stage=null,libPromise=null,hideOwn=null,placeTimer=0;

  const el=(tag,css,text)=>{const e=document.createElement(tag);if(css)e.style.cssText=css;if(text!==undefined)e.textContent=text;return e};
  function loadLib(){
    if(window.ClassPointerLiveMirror&&window.ClassPointerLiveMirror.attach)return Promise.resolve();
    if(libPromise)return libPromise;
    libPromise=new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src=new URL('live-mirror-teacher.js?v=20261213-hidepill1',here).href;
      s.onload=resolve;s.onerror=()=>{libPromise=null;reject(new Error('mirror'))};document.head.appendChild(s);
    });
    return libPromise;
  }
  const tell=m=>{try{return !!(send&&send(m))}catch{return false}};

  // ---- "I want to show" ----
  function setReserve(on){
    if(!on){if(reserve){reserve.remove();reserve=null}return}
    if(reserve)return;
    // The button gets its own strip along the bottom edge (like the "your teacher can see your screen" note): the page is made a little shorter
    // so nothing sits under it. "html body" beats the note's own rule, which is 20px, so this strip always fits both.
    reserve=document.createElement('style');reserve.id='fttPresentReserve';
    reserve.textContent='html{overflow:hidden!important;height:100%!important}html body{height:calc(100% - '+RESERVE_H+'px)!important;overflow:auto!important;box-sizing:border-box!important}';
    (document.head||document.documentElement).appendChild(reserve);
  }
  function showNote(text){
    note=text;clearTimeout(noteTimer);
    if(text)noteTimer=setTimeout(()=>{note='';renderPill()},NOTE_MS);
    renderPill();
  }
  // Where the button lives. On a normal page: its own strip along the bottom edge. While the boy's whiteboard is open (a full-screen layer
  // above the page), inside the whiteboard's own top bar, as one more button in the row, so it is seen and never sits on the board's tools.
  const PILL_FIXED='position:fixed;left:8px;bottom:2px;z-index:2147483000;height:22px;padding:0 10px;border-radius:999px;border:1px solid #2563eb;background:#eff6ff;color:#1e3a8a;font:700 12px/20px system-ui,sans-serif;cursor:pointer;max-width:max(90px,calc(50vw - 140px));overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  const PILL_IN_BAR='position:static;flex:0 1 auto;min-width:0;height:32px;padding:0 12px;border-radius:999px;border:2px solid #2563eb;background:#eff6ff;color:#1e3a8a;font:800 13px/28px system-ui,sans-serif;cursor:pointer;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  function boardBar(){
    try{
      if(typeof document.querySelector!=='function')return null;
      const bar=document.querySelector('#myBoard:not([hidden]) .boards-bar');
      return bar&&bar.getClientRects().length?bar:null;
    }catch{return null}
  }
  function placePill(){
    if(!pill)return;
    const bar=boardBar();
    if(bar){
      if(pill.parentNode!==bar){const back=Array.from(bar.children).find(b=>/Back to/i.test(b.textContent||''));bar.insertBefore(pill,back||null);pill.style.cssText=PILL_IN_BAR;paintPill()}
      setReserve(false);
    }else{
      if(pill.parentNode!==document.documentElement){document.documentElement.appendChild(pill);pill.style.cssText=PILL_FIXED;paintPill()}
      setReserve(true);
    }
  }
  function paintPill(){
    if(!pill)return;const self=!!(cur&&cur.self);
    pill.style.background=self?'#fee2e2':asked?'#fef3c7':'#eff6ff';pill.style.borderColor=self?'#dc2626':asked?'#d97706':'#2563eb';
  }
  function renderPill(){
    const wanted=!!send&&!(cur&&!cur.self);   // not while somebody else is being shown (the overlay covers the page)
    if(!wanted){if(pill){pill.remove();pill=null}clearInterval(placeTimer);placeTimer=0;setReserve(false);return}
    if(!pill){
      pill=el('button',PILL_FIXED);
      pill.id='fttPresentAsk';pill.type='button';pill.className='rr-block ftt-mirror-hide';   // blanked in the boy's Live Screens picture, and hidden outright in every replay (live-mirror-teacher.js)
      pill.addEventListener('click',onPill);
      document.documentElement.appendChild(pill);   // child of <html>, like the note: some pages hide every body child behind a login gate
      placeTimer=setInterval(placePill,1000);
    }
    placePill();
    const self=!!(cur&&cur.self);
    pill.disabled=self;
    pill.textContent=self?'📺 You are showing the class':note?note:asked?'✋ Asked your teacher… (tap to cancel)':'✋ I want to show';
    pill.title=self?'Your teacher is showing your screen to the class.':asked?'Cancel your request':'Ask your teacher to show your screen to the class';
    pill.setAttribute('aria-label',pill.title);
    paintPill();
  }
  function onPill(){
    if(cur&&cur.self)return;
    if(asked){asked=false;tell({type:'present-cancel'});renderPill();return}
    if(Date.now()-askedAt<ASK_GAP_MS){showNote('One moment, then ask again');return}
    askedAt=Date.now();
    if(tell({type:'present-request'})){asked=true;renderPill()}else showNote('Not connected to your teacher yet');
  }

  // ---- Watching the boy the teacher is showing ----
  function buildOverlay(){
    if(overlay)return;
    overlay=el('div','position:fixed;inset:0;z-index:2147483641;background:#0b1220;display:flex;flex-direction:column;font-family:system-ui,sans-serif');
    overlay.id='fttPresentOverlay';overlay.className='rr-block';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-label','A classmate is showing the class');
    overlay.setAttribute('data-overlap-ok','full-page view of the boy the teacher is showing to the class; it replaces the page until the teacher stops it');
    title=el('div','flex:0 0 '+BAR_H+'px;height:'+BAR_H+'px;display:flex;align-items:center;justify-content:center;gap:8px;background:#172033;color:#fff;font-weight:800;font-size:20px;padding:0 12px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis');
    title.setAttribute('role','status');
    stage=el('div','position:relative;flex:1 1 auto;min-height:0;overflow:hidden');
    overlay.append(title,stage);document.documentElement.appendChild(overlay);
    // The boy's own page is fully covered while he watches: hide it, so none of its own floating controls (draw toolbar, Saved tag,
    // banners, many of them on the very top layer) can sit on top of the classmate he is watching, and he cannot draw on it unseen.
    if(!hideOwn){hideOwn=document.createElement('style');hideOwn.id='fttPresentHideOwn';
      hideOwn.textContent='html.ftt-present-watching body,html.ftt-present-watching body *,html.ftt-present-watching>:not(head):not(body):not(#fttPresentOverlay),html.ftt-present-watching>:not(head):not(body):not(#fttPresentOverlay) *{visibility:hidden!important}';}
    (document.head||document.documentElement).appendChild(hideOwn);document.documentElement.classList.add('ftt-present-watching');
  }
  function closeOverlay(){
    clearTimeout(staleTimer);staleTimer=0;
    const LM=window.ClassPointerLiveMirror;
    try{if(LM&&LM.forget)LM.forget(KEY)}catch{}
    if(overlay){overlay.remove();overlay=null;title=null;stage=null}
    document.documentElement.classList.remove('ftt-present-watching');if(hideOwn)hideOwn.remove();
  }
  const armStale=()=>{clearTimeout(staleTimer);staleTimer=setTimeout(()=>{cur=null;closeOverlay();renderPill()},STALE_MS)};
  async function show(){
    buildOverlay();
    title.textContent='📺 '+cur.name+' is showing the class';
    try{await loadLib()}catch{return}
    if(!cur||cur.self||!stage)return;
    const LM=window.ClassPointerLiveMirror;
    try{LM.attach({studentId:KEY.studentId,id:'p'+cur.epoch},stage,false)}catch{}
    // No picture yet (this page joined between two full pictures): ask the teacher for a fresh one, a few times at most.
    const mine=cur;let tries=0;
    const check=()=>{if(cur!==mine||!overlay)return;if(LM.ready&&LM.ready(KEY))return;if(++tries>3)return;tell({type:'present-need'});setTimeout(check,4000)};
    setTimeout(check,2500);
  }
  const num=v=>Number.isFinite(v)?v:0;
  function onMessage(message,sendFn){
    if(!message||typeof message!=='object')return;
    if(sendFn)send=sendFn;
    const type=String(message.type||'');
    if(type==='present-start'){
      const name=String(message.name||'A student').slice(0,60),self=message.self===true,epoch=num(message.epoch);
      const was=cur;
      cur={name,self,epoch};asked=false;
      if(self){closeOverlay();renderPill();return}
      armStale();
      if(!was||was.self||was.name!==name){closeOverlay();void show().then(renderPill)}
      else if(title)title.textContent='📺 '+name+' is showing the class';
      renderPill();return;
    }
    if(type==='present-stop'){cur=null;closeOverlay();renderPill();return}
    if(type==='present-declined'){asked=false;showNote('Your teacher said not now');return}
    if(!cur||cur.self)return;
    const kind=/^present-(data|ptr|menu)$/.exec(type);if(!kind)return;
    armStale();
    const LM=window.ClassPointerLiveMirror;if(!LM||!LM.fromStudent)return;
    const epoch=num(message.epoch);
    // A new epoch means the teacher asked the boy's page for a fresh full picture: the replay starts over from it.
    LM.fromStudent({studentId:KEY.studentId,id:'p'+epoch},{...message,type:'mirror-'+kind[1]});
  }
  function connect(sendFn){send=sendFn;renderPill()}
  function disconnect(){send=null;cur=null;asked=false;closeOverlay();renderPill()}
  window.addEventListener('pagehide',()=>{try{if(asked)tell({type:'present-cancel'})}catch{}});
  window.ClassPointerPresentStudent={connect,disconnect,message:onMessage,state:()=>({asked,presenting:cur?{name:cur.name,self:cur.self}:null,button:!!pill,overlay:!!overlay})};
})();
