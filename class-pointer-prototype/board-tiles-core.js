'use strict';
// Class Pointer whiteboards: Hebrew word tiles and word boxes.
//
// The teacher types or pastes Hebrew (nikud kept) and the words become tiles. Every student gets their own board with
// the same tiles and boxes; a student drags a tile and it snaps into a word box. Nothing here talks to the network:
// student-boards.js sends the small "board-tile" messages and saves the positions with the rest of the board.
//
// Shapes (positions are 0..1 across and down the 16:9 board, and are the CENTER of a tile):
//   activity = {kind:'tiles', tiles:[{id:'t1',text:'וַיֹּאמֶר'}], boxes:[{id:'b1',label:'שורש'}], instruction:''}
//              and maybe style:{font,size:'large',color,bold}: how the words on the tiles look, the same on every student's board
//              and maybe source:[{mark:'ג',text:'…',part:[4,9]}]: the whole pesukim the words are from, written out above the tiles
//              (part = the first and last word this board is about; the other words are lighter, never left out)
//              and maybe trop on a tile and on a source: the very same words with their trop. Only for showing, and only when the
//              style says trop:true (tropColor = the color of the trop alone; left out = the color of the words)
//   state    = [{id:'t1', x, y, box:'b1' | ''}]   (drawing order: the last one is on top)
// The text of a tile is never part of the state, so a student can only move tiles, never change the words.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.ClassPointerTiles=api;
})(typeof window!=='undefined'?window:null,function(){
  const LIMITS={tiles:40,boxes:40,tileText:24,label:32,instruction:120,source:1500,passages:12,passage:1200};
  const FONT='"David Libre","Frank Ruehl CLM","Times New Roman",serif';
  // How the words look. Only what is not the usual look is kept. Red and green are not offered: they mean wrong and right.
  const STYLE={
    fonts:{david:FONT,frank:'"FrankRuehl","Frank Ruehl CLM","David Libre","Times New Roman",serif',miriam:'"Miriam","Miriam Libre","Arial Hebrew",Arial,sans-serif',sans:'Arial,"Segoe UI",sans-serif'},
    colors:[['#1f2937','Black'],['#1d4ed8','Blue'],['#7b1fa2','Purple'],['#795548','Brown']]
  };
  function cleanStyle(raw){
    if(!raw||typeof raw!=='object')return null;
    const out={};
    if(raw.font!=='david'&&Object.prototype.hasOwnProperty.call(STYLE.fonts,raw.font))out.font=raw.font;
    if(raw.size==='large')out.size='large';
    if(raw.color!==STYLE.colors[0][0]&&STYLE.colors.some(c=>c[0]===raw.color))out.color=raw.color;
    if(raw.bold===true)out.bold=true;
    if(raw.trop===true){out.trop=true;if(STYLE.colors.some(c=>c[0]===raw.tropColor))out.tropColor=raw.tropColor}
    // Left out = the nekudos show, so every board that was made before looks the same.
    if(raw.nekudos===false)out.nekudos=false;
    return Object.keys(out).length?out:null;
  }
  // The font of words with trop: Noto Serif Hebrew, which has a place for every trop mark (annotation-toolbar.js names the files).
  // The colored ones are the same font with only the trop in that color, so the words are drawn once and nothing can shift.
  const TROP_FONTS={'#1f2937':'FTT Trop Black','#1d4ed8':'FTT Trop Blue','#7b1fa2':'FTT Trop Purple','#795548':'FTT Trop Brown'};
  const tropFamily=style=>'"'+(TROP_FONTS[style?.tropColor]||'FTT Trop')+'",'+FONT;
  // Loads that font. Resolves false when it could not be loaded.
  async function loadTrop(style){
    if(typeof document==='undefined'||!document.fonts)return false;
    try{return(await document.fonts.load('20px "'+(TROP_FONTS[style?.tropColor]||'FTT Trop')+'"',String.fromCharCode(0x5d0,0x596))).length>0}catch(_){return false}
  }
  // Character classes are built from code numbers so no invisible character ever sits in this file.
  const cls=(flags,...r)=>new RegExp('['+r.map(([a,b])=>String.fromCharCode(a)+'-'+String.fromCharCode(b)).join('')+']',flags);
  const NIKUD=cls('',[0x591,0x5c7]);
  const HEBREW=cls('',[0x590,0x5ff]);
  const MAQAF=String.fromCharCode(0x5be),WORD=new RegExp('[^\\s'+MAQAF+']+'+MAQAF+'?|'+MAQAF,'g');
  // Control and direction-changing characters never belong in a tile (they could hide or flip the words).
  const UNSAFE=cls('g',[0,0x1f],[0x7f,0x9f],[0x200b,0x200f],[0x2028,0x202e],[0x2066,0x2069],[0xfeff,0xfeff]);
  const TROP=cls('g',[0x591,0x5af],[0x5bd,0x5bd],[0x5c0,0x5c0]);
  const ID=/^[tb][0-9]{1,3}$/;
  const clean=(text,max)=>String(text==null?'':text).replace(UNSAFE,'').replace(/\s+/g,' ').trim().slice(0,max);
  // Words with trop are taken only when they are the same words: without the trop, letter for letter the plain text.
  function cleanTrop(raw,text,max){
    if(typeof raw!=='string'||raw.length>max*2)return'';
    const value=clean(raw,max*2);return value&&value.replace(TROP,'')===text.replace(TROP,'')?value:'';
  }
  const round=n=>Math.round(n*1e4)/1e4;
  const unit=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1;

  // ---------- Teacher input: pasted Hebrew -> tiles ----------
  // Words are split on spaces. In "pre-split" mode a | inside a word cuts it into parts (ו|אמר|ו = three tiles).
  // In whole-word mode the | marks are ignored so the words stay whole. Never silently shortens a word.
  function parse(source,options={}){
    const text=String(source==null?'':source).replace(/[\t\n\r]/g,' ').replace(UNSAFE,'');
    if(!text.trim())return{error:'Type or paste the Hebrew words first.'};
    if(text.length>LIMITS.source)return{error:'That is too long. Please use up to '+LIMITS.source+' letters at a time.'};
    const presplit=options.presplit===true,tiles=[];
    for(const word of text.split(/\s+/).filter(Boolean)){
      const parts=presplit?word.split('|'):[word.replace(/\|/g,'')];
      for(const part of parts){
        const value=clean(part,LIMITS.tileText+1);
        if(!value)continue;
        if(value.length>LIMITS.tileText)return{error:'The word "'+value.slice(0,12)+'…" is too long for one tile (up to '+LIMITS.tileText+' characters).'};
        tiles.push({id:'t'+(tiles.length+1),text:value});
      }
    }
    if(!tiles.length)return{error:'Type or paste the Hebrew words first.'};
    if(tiles.length>LIMITS.tiles)return{error:'That makes '+tiles.length+' tiles. Please use up to '+LIMITS.tiles+' at a time.'};
    const labels=String(options.labels||'').split(/[,;]/).map(l=>clean(l,LIMITS.label)).filter(Boolean);
    const wanted=options.boxes==null||options.boxes===''?tiles.length:Math.floor(Number(options.boxes));
    if(!Number.isFinite(wanted)||wanted<0||wanted>LIMITS.boxes)return{error:'Choose between 0 and '+LIMITS.boxes+' boxes.'};
    const boxes=[];
    for(let i=0;i<wanted;i++)boxes.push({id:'b'+(i+1),label:labels.length?labels[i%labels.length]:''});
    return{activity:{kind:'tiles',tiles,boxes,instruction:clean(options.instruction,LIMITS.instruction)}};
  }

  // Anything that comes from the network or a saved file is checked here before it is used.
  function cleanActivity(raw){
    if(!raw||raw.kind!=='tiles'||!Array.isArray(raw.tiles)||!raw.tiles.length||raw.tiles.length>LIMITS.tiles)return null;
    const style=cleanStyle(raw.style),tiles=[],seen=new Set();
    for(const item of raw.tiles){
      if(!item||typeof item.id!=='string'||!ID.test(item.id)||item.id[0]!=='t'||seen.has(item.id))return null;
      const text=clean(item.text,LIMITS.tileText);
      if(!text)return null;
      const trop=style?.trop&&cleanTrop(item.trop,text,LIMITS.tileText);
      seen.add(item.id);tiles.push({id:item.id,text,...(trop?{trop}:{})});
    }
    const rawBoxes=Array.isArray(raw.boxes)?raw.boxes:[];
    if(rawBoxes.length>LIMITS.boxes)return null;
    const boxes=[],seenBox=new Set();
    for(const item of rawBoxes){
      if(!item||typeof item.id!=='string'||!ID.test(item.id)||item.id[0]!=='b'||seenBox.has(item.id))return null;
      seenBox.add(item.id);boxes.push({id:item.id,label:clean(item.label,LIMITS.label)});
    }
    const source=cleanSource(raw.source,!!style?.trop);
    return{kind:'tiles',tiles,boxes,instruction:clean(raw.instruction,LIMITS.instruction),...(source?{source}:{}),...(style?{style}:{})};
  }
  // The pesukim above the tiles. Words are never cut: too much text is no text at all, not half a pasuk.
  const sourceWords=text=>String(text||'').match(WORD)||[];
  function cleanSource(raw,sung){
    if(!Array.isArray(raw)||!raw.length||raw.length>LIMITS.passages)return null;
    const out=[];
    for(const item of raw){
      const text=clean(item?.text,LIMITS.passage+1),n=sourceWords(text).length;
      if(!n||text.length>LIMITS.passage)return null;
      const p=item.part,part=Array.isArray(p)&&p.length===2&&p.every(Number.isInteger)&&p[0]>=0&&p[0]<=p[1]&&p[1]<n&&(p[0]>0||p[1]<n-1)?[p[0],p[1]]:null;
      const trop=sung&&cleanTrop(item.trop,text,LIMITS.passage);
      out.push({mark:clean(item.mark,8),text,...(trop&&sourceWords(trop).length===n?{trop}:{}),...(part?{part}:{})});
    }
    return out;
  }

  // ---------- Layout: where the boxes are and where the tiles start ----------
  // Tiles wait in a tray in the top half, boxes fill the bottom half. Rows run right to left, like Hebrew.
  const TRAY={top:.15,bottom:.5},AREA={top:.54,bottom:.97};
  const sizeScale=count=>count<=10?1:count<=15?.8:count<=35?.62:.52;
  // The height of a tile and its font, as a fraction of the board width.
  const fontFraction=count=>.04*sizeScale(count);
  function letterCount(text){let n=0;for(const c of text)if(!NIKUD.test(c))n++;return n}
  // Used before anything can be measured (and in tests): about how wide a tile is, as a fraction of the board width.
  const estimateWidth=(text,count,grow=1)=>fontFraction(count)*grow*(Math.max(1,letterCount(text))*.62+1.1);
  // A long posuk gets more boxes in a row, so a word in a box never sits on the word above or below it.
  const GAP=.012,colsOf=n=>Math.min(n,n<=15?5:n<=35?7:8);
  const boxWidth=(cols,grow)=>Math.min(.19*grow,(.92-(cols-1)*GAP)/cols);
  const rowHeight=(rows,grow)=>grow===1?Math.min(.18,(AREA.bottom-AREA.top)/rows):Math.min(.18*grow,.36/rows);
  // ---------- A board with its pesukim on top ----------
  // The whole text first, then the tiles, then the boxes. Each gets the room it needs, in the largest letters that fit. Worked out from
  // the words only, so it is the same on every screen. fits:false = too much for one board (the picker then makes another board).
  const TEXT_TOP=.085,LINE=1.5*(16/9),TEXT_ROOM=.92,plans=new WeakMap();
  // [letters of the text, letters of the tiles], as a fraction of the board's width, largest first.
  const SIZES=[[.034,.042],[.03,.04],[.028,.038],[.026,.036],[.024,.036],[.024,.032],[.022,.032],[.022,.028],[.02,.028],[.02,.025],[.0185,.025]],LARGE=[[.034,.052],[.03,.048],[.026,.046],[.024,.042],[.022,.039]];
  const tileWide=(text,font)=>font*(Math.max(1,letterCount(text))*.62+1.1);
  // The lines of the text: each a list of {text, on, mark, tight}. on = this board is about this word. tight = no space after it (a maqaf).
  function sourceLines(source,font){
    const lines=[],space=.3*font;
    for(const item of source){
      let line=[],wide=0;
      const sung=item.trop?sourceWords(item.trop):[];
      const all=sourceWords(item.text).map((text,i)=>({text,...(sung[i]?{trop:sung[i]}:{}),on:!item.part||(i>=item.part[0]&&i<=item.part[1]),part:!!item.part,tight:text.endsWith(MAQAF)}));
      if(item.mark)all.unshift({text:item.mark+'.',mark:true,on:true});
      const width=w=>letterCount(w.text)*.56*font+(w.tight?0:space);
      // Words tied with a maqaf stay on one line.
      for(let i=0;i<all.length;){
        let j=i;while(all[j].tight&&j<all.length-1)j++;
        const run=all.slice(i,j+1),w=run.reduce((sum,x)=>sum+width(x),0);
        if(line.length&&wide+w>TEXT_ROOM){lines.push(line);line=[];wide=0}
        line.push(...run);wide+=w;i=j+1;
      }
      if(line.length)lines.push(line);
    }
    return lines;
  }
  function planOf(activity){
    if(!activity.source)return null;
    if(plans.has(activity))return plans.get(activity);
    let plan=null;
    for(const [text,font] of [...(activity.style?.size==='large'?LARGE:[]),...SIZES]){plan=planAt(activity,text,font);if(plan.fits)break}
    plans.set(activity,plan);return plan;
  }
  function planAt(activity,text,font){
    const lines=sourceLines(activity.source,text),end=TEXT_TOP+lines.length*text*LINE,tall=font*1.9*(16/9),n=activity.boxes.length;
    const tray=trayFrom(activity,font,end+.02),from=tray.y+tall/2+.018,room=.975-from;
    const wide=n?Math.max(...activity.tiles.map(t=>tileWide(t.text,font)))*.95:0;
    let cols=0,fits=false;
    for(const c of n?[5,6,7]:[]){
      cols=Math.min(n,c);
      if(Math.ceil(n/cols)*(tall+.058)<=room&&wide<=boxWidth(cols,1.1)+GAP){fits=true;break}
      if(cols===n)break;
    }
    if(!n)fits=room>.05;
    return{fits,lines,text,font,state:tray.state,cols,from,row:n?Math.min(Math.max(.19,tall+.07),Math.max(.02,room)/Math.ceil(n/cols)):0};
  }
  const fitsBoard=activity=>planOf(activity)?.fits!==false;
  // "Large" words: as much larger as this board has room for (up to 1.3 times), and never so large that words touch or a box
  // loses its name. Worked out from the words only, so it is the same on every screen.
  const grown=new WeakMap();
  function growOf(activity){
    if(activity.style?.size!=='large'||activity.source)return 1;
    if(!grown.has(activity))grown.set(activity,[1.3,1.25,1.2,1.15,1.1,1.05].find(g=>roomFor(activity,g))||1);
    return grown.get(activity);
  }
  function roomFor(activity,grow){
    const count=activity.tiles.length,n=activity.boxes.length,tall=fontFraction(count)*grow*1.9*(16/9);
    const last=trayRows(activity,grow).y;
    if(last>TRAY.bottom||last+tall/2>AREA.top-.01)return false;
    if(!n)return true;
    const cols=colsOf(n),wide=boxWidth(cols,grow)+GAP;
    return rowHeight(Math.ceil(n/cols),grow)>=tall+.03&&activity.tiles.every(t=>estimateWidth(t.text,count,grow)*.95<=wide);
  }

  function boxLayout(activity){
    const list=activity.boxes,n=list.length;
    if(!n)return[];
    const plan=planOf(activity),grow=growOf(activity),cols=plan?plan.cols:colsOf(n),gap=GAP,w=boxWidth(cols,plan?1.1:grow),rowH=plan?plan.row:rowHeight(Math.ceil(n/cols),grow),h=plan?Math.max(.02,rowH-.02):Math.min(.12*grow,rowH-.02);
    return list.map((box,i)=>{
      const row=Math.floor(i/cols),inRow=Math.min(cols,n-row*cols),col=i%cols;
      const rowWidth=inRow*w+(inRow-1)*gap,right=.5+rowWidth/2;
      const y=(plan?plan.from:AREA.top)+rowH*row+rowH/2;
      // ty = where a word stands in its box: with the pesukim on top a little above the middle, so the name fits under it, inside the box.
      return{id:box.id,label:box.label,w,h,x:right-w/2-col*(w+gap),y,...(plan?{ty:y-Math.max(0,h-fontOf(activity)*1.9*(16/9))/2+.006}:{})};
    });
  }
  // Where a filled box's name goes: {at, size} below the middle of the box, as a share of the board's height. null: no room.
  function labelRoom(activity){
    const n=activity.boxes.length;if(!n)return null;
    const plan=planOf(activity),grow=growOf(activity),tall=fontOf(activity)*1.9*(16/9);
    // With the pesukim on top the name has its place inside the box, under the word.
    if(plan){const h=plan.row-.02,spare=h-tall-.006;return spare<.014?null:{at:h/2-spare/2,size:Math.min(spare*.85,.032)}}
    const room=rowHeight(Math.ceil(n/colsOf(n)),grow)-tall;
    return room<.03?null:{at:tall/2+Math.min(room,.045)/2+.002,size:Math.min(room*.72,.034)};
  }
  const homeState=activity=>planOf(activity)?.state||trayRows(activity,growOf(activity)).state;
  // The height of the letters on the tiles of this board, as a fraction of its width.
  const fontOf=activity=>planOf(activity)?.font||fontFraction(activity.tiles.length)*growOf(activity);
  function trayFrom(activity,font,top){
    const th=font*1.9*(16/9),state=[];let right=.96,y=top+th/2;
    for(const tile of activity.tiles){
      const w=tileWide(tile.text,font);
      if(right-w<.04&&right<.96){right=.96;y+=th+GAP}
      state.push({id:tile.id,x:round(right-w/2),y:round(Math.min(1,y)),box:''});right-=w+GAP;
    }
    return{state,y};
  }
  function trayRows(activity,grow){
    const count=activity.tiles.length,th=fontFraction(count)*grow*1.9*(16/9),gap=GAP;
    const state=[];let right=.96,y=TRAY.top+th/2;
    for(const tile of activity.tiles){
      const w=estimateWidth(tile.text,count,grow);
      if(right-w<.04&&right<.96){right=.96;y+=th+gap}
      state.push({id:tile.id,x:round(right-w/2),y:round(Math.min(TRAY.bottom,y)),box:''});
      right-=w+gap;
    }
    return{state,y};
  }
  const defaultState=activity=>activity?homeState(activity):null;

  // ---------- State checks ----------
  function cleanTile(activity,raw){
    if(!raw||typeof raw.id!=='string'||!activity.tiles.some(t=>t.id===raw.id)||!unit(raw.x)||!unit(raw.y))return null;
    const box=raw.box==null||raw.box===''?'':String(raw.box);
    if(box&&!activity.boxes.some(b=>b.id===box))return null;
    // A tile that is in a box always sits in the middle of that box, whatever place was sent.
    if(box){const at=boxLayout(activity).find(b=>b.id===box);if(at)return{id:raw.id,x:round(at.x),y:round(at.ty??at.y),box}}
    return{id:raw.id,x:round(raw.x),y:round(raw.y),box};
  }
  // A saved or received list of tile places: only real tiles, each once, one tile per box; anything missing starts at home.
  function cleanState(activity,raw){
    if(!activity)return null;
    const home=homeState(activity),out=[],seen=new Set(),used=new Set();
    if(Array.isArray(raw))for(const item of raw.slice(0,LIMITS.tiles)){
      const tile=cleanTile(activity,item);
      if(!tile||seen.has(tile.id))continue;
      if(tile.box){if(used.has(tile.box))tile.box='';else used.add(tile.box)}
      seen.add(tile.id);out.push(tile);
    }
    for(const tile of home)if(!seen.has(tile.id))out.push(tile);
    return out;
  }
  // One tile moved. Returns the new list (the tile is now on top), or null when it is not allowed:
  // a box can hold only one tile.
  function move(activity,state,raw){
    if(!activity||!Array.isArray(state))return null;
    const tile=cleanTile(activity,raw);if(!tile)return null;
    if(tile.box&&state.some(t=>t.box===tile.box&&t.id!==tile.id))return null;
    return state.filter(t=>t.id!==tile.id).concat(tile);
  }

  // ---------- Check answers ----------
  // A result = {marks:{b1:true,b2:false}, right, total, tries, first}. The teacher's page works it out and sends it to the one
  // student whose board it is: which of HIS boxes are right, never what belongs in them.
  const isFull=(activity,state)=>!!activity&&activity.boxes.length>0&&Array.isArray(state)&&activity.boxes.every(b=>state.some(t=>t.box===b.id));
  function cleanResult(activity,raw){
    if(!activity||!raw||typeof raw!=='object'||!raw.marks||typeof raw.marks!=='object')return null;
    const total=activity.boxes.length,count=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max,marks={};
    if(raw.total!==total||!count(raw.right,0,total)||!count(raw.first,0,total)||!count(raw.tries,1,9999))return null;
    for(const b of activity.boxes)if(typeof raw.marks[b.id]==='boolean')marks[b.id]=raw.marks[b.id];
    return{marks,right:raw.right,total,tries:raw.tries,first:raw.first};
  }
  // A word was moved: the boxes it left and entered are no longer checked. The score of the last check stays.
  function unmark(result,boxes){
    if(!result||!boxes.some(id=>id in result.marks))return result;
    const marks={...result.marks};for(const id of boxes)delete marks[id];
    return{...result,marks};
  }

  // ---------- Size, hit test, snapping ----------
  let measurer=null;
  const fontCss=(px,style)=>(style?.bold?'700 ':'400 ')+px+'px '+(style?.sung?tropFamily(style):STYLE.fonts[style?.font]||FONT);
  // What is drawn for a word (a tile, or a word of the pesukim), and in which look: with its trop when the board shows trop and the
  // word has it, otherwise exactly as always.
  const sungOf=(activity,word)=>activity.style?.trop&&word.trop||'';
  // Without nekudos only what is drawn changes: the letters as in a sefer Torah (no vowels, no dagesh, no shin or sin dot), with the
  // trop when it is on. The words on the board keep every mark. (The same rule is in board-source-core.js.)
  const NEKUDOS=cls('g',[0x5b0,0x5bc],[0x5bf,0x5bf],[0x5c1,0x5c2],[0x5c7,0x5c7]),METEG=cls('g',[0x5bd,0x5bd]),JOINED=cls('g',[0xfb1d,0xfb4e]);
  const bareOf=(text,sung)=>{const bare=text.replace(JOINED,x=>x.normalize('NFD')).replace(NEKUDOS,'');return(sung?bare:bare.replace(METEG,''))||text};
  const drawnOf=(activity,word)=>{const sung=sungOf(activity,word),text=sung||word.text||'';return activity.style?.nekudos===false?bareOf(text,!!sung):text};
  const labelOf=(activity,box)=>activity.style?.nekudos===false?bareOf(box.label,false):box.label;
  const lookOf=(activity,word)=>sungOf(activity,word)?{...activity.style,sung:true}:activity.style;
  function measure(text,fontPx,ctx,style){
    let c=ctx;
    if(!c&&typeof document!=='undefined'){measurer=measurer||document.createElement('canvas').getContext('2d');c=measurer}
    if(!c||typeof c.measureText!=='function')return null;
    c.font=fontCss(fontPx,style);return c.measureText(text).width;
  }
  // The size of one tile in pixels on a board w wide.
  function tileSize(activity,tile,w,ctx){
    const word=typeof tile==='string'?{text:tile}:tile,text=word.text;
    const font=fontOf(activity)*w,width=measure(drawnOf(activity,word),font,ctx,lookOf(activity,word));
    const textWidth=width==null?tileWide(text,fontOf(activity))*w-font*1.1:width;
    return{w:Math.max(font*1.7,textWidth+font*1.1),h:font*1.9,font};
  }
  // The tile under a point (0..1) on a board of w by h pixels, topmost first.
  function tileAt(activity,state,p,w,h,ctx){
    if(!activity||!state)return null;
    const lookup=new Map(activity.tiles.map(t=>[t.id,t]));
    for(let i=state.length-1;i>=0;i--){
      const t=state[i],info=lookup.get(t.id);if(!info)continue;
      const s=tileSize(activity,info,w,ctx);
      if(Math.abs(p.x*w-t.x*w)<=s.w/2&&Math.abs(p.y*h-t.y*h)<=s.h/2)return t;
    }
    return null;
  }
  // Which free box a dropped tile snaps into (its middle is inside the box), or ''.
  function boxFor(activity,state,id,x,y){
    for(const box of boxLayout(activity)){
      if(Math.abs(x-box.x)<=box.w/2&&Math.abs(y-box.y)<=box.h/2+.02&&!state.some(t=>t.box===box.id&&t.id!==id))return box;
    }
    return null;
  }
  // Where a dropped tile ends up: in the box when it snaps (centered), else where it was let go. If it was dropped on a
  // box that already holds a tile it goes back where it came from.
  function drop(activity,state,id,x,y,from){
    const box=boxFor(activity,state,id,x,y);
    if(box)return{id,x:round(box.x),y:round(box.ty??box.y),box:box.id};
    const full=boxLayout(activity).some(b=>Math.abs(x-b.x)<=b.w/2&&Math.abs(y-b.y)<=b.h/2+.02);
    if(full&&from)return{id,x:from.x,y:from.y,box:from.box&&!state.some(t=>t.box===from.box&&t.id!==id)?from.box:''};
    return{id,x:round(Math.min(1,Math.max(0,x))),y:round(Math.min(1,Math.max(0,y))),box:''};
  }

  // ---------- Drawing ----------
  function roundRect(ctx,x,y,w,h,r){
    ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();
  }
  // A box name that is wider than its box goes on two lines, split where the longer line is shortest.
  function labelLines(label,width,max){
    const parts=label.split(' ');
    if(parts.length<2||width(label)<=max)return[label];
    let best=null;
    for(let i=1;i<parts.length;i++){
      const lines=[parts.slice(0,i).join(' '),parts.slice(i).join(' ')],w=Math.max(width(lines[0]),width(lines[1]));
      if(!best||w<best.w)best={w,lines};
    }
    return best.lines;
  }
  // The pesukim above the tiles: every word, in the order of the sefer. When the board is about part of a pasuk, that part stands
  // out (dark on yellow, with a line under it) and the rest is lighter.
  function paintSource(ctx,w,h,activity,plan){
    const right=(1-(1-TEXT_ROOM)/2)*w;
    ctx.textAlign='right';ctx.direction='rtl';
    plan.lines.forEach((line,row)=>{
      let px=plan.text*w;const y=(TEXT_TOP+(row+.5)*plan.text*LINE)*h,style={font:activity.style?.font,bold:false};
      const pen=x=>{ctx.font=fontCss(px,sungOf(activity,x)?{...lookOf(activity,x),bold:false}:style)},say=x=>drawnOf(activity,x);
      const wide=()=>{pen({});const space=ctx.measureText(' ').width;return line.map((x,i)=>({x,w:(pen(x),ctx.measureText(say(x)).width),gap:x.tight||i===line.length-1?0:space}))};
      let list=wide();const total=list.reduce((sum,b)=>sum+b.w+b.gap,0);
      // A font that is wider than usual: this line a little smaller, so no word is ever cut off.
      if(total>TEXT_ROOM*w){px*=TEXT_ROOM*w/total;list=wide()}
      let at=right;
      list.forEach(({x,w:own,gap},i)=>{
        const lit=x.part&&x.on,join=lit&&line[i+1]?.on?gap:0;
        if(lit){ctx.fillStyle='#fef3c7';ctx.fillRect(at-own-join,y-px*.72,own+join,px*1.44);ctx.fillStyle='#d97706';ctx.fillRect(at-own-join,y+px*.66,own+join,Math.max(1.5,px*.07))}
        ctx.fillStyle=x.mark?'#1d4ed8':x.on?'#1f2937':'#64748b';pen(x);ctx.fillText(say(x),at,y);at-=own+gap;
      });
    });
    ctx.textAlign='center';
  }
  // marks (after Check answers): {box id: right or not}. A word in a checked box gets a green edge and ✓, or a red edge and ✗.
  function paint(ctx,w,h,activity,state,marks){
    if(!activity)return;
    const plan=planOf(activity);
    ctx.save();
    ctx.direction='rtl';ctx.textAlign='center';ctx.textBaseline='middle';
    if(activity.instruction){
      ctx.fillStyle='#59667c';ctx.font='600 '+Math.max(9,h*(plan?.042:.05))+'px Arial, sans-serif';
      ctx.fillText(activity.instruction,w/2,h*(plan?.046:.07),w*.92);
    }
    if(plan)paintSource(ctx,w,h,activity,plan);
    const occupied=new Set((state||[]).map(t=>t.box).filter(Boolean));
    // A box that holds a word shows its name in small letters under the word, when the rows leave room for it.
    const under=labelRoom(activity);
    for(const box of boxLayout(activity)){
      const x=(box.x-box.w/2)*w,y=(box.y-box.h/2)*h,bw=box.w*w,bh=box.h*h;
      roundRect(ctx,x,y,bw,bh,Math.min(bw,bh)*.14);
      ctx.fillStyle=occupied.has(box.id)?'#ecfdf5':'#eff6ff';ctx.fill();
      ctx.setLineDash(occupied.has(box.id)?[]:[7,5]);ctx.lineWidth=2;ctx.strokeStyle=occupied.has(box.id)?'#10b981':'#60a5fa';ctx.stroke();ctx.setLineDash([]);
      if(box.label&&!occupied.has(box.id)){
        const size=Math.max(9,plan?Math.min(bh*.3,h*.036):bh*.26);
        ctx.fillStyle='#64748b';ctx.font='600 '+size+'px '+FONT;ctx.direction=HEBREW.test(box.label)?'rtl':'ltr';
        const lines=labelLines(labelOf(activity,box),text=>ctx.measureText(text).width,bw*.9);
        lines.forEach((line,i)=>ctx.fillText(line,box.x*w,box.y*h+(i-(lines.length-1)/2)*size*1.1,bw*.9));
        ctx.direction='rtl';
      }else if(box.label&&under){
        const size=Math.min(under.size*h,w*.0135);
        ctx.fillStyle='#475569';ctx.font='600 '+size+'px '+FONT;ctx.direction=HEBREW.test(box.label)?'rtl':'ltr';
        ctx.fillText(labelOf(activity,box),box.x*w,(box.y+under.at)*h,bw);
        ctx.direction='rtl';
      }
    }
    const lookup=new Map(activity.tiles.map(t=>[t.id,t]));
    for(const tile of state||[]){
      const info=lookup.get(tile.id);if(!info)continue;
      const s=tileSize(activity,info,w,ctx),x=tile.x*w-s.w/2,y=tile.y*h-s.h/2;
      ctx.save();ctx.shadowColor='rgba(15,23,42,.28)';ctx.shadowBlur=s.font*.22;ctx.shadowOffsetY=s.font*.07;
      roundRect(ctx,x,y,s.w,s.h,s.font*.28);ctx.fillStyle='#ffffff';ctx.fill();ctx.restore();
      roundRect(ctx,x,y,s.w,s.h,s.font*.28);const checked=tile.box&&marks&&typeof marks[tile.box]==='boolean'?marks[tile.box]:null;
      ctx.lineWidth=checked===null?2:4;ctx.strokeStyle=checked===false?'#dc2626':checked?'#15803d':tile.box?'#10b981':'#2563eb';ctx.stroke();
      ctx.fillStyle=activity.style?.color||STYLE.colors[0][0];ctx.font=fontCss(s.font,lookOf(activity,info));
      ctx.direction=HEBREW.test(info.text)?'rtl':'ltr';ctx.fillText(drawnOf(activity,info),tile.x*w,tile.y*h+s.font*.04,s.w);
      if(checked!==null){
        // On the top edge of its own tile, at the left (Hebrew words start at the right).
        const r=s.font*.34,cx=x+r*.35,cy=y+r*.1;
        ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=checked?'#15803d':'#dc2626';ctx.fill();
        ctx.strokeStyle='#ffffff';ctx.lineWidth=Math.max(1.5,r*.3);ctx.lineCap='round';ctx.beginPath();
        if(checked){ctx.moveTo(cx-r*.45,cy+r*.02);ctx.lineTo(cx-r*.1,cy+r*.38);ctx.lineTo(cx+r*.48,cy-r*.36)}
        else{ctx.moveTo(cx-r*.36,cy-r*.36);ctx.lineTo(cx+r*.36,cy+r*.36);ctx.moveTo(cx+r*.36,cy-r*.36);ctx.lineTo(cx-r*.36,cy+r*.36)}
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Loads the bundled Hebrew font (David Libre, SIL Open Font License) once; calls done() when it is ready so the
  // board can paint again. The board works with a fallback font until then.
  let fontState=null;const fontWaits=[];
  function loadFont(done){
    if(typeof document==='undefined'||typeof FontFace==='undefined'||!document.fonts)return;
    if(fontState==='ready'){return}
    if(typeof done==='function')fontWaits.push(done);
    if(fontState==='loading')return;
    fontState='loading';
    let base='';
    try{
      const own=document.currentScript?.src||Array.from(document.scripts).map(s=>s.src).find(src=>/board-tiles-core\.js/.test(src))||'';
      base=own?new URL('fonts/DavidLibre-Regular.ttf',own).href:'';
    }catch(_){base=''}
    if(!base){fontState=null;fontWaits.length=0;return}
    const face=new FontFace('David Libre','url('+base+')',{weight:'400'});
    face.load().then(loaded=>{document.fonts.add(loaded);fontState='ready';for(const run of fontWaits.splice(0))run()},()=>{fontState=null;fontWaits.length=0});
  }

  // ---------- Dragging one tile with the mouse, a pen or a finger ----------
  // io: activity() -> activity|null, state() -> list|null, size() -> {w,h} in pixels, apply(op) applies the change
  // and sends it, redraw(). Points p are 0..1. Returns {down, move, up, active}. Works the same for a student's own
  // board and for the teacher's large view of one student's board.
  function dragger(io){
    let grab=null,last=0;
    const clamp=v=>Math.min(1,Math.max(0,v));
    function put(tile){io.apply({type:'board-tile',tile})}
    return{
      active:()=>!!grab,
      // Is there a tile under this point? (Nothing is moved.)
      hit(p){const activity=io.activity(),state=io.state();if(!activity||!state)return false;const {w,h}=io.size();return !!tileAt(activity,state,p,w,h)},
      down(p){
        const activity=io.activity(),state=io.state();if(!activity||!state)return false;
        const {w,h}=io.size(),tile=tileAt(activity,state,p,w,h);if(!tile)return false;
        grab={id:tile.id,dx:tile.x-p.x,dy:tile.y-p.y,from:{x:tile.x,y:tile.y,box:tile.box}};
        // Picking a tile up frees its box straight away and puts it on top.
        put({id:tile.id,x:tile.x,y:tile.y,box:''});io.redraw();return true;
      },
      move(p,final){
        if(!grab)return;
        if(!final&&Date.now()-last<70)return;
        last=Date.now();
        put({id:grab.id,x:clamp(p.x+grab.dx),y:clamp(p.y+grab.dy),box:''});
      },
      up(p){
        if(!grab)return;
        const g=grab;grab=null;
        const activity=io.activity(),state=io.state();if(!activity||!state)return;
        const at=state.find(t=>t.id===g.id)||{x:g.from.x,y:g.from.y};
        const x=p?clamp(p.x+g.dx):at.x,y=p?clamp(p.y+g.dy):at.y;
        put(drop(activity,state,g.id,x,y,g.from));io.redraw();
      },
      cancel(){
        if(!grab)return;const g=grab;grab=null;
        put({id:g.id,x:g.from.x,y:g.from.y,box:g.from.box});io.redraw();
      }
    };
  }

  return{LIMITS,FONT,STYLE,fitsBoard,planOf,sourceWords,cleanStyle,cleanTrop,tropFamily,loadTrop,drawnOf,labelOf,growOf,parse,cleanActivity,defaultState,labelRoom,cleanState,cleanTile,move,isFull,cleanResult,unmark,boxLayout,tileSize,tileAt,boxFor,drop,labelLines,paint,loadFont,dragger,estimateWidth,letterCount};
});
