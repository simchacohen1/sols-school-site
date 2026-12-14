'use strict';
/* "Class Pointer is closed for the boys" (teacher's Class Pointer page only).
   Every tool starts CLOSED for a class until the teacher opens it in 🔒 "What can the boys use?" (arcade-open-policy.js). While
   Class Pointer is closed the boys' pages do not follow the lesson, so they see nothing of the teacher's lesson, Interactive or
   Show to class even though he started it (owner, B3 ET, 14 Dec 2026: "Lock · All closed" and the boys saw nothing).
   So when the teacher's lesson is running, and again whenever he opens an Interactive or shows a boy to the class, this checks
   Class Pointer for the lesson's class. If it is closed he gets a real dialog: "Open Class Pointer" (open until the end of today,
   the same write as the 🔒 panel's Open, so it can be closed again there) or "Keep it closed". Nothing opens without his click.
   The rule (what counts as closed) is arcade-open-policy.js, the same one the boys' pages and the server use. */
(function(){
  if(window.ClassPointerOpenCheck)return;
  const params=new URL(location.href).searchParams;
  if(params.get('dashboard')!=='teacher')return;
  const ID=/^[A-Za-z0-9_-]{1,100}$/;
  const WHAT={lesson:'your lesson',interactive:'your Interactive',show:'the boy you are showing'};
  let asking=null,keptClosedFor='',lastLesson=false;

  const classId=()=>{const id=params.get('class')||'';return ID.test(id)?id:''};
  const workspace=()=>{const w=window.B3_APP_CONTEXT&&window.B3_APP_CONTEXT.workspaceId;return typeof w==='string'&&ID.test(w)?w:''};
  const classPath=(ws,cid)=>'multiplayerCenter/workspaces/'+ws+'/classes/'+cid;

  // Open, closed, or null when it cannot be told (not signed in, no class, a read failed): then nothing is shown.
  async function isOpen(){
    const P=window.B3ArcadeOpen,fb=window.firebase,cid=classId(),ws=workspace();
    if(!P||!fb||!fb.database||!cid||!ws||!fb.auth||!fb.auth().currentUser)return null;
    try{
      const db=fb.database(),base=classPath(ws,cid);
      const [locked,access,school]=await Promise.all([db.ref(base+'/gamesLocked').once('value'),db.ref(base+'/itemAccess').once('value'),
        db.ref('multiplayerCenter/workspaces/'+ws+'/schoolDefaults').once('value')]);
      return P.evaluate({gamesLocked:locked.val(),itemAccess:access.val()||{},school:school.val()||{}},'class-pointer',Date.now()).open===true;
    }catch(_){return null}
  }
  async function openIt(){
    const P=window.B3ArcadeOpen,db=window.firebase.database(),base=classPath(workspace(),classId()),w=P.openWrites(['class-pointer'],Date.now(),0),paths={};
    for(const k of Object.keys(w))paths[base+'/'+k]=w[k];
    await db.ref().update(paths);
  }
  const say=text=>{try{window.ClassPointerBridge?.status?.(text)}catch(_){}};

  function ask(what){
    return new Promise(resolve=>{
      const d=document.createElement('dialog');d.id='cpOpenCheck';d.className='cp-open-check';
      d.setAttribute('aria-labelledby','cpOpenCheckTitle');
      d.setAttribute('data-overlap-ok','a real dialog: the teacher must choose whether to open Class Pointer for the boys');
      d.style.cssText='border:0;border-radius:14px;padding:18px 20px;max-width:min(520px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.35);font:15px system-ui,sans-serif;color:#1f2937';
      const h=document.createElement('h2');h.id='cpOpenCheckTitle';h.textContent='🔒 Class Pointer is closed for the boys';h.style.cssText='margin:0 0 8px;font-size:20px';
      const p=document.createElement('p');p.style.cssText='margin:0 0 14px;line-height:1.4';
      p.textContent='The boys cannot see '+(WHAT[what]||'your lesson')+' while Class Pointer is closed in “What can the boys use?”. Open it for them now?';
      const row=document.createElement('div');row.style.cssText='display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end';
      const keep=document.createElement('button');keep.type='button';keep.id='cpOpenCheckKeep';keep.textContent='Keep it closed';
      keep.style.cssText='min-height:40px;padding:6px 16px;border-radius:999px;border:1px solid #94a3b8;background:#fff;font:700 15px system-ui,sans-serif;cursor:pointer';
      const go=document.createElement('button');go.type='button';go.id='cpOpenCheckOpen';go.textContent='Open Class Pointer for today';
      go.style.cssText='min-height:40px;padding:6px 18px;border-radius:999px;border:0;background:#15803d;color:#fff;font:800 15px system-ui,sans-serif;cursor:pointer';
      const note=document.createElement('p');note.setAttribute('role','status');note.style.cssText='margin:10px 0 0;color:#b91c1c;font-weight:700';note.hidden=true;
      row.append(keep,go);d.append(h,p,row,note);document.body.append(d);
      let done=false;
      const finish=v=>{if(done)return;done=true;try{d.close()}catch(_){}d.remove();resolve(v)};
      keep.addEventListener('click',()=>finish(false));
      d.addEventListener('cancel',e=>{e.preventDefault();finish(false)});
      go.addEventListener('click',async()=>{
        go.disabled=keep.disabled=true;go.textContent='Opening…';
        try{await openIt();finish(true)}catch(e){note.hidden=false;note.textContent='Could not open it: '+(e&&e.code==='PERMISSION_DENIED'?'only this class’s teachers can.':(e&&e.message||'try again'));go.disabled=keep.disabled=false;go.textContent='Try again'}
      });
      try{d.showModal()}catch(_){d.setAttribute('open','')}
      go.focus();
    });
  }

  // what: 'lesson' | 'interactive' | 'show'. Returns true when Class Pointer is (now) open for the boys, false when it stays closed,
  // null when it could not be told. "Keep it closed" is remembered for this lesson's start only: Interactive and Show ask again.
  async function check(what){
    if(asking)return asking;
    asking=(async()=>{
      const open=await isOpen();
      if(open!==false)return open;
      if(what==='lesson'&&keptClosedFor===classId())return false;
      const opened=await ask(what);
      if(opened)say('Class Pointer is open for the boys until the end of today (🔒 What can the boys use? can close it).');
      else{if(what==='lesson')keptClosedFor=classId();say('Class Pointer stays closed: the boys do not see the lesson.')}
      return opened;
    })().finally(()=>{asking=null});
    return asking;
  }
  // The lesson: checked once when it starts (and when the page opens on a running lesson).
  setInterval(()=>{
    const on=!!window.ClassPointerBridge?.started?.();
    if(on&&!lastLesson)void check('lesson');
    lastLesson=on;
  },2000);
  window.ClassPointerOpenCheck={check,isOpen};
})();
