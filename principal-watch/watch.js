'use strict';
/* Live classes: a principal watches the boys' sols.tools screens in a lesson a teacher is running now. WATCH ONLY.
   The school server says which classes he may watch (own school, own classes) and gives a short pass for one lesson; the teacher's lesson page
   checks the pass and passes the Live Screens stream on (class-pointer-prototype/teacher-watch.js). This page sends the teacher's page only:
   the pass, whether this tab is showing, and which boy is open large. It writes nothing to the database. */
(function(root){
  // ---------- pure helpers (also used by the tests) ----------
  // The same numbers as the boys' pages: not over 4 hours old, teacher seen in the last 3 minutes, not offline for 2.
  function isLive(row,key,now){
    return !!row&&row.roomId===key&&/^class-pointer-[a-f0-9-]{36}$/.test(key)&&Number.isFinite(row.createdAt)&&now-row.createdAt<14400000&&row.createdAt-now<60000
      &&!(Number.isFinite(row.teacherOfflineAt)&&now-row.teacherOfflineAt>=120000)&&!(Number.isFinite(row.lastSeenAt)&&now-row.lastSeenAt>=180000);
  }
  // The lesson the boys are in: the class's own teacher first, then the newest.
  function pickLesson(rows,now){
    return Object.entries(rows||{}).filter(([key,row])=>isLive(row,key,now)).map(([,row])=>row)
      .sort((a,b)=>(b.leadTeacher!==false)-(a.leadTeacher!==false)||b.createdAt-a.createdAt)[0]||null;
  }
  // The biggest tiles that still fit in the box, so nothing scrolls.
  function layout(count,width,height,gap=10,head=28){
    let best={cols:1,w:0,h:0};
    for(let cols=1;cols<=Math.max(1,count);cols++){
      const rows=Math.ceil(count/cols),w=Math.min((width-gap*(cols-1))/cols,((height-gap*(rows-1))/rows-head)*16/9);
      if(w>best.w)best={cols,w,h:w*9/16+head};
    }
    return {cols:best.cols,w:Math.max(120,Math.floor(best.w)),h:Math.max(96,Math.floor(best.h))};
  }
  if(typeof module==='object'&&module.exports){module.exports={isLive,pickLesson,layout};return}

  const $=id=>document.getElementById(id),LM=()=>root.ClassPointerLiveMirror,WS=root.B3_APP_CONTEXT&&root.B3_APP_CONTEXT.workspaceId||'b3-2026';
  const RETRY_MS=[2000,5000,10000,20000],ANSWER_MS=20000;
  let uid='',classes=[],offs=[],offset=0,selected='',focus='',boys=[];
  let peer=null,conn=null,room='',attempt=0,tries=0,retry=0,answer=0,pinger=0,refused='';
  const rows=new Map(),lessons=new Map(),tiles=new Map(),members=new Map();
  const now=()=>Date.now()+offset;
  const status=text=>{$('status').textContent=text};
  const decided=()=>{try{root.B3Loading?.release?.('decided')}catch{}};
  const nameOf=id=>(classes.find(c=>c.id===id)||{}).name||id;

  // ---------- which classes have a lesson now ----------
  function refreshLessons(){
    for(const c of classes){const l=pickLesson(rows.get(c.id),now());if(l)lessons.set(c.id,l);else lessons.delete(c.id)}
    renderClasses();
    const lesson=lessons.get(selected);
    if(selected&&!lesson){const ended=nameOf(selected);choose('');status('The lesson in '+ended+' has ended.');return}
    if(selected&&lesson.roomId!==room){refused='';connect()}   // the teacher started again: follow him to the new lesson
    else if(selected&&!conn&&!peer&&!retry&&!refused)connect();
  }
  function renderClasses(){
    const box=$('classes'),had=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.cls:'';
    box.replaceChildren();
    const on=classes.filter(c=>lessons.has(c.id));
    for(const c of on){
      const b=document.createElement('button');b.type='button';b.className='cls';b.dataset.cls=c.id;b.textContent='🟢 '+c.name;b.setAttribute('aria-pressed',String(c.id===selected));
      b.addEventListener('click',()=>choose(c.id===selected?'':c.id));box.append(b);if(had===c.id)b.focus();
    }
    const rest=classes.length-on.length,q=document.createElement('span');q.className='quiet';
    q.textContent=!classes.length?'':rest===0?'':on.length?rest+(rest===1?' other class has':' other classes have')+' no lesson right now.':(classes.length===1?'Your class has no lesson':'None of your '+classes.length+' classes has a lesson')+' right now. A class appears here by itself when its teacher starts.';
    box.append(q);
    if(!selected&&on.length&&!/has ended|no longer/.test($('status').textContent))status('Choose a class to see the students’ screens.');
    else if(!selected&&!on.length&&!/has ended|no longer/.test($('status').textContent))status('');
  }
  function choose(id){
    disconnect();selected=id;focus='';refused='';tries=0;setBoys([]);renderClasses();
    if(id)connect();else if(lessons.size)status('Choose a class to see the students’ screens.');
  }

  // ---------- the connection to the teacher's lesson page ----------
  function disconnect(){
    attempt++;clearTimeout(retry);clearTimeout(answer);clearInterval(pinger);retry=0;
    const c=conn,p=peer;conn=null;peer=null;room='';
    try{c?.close()}catch{}try{p?.destroy()}catch{}
  }
  function again(text){
    disconnect();status(text);
    retry=setTimeout(()=>{retry=0;refreshLessons()},RETRY_MS[Math.min(tries++,RETRY_MS.length-1)]);
  }
  async function connect(){
    disconnect();const mine=attempt,lesson=lessons.get(selected),classId=selected;if(!lesson)return;
    room=lesson.roomId;status('Connecting to '+nameOf(classId)+'…');
    try{
      await root.ClassPointerPeerReady;if(mine!==attempt)return;
      if(lesson.peerSide)root.ClassPointerPeerUseSide?.(lesson.peerSide);
      const p=peer=new Peer('class-pointer-watch-'+crypto.randomUUID(),root.ClassPointerPeerOptions?.());
      p.on('error',error=>{if(mine!==attempt)return;if(!lesson.peerSide)root.ClassPointerPeerFlip?.();console.info('[Live classes] connection error',error&&error.type);again('Could not reach the teacher’s page. Trying again…')});
      answer=setTimeout(()=>{if(mine===attempt)again('The teacher’s page has not answered. If this stays, the teacher’s page may need a refresh. Trying again…')},ANSWER_MS);
      p.on('open',async id=>{
        if(mine!==attempt||conn)return;
        let pass;
        try{pass=(await root.ClassPointerWatchAuth.post({action:'issue',classId,room:lesson.roomId,peerId:id})).token}
        catch(error){if(mine!==attempt)return;if(error.status===403){disconnect();refused=classId;room=lesson.roomId;status(error.message)}else again(error.message);return}
        if(mine!==attempt)return;
        const c=conn=p.connect(lesson.roomId,{reliable:true});
        c.on('open',()=>{if(mine===attempt)c.send({type:'watch-join',ticket:pass})});
        c.on('data',message=>{if(mine===attempt)onMessage(message)});
        const lost=()=>{if(mine===attempt)again('The connection was interrupted. Reconnecting…')};
        c.on('close',lost);c.on('error',lost);
      });
    }catch(error){if(mine===attempt)again('Could not connect. Trying again…')}
  }
  function tellView(){try{if(conn&&conn.open)conn.send({type:'watch-view',visible:!document.hidden,focus})}catch{}}
  let heard=0;
  function onMessage(message){
    if(!message||typeof message!=='object')return;heard=Date.now();
    if(message.type==='watch-ok'){
      clearTimeout(answer);tries=0;tellView();LM()?.preload?.();
      clearInterval(pinger);pinger=setInterval(()=>{
        if(Date.now()-heard>35000){again('The connection was interrupted. Reconnecting…');return}
        try{conn?.send({type:'ping'})}catch{}
      },10000);
      say();return;
    }
    if(message.type==='watch-roster'){setBoys(Array.isArray(message.list)?message.list.filter(b=>b&&typeof b.id==='string'&&typeof b.sid==='string').slice(0,120):[]);say();return}
    if(message.type==='watch-data'&&typeof message.id==='string'&&typeof message.sid==='string'&&message.m){const m=members.get(message.sid);if(m&&m.id===message.id)LM()?.fromStudent(m,message.m);return}
    if(message.type==='watch-ended'){
      if(message.reason==='removed'){const id=selected;classes=classes.filter(c=>c.id!==id);lessons.delete(id);choose('');status('You can no longer watch this class.')}
      else again('The lesson has ended.');
    }
  }
  function say(){
    if(!selected)return;
    const one=boys.find(b=>b.sid===focus);
    status(one?one.name+(one.activity?' · '+one.activity:''):boys.length?nameOf(selected)+': '+boys.length+(boys.length===1?' student':' students')+' connected. Click a screen to see it large.':nameOf(selected)+': the lesson is open, but no student is connected yet.');
  }

  // ---------- the screens ----------
  function setBoys(list){
    boys=list.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
    const keep=new Set(boys.map(b=>b.sid));
    for(const [sid,tile] of Array.from(tiles))if(!keep.has(sid)){const m=members.get(sid);if(m)LM()?.forget(m);members.delete(sid);tile.box.remove();tiles.delete(sid)}
    if(focus&&!keep.has(focus)){focus='';tellView()}
    for(const b of boys){
      let m=members.get(b.sid);if(!m||m.id!==b.id){m={id:b.id,studentId:b.sid,connection:{open:true}};members.set(b.sid,m)}
      let t=tiles.get(b.sid);
      if(!t){
        const box=document.createElement('button'),name=document.createElement('span'),view=document.createElement('span'),wait=document.createElement('span');
        box.type='button';box.className='tile';name.className='name';view.className='view';view.setAttribute('data-overlap-ok','the student’s mirrored page');wait.className='wait';wait.textContent='Connecting to his page…';
        view.append(wait);box.append(name,view);box.addEventListener('click',()=>open(focus===b.sid?'':b.sid));
        t={box,name,view,wait};tiles.set(b.sid,t);
      }
      const small=document.createElement('small');small.textContent=b.activity?' · '+b.activity:'';
      t.name.replaceChildren(document.createTextNode(b.name||'Student'),small);t.box.title=b.name||'';t.box.setAttribute('aria-label',(b.name||'Student')+'’s screen');
      $('grid').append(t.box);
      LM()?.attach(m,t.view,focus===b.sid);
    }
    arrange();
  }
  function open(sid){focus=sid;tellView();for(const [id,t] of tiles)LM()?.attach(members.get(id),t.view,id===sid);arrange();say()}
  function arrange(){
    const grid=$('grid');$('back').hidden=!focus;
    let n=0;for(const [sid,t] of tiles){t.box.hidden=!!focus&&sid!==focus;if(!t.box.hidden)n++}
    if(!n)return;
    const box=layout(n,grid.clientWidth,grid.clientHeight);
    grid.style.gridTemplateColumns='repeat('+box.cols+','+box.w+'px)';grid.style.gridAutoRows=box.h+'px';
  }
  document.addEventListener('classpointer:mirror-ready',()=>{for(const [sid,t] of tiles)t.wait.hidden=!!LM()?.ready(members.get(sid))});
  document.addEventListener('visibilitychange',tellView);
  root.addEventListener('resize',arrange);
  $('back').addEventListener('click',()=>open(''));
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&focus)open('')});
  root.addEventListener('pagehide',disconnect);

  // ---------- sign-in ----------
  function stopAll(){disconnect();for(const off of offs.splice(0))off();classes=[];rows.clear();lessons.clear();selected='';setBoys([]);renderClasses()}
  async function start(user,authorized,access){
    const next=user&&authorized&&access&&access.accountType==='principal'?user.uid:'';
    if(next&&next===uid)return;
    uid=next;stopAll();
    if(!next){status('This page is for principals. Sign in with your principal account.');decided();return}
    try{
      const list=(await root.ClassPointerWatchAuth.post({action:'list'})).classes;if(uid!==next)return;
      classes=list;const db=firebase.database(),info=db.ref('.info/serverTimeOffset'),onInfo=s=>{offset=Number(s.val())||0};
      info.on('value',onInfo);offs.push(()=>info.off('value',onInfo));
      if(!classes.length)status('No class in your school is assigned to you yet. Please ask the site owner.');
      else status('');
      for(const c of classes){
        const ref=db.ref('b3Games/workspaces/'+WS+'/classes/'+c.id+'/classPointerSessions'),on=s=>{rows.set(c.id,s.val());refreshLessons()};
        ref.on('value',on,()=>{rows.delete(c.id);refreshLessons()});offs.push(()=>ref.off('value',on));
      }
      const timer=setInterval(refreshLessons,15000);offs.push(()=>clearInterval(timer));
      if(classes.length)renderClasses();
    }catch(error){if(uid===next){uid='';status(error.message)}}
    decided();
  }
  root.B3SiteSettings.onAuthStateChanged(start);
})(typeof window==='object'?window:globalThis);
