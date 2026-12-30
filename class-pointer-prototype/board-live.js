'use strict';
// Class Pointer: a Hebrew tiles activity that works on the teacher's OWN whiteboard (teacher's page only).
//
// On the whiteboard it is a picture like any other, so it can be moved, resized, layered, undone and saved, and students who watch
// the whiteboard see it exactly as they see a picture: no whiteboard opens for them, and nothing but the picture leaves this page.
// What makes it work is kept here, under the picture's own fingerprint: the words, where each one is, the last check and the answers.
// A word that is moved makes a new picture in the place of the old one, so Undo brings back the old picture and with it the old places.
// The answers are never drawn, sent, or saved with the whiteboard. After a reload of this browser tab the activity still works; a
// whiteboard that is opened from My files on another day shows it as a still picture.
(function(root){
  const Tiles=root.ClassPointerTiles,Posuk=root.ClassPointerPosuk,C=root.ClassPointerCore;
  if(!Tiles||!C)return;
  const WIDTH=1280,HEIGHT=720,STORE='classPointer_live_tiles_v1',KEEP=60,known=new Map();
  try{for(const [ref,s] of JSON.parse(sessionStorage.getItem(STORE)||'[]')){const act=Tiles.cleanActivity(s.act);if(act)known.set(ref,{act,tiles:Tiles.cleanState(act,s.tiles),result:Tiles.cleanResult(act,s.result),answers:s.answers||null})}}catch(_){}
  // The words are drawn as a picture, so the font of words with trop is fetched before the first one is moved.
  for(const s of known.values())if(s.act.style?.trop)void Tiles.loadTrop(s.act.style);
  let saving=0;
  function remember(){
    clearTimeout(saving);
    saving=setTimeout(()=>{try{sessionStorage.setItem(STORE,JSON.stringify([...known].slice(-KEEP)))}catch(_){}},400);
  }
  function paint(canvas,s){
    if(canvas.width!==WIDTH){canvas.width=WIDTH;canvas.height=HEIGHT}
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,WIDTH,HEIGHT);
    Tiles.paint(ctx,WIDTH,HEIGHT,s.act,s.tiles,s.result?.marks);
  }
  // Keeps one moment of an activity and gives the picture of it, or '' when the picture would be too big.
  function keep(s){
    const canvas=document.createElement('canvas');paint(canvas,s);let image='';
    for(const quality of [.9,.8,.65,.5]){image=canvas.toDataURL('image/jpeg',quality);if(image.length<=C.PICTURE_MAX_CHARS-2000)break}
    canvas.width=0;if(image.length>C.PICTURE_MAX_CHARS-2000)return'';
    const ref=C.pictureRef(image);known.delete(ref);known.set(ref,{act:s.act,tiles:s.tiles,result:s.result||null,answers:s.answers||null});
    while(known.size>400)known.delete(known.keys().next().value);
    remember();return image;
  }
  const get=ref=>known.get(ref)||null;
  // Is there a word under this point of the activity (0 to 1)?
  const wordAt=(s,p)=>!!Tiles.tileAt(s.act,s.tiles,p,WIDTH,HEIGHT);
  // Moving one word. work.state changes as the word moves; the kept moment stays as it was until keep(work.state).
  function begin(s,p,redraw){
    const work={state:{...s}};
    const drag=Tiles.dragger({activity:()=>work.state.act,state:()=>work.state.tiles,size:()=>({w:WIDTH,h:HEIGHT}),redraw,apply:op=>{
      const was=work.state.tiles.find(t=>t.id===op.tile.id)?.box||'',tiles=Tiles.move(work.state.act,work.state.tiles,op.tile);if(!tiles)return;
      const now=tiles.find(t=>t.id===op.tile.id).box,boxes=[was,now].filter(Boolean);
      work.state={...work.state,tiles,result:boxes.length?Tiles.unmark(work.state.result,boxes):work.state.result};redraw();
    }});
    if(!drag.down(p))return null;
    work.move=q=>drag.move(q,false);work.end=q=>q?drag.up(q):drag.cancel();return work;
  }
  // ✓ Check answers: which boxes are right, never what belongs in the others. No score is written anywhere.
  function check(s){
    const made=s.answers&&Posuk?Posuk.score(s.answers,s.tiles):null;
    return made?{...s,result:{...made,tries:(s.result?.tries||0)+1,first:s.result?s.result.first:made.right}}:null;
  }
  // ↩ Try again: the wrong words go back up.
  function again(s){
    const wrong=s.tiles.filter(t=>t.box&&s.result?.marks[t.box]===false);if(!wrong.length)return null;
    let tiles=s.tiles,result=s.result;
    for(const home of Tiles.defaultState(s.act))if(wrong.some(t=>t.id===home.id))tiles=Tiles.move(s.act,tiles,home)||tiles;
    result=Tiles.unmark(result,wrong.map(t=>t.box));return{...s,tiles,result};
  }
  root.ClassPointerLiveTiles={keep,get,paint,wordAt,begin,check,again};

  // ---------- The buttons, in the top row beside 🔤 Hebrew tiles, only while the page on the whiteboard has an activity ----------
  function bar(){
    const beside=document.getElementById('cpHebrewTiles');if(!beside)return;
    const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n};
    const box=el('span','cp-live-tiles'),go=el('button','cp-live-tiles-btn','✓ Check answers'),back=el('button','cp-live-tiles-btn','↩ Try again'),note=el('span','cp-live-tiles-note');
    go.type=back.type='button';back.title='The wrong words go back up';note.setAttribute('role','status');box.append(go,back,note);box.hidden=true;beside.after(box);
    const Pdf=()=>root.ClassPointerPdf,now=()=>beside.hidden||!Pdf()?.isBoardOpen?.()?null:Pdf().liveActivity?.()||null;
    const set=(node,key,value)=>{if(node[key]!==value)node[key]=value};
    function update(){
      const on=now();set(box,'hidden',!on);if(!on)return;
      const s=on.state,full=Tiles.isFull(s.act,s.tiles),r=s.result,fresh=!!r&&s.act.boxes.every(b=>b.id in r.marks);
      set(go,'hidden',!s.answers);set(go,'disabled',!full||fresh);set(go,'title',full?'See how many are right':'First put a word in every box');
      set(back,'hidden',!r||!Object.values(r.marks).includes(false));
      set(note,'textContent',!r?'':fresh?(r.right===r.total?'🎉 All '+r.total+' right!':r.right+' of '+r.total+' right'):'Last check: '+r.right+' of '+r.total);
    }
    const act=change=>async()=>{const on=now(),next=on&&change(on.state);if(next)await Pdf().changeLive(on.id,next);update()};
    go.addEventListener('click',act(check));back.addEventListener('click',act(again));
    document.addEventListener('class-pointer-live-tiles',update);setInterval(update,500);
  }
  if(typeof document!=='undefined'&&document.getElementById){if(document.readyState==='complete')bar();else root.addEventListener('load',bar)}
})(typeof window!=='undefined'?window:globalThis);
