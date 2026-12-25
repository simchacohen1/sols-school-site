/* Class Pointer "Interactive": the helper INSIDE the teacher's sandboxed activity frame. The teacher's page puts this file's text
   (and the rrweb library) inline at the top of the activity (interactive-core.js buildSrcdoc); it is never loaded any other way.
   It talks only to the page that holds the frame (window.parent), with postMessage, and nothing else:
   - it records how the activity looks (rrweb events) and hands them to the teacher's page, which sends them to the boys;
   - it takes a tap from the teacher's page ({type:'b3-ia-tap', x, y}: a position from 0 to 1, nothing else) and clicks there,
     exactly like a finger would, and shows a small ring where it landed so the whole class sees the tap;
   - it takes typing ({type:'b3-ia-text', text} / {type:'b3-ia-key', key}) and scrolling ({type:'b3-ia-wheel', x, y, dx, dy}) from the
     boy who has control and does them here, as if he typed or scrolled (interactive-core.js cleanInput checked them first);
   - alert() / confirm() / prompt() would freeze the teacher's lesson, so they show a short note inside the activity instead. */
(function(){
  'use strict';
  if(window.__b3IaAgent||window.parent===window)return;
  window.__b3IaAgent=true;
  const session=String(window.__b3IaSession||'');
  const parentWin=window.parent;
  const post=data=>{try{parentWin.postMessage({...data,session},'*')}catch(_){}};
  let buf=[],timer=0,stopFn=null;

  function flush(){timer=0;if(!buf.length)return;const events=buf;buf=[];post({type:'b3-ia-events',events})}
  function emit(event){buf.push(event);if(event&&event.type===2){clearTimeout(timer);flush();return}if(!timer)timer=setTimeout(flush,70)}

  // ---- Canvas pictures: drawings on <canvas> are sent as small pictures (the copy boys see runs no scripts, so it cannot draw). ----
  let picTimer=0,picLast=[],picTmp=null;
  function picsOnce(){
    picTimer=0;
    try{
      const out=[];
      Array.from(document.querySelectorAll('canvas')).forEach((c,i)=>{
        const r=c.getBoundingClientRect();
        if(c.width<20||c.height<20||r.width<10||r.height<10||r.bottom<0||r.right<0||r.top>innerHeight||r.left>innerWidth)return;
        const w=Math.min(900,c.width),h=Math.max(1,Math.round(c.height*w/c.width));
        picTmp=picTmp||document.createElement('canvas');picTmp.width=w;picTmp.height=h;
        const x=picTmp.getContext('2d');x.clearRect(0,0,w,h);x.drawImage(c,0,0,w,h);
        const u=picTmp.toDataURL('image/webp',0.6);
        if(picLast[i]===u)return;picLast[i]=u;out.push({i,w,h,u});
      });
      if(out.length&&window.rrweb.record.addCustomEvent)window.rrweb.record.addCustomEvent('b3-canvas',{fr:0,pics:out});
    }catch(_){}
    picTimer=setTimeout(picsOnce,250);
  }

  function start(){
    if(stopFn||!window.rrweb||!window.rrweb.record)return;
    try{
      stopFn=window.rrweb.record({
        emit,
        blockClass:'rr-block',maskTextClass:'rr-mask',
        inlineStylesheet:true,inlineImages:false,collectFonts:false,recordCanvas:false,
        sampling:{mousemove:60,scroll:80,input:'last'},
        slimDOMOptions:{script:true,comment:true,headFavicon:true,headWhitespace:true,headMetaSocial:true,headMetaRobots:true,headMetaHttpEquiv:true,headMetaAuthorship:true,headMetaVerification:true}
      })||null;
      picLast=[];clearTimeout(picTimer);picTimer=setTimeout(picsOnce,300);
    }catch(_){stopFn=null}
    hideHelperFrames();
  }
  // The recorder borrows small blank frames of its own; the activity's policy blocks frames, so they can stay behind as empty
  // boxes at the bottom of the page. Hide them (they are not removed: the recorder may still use them). An activity's own
  // frames always have a src or srcdoc.
  function hideHelperFrames(){
    try{for(const f of Array.from(document.querySelectorAll('iframe:not([src]):not([srcdoc])')))if(f.style.display!=='none')f.style.setProperty('display','none','important')}catch(_){}
  }
  try{new MutationObserver(hideHelperFrames).observe(document.documentElement,{childList:true,subtree:true})}catch(_){}
  // A new full picture for a boy who just joined (it goes to everyone; the stream starts over from it).
  function fresh(){
    try{
      if(stopFn&&window.rrweb.record.takeFullSnapshot){picLast=[];window.rrweb.record.takeFullSnapshot(true);return}
    }catch(_){}
    try{if(stopFn)stopFn()}catch(_){}stopFn=null;start();
  }

  // ---- A tap from the boy who has control ----
  function ring(x,y){
    try{
      const d=document.createElement('div');
      d.setAttribute('aria-hidden','true');
      d.style.cssText='position:fixed;left:'+(x-22)+'px;top:'+(y-22)+'px;width:44px;height:44px;border:4px solid #f59e0b;border-radius:50%;box-sizing:border-box;pointer-events:none;z-index:2147483647;background:#f59e0b33;transition:opacity .6s ease .5s,transform .6s ease .5s';
      (document.body||document.documentElement).appendChild(d);
      requestAnimationFrame(()=>{d.style.opacity='0';d.style.transform='scale(1.6)'});
      setTimeout(()=>d.remove(),1400);
    }catch(_){}
  }
  function fire(target,type,x,y,Ctor){
    const init={bubbles:true,cancelable:true,composed:true,view:window,clientX:x,clientY:y,screenX:x,screenY:y,button:0,buttons:/down/.test(type)?1:0,detail:1};
    let event;
    try{event=Ctor==='pointer'&&typeof PointerEvent==='function'?new PointerEvent(type,{...init,pointerId:1,pointerType:'mouse',isPrimary:true}):new MouseEvent(type,init)}catch(_){event=new MouseEvent(type,init)}
    target.dispatchEvent(event);
  }
  // The very word or thing he tapped, wherever it stands on this screen (lines can wrap differently here than on his). Only when it is
  // still the same one (same first letters) and nothing covers it; otherwise null, and the spot he tapped is used.
  function sameThing(d){
    try{
      if(!Number.isInteger(d.n)||!Number.isFinite(d.fx)||!Number.isFinite(d.fy)||typeof d.w!=='string')return null;
      const node=window.rrweb.record.mirror.getNode(d.n);if(!node||!node.isConnected)return null;
      const word=node.nodeType===3,el=word?node.parentElement:node;if(!el||el.nodeType!==1)return null;
      if(word!==Number.isInteger(d.s))return null;
      if(word?node.data.slice(d.s,d.e).slice(0,40)!==d.w:String(el.textContent||'').trim().slice(0,40)!==d.w)return null;
      const place=()=>{
        let b;if(word){const r=document.createRange();r.setStart(node,d.s);r.setEnd(node,d.e);b=r.getClientRects()[0]}else b=el.getBoundingClientRect();
        return b&&b.width>0&&b.height>0?{x:b.left+d.fx*b.width,y:b.top+d.fy*b.height}:null;
      };
      const out=p=>p.x<0||p.y<0||p.x>=innerWidth||p.y>=innerHeight;
      let p=place();if(!p)return null;
      if(out(p)){el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});p=place();if(!p||out(p))return null}
      const hit=document.elementFromPoint(p.x,p.y);
      return hit&&(hit===el||el.contains(hit)||hit.contains(el))?{x:p.x,y:p.y,target:hit}:null;
    }catch(_){return null}
  }
  function tap(d){
    const same=sameThing(d);
    const x=same?same.x:Math.max(0,Math.min(innerWidth-1,d.x*innerWidth)),y=same?same.y:Math.max(0,Math.min(innerHeight-1,d.y*innerHeight));
    let target=same?same.target:document.elementFromPoint(x,y);
    ring(x,y);
    if(!target)return;
    try{
      fire(target,'pointerover',x,y,'pointer');fire(target,'mouseover',x,y);
      fire(target,'pointerdown',x,y,'pointer');fire(target,'mousedown',x,y);
      if(typeof target.focus==='function'&&(/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(target.tagName||'')||target.isContentEditable))try{target.focus({preventScroll:true})}catch(_){}
      // The box he tapped gets his typing next (isBox, below), even if this frame has lost focus meanwhile.
      if(isBox(target))lastBox=target;
      fire(target,'pointerup',x,y,'pointer');fire(target,'mouseup',x,y);
      // A click event runs the element's own action too (ticks a checkbox, picks a radio, follows a label, presses a button).
      fire(target,'click',x,y);
    }catch(_){}
  }

  // ---- Typing and scrolling from the boy who has control (B3 ET 16 Dec 2026: he could click a blank but not type in it) ----
  // His tap focuses the blank; his letters go into whatever has focus here, as if typed: the activity's own key and input handlers
  // run too. If the frame lost focus to the teacher's page, the last box he tapped is used.
  let lastBox=null;
  const isBox=el=>!!el&&(el.tagName==='TEXTAREA'||(el.tagName==='INPUT'&&/^(text|search|tel|url|email|number|password|)$/i.test(el.type||''))||el.isContentEditable===true);
  function box(){
    const a=document.activeElement;
    if(isBox(a))return a;
    if(lastBox&&lastBox.isConnected&&!lastBox.disabled){try{lastBox.focus({preventScroll:true})}catch(_){}return lastBox}
    return null;
  }
  function keyEvent(target,type,key,shift){
    const code=key.length===1?(/[a-z]/i.test(key)?'Key'+key.toUpperCase():/\d/.test(key)?'Digit'+key:''):key;
    let e;try{e=new KeyboardEvent(type,{key,code,bubbles:true,cancelable:true,composed:true,shiftKey:!!shift,view:window})}catch(_){return true}
    return target.dispatchEvent(e);
  }
  function changed(el,inputType,data){
    // The recorder sees a field's new value when it is SET (setRangeText does not count), so the boys' copies show his typing too.
    if(!el.isContentEditable)try{const s=el.selectionStart,e=el.selectionEnd;el.value=el.value;if(s!=null)el.setSelectionRange(s,e)}catch(_){}
    try{el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType,data:data==null?null:data}))}catch(_){el.dispatchEvent(new Event('input',{bubbles:true}))}
  }
  function insert(el,text){
    if(el.isContentEditable){try{document.execCommand('insertText',false,text)}catch(_){}return}
    if(el.readOnly||el.disabled)return;
    try{
      if(typeof el.setRangeText==='function'&&el.selectionStart!=null){const end=el.selectionEnd;el.setRangeText(text,el.selectionStart,end,'end')}
      else el.value+=text;
    }catch(_){el.value+=text}
    changed(el,'insertText',text);
  }
  function typeText(text){
    const el=box(),target=el||document.activeElement||document.body;
    for(const ch of Array.from(text)){
      const go=keyEvent(target,'keydown',ch);
      if(go&&keyEvent(target,'keypress',ch)&&el)insert(el,ch);
      keyEvent(target,'keyup',ch);
    }
  }
  function focusNext(back){
    const list=Array.from(document.querySelectorAll('input,textarea,select,button,a[href],[tabindex]:not([tabindex="-1"]),[contenteditable="true"]'))
      .filter(n=>!n.disabled&&n.getClientRects().length);
    if(!list.length)return;
    const i=list.indexOf(document.activeElement),next=list[(i<0?0:i+(back?-1:1)+list.length)%list.length];
    try{next.focus()}catch(_){}
    if(isBox(next))lastBox=next;
  }
  function pressKey(key,shift){
    const el=box(),target=el||document.activeElement||document.body;
    if(!keyEvent(target,'keydown',key,shift)){keyEvent(target,'keyup',key,shift);return}
    if(key==='Tab')focusNext(shift);
    else if(el&&!el.isContentEditable&&!el.readOnly&&!el.disabled&&el.selectionStart!=null){
      let s=el.selectionStart,e=el.selectionEnd;const v=el.value||'';
      try{
        if(key==='Backspace'){if(s===e&&s>0)s--;if(s!==e){el.setRangeText('',s,e,'end');changed(el,'deleteContentBackward')}}
        else if(key==='Delete'){if(s===e&&e<v.length)e++;if(s!==e){el.setRangeText('',s,e,'end');changed(el,'deleteContentForward')}}
        else if(key==='Enter'){if(el.tagName==='TEXTAREA')insert(el,'\n');else el.dispatchEvent(new Event('change',{bubbles:true}))}
        else if(key==='ArrowLeft')el.setSelectionRange(Math.max(0,s===e?s-1:s),Math.max(0,s===e?s-1:s));
        else if(key==='ArrowRight')el.setSelectionRange(Math.min(v.length,s===e?e+1:e),Math.min(v.length,s===e?e+1:e));
        else if(key==='Home')el.setSelectionRange(0,0);
        else if(key==='End')el.setSelectionRange(v.length,v.length);
      }catch(_){}
    }else if(el&&el.isContentEditable){
      try{if(key==='Backspace')document.execCommand('delete');else if(key==='Delete')document.execCommand('forwardDelete');else if(key==='Enter')document.execCommand('insertLineBreak')}catch(_){}
    }else if(/^(Arrow(Up|Down)|Page(Up|Down)|Home|End)$/.test(key)){
      const step={ArrowUp:-60,ArrowDown:60,PageUp:-innerHeight*.85,PageDown:innerHeight*.85,Home:-1e7,End:1e7}[key];
      scrollIn(scroller(document.elementFromPoint(innerWidth/2,innerHeight/2)),0,step);
    }
    keyEvent(target,'keyup',key,shift);
  }
  // The box that scrolls under a spot (a workbook often scrolls its own page area, not the whole page).
  function scroller(el){
    for(let n=el;n&&n!==document.body&&n!==document.documentElement;n=n.parentElement){
      const c=getComputedStyle(n);
      if((/auto|scroll/.test(c.overflowY)&&n.scrollHeight>n.clientHeight+1)||(/auto|scroll/.test(c.overflowX)&&n.scrollWidth>n.clientWidth+1))return n;
    }
    return document.scrollingElement||document.documentElement;
  }
  function scrollIn(n,dx,dy){try{n.scrollBy({left:dx,top:dy,behavior:'auto'})}catch(_){n.scrollTop+=dy;n.scrollLeft+=dx}}
  function wheel(fx,fy,dx,dy){
    const x=Math.max(0,Math.min(innerWidth-1,fx*innerWidth)),y=Math.max(0,Math.min(innerHeight-1,fy*innerHeight));
    const target=document.elementFromPoint(x,y)||document.body;
    let go=true;
    try{go=target.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,deltaX:dx,deltaY:dy,deltaMode:0,view:window}))}catch(_){}
    if(go)scrollIn(scroller(target),dx,dy);
  }

  // ---- alert / confirm / prompt: a short note inside the activity, so the lesson never freezes ----
  function note(text){
    try{
      const n=document.createElement('div');n.setAttribute('role','status');
      n.textContent=String(text==null?'':text).slice(0,300);
      n.style.cssText='position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:80vw;padding:14px 22px;border-radius:14px;background:#14324f;color:#fff;font:700 22px system-ui,sans-serif;text-align:center;box-shadow:0 6px 24px #0006;z-index:2147483646';
      (document.body||document.documentElement).appendChild(n);
      setTimeout(()=>n.remove(),2600);
    }catch(_){}
  }
  try{window.alert=note;window.confirm=text=>{note(text);return true};window.prompt=text=>{note(text);return null}}catch(_){}

  window.addEventListener('message',event=>{
    const data=event.data;
    if(event.source!==parentWin||!data||typeof data!=='object'||data.session!==session)return;
    if(data.type==='b3-ia-tap'&&Number.isFinite(data.x)&&Number.isFinite(data.y)&&data.x>=0&&data.x<=1&&data.y>=0&&data.y<=1){tap(data);return}
    if(data.type==='b3-ia-text'&&typeof data.text==='string'&&data.text.length<=40){typeText(data.text);return}
    if(data.type==='b3-ia-key'&&typeof data.key==='string'&&/^(Backspace|Delete|Enter|Tab|Escape|Arrow(Left|Right|Up|Down)|Home|End|Page(Up|Down))$/.test(data.key)){pressKey(data.key,data.shift===true);return}
    if(data.type==='b3-ia-wheel'&&[data.x,data.y,data.dx,data.dy].every(Number.isFinite)&&data.x>=0&&data.x<=1&&data.y>=0&&data.y<=1){wheel(data.x,data.y,Math.max(-3000,Math.min(3000,data.dx)),Math.max(-3000,Math.min(3000,data.dy)));return}
    if(data.type==='b3-ia-fresh'){fresh();return}
  });
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{start();post({type:'b3-ia-ready'})});
  else{start();post({type:'b3-ia-ready'})}
})();
