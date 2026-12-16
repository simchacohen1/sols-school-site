'use strict';
/* Class Pointer "Interactive": words typed with the Text tool stay on the activity's page when it is zoomed or scrolled.
   The activity (a workbook, for example) zooms and scrolls inside its own locked frame, so the teacher's page cannot see it happen.
   Two halves:
   - frameAgent runs INSIDE the teacher's frame (interactive-mode.js puts its text in the activity). It is told a spot, finds the page
     under it, and reports where that spot is and how much bigger or smaller the page has become. It reads positions only: it
     changes nothing in the activity, and tells nothing but numbers.
   - the rest runs on the teacher's page: it moves and sizes the typed words (annotation-toolbar.js, marks with `px`) to match.
   Only words do this; nothing is stored and nothing is sent to the boys.
   The activity may be shown enlarged (interactive-fit.js makes its page fill the width). Inside the frame nothing knows about that, so
   spots are turned into the activity's own pixels on the way in, and back into the screen's on the way out. */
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
  const held=new Map();   // mark id -> {item, base (its letter size when it was placed), zoom (how enlarged the activity was then), at}
  const frameEl=()=>document.querySelector('#cpInteractive:not([hidden]) iframe.cpia-frame');
  const zoomOf=f=>root.ClassPointerInteractiveFit?.scaleOf(f)||1;
  // How enlarged the activity is under a spot of the window (1: not over it). New words are made that much bigger, like its own words.
  function scaleAt(x,y){
    const f=frameEl();if(!f)return 1;const r=f.getBoundingClientRect();
    return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom?zoomOf(f):1;
  }
  const isWords=item=>!!item&&item.tool==='text'&&Number.isFinite(item.px);
  let rectKey='',heldIn=null;   // heldIn: the frame the held words sit on
  function tell(message){try{frameEl()?.contentWindow.postMessage(message,'*')}catch(_){}}
  const drop=id=>{held.delete(id);tell({type:'b3-words-drop',id})};
  // The marks on the screen changed: hold on to new words that sit on the activity. Words that are gone (erased, or changed into
  // new ones) keep following the page for a while too: Undo brings them back, and then they belong where the page is now.
  function sync(list){
    follow();
    const f=frameEl(),now=new Map(list.map(item=>[item.id,item])),gone=[];
    for(const [id,entry] of held){if(now.has(id))entry.item=now.get(id);else if(entry.item.typing)drop(id);else gone.push(id)}
    while(gone.length&&(gone.length>60||held.size>150))drop(gone.shift());
    if(!f)return;
    const r=f.getBoundingClientRect(),zoom=zoomOf(f);
    for(const item of list){
      if(!isWords(item)||held.has(item.id))continue;
      const x=item.points[0].x*innerWidth-r.left,y=item.points[0].y*innerHeight-r.top;
      // Dragged off the activity: the words are no longer cut at its edge.
      if(x<0||y<0||x>r.width||y>r.height){delete item.clip;continue}
      heldIn=f;watch(f);held.set(item.id,{item,base:item.px,zoom,at:null});tell({type:'b3-words-pin',id:item.id,x:x/zoom,y:y/zoom});
    }
  }
  function place(entry,r,zoom){
    const {item,base,at}=entry;if(!at)return;
    item.points=[{x:(r.left+at.x*zoom)/innerWidth,y:(r.top+at.y*zoom)/innerHeight}];
    item.px=Math.max(3,Math.min(400,base*at.k*zoom/entry.zoom));
    // Words scrolled past the edge of the activity do not show over the bars around it.
    item.clip={left:r.left,top:r.top,right:r.right,bottom:r.bottom};
  }
  function placeAll(){
    const f=frameEl();if(!f||!held.size)return;
    const r=f.getBoundingClientRect(),zoom=zoomOf(f);for(const entry of held.values())place(entry,r,zoom);
    root.FTTAnnotate?.repaint?.(true);
  }
  // The activity itself moved or changed size (a row of names or a notice above it, full screen, another window size): the words go
  // with it before the screen is painted again. They used to follow up to 200 ms later, and a tap in between hit the wrong words.
  function follow(){
    if(!held.size)return;const f=frameEl(),r=f?.getBoundingClientRect();if(!r)return;
    const key=[r.left,r.top,r.width,r.height,innerWidth,innerHeight,zoomOf(f)*1000].map(v=>Math.round(v*10)).join();if(key!==rectKey){rectKey=key;placeAll()}
  }
  let looking=0,sizes=null;
  function watch(f){
    if(typeof root.requestAnimationFrame!=='function')return;
    if(!looking){const each=()=>{looking=0;if(!held.size)return;follow();looking=root.requestAnimationFrame(each)};looking=root.requestAnimationFrame(each)}
    if(sizes?.f!==f&&root.ResizeObserver){sizes?.ro.disconnect();sizes={f,ro:new root.ResizeObserver(follow)};sizes.ro.observe(f)}
  }
  function letGo(){for(const entry of held.values())delete entry.item.clip;held.clear();rectKey='';heldIn=null;sizes?.ro.disconnect();sizes=null}
  if(typeof document!=='undefined'&&root.FTTAnnotate){
    root.FTTAnnotate.setWordsHolder?.(sync,scaleAt);
    root.addEventListener('message',event=>{
      const f=frameEl(),d=event.data;
      if(!f||event.source!==f.contentWindow||!d||d.type!=='b3-words-at'||!Array.isArray(d.list))return;
      for(const at of d.list.slice(0,200)){
        const entry=at&&held.get(at.id);
        if(entry&&Number.isFinite(at.x)&&Number.isFinite(at.y)&&Number.isFinite(at.k)&&at.k>0)entry.at={x:at.x,y:at.y,k:at.k};
      }
      placeAll();
    });
    setInterval(()=>{if(!document.hidden)follow()},200);   // in case the browser is too busy for the look before each painting
    root.addEventListener('resize',placeAll);
    // Another activity, or none: let go. Stop sharing / Show to students keeps the same one open, and the words keep following it.
    document.addEventListener('classpointer:interactive',()=>{if(!heldIn||frameEl()!==heldIn)letGo()});
  }
  const api={frameAgent,frameCode:()=>';('+frameAgent.toString()+')();'};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ClassPointerInteractiveWords=api;
})(typeof window==='undefined'?globalThis:window);
