'use strict';
/* Class Pointer "Interactive", the teacher's side (teacher classroom only). See interactive-core.js for how it works and why it
   is safe. This file:
   - adds the Interactive choice (a hidden #openInteractive button that the "What are you teaching from?" card and the Switch
     presentation menu press), which picks an HTML file, keeps it in My files and opens it;
   - shows the activity full size in the lesson area, in a frame sandboxed with "allow-scripts" only, with a thin bar on top:
     "Interactive · Control: You", the names of the boys in the lesson now, Take back, Stop;
   - sends the activity's picture to every boy in the lesson, and passes taps in from the ONE boy holding control.
   Nothing about the lesson is stored, and nothing is written to the database.
   When he opens an activity he chooses: "Everyone watches my copy" (all of the above) or "Each boy gets his own copy": every boy
   in the lesson then gets the activity itself and runs it in the same locked frame (interactive-view.js), answers on it at the
   same time and saves through the server (teacherLabs iaSave). The tool talks through the Teacher Labs helper (labs/sols-lab.js,
   labs/bridge.js), and Follow me (labs/follow.js) works over the lesson connection: his page leads, boys are locked to it but
   can answer, and the bar shows "N / M following". 📋 Answers lists what his boys saved (teacherLabs iaWork, his own activity
   only). Boys obey only messages from this page; a boy only ever tells this page his own page number.
   Who really sees it (2026-12-14): each boy's page reports every few seconds whether the activity is on his screen, and if not
   why (ia-shown, one code). The bar shows "✓ x / y see it", the line under it names each boy who does not, with the reason, and
   ↻ Send again sends it once more to just those boys. A short summary (counts only, no names) goes to the live log. */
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
/* The bar wraps: the names (with the small count after them) come last and take a line of their own when they do not fit beside
   the controls, so with many boys they spread across the whole bar instead of being squeezed into one name per line. */
