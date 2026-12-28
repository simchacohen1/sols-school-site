/* Simplified teacher workspace.
   Moves, relabels and forwards to existing controls; every original element keeps
   its id and event handlers, so classroom.js, pdf-mode.js and student-boards.js
   behave as before. The Students table reads and writes through
   window.ClassPointerRoster (classroom.js) and window.ClassPointerSharingPermissions
   (student-boards.js). */
(function(){
'use strict';
const $=id=>document.getElementById(id);
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
function readPref(key,fallback){try{const v=localStorage.getItem(key);return v==null?fallback:v==='1'}catch{return fallback}}
function writePref(key,on){try{localStorage.setItem(key,on?'1':'0')}catch{}}

/* Line icons (decorative; every button keeps a text label or aria-label). */
const P={
 pointer:'<path d="M4 3l7 17 2.5-7.5L21 10z"/>',
 link:'<path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1"/><path d="M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/>',
 users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 4.5a3.5 3.5 0 010 7"/><path d="M18.5 14a6.5 6.5 0 013 6"/>',
 screen:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
 board:'<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M7 13l3-3 2 2 4-4"/><path d="M9 21l3-4 3 4"/>',
 pdf:'<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
 web:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
 camera:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
 full:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
 close:'<path d="M6 6l12 12M18 6L6 18"/>',
 stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 .5c0 1.7-2.5 2-2.5 3.5M12 17h.01"/>',
 exit:'<path d="M10 4H5a1 1 0 00-1 1v14a1 1 0 001 1h5M15 8l4 4-4 4M19 12H9"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
 back:'<path d="M15 6l-6 6 6 6"/>',
 worksheet:'<path d="M5 4h14v16H5z"/><path d="M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h3M14 15h3"/>',
 files:'<path d="M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M3 10h18"/>',
 interactive:'<path d="M9 11V5a1.5 1.5 0 013 0v5"/><path d="M12 10V8.5a1.5 1.5 0 013 0V11"/><path d="M15 10.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1a6 6 0 01-4.6-2.2L4 15.5a1.5 1.5 0 012.3-1.9L9 16"/>'
};
function icon(name,size=18,color='currentColor'){
 const s=document.createElementNS('http://www.w3.org/2000/svg','svg');
 s.setAttribute('width',size);s.setAttribute('height',size);s.setAttribute('viewBox','0 0 24 24');s.setAttribute('fill','none');
 s.setAttribute('stroke',color);s.setAttribute('stroke-width','2');s.setAttribute('stroke-linecap','round');s.setAttribute('stroke-linejoin','round');
 s.setAttribute('aria-hidden','true');s.setAttribute('focusable','false');s.innerHTML=P[name]||'';return s;
}
function iconButton(cls,name,label){const b=el('button',cls);b.type='button';b.append(icon(name),el('span',null,label));return b}

function init(){
 if(new URL(location.href).searchParams.has('room'))return;
 const panel=$('teacherPanel');
 const controls=panel?.querySelector('.session-controls');
 if(!controls||panel.dataset.dashboardReady)return;
 panel.dataset.dashboardReady='true';
 document.body.classList.add('cp-compact-workspace','cp-simple');

 /* ---------- Top bar: title, class, joined count, invite, students, back ---------- */
 const header=document.querySelector('.app-header');
 const topbar=el('div','cp-topbar');
 /* Buttons that now live in the ... menu stay in the page (hidden), because the menu and other scripts click them. */
 const holder=el('div','cp-topbar-holder');holder.hidden=true;
 const title=el('div','cp-topbar-title');
 const logo=el('span','cp-topbar-logo');logo.append(icon('pointer',28,'#F5B800'));
 const h1=header?.querySelector('h1')||el('h1',null,'Class Pointer');
 const brand=el('span','cp-topbar-brand');
 brand.append(logo);   // ← Back and 🏠 Home (back-nav.js) come first in this bar
 title.append(brand,h1);
 topbar.append(title);
 const picker=controls.querySelector('.pointer-class-picker');if(picker)topbar.append(picker);
 topbar.append(el('span','cp-topbar-spacer'));
 const joined=el('span','cp-joined','No students yet');joined.setAttribute('role','status');
 topbar.append(joined);
 /* Always-visible Student sharing switch; it mirrors and clicks the real #cpShareEnabled button. */
 const shareState=el("button","cp-share-state","Student sharing");shareState.type="button";shareState.id="cpShareStateBtn";
 function syncShareState(){
  const real=$("cpShareEnabled");
  if(!real){shareState.hidden=true;return}
  shareState.hidden=false;
  const on=real.getAttribute("aria-pressed")==="true";
  shareState.disabled=real.disabled;
  shareState.classList.toggle("cp-share-on",on&&!real.disabled);
  shareState.classList.toggle("cp-share-off",!on&&!real.disabled);
  shareState.textContent=real.disabled?"Student screen sharing: waiting for class":on?"Student screen sharing: ON · turn off":"Student screen sharing: off · turn on";
  shareState.title=on?"Students can share their screens with you. Click to stop all student screen sharing.":"Students cannot share their screens right now. Click to let them (or open the Student screens tab).";
  shareState.setAttribute("aria-pressed",String(on));
 }
 shareState.addEventListener("click",()=>{const real=$("cpShareEnabled");if(real&&!real.disabled)real.click();setTimeout(syncShareState,0)});
 holder.append(shareState);
 {const real=$("cpShareEnabled");if(real)new MutationObserver(syncShareState).observe(real,{attributes:true,attributeFilter:["aria-pressed","disabled","class"]});}
 document.addEventListener("classpointer:sharing-state",syncShareState);
 syncShareState();
 const invite=iconButton('cp-topbar-btn','link','Invite students');invite.id='cpInviteBtn';
 invite.title='Copy the student join link';
 const inviteText=invite.querySelector('span');
 holder.append(invite);
 /* Students: the one place to choose who can point, highlight or draw. Big and yellow so it cannot be missed. */
 const studentsBtn=el('button','cp-topbar-btn cp-students-toggle');studentsBtn.type='button';studentsBtn.id='cpStudentsToggle';
 const studentsText=el('span','cp-students-text');
 studentsText.append(el('strong',null,'Let students draw'));
 studentsBtn.append(icon('users',26),studentsText);
 studentsBtn.setAttribute('aria-label','Let students draw: choose who can point and draw');
 studentsBtn.title='Choose which students can point, highlight or draw on your lesson';
 studentsBtn.setAttribute('aria-controls','cpStudentsDrawer');
 /* A small tip points at the button the first time a lesson is live. It goes away for good on first use. */
 const studentsWrap=el('span','cp-students-wrap');
 const studentsHint=el('div','cp-students-hint');studentsHint.id='cpStudentsHint';studentsHint.hidden=true;studentsHint.setAttribute('role','status');
 const hintClose=el('button','cp-students-hint-x','✕');hintClose.type='button';hintClose.setAttribute('aria-label','Close this tip');
 studentsHint.append(el('span',null,'Let students point or draw: click here'),hintClose);
 studentsWrap.append(studentsBtn,studentsHint);
 /* Share Screen: starts sharing from the hidden Share my screen control. */
 const shareScreenBtn=el('button','cp-topbar-btn cp-sharescreen-btn');shareScreenBtn.type='button';shareScreenBtn.id='cpShareScreenBtn';
 shareScreenBtn.append(icon('screen',22),el('span',null,'Share screen'));
 shareScreenBtn.title='Share your screen with the class';
 shareScreenBtn.addEventListener('click',()=>{const real=$('shareScreen');if(real&&!real.disabled)real.click()});
 function syncShareScreen(){const real=$('shareScreen');shareScreenBtn.hidden=!real||real.disabled}
 setInterval(()=>{if(!document.hidden)syncShareScreen()},600);syncShareScreen();
 /* My files: always in the top bar, so the teacher can reach whiteboards, PDFs and worksheets from anywhere in Class Pointer. */
 const myFilesBtn=el('button','cp-topbar-btn cp-myfiles-btn');myFilesBtn.type='button';myFilesBtn.id='cpMyFilesBtn';
 myFilesBtn.append(icon('files',22),el('span',null,'My files'));
 myFilesBtn.title='Your saved whiteboards, PDFs and worksheets';
 myFilesBtn.addEventListener('click',()=>{if(window.FTTTeacherFiles?.open)void window.FTTTeacherFiles.open()});
 topbar.append(myFilesBtn,shareScreenBtn,studentsWrap);
 const HINT_KEY='classPointerStudentsHintSeen';
 let hintSeen=false;try{hintSeen=localStorage.getItem(HINT_KEY)==='1'}catch{}
 function dismissHint(){studentsHint.hidden=true;if(hintSeen)return;hintSeen=true;try{localStorage.setItem(HINT_KEY,'1')}catch{}}
 function syncHint(){studentsHint.hidden=hintSeen||!document.body.classList.contains('cp-is-live')||!document.body.classList.contains('cp-drawer-closed')}
 hintClose.addEventListener('click',event=>{event.stopPropagation();dismissHint()});
 /* First-time guide: five short steps. Opens by itself the first time a teacher uses Class Pointer. */
 const guideBtn=el('button','cp-topbar-btn cp-guide-btn','❓ Help');guideBtn.type='button';guideBtn.id='cpGuideBtn';
 guideBtn.title='How Class Pointer works: a short guide';
 holder.append(guideBtn);
 const guide=el('dialog','cp-guide');guide.id='cpGuide';guide.setAttribute('aria-labelledby','cpGuideTitle');
 const guideHead=el('div','cp-guide-head');
 const guideTitle=el('h2',null,'How Class Pointer works');guideTitle.id='cpGuideTitle';
 const guideClose=el('button','cp-guide-x');guideClose.type='button';guideClose.setAttribute('aria-label','Close the guide');guideClose.append(icon('close'));
 guideHead.append(guideTitle,guideClose);
 const intro=el('p','cp-guide-intro','Students who are signed in to Fun Torah Tools connect by themselves. They do not need a link and do not need to leave the activity they are on.');
 const steps=el('ol','cp-guide-steps');
 for(const [head,text] of [
  ['Show your lesson','In My screen, pick what to teach from: Share my screen, a PDF, a webpage or a whiteboard. It opens private, only you see it, until you press Show to students. A shared screen starts when you press Share my screen. Your pointer and drawing tools are in the white toolbar on the left. ➖ Hide shrinks it to a pencil button.'],
  ['Let students point or draw on it','Click the big yellow Students button (top bar, or on the white toolbar in full screen). For Everyone, or for one student, choose Nothing, Pointer, + Highlight or + Pen. Each student’s pointer shows their name.'],
  ['See your students’ screens','Click Student screens. Each student gets a blue Share My Screen button. They click it and choose Entire Screen. Their screen appears here as a tile, and the list on top shows who has not shared yet.'],
  ['Point or draw on a student’s screen','Click a student’s screen to open it large. Choose 👆 Point or ✏️ Pen. They see your marks on their own screen. 🧽 Clear takes them off.'],
  ['When you are done','Click the red Stop button (above the lesson, or on the white toolbar in full screen) to stop what students are watching. Student screen sharing: ON · turn off (top bar) stops all student screens. To end the class, close this page; students go back to what they were doing.']
 ]){const li=el('li');li.append(el('strong',null,head),el('span',null,text));steps.append(li)}
 const note=el('p','cp-guide-note','The browser always asks a student before their screen is shared. Nothing is recorded. Keep Zoom open for voices and cameras.');
 const guideOk=el('button','cp-guide-ok','Got it');guideOk.type='button';
 guide.append(guideHead,intro,steps,note,guideOk);
 document.body.append(guide);
 const GUIDE_KEY='classPointerGuideSeen';
 function closeGuide(){try{guide.close()}catch{guide.removeAttribute('open')}try{localStorage.setItem(GUIDE_KEY,'1')}catch{}guideBtn.focus?.()}
 function openGuide(){if(guide.open)return;try{guide.showModal()}catch{guide.setAttribute('open','')}guideOk.focus?.()}
 guideBtn.addEventListener('click',openGuide);guideClose.addEventListener('click',closeGuide);guideOk.addEventListener('click',closeGuide);
 guide.addEventListener('cancel',event=>{event.preventDefault();closeGuide()});
 guide.addEventListener('click',event=>{if(event.target===guide)closeGuide()});
 window.ClassPointerGuide={open:openGuide,close:closeGuide};
 let seenGuide=true;try{seenGuide=localStorage.getItem(GUIDE_KEY)==='1'}catch{}
 // Automated browser tests (navigator.webdriver) open it themselves, so it does not cover the page they test.
 if(!seenGuide&&!navigator.webdriver)setTimeout(openGuide,400);
 const back=header?.querySelector('a[href]:not(.b3-nav-btn)'); // never the shared Home button, which can get here first
 if(back){back.classList.add('cp-topbar-back');holder.append(back)}
 /* The ... menu: settings, Help and Exit. */
 const menuBtn=el('button','cp-topbar-btn cp-topmenu-btn','\u22EF');menuBtn.type='button';menuBtn.id='cpTopMenuBtn';
 menuBtn.replaceChildren(el('span','cp-menu-dots','⋯'),el('span',null,'Menu'));
 menuBtn.setAttribute('aria-haspopup','true');menuBtn.setAttribute('aria-expanded','false');menuBtn.setAttribute('aria-label','Settings, Help and Exit');menuBtn.title='Settings, Help and Exit';
 const topMenu=el('div','cp-topmenu');topMenu.id='cpTopMenu';topMenu.hidden=true;topMenu.setAttribute('role','menu');
 function closeTopMenu(){topMenu.hidden=true;menuBtn.setAttribute('aria-expanded','false')}
  let menuView='main';
 function menuItem(label,iconName,onClick,keepOpen){
  const b=el('button','cp-topmenu-item');b.type='button';b.setAttribute('role','menuitem');
  b.append(icon(iconName,28),el('span',null,label));
  b.addEventListener('click',()=>{if(!keepOpen)closeTopMenu();onClick()});return b;
 }
 function buildTopMenu(){
  if(menuView==='settings'){
   const real=$('cpShareEnabled'),on=real?.getAttribute('aria-pressed')==='true';
   topMenu.replaceChildren(el('strong','cp-topmenu-head','Settings'),
    menuItem(real?.disabled?'Student screen sharing: waiting for class':on?'Student screen sharing: ON (turn off)':'Student screen sharing: off (turn on)','screen',()=>{shareState.click();setTimeout(buildTopMenu,50)},true),
    menuItem('Copy student join link','link',()=>invite.click()),
    menuItem('Back','back',()=>{menuView='main';buildTopMenu()},true));
   return;
  }
  topMenu.replaceChildren(
   menuItem('Help','help',()=>guideBtn.click()),
   menuItem('Settings','settings',()=>{menuView='settings';buildTopMenu()},true),
   menuItem('Stop everything for this class','close',()=>{const p=$('pointerClassChoice');const id=new URL(location.href).searchParams.get('class')||'';void window.B3StopAll?.press(id,p?.selectedOptions?.[0]?.textContent||id)}),
   menuItem('Exit','exit',()=>{if(back?.href)location.href=back.href}));
 }
 menuBtn.addEventListener('click',event=>{event.stopPropagation();if(topMenu.hidden){menuView='main';buildTopMenu();topMenu.hidden=false;menuBtn.setAttribute('aria-expanded','true')}else closeTopMenu()});
 document.addEventListener('click',event=>{if(!topMenu.hidden&&!topMenu.contains(event.target)&&event.target!==menuBtn)closeTopMenu()});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!topMenu.hidden){closeTopMenu();menuBtn.focus?.()}});
 const menuWrap=el('span','cp-topmenu-wrap');menuWrap.append(menuBtn,topMenu);
 topbar.append(menuWrap,holder);
 if(header){header.replaceChildren(topbar);header.classList.add('cp-header')}

 /* ---------- Students drawer (beside the lesson) ---------- */
 const compactStyle=document.createElement('style');compactStyle.id='cpStudentsCompact';
 compactStyle.textContent="/* Compact Students popover: smaller, floats over the lesson, colored levels. */\n@media (min-width:1000px){\n body.teacher-view.cp-compact-workspace main{padding-right:16px}\n body.teacher-view.cp-compact-workspace:not(.cp-drawer-closed) .app-header.cp-header{margin-right:0}\n body.teacher-view .cp-permissions-sidebar{bottom:auto;width:300px;max-height:calc(100dvh - var(--cp-drawer-top,12px) - 12px);z-index:50;box-shadow:0 12px 32px rgba(15,23,42,.18)}\n}\n.cp-permissions-sidebar{padding:10px 12px;border-radius:12px}\n.cp-drawer-head{margin-bottom:6px}\n.cp-drawer-head h2{font-size:16px}\n.cp-drawer-close{width:30px;height:30px;border-radius:8px}\n.cp-everyone{flex-direction:row;align-items:center;gap:8px;padding:8px 10px;margin-bottom:8px;border-radius:10px}\n.cp-everyone strong{font-size:13px;flex:1}\n.cp-everyone-row{flex-wrap:nowrap}\n.cp-everyone-row>span,.cp-everyone-help{display:none}\n.cp-everyone-row select{min-height:30px;font-size:13px;padding:2px 6px;width:150px}\n.cp-student-head,.cp-student-body{grid-template-columns:minmax(0,1fr) 112px;gap:4px 6px;font-size:13px}\n.cp-student-head{padding-bottom:4px;margin-bottom:4px}\n.cp-level{min-height:30px;font-size:13px;padding:2px 4px}\n.cp-more{margin-top:8px;padding-top:6px}\n.cp-more>summary{font-size:13px;min-height:26px}\n.cp-level[data-level=\"point\"],#cpEveryoneLevel[data-level=\"point\"]{background:#dbeafe;border-color:#3b82f6;color:#1e3a8a;font-weight:600}\n.cp-level[data-level=\"highlight\"],#cpEveryoneLevel[data-level=\"highlight\"]{background:#fef3c7;border-color:#f59e0b;color:#78350f;font-weight:600}\n.cp-level[data-level=\"pen\"],#cpEveryoneLevel[data-level=\"pen\"]{background:#dcfce7;border-color:#16a34a;color:#14532d;font-weight:600}\n.cp-level[data-level=\"select\"],#cpEveryoneLevel[data-level=\"select\"]{background:#ede9fe;border-color:#7c3aed;color:#4c1d95;font-weight:600}\n#stage .cp-permissions-sidebar.cp-drawer-overlay{width:300px;height:auto;resize:none!important;min-height:0!important}\n#stage .cp-permissions-sidebar.cp-drawer-overlay select,#stage .cp-permissions-sidebar.cp-drawer-overlay .cp-level{min-height:30px;font-size:13px}\n#stage .cp-permissions-sidebar.cp-drawer-overlay .cp-drawer-close{min-height:30px}\n";
 document.head.append(compactStyle);
 const sidebar=el('aside','cp-permissions-sidebar');sidebar.id='cpStudentsDrawer';
 sidebar.setAttribute('aria-label','Students');
 const drawerHead=el('div','cp-drawer-head');
 drawerHead.append(el('h2',null,'Students'));
 const closeDrawer=el('button','cp-drawer-close');closeDrawer.type='button';closeDrawer.setAttribute('aria-label','Close students panel');
 closeDrawer.append(icon('close'));
 drawerHead.append(closeDrawer);
 sidebar.append(drawerHead);

 /* Everyone: one level for the whole class. */
 const everyone=el('div','cp-everyone');
 everyone.append(el('strong',null,'Everyone'));
 const everyoneLabel=el('div','cp-everyone-row');
 everyoneLabel.append(el('span',null,'Can use on my screen'));
 const LEVEL_LONG=[['none','Nothing'],['point','Pointer'],['highlight','Pointer + highlight'],['pen','Pointer + highlight + pen'],['select','Pointer + highlight + pen + select']];
 const LEVEL_SHORT=[['none','Nothing'],['point','Pointer'],['highlight','+ Highlight'],['pen','+ Pen'],['select','+ Select']];
 // One button per level. A drop-down only reports a CHANGE, so choosing the level that was already selected did nothing and left
 // students set one by one on their own level. Every press of a button sets every student to that level, even the selected one.
 const everyoneGroup=el('div','cp-everyone-seg');everyoneGroup.id='cpEveryoneLevel';everyoneGroup.setAttribute('role','group');everyoneGroup.setAttribute('aria-label','Level for everyone');
 const everyoneButtons=new Map();
 function showEveryone(level){everyoneGroup.dataset.level=level;for(const [v,b] of everyoneButtons)b.setAttribute('aria-pressed',String(v===level))}
 for(const [v,t] of LEVEL_SHORT){
  const b=el('button','cp-everyone-opt',t);b.type='button';b.dataset.level=v;b.title=LEVEL_LONG.find(row=>row[0]===v)[1];b.setAttribute('aria-pressed','false');
  b.addEventListener('click',()=>{showEveryone(v);window.ClassPointerRoster?.setAll(v)});
  everyoneButtons.set(v,b);everyoneGroup.append(b);
 }
 everyoneLabel.append(everyoneGroup);
 const everyoneStyle=document.createElement('style');
 everyoneStyle.textContent='.cp-everyone-seg{display:flex;flex-wrap:wrap;gap:4px}.cp-everyone-opt{min-height:36px;padding:4px 10px;border:1px solid #b8c6dc;border-radius:8px;background:#f4f7fc;color:#172d49;font:700 13px system-ui,sans-serif;cursor:pointer}.cp-everyone-opt[aria-pressed=true]{background:#234ea8;border-color:#234ea8;color:#fff}#cpEveryoneLevel .cp-everyone-opt[aria-pressed=true]{background:#234ea8!important;border-color:#234ea8!important;color:#fff!important}';
 document.head.append(everyoneStyle);
 everyone.append(everyoneLabel,el('span','cp-everyone-help','Nothing = watch only. Pointer, + Highlight and + Pen let students mark your lesson. + Select also lets them pick, move, resize and change the pieces on your whiteboard (inside their own box when you use zones). Change one student below if needed.'));
 sidebar.append(everyone);

 /* One table: name, level on my screen, screen sharing, whiteboard. */
 const table=el('div','cp-student-table');table.setAttribute('role','group');table.setAttribute('aria-label','Student permissions');
 const tableHead=el('div','cp-student-head');
 tableHead.append(el('span',null,'Name'),el('span',null,'Can use on my lesson'));
 const tableBody=el('div','cp-student-body');
 table.append(tableHead,tableBody);
 sidebar.append(table);

 /* Original permissions menu stays in the drawer (hidden by CSS) so full screen keeps working. */
 const menu=$('tbStudentsMenu');
 if(menu){menu.hidden=false;menu.classList.add('teacher-dashboard-roster');sidebar.append(menu)}
 const menuSlot=document.createComment('student-permissions-home');if(menu)menu.after(menuSlot);
 const retry=$('startClass');if(retry)sidebar.append(retry);

 /* Less-used settings, folded away. */
 const more=el('details','cp-more');
 more.append(el('summary',null,'More options'));
 const send=el('div','cp-more-send');
 for(const [label,match] of [['Send screens','Send screens'],['Send whiteboards','Send whiteboards']]){
  const b=el('button','cp-more-btn',label);b.type='button';
  b.addEventListener('click',()=>{Array.from(menu?.querySelectorAll('button')||[]).find(x=>x.textContent.includes(match))?.click()});
  send.append(b);
 }
 more.append(el('p','cp-more-help','Bring every signed-in student to screen sharing or to their own whiteboard.'),send);
 const join=$('joinInstructions');if(join)more.append(join);
 const sharing=el('div','cp-student-sharing');
 sharing.append(el('strong',null,'Student sharing'));
 const toggle=$('cpShareEnabled');if(toggle)sharing.append(toggle);
 sharing.append(el('p',null,'Screen sharing always needs the student’s browser approval. Students sharing from Shorashim or another activity appear on your screen after they accept. They do not need to join Pointer.'));
 more.append(sharing);
 sidebar.append(more);

 panel.append(sidebar);

 function setDrawer(open){
  document.body.classList.toggle('cp-drawer-closed',!open);
  studentsBtn.setAttribute('aria-expanded',String(open));
  writePref('cpStudentsDrawer',open);
  setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
 }
 setDrawer(false);
 studentsBtn.addEventListener('click',()=>{dismissHint();setDrawer(document.body.classList.contains('cp-drawer-closed'))});
 closeDrawer.addEventListener('click',()=>setDrawer(false));

 /* Drawer starts below the top bar, so the bar keeps its full width. */
 function placeDrawer(){
  const bottom=header?Math.round(header.getBoundingClientRect().bottom):12;
  document.body.style.setProperty('--cp-drawer-top',Math.max(12,bottom)+'px');
 }
 if(header&&window.ResizeObserver)new ResizeObserver(placeDrawer).observe(header);
 window.addEventListener('resize',placeDrawer);placeDrawer();

 /* ---------- Invite button forwards to the original Copy join link ---------- */
 const copyLink=$('copyLink'),invitePanel=$('invitePanel');
 function syncInvite(){invite.disabled=!copyLink||!invitePanel||invitePanel.hidden}
 if(invitePanel)new MutationObserver(syncInvite).observe(invitePanel,{attributes:true,attributeFilter:['hidden']});
 syncInvite();
 invite.addEventListener('click',()=>{
  if(invite.disabled)return;copyLink.click();
  inviteText.textContent='Link copied';setTimeout(()=>{inviteText.textContent='Invite students'},2200);
 });

 /* ---------- Students table ---------- */
 const WHERE='flex-shrink:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--cp-muted,#4a5672);font-weight:500';
 const R=()=>window.ClassPointerRoster,S=()=>window.ClassPointerSharingPermissions;
 function rows(){
  const live=R()?.list()||[];
  const cls=S()?.students()||[];
  const out=[],seen=new Set();
  for(const person of cls){
   const key=person.name.toLocaleLowerCase();seen.add(key);
   const member=live.find(m=>m.name.toLocaleLowerCase()===key);
   out.push({name:person.name,id:person.id,member});
  }
  for(const member of live){
   const key=member.name.toLocaleLowerCase();if(seen.has(key))continue;seen.add(key);
   out.push({name:member.name,id:S()?.personId?.(member)||member.studentId||null,member});
  }
  return out;
 }
 let renderQueued=false;
 // lost: no heartbeat for 20 seconds. weak: the student reports a bad link, or answers take over 1.5 seconds.
 function linkState(m){
  if(!m?.lastPing)return '';
  if(Date.now()-m.lastPing>20000)return 'lost';
  return m.weak||m.rtt>1500?'weak':'';
 }
 setInterval(()=>{if(!document.hidden&&(R()?.list()||[]).some(m=>m.lastPing))queueRender()},6000);
 function queueRender(){if(renderQueued)return;renderQueued=true;requestAnimationFrame(()=>{renderQueued=false;renderTable()})}
 function renderTable(){
  const list=rows();
  const focused=document.activeElement&&tableBody.contains(document.activeElement)?document.activeElement.dataset.key:null;
  tableBody.replaceChildren();
  if(R())showEveryone(R().everyone());
  if(!list.length){
   const empty=el('p','cp-student-empty',$('endClass')?.disabled?'Start a class to see your students here.':'No students yet. Use Invite students to send the join link.');
   tableBody.append(empty);
  }
  for(const row of list){
   const m=row.member;
   const nameCell=el('span','cp-student-name');
   const dot=el('span','cp-dot'+(m?.admitted?' cp-dot-on':''));
   dot.setAttribute('role','img');dot.setAttribute('aria-label',m?.admitted?'Joined':m?'Waiting':'Not joined');
   const name=el('span','cp-name-text',row.name);name.title=row.name;
   nameCell.append(dot,name);
   // A weak or lost connection: an orange or red dot beside the name (only for students whose page sends a heartbeat).
   const link=m?.admitted?linkState(m):'';
   if(link){const weak=el('span','cp-weak cp-weak-'+link);weak.setAttribute('role','img');
    weak.setAttribute('aria-label',link==='lost'?row.name+': no signal, probably reconnecting':row.name+': weak connection');
    weak.title=link==='lost'?'No signal from '+row.name+' for a while. Their connection may have dropped.':row.name+' has a weak connection. Their picture may be slow.';nameCell.append(weak)}
   // This boy's page could not load some Class Pointer tools even after retrying (for example polls): name him so the teacher is not left guessing.
   if(m?.scriptsFailed?.length){const poll=m.scriptsFailed.some(n=>/^poll/.test(n)),bad=el('span','cp-script-fail',poll?'⚠ can’t get polls':'⚠ some tools missing');bad.style.cssText='flex-shrink:0;font-size:12px;font-weight:700;color:#8a2119;background:#fff2ef;border:1px solid #e4a69e;border-radius:6px;padding:0 5px;white-space:nowrap';bad.title=row.name+'’s page could not load: '+m.scriptsFailed.join(', ')+'. Ask '+row.name+' to refresh the page.';bad.setAttribute('role','img');bad.setAttribute('aria-label',bad.title);nameCell.append(bad)}
   // Connected from another Fun Torah Tools page: joined, working in that activity.
   if(m?.presence){const where=el('span','cp-where',m.activity?'in '+m.activity:'in an activity');where.style.cssText=WHERE;where.title=row.name+' is connected from '+(m.activity||'another activity');nameCell.append(where);dot.setAttribute('aria-label','Joined from '+(m.activity||'another activity'))}
   const wasRemoved=!m&&!!row.id&&(R()?.removedIds?.()||[]).includes(row.id);
   if(wasRemoved){
    const back=el('button','cp-mini-btn','Allow back');back.type='button';back.setAttribute('aria-label','Allow '+row.name+' back into the class');
    back.title='You removed '+row.name+'. Allow them to connect again.';
    back.addEventListener('click',()=>R()?.allowBack(row.id));const gone=el('span','cp-where','Removed');gone.style.cssText=WHERE;nameCell.append(gone,back);
   }
   if(m&&!m.admitted){
    const admit=el('button','cp-mini-btn','Admit');admit.type='button';admit.setAttribute('aria-label','Admit '+row.name);
    admit.addEventListener('click',()=>R()?.admit(m.id));nameCell.append(admit);
   }
   if(m){
    const remove=el('button','cp-remove');remove.type='button';remove.setAttribute('aria-label',(m.admitted?'Remove ':'Decline ')+row.name);
    remove.title=m.admitted?'Remove from class':'Decline';remove.append(icon('close',14));
    remove.addEventListener('click',()=>{if(confirm((m.admitted?'Remove ':'Decline ')+row.name+'?'))R()?.remove(m.id)});
    nameCell.append(remove);
   }
   const level=el('select','cp-level');level.dataset.key='level:'+row.name;
   level.setAttribute('aria-label',row.name+' on my screen');
   for(const [v,t] of LEVEL_SHORT){const o=el('option',null,t);o.value=v;level.append(o)}
   level.value=R()?.levelForName(row.name)||'none';
   level.disabled=!R();
   level.dataset.level=level.value;
   level.addEventListener('change',()=>{level.dataset.level=level.value;R()?.setLevelForName(row.name,level.value)});
   tableBody.append(nameCell,level);
  }
  if(focused){const again=tableBody.querySelector('[data-key="'+CSS.escape(focused)+'"]');again?.focus()}
  syncJoined(list);
 }

 /* ---------- Joined count ---------- */
 function syncJoined(list=rows()){
  const live=R()?.list()||[];
  const inClass=live.filter(m=>m.admitted).length,waiting=live.length-inClass;
  const total=(S()?.loaded?.()?list.length:0);
  // "Joined" only counts who is connected. Say so when nothing is being shown, because then they see no lesson.
  // A shared Interactive counts as shown; an Interactive he stopped sharing does not (interactive-mode.js).
  let idle=false;try{idle=!!stage&&!docOpen()&&!sharingScreen()&&!interactiveShared()&&!document.body.classList.contains('boards-on')}catch{}
  joined.textContent=(total?inClass+' of '+total+' joined':inClass?inClass+' joined':'No students yet')+(waiting?' · '+waiting+' waiting':'')+(idle&&inClass?' · nothing shown':'');
  joined.classList.toggle('cp-joined-alert',waiting>0);
 }
 document.addEventListener('classpointer:roster',queueRender);
 document.addEventListener('classpointer:sharing-permissions',queueRender);
 const endClass=$('endClass');
 if(endClass)new MutationObserver(queueRender).observe(endClass,{attributes:true,attributeFilter:['disabled']});
 queueRender();

 /* ---------- Tabs row: tabs on the left, live status on the right ---------- */
 const tabs=document.querySelector('.cp-workspace-tabs');
 const tabsRow=el('div','cp-tabs-row');
 if(tabs){tabs.before(tabsRow);tabsRow.append(tabs)}else($('stage')||panel).before(tabsRow)
 /* ---------- Mode switch next to My Whiteboard: Whiteboard | PDF | Fill-in worksheet ----------
    Switching never closes or loses the board (it is saved first and comes back as it was) and never starts sharing:
    whatever opens is private until Show to students. */
 const modeSwitch=el('div','cp-mode-switch');modeSwitch.id='cpModeSwitch';modeSwitch.setAttribute('role','group');modeSwitch.setAttribute('aria-label','What to teach from');
 const MODES=[['board','Whiteboard','A whiteboard to write on. If you were on a PDF, your board comes back as you left it.'],['pdf','PDF','Open a PDF from your library or upload one. Your whiteboard is saved and waits for you.'],['worksheet','Fill-in worksheet','Put answer boxes on a PDF and send it to the class. Your whiteboard stays as it is.']];
 const modeButtons=new Map();
 for(const [id,label,title] of MODES){const b=el('button','cp-mode-btn',label);b.type='button';b.dataset.mode=id;b.title=title;b.setAttribute('aria-pressed','false');modeButtons.set(id,b);modeSwitch.append(b)}
 modeButtons.get('board').addEventListener('click',async()=>{
  const pdf=window.ClassPointerPdf;if(!pdf||pdf.isBoardOpen?.())return;
  if(pdf.hasParkedBoard?.()&&await pdf.restoreParkedBoard())return;
  const open=$('openWhiteboard');if(open&&!open.disabled)open.click();
 });
 modeButtons.get('pdf').addEventListener('click',()=>{const lib=$('pointerPdfLibrary')||$('openPdf');if(lib&&!lib.disabled)lib.click()});
 modeButtons.get('worksheet').addEventListener('click',()=>{const w=$('pointerWorksheet');if(w&&!w.disabled)w.click()});
 if(tabs)tabs.after(modeSwitch);else tabsRow.append(modeSwitch);
 /* 🔤 Hebrew tiles right from My Whiteboard: the words, a private practice board and a list of boards. It never opens the student
    whiteboards and tells no student anything; only its own Send button does, and that asks first (openToSend in student-boards.js). */
 const tilesBtn=el('button','cp-tiles-btn','🔤 Hebrew tiles');tilesBtn.type='button';tilesBtn.id='cpHebrewTiles';
 tilesBtn.title='Words of a pasuk or Mishnah on your own whiteboard, or an activity to try yourself. Students see nothing until you send it';
 tilesBtn.addEventListener('click',()=>window.ClassPointerBoards?.pickWords?.());
 modeSwitch.after(tilesBtn);
 function syncModeSwitch(){
  const pdf=window.ClassPointerPdf,onTeach=!document.body.classList.contains('boards-on')&&!document.body.classList.contains('screens-on')&&(!window.ClassPointerBoards?.workspace||['teach',undefined,null].includes(window.ClassPointerBoards.workspace()));
  modeSwitch.hidden=!onTeach;tilesBtn.hidden=!onTeach||!window.ClassPointerBoards?.pickWords;
  const editor=document.getElementById('fttWsEditor'),sheet=!!editor&&editor.getBoundingClientRect().width>0;
  const mode=sheet?'worksheet':pdf?.isBoardOpen?.()?'board':pdf?.isDocOpen?.()?'pdf':'';
  for(const [id,b] of modeButtons){b.setAttribute('aria-pressed',String(id===mode));b.classList.toggle('cp-mode-on',id===mode)}
  const started=!!$('openWhiteboard')&&!$('openWhiteboard').disabled;for(const b of [...modeButtons.values(),tilesBtn])b.disabled=!started;
  try{syncShareBar()}catch{}
 }
 setInterval(syncModeSwitch,400);document.addEventListener('class-pointer-workspace',()=>setTimeout(syncModeSwitch,50));document.addEventListener('classpointer:board-share',syncModeSwitch);
 tabsRow.append(el('span','cp-tabs-spacer'));
 const liveWrap=el('div','cp-live-wrap');
 const live=el('span','cp-live-chip','Live');
 const tabControls=$('tabControls');
 // Presentation source controls stay in the hidden session controls; the side toolbar clicks them.
 /* The one red Stop button, above the lesson. In full screen this row is hidden; the drawing toolbar shows its own red Stop that clicks this one. */
 const stopBtn=iconButton('cp-stop-btn','stop','Stop presenting');stopBtn.id='cpStopBtn';
 stopBtn.title='Stop what students are watching (PDF, whiteboard, webpage or shared screen)';
 const fullBtn=$('fullScreenLesson');
 if(fullBtn){fullBtn.replaceChildren(icon('full'));fullBtn.setAttribute('aria-label','Full screen');fullBtn.title='Full screen';fullBtn.classList.add('cp-icon-btn')}
 liveWrap.append(live);
 if(tabControls)liveWrap.append(tabControls);
 liveWrap.append(stopBtn);
 if(fullBtn)liveWrap.append(fullBtn);
 tabsRow.append(liveWrap);
 /* Always visible while any student is sharing a screen or whiteboard: one big red button stops them all. */
 const stopStudentsBtn=iconButton('cp-stop-btn cp-stop-students-btn','stop','Stop students sharing');stopStudentsBtn.id='cpStopStudentsBtn';
 stopStudentsBtn.textContent='';stopStudentsBtn.append(icon('stop'),el('span',null,'Stop students sharing'));
 stopStudentsBtn.title='Stop every student’s screen or whiteboard share at once (use the ✕ on a boy’s tile to stop just him)';
 stopStudentsBtn.hidden=true;
 stopStudentsBtn.addEventListener('click',()=>{window.ClassPointerBoards?.stopAllStudentShares?.();setTimeout(syncStudentShares,300)});
 tabsRow.append(stopStudentsBtn);
 function syncStudentShares(){stopStudentsBtn.hidden=!(window.ClassPointerBoards?.anyStudentSharing?.())}
 setInterval(syncStudentShares,600);
 document.addEventListener('class-pointer-workspace',()=>setTimeout(syncStudentShares,50));
 controls.hidden=true;controls.classList.add('teacher-dashboard-source');
 const emptyActions=document.querySelector('.lesson-actions');if(emptyActions&&!emptyActions.children.length)emptyActions.hidden=true;

 /* ---------- What is live right now ---------- */
 const stage=$('stage'),stopScreen=$('stopScreen');
 const LABELS={shareScreen:'Shared screen',openWhiteboard:'Whiteboard',openPdf:'PDF',openWebpage:'Webpage',openBrowserTab:'Still picture',pointerPdfLibrary:'PDF',openInteractive:'Interactive'};
 let lastDoc='PDF';
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('button');if(!b)return;
  const id=b.id||b.dataset.source;
  if(id&&id!=='shareScreen'&&LABELS[id])lastDoc=LABELS[id];
 },true);
 document.addEventListener('pointer-file-opened',e=>{if(e.detail?.kind==='pdf')lastDoc='PDF'});
 function sharingScreen(){return !!stopScreen&&!stopScreen.disabled}
 // Interactive (interactive-mode.js): the teacher's live HTML activity.
 function interactiveOn(){return !!window.ClassPointerInteractive?.active?.()}
 function interactiveShared(){const I=window.ClassPointerInteractive;return !!I?.active?.()&&(typeof I.isShared!=='function'||I.isShared())}
 // Interactive opened, closed, shared or stopped sharing: the joined line and the Live label follow at once.
 document.addEventListener('classpointer:interactive',()=>setTimeout(()=>{try{syncLive();syncJoined()}catch{}},0));
 function docOpen(){return !!stage&&stage.classList.contains('pdf-open')}
 function boardOpen(){return docOpen()&&!!window.ClassPointerPdf?.isBoardOpen?.()}
 function boardShared(){return docOpen()&&!!window.ClassPointerPdf?.isBoardShared?.()}
 let closingBoard=false;
 /* Close whiteboard: save it to My files first (the automatic save), then close it. If it could not be saved, ask before losing it. */
 async function closeBoard(){
  if(closingBoard)return;closingBoard=true;
  try{
   const pdf=window.ClassPointerPdf;
   const used=(pdf?.boardPictureCount?.()||0)>0||(window.ClassPointerBridge?.highlights?.()||[]).length>0||(pdf?.pagesInfo?.()?.count||1)>1;
   if(used&&window.FTTSavedWork?.auto?.flush){const kept=await window.FTTSavedWork.auto.flush().catch(()=>null);if(!kept?.ok&&!confirm('This whiteboard could not be saved to My files. If you close it, what is on this board will be lost. Close it anyway?'))return}
   pdf?.close?.();
  }finally{closingBoard=false}
 }
 stopBtn.addEventListener('click',()=>{
  if(interactiveOn()){window.ClassPointerInteractive.stop();return}
  if(boardOpen()){void closeBoard();return}
  if(docOpen())window.ClassPointerPdf?.close?.();
  if(sharingScreen())stopScreen.click();
 });

 /* ---------- "What are you teaching from?" picker inside the empty stage ---------- */
 const pickerCard=el('div','cp-source-picker');pickerCard.id='cpSourcePicker';pickerCard.dataset.stageUi='true';
 pickerCard.append(el('h2',null,'What are you teaching from?'));
 const grid=el('div','cp-source-grid');
 const tiles=[
  ['shareScreen','screen','#2563EB','Share my screen','A tab, window or full screen'],
  ['openWhiteboard','board','#C2410C','Whiteboard','A blank page to write on'],
  ['openPdf','pdf','#15803D','PDF','Open one from your computer. It is saved in My files too'],
  ['openWebpage','web','#7C3AED','Webpage','Paste a link or open an HTML file'],
  ['pointerWorksheet','worksheet','#B45309','Fill-in worksheet','Answer boxes on a PDF, sent to every boy'],
  ['openInteractive','interactive','#BE185D','Interactive','An HTML activity. Give one boy a turn to tap'],
  ['pointerPdfLibrary','files','#0E7490','My files','Your whiteboards, PDFs, worksheets and activities']
 ];
 const tileButtons=[];
 for(const [id,ic,color,name,desc] of tiles){
  const original=$(id);if(!original)continue;
  const b=el('button','cp-source-tile');b.type='button';b.dataset.source=id;
  const i=el('span','cp-source-icon');i.append(icon(ic,32,color));
  b.append(i,el('span','cp-source-name',name),el('span','cp-source-desc',desc));
  // The PDF card chooses a PDF from the computer, opens it and keeps it in My files (pdf-library.js). The My files card
  // opens the explorer. Everything else works as before.
  b.addEventListener('click',()=>{if(id==='openPdf'&&window.PointerPdfLibrary?.chooseAndOpen){window.PointerPdfLibrary.chooseAndOpen();return}if(!original.disabled)original.click()});
  grid.append(b);tileButtons.push([b,original]);
 }
 pickerCard.append(grid);
 /* Recent: the teacher's last 6 files (whiteboards, PDFs, worksheets) as pictures. One click opens it for teaching. Opening
    never sends a file to students; only Send to class in My files does. */
 const recentBox=el('div','cp-recent');recentBox.hidden=true;recentBox.setAttribute('aria-label','Recent files');
 const recentRow=el('div','cp-recent-row');
 recentBox.append(el('h3','cp-recent-title','Recent'),recentRow);
 pickerCard.append(recentBox);
 let recentToken=0;
 async function refreshRecent(){
  const files=window.FTTTeacherFiles;if(!files||pickerCard.hidden)return;
  const token=++recentToken,list=await files.recent(6);
  if(token!==recentToken||!list)return;
  recentRow.replaceChildren();
  for(const item of list){
   const card=el('button','cp-recent-card');card.type='button';card.dataset.key=item.key;card.title=item.name;card.setAttribute('aria-label','Open '+item.name);
   const cap=el('span','cp-recent-name',item.name);
   card.append(files.thumb(item),cap);
   card.addEventListener('click',()=>{card.disabled=true;Promise.resolve(files.openItem(item)).finally(()=>{card.disabled=false})});
   recentRow.append(card);
  }
  recentBox.hidden=!list.length;
 }
 new MutationObserver(()=>{if(!pickerCard.hidden)void refreshRecent()}).observe(pickerCard,{attributes:true,attributeFilter:['hidden']});
 document.addEventListener('pointer-files-changed',()=>void refreshRecent());
 window.addEventListener('ftt-myfiles-changed',()=>void refreshRecent());
 setTimeout(()=>void refreshRecent(),1500);
 /* Resume presenting: shown on My screen after opening Student screens set the teacher's presentation aside. */
 let heldPresentation=null;
 const resumeBtn=el('button','cp-resume-btn','');resumeBtn.type='button';resumeBtn.hidden=true;resumeBtn.id='cpResumePresenting';
 resumeBtn.style.cssText='display:block;margin:0 auto 18px;padding:16px 26px;border:0;border-radius:14px;background:#1d4ed8;color:#fff;font:800 20px system-ui,sans-serif;cursor:pointer';
 pickerCard.prepend(resumeBtn);
 function showResume(){resumeBtn.hidden=!heldPresentation;if(heldPresentation)resumeBtn.textContent='▶ Resume presenting: '+heldPresentation.label}
 async function setPresentationAside(){
  if(heldPresentation)return;
  if(docOpen()){const label=lastDoc;if(await window.ClassPointerPdf?.suspend?.())heldPresentation={label}}
  else if(sharingScreen()){stopScreen.click();heldPresentation={label:'Shared screen',screen:true}}
  showResume();
 }
 // Another tool needs the whiteboard that was set aside (words from a sefer): it comes back private, and this resolves only
 // when every page is back, so nothing that is added next can be overwritten.
 window.ClassPointerPresentation={async bringBack(){
  if(!window.ClassPointerPdf?.hasHeld?.())return true;
  const ok=await window.ClassPointerPdf.resumeHeld({share:false});
  if(!window.ClassPointerPdf.hasHeld?.()){heldPresentation=null}showResume();
  return ok!==false;
 }};
 resumeBtn.addEventListener('click',async()=>{
  const h=heldPresentation;heldPresentation=null;showResume();
  if(!h)return;
  if(h.screen){$('shareScreen')?.click();return}   // the browser asks again which screen to share
  await window.ClassPointerPdf?.resumeHeld?.();
 });
 // Student screens / Student whiteboards: the teacher's presentation stops, so students can share and their tiles go live.
 function onWorkspaceChange(){setTimeout(()=>{
  const w=window.ClassPointerBoards?.workspace?.();
  if(w==='screens'||w==='boards')void setPresentationAside();else showResume();
 },0)}
 // The tab event names the tab itself (screens / whiteboards / teach), so a slow browser cannot make this miss it.
 document.addEventListener('class-pointer-workspace',event=>{
  if(event.detail==='screens'||event.detail==='whiteboards')setTimeout(()=>{void setPresentationAside()},0);
  else if(event.detail==='teach')setTimeout(showResume,0);
 });
 document.addEventListener('classpointer:sharing-state',onWorkspaceChange);
 // The still picture of a tab or window is not a start-screen choice any more: it is in Switch presentation, right under Share my screen.
 const sourceNote=el('p','cp-source-note','Students who are signed in join by themselves. You can switch anytime. ');
 // 📘 How to make an Interactive: opens the guide with the note for ChatGPT (interactive-mode.js).
 const iaGuide=el('button','cp-ia-guide','📘 How to make an Interactive');iaGuide.type='button';iaGuide.id='cpIaGuideBtn';
 iaGuide.addEventListener('click',()=>{window.ClassPointerInteractive?.guide?.()});
 sourceNote.append(iaGuide);pickerCard.append(sourceNote);
 stage?.append(pickerCard);
 for(const [b,original] of tileButtons){
  const sync=()=>{b.disabled=original.disabled};
  new MutationObserver(sync).observe(original,{attributes:true,attributeFilter:['disabled']});sync();
 }

 /* ---------- Reminder: whiteboard still on while nobody is using it ---------- */
 const IDLE_MS=5*60*1000,AWAY_MS=30*1000;
 const reminder=el('div','cp-board-reminder');reminder.hidden=true;reminder.setAttribute('role','alert');
 const reminderStop=el('button','cp-reminder-stop','Stop sharing'),reminderKeep=el('button','cp-reminder-keep','Keep it on');
 const reminderText=el('span',null,'The whiteboard is still on for your students. Stop sharing it when you are done.');
 reminderStop.type='button';reminderKeep.type='button';
 reminder.append(reminderText,reminderStop,reminderKeep);
 document.body.append(reminder);
 const baseTitle=document.title;
 let boardLive=false,screenLive=false,idleTimer=null,hiddenAt=0;
 /* A shared SCREEN is left on by accident the same way: the teacher walks away or goes to another window. Same 5 minutes
    without any pointer or keyboard use of this page. The same moment tells the students (lesson.shareMayBeLeftOn) so they
    can shrink or close the share; it is cleared when the teacher keeps sharing, stops, or pushes something new. */
 function tellStudents(flag){try{void window.ClassPointerDashboard?.setShareMayBeLeftOn?.(flag)?.catch?.(()=>{})}catch{}}
 function showReminder(){
  if(!boardLive&&!screenLive)return;
  if(screenLive){reminderText.textContent='You\u2019re still sharing. Stop?';reminderStop.textContent='Stop sharing';reminderKeep.textContent='Keep sharing';tellStudents(true)}
  else{reminderText.textContent='The whiteboard is still on for your students. Stop sharing it when you are done.';reminderStop.textContent='Stop sharing';reminderKeep.textContent='Keep sharing'}
  reminder.hidden=false;
 }
 function resetIdle(){clearTimeout(idleTimer);idleTimer=(boardLive||screenLive)?setTimeout(showReminder,IDLE_MS):null}
 function syncReminder(live,screen){
  const wasScreen=screenLive;
  boardLive=live&&screen!==true;screenLive=live&&screen===true;
  if(wasScreen&&!screenLive)tellStudents(false);
  if(!live){reminder.hidden=true;clearTimeout(idleTimer);idleTimer=null;document.title=baseTitle;return}
  if(!idleTimer)resetIdle();
 }
 reminderStop.addEventListener('click',()=>{reminder.hidden=true;if(screenLive)tellStudents(false);if(boardShared()){window.ClassPointerPdf.shareBoard(false);return}stopBtn.click()});
 reminderKeep.addEventListener('click',()=>{reminder.hidden=true;if(screenLive)tellStudents(false);resetIdle()});
 for(const type of ['pointerdown','pointermove','keydown','wheel'])stage?.addEventListener(type,()=>{if(boardLive&&reminder.hidden)resetIdle()},{passive:true});
 // While a screen is shared the teacher works in that window, so any use of this page counts (not only the lesson area).
 for(const type of ['pointerdown','keydown','wheel','focus'])window.addEventListener(type,()=>{if(screenLive&&reminder.hidden)resetIdle()},{passive:true,capture:true});
 document.addEventListener('visibilitychange',()=>{
  if(screenLive){if(!document.hidden&&reminder.hidden)resetIdle();return}
  if(!boardLive)return;
  if(document.hidden){hiddenAt=Date.now();document.title='⚠ Whiteboard still on – '+baseTitle}
  else{document.title=baseTitle;if(hiddenAt&&Date.now()-hiddenAt>=AWAY_MS)showReminder();hiddenAt=0}
 });

 /* ---------- Whiteboard sharing: a new board is private; this bar shows it to the class or stops showing it ---------- */
 // No banner over the lesson: a small tag in the top bar (next to the mode switch) says Private or Live. The bottom-right
 // button of the lesson bar (classroom-annotate.js, quick-stop) is the control: green Show to students, red Stop sharing.
 // This tag is ALSO a button that does the same as the lesson bar's Show to students / Stop sharing. It lives in the top bar (which wraps
 // at any window width), so the control to share the whiteboard is visible at every window size, not only in full screen.
 const shareBar=el('button','cp-board-tag');shareBar.type='button';shareBar.id='cpBoardShare';shareBar.hidden=true;
 shareBar.addEventListener('click',()=>{try{window.ClassPointerPdf?.shareBoard?.(!boardShared())}catch{}});
 modeSwitch.after(shareBar);
 function syncShareBar(){
  const open=docOpen(),shared=boardShared();
  shareBar.hidden=!open||modeSwitch.hidden;if(shareBar.hidden)return;
  shareBar.classList.toggle('cp-board-private',!shared);shareBar.classList.toggle('cp-board-live',shared);
  shareBar.textContent=shared?'🟢 Live · Stop sharing':'🔒 Private · Show to students';
  shareBar.setAttribute('aria-pressed',String(shared));
  shareBar.title=shared?'Students can see this. Press to stop showing it to them (the board stays open for you).':'Only you can see this. Press to show it to the whole class.';
 }
 document.addEventListener('class-pointer-workspace',()=>setTimeout(syncShareBar,50));
 document.addEventListener('classpointer:board-share',()=>{syncShareBar();syncLive()});
 let wasLive=false;
 function syncLive(){
  const isLive=docOpen()||sharingScreen()||interactiveOn();
  // Leaving the whiteboard (or a PDF, webpage or screen share): the old "Whiteboard open for everyone…" line must go.
  if(wasLive&&!isLive){const line=$('connectionStatus');if(line)line.textContent='Nothing is shown to students right now. Pick what to teach from.'}
  const changed=wasLive!==isLive;wasLive=isLive;
  if(isLive&&heldPresentation){heldPresentation=null;window.ClassPointerPdf?.discardHeld?.();showResume()}
  if(changed){try{syncJoined()}catch{}}
  const boards=document.body.classList.contains('boards-on');
  document.body.classList.toggle('cp-is-live',isLive);
  pickerCard.hidden=isLive||boards||panel.hidden;
  liveWrap.hidden=!isLive;
  const isBoard=boardOpen(),isDoc=docOpen();
  const isIa=interactiveOn()&&!isDoc&&!sharingScreen();
  live.textContent=isIa?(interactiveShared()?'Live: Interactive':'Private interactive'):isDoc&&!boardShared()?'Private '+(isBoard?'whiteboard':lastDoc.toLowerCase()):'Live: '+(isDoc?(isBoard?'Whiteboard':lastDoc):'Shared screen');
  stopBtn.textContent='';stopBtn.append(icon('stop'),el('span',null,isIa?'Stop interactive':isBoard?'Close whiteboard':isDoc?'Close '+(lastDoc==='PDF'?'PDF':lastDoc.toLowerCase()):'Stop sharing my screen'));
  stopBtn.title=isIa?'Close the activity for everyone':isBoard?'Save this whiteboard to My files and close it. Students stop seeing it too.':isDoc?'Close this and stop showing it to students':'Stop sharing your screen with the students';
  syncShareBar();
  syncHint();
  syncReminder(isLive&&((boardShared())||(!docOpen()&&sharingScreen())),!docOpen()&&sharingScreen());
 }
 if(stage)new MutationObserver(syncLive).observe(stage,{attributes:true,attributeFilter:['class']});
 if(stopScreen)new MutationObserver(syncLive).observe(stopScreen,{attributes:true,attributeFilter:['disabled']});
 new MutationObserver(syncLive).observe(document.body,{attributes:true,attributeFilter:['class']});
 new MutationObserver(syncLive).observe(panel,{attributes:true,attributeFilter:['hidden']});
 syncLive();

 /* ---------- Full screen: the same Students panel opens over the lesson from the toolbar's Students button ---------- */
 const panelHome=document.createComment('students-panel-home');sidebar.before(panelHome);
 for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click','dblclick','wheel'])sidebar.addEventListener(type,e=>{if(sidebar.classList.contains('cp-drawer-overlay'))e.stopPropagation()});
 sidebar.addEventListener('pointerenter',()=>{if(sidebar.classList.contains('cp-drawer-overlay'))stage?.dispatchEvent(new PointerEvent('pointerleave'))});
 let wasExpanded=false;
 function isExpanded(){return !!stage&&(stage.classList.contains('lesson-fullscreen')||document.fullscreenElement===stage)}
 function setOverlay(open){
  sidebar.classList.toggle('cp-overlay-open',open);
  if(open)queueRender();
 }
 function syncExpanded(){
  const expanded=isExpanded();
  if(expanded===wasExpanded)return;
  wasExpanded=expanded;
  if(expanded){stage.append(sidebar);sidebar.classList.add('cp-drawer-overlay');sidebar.dataset.stageUi='true';setOverlay(false)}
  else{setOverlay(false);sidebar.classList.remove('cp-drawer-overlay');delete sidebar.dataset.stageUi;for(const prop of ['left','right','top','bottom','width','height'])sidebar.style.removeProperty(prop);panelHome.after(sidebar)}
 }
 if(stage)new MutationObserver(syncExpanded).observe(stage,{attributes:true,attributeFilter:['class']});
 document.addEventListener('fullscreenchange',syncExpanded);
 /* The drawing toolbar's Students button (classroom-annotate.js) opens the same panel: the drawer beside the
    lesson, or the panel over the lesson in full screen. */
 const studentsOpen=()=>isExpanded()?sidebar.classList.contains('cp-overlay-open'):!document.body.classList.contains('cp-drawer-closed');
 window.ClassPointerStudentsPanel={
  toggle(){dismissHint();if(isExpanded())setOverlay(!studentsOpen());else setDrawer(!studentsOpen())},
  isOpen:studentsOpen,
  waiting:()=>(R()?.list()||[]).filter(m=>!m.admitted).length
 };
 closeDrawer.addEventListener('click',e=>{if(sidebar.classList.contains('cp-drawer-overlay')){e.stopImmediatePropagation();setOverlay(false)}},true);

 // Drag the full-screen Students panel by its header without altering any student permissions.
 let drawerDrag=null;
 drawerHead.addEventListener('pointerdown',event=>{
  if(!isExpanded()||!sidebar.classList.contains('cp-overlay-open')||event.button!==0||event.target.closest('button,select,input'))return;
  const bounds=stage.getBoundingClientRect(),pane=sidebar.getBoundingClientRect();
  drawerDrag={id:event.pointerId,dx:event.clientX-pane.left,dy:event.clientY-pane.top,bounds};
  drawerHead.setPointerCapture?.(event.pointerId);event.preventDefault();
 });
 drawerHead.addEventListener('pointermove',event=>{
  if(!drawerDrag||drawerDrag.id!==event.pointerId)return;
  const b=stage.getBoundingClientRect(),w=sidebar.offsetWidth,h=sidebar.offsetHeight;
  const left=Math.max(0,Math.min(b.width-w,event.clientX-b.left-drawerDrag.dx));
  const top=Math.max(0,Math.min(b.height-h,event.clientY-b.top-drawerDrag.dy));
  sidebar.style.setProperty('left',left+'px','important');
  sidebar.style.setProperty('top',top+'px','important');
  sidebar.style.setProperty('right','auto','important');
  sidebar.style.setProperty('bottom','auto','important');
 });
 for(const type of ['pointerup','pointercancel'])drawerHead.addEventListener(type,()=>{drawerDrag=null});

 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&sidebar.classList.contains('cp-overlay-open'))setOverlay(false)});

 // Click anywhere outside the Students panel (or press Escape) to close it. The two Students buttons open and close it themselves.
 document.addEventListener('pointerdown',e=>{
  const path=e.composedPath();
  if(path.includes(sidebar)||path.includes(studentsBtn)||path.some(node=>node?.dataset?.action==='students'))return;
  if(!document.body.classList.contains('cp-drawer-closed'))setDrawer(false);
  if(sidebar.classList.contains('cp-overlay-open'))setOverlay(false);
 },true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.body.classList.contains('cp-drawer-closed'))setDrawer(false)});

 // Gallery: an obvious way back from one student's enlarged screen or board (sharing continues).
 for(const b of document.querySelectorAll('#boardsView .boards-bar button'))if(b.textContent.trim()==='◀ All students'){b.textContent='◀ Back to gallery';b.title='Back to all students (sharing continues)'}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
