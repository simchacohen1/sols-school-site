'use strict';
// Class Pointer whiteboards: words from a sefer, for a board. Plain logic only (no page, no network), so tests can check it.
//
//   a pick   = {kind:'pasuk'|'mishnah', book, bookHebrew, perek, nums:[3,4], texts:{3:'…',4:'…'}, part:[from,to] | null}
//              part (one pasuk or mishnah only) = the first and last word of a phrase the teacher chose
//   a board  = {title, items:[{n, mark, text}]}
//   a page   = {title, size, lines:[{text, y, block, soft}]}   (y and size are fractions of the board; size is the letter height
//              as a fraction of the board's WIDTH). A board whose words do not fit in readable letters becomes several pages.
//
// The words are never changed: a page holds exactly the words that were picked, in the order of the sefer.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.ClassPointerSource=api;
})(typeof window!=='undefined'?window:null,function(){
  const MAQAF=String.fromCharCode(0x5be),DASH=String.fromCharCode(0x2013);
  const order=nums=>[...new Set(nums)].filter(n=>Number.isInteger(n)&&n>0).sort((a,b)=>a-b);
  // 3,4,5,8 -> [[3,5],[8,8]]
  function runs(nums){
    const out=[];
    for(const n of order(nums)){const last=out[out.length-1];if(last&&n===last[1]+1)last[1]=n;else out.push([n,n])}
    return out;
  }
  // One tap adds or takes away a pasuk; the second tap of a range adds everything between (whichever end was tapped first).
  function tap(nums,n,from){
    if(Number.isInteger(from)&&from>0){const [a,b]=[Math.min(from,n),Math.max(from,n)];return order(nums.concat(Array.from({length:b-a+1},(_,i)=>a+i)))}
    return nums.includes(n)?order(nums.filter(x=>x!==n)):order(nums.concat(n));
  }
  // The words of a pasuk with their spacing: a maqaf ends a word and no space comes after it.
  const words=text=>String(text||'').match(new RegExp('[^\\s'+MAQAF+']+'+MAQAF+'?|'+MAQAF,'g'))||[];
  const join=list=>list.reduce((out,w)=>out+(out&&!out.endsWith(MAQAF)?' ':'')+w,'');
  function phrase(text,part){
    const list=words(text);
    if(!part)return String(text||'').replace(/\s+/g,' ').trim();
    const a=Math.max(0,Math.min(part[0],part[1])),b=Math.min(list.length-1,Math.max(part[0],part[1]));
    return join(list.slice(a,b+1));
  }
  const isPart=(text,part)=>!!part&&(Math.min(...part)>0||Math.max(...part)<words(text).length-1);
  function refOf(pick,hebNum,nums=pick.nums){
    const each=runs(nums).map(([a,b])=>a===b?hebNum(a):hebNum(a)+DASH+hebNum(b)).join(', ');
    const what=pick.kind==='mishnah'?'משנה':'פסוק';
    return(pick.kind==='mishnah'?'משנה ':'')+pick.bookHebrew+' פרק '+hebNum(pick.perek)+', '+what+' '+each+(nums.length===1&&isPart(pick.texts[nums[0]],pick.part)?' (חלק)':'');
  }
  // together: everything on one board. Otherwise one board for each pasuk. Always in the order of the sefer.
  function boardsOf(pick,hebNum,together){
    const nums=order(pick.nums).filter(n=>String(pick.texts[n]||'').trim());
    if(!nums.length)return[];
    // The mark that ends a pasuk is drawn as a plain colon: fonts without it (Chromebooks) put it on top of the last letter.
    const shown=text=>text.replace(/\u05c3/g,':');
    // trop: the same words with their trop, when the pick has them. Shown only when the style of the board asks for it.
    const cut=text=>shown(phrase(text,nums.length===1?pick.part:null)),trop=pick.trops||{};
    const item=n=>({n,mark:nums.length>1||together===false?hebNum(n):'',text:cut(pick.texts[n]),...(trop[n]?{trop:cut(trop[n])}:{})});
    if(together!==false||nums.length===1)return[{title:refOf(pick,hebNum,nums),items:nums.map(item)}];
    return nums.map(n=>({title:refOf(pick,hebNum,[n]),items:[{...item(n),mark:''}]}));
  }

  // The pesukim for an activity: the whole text of each one, the phrase that was chosen (if any), and where it is from.
  function passagesOf(pick,hebNum){
    return order(pick.nums).filter(n=>String(pick.texts[n]||'').trim()).map(n=>({text:phrase(pick.texts[n],null).replace(/\u05c3/g,':'),mark:hebNum(n),...(pick.trops?.[n]?{trop:phrase(pick.trops[n],null).replace(/\u05c3/g,':')}:{}),
      part:pick.nums.length===1&&isPart(pick.texts[n],pick.part)?[Math.min(...pick.part),Math.max(...pick.part)]:null,place:{book:pick.book,perek:pick.perek,pasuk:n}}));
  }

  // ---------- Laying the words out ----------
  // width(line) = how wide a line is, as a share of the board's width, in letters as high as the whole board's width (so width*size).
  // width(line, style) may be given the look of the words, so it can measure in that font.
  // A board may carry a style: {font, size, color, bold, space:'wide', place:'middle', trop:true, nekudos:false}. Only what is not the usual look is kept.
  const STYLE={fonts:['david','frank','miriam','sans'],sizes:{small:.041,medium:.052,large:.066,xlarge:.08},colors:['#1f2937','#1d4ed8','#7b1fa2','#795548']};
  function cleanStyle(raw){
    if(!raw||typeof raw!=='object')return null;
    const out={};
    if(raw.font!=='david'&&STYLE.fonts.includes(raw.font))out.font=raw.font;
    if(Object.prototype.hasOwnProperty.call(STYLE.sizes,raw.size))out.size=raw.size;
    if(raw.color!==STYLE.colors[0]&&STYLE.colors.includes(raw.color))out.color=raw.color;
    if(raw.bold===true)out.bold=true;
    if(raw.space==='wide')out.space='wide';
    if(raw.place==='middle')out.place='middle';
    if(raw.trop===true){out.trop=true;if(STYLE.colors.includes(raw.tropColor))out.tropColor=raw.tropColor}
    if(raw.nekudos===false)out.nekudos=false;
    return Object.keys(out).length?out:null;
  }
  // What is shown of a word: {text, trop}. Only the look changes: the words themselves always keep every mark, so looking up meanings
  // and checking answers never depend on it. Without nekudos the letters stand as in a sefer Torah: no vowels, no dagesh and no
  // shin or sin dot. Trop stays when it is on. (The same rule is in board-tiles-core.js.)
  const NEKUDOS=/[\u05b0-\u05bc\u05bf\u05c1\u05c2\u05c7]/g,JOINED=/[\ufb1d-\ufb4e]/g;
  const hasNekudos=text=>/[\u05b0-\u05bc\u05c1\u05c2\u05c7\ufb1d-\ufb4e]/.test(String(text||''));
  function shownOf(word,style){
    const sung=style?.trop===true&&word.trop||'',text=sung||word.text||'';if(style?.nekudos!==false)return text;
    const bare=text.replace(JOINED,x=>x.normalize('NFD')).replace(NEKUDOS,'');return(sung?bare:bare.replace(/\u05bd/g,''))||text;
  }
  // The font of words with trop. No color chosen = the trop has the color of the words. (The same names are in board-tiles-core.js.)
  const TROP={'#1f2937':'tropblack','#1d4ed8':'tropblue','#7b1fa2':'troppurple','#795548':'tropbrown'};
  const tropFont=style=>TROP[style?.tropColor]||'trop';
  const SIZES=[.058,.052,.046,.041,.037],PAGED=.041,TITLE=.021,LEFT=.05,RIGHT=.95,TOP=.035,BOTTOM=.965;
  function wrap(text,width,room){
    const out=[];let line='';
    // Words tied with a maqaf stay on one line.
    for(const word of String(text||'').split(/\s+/).filter(Boolean)){
      const next=line?line+' '+word:word;
      if(line&&width(next)>room){out.push(line);line=word}else line=next;
    }
    if(line)out.push(line);
    return out;
  }
  function pagesOf(board,{width,aspect=16/9,max=20}){
    let style=cleanStyle(board.style);
    // Words with no trop of their own keep their usual look.
    if(style?.trop&&!board.items.some(item=>item.trop))style=cleanStyle({...style,trop:false});
    const wide=style?.space==='wide'?1.4:1,chosen=STYLE.sizes[style?.size];
    const step=size=>size*1.25*aspect*wide,room=RIGHT-LEFT,start=TOP+TITLE*1.25*aspect+.03,space=BOTTOM-start;
    const text=item=>(item.mark?item.mark+'. ':'')+shownOf(item,style);
    const laid=size=>board.items.map(item=>wrap(text(item),line=>width(line,style||{},true)*size,room));
    const tall=(blocks,size)=>blocks.reduce((sum,b)=>sum+b.length*step(size),0)+Math.max(0,blocks.length-1)*step(size)*.35;
    let size=(chosen?[chosen]:SIZES).find(s=>tall(laid(s),s)<=space),pages;
    if(size)pages=[laid(size)];
    else{
      // Too much for one page: letters stay readable and the words go on to the next page. A pasuk is kept whole when a page can hold it.
      size=chosen||PAGED;pages=[[]];
      const perPage=Math.max(1,Math.floor(space/step(size)+1e-9));
      for(const block of laid(size)){
        let rest=block;
        while(rest.length){
          const page=pages[pages.length-1];
          if(tall(page.concat([rest]),size)<=space+1e-9){page.push(rest);break}
          if(rest.length>perPage&&!page.length){page.push(rest.slice(0,perPage));rest=rest.slice(perPage)}
          pages.push([]);
        }
      }
    }
    if(pages.length>max)return null;
    return pages.map((blocks,p)=>{
      let y=start+(style?.place==='middle'?Math.max(0,space-tall(blocks,size))/2:0);const lines=[];
      blocks.forEach((block,b)=>{block.forEach((line,i)=>{lines.push({text:line,y,block:b,soft:i>0});y+=step(size)});y+=step(size)*.35});
      return{title:board.title,page:p+1,of:pages.length,size,lines,...(style?{style}:{})};
    });
  }
  const INK='#1f2937',TITLE_INK='#1d4ed8',FONT='david';
  const titleOf=(page,hebNum)=>page.title+(page.of>1?' · דף '+hebNum(page.page):'');
  // The teacher's own board: one mark for each line, the lines of a pasuk joined as one block of words (as if it was typed there).
  // The teacher's letters are drawn 2.4 times their mark size.
  function teacherMarks(page,{width,aspect,scale=2.4,hebNum,block}){
    const look=page.style||{},usual=look.font||FONT,sung=look.trop?tropFont(look):usual;
    const line=(text,y,size,color,id,soft,bold,font=sung)=>{const w=Math.min(RIGHT-LEFT,Math.max(.02,width(text,{font,bold})*size));return{tool:'text',color,size:size/scale,text,font,block:id,boxW:RIGHT-LEFT,...(soft?{soft:true}:{}),...(bold?{bold:true}:{}),
      points:[{x:RIGHT,y},{x:RIGHT-w,y:Math.min(1,y+Math.max(.02,size*1.25*aspect))}]}};
    const ids=new Map(),idOf=b=>{if(!ids.has(b))ids.set(b,block());return ids.get(b)};
    return[line(titleOf(page,hebNum),TOP,TITLE,TITLE_INK,block(),false,true,usual),...page.lines.map(l=>line(l.text,l.y,page.size,look.color||INK,idOf(l.block),l.soft,look.bold))];
  }
  // A student's board: text pieces the student can highlight, draw on and move. A piece holds up to 8 lines and 200 letters.
  function boardMarks(page,{width,hebNum,id}){
    const look=page.style||{},usual=look.font||FONT,sung=look.trop?tropFont(look):usual;const out=[];let run=null;
    const flush=()=>{if(run){const w=Math.max(...run.lines.map(t=>width(t,{font:run.font,bold:run.bold})*run.size));out.push({id:id(),tool:'text',color:run.color,size:run.size,font:run.font,...(run.bold?{bold:true}:{plain:true}),text:run.lines.join('\n'),points:[{x:Math.max(0,RIGHT-w),y:run.y}]})}run=null};
    const add=(text,y,size,color,key,bold,font=sung)=>{
      if(run&&(run.key!==key||run.lines.length>=8||run.lines.join('\n').length+1+text.length>200))flush();
      if(!run)run={key,y,size,color,bold,font,lines:[]};run.lines.push(text);
    };
    add(titleOf(page,hebNum),TOP,TITLE,TITLE_INK,'title',true,usual);
    // Lines further apart than usual are pieces of their own (inside one piece the lines are always the usual distance apart).
    for(const l of page.lines){if(look.space)flush();add(l.text,l.y,page.size,look.color||INK,'b'+l.block,look.bold)}
    flush();return out;
  }
  return{order,runs,tap,words,phrase,refOf,boardsOf,passagesOf,wrap,pagesOf,titleOf,teacherMarks,boardMarks,cleanStyle,tropFont,shownOf,hasNekudos,STYLE,SIZES,PAGED,FONT};
});