.cpia-bar{flex-wrap:wrap;row-gap:4px}
.cpia-names{order:8;flex:1 1 260px;min-width:0;display:flex;flex-wrap:wrap;align-content:center;gap:3px 4px;overflow:visible;padding:2px 0}
.cpia-bar>.cpia-see{order:9}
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
.cpia-body{flex:1;min-height:0;display:flex}
.cpia-body .cpia-frame{flex:1;min-width:0;height:auto}
.cpia-count{flex:0 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#dbeafe;font-weight:700}
.cpia-count.cpia-warn{color:#fde68a}
.cpia-bar button.cpia-follow[aria-pressed="true"]{background:#15803d;border-color:#86efac}
.cpia-bar [hidden]{display:none!important}
.cpia-see{flex:none;white-space:nowrap;padding:1px 7px;border-radius:999px;font-weight:800;font-size:12px;background:#166534;color:#fff}
.cpia-see.cpia-see-warn{background:#fde68a;color:#7c2d12}
.cpia-see:empty{display:none}
/* Each boy: green with ✓ when his page really shows it, red when not (hover: the reason; tap: send it again to just him). */
.cpia-bar .cpia-names button{min-height:24px;padding:1px 8px;font-size:13px}
.cpia-bar .cpia-names button.cpia-sees{background:#15803d;border-color:#86efac}
.cpia-bar .cpia-names button.cpia-sees::before{content:'✓ '}
.cpia-bar .cpia-names button.cpia-nosee{background:#b91c1c;border-color:#fca5a5}
.cpia-bar .cpia-names button.cpia-nosee::before{content:'⚠ '}
.cpia-bar .cpia-names button.cpia-on{background:#f59e0b;border-color:#fcd34d;color:#1f2937;box-shadow:inset 0 -3px 0 var(--cpia-see,transparent)}
.cpia-bar .cpia-names button.cpia-on.cpia-sees{--cpia-see:#15803d}
.cpia-bar .cpia-names button.cpia-on.cpia-nosee{--cpia-see:#b91c1c}
.cpia-seenote{flex:none;display:flex;align-items:center;gap:8px;margin:0;padding:3px 10px;background:#fff1c2;color:#7c2d12;font:600 13px system-ui,sans-serif}
.cpia-seenote[hidden]{display:none}
.cpia-seenote span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cpia-seenote button{flex:none;min-height:28px;padding:2px 12px;border-radius:999px;border:1px solid #b45309;background:#f59e0b;color:#1f2937;font:800 13px system-ui,sans-serif;cursor:pointer}
.cpia-answers{flex:none;width:min(340px,34%);display:flex;flex-direction:column;border-left:2px solid #c7d4e6;background:#f8fafc;font:14px system-ui,sans-serif;color:#1f2937}
.cpia-answers[hidden]{display:none}
.cpia-answers-head{flex:none;display:flex;align-items:center;gap:6px;padding:6px 8px;background:#e2e8f0;font-weight:800}
.cpia-answers-head span{flex:1}
.cpia-answers-head button{min-height:30px;padding:2px 10px;border-radius:999px;border:1px solid #94a3b8;background:#fff;font:700 13px system-ui,sans-serif;cursor:pointer}
.cpia-answers-list{flex:1;min-height:0;overflow:auto;padding:6px 8px}
.cpia-answers-list h3{margin:8px 0 2px;font-size:14px}
.cpia-answers-list p{margin:0 0 2px;overflow-wrap:anywhere}
.cpia-answers-list .cpia-key{color:#475569;font-weight:700}
/* Full screen: the activity ends above the floating bottom toolbar (classroom-annotate.js sets --cp-float-bottom). */
#stage>#cpInteractive{bottom:var(--cp-float-bottom,0px)}
/* The control line is thin, so the activity gets the room. In a normal window it sits in the tabs row (one line with the tabs);
   in full screen (no tabs row) it is the thin top line of the activity. */
#cpInteractive .cpia-bar{min-height:34px;padding:2px 8px;gap:6px;font-size:13px}
#cpInteractive .cpia-bar button{min-height:28px;padding:2px 10px;font-size:13px}
.cp-tabs-row>.cpia-bar{flex:1 1 320px;min-width:0;min-height:34px;padding:2px 8px;gap:6px;border-radius:10px;font-size:13px}
.cp-tabs-row>.cpia-bar button{min-height:28px;padding:2px 10px;font-size:13px}
body.cp-ia-inline .cp-tabs-row{flex-wrap:nowrap;margin-bottom:6px}
body.cp-ia-inline .cp-tabs-row>*{flex-shrink:0}
body.cp-ia-inline .cp-tabs-row>.cpia-bar{flex-shrink:1}
body.cp-ia-inline .cp-tabs-row>.cp-tabs-spacer{flex:0 1 auto;min-width:0;max-width:280px;overflow:hidden}
body.cp-ia-inline #cpModeSwitch,body.cp-ia-inline #cpStopBtn,body.cp-ia-inline #cpBoardShare{display:none!important}
.cpia-choose{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.55);border:0;padding:0;margin:0;width:100vw;height:100vh;max-width:none;max-height:none}.cpia-choose:not([open]){display:none}.cpia-choose::backdrop{background:transparent}
.cpia-choose-card{width:min(560px,92vw);background:#fff;border-radius:14px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.3);font:15px system-ui,sans-serif;color:#1f2937}
.cpia-choose-card h2{margin:0 0 12px;font-size:19px}
.cpia-choice{display:block;width:100%;text-align:left;margin:0 0 10px;padding:12px 14px;border-radius:12px;border:2px solid #c7d4e6;background:#f8fafc;cursor:pointer;font:15px system-ui,sans-serif;color:#1f2937}
.cpia-choice:hover,.cpia-choice:focus-visible{border-color:#2563eb;background:#eff6ff;outline:none}
.cpia-choice b{display:block;font-size:17px;margin-bottom:2px}
.cpia-guide-link{min-height:34px;padding:4px 14px;border-radius:999px;border:1px solid #93c5fd;background:#eff6ff;color:#1d4ed8;font:700 14px system-ui,sans-serif;cursor:pointer}
.cpia-choose-foot{display:flex;gap:8px;flex-wrap:wrap}
.cpia-guide-card{width:min(760px,94vw);max-height:92vh;display:flex;flex-direction:column}
.cpia-guide-card ol{margin:0 0 8px;padding-left:22px;line-height:1.45}
.cpia-guide-card p{margin:6px 0}
.cpia-guide-card pre{flex:1 1 auto;min-height:120px;overflow:auto;margin:6px 0 10px;padding:10px 12px;border-radius:10px;background:#f1f5f9;border:1px solid #cbd5e1;white-space:pre-wrap;font:13px/1.45 ui-monospace,Consolas,monospace;color:#0f172a}
.cpia-guide-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.cpia-guide-row .cpia-copied{color:#15803d;font-weight:700}
.cpia-cancel{min-height:34px;padding:4px 14px;border-radius:999px;border:1px solid #94a3b8;background:#fff;font:700 14px system-ui,sans-serif;cursor:pointer}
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
    const mode=await chooseMode(name);if(!mode)return;
    const newId=SWC()?SWC().newId():'',copy=fastCopy(newId,html);
    if(mode==='own'){
      // Own copies: it is kept in My files FIRST, because the boys' answers are saved against that file.
      const id=await keep(name,html,{id:newId,hold:true});
      if(!id)say('The boys can use the activity, but their answers cannot be saved because it is not in My files.');
      await open({html,name,mode,file:id||'',copy,copyId:newId,saved:id||''});
      return;
    }
    // The boys' copy goes up first, alone: keeping it in My files at the same time made them wait twice as long.
    if(await open({html,name,copy,copyId:newId}))void copy.then(()=>keep(name,html,{id:newId}));else dropCopy(newId);
  });
  // "How should the boys get this activity?" -> 'watch' | 'own' | null (Cancel / Escape). A real dialog: he must choose.
  function chooseMode(name){
    return new Promise(resolve=>{
      // A real modal dialog (top layer): opened from My files, it must show above that window, which is a modal dialog too.
      const back=h('dialog','cpia-choose');back.id='cpiaChoose';
      back.setAttribute('aria-labelledby','cpiaChooseTitle');
      back.setAttribute('data-overlap-ok','a real dialog: the teacher must choose how the boys get the activity');
      const card=h('div','cpia-choose-card');
      const head=h('h2',null,'How should the boys get “'+(Core.cleanName(name)||'this activity')+'”?');head.id='cpiaChooseTitle';
      const choice=(mode,title,text)=>{const b=h('button','cpia-choice');b.type='button';b.dataset.mode=mode;b.append(h('b',null,title),h('span',null,text));b.addEventListener('click',()=>done(mode));return b};
      const watch=choice('watch','👀 Everyone watches my copy','As before: the boys see your copy, and you can give one boy a turn to tap.');
      const own=choice('own','📘 Each boy gets his own copy','Every boy answers on his own copy at the same time, and his answers are saved. Follow me keeps everyone on your page.');
      const cancel=h('button','cpia-cancel','Cancel');cancel.type='button';cancel.addEventListener('click',()=>done(null));
      const help=h('button','cpia-guide-link','📘 How to make an Interactive');help.type='button';help.addEventListener('click',()=>guide());
      const foot=h('div','cpia-choose-foot');foot.append(cancel,help);
      card.append(head,watch,own,foot);back.append(card);
      const esc=e=>{if(e.key==='Escape'&&!document.getElementById('cpiaGuide')){e.preventDefault();done(null)}};
      let closed=false;
      function done(mode){if(closed)return;closed=true;try{back.close()}catch(_){}back.remove();document.removeEventListener('keydown',esc,true);resolve(mode)}
      back.addEventListener('cancel',e=>{e.preventDefault();done(null)});
      document.addEventListener('keydown',esc,true);
      document.body.append(back);back.showModal();watch.focus();
    });
  }
  // ---------- 📘 How to make an Interactive: a short guide with a ready-to-copy note for ChatGPT ----------
  // The same wording as the Teacher Labs Guide where it applies. The helper is added by SOLS only when each boy has his own
  // copy, so the activity checks for it and still works fully when everyone watches the teacher's copy.
  const GUIDE_PROMPT=[
    'Change my HTML activity so it works in SOLS Class Pointer "Interactive", both when everyone watches the teacher\'s copy and when each boy gets his own copy.',
    'It must be ONE .html file (up to 5 MB): put all scripts, styles, pictures (as data: URLs) and sounds inside it.',
    'Do not load anything from the internet (no CDN scripts, no web fonts, no fetch). It runs in a locked box with no internet and no localStorage.',
    'SOLS adds a small helper, SolsLab, by itself (do not add a script tag for it). It is there only when each boy has his own copy, so always check first: if (window.SolsLab) { ... }. Without it the activity must still work fully, with its own Next / Back buttons, and simply not save.',
    'When window.SolsLab is there, use ONLY these functions (each returns a Promise):',
    '',
    'SolsLab.me()            -> { role: "student" or "teacher" }',
    'SolsLab.save(key, value) -> saves this boy\'s work. key: letters, digits, - or _ (up to 40). value: plain data (text, numbers, true/false, lists, objects), up to 100 KB. Answers true when saved, false when saving is paused (at most one save every 2 seconds and 500 a day per boy); never treat false as an error.',
    'SolsLab.load(key)        -> the value saved under that key for this boy, or null if there is none.',
    'SolsLab.allWork()        -> teachers only: [{ classId, className, studentId, name, key, value, at }] every boy\'s saved work for this activity.',
    '',
    'When the page loads: call SolsLab.me(). If role is "student", call SolsLab.load(...) and put the boy back where he was; save with SolsLab.save(...) when his work changes (wait at least 2 seconds between saves, for example save when he finishes a question, not on every key press). Save all his answers under one key, for example SolsLab.save("answers", { "1": "...", "2": "..." }), so the teacher can read them easily. If role is "teacher", just show the activity (the teacher sees every boy\'s saved answers in Class Pointer under 📋 Answers).',
    'Build the activity in pages (one step, question or slide per page) so the teacher can use Follow me: call SolsLab.page(n, total) at the start and every time the page changes, show page n when SolsLab.onGoToPage(function (n) { ... }) calls you, and use SolsLab.onLock(function (locked) { ... }) to disable my own Next / Back / page buttons while locked (everything else keeps working).',
    'Use big, clear buttons and text, so it is easy to read on a shared screen.'
  ].join('\n');
  function guide(){
    const old=document.getElementById('cpiaGuide');if(old){try{old.close()}catch(_){}old.remove()}
    const back=h('dialog','cpia-choose');back.id='cpiaGuide';back.setAttribute('aria-labelledby','cpiaGuideTitle');
    back.setAttribute('data-overlap-ok','a real dialog: the teacher opened the guide');
    const card=h('div','cpia-choose-card cpia-guide-card');
    const head=h('h2',null,'📘 How to make an Interactive');head.id='cpiaGuideTitle';
    const steps=h('ol');
    for(const s of ['Make your activity as one .html file (for example with ChatGPT). Pictures and sounds go inside the file.',
      'Click 👆 Interactive, choose the file, then choose 👀 Everyone watches my copy or 📘 Each boy gets his own copy.',
      'It is kept in My files under Interactive, so you can open it again in any lesson.'])steps.append(h('li',null,s));
    const intro=h('p',null,'So it works both ways, with Follow me and with saved answers, copy this text and give it to ChatGPT together with your activity:');
    const pre=h('pre',null,GUIDE_PROMPT);pre.id='cpiaGuidePrompt';pre.tabIndex=0;
    const row=h('div','cpia-guide-row');
    const copy=h('button','cpia-guide-link','Copy this text');copy.type='button';copy.id='cpiaGuideCopy';
    const copied=h('span','cpia-copied','');
    const close=h('button','cpia-cancel','Close');close.type='button';
    row.append(copy,copied,close);
    copy.addEventListener('click',()=>{
      const ok=()=>{copied.textContent='Copied'};
      if(navigator.clipboard)navigator.clipboard.writeText(GUIDE_PROMPT).then(ok,()=>{window.prompt('Copy this text:',GUIDE_PROMPT)});else window.prompt('Copy this text:',GUIDE_PROMPT);
    });
    const done=()=>{try{back.close()}catch(_){}back.remove()};
    close.addEventListener('click',done);
    back.addEventListener('cancel',e=>{e.preventDefault();done()});
    card.append(head,steps,intro,pre,row);back.append(card);
    document.body.append(back);back.showModal();copy.focus();
    return back;
  }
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
      const who=await me(),id=opts&&opts.id||SWC().newId(),blob=new Blob([Core.savedFile(name,html)],{type:'application/json'});
      const found=await firebase.storage().ref(who.prefix).listAll();
      const limit=SWC().LIMITS.teacherBoards;
      if(found.items.filter(ref=>!ref.name.endsWith('.png')&&!SWC().isHidden(ref.name)).length>=limit)throw Error('you already have '+limit+' files in My files');
      await firebase.storage().ref(who.prefix+SWC().objectName(id,'json')).put(blob,{contentType:'application/json',customMetadata:{displayName:Core.cleanName(name)||'Interactive',kind:'interactive',savedAt:String(Date.now())}});
      try{window.dispatchEvent(new CustomEvent('ftt-myfiles-changed',{detail:{from:'interactive'}}))}catch(_){}
      document.dispatchEvent(new CustomEvent('pointer-files-changed',{detail:{added:'interactive'}}));
      void fastCopy(id,html);
      if(active()&&state.copyId===id)state.saved=id;
      return id;
    }catch(error){if(opts&&opts.id){if(opts.hold||active()&&state.copyId===opts.id)orphans.add(opts.id);else dropCopy(opts.id)}if(strict)throw error;say('This activity is open, but it could not be kept in My files ('+(error&&error.message||'error')+').');return null}
  }
  // ---------- The copy the boys download (interactive-core.js "comes as a file") ----------
  // Opened from My files: nothing goes up. The boys download the compressed copy if it has one, else the saved file itself (savedLink).
  // Something new: one compressed copy beside the activity, made once, when it is added. -> {u,h,n} or null: a small
  // activity needs none, and when it cannot be made the boys get the activity in pieces. Its address has a long random key in it; only
  // the boys in the lesson are given it.
  const copies=new Map();
  // Not kept in My files (it is full, say): the boys may be downloading the copy, so it goes only when the activity is closed.
  const orphans=new Set();
  function fastCopy(id,html){
    if(!id||!SWC())return Promise.resolve(null);
    if(copies.has(id))return copies.get(id);
    const job=makeCopy(id,html).catch(error=>{copies.delete(id);copyError=String(error&&(error.code||error.message)||'error').slice(0,80);return null});
    copies.set(id,job);return job;
  }
  let copyError='';
  function savedCopy(id,html){
    if(!id||!SWC())return Promise.resolve(null);
    if(copies.has(id))return copies.get(id);
    const job=savedLink(id,html).catch(error=>{copies.delete(id);copyError=String(error&&(error.code||error.message)||'error').slice(0,80);return null});
    copies.set(id,job);return job;
  }
  async function savedLink(id,html){
    if(html.length<=2*Core.PART_BYTES)return null;
    const who=await me(),at=name=>firebase.storage().ref(who.prefix+SWC().objectName(name,'json'));
    const [h,small]=await Promise.all([Core.fingerprint(html),at(SWC().copyId(id)).getMetadata().catch(()=>null)]);
    if(small&&small.customMetadata&&small.customMetadata.hash===h)return Core.cleanLink({u:await at(SWC().copyId(id)).getDownloadURL(),h,n:Number(small.size)});
    const [meta,u]=await Promise.all([at(id).getMetadata(),at(id).getDownloadURL()]);
    return Core.cleanLink({u,h,n:Number(meta.size),saved:true});
  }
  async function makeCopy(id,html){
    const packed=await packText(html);if(packed.c!==1||!Core.isBig(packed))return null;
    const who=await me(),h=await Core.fingerprint(html),ref=firebase.storage().ref(who.prefix+SWC().objectName(SWC().copyId(id),'json'));
    const meta=await ref.getMetadata().catch(()=>null);
    let n=packed.d.byteLength;
    if(meta&&meta.customMetadata&&meta.customMetadata.hash===h)n=Number(meta.size)||n;
    else{
      const up=ref.put(new Blob([packed.d],{type:'application/json'}),{contentType:'application/json',cacheControl:'private, max-age=31536000, immutable',customMetadata:{kind:'copy',hash:h}});
      up.on('state_changed',s=>{fast.up=Math.floor(100*s.bytesTransferred/(s.totalBytes||1))},()=>{});
      await up;
    }
    return Core.cleanLink({u:await ref.getDownloadURL(),h,n});
  }
  function dropCopy(id){
    const job=copies.get(id);if(!job)return;copies.delete(id);
    void job.then(async link=>{if(link){const who=await me();await firebase.storage().ref(who.prefix+SWC().objectName(SWC().copyId(id),'json')).delete()}}).catch(()=>{});
  }
  // This lesson's activity: link (null = none, send in pieces), pictures (watching), no: boys who could not download it.
  const COPY_WAIT_MS=45000;
  let fast={link:null,until:0,up:0,pictures:[],no:new Set(),by:new WeakMap()};
  function startFast(copy,html,id,ownMode){
    fast={link:null,until:copy?Date.now()+COPY_WAIT_MS:0,up:0,pictures:[],no:new Set(),by:new WeakMap()};
    if(!copy)return;
    const mine=fast;
    void copy.then(link=>{
      if(fast!==mine)return;
      if(link&&!ownMode){mine.pictures=Core.picturesOf(html);if(mine.pictures.reduce((sum,p)=>sum+p.length,0)<2*Core.PART_BYTES)link=null}
      mine.link=link;mine.until=0;
      if(!active()||state.id!==id||!state.shared)return;
      if(ownMode)syncOwn();else schedule();
    });
  }
  const preparing=()=>fast.until>Date.now();
  const byFile=e=>!!fast.link&&e.parts===true&&!fast.no.has(Core.studentKey(e));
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
    if(window.ClassPointerTeachHere?.ask(()=>void openSaved(file).catch(error=>fail(error.message))))return null;   // a second tab has no boys to show it to (teach-here.js)
    const saved=await readSaved(file);
    const copy=savedCopy(file.id,saved.html);
    const name=file.name||saved.name,mode=await chooseMode(name);
    if(!mode)return false;
    return open({html:saved.html,name,mode,file:mode==='own'?file.id:'',copy,saved:file.id});
  }

  // ---------- The lesson area ----------
  const stage=$('stage');
  const box=h('div');box.id='cpInteractive';box.hidden=true;box.dataset.stageUi='true';
  const bar=h('div','cpia-bar');bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Interactive controls');
  const title=h('span','cpia-title');
  const names=h('div','cpia-names');names.setAttribute('role','group');names.setAttribute('aria-label','Give a boy control');
  const backBtn=h('button',null,'↩ Take back');backBtn.type='button';backBtn.title='Only you control the activity again';
  const stopBtn=h('button','cpia-stop','■ Stop');stopBtn.type='button';stopBtn.title='Close the activity for everyone';
  // Own copies: the count, Follow me and Answers take the place of the names and Take back.
  const countLine=h('span','cpia-count');countLine.id='cpiaCount';countLine.setAttribute('role','status');countLine.setAttribute('aria-live','polite');countLine.hidden=true;
  const followBtn=h('button','cpia-follow','Follow me: Off');followBtn.type='button';followBtn.id='cpiaFollow';followBtn.setAttribute('aria-pressed','false');followBtn.hidden=true;
  followBtn.title='Keep every boy on the page you are on (they can still answer)';
  const answersBtn=h('button',null,'📋 Answers');answersBtn.type='button';answersBtn.id='cpiaAnswersBtn';answersBtn.setAttribute('aria-pressed','false');answersBtn.hidden=true;
  answersBtn.title='See what your boys saved on their own copies';
  const seePill=h('span','cpia-see');seePill.id='cpiaSee';seePill.setAttribute('role','status');seePill.setAttribute('aria-live','polite');
  bar.append(title,names,seePill,countLine,backBtn,followBtn,answersBtn,stopBtn);
  const noteLine=h('p','cpia-note');noteLine.setAttribute('role','status');
  // The boys who do not see it yet, each with the reason his own page gave, and Send again (just to them).
  const seeNote=h('div','cpia-seenote');seeNote.id='cpiaSeeNote';seeNote.hidden=true;
  const seeText=h('span');seeText.id='cpiaSeeText';
  const againBtn=h('button',null,'↻ Send again');againBtn.type='button';againBtn.id='cpiaAgain';againBtn.title='Send the activity again to the boys who do not see it';
  seeNote.append(seeText,againBtn);
  const body=h('div','cpia-body');
  const answers=h('aside','cpia-answers');answers.id='cpiaAnswers';answers.hidden=true;answers.setAttribute('aria-label','Answers your boys saved');
  const answersHead=h('div','cpia-answers-head');const answersTitle=h('span',null,'📋 Answers');
  const refreshBtn=h('button',null,'↻ Refresh');refreshBtn.type='button';const closeAnswers=h('button',null,'✕');closeAnswers.type='button';closeAnswers.setAttribute('aria-label','Close Answers');
  answersHead.append(answersTitle,refreshBtn,closeAnswers);
  const answersList=h('div','cpia-answers-list');answersList.setAttribute('aria-live','polite');
  answers.append(answersHead,answersList);body.append(answers);
  box.append(bar,seeNote,noteLine,body);
  stage?.append(box);
  // Where the control line sits: in the tabs row (one line with My Whiteboard / Student Whiteboards / Student Screens) while
  // an activity is open in a normal window; back on top of the activity in full screen, or when it closes. Its ■ Stop does
  // the job of the red Stop button, so that one (and the Whiteboard / PDF switch, which an activity does not use) is hidden
  // meanwhile; the buttons still work for the scripts that press them.
  function placeBar(){
    const row=document.querySelector('.cp-tabs-row'),cls=document.body.classList;
    const full=!!stage&&(stage.classList.contains('lesson-fullscreen')||document.fullscreenElement===stage);
    const elsewhere=cls.contains('boards-on')||cls.contains('screens-on');
    const inline=!!row&&!box.hidden&&!full&&!elsewhere&&cls.contains('teacher-view');
    if(inline){if(bar.parentNode!==row)row.insertBefore(bar,row.querySelector('.cp-tabs-spacer')||null)}
    else if(bar.parentNode!==box)box.insertBefore(bar,box.firstChild);
    cls.toggle('cp-ia-inline',inline);
  }
  setInterval(()=>{if(!document.hidden)placeBar()},400);
  new MutationObserver(placeBar).observe(box,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('fullscreenchange',()=>setTimeout(placeBar,30));
  document.addEventListener('class-pointer-workspace',()=>setTimeout(placeBar,30));
  backBtn.addEventListener('click',()=>setController(''));
  stopBtn.addEventListener('click',()=>stop());
  followBtn.addEventListener('click',()=>{if(own.follow)void own.follow.setOn(followBtn.getAttribute('aria-pressed')!=='true')});
  answersBtn.addEventListener('click',()=>showAnswers(answers.hidden));
  refreshBtn.addEventListener('click',()=>loadAnswers());
  closeAnswers.addEventListener('click',()=>showAnswers(false));
  againBtn.addEventListener('click',()=>sendAgain());

  let state={active:false,id:'',name:'',controller:'',mode:'watch',file:'',teacher:'',shared:false},frame=null,libText=null,agentText=null,lastRosterSig='',present=[];
  // Own copies: the packed activity sent to each boy, each boy's last page report, Follow me, the tool's bridge, the teacher's tries.
  let own={packed:null,seen:{},seenCb:null,follow:null,bridge:null,memory:{},state:null,answersTimer:0},labsText=null;
  let history=[],pending=[],chain=Promise.resolve(),flushTimer=0,aliveTimer=0,rosterTimer=0;
  let synced=new WeakMap();const rates=new Map();
  // Big messages on their way to a boy, piece by piece (see interactive-core.js PART_BYTES): connection -> line.
  const lines=new Map();let lineNo=0;
  // Who sees it: each boy's last report (key -> {why,at}), when his page was last sent the activity, boys to send it to afresh.
  let seen={reports:{},sentAt:{},again:new Set(),logTimer:0,last:null};
  const classId=(()=>{const c=params.get('class')||'';return /^[A-Za-z0-9_-]{1,100}$/.test(c)?c:''})();
  const active=()=>state.active;

  // Fit to width (interactive-fit.js). If it cannot load, the activity still opens, at its own size.
  let Fit=null;
  async function fitCode(){if(!Fit){try{if(!window.ClassPointerInteractiveFit)await script(new URL('interactive-fit.js?v=20261215-fit1',here).href)}catch(_){}Fit=window.ClassPointerInteractiveFit||null}return Fit?Fit.frameCode():''}
  async function code(){
    if(!libText||!agentText){
      const get=async path=>{const r=await fetch(new URL(path,here).href,{cache:'force-cache'});if(!r.ok)throw Error('load');return r.text()};
      [libText,agentText]=await Promise.all([get('vendor/rrweb.umd.min.js?v=20261208-tiles1'),get('interactive-agent.js?v=20261218-ctl1')]);
    }
  }
  // Own copies use the Teacher Labs helper (put inside the frame), its bridge and Follow me (on this page).
  const script=src=>new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=()=>reject(Error('load'));document.head.append(s)});
  async function labsCode(){
    if(!window.B3LabBridge)await script(new URL('../labs/bridge.js?v=20261212-own1',here).href);
    if(!window.B3LabFollow)await script(new URL('../labs/follow.js?v=20261212-own1',here).href);
    if(!labsText){const r=await fetch(new URL('../labs/sols-lab.js?v=20261212-own1',here).href,{cache:'force-cache'});if(!r.ok)throw Error('load');labsText=await r.text()}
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
  async function open(opts){
    const {html,name,mode='watch',file='',copy=null,copyId='',saved=''}=opts;
    if(window.ClassPointerTeachHere?.ask(()=>void open(opts)))return false;
    const problem=Core.sizeProblem(html);if(problem){fail(problem);return false}
    if(!stage||openBtn.disabled&&!active()){fail('Start the lesson first.');return false}
    const ownMode=mode==='own';
    try{if(ownMode)await labsCode();else await code()}catch(_){fail('Interactive could not start. Check the internet connection and try again.');return false}
    const fitText=await fitCode();
    if(active())stop(true);
    if(!await clearStage()){fail('Close what is on show first, then open the activity.');return false}
    const id=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random()).replace(/[^A-Za-z0-9-]/g,'').slice(0,40);
    const uid=window.firebase?.auth?.().currentUser?.uid||'';
    // Shared with the boys from the start (owner, 14 Dec: opening it IS sending it); ⏹ Stop sharing / ▶ Show to students in the
    // bottom bar, the same place and words as a whiteboard, take it away from the boys and bring it back.
    state={active:true,id,saved,name:Core.cleanName(name)||'Interactive',controller:'',mode:ownMode?'own':'watch',file:ownMode?String(file||''):'',teacher:ownMode&&file?uid:'',shared:true,copyId};
    history=[];pending=[];rates.clear();lastRosterSig='';
    startFast(copy,html,id,ownMode);
    clearTimeout(seen.logTimer);seen={reports:{},sentAt:{},again:new Set(),logTimer:setTimeout(()=>logSeen('start'),30000),last:null};
    frame=h('iframe','cpia-frame');frame.title='Interactive: '+state.name;
    frame.setAttribute('sandbox',Core.SANDBOX);
    frame.referrerPolicy='no-referrer';
    frame.setAttribute('allow','');
    // His typed words stay on the activity's page when it is zoomed or scrolled (interactive-words.js).
    const wordsCode=window.ClassPointerInteractiveWords?.frameCode()||'';
    frame.srcdoc=ownMode?Core.buildSrcdoc(html,{agent:labsText+wordsCode+fitText,session:id}):Core.buildSrcdoc(html,{lib:libText,agent:agentText+wordsCode+fitText,session:id});
    if(Fit)Fit.mount(body,frame,id);else body.prepend(frame);
    box.hidden=false;noteLine.textContent='';
    document.body.classList.add('cp-interactive-on');
    // Boys watching from their own activity pages were shown the lesson as a video; that video stops (they get this instead).
    document.dispatchEvent(new CustomEvent('class-pointer-document-presentation',{detail:{stream:null}}));
    if(ownMode)await startOwn(html,id);
    if(state.id!==id)return false; // Stop was pressed while it was opening
    clearInterval(aliveTimer);aliveTimer=setInterval(alive,4000);
    clearInterval(rosterTimer);rosterTimer=setInterval(()=>{renderBar();if(state.mode==='own')syncOwn();else schedule()},1000);
    clearInterval(fileTimer);fileTimer=setInterval(checkFile,FILE_CHECK_MS);
    renderBar();
    say(ownMode?'Every boy in the lesson gets his own copy. Turn on Follow me to keep them on your page.':'Interactive is open and every boy in the lesson sees it. Tap a boy’s name to give him a turn.');
    document.dispatchEvent(new CustomEvent('classpointer:interactive',{detail:{active:true}}));
    return true;
  }
  function stop(quiet){
    if(!active())return;
    const id=state.id;
    if(orphans.delete(state.copyId))dropCopy(state.copyId);
    stopOwn();dropLines();startFast(null);
    state={active:false,id:'',name:'',controller:'',mode:'watch',file:'',teacher:'',shared:false};
    clearInterval(aliveTimer);clearInterval(rosterTimer);clearInterval(fileTimer);clearTimeout(flushTimer);flushTimer=0;
    pending=[];history=[];
    clearTimeout(seen.logTimer);seen={reports:{},sentAt:{},again:new Set(),logTimer:0,last:null};seeNote.hidden=true;seePill.textContent='';
    for(const entry of entries())send(entry,{type:'ia-stop',id});
    if(frame){if(Fit)Fit.unmount(frame);else frame.remove();frame=null}
    box.hidden=true;names.replaceChildren();
    document.body.classList.remove('cp-interactive-on');
    if(!quiet)say('Interactive closed.');
    document.dispatchEvent(new CustomEvent('classpointer:interactive',{detail:{active:false}}));
  }

  // ---------- The file was deleted from My files: the activity ends for everyone (15 Dec 2026) ----------
  // It runs from this page's memory, so deleting the file used to change nothing and the boys were held on it. A delete in any
  // window of this browser says so at once (saved-work.js store.remove); one on another computer is noticed within FILE_CHECK_MS.
  // Only a clear "there is no such file" ends it: a lost connection or a refused check never does.
  const FILE_CHECK_MS=30000;let fileTimer=0;
  function fileGone(file){
    if(!active()||!file||state.saved!==file)return;
    stop(true);say('This activity was deleted from My files, so it was closed for everyone.');
  }
  async function checkFile(){
    const file=active()?state.saved:'';if(!file)return;
    try{const who=await me();await firebase.storage().ref(who.prefix+SWC().objectName(file,'json')).getMetadata()}
    catch(error){if(error&&error.code==='storage/object-not-found')fileGone(file)}
  }
  try{new BroadcastChannel('ftt-my-files').addEventListener('message',event=>{if(event.data&&event.data.type==='deleted')fileGone(String(event.data.id||''))})}catch(_){}
  // Every way of deleting a file in My files ends in store.remove: a lesson that has this activity open, here or in another tab, hears it.
  function tellWhenDeleted(){
    const store=window.FTTSavedWork?.store,remove=store?.remove;if(!remove||remove.tells)return;
    store.remove=async function(file){
      const done=await remove.apply(this,arguments);
      if(file&&file.kind==='interactive')try{const channel=new BroadcastChannel('ftt-my-files');channel.postMessage({type:'deleted',id:file.id});channel.close()}catch(_){}
      return done;
    };
    store.remove.tells=true;
  }
  // saved-work.js is loaded after this file; by DOMContentLoaded every script of the page has run.
  document.addEventListener('DOMContentLoaded',tellWhenDeleted,{once:true});

  // ---------- Boys in the lesson ----------
  function entries(){
    const out=[];
    try{for(const m of B.members().values())out.push(m)}catch(_){}
    try{for(const m of B.presence().values())out.push(m)}catch(_){}
    return out.filter(m=>m&&m.admitted===true&&m.connection&&m.connection.open===true);
  }
  function send(entry,message){try{B.send(entry.connection,message);return true}catch(_){return false}}
  // Send in order. A big message goes in pieces, and what follows it waits behind it. A boy's page from before this (no `parts` in its
  // join) still gets it whole.
  function put(entry,message){
    const c=entry.connection,big=entry.parts===true&&Core.isBig(message);
    let line=lines.get(c);
    if(!big&&!line)return send(entry,message);
    const list=big?Core.splitParts(message,++lineNo):[message];
    if(line){line.list.push(...list);line.total+=list.length;return true}
    line={entry,id:state.id,list,total:list.length,timer:0};lines.set(c,line);push(line);
    return true;
  }
  function push(line){
    line.timer=0;
    const c=line.entry.connection;
    if(!active()||state.id!==line.id||!c||c.open!==true){dropLine(c);return}
    const channel=c.dataChannel;
    while(line.list.length&&(!channel||channel.bufferedAmount<Core.SEND_AHEAD))send(line.entry,line.list.shift());
    if(!line.list.length){lines.delete(c);seen.sentAt[Core.studentKey(line.entry)]=Date.now();return}
    line.timer=setTimeout(()=>push(line),40);
  }
  function dropLine(c){const line=lines.get(c);if(line){clearTimeout(line.timer);lines.delete(c)}}
  function dropLines(){for(const c of Array.from(lines.keys()))dropLine(c)}
  // How much of it each boy has been sent so far, for the boys it is still on its way to.
  function getting(){
    const out={};
    for(const line of lines.values())if(line.total>1){const k=Core.studentKey(line.entry),pct=Math.floor(100*(line.total-line.list.length)/line.total);if(out[k]===undefined||pct>out[k])out[k]=pct}
    // Downloading the file: his own page says how far he is.
    const reports=reportsNow();
    for(const k of Object.keys(reports)){const r=reports[k];if(out[k]===undefined&&r.why==='loading'&&r.pct!==undefined)out[k]=r.pct}
    return out;
  }
  // seen.reports: boy -> his tab -> what that tab said last. Here: one report per boy, from all the tabs he has open now.
  function reportsNow(){return Core.reportsByBoy(seen.reports,entries(),Date.now())}
  function renderBar(){
    if(!active())return;
    const ownMode=state.mode==='own';
    names.hidden=false;backBtn.hidden=ownMode;countLine.hidden=!ownMode;followBtn.hidden=!ownMode;answersBtn.hidden=!ownMode;
    present=Core.roster(entries());
    if(ownMode){title.replaceChildren('📘 Interactive · ',h('b',null,'Own copies'));paintNames();return}
    const kept=Core.keepControl(state,present);
    if(kept.controller!==state.controller){
      const gone=present.find(p=>p.key===state.controller);
      state=kept;tellControl();noteLine.textContent=(gone?gone.name:'The boy who had a turn')+' left the lesson, so control came back to you.';
      setTimeout(()=>{if(/left the lesson/.test(noteLine.textContent))noteLine.textContent=''},6000);
    }
    const holder=present.find(p=>p.key===state.controller);
    title.replaceChildren('👆 Interactive · Control: ',h('b',null,holder?holder.name:'You'));
    backBtn.disabled=!state.controller;
    paintNames();
  }
  // One button per boy in the lesson (both modes). Watching: tap a boy who sees it to give him control (tap again to take it back).
  // A boy who does not see it (red): tap to send it again to just him.
  function paintNames(){
    const ownMode=state.mode==='own';
    const sig=present.map(p=>p.key+'|'+p.name).join(',')+'#'+state.controller+'#'+state.mode;
    if(sig===lastRosterSig){paintSeen();return}lastRosterSig=sig;
    names.replaceChildren();
    names.setAttribute('aria-label',ownMode?'Who sees it':'Who sees it; give a boy control');
    for(const p of present){
      const b=h('button',!ownMode&&p.key===state.controller?'cpia-on':'',p.name);b.type='button';b.dataset.key=p.key;b.dataset.name=p.name;
      if(!ownMode)b.setAttribute('aria-pressed',String(p.key===state.controller));
      b.addEventListener('click',()=>{
        const nosee=b.classList.contains('cpia-nosee');
        if(ownMode){if(nosee)sendAgain([p.key]);return}
        // A red name (his page did not say it shows the activity) used to ONLY send it again, so the teacher could never give that
        // boy control (B3 WT, 17 Dec 2026: Leibel's name). Now it sends it again to him AND gives him control: his copy arrives
        // with his turn already on (ia-start carries control). Tapping the boy who has control takes it back, red or green.
        if(nosee&&p.key!==state.controller)sendAgain([p.key]);
        setController(p.key===state.controller?'':p.key);
      });
      names.append(b);
    }
    paintSeen();
  }
  // What hovering a boy's name says.
  function nameTitle(b,why){
    const name=b.dataset.name||'This boy',ownMode=state.mode==='own',ctl=!ownMode&&b.dataset.key===state.controller;
    if(why!=null)return name+' does not see it: '+(why||'no answer from his page')+'.'+(ownMode?' Tap to send it again to just him.':ctl?' He has control now. Tap again to take it back':' Tap to send it again to just him and give him control.');
    if(!state.shared)return ctl?name+' has control now. Tap again to take it back':ownMode?name:'Give '+name+' control: his taps go into the activity';
    return name+' sees it.'+(ownMode?'':ctl?' He has control now. Tap again to take it back':' Tap to give him control: his taps go into the activity');
  }
  // ---------- Who really sees it ----------
  function paintSeen(){
    if(!active())return;
    box.classList.toggle('cpia-private',!state.shared);
    if(!state.shared){
      seen.last=null;seePill.textContent='🔒 Only you see it';seePill.classList.add('cpia-see-warn');
      seePill.title='The boys do not see this Interactive now. Press ▶ Show to students (bottom bar) to show it to them.';
      seeNote.hidden=true;for(const b of names.children){b.classList.remove('cpia-nosee','cpia-sees');delete b.dataset.why;b.title=nameTitle(b,null);b.setAttribute('aria-label',b.title)}
      return;
    }
    // The copy they download is still going up (only the first time this activity is used).
    if(preparing()){
      seen.last=null;seePill.textContent='Getting it ready… '+fast.up+'%';seePill.classList.remove('cpia-see-warn');seePill.title='The activity goes up once, then every boy downloads it.';
      seeNote.hidden=true;return;
    }
    // Just opened, or he just joined: it is about to go to him ("sending…"), so no reason is named in the first seconds.
    for(const p of present)if(!seen.sentAt[p.key])seen.sentAt[p.key]=Date.now();
    const sum=Core.seeSummary(present,reportsNow(),seen.sentAt,Date.now(),getting());seen.last=sum;
    seePill.textContent=sum.total?(sum.notYet.length?'⚠ ':'✓ ')+sum.seeing+'/'+sum.total+' see it':'';
    seePill.classList.toggle('cpia-see-warn',sum.notYet.length>0);
    seePill.title=Core.seeText(sum);
    // The bottom bar repeats the count (classroom-annotate.js): tell it at once when the count changes.
    const sig=sum.seeing+'/'+sum.total;if(sig!==seen.sig){seen.sig=sig;document.dispatchEvent(new CustomEvent('classpointer:interactive-seen'))}
    const waiting=sum.notYet.filter(b=>b.why!=='sending');
    seeNote.hidden=!waiting.length;
    if(waiting.length){
      const text='Not seeing it: '+waiting.map(b=>b.name+' ('+b.text+')').join(' · ');
      seeText.textContent=text;seeText.title=text;
    }
    const missing=new Set(sum.notYet.map(b=>b.key));
    for(const b of names.children){
      const no=missing.has(b.dataset.key);b.classList.toggle('cpia-nosee',no);b.classList.toggle('cpia-sees',!no);
      if(no)b.dataset.why=(sum.notYet.find(x=>x.key===b.dataset.key)||{}).text||'';else delete b.dataset.why;
      b.title=nameTitle(b,no?b.dataset.why:null);b.setAttribute('aria-label',b.title);
    }
  }
  // ↻ Send again: only to the boys who do not see it now. Their page gets the activity afresh (own copies: a new copy).
  // only: the boys to send it to (a red name tapped); otherwise every boy who does not see it.
  function sendAgain(only){
    if(!active())return;
    if(!state.shared){share(true);return}
    const sum=seen.last||Core.seeSummary(present,reportsNow(),seen.sentAt,Date.now());
    const keys=new Set(sum.notYet.map(b=>b.key).filter(k=>!Array.isArray(only)||only.includes(k)));if(!keys.size)return;
    // Still on its way to him: starting again from the beginning would only make it later.
    const coming=getting();let left=0;for(const k of Array.from(keys))if(coming[k]!==undefined){keys.delete(k);left++}
    if(!keys.size){say('It is still on its way to '+(left===1?'him':'them')+'. A big activity takes a little while on a slow connection.');return}
    for(const e of entries()){const k=Core.studentKey(e);if(!keys.has(k))continue;synced.delete(e.connection);delete seen.reports[k];delete seen.sentAt[k];seen.again.add(k)}
    if(state.mode==='own')syncOwn();else{if(Core.lastFull(history)<0)askFresh();schedule()}
    const one=keys.size===1?present.find(p=>keys.has(p.key)):null;
    say('Sending it again to '+(one?one.name+'.':keys.size+(keys.size===1?' boy.':' boys.')));
    clearTimeout(seen.logTimer);seen.logTimer=setTimeout(()=>logSeen('again'),30000);
  }
  // ▶ Show to students / ⏹ Stop sharing (bottom bar). Stop sharing closes it on every boy's screen but keeps it open here, as
  // it was; Show to students sends it to every boy in the lesson afresh (a new full picture, or a new own copy).
  function share(on){
    if(!active())return false;
    on=on!==false;
    if(on===state.shared){if(on)sendAgain();return true}
    if(!on){
      dropLines();
      for(const entry of entries())if(synced.get(entry.connection)===state.id)send(entry,{type:'ia-stop',id:state.id});
      state={...state,shared:false,controller:''};synced=new WeakMap();pending=[];
      clearTimeout(seen.logTimer);seen={reports:{},sentAt:{},again:new Set(),logTimer:0,last:null};
      lastRosterSig='';renderBar();
      say('Stopped showing it. It stays open for you, and only you can see it.');
    }else{
      state={...state,shared:true};synced=new WeakMap();
      clearTimeout(seen.logTimer);seen={reports:{},sentAt:{},again:new Set(),logTimer:setTimeout(()=>logSeen('again'),30000),last:null};
      if(state.mode==='own')syncOwn();else{askFresh();schedule()}
      lastRosterSig='';renderBar();
      say('Now shown to your students.');
    }
    document.dispatchEvent(new CustomEvent('classpointer:interactive',{detail:{active:true,shared:state.shared}}));
    return true;
  }
  // Live log: counts only (how many see it, and how many of each reason). No names, no student ids.
  function logSeen(when){
    if(!active())return;
    const sum=Core.seeSummary(Core.roster(entries()),reportsNow(),seen.sentAt,Date.now(),getting()),codes={};
    for(const b of sum.notYet)codes[b.why]=(codes[b.why]||0)+1;
    try{fetch('https://us-central1-b3-games.cloudfunctions.net/classPointerShareAuth',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
      body:JSON.stringify({action:'iaLog',who:'teacher',when,mode:state.mode,cls:classId,v:'20261215-parts1',total:sum.total,seeing:sum.seeing,codes})}).catch(()=>{})}catch(_){}
  }
  function setController(key){
    if(!active())return;
    present=Core.roster(entries());
    state=Core.giveControl(state,key,present);
    rates.clear();lastRosterSig='';tellControl();renderBar();
    const holder=present.find(p=>p.key===state.controller);
    say(holder?holder.name+' has control: he can tap, type and scroll. Everyone sees it. Tap ↩ Take back to have it back.':'You have control again.');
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
  // The same, for a boy who has the file: its pictures as short marks.
  async function squeezed(list,id){return {...await packText(Core.squeeze(JSON.stringify(list),fast.pictures,id)),a:1}}
  function busy(entry){const ch=entry.connection&&entry.connection.dataChannel;return !!(ch&&ch.bufferedAmount>6000000)}
  function flush(){
    if(!active()||state.mode==='own')return;
    if(!state.shared){pending=[];return}
    if(preparing()){pending=[];return}   // nobody has it yet; each boy starts from the full picture in history
    const batch=pending;pending=[];const hist=history.slice(),id=state.id;
    chain=chain.then(async()=>{
      if(state.id!==id)return;
      const targets=entries();
      const late=targets.filter(e=>synced.get(e.connection)!==id),current=targets.filter(e=>synced.get(e.connection)===id);
      if(batch.length&&current.length){
        const viaFile=current.filter(e=>fast.by.get(e.connection)===id),whole=current.filter(e=>fast.by.get(e.connection)!==id);
        if(whole.length)sendAll(whole,await pack(batch),id);
        if(viaFile.length)sendAll(viaFile,await squeezed(batch,id),id);
      }
      // No full picture to start a late boy from (yet): ask the frame for one; he is caught up on the next round.
      if(late.length&&Core.lastFull(hist)<0){askFresh();return}
      if(late.length&&hist.length){
        const link=fast.link;let small=null,packed=null;
        for(const e of late){if(byFile(e))small=small||await squeezed(hist,id);else packed=packed||await pack(hist)}
        if(state.id!==id||fast.link!==link)return;
        for(const e of late){
          const viaFile=byFile(e);if(viaFile?!small:!packed)continue;   // changed meanwhile: the next round has him
          if(busy(e)||Core.waitsBehind(e,targets))continue;
          dropLine(e.connection);
          send(e,{type:'ia-start',id,name:state.name,cls:classId,control:Core.controlFor(state,Core.studentKey(e)),...(viaFile?{link}:{})});
          if(viaFile)fast.by.set(e.connection,id);else fast.by.delete(e.connection);
          put(e,{type:'ia-data',id,...(viaFile?small:packed)});
          synced.set(e.connection,id);seen.sentAt[Core.studentKey(e)]=Date.now();seen.again.delete(Core.studentKey(e));
        }
      }
    }).catch(()=>{});
  }
  function sendAll(list,packed,id){
    if(state.id!==id)return;
    for(const e of list){
      // A boy whose connection is badly behind is caught up from a full picture later instead.
      if(busy(e)){synced.delete(e.connection);continue}
      put(e,{type:'ia-data',id,...packed});
    }
  }

  // ---------- From the boys ----------
  // classroom.js passes only 'ia-tap', 'ia-text', 'ia-key', 'ia-wheel', 'ia-resync', 'ia-page' and 'ia-shown' here, with the boy's verified connection (member).
  function fromStudent(member,message){
    if(!active()||!member||!message||message.id!==state.id)return;
    if(message.type==='ia-shown'){
      const why=Core.cleanShowReport(state,message),key=Core.studentKey(member);
      // Each tab has its own place, so a tab behind never replaces what the tab in front said (Core.reportsByBoy puts them together).
      if(why&&key)(seen.reports[key]=seen.reports[key]||{})[member.id]={why,at:Date.now(),...(Number.isInteger(message.pct)&&message.pct>=0&&message.pct<=100?{pct:message.pct}:{})};
      return;
    }
    if(message.type==='ia-page'){
      // Own copies: his own page number only (0 = his copy has not said yet). Nothing else from a boy is used.
      if(state.mode!=='own')return;
      const page=Core.cleanPageReport(message),key=Core.studentKey(member);
      if(page==null||!key)return;
      own.seen[key]={page,at:Date.now()};pushSeen();return;
    }
    if(message.type==='ia-resync'){
      if(!state.shared)return;
      // He could not download the file: from now on he gets it in pieces.
      const who=Core.studentKey(member),noFile=message.nofile===true&&!!who&&!fast.no.has(who);if(noFile)fast.no.add(who);
      // His copy broke (or he reloaded): send him the whole picture again.
      const r=rates.get('resync:'+Core.studentKey(member))||0;if(!noFile&&Date.now()-r<5000)return;
      rates.set('resync:'+Core.studentKey(member),Date.now());dropLine(member.connection);synced.delete(member.connection);seen.again.add(Core.studentKey(member));schedule();return;
    }
    if(message.type==='ia-text'||message.type==='ia-key'||message.type==='ia-wheel'){
      // Typing and scrolling from the boy holding control (Core.cleanInput checks it is his turn, this activity, plain values only).
      const key=Core.studentKey(member),slot=(message.type==='ia-wheel'?'wheel:':'keys:')+key;
      let rate=rates.get(slot);if(!rate){rate={};rates.set(slot,rate)}
      const input=Core.cleanInput(state,member,message,Date.now(),rate);
      if(!input||!frame)return;
      try{frame.contentWindow.postMessage({...input,type:'b3-ia-'+input.type,session:state.id},'*')}catch(_){}
      return;
    }
    if(message.type!=='ia-tap')return;
    const key=Core.studentKey(member);
    let rate=rates.get(key);if(!rate){rate={};rates.set(key,rate)}
    const tap=Core.cleanTap(state,member,message,Date.now(),rate);
    if(!tap||!frame)return;
    try{frame.contentWindow.postMessage({type:'b3-ia-tap',session:state.id,x:tap.x,y:tap.y},'*')}catch(_){}
  }

  // ---------- Own copies ----------
  const FN='https://us-central1-b3-games.cloudfunctions.net/teacherLabs';
  async function call(payload){
    const user=window.firebase?.auth?.().currentUser;if(!user)throw Error('Sign in again, then try again.');
    const r=await fetch(FN,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(d&&d.error||'That did not work.');
    return d;
  }
  async function packText(text){
    if(typeof CompressionStream==='function'){
      try{const stream=new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));return {c:1,d:new Uint8Array(await new Response(stream).arrayBuffer())}}catch(_){}
    }
    return {c:0,d:text};
  }
  async function startOwn(html,id){
    const Bridge=window.B3LabBridge,Follow=window.B3LabFollow;
    const packed=await packText(html);if(state.id!==id)return; // stopped meanwhile
    own={packed,seen:{},seenCb:null,follow:null,bridge:null,memory:{},state:null,answersTimer:0};
    // The tool in the teacher's frame: his own tries are kept only on this page until he closes the activity.
    own.bridge=Bridge.attach({win:window,frame,ops:{
      me:()=>({role:'teacher',firstName:'',className:'',classId:'',test:false}),
      save:(key,json)=>{own.memory[key]=json;return true},
      load:key=>Object.prototype.hasOwnProperty.call(own.memory,key)?own.memory[key]:null,
      classList:()=>[],
      allWork:()=>state.file?call({action:'iaWork',file:state.file}).then(d=>(d.work||[]).map(w=>({...w,value:Bridge.parse(w.value)}))):[],
      page:p=>{if(own.follow)own.follow.toolPage(p)},
      paused:()=>{}
    }});
    // Follow me over the lesson connection: the state goes to every boy's page; each boy tells only his own page number back.
    own.follow=Follow.teacher({
      push:(type,data)=>{if(own.bridge)own.bridge.push(type,data)},
      store:{watchState:()=>()=>{},setState:s=>{own.state={on:s.on===true,page:s.page,total:s.total};tellFollow();return true},
        watchSeen:cb=>{own.seenCb=cb;pushSeen();return()=>{own.seenCb=null}}},
      now:Date.now,onView:paintFollow
    });
    answersBtn.disabled=!state.file;
    answersBtn.title=state.file?'See what your boys saved on their own copies':'Answers are saved only for an activity in My files';
  }
  function stopOwn(){
    if(own.follow){try{own.follow.stop()}catch(_){}}
    if(own.bridge){try{own.bridge.detach()}catch(_){}}
    clearInterval(own.answersTimer);
    own={packed:null,seen:{},seenCb:null,follow:null,bridge:null,memory:{},state:null,answersTimer:0};
    answers.hidden=true;answersBtn.setAttribute('aria-pressed','false');answersList.replaceChildren();
    followBtn.textContent='Follow me: Off';followBtn.setAttribute('aria-pressed','false');countLine.textContent='';countLine.classList.remove('cpia-warn');
  }
  const followMessage=()=>({type:'ia-follow',id:state.id,on:own.state.on,page:own.state.page,total:own.state.total});
  function tellFollow(){if(!own.state)return;for(const e of entries())if(synced.get(e.connection)===state.id)put(e,followMessage())}
  // Only boys in the lesson now count; a boy who left drops out of "N / M" at once.
  function pushSeen(){
    if(!own.seenCb)return;
    const keys=new Set(Core.roster(entries()).map(p=>p.key)),list={};
    for(const k of keys)if(own.seen[k])list[k]=own.seen[k];
    own.seenCb(list);
  }
  // Every second: each boy in the lesson who has not got this activity yet (joined late, refreshed, reconnected) gets it now,
  // and then the Follow me state, so he lands on the teacher's page.
  function syncOwn(){
    if(!active()||state.mode!=='own'||!own.packed||!state.shared||preparing())return;
    const all=entries();
    for(const e of all){
      if(synced.get(e.connection)===state.id||busy(e)||Core.waitsBehind(e,all))continue;
      const k=Core.studentKey(e),again=seen.again.has(k);
      dropLine(e.connection);
      if(!put(e,{type:'ia-own',id:state.id,name:state.name,cls:classId,teacher:state.teacher,file:state.file,...(byFile(e)?{link:fast.link}:own.packed),...(again?{again:true}:{})}))continue;
      synced.set(e.connection,state.id);seen.sentAt[k]=Date.now();seen.again.delete(k);
      if(own.state)put(e,followMessage());
    }
    pushSeen();
  }
  function paintFollow(v){
    if(!active()||state.mode!=='own'||!v)return;
    followBtn.disabled=!v.supported;
    followBtn.textContent='Follow me: '+(v.on?'On':'Off');followBtn.setAttribute('aria-pressed',String(!!v.on));
    countLine.classList.toggle('cpia-warn',!!v.unsupported);
    if(v.unsupported)countLine.textContent='This tool doesn’t support Follow me';
    else if(v.on)countLine.textContent=v.following+' / '+v.present+' following';
    else countLine.textContent=v.present===1?'1 boy has his copy open':v.present+' boys have their copy open';
    if(v.error)noteLine.textContent=v.error;
  }
  function showAnswers(on){
    if(on&&!state.file)return;
    answers.hidden=!on;answersBtn.setAttribute('aria-pressed',String(!!on));
    clearInterval(own.answersTimer);own.answersTimer=0;
    if(on){void loadAnswers();own.answersTimer=setInterval(()=>{if(!answers.hidden)void loadAnswers()},10000)}
  }
  let loadingAnswers=false;
  async function loadAnswers(){
    if(!state.file||loadingAnswers)return;
    loadingAnswers=true;const file=state.file;
    try{
      const d=await call({action:'iaWork',file});
      if(state.file!==file)return;
      const boys=Core.answersByBoy(d.work);
      answersList.replaceChildren();
      if(!boys.length){answersList.append(h('p',null,'No answers saved yet.'));return}
      for(const b of boys){
        answersList.append(h('h3',null,b.name+(b.className?' · '+b.className:'')));
        for(const r of b.rows){const p=h('p');p.append(h('span','cpia-key',r.key+': '),r.text);answersList.append(p)}
      }
    }catch(error){answersList.replaceChildren(h('p',null,'The answers could not be loaded ('+(error&&error.message||'error')+').'))}
    finally{loadingAnswers=false}
  }

  // ---------- Something else is put on show: Interactive closes ----------
  if(stage)new MutationObserver(()=>{if(active()&&stage.classList.contains('pdf-open'))stop(true)}).observe(stage,{attributes:true,attributeFilter:['class']});
  document.addEventListener('class-pointer-capture-ready',()=>{if(active())stop(true)});
  document.addEventListener('class-pointer-teacher-signed-out',()=>stop(true));
  window.addEventListener('pagehide',()=>stop(true));

  window.ClassPointerInteractive={active,open,openSaved,keep,stop,fromStudent,setController,guide,GUIDE_PROMPT,
    // For tests and the bar: who is in the lesson and who holds control.
    state:()=>({active:state.active,name:state.name,controller:state.controller,mode:state.mode,file:state.file,shared:state.shared,
      copy:{ready:!!fast.link,up:fast.up,inPieces:fast.no.size,error:copyError},boys:present.map(p=>p.name)}),
    seeing:()=>seen.last,sendAgain,share,isShared:()=>active()&&state.shared,
    // For the bottom bar: redrawn when this changes.
    shareSig:()=>active()?(state.shared?'s':'p')+(seen.last?seen.last.seeing+'/'+seen.last.total:''):''};
})();
