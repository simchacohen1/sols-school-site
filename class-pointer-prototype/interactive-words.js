'use strict';
/* Class Pointer "Interactive": words typed with the Text tool stay on the activity's page when it is zoomed or scrolled.
   The activity (a workbook, for example) zooms and scrolls inside its own locked frame, so the teacher's page cannot see it happen.
   Two halves:
   - frameAgent runs INSIDE the teacher's frame (interactive-mode.js puts its text in the activity). It is told a spot, finds the page
     under it, and reports where that spot is and how much bigger or smaller the page has become. It reads positions only: it
     changes nothing in the activity, and tells nothing but numbers.
   - the rest runs on the teacher's page: it moves and sizes the typed words (annotation-toolbar.js, marks with `px`) to match.
   Only words do this; nothing is stored and nothing is sent to the boys. */
(function(root){
  function frameAgent(){
    if(window.parent===window||window.__b3Words)return;window.__b3Words=true;
    const up=window.parent,pins=new Map();let frame=0,last='';
    const rootEl=()=>document.documentElement;
    const scrolls=el=>{if(el===rootEl()||el===document.body)return false;const c=getComputedStyle(el);return /auto|scroll/.test(c.overflowX+c.overflowY)};
    // The page under the spot: the smallest box around it that is big enough to be a page (not a word or a button on it).
    function pageAt(x,y){
      const w=Math.min(300,innerWidth*.35),h=Math.min(300,innerHeight*.35);
      for(let n=document.elementFromPoint(x,y);n&&n!==document.body&&n!==rootEl();n=n.parentElement){const r=n.getBoundingClientRect();if(r.width>=w&&r.height>=h)return n}
      return rootEl();
    }
    // Where a box is and how big its contents are (a scrolling box: all of what is in it).
    function measure(el){
      const r=el.getBoundingClientRect();
      return scrolls(el)?{x:r.left-el.scrollLeft,y:r.top-el.scrollTop,w:el.scrollWidth,h:el.scrollHeight}:{x:r.left,y:r.top,w:r.width,h:r.height};
    }
    // An activity may draw its page again (a new element) when it zooms: the same place in the page is found again.
    function pathOf(el){const out=[];for(let n=el;n&&n!==rootEl();n=n.parentElement)out.unshift(Array.prototype.indexOf.call(n.parentElement?n.parentElement.children:[],n));return out}
    function find(pin){
      if(pin.el.isConnected)return pin.el;
      let n=rootEl();for(const i of pin.path){n=n&&n.children[i];if(!n)return null}
      return n.tagName===pin.tag?(pin.el=n):null;
    }
    function where(id,pin){
      const el=find(pin);if(!el)return null;
      const m=measure(el);if(!(m.w>1&&m.h>1))return null;
      const kw=m.w/pin.w,kh=m.h/pin.h;
      // Zoomed: the whole page grew evenly. A page that only re-wrapped to another width keeps its letter size.
      return{id,x:Math.round((m.x+pin.fx*m.w)*10)/10,y:Math.round((m.y+pin.fy*m.h)*10)/10,k:Math.abs(kw/kh-1)<.04?Math.round(kw*1e4)/1e4:1};
    }
    function look(){
      frame=0;if(!pins.size)return;
      const list=[];for(const [id,pin] of pins){const at=where(id,pin);if(at)list.push(at)}
      const now=JSON.stringify(list);
      if(now!==last){last=now;try{up.postMessage({type:'b3-words-at',list},'*')}catch(_){}}
      frame=requestAnimationFrame(look);
    }
    window.addEventListener('message',event=>{
      const d=event.data;if(event.source!==up||!d||typeof d!=='object'||typeof d.id!=='string')return;
      if(d.type==='b3-words-drop'){pins.delete(d.id);return}
      if(d.type!=='b3-words-pin'||!Number.isFinite(d.x)||!Number.isFinite(d.y)||pins.size>=200)return;
      const el=pageAt(d.x,d.y),m=measure(el);if(!(m.w>1&&m.h>1))return;
      pins.set(d.id,{el,tag:el.tagName,path:pathOf(el),w:m.w,h:m.h,fx:(d.x-m.x)/m.w,fy:(d.y-m.y)/m.h});
      last='';if(!frame)frame=requestAnimationFrame(look);
    });
  }

  // ---------- The teacher's page ----------
  const held=new Map();   // mark id -> {item, base (its letter size when it was placed), at}
  const frameEl=()=>document.querySelector('#cpInteractive:not([hidden]) iframe.cpia-frame');
  const isWords=item=>!!item&&item.tool==='text'&&Number.isFinite(item.px);
  let rectKey='',heldIn=null;   // heldIn: the frame the held words sit on
  function tell(message){try{frameEl()?.contentWindow.postMessage(message,'*')}catch(_){}}
  // The marks on the screen changed: hold on to new words that sit on the activity, let go of words that are gone.
  function sync(list){
    const f=frameEl(),ids=new Set(list.map(item=>item.id));
    for(const id of Array.from(held.keys()))if(!ids.has(id)){held.delete(id);tell({type:'b3-words-drop',id})}
    if(!f)return;
    const r=f.getBoundingClientRect();
    for(const item of list){
      if(!isWords(item)||held.has(item.id))continue;
      const x=item.points[0].x*innerWidth-r.left,y=item.points[0].y*innerHeight-r.top;
      // Dragged off the activity: the words are no longer cut at its edge.
      if(x<0||y<0||x>r.width||y>r.height){delete item.clip;continue}
      heldIn=f;held.set(item.id,{item,base:item.px,at:null});tell({type:'b3-words-pin',id:item.id,x,y});
    }
  }
  function place(entry,r){
    const {item,base,at}=entry;if(!at)return;
    item.points=[{x:(r.left+at.x)/innerWidth,y:(r.top+at.y)/innerHeight}];
    item.px=Math.max(3,Math.min(400,base*at.k));
    // Words scrolled past the edge of the activity do not show over the bars around it.
    item.clip={left:r.left,top:r.top,right:r.right,bottom:r.bottom};
  }
  function placeAll(){
    const f=frameEl();if(!f||!held.size)return;
    const r=f.getBoundingClientRect();for(const entry of held.values())place(entry,r);
    root.FTTAnnotate?.repaint?.();
  }
  function letGo(){for(const entry of held.values())delete entry.item.clip;held.clear();rectKey='';heldIn=null}
  if(typeof document!=='undefined'&&root.FTTAnnotate){
    root.FTTAnnotate.setWordsHolder?.(sync);
    root.addEventListener('message',event=>{
      const f=frameEl(),d=event.data;
      if(!f||event.source!==f.contentWindow||!d||d.type!=='b3-words-at'||!Array.isArray(d.list))return;
      for(const at of d.list.slice(0,200)){
        const entry=at&&held.get(at.id);
        if(entry&&Number.isFinite(at.x)&&Number.isFinite(at.y)&&Number.isFinite(at.k)&&at.k>0)entry.at={x:at.x,y:at.y,k:at.k};
      }
      placeAll();
    });
    // The activity itself moved or changed size (full screen, another window size).
    setInterval(()=>{
      if(document.hidden||!held.size)return;const r=frameEl()?.getBoundingClientRect();if(!r)return;
      const key=[r.left,r.top,r.width,r.height,innerWidth,innerHeight].map(Math.round).join();if(key!==rectKey){rectKey=key;placeAll()}
    },200);
    root.addEventListener('resize',placeAll);
    // Another activity, or none: let go. Stop sharing / Show to students keeps the same one open, and the words keep following it.
    document.addEventListener('classpointer:interactive',()=>{if(!heldIn||frameEl()!==heldIn)letGo()});
  }
  const api={frameAgent,frameCode:()=>';('+frameAgent.toString()+')();'};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ClassPointerInteractiveWords=api;
})(typeof window==='undefined'?globalThis:window);
