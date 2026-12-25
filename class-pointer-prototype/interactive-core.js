'use strict';
/* Class Pointer "Interactive": the rules that need no browser (also used by tests/class-pointer-interactive.test.cjs).

   How it works, in one paragraph: the teacher opens an HTML activity. It runs ONLY on the teacher's computer, inside a frame
   sandboxed with "allow-scripts" and nothing else, so it has no address of its own (an opaque origin): it cannot read the
   teacher's sign-in, Firebase, storage, cookies or this page, cannot open windows or move the page, and its own security policy
   allows no network requests. A small helper inside the frame records how the page looks (rrweb, not video) and the teacher's
   page sends those changes to every boy in the lesson, who sees a still, script-free copy. The teacher can give control to ONE
   boy: only then are that boy's taps (a position, nothing else) passed into the teacher's copy, and everyone sees the result. */
(function(root){
  const MAX_HTML_BYTES=5*1024*1024,MAX_NAME=100,MAX_EVENTS=4000,TAP_GAP_MS=120,TAPS_PER_10S=40;
  // The frame may run its own scripts and load pictures, styles, fonts and script libraries over https, but it can never send
  // anything anywhere (no fetch / XHR / WebSocket, no forms, no frames inside it, no <base> to move its links).
  const CSP="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https: data: blob:; style-src 'unsafe-inline' https: data:; img-src https: data: blob:; font-src https: data:; media-src https: data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; manifest-src 'none'";
  // The only permission the teacher's frame gets. Never add allow-same-origin (that would give it this site's sign-in),
  // allow-top-navigation, allow-popups, allow-forms or allow-modals.
  const SANDBOX='allow-scripts';

  const cleanName=(value,max=MAX_NAME)=>String(value==null?'':value).replace(/[\u0000-\u001f\u007f<>]/g,'').replace(/\s+/g,' ').trim().slice(0,max);
  // "Lesson quiz.html" -> "Lesson quiz"
  const nameFromFile=fileName=>cleanName(String(fileName||'').replace(/\.(x?html?)$/i,''))||'Interactive';
  const isHtmlFile=file=>!!file&&(/^text\/html$|^application\/xhtml\+xml$/i.test(file.type||'')||/\.(x?html?)$/i.test(file.name||''));
  const byteLength=text=>typeof TextEncoder==='function'?new TextEncoder().encode(text).length:Buffer.byteLength(text,'utf8');
  function sizeProblem(text){
    if(typeof text!=='string'||!text.trim())return 'This file is empty.';
    if(byteLength(text)>MAX_HTML_BYTES)return 'This activity is too big. The biggest one you can use is 5 MB.';
    if(!/<[a-z!]/i.test(text))return 'This does not look like a webpage (HTML) file.';
    return '';
  }
  // Inline code must not be able to end its own <script> element early.
  const inlineScript=code=>'<script>'+String(code).replace(/<\/(script)/gi,'<\\/$1').replace(/<!--/g,'<\\!--')+'</script>';
  // The teacher's activity with the security policy and the helpers put FIRST in <head>, before anything of the activity runs.
  function buildSrcdoc(html,{lib='',agent='',session=''}={}){
    const policy='<meta http-equiv="Content-Security-Policy" content="'+CSP+'">';
    const boot=inlineScript('window.__b3IaSession='+JSON.stringify(String(session).slice(0,80))+';');
    const head='<meta charset="utf-8">'+policy+boot+(lib?inlineScript(lib):'')+(agent?inlineScript(agent):'');
    let text=String(html||'');
    // A Content-Security-Policy written by the activity itself can only make things stricter, so it may stay.
    const headTag=/<head(\s[^>]*)?>/i.exec(text);
    if(headTag)return text.slice(0,headTag.index+headTag[0].length)+head+text.slice(headTag.index+headTag[0].length);
    const htmlTag=/<html(\s[^>]*)?>/i.exec(text);
    if(htmlTag)return text.slice(0,htmlTag.index+htmlTag[0].length)+'<head>'+head+'</head>'+text.slice(htmlTag.index+htmlTag[0].length);
    const doctype=/^\s*<!doctype[^>]*>/i.exec(text);
    if(doctype)return doctype[0]+'<html><head>'+head+'</head><body>'+text.slice(doctype[0].length)+'</body></html>';
    return '<!doctype html><html><head>'+head+'</head><body>'+text+'</body></html>';
  }

  // ---------- Who is in the lesson, and who may tap ----------
  // One key per boy (by his verified student id, else by his name), however many tabs he has open.
  function studentKey(member){
    if(!member||typeof member!=='object')return '';
    if(typeof member.studentId==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(member.studentId))return 'id:'+member.studentId;
    const name=cleanName(member.name,60).toLowerCase();
    return name?'name:'+name:'';
  }
  // The sols.tools page a boy is on when it is not Class Pointer ('' = Class Pointer, or not known). Several tabs: the one he looks at.
  function pageOf(entries,key){
    const mine=(entries||[]).filter(m=>m&&m.admitted===true&&m.connection&&m.connection.open===true&&studentKey(m)===key&&cleanName(m.activity,40)&&m.activity!=='Screen sharing window')
      .sort((a,b)=>(b.lookAt||0)-(a.lookAt||0));
    const page=mine.length?cleanName(mine[0].activity,40):'';
    // Closed: he sees the lock (or "Coming soon") there, not the page. Only its name was shown before, as if he was in it (17 Dec 2026).
    return !page||/^(presentation|class pointer)\b/i.test(page)?'':page+(mine[0].closed===true?' (closed, he sees the lock)':'');
  }
  // A tab he is not looking at waits while he has another tab in front: the activity is not sent to him twice over.
  function waitsBehind(entry,entries){
    const key=studentKey(entry);
    return entry.lookAt===0&&(entries||[]).some(o=>o!==entry&&studentKey(o)===key&&o.lookAt>0);
  }
  // The boys who are in the lesson right now, once each, by name: [{key,name}]. Only admitted boys with an open connection.
  function roster(entries){
    const seen=new Map();
    for(const m of entries||[]){
      if(!m||m.admitted!==true||!m.connection||m.connection.open!==true)continue;
      const key=studentKey(m);if(!key||seen.has(key))continue;
      seen.set(key,{key,name:cleanName(m.name,40)||'Student'});
      const page=pageOf(entries,key);if(page)seen.get(key).page=page;
    }
    return Array.from(seen.values()).sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true}));
  }
  // Control can go only to a boy who is in the lesson now. '' = the teacher.
  function giveControl(state,key,present){
    if(!state||!state.active)return {...state,controller:''};
    if(!key||!(present||[]).some(p=>p.key===key))return {...state,controller:''};
    return {...state,controller:key};
  }
  // The boy holding control left the lesson: control goes back to the teacher at once.
  function keepControl(state,present){
    if(!state||!state.controller)return state;
    return (present||[]).some(p=>p.key===state.controller)?state:{...state,controller:''};
  }
  // What he tapped (interactive-view.js tapped()): plain numbers and a few letters that are only compared, never put into the page.
  // Anything odd is left out, and then only the spot is used.
  const round4=v=>Math.round(v*10000)/10000;
  function cleanWhat(m){
    const n=m.n,fx=m.fx,fy=m.fy;
    if(!Number.isInteger(n)||n<1||n>1e7||typeof m.w!=='string'||m.w.length>40)return {};
    if(![fx,fy].every(v=>typeof v==='number'&&v>=0&&v<=1))return {};
    const what={n,fx:round4(fx),fy:round4(fy),w:m.w};
    if(m.s===undefined&&m.e===undefined)return what;
    if(![m.s,m.e].every(v=>Number.isInteger(v)&&v>=0&&v<=1e6)||m.e<=m.s||m.e-m.s>200)return {};
    return {...what,s:m.s,e:m.e};
  }
  // A tap is used only when Interactive is open, it belongs to this activity, it comes from the ONE boy holding control, and it
  // is a position inside the picture. Nothing else a boy's computer sends is ever passed into the teacher's frame.
  function cleanTap(state,member,message,now,rate){
    if(!state||!state.active||!state.controller||!message||message.type!=='ia-tap')return null;
    if(message.id!==state.id||studentKey(member)!==state.controller)return null;
    const x=Number(message.x),y=Number(message.y);
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1||y<0||y>1)return null;
    if(rate){
      if(now-(rate.last||0)<TAP_GAP_MS)return null;
      rate.times=(rate.times||[]).filter(t=>now-t<10000);
      if(rate.times.length>=TAPS_PER_10S)return null;
      rate.times.push(now);rate.last=now;
    }
    return {x:round4(x),y:round4(y),...cleanWhat(message)};
  }
  // Typing and scrolling from the boy holding control (B3 ET 16 Dec 2026: he could click but not type; B3 WT 17 Dec: he could not
  // turn the workbook pages). The same rule as a tap: only while Interactive is open, only this activity, only the ONE boy with
  // control. Text is a few plain characters (no control characters), a key is one of KEYS, a scroll is a position and a distance.
  const KEYS=['Backspace','Delete','Enter','Tab','Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'];
  const MAX_TEXT=40,KEYS_PER_10S=300,WHEEL_GAP_MS=30,MAX_WHEEL=3000;
  function limit(rate,now,gap,per10){
    if(!rate)return true;
    if(gap&&now-(rate.last||0)<gap)return false;
    rate.times=(rate.times||[]).filter(t=>now-t<10000);
    if(rate.times.length>=per10)return false;
    rate.times.push(now);rate.last=now;return true;
  }
  function cleanInput(state,member,message,now,rate){
    if(!state||!state.active||!state.controller||!message||!/^ia-(text|key|wheel)$/.test(message.type||''))return null;
    if(message.id!==state.id||studentKey(member)!==state.controller)return null;
    if(message.type==='ia-text'){
      const text=typeof message.text==='string'?message.text.replace(/[\u0000-\u001f\u007f]/g,'').slice(0,MAX_TEXT):'';
      if(!text||!limit(rate,now,0,KEYS_PER_10S))return null;
      return {type:'text',text};
    }
    if(message.type==='ia-key'){
      if(!KEYS.includes(message.key)||!limit(rate,now,0,KEYS_PER_10S))return null;
      return {type:'key',key:message.key,shift:message.shift===true};
    }
    const x=Number(message.x),y=Number(message.y),dx=Number(message.dx||0),dy=Number(message.dy||0);
    if(![x,y,dx,dy].every(Number.isFinite)||x<0||x>1||y<0||y>1||(!dx&&!dy))return null;
    if(!limit(rate,now,WHEEL_GAP_MS,400))return null;
    const c=v=>Math.round(Math.max(-MAX_WHEEL,Math.min(MAX_WHEEL,v)));
    return {type:'wheel',x:Math.round(x*10000)/10000,y:Math.round(y*10000)/10000,dx:c(dx),dy:c(dy)};
  }
  // Teacher -> boy: whether this boy may tap now (sent to every boy, so a boy whose turn ended knows at once).
  const controlFor=(state,key)=>!!state&&!!state.active&&!!key&&state.controller===key;

  // ---------- The picture stream (rrweb events) ----------
  // Only plain rrweb event objects are accepted.
  function cleanEvents(list){
    if(!Array.isArray(list)||list.length>MAX_EVENTS)return [];
    return list.filter(e=>e&&typeof e==='object'&&!Array.isArray(e)&&Number.isInteger(e.type)&&e.type>=0&&e.type<=6&&Number.isFinite(e.timestamp));
  }
  // Index of the newest full picture (with its Meta event just before it), or -1.
  function lastFull(list){
    for(let i=list.length-1;i>=0;i--)if(list[i]&&list[i].type===2)return i>0&&list[i-1]&&list[i-1].type===4?i-1:i;
    return -1;
  }
  // What a boy who joins now needs: everything from the newest full picture on.
  function historyAfter(history,added){
    const all=history.concat(cleanEvents(added));
    const at=lastFull(all);
    return at>=0?all.slice(at):all.slice(-MAX_EVENTS);
  }
  // In the copy boys see, nothing may run: drop event-handler attributes and javascript: addresses (the replay frame also has no
  // permission to run scripts; this is a second lock).
  function scrubNode(node,depth){
    if(!node||typeof node!=='object'||depth>500)return;
    if(Array.isArray(node)){for(const x of node)scrubNode(x,depth+1);return}
    if(node.attributes&&typeof node.attributes==='object'){
      for(const name of Object.keys(node.attributes)){
        const value=node.attributes[name];
        if(/^on/i.test(name)||(/^(href|src|action|formaction|xlink:href|srcdoc)$/i.test(name)&&/^\s*(javascript|vbscript|data:text\/html)/i.test(String(value))))delete node.attributes[name];
      }
      if(/^(iframe|frame|object|embed)$/i.test(String(node.tagName||'')))node.attributes={};
    }
    if(Array.isArray(node.childNodes))for(const c of node.childNodes)scrubNode(c,depth+1);
    if(node.node)scrubNode(node.node,depth+1);
    if(node.data&&typeof node.data==='object'){
      scrubNode(node.data.node,depth+1);
      if(Array.isArray(node.data.adds))for(const a of node.data.adds)scrubNode(a&&a.node,depth+1);
      if(Array.isArray(node.data.attributes))for(const a of node.data.attributes)if(a&&a.attributes&&typeof a.attributes==='object')for(const name of Object.keys(a.attributes)){
        const value=a.attributes[name];
        if(/^on/i.test(name)||(/^(href|src|action|formaction|xlink:href|srcdoc)$/i.test(name)&&/^\s*(javascript|vbscript|data:text\/html)/i.test(String(value))))delete a.attributes[name];
      }
    }
  }
  function scrubEvents(list){const out=cleanEvents(list);for(const e of out)scrubNode(e,0);return out}

  // ---------- My files ----------
  // A saved Interactive: {version:1,kind:'interactive',name,html}. Checked before it is opened.
  function parseSaved(text){
    let data;try{data=JSON.parse(text)}catch(_){return null}
    if(!data||typeof data!=='object'||data.version!==1||data.kind!=='interactive'||typeof data.html!=='string')return null;
    if(sizeProblem(data.html))return null;
    return {name:cleanName(data.name)||'Interactive',html:data.html};
  }
  const savedFile=(name,html)=>JSON.stringify({version:1,kind:'interactive',name:cleanName(name)||'Interactive',html});

  // ---------- "Each boy gets his own copy" ----------
  // The teacher chooses when he opens an activity: 'watch' = everyone watches his copy (the picture above, one boy at a time may
  // tap); 'own' = every boy in the lesson runs his own copy of the activity in the same locked frame (allow-scripts only, the same
  // policy: no network), answers on it at the same time, and saves his answers through the server (teacherLabs iaSave / iaLoad).
  // The tool talks to the page through the Teacher Labs helper (labs/sols-lab.js), so one tool works in Labs and here, and
  // Follow me works the same way (labs/follow.js): the teacher's page leads, a boy's copy is locked to it but can be answered.
  // Teacher -> boy: ia-own {id,name,teacher,file,c,d} (the activity), ia-follow {id,on,page,total}, ia-alive, ia-stop.
  // Boy -> teacher: ia-page {id,page} (his own page only, 0 until his copy reports one), ia-resync {id} (send me the activity again).
  const MODES=['watch','own'];
  const UID=/^[A-Za-z0-9:_-]{1,128}$/,FILE=/^[A-Za-z0-9_-]{1,64}$/;
  // What a boy accepts as the start of an own copy. Saving is on only with a real teacher uid and My files id.
  function cleanOwnStart(message){
    if(!message||message.type!=='ia-own'||typeof message.id!=='string'||!message.id||message.id.length>80)return null;
    const teacher=typeof message.teacher==='string'&&UID.test(message.teacher)?message.teacher:'';
    const file=typeof message.file==='string'&&FILE.test(message.file)?message.file:'';
    return {id:message.id,name:cleanName(message.name)||'Interactive',teacher,file,save:!!(teacher&&file)};
  }
  // Follow me state from the teacher; `at` is the time it ARRIVED (the boy's own clock), so a wrong clock never matters.
  function cleanFollow(message,arrivedAt){
    if(!message||message.type!=='ia-follow')return null;
    const page=message.page,total=message.total;
    if(typeof page!=='number'||!Number.isInteger(page)||page<1||page>500)return null;
    return {on:message.on===true,page,total:typeof total==='number'&&Number.isInteger(total)&&total>=page&&total<=500?total:page,at:arrivedAt};
  }
  // A boy's page report: a whole number from 0 (his copy has not said yet) to 500. Anything else is ignored.
  function cleanPageReport(message){
    if(!message||message.type!=='ia-page')return null;
    const page=message.page;
    return typeof page==='number'&&Number.isInteger(page)&&page>=0&&page<=500?page:null;
  }
  // Teacher's answers list, grouped by boy (names sorted), each value shown as short text.
  function answersByBoy(work){
    const boys=new Map();
    for(const w of Array.isArray(work)?work:[]){
      if(!w||typeof w.studentId!=='string'||typeof w.key!=='string')continue;
      const k=w.classId+'/'+w.studentId;
      if(!boys.has(k))boys.set(k,{name:cleanName(w.name,60)||w.studentId,className:cleanName(w.className,60),rows:[]});
      boys.get(k).rows.push({key:w.key,text:answerText(w.value),at:Number(w.at)||0});
    }
    const out=Array.from(boys.values());
    for(const b of out)b.rows.sort((a,c)=>a.key.localeCompare(c.key,undefined,{numeric:true}));
    return out.sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true}));
  }
  function answerText(value){
    let v=value;
    if(typeof v==='string'){try{v=JSON.parse(v)}catch(_){}}
    // A tool often saves all its answers as one object ({"3":"Avraham","4":"The seventh"}): show it as "3: Avraham · 4: The seventh".
    const plain=x=>typeof x==='string'?x:JSON.stringify(x);
    const text=v&&typeof v==='object'&&!Array.isArray(v)?Object.keys(v).map(k=>k+': '+plain(v[k])).join(' · '):plain(v);
    return String(text==null?'':text).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,300);
  }


  // ---------- Who really SEES it (added 2026-12-14, after B3 ET's boys were listed as joined but saw nothing) ----------
  // Each boy's page tells the teacher's page, every few seconds, whether the activity is really on his screen, and if not, why
  // (one code below, never any text of his). The teacher's bar shows "x of y see it" and names the rest with the reason.
  const SHOW_CODES=['shown','loading','no-picture','unpack-failed','load-failed','old-browser','too-big','covered','tab-hidden'];
  const WHY_TEXT={shown:'sees it',loading:'still loading','no-picture':'waiting for the picture','unpack-failed':'his page could not open it',
    'load-failed':'his page could not load the viewer','old-browser':'his browser is too old for it','too-big':'too big for his page',
    covered:'something on his screen covers it','tab-hidden':'he is on another tab or window','no-answer':'no answer from his page',sending:'sending…'};
  const REPORT_STALE_MS=13000,ANSWER_WAIT_MS=9000;

  // ---------- A big activity goes in small pieces (2026-12-15) ----------
  // B3 ET, 15 Dec 2026: 9 boys connected, 0 saw it. A workbook was ONE message of about 3 MB, and nothing else could reach a boy until
  // all of it was through. On a slow connection his page heard nothing for 16 seconds and closed the activity, or nothing for 20 and
  // dropped the lesson, and then it was sent again from the start, for ever. So anything bigger than one piece is cut up (ia-part), and
  // the next piece is handed over only when the line has room (SEND_AHEAD), so keep-alives and heartbeat answers get through in between.
  // Teacher -> boy: ia-part {id, t (which sending), i, n, d, head (on piece 0: the message this will be, without its data)}.
  const PART_BYTES=48*1024,SEND_AHEAD=128*1024,MAX_PARTS=400;
  const cuts=new WeakMap();
  const isBig=message=>!!message&&message.d instanceof Uint8Array&&message.d.byteLength>PART_BYTES;
  function splitParts(message,t){
    const {d,...head}=message;
    let list=cuts.get(d);
    if(!list){list=[];for(let at=0;at<d.byteLength;at+=PART_BYTES)list.push(d.slice(at,at+PART_BYTES));cuts.set(d,list)}
    return list.map((piece,i)=>({type:'ia-part',id:message.id,t,i,n:list.length,d:piece,...(i===0?{head}:{})}));
  }
  // The boy's side. state: null or what came back last time. -> {state, pct, message} (message: complete) or null (a piece is missing).
  function joinPart(state,part){
    if(!part||!Number.isInteger(part.i)||!Number.isInteger(part.n)||part.n<1||part.n>MAX_PARTS||part.i<0||part.i>=part.n)return null;
    const d=part.d instanceof Uint8Array?part.d:part.d instanceof ArrayBuffer?new Uint8Array(part.d):null;
    if(!d||d.byteLength>PART_BYTES)return null;
    let s=state;
    if(part.i===0){
      if(!part.head||typeof part.head!=='object'||!['ia-data','ia-own'].includes(part.head.type)||part.head.id!==part.id)return null;
      s={t:part.t,n:part.n,head:part.head,list:[]};
    }
    if(!s||s.t!==part.t||s.n!==part.n||part.i!==s.list.length)return null;
    s.list.push(d);
    const pct=Math.floor(100*s.list.length/s.n);
    if(s.list.length<s.n)return {state:s,pct,message:null};
    const all=new Uint8Array(s.list.reduce((sum,x)=>sum+x.byteLength,0));let at=0;for(const x of s.list){all.set(x,at);at+=x.byteLength}
    return {state:null,pct:100,message:{...s.head,d:all}};
  }
  // A boy's report -> 'shown' | other code | null (anything else is ignored).
  // ---------- A big activity comes as a file (2026-12-15) ----------
  // In pieces, the teacher's computer sends the whole activity once for EVERY boy. As a file it goes up once, or not at all: what is
  // already in the teacher's My files is downloaded from there, and something new gets a compressed copy beside it. Each boy downloads it like any web page, and his browser keeps it for the next lesson. The boys
  // get its address and fingerprint over the lesson; a boy who cannot download it gets it in pieces, as before.
  // Watching, what is sent is the live page, not the file, but nearly all of its size is the same pictures: each picture that is in
  // the file is sent as a short mark (squeeze) and put back on the boy's page (unsqueeze).
  const FILE_START='https://firebasestorage.googleapis.com/v0/b/',MAX_FILE_BYTES=9*1024*1024;
  function cleanLink(link){
    if(!link||typeof link!=='object'||typeof link.u!=='string'||link.u.length>1500||!link.u.startsWith(FILE_START))return null;
    if(typeof link.h!=='string'||!/^[0-9a-f]{64}$/.test(link.h)||!Number.isInteger(link.n)||link.n<1||link.n>MAX_FILE_BYTES)return null;
    // saved: it is the teacher's My files copy itself (parseSaved), not the compressed one.
    return {u:link.u,h:link.h,n:link.n,...(link.saved===true?{saved:true}:{})};
  }
  const PICTURE=/data:[a-z0-9.+-]+\/[a-z0-9.+-]+(?:;[a-z0-9=.+-]+)*,[A-Za-z0-9+\/=%_-]{2000,}/gi;
  const picturesOf=html=>Array.from(new Set(String(html).match(PICTURE)||[]));
  const mark=(id,i)=>'b3pic:'+id+':'+i+':';
  function squeeze(text,pictures,id){
    const at=new Map(pictures.map((p,i)=>[p,i]));
    return text.replace(PICTURE,m=>at.has(m)?mark(id,at.get(m)):m);
  }
  function unsqueeze(text,pictures,id){
    if(!/^[A-Za-z0-9-]{1,80}$/.test(id))return text;
    return text.replace(new RegExp('b3pic:'+id+':(\\d{1,5}):','g'),(m,i)=>pictures[i]===undefined?m:pictures[i]);
  }
  async function fingerprint(text){
    const d=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
    return Array.from(d,b=>b.toString(16).padStart(2,'0')).join('');
  }
  function cleanShowReport(state,message){
    if(!state||!state.active||!message||message.type!=='ia-shown'||message.id!==state.id)return null;
    return SHOW_CODES.includes(message.why)?message.why:null;
  }
  // A boy may have several tabs open, and each one reports for itself. He sees it if ANY of them shows it in front (owner, 16 Dec 2026:
  // B3 ET's boys were named "on another tab" with the workbook in front of them, because the tab behind it reported too).
  // reports: key -> tab (connection id) -> {why,at,pct}. entries: the open connections. -> key -> one report: a tab that shows it, else
  // what the tab in front says, else "he is on another tab". Closed tabs and tabs that went quiet do not count.
  function reportsByBoy(reports,entries,now){
    const out={},rank=r=>r.why==='shown'?2:r.why==='tab-hidden'?0:1;
    for(const m of entries||[]){
      const key=studentKey(m),r=key&&reports&&reports[key]&&reports[key][m.id];
      if(!r||now-r.at>REPORT_STALE_MS)continue;
      const best=out[key];if(!best||rank(r)>rank(best)||(rank(r)===rank(best)&&r.at>best.at))out[key]=r;
    }
    return out;
  }
  // present: [{key,name}] (roster). reports: key -> {why,at} (reportsByBoy). sentAt: key -> when his page was (last) sent the activity.
  // -> {total, seeing, notYet:[{key,name,why,text}]}: a boy is counted only by his own page's report from the last few seconds;
  // a page that never answers is "no answer" (it does not have the activity running at all).
  // getting (optional): key -> how much of it has gone to him so far (0-100), while it is still on its way.
  function seeSummary(present,reports,sentAt,now,getting){
    let seeing=0;const notYet=[];
    for(const p of present||[]){
      const r=reports&&reports[p.key],sent=sentAt&&sentAt[p.key]||0,pct=getting?getting[p.key]:undefined;
      let why,text='';
      if(r&&now-r.at<=REPORT_STALE_MS)why=r.why;
      else if(sent&&now-sent<ANSWER_WAIT_MS)why='sending';
      else why='no-answer';
      if(pct!==undefined&&why!=='shown'&&why!=='tab-hidden'){why='loading';text='getting it now, '+pct+'%'}
      else if(why==='no-answer'&&p.page)text='on another page: '+p.page;
      if(why==='shown')seeing++;else notYet.push({key:p.key,name:p.name,why,text:text||WHY_TEXT[why]||why});
    }
    return {total:(present||[]).length,seeing,notYet};
  }
  function seeText(sum){
    if(!sum||!sum.total)return '';
    if(!sum.notYet.length)return '✓ All '+sum.total+(sum.total===1?' boy sees it':' boys see it');
    return sum.seeing+' of '+sum.total+' see it · Not yet: '+sum.notYet.map(b=>b.name+' ('+b.text+')').join(', ');
  }

  const api={MAX_HTML_BYTES,MAX_EVENTS,CSP,SANDBOX,TAP_GAP_MS,TAPS_PER_10S,cleanName,nameFromFile,isHtmlFile,sizeProblem,inlineScript,buildSrcdoc,
    studentKey,roster,giveControl,keepControl,cleanTap,cleanInput,KEYS,MAX_TEXT,controlFor,cleanEvents,lastFull,historyAfter,scrubEvents,parseSaved,savedFile,
    MODES,cleanOwnStart,cleanFollow,cleanPageReport,answersByBoy,answerText,
    pageOf,waitsBehind,PART_BYTES,SEND_AHEAD,isBig,splitParts,joinPart,cleanLink,picturesOf,squeeze,unsqueeze,fingerprint,SHOW_CODES,WHY_TEXT,REPORT_STALE_MS,ANSWER_WAIT_MS,cleanShowReport,reportsByBoy,seeSummary,seeText};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ClassPointerInteractiveCore=api;
})(typeof window==='undefined'?globalThis:window);
