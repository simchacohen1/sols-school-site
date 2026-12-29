'use strict';
// Class Pointer whiteboards: the "Pick a pasuk" and "Pick a Mishnah" window (teacher's page only).
// Grids, no typing: Chumash → perek → pesukim, or maseches → perek → mishnayos. One or many can be picked, by tapping or as a
// range; one pasuk can be cut to a phrase. "Just show text" puts the words on the teacher's own whiteboard (private until Show to
// students) or sends every student a fresh copy. The logic is in board-source-core.js; the pesukim are the ones Posuk Practice and
// Chazara use, and the Mishnayos are the Hebrew text of Record Mishnayos. No translation or answer key is ever loaded here.
(function(){
  const S=window.ClassPointerSource;
  if(!S)return;
  const here=document.currentScript?.src||location.href,STORE='classPointer_source_v1';
  const data=file=>fetch(new URL('../record-mishnayos/data/'+file,here).href).then(r=>{if(!r.ok)throw Error('Could not load '+file);return r.json()});
  let catalog=null;const sefarim=new Map();
  function mishnayos(file){
    if(!sefarim.has(file)){const job=data(file);sefarim.set(file,job);job.catch(()=>sefarim.delete(file))}
    return sefarim.get(file);
  }
  let pen=null;
  // How wide a line is in the look of its board. When lines are cut (safe), also as wide as it would be in the font a computer without
  // the Hebrew fonts uses, so a line never runs off a student's board.
  function measure(line,look,safe){
    pen=pen||document.createElement('canvas').getContext('2d');
    const font=look?.font||S.FONT,weight=look?.bold?'bold ':'normal ',stack=window.ClassPointerCore?.fontStack?.(font)||'"David","David CLM","Times New Roman",serif';
    const wide=family=>{pen.font=weight+'100px '+family;return pen.measureText(line).width/100};
    return safe?Math.max(wide(stack),wide(font==='miriam'||font==='sans'?'Arial, sans-serif':'"Times New Roman", serif')):wide(stack);
  }

  // o: {root, el, button, parts() -> the pesukim, chooser {root,use(words)}, toTeacher(make), toStudents(make), demo(boards), studentsReady()}
  // style(options) opens the 🎨 Style view, styledMade(made,style) gives an activity a look.
  // make(aspect) gives the pages for that board. Both senders resolve '' when done or the reason nothing was sent.
  function mount(o){
    const {el,button}=o,say=text=>{note.textContent=text||''};
    const st={kind:'pasuk',book:null,perek:0,nums:[],texts:{},total:0,ranging:false,from:0,part:null,partFrom:-1,together:true,list:[],style:{}};
    let hebNum=String,turn=0,sending=false;
    const crumbs=el('nav','boards-src-crumbs'),body=el('div','boards-src-body'),picked=el('div','boards-src-picked'),out=el('div','boards-src-out'),note=el('p','boards-tiles-note');
    crumbs.setAttribute('aria-label','Where you are');note.setAttribute('role','status');
    o.root.append(crumbs,body,picked,out,note);
    const remember=()=>{try{localStorage.setItem(STORE,JSON.stringify({kind:st.kind,book:st.book?.id||'',perek:st.perek}))}catch(_){}};
    const recall=()=>{try{return JSON.parse(localStorage.getItem(STORE)||'{}')||{}}catch(_){return{}}};
    const pick=()=>({kind:st.kind,book:st.book.id,bookHebrew:st.book.hebrew,perek:st.perek,nums:st.nums,texts:st.texts,part:st.nums.length===1?st.part:null});
    const one=()=>st.kind==='mishnah'?'mishnah':'pasuk',many=()=>st.kind==='mishnah'?'mishnayos':'pesukim';
    const clearPick=()=>{st.nums=[];st.from=0;st.ranging=false;st.part=null;st.partFrom=-1};
    const dressed=(board,style)=>{const {style:_old,...rest}=board,look=S.cleanStyle(style);return look?{...rest,style:look}:rest};
    const current=()=>st.nums.length?S.boardsOf(pick(),hebNum,st.together).map(b=>dressed(b,st.style)):[];
    let made=0;const marksOf=page=>S.boardMarks(page,{width:measure,hebNum,id:()=>'t'+Date.now().toString(36)+'-'+(++made).toString(36)});
    const pagesOf=board=>S.pagesOf(board,{width:measure,aspect:16/9})||[];
    const pagesNote=board=>{const n=pagesOf(board).length;return n>1?'In this size the words go on to '+n+' boards.':''};
    const LATER='Words you show as text can still be changed on the board, with its own tools.',CHECKS='Red and green are left for wrong and right.';
    // The look of what is picked now, or of one board on the list.
    function styleNow(){
      const boards=current(),sample=st.kind==='pasuk'?o.chooser.sample():null;if(!boards.length)return;
      o.style({style:st.style,text:true,tiles:!!sample,items:style=>[{marks:marksOf(pagesOf(dressed(boards[0],style))[0])},...(sample?[{made:o.styledMade(sample,style)}]:[])],
        note:style=>[pagesNote(dressed(boards[0],style)),sample&&/large/.test(style.size||'')?'On tiles, Large is as large as the boxes have room for.':'',sample&&CHECKS,LATER].filter(Boolean).join(' '),
        done:style=>{st.style=style;drawPicked()}});
    }
    function styleOne(i){
      const b=st.list[i],tiles=!!b.made;
      o.style({style:tiles?b.made.activity.style:b.style,text:!tiles,tiles,title:b.title,items:style=>[tiles?{made:o.styledMade(b.made,style)}:{marks:marksOf(pagesOf(dressed(b,style))[0])}],
        note:style=>[tiles?(style.size?'Large is as large as the boxes have room for. ':'')+CHECKS:pagesNote(dressed(b,style)),!tiles&&LATER].filter(Boolean).join(' '),
        done:style=>{st.list[i]=tiles?{...b,made:o.styledMade(b.made,style)}:dressed(b,style);drawOut()}});
    }
    const boardsNow=()=>st.list.length?st.list:current();

    function crumb(label,go){const b=button(label,go?'Go back to this':'',go);if(!go){b.disabled=true;b.setAttribute('aria-current','step')}return b}
    function drawCrumbs(){
      const all=[],top=st.kind==='mishnah'?'Mishnah':'Chumash';
      all.push(crumb(top,st.book?()=>{turn++;st.book=null;st.perek=0;clearPick();draw()}:null));
      if(st.book)all.push(crumb(st.book.hebrew,st.perek?()=>{turn++;st.perek=0;clearPick();draw()}:null));
      if(st.perek)all.push(crumb('פרק '+hebNum(st.perek),null));
      crumbs.replaceChildren();
      if(st.book)crumbs.append(button('◀ Back','One step back',()=>{turn++;clearPick();if(st.perek)st.perek=0;else st.book=null;draw()},'boards-src-back'));
      all.forEach((b,i)=>{if(i)crumbs.append(el('span','boards-src-sep','›'));crumbs.append(b)});
    }
    const wait=(text,again)=>{body.replaceChildren(el('p','boards-tiles-note',text));if(again)body.append(button('Try again','Load it again',again))};
    const grid=(cls,label,cells)=>{const g=el('div','boards-src-grid '+cls);g.setAttribute('role','group');g.setAttribute('aria-label',label);g.append(...cells);return g};

    async function drawBooks(){
      const mine=++turn;
      if(st.kind==='pasuk'){
        const cycle=(await load(o.parts,mine))?.cycle;if(!cycle||mine!==turn)return;
        body.replaceChildren(grid('books','Chumash',cycle.SEFORIM.map(s=>button(s.hebrew,s.id,()=>{st.book={id:s.id,hebrew:s.hebrew,perakim:s.perakim,sefaria:s.sefaria};draw()}))));
        return;
      }
      const list=await load(async()=>{const [p,c]=await Promise.all([o.parts(),catalog||data('masechtos.json')]);hebNum=p.cycle.hebNum;return catalog=c},mine);
      if(!list||mine!==turn)return;
      const rows=[];
      for(const seder of [...new Set(list.map(m=>m.sederHebrew))]){
        const row=el('div','boards-src-seder');
        row.append(el('strong',null,seder),grid('masechtos',seder,list.filter(m=>m.sederHebrew===seder).map(m=>button(m.hebrew,m.english,()=>{st.book={id:m.key,hebrew:m.hebrew,perakim:m.perakim,file:m.file};draw()}))));
        rows.push(row);
      }
      body.replaceChildren(...rows);
    }
    async function load(job,mine){
      wait('Loading…');
      try{const got=await job();if(got?.cycle)hebNum=got.cycle.hebNum;return got}
      catch(_){if(mine===turn)wait('Could not load this now. Try again, or use ✏️ Paste or type.',()=>draw());return null}
    }
    function drawPerakim(){
      body.replaceChildren(grid('perakim','Perek',Array.from({length:st.book.perakim},(_,i)=>{
        const b=button(hebNum(i+1),'Perek '+(i+1),()=>{st.perek=i+1;clearPick();draw()});b.setAttribute('aria-label','Perek '+(i+1));return b;
      })));
    }
    async function drawNums(){
      const mine=++turn,book=st.book,perek=st.perek;st.texts={};st.total=0;
      const texts=await load(async()=>{
        const parts=await o.parts();hebNum=parts.cycle.hebNum;
        if(st.kind==='pasuk')return parts.text.loadPerek(book.id,perek,{sefariaName:book.sefaria});
        const sefer=await mishnayos(book.file);
        return sefer.perakim.find(p=>p.perek===perek).mishnayos.map(m=>m.text);
      },mine);
      if(!texts||mine!==turn)return;
      texts.forEach((t,i)=>{st.texts[i+1]=t});st.total=texts.length;remember();
      const name=st.kind==='mishnah'?'Mishnah':'Posuk';
      body.replaceChildren(grid('nums',name,texts.map((_,i)=>{
        const n=i+1,b=button(hebNum(n),name+' '+n,()=>{
          if(st.ranging&&st.from){st.nums=S.tap(st.nums,n,st.from);st.ranging=false;st.from=0}
          else if(st.ranging){st.from=n;st.nums=S.order(st.nums.concat(n))}
          else st.nums=S.tap(st.nums,n);
          st.part=null;st.partFrom=-1;drawPicked();
        });
        b.dataset.n=String(n);b.setAttribute('aria-label',name+' '+n);return b;
      })));
      drawPicked();
    }
    function drawPicked(){
      for(const b of body.querySelectorAll('[data-n]')){const n=Number(b.dataset.n);b.setAttribute('aria-pressed',String(st.nums.includes(n)));b.classList.toggle('range-start',st.ranging&&st.from===n)}
      picked.replaceChildren();picked.hidden=!st.total;
      if(!st.total){drawOut();return}
      const row=el('div','boards-tiles-row'),n=st.nums.length;
      const count=el('strong','boards-src-count',n?n+' '+(n===1?one():many())+' picked':'Tap the '+many()+' you want');count.setAttribute('role','status');
      const range=button(st.ranging?(st.from?'↔ Now tap the last one':'↔ Tap the first one'):'↔ Pick a range','Tap the first and the last, and everything between is picked',()=>{st.ranging=!st.ranging;st.from=0;drawPicked()});
      range.setAttribute('aria-pressed',String(st.ranging));
      const all=button('All','Pick the whole perek',()=>{clearPick();st.nums=Array.from({length:st.total},(_,i)=>i+1);drawPicked()});
      const clear=button('✕ Clear','Take away everything that is picked',()=>{clearPick();drawPicked()});clear.disabled=!n;
      const styled=Object.keys(st.style).length>0,look=button('🎨 Style'+(styled?' ✓':''),'Font, size, color and place of the words, before you send them',styleNow,'boards-style-open'+(styled?' changed':''));look.disabled=!n;
      row.append(count,range,all,clear,look);picked.append(row);
      const text=el('div','boards-src-text');text.lang='he';text.dir='rtl';text.setAttribute('role','group');text.setAttribute('aria-label','The words');
      if(n===1){
        // One pasuk: its words are buttons. Tap the first and the last word to keep only a phrase.
        const list=S.words(st.texts[st.nums[0]]),at=st.part?[Math.min(...st.part),Math.max(...st.part)]:[0,list.length-1];
        list.forEach((w,i)=>{
          const b=button(w,'Tap the first and the last word of a phrase to use only that part',()=>{
            if(st.partFrom<0){st.partFrom=i;st.part=[i,i]}else{st.part=[st.partFrom,i];st.partFrom=-1}
            drawPicked();picked.querySelectorAll('.boards-src-word')[i]?.focus();
          },'boards-src-word');
          b.setAttribute('aria-pressed',String(i>=at[0]&&i<=at[1]));text.append(b);
        });
        if(st.part)row.append(button('Whole '+one(),'Use every word again',()=>{st.part=null;st.partFrom=-1;drawPicked()}));
      }else for(const k of st.nums){const line=el('p');line.append(el('b',null,hebNum(k)+' '),st.texts[k]);text.append(line)}
      if(n)picked.append(text);
      if(n===1)picked.append(el('p','boards-tiles-note',st.partFrom>=0?'Now tap the last word of the phrase.':'To use only a phrase, tap its first word and then its last word.'));
      if(n>1){
        const modes=el('div','boards-modes');modes.setAttribute('role','group');modes.setAttribute('aria-label','How many boards');
        for(const [value,label,title] of [[true,'All on one board','They follow each other on one board'],[false,'One board for each '+one(),'Next and Back go from one to the next']]){
          const b=button(label,title,()=>{st.together=value;drawPicked()});b.setAttribute('aria-pressed',String(st.together===value));modes.append(b);
        }
        row.append(modes);
      }
      drawOut();
    }
    // An activity from the cards goes on the list, each of its boards as a board of its own.
    function addActivity(list){
      if(st.list.length+list.length>20){say('That is more than 20 boards. Send these first.');return}
      st.list.push(...list.map(made=>({title:made.name+' · '+made.title,made})));clearPick();drawPicked();say('Added. Pick the next one, or press a button to make the boards.');
    }
    function drawOut(){
      out.replaceChildren();
      if(!st.nums.length&&!st.list.length)return;
      if(st.list.length){
        const row=el('div','boards-src-list');row.setAttribute('role','group');row.setAttribute('aria-label','Boards to make');row.append(el('strong',null,'Boards, in this order:'));
        st.list.forEach((b,i)=>{
          const chip=el('span','boards-src-chip'),name=el('bdi',null,(i+1)+'. '+b.title);
          const move=(to,label,title)=>{const m=button(label,title,()=>{const [x]=st.list.splice(i,1);st.list.splice(to,0,x);drawOut()});m.disabled=to<0||to>=st.list.length;return m};
          const gone=button('✕','Take this board off the list',()=>{st.list.splice(i,1);drawOut()});
          const look=button('🎨','How the words of this board look',()=>styleOne(i));look.setAttribute('aria-label','Style of board '+(i+1));look.classList.toggle('changed',!!(b.style||b.made?.activity.style));
          chip.append(name,look,move(i-1,'◀','Earlier'),move(i+1,'▶','Later'),gone);row.append(chip);
        });
        out.append(row);
      }
      const made=current(),n=boardsNow().length,acts=st.list.some(b=>b.made),row=el('div','boards-tiles-row boards-src-send');
      row.append(el('strong',null,st.list.length?'📝 '+n+' board'+(n===1?'':'s')+' from the list:':'📝 Just show text:'));
      // Activities open on the teacher's practice board; words go on the teacher's own whiteboard.
      const mine=acts?button('👁 Try these boards','Do them yourself first, on your own practice board. No student sees it',()=>void send(async make=>{const got=make(16/9);if(!got)return'That is too much for one list. Take a board off.';o.demo(got.pages.map(p=>p.made?{made:p.made}:{marks:marksOf(p)}));return''}),'main'):button('On my whiteboard','Add it to your own whiteboard as a new page. Nothing already there changes, and students see it only when you show it',()=>void send(o.toTeacher),'main');
      // On My Whiteboard nothing opens on a student's screen by itself: this button says so and asks first.
      const ready=o.studentsReady(),boys=button('Send to every student’s board'+(ready?'':'…'),ready?'Every student gets their own fresh copy to highlight and draw on':'Asks first, then opens a whiteboard on every student’s screen',()=>void send(o.toStudents),ready?'main':'');
      mine.disabled=!n;boys.disabled=!n;row.append(mine,boys);
      const add=button('＋ Add to a list of boards','Make several boards, one after the other. Pick this, then pick more',()=>{
        if(st.list.length+made.length>20){say('That is more than 20 boards. Send these first.');return}
        st.list.push(...made);clearPick();drawPicked();say('Added. Pick the next one, or press a button to make the boards.');
      });
      if(made.length)row.append(add);out.append(row);
      const words=st.kind==='pasuk'&&st.nums.length>0,many1=st.nums.length>1,listing=st.list.length>0;
      o.chooser.setStyle(st.style);
      if(words){
        // Each pasuk by itself, with its whole text: a phrase that was chosen is marked in it. A word can mean something else in another pasuk.
        const from=pick(),list=S.passagesOf(from,hebNum),nums=list.map(p=>p.place.pasuk);
        o.chooser.usePassages(list,{listing,together:st.together,title:ps=>S.refOf(from,hebNum,ps.map(p=>nums[p])),name:ps=>'פסוק '+ps.map(p=>hebNum(nums[p])).join(', ')});
        out.append(el('strong',null,listing?'Or add an activity with '+(many1?'these pesukim':'these words')+' to the list:':ready?'Or an activity with '+(many1?'these pesukim':'these words')+' (it goes to every student’s board):':'Or an activity with '+(many1?'these pesukim':'these words')+' (only you see it until you send it):'),o.chooser.root)}
    }
    async function send(where){
      if(sending)return;
      const boards=boardsNow();if(!boards.length)return;
      sending=true;say('Making the board…');
      try{
        const why=await where(aspect=>{
          const width=measure,pages=[];
          for(const b of boards){if(b.made){pages.push({made:b.made});continue}const got=S.pagesOf(b,{width,aspect});if(!got)return null;pages.push(...got)}
          return{pages,width,hebNum};
        });
        say(why||'');
      }catch(error){say(error?.message||'That did not work. Try again.')}
      finally{sending=false}
    }
    function draw(){
      say('');st.texts={};st.total=0;picked.hidden=true;picked.replaceChildren();drawCrumbs();
      if(!st.book)void drawBooks();else if(!st.perek)drawPerakim();else void drawNums();
      drawOut();
    }
    return{
      add:addActivity,
      // Opens on the perek used last time (kind: 'pasuk' or 'mishnah').
      async show(kind){
        if(st.kind===kind&&(st.book||st.total))return;
        const mine=++turn,last=recall();
        st.kind=kind;st.book=null;st.perek=0;clearPick();draw();
        if(last.kind!==kind||!last.book)return;
        try{
          const parts=await o.parts();hebNum=parts.cycle.hebNum;let book=null;
          if(kind==='pasuk'){const s=parts.cycle.seferInfo(last.book);if(s)book={id:s.id,hebrew:s.hebrew,perakim:s.perakim,sefaria:s.sefaria}}
          else{catalog=catalog||await data('masechtos.json');const m=catalog.find(x=>x.key===last.book);if(m)book={id:m.key,hebrew:m.hebrew,perakim:m.perakim,file:m.file}}
          if(!book||st.book||st.kind!==kind||turn>mine+1)return;
          st.book=book;st.perek=last.perek>=1&&last.perek<=book.perakim?Number(last.perek):0;draw();
        }catch(_){/* the grid says what went wrong */}
      }
    };
  }
  window.ClassPointerSourcePicker={mount};
})();
