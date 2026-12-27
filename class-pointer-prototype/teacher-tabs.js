'use strict';
/* Two teacher tabs at once. Before this, opening Class Pointer for the same class in a second tab started a SECOND lesson, which
   took over the first one (the first tab ended and the boys moved). Now only ONE tab owns the lesson (the boys' connection, the
   screen sharing, the lesson record). Any further tab for the same class on the same computer becomes a "companion": it does not
   start a lesson, it talks to the owner tab over a same-computer BroadcastChannel and shows Student Screens (and the boys' list):
   - the owner tells it who is connected (roster) and passes on each boy's Live Screens data;
   - what the companion sends to a boy (Live Screens on/off, Student Screens mode, pause) goes through the owner, which only
     passes on a short list of message types;
   - a poll sent from the companion reaches the boys, and their answers come back to it (22 Dec 2026: it used to reach nobody);
   - the few class-record changes Student Screens makes (allow/deny sharing) are done by the owner.
   Nothing leaves this computer and nothing is stored. A boy's own video screen share still shows only in the owner tab. */
(function(){
  if(window.ClassPointerTeacherTabs)return;
  const params=new URL(location.href).searchParams;
  const classId=params.get('class')||'',ws=(window.B3_APP_CONTEXT&&window.B3_APP_CONTEXT.workspaceId)||'';
  const NAME='cp-teacher-tabs:'+ws+':'+classId;
  const tab='t'+Math.random().toString(36).slice(2,10);
  const HB_MS=3000,GONE_MS=15000,WANT_FRESH_MS=12000,PROBE_MS=700;
  // What a companion may make the owner send to a boy, and which dashboard calls it may make the owner do.
  const SEND_OK=type=>typeof type==='string'&&(type==='mirror-ctl'||type==='share-ask'||type==='share-stop'||type==='board-share-stop'||type==='poll-state'||/^board-[a-z-]{1,30}$/.test(type));
  const DASH_OK=['setStudentScreenSharing','requestScreenSharing','requestStudentDestination','setShareMayBeLeftOn','updateActivityPermissions'];
  const RELAY_UP=type=>typeof type==='string'&&(type==='poll-vote'||/^mirror-(data|ptr|menu)$/.test(type)||/^board-[a-z-]{1,30}$/.test(type));
  let pollTab='';               // owner side: the tab whose poll the boys have
  let chan=null,companion=false,leftIt=false,hb=0,rosterTimer=0,owner='',rosterKey='';
  const companions=new Map(); // owner side: companion tab -> last heartbeat
  const levels=new Map();     // owner side: boy id -> {level,at} asked for by a companion
  const fed=new Set();        // owner side: companion tab + boy -> it already has his whole picture
  const proxies=new Map();    // companion side: boy id -> stand-in for his connection
  const waiting=[];           // probe resolvers
  const B=()=>window.ClassPointerBridge;
  function post(m){try{if(chan)chan.postMessage({...m,from:tab})}catch{}}
  function open(){
    if(chan||typeof BroadcastChannel!=='function'||!classId)return !!chan;
    try{chan=new BroadcastChannel(NAME);chan.onmessage=event=>{const m=event.data;if(m&&typeof m==='object'&&m.from!==tab&&typeof m.t==='string')onMessage(m)}}catch{chan=null}
    return !!chan;
  }
  const isOwner=()=>{const b=B();return !companion&&!!b&&b.started()===true};

  // ---------- both sides ----------
  function onMessage(m){
    if(m.t==='probe'){if(isOwner())post({t:'owner',to:m.from});return}
    if(m.t==='owner'&&m.to===tab){owner=m.from;for(const r of waiting.splice(0))r(true);return}
    // Another tab of this teacher asked a new poll: the one here is over, or its next update would replace the new one on the boys' screens.
    if(m.t==='poll-here'){window.ClassPointerPoll?.otherTab?.();if(isOwner()){pollTab=m.from;try{window.B3UsageLog?.mark('po')}catch{}}return}
    if(isOwner())return onOwner(m);
    if(companion)return onCompanion(m);
  }

  // ---------- owner side ----------
  // A second tab that left or went quiet missed part of every boy's picture: when it is back it gets whole pictures again.
  function dropCompanion(k){companions.delete(k);for(const f of fed)if(f.startsWith(k+'|'))fed.delete(f)}
  function onOwner(m){
    const b=B();
    // Each heartbeat is answered with the boys' list, so the second tab also knows which of his tabs each boy is looking at and who has gone quiet.
    if(m.t==='attach'||m.t==='hb'){companions.set(m.from,Date.now());pushRoster(true);return}
    if(m.t==='detach'){dropCompanion(m.from);if(!companions.size)levels.clear();return}
    // The tab with the poll is heard also when it went quiet or is just closing (its last word is "poll ended").
    if(!companions.has(m.from)&&!(m.from===pollTab&&m.t==='send'&&m.msg?.type==='poll-state'))return;
    if(m.t==='send'&&m.msg&&typeof m.msg==='object'&&SEND_OK(m.msg.type)){
      const entry=find(m.id);if(!entry||!entry.admitted||!entry.connection)return;
      // This tab has the boys' own whiteboards open: a tab that only watches (Student Screens opened or closed there) never takes them away.
      if(m.msg.type==='board-mode'&&(m.msg.on!==true||m.msg.mode==='screens')&&window.ClassPointerBoards?.workspace?.()==='boards')return;
      if(m.msg.type==='mirror-ctl'){
        // A boy who is already streaming (to this tab, or to another one) sends only changes. A second tab that starts watching him needs a
        // whole picture first, or its tile stays on "Connecting to their page…": off and on again makes his page send one.
        const k=m.from+'|'+entry.id,start=['light','full'].includes(m.msg.level);
        if(start&&!fed.has(k)&&(companionWant(entry.id)||entry.mirrorLevel&&entry.mirrorLevel!=='off'))b.send(entry.connection,{type:'mirror-ctl',level:'off'});
        if(start)fed.add(k);else fed.delete(k);
      }
      if(m.msg.type==='mirror-ctl')levels.set(entry.id,{level:['light','full'].includes(m.msg.level)?m.msg.level:'off',slow:m.msg.slow===true,at:Date.now()});
      // This tab (or the principal) is showing his small tile right now: he is not slowed down because of the other tab.
      if(m.msg.type==='mirror-ctl'&&m.msg.slow===true&&(entry.mirrorLevel==='light'&&!entry.mirrorSlow||window.ClassPointerWatchers?.viewing?.())){b.send(entry.connection,{type:'mirror-ctl',level:m.msg.level});return}
      b.send(entry.connection,m.msg);return;
    }
    if(m.t==='dash'&&DASH_OK.includes(m.fn)&&Array.isArray(m.args)){
      const d=window.ClassPointerDashboard;
      try{const r=d&&typeof d[m.fn]==='function'?d[m.fn](...m.args):null;if(r&&typeof r.catch==='function')r.catch(()=>{})}catch{}
    }
  }
  function find(id){
    const b=B();if(!b)return null;
    return (b.presence&&b.presence().get(id))||b.members().get(id)||null;
  }
  function snapshot(){
    const b=B(),out=[];if(!b)return out;
    const add=(m,presence)=>{if(m&&m.admitted&&m.connection&&m.connection.open)out.push({id:m.id,studentId:m.studentId||'',name:String(m.name||'').slice(0,60),activity:String(m.activity||'').slice(0,40),presence,connectedAt:m.connectedAt||0,rtt:m.rtt||0,weak:m.weak===true,lastPing:m.lastPing||0,lookAt:m.lookAt||0,lookedAt:m.lookedAt||0,lookExact:m.lookExact===true,tabVisible:m.tabVisible,leavingAt:m.leavingAt||0,recOff:m.recOff||0,mirrorIn:m.mirrorIn?{n:m.mirrorIn.n,got:m.mirrorIn.got,since:m.mirrorIn.since,at:m.mirrorIn.at}:null})};
    for(const m of b.members().values())add(m,false);
    if(b.presence)for(const m of b.presence().values())add(m,true);
    return out.slice(0,200);
  }
  const watched=()=>window.ClassPointerWatchers?.viewing?.()===true;   // the principal is viewing (teacher-watch.js): both tabs show the tag
  function pushRoster(now){
    if(!companions.size)return;
    if(now){clearTimeout(rosterTimer);rosterTimer=0;post({t:'roster',list:snapshot(),watched:watched()});return}
    if(rosterTimer)return;
    rosterTimer=setTimeout(()=>{rosterTimer=0;if(companions.size)post({t:'roster',list:snapshot(),watched:watched()})},150);
  }
  // A boy's Live Screens data and whiteboard messages, passed on to the companions. Untouched.
  function fromStudent(member,message){
    if(!member||!message||!RELAY_UP(message.type)||!companions.size&&!(pollTab&&message.type==='poll-vote'))return;
    post({t:'from',id:member.id,msg:message});
  }
  // What the companion has asked for a boy, if it asked recently: the owner's own Live Screens ask must not switch it off.
  function companionWant(id){
    const x=levels.get(id);
    const own=x&&x.level!=='off'&&Date.now()-x.at<WANT_FRESH_MS?x.level:'';
    // A principal who is watching needs this boy's page too (teacher-watch.js).
    return own==='full'?own:window.ClassPointerWatchers?.want?.(id)||own;
  }
  // The companion shows another boy large, so it needs this one only every few seconds.
  const companionSlow=id=>levels.get(id)?.slow===true;
  // A poll starts in this tab: any other tab of this class drops its own.
  function pollStarted(){pollTab='';post({t:'poll-here'})}
  // Said to every tab, also one that has gone quiet: a tab in the background was no longer counted, so nobody told it that the lesson had ended
  // and it went on showing the old boys (23 Dec 2026, B3 ET).
  function ownerEnded(){if(isOwner()||companions.size)post({t:'owner-gone'});companions.clear();levels.clear()}
  if(typeof setInterval==='function')setInterval(()=>{
    const now=Date.now();
    for(const [k,at] of companions)if(now-at>GONE_MS)dropCompanion(k);
    if(!companions.size&&levels.size)levels.clear();
  },HB_MS);

  // ---------- companion side ----------
  // This tab takes the lesson (teach-here.js): it is no Student Screens window any more, and the copies of the other tab's boys go.
  function stopCompanion(){
    if(!companion)return;
    post({t:'detach'});clearInterval(hb);hb=0;applyRoster([]);goneAt=0;clearTiles(false);companion=false;
  }
  function proxyFor(row){
    let p=proxies.get(row.id);
    if(!p){
      const id=row.id;
      p={id,admitted:true,proxy:true,connection:{open:true,peer:id,close(){},send(msg){if(msg&&SEND_OK(msg.type))post({t:'send',id,msg})}}};
      proxies.set(id,p);
    }
    Object.assign(p,{studentId:row.studentId,name:row.name,activity:row.activity,presence:row.presence===true,connectedAt:row.connectedAt,rtt:row.rtt,weak:row.weak,lastPing:row.lastPing||0,lookAt:row.lookAt||0,lookedAt:row.lookedAt||0,lookExact:row.lookExact===true,tabVisible:row.tabVisible,leavingAt:row.leavingAt||0,recOff:row.recOff||0,mirrorIn:row.mirrorIn||null});
    return p;
  }
  function applyRoster(list){
    const b=B();if(!b||!b.presence)return;
    const map=b.presence(),seen=new Set();
    const key=JSON.stringify((Array.isArray(list)?list:[]).map(r=>r&&[r.id,r.name,r.activity,r.weak]));
    for(const row of Array.isArray(list)?list:[]){
      if(!row||typeof row.id!=='string')continue;
      seen.add(row.id);
      const known=proxies.has(row.id),p=proxyFor(row);
      // The list from the teaching tab decides who is here: a boy on it is always shown, also if this tab had lost him (17 Dec 2026).
      if(!known||map.get(p.id)!==p){map.set(p.id,p);try{window.ClassPointerBoards?.studentJoined(p)}catch{}}
    }
    for(const [id,p] of Array.from(proxies)){
      if(seen.has(id))continue;
      proxies.delete(id);map.delete(id);
      try{window.ClassPointerBoards?.studentLeft(p)}catch{}
    }
    // The list comes every few seconds: the boys' table is only drawn again when something in it changed.
    try{window.ClassPointerBoards?.looked?.()}catch{}
    if(key!==rosterKey){rosterKey=key;document.dispatchEvent(new CustomEvent('classpointer:roster'))}
  }
  function onCompanion(m){
    if(m.t==='roster'){heard();applyRoster(m.list);window.ClassPointerWatchers?.showTag(m.watched===true);return}
    if(m.t==='from'){
      const p=proxies.get(m.id);if(!p||!m.msg||typeof m.msg!=='object'||!RELAY_UP(m.msg.type))return;
      if(m.msg.type==='poll-vote')window.ClassPointerPoll?.fromStudent(p,m.msg);
      else if(/^mirror-/.test(m.msg.type))window.ClassPointerLiveMirror?.fromStudent(p,m.msg);
      else window.ClassPointerBoards?.fromStudent(p,m.msg);
      return;
    }
    if(m.t==='owner-gone')ownerGone();
  }
  // The teaching tab closed or was refreshed. This tab keeps asking (every heartbeat): as soon as a lesson for this class is open again in
  // any tab, it answers with the boys' list and the tiles come back by themselves. Nobody has to refresh this tab.
  function ownerGone(){
    if(!closed)goneAt=Date.now();
    lost=true;closed=true;
    applyRoster([]);
    const b=B();if(b)b.status('The tab that was teaching has closed. Press what you want to share here and the boys follow this tab. If you open the lesson again in another tab, this window reconnects by itself.');
  }
  // The tiles of a lesson that is gone are not kept: a short gap (the lesson tab is refreshed) shows them as "Reconnecting", after that they go
  // and the page says that no lesson is open. The next lesson fills it again by itself.
  const CLEAR_MS=12000;
  let goneAt=0,cleared=false;
  function clearTiles(on){if(cleared===on)return;cleared=on;try{window.ClassPointerBoards?.lessonGone?.(on)}catch{}}
  let lost=false,closed=false,heardAt=0;   // closed: the teaching tab said it was closing, and no lesson was heard since
  function heard(){
    heardAt=Date.now();goneAt=0;clearTiles(false);if(!lost)return;
    lost=false;closed=false;const b=B();if(b)b.status('Student Screens window: connected to your lesson again.');
  }
  function beat(){
    if(!companion||leftIt)return;
    if(!lost&&heardAt&&Date.now()-heardAt>GONE_MS&&!document.hidden){lost=true;applyRoster([]);clearTiles(true);const b=B();if(b)b.status('Your lesson tab is not answering. Reconnecting by itself…')}
    if(goneAt&&Date.now()-goneAt>CLEAR_MS)clearTiles(true);
    post({t:'hb'});
  }
  // Back on this tab (it was hidden, asleep, or the browser kept it aside): ask for the list now. A browser slows a hidden tab's timers to
  // once a minute, so its list can be a minute old.
  function back(event){
    if(!companion)return;
    if(event&&event.type==='visibilitychange'&&document.hidden)return;
    if(leftIt){if(!(event&&event.type==='pageshow'&&event.persisted))return;leftIt=false;clearInterval(hb);hb=setInterval(beat,HB_MS)}
    heardAt=Date.now();beat();
  }
  // Is another tab of this teacher already running the lesson for this class? Asked once, quickly.
  function probe(){
    if(!open())return Promise.resolve(false);
    return new Promise(resolve=>{
      const timer=setTimeout(()=>{const i=waiting.indexOf(done);if(i>=0)waiting.splice(i,1);resolve(false)},PROBE_MS);
      const done=v=>{clearTimeout(timer);resolve(v)};
      waiting.push(done);post({t:'probe'});
    });
  }
  function becomeCompanion(){
    if(companion||!open())return;
    companion=true;
    // The few class-record changes Student Screens makes are done by the owner tab (this tab has no lesson record of its own).
    const d=window.ClassPointerDashboard;
    if(d)for(const fn of DASH_OK)if(typeof d[fn]==='function')d[fn]=(...args)=>{post({t:'dash',fn,args});return Promise.resolve()};
    heardAt=Date.now();post({t:'attach'});
    hb=setInterval(beat,HB_MS);
    const b=B();if(b)b.status('Student Screens window: connected to your lesson in your other tab. Teach and share there; watch your students here.');
    document.dispatchEvent(new Event('classpointer:companion'));
  }
  function leave(){if(leftIt)return;leftIt=true;clearInterval(hb);hb=0;if(companion)post({t:'detach'})}
  window.addEventListener('pagehide',leave);
  for(const type of ['focus','online','pageshow'])window.addEventListener(type,back);
  for(const type of ['visibilitychange','resume'])document.addEventListener?.(type,back);
  window.ClassPointerTeacherTabs={probe,becomeCompanion,isCompanion:()=>companion,leave,pushRoster,fromStudent,pollStarted,companionWant,companionSlow,ownerEnded,channelName:NAME,
    stopCompanion,ownerClosed:()=>companion&&closed,state:()=>({companion,owner:isOwner(),companions:companions.size,proxies:proxies.size})};
  open();
})();
