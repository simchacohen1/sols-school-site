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
    const font=look?.trop?S.tropFont(look):look?.font||S.FONT,weight=look?.bold?'bold ':'normal ',stack=window.ClassPointerCore?.fontStack?.(font)||'"David","David CLM","Times New Roman",serif';
    const wide=family=>{pen.font=weight+'100px '+family;return pen.measureText(line).width/100};
    // The font of words with trop comes with the page, so it is the same everywhere.
    return safe&&!font.startsWith('trop')?Math.max(wide(stack),wide(font==='miriam'||font==='sans'?'Arial, sans-serif':'"Times New Roman", serif')):wide(stack);
  }

  // Small line drawings for the window (decoration only, never read out).
  const DRAW={
    tiles:'<rect x="13" y="3" width="14" height="14" rx="3"/><rect x="3" y="21" width="14" height="14" rx="3"/><rect x="23" y="21" width="14" height="14" rx="3"/>',
    text:'<path d="M11 4h13l7 7v23a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M24 4v7h7M15 19h10M15 26h10"/>',
    meaning:'<rect x="1" y="11" width="15" height="18" rx="3"/><rect x="24" y="11" width="15" height="18" rx="3"/><path d="M16 20h8M5 17h7M5 23h5M28 17h7M28 23h5"/>',
    mine:'<rect x="4" y="6" width="32" height="22" rx="3"/><path d="M20 28v7M12 35h16"/>',
    students:'<circle cx="14" cy="14" r="5"/><circle cx="27" cy="14" r="5"/><path d="M4 32c0-6 4-9 10-9s10 3 10 9M27 23c6 0 9 3 9 9"/>',
    book:'<path d="M20 10c-4-4-10-4-16-3v24c6-1 12-1 16 3 4-4 10-4 16-3V7c-6-1-12-1-16 3zM20 10v24"/>',
    eye:'<path d="M3 20c5-8 11-11 17-11s12 3 17 11c-5 8-11 11-17 11S8 28 3 20z"/><circle cx="20" cy="20" r="5"/>',
    list:'<path d="M20 5l16 9-16 9-16-9zM4 21l16 9 16-9M4 28l16 9 16-9"/>'
  };
  function icon(name){
    const span=document.createElement('span');span.className='ht-icon '+name;span.setAttribute('aria-hidden','true');
    if(name==='shoresh')span.textContent='א ב ג';else span.innerHTML='<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">'+DRAW[name]+'</svg>';
    return span;
  }
  const STEPS=['Pesukim','Activity','Destination'];
  const ACTS={text:'Show Text',meaning:'Match the Meaning',shoresh:'Find the Shoresh'};
  // The Board List stays while this page is open, also when the window is closed. It is only on the teacher's page.
  const shelf=[];
  // Show nekudos and Show trop: both on at first. What the teacher chose stays while this page is open, for the next pesukim too.
  const shows={trop:true,nekudos:true,tropColor:undefined};
  const freshLook=()=>({trop:shows.trop,...(shows.tropColor?{tropColor:shows.tropColor}:{}),...(shows.nekudos?{}:{nekudos:false})});

  // Three steps: pesukim → activity → where it goes. The choices are on the left; on the right is always what they make: the whole
  // pesukim, and the very tiles that will be sent. Nothing is sent before the last button.
  // o: {root, el, button, parts() -> the pesukim, chooser (activityChooser), toTeacher(make), toStudents(make), demo(boards), studentsReady(),
  //     paste() opens Paste or type, head: where the Board List button goes, panel: the window}
  // style(options) opens the 🎨 Style view, styledMade(made,style) gives an activity a look.
  // make(aspect) gives the pages for that board. Both senders resolve '' when done or the reason nothing was sent.
  function mount(o){
    const {el,button}=o,say=text=>{note.textContent=text||''};
    const st={kind:'pasuk',book:null,perek:0,nums:[],texts:{},total:0,ranging:false,from:0,part:null,partFrom:-1,together:true,list:shelf,style:freshLook(),
      view:'pesukim',level:'books',act:'text',dest:'mine',board:0};
    let hebNum=String,turn=0,sending=false;
    const track=el('ol','ht-steps'),main=el('div','ht-main'),body=el('section','ht-left'),side=el('section','ht-right'),sum=el('div','ht-sum'),note=el('p','boards-tiles-note ht-note'),foot=el('div','ht-foot');
    const actions=el('div','ht-actions');sum.setAttribute('role','status');foot.append(sum,note,actions);
    const shelfBtn=button('','Open the boards you prepared',()=>go('list'),'ht-shelf');
    track.setAttribute('aria-label','Steps');note.setAttribute('role','status');
    side.setAttribute('aria-label','Live preview');main.append(body,side);o.root.append(track,main,foot);o.head.append(shelfBtn);
    const remember=()=>{try{localStorage.setItem(STORE,JSON.stringify({kind:st.kind,book:st.book?.id||'',perek:st.perek}))}catch(_){}};
    const recall=()=>{try{return JSON.parse(localStorage.getItem(STORE)||'{}')||{}}catch(_){return{}}};
    const pick=()=>({kind:st.kind,book:st.book.id,bookHebrew:st.book.hebrew,perek:st.perek,nums:st.nums,texts:st.texts,trops:trops(),part:st.nums.length===1?st.part:null});
    // The words of this perek with their trop, fetched only when they are asked for. A pasuk is used only when it is word for word the
    // plain text. Resolves '' or why there is no trop to show.
    let sung=null,job=null,failed='';const NO_TROP='There is no trop to show for these words.';
    const tropKey=()=>st.kind==='pasuk'&&st.book&&st.perek?st.book.id+' '+st.perek:'',trops=()=>sung&&sung.key===tropKey()?sung.texts:{};
    const showsTrop=()=>st.style.trop===true&&st.nums.some(n=>trops()[n]);
    async function loadTrop(){
      const key=tropKey();if(!key)return NO_TROP;
      if(sung?.key!==key){if(job?.key!==key)job={key,done:fetchTrop(key)};const mine=job;try{await mine.done}finally{if(job===mine)job=null}}
      if(tropKey()!==key)return NO_TROP;
      failed='';if(at()&&st.view!=='words')tell();
      return st.nums.some(n=>trops()[n])?'':NO_TROP;
    }
    async function fetchTrop(key){
      const book=st.book,perek=st.perek,parts=await o.parts(),list=await parts.text.loadPerekTrop(book.id,perek,{sefariaName:book.sefaria}),texts={};
      // Its font first: lines are measured in it, and without it the words are better shown as always.
      const font=window.ClassPointerTiles?.loadTrop;if(font&&!await font(st.style))throw Error('The trop could not be loaded.');
      if(tropKey()!==key)return;
      list.forEach((t,i)=>{if(t&&parts.text.dropTrop(t)===parts.text.dropTrop(st.texts[i+1]))texts[i+1]=t});sung={key,texts};
    }
    // Gets the trop in the background. Nothing waits for it, and without it the words show as always.
    function wantTrop(){
      const key=tropKey();if(!key||st.style.trop!==true)return;
      loadTrop().catch(()=>{if(tropKey()===key)failed=key}).then(()=>{if(tropKey()===key)lookAgain()});
    }
    const noTrop=()=>!!tropKey()&&(failed===tropKey()||sung?.key===tropKey()&&!st.nums.some(n=>trops()[n]));
    // Only the preview is drawn again, and what had the focus keeps it.
    function lookAgain(){
      if(side.hidden||st.view==='words'||st.view==='list')return;
      const now=document.activeElement,mark=side.contains(now)?now.dataset.mark:'',word=[...side.querySelectorAll('.boards-src-word')].indexOf(now);
      if(at())tell();drawSide();
      if(mark)side.querySelector('[data-mark="'+mark+'"]')?.focus();else if(word>=0)side.querySelectorAll('.boards-src-word')[word]?.focus();
    }
    // The two checkboxes beside the preview. They change what is seen, never the words. Trop is for a pasuk only; nekudos for any words that have them.
    function markBoxes(){
      const row=el('div','ht-marks');row.setAttribute('role','group');row.setAttribute('aria-label','Show on the words');
      const box=(mark,label,on,change)=>{const wrap=el('label'),input=el('input');input.type='checkbox';input.checked=on;input.dataset.mark=mark;input.addEventListener('change',()=>{change(input.checked);remind();lookAgain()});wrap.append(input,' '+label);row.append(wrap)};
      if(st.nums.some(n=>S.hasNekudos(st.texts[n])))box('nekudos','Show nekudos',st.style.nekudos!==false,on=>{const {nekudos:_was,...rest}=st.style;st.style=on?rest:{...rest,nekudos:false}});
      if(st.kind==='pasuk'){
        const none=noTrop();
        box('trop','Show trop',st.style.trop===true&&!none,on=>{st.style={...st.style,trop:on};if(on){failed='';wantTrop()}});
        if(none&&st.style.trop===true){const why=el('span','ht-marks-note',failed?'Trop could not be loaded':'No trop for these words');why.setAttribute('role','status');row.append(why)}
      }
      return row.childNodes.length?row:null;
    }
    const remind=()=>{shows.trop=st.style.trop===true;shows.nekudos=st.style.nekudos!==false;shows.tropColor=st.style.tropColor};
    // What was chosen in 🎨 Style. The two checkboxes say for themselves what they do.
    const restyled=style=>{const {trop:_trop,...rest}=S.cleanStyle(style)||{};return Object.keys(rest).length>0};
    const one=()=>st.kind==='mishnah'?'mishnah':'pasuk',many=()=>st.kind==='mishnah'?'mishnayos':'pesukim';
    const counted=()=>st.nums.length+' '+(st.nums.length===1?one():many());
    const clearPick=()=>{st.nums=[];st.from=0;st.ranging=false;st.part=null;st.partFrom=-1};
    const dressed=(board,style)=>{const {style:_old,...rest}=board,look=S.cleanStyle({...style,trop:style?.trop===true&&board.items.some(x=>x.trop)});return look?{...rest,style:look}:rest};
    const current=()=>st.nums.length?S.boardsOf(pick(),hebNum,st.together).map(b=>dressed(b,st.style)):[];
    let made=0;const marksOf=page=>S.boardMarks(page,{width:measure,hebNum,id:()=>'t'+Date.now().toString(36)+'-'+(++made).toString(36)});
    const pagesOf=board=>S.pagesOf(board,{width:measure,aspect:16/9})||[];
    const pagesNote=board=>{const n=pagesOf(board).length;return n>1?'In this size the words go on to '+n+' boards.':''};
    const LATER='Words you show as text can still be changed on the board, with its own tools.',CHECKS='Red and green are left for wrong and right.',TROP='Trop uses Noto Serif Hebrew to keep nekudos aligned. Red and green are reserved for answer feedback.';
    // The look of what is picked now, or of one board on the list.
    function styleNow(){
      let boards=current(),sample=st.kind==='pasuk'?o.chooser.sample():null;if(!boards.length)return;
      const trop=st.kind==='pasuk'?async()=>{const why=await loadTrop();boards=current();sample=sample&&o.chooser.sample();return why}:null;
      const had=showsTrop(),wanted=st.style.trop===true;
      o.style({style:{...st.style,trop:had||undefined},usual:had?{trop:true}:{},trop,nekudos:st.nums.some(n=>S.hasNekudos(st.texts[n])),text:true,tiles:!!sample,items:style=>[{marks:marksOf(pagesOf(dressed(boards[0],style))[0])},...(sample?[{made:o.styledMade(sample,style)}]:[])],
        note:style=>[pagesNote(dressed(boards[0],style)),sample&&/large/.test(style.size||'')?'On tiles, Large is as large as the boxes have room for.':'',...(style.trop?[TROP]:[sample&&CHECKS,LATER])].filter(Boolean).join(' '),
        done:style=>{st.style={...style,trop:style.trop===true||wanted&&!had};remind();draw()}});
    }
    function styleOne(i){
      const b=st.list[i],tiles=!!b.made,has=tiles?b.made.activity.source?.some(s=>s.trop):b.items.some(x=>x.trop),pointed=(tiles?b.made.activity.tiles:b.items).some(x=>S.hasNekudos(x.text));
      o.style({trop:has?async()=>'':null,nekudos:pointed,usual:has?{trop:true}:{},style:tiles?b.made.activity.style:b.style,text:!tiles,tiles,title:b.title,items:style=>[tiles?{made:o.styledMade(b.made,style)}:{marks:marksOf(pagesOf(dressed(b,style))[0])}],
        note:style=>[tiles?style.size&&'Large is as large as the boxes have room for.':pagesNote(dressed(b,style)),...(style.trop?[TROP]:[tiles&&CHECKS,!tiles&&LATER])].filter(Boolean).join(' '),
        done:style=>{st.list[i]=tiles?{...b,made:o.styledMade(b.made,style)}:dressed(b,style);draw()}});
    }

    // ---------- The frame: steps on top, one heading, one large button ----------
    const at=()=>({pesukim:0,activity:1,words:1,destination:2})[st.view];
    const ready=()=>st.act==='text'?st.nums.length>0:st.nums.length>0&&o.chooser.info(st.act).ok;
    function go(view){st.view=view;say('');draw();body.querySelector('h2')?.focus()}
    function drawFrame(){
      const now=at();track.hidden=now===undefined;track.replaceChildren();
      STEPS.forEach((label,i)=>{
        const name=i===0&&st.kind==='mishnah'?'Mishnayos':label,li=el('li',i<now?'done':i===now?'now':''),b=button('','',()=>go(['pesukim','activity','destination'][i]));
        b.append(el('b',null,i<now?'✓':String(i+1)),el('span',null,(i+1)+'. '+name));b.setAttribute('aria-label',(i+1)+'. '+name+(i<now?' (done)':''));
        b.disabled=i>=now;if(i===now)b.setAttribute('aria-current','step');li.append(b);track.append(li);
      });
      // Nothing to preview yet while all the masechtos are shown, or on the Board List: the choices get the whole width.
      const solo=st.view==='list'||st.view==='pesukim'&&st.level==='books'&&st.kind==='mishnah';main.classList.toggle('solo',solo);side.hidden=solo;
      const n=st.list.length;shelfBtn.hidden=!n||st.view==='list';shelfBtn.textContent='Board List · '+n;
      sum.replaceChildren();if(st.view!=='list'&&st.nums.length)sum.append(icon('tiles'),el('strong',null,counted()+(now>0?' • '+ACTS[st.act]:' selected')));
    }
    function heading(text,art,...more){const row=el('div','ht-title'),h=el('h2',null,text);h.tabIndex=-1;if(art)row.append(icon(art));row.append(h,...more);return row}
    function footer(next,act,back,off){
      actions.replaceChildren();
      if(back)actions.append(button('← '+back[0],'',back[1],'ht-back'));
      const b=button(next,'',act,'ht-next');b.disabled=!!off;actions.append(b);
    }
    // One of several choices, as a large card. A real radio button, so the arrow keys work.
    function choice(group,value,{art,name,sub,picked,pick:chosen}){
      const card=el('label','ht-card'+(picked?' on':'')),input=el('input'),words=el('span','ht-words');
      input.type='radio';input.name='ht-'+group;input.value=value;input.checked=picked;input.setAttribute('aria-label',name);
      input.addEventListener('change',()=>{chosen();draw();body.querySelector('input[name="ht-'+group+'"]:checked')?.focus()});
      words.append(el('strong',null,name));if(sub)words.append(el('span','ht-sub',sub));
      card.append(icon(art),words,input);return card;
    }
    const radios=(label,cards)=>{const g=el('div','ht-cards');g.setAttribute('role','radiogroup');g.setAttribute('aria-label',label);g.append(...cards);return g};

    // ---------- 1. Choose pesukim ----------
    const wait=(box,text,again)=>{box.replaceChildren(el('p','boards-tiles-note',text));if(again)box.append(button('Try again','Load it again',again))};
    // Up to 20 in rows of five, as large as they go. A longer perek has more in a row, so all of it is still seen at once.
    function grid(cls,label,cells){
      const g=el('div','boards-src-grid '+cls),n=cells.length;g.setAttribute('role','group');g.setAttribute('aria-label',label);
      if(cls==='nums'||cls==='perakim'){g.style.setProperty('--cols',n<=20?5:n<=42?7:10);g.classList.toggle('dense',n>20)}
      g.append(...cells);return g;
    }
    async function load(box,job,mine){
      wait(box,'Loading…');
      try{const got=await job();if(got?.cycle)hebNum=got.cycle.hebNum;return got}
      catch(_){if(mine===turn)wait(box,'Could not load this now. Try again, or use Paste or type.',()=>draw());return null}
    }
    function sourceTabs(){
      const tabs=el('div','boards-modes ht-source');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Where the words are from');
      for(const [kind,label,go2] of [['pasuk','Chumash',()=>void show('pasuk')],['mishnah','Mishnah',()=>void show('mishnah')],['paste','Paste or type',o.paste]]){
        const b=button(label,'',go2);b.setAttribute('aria-pressed',String(kind===st.kind));tabs.append(b);
      }
      return tabs;
    }
    const placeName=()=>!st.book?(st.kind==='mishnah'?'Choose a masechta':'Choose a sefer'):st.book.hebrew+(st.perek?' • פרק '+hebNum(st.perek):'');
    function drawPesukim(){
      const field=button('','Change the sefer or the perek',()=>{st.level=st.level==='nums'?'perakim':'nums';draw()},'ht-field'),name=el('bdi',null,placeName()),box=el('div','ht-pick'),bar=el('div','ht-picks');
      field.append(name,el('span','ht-arrow',''));field.setAttribute('aria-expanded',String(st.level!=='nums'));field.disabled=!st.book||!st.perek;
      body.replaceChildren(heading(st.kind==='mishnah'?'Choose mishnayos':'Choose pesukim','book',sourceTabs()),field,box,bar);
      const next=()=>{drawFrame();drawSide();footer('Next: Activity →',()=>go('activity'),null,!st.nums.length)};
      bar.hidden=st.level!=='nums';next();
      if(st.level==='books')void drawBooks(box);else if(st.level==='perakim')drawPerakim(box);else void drawNums(box,bar,next);
    }
    async function drawBooks(box){
      const mine=++turn,use=book=>{st.book=book;st.perek=0;st.texts={};st.total=0;clearPick();st.level='perakim';draw()};
      if(st.kind==='pasuk'){
        const cycle=(await load(box,o.parts,mine))?.cycle;if(!cycle||mine!==turn)return;
        box.replaceChildren(grid('books','Chumash',cycle.SEFORIM.map(s=>button(s.hebrew,s.id,()=>use({id:s.id,hebrew:s.hebrew,perakim:s.perakim,sefaria:s.sefaria})))));
        return;
      }
      const list=await load(box,async()=>{const [p,c]=await Promise.all([o.parts(),catalog||data('masechtos.json')]);hebNum=p.cycle.hebNum;return catalog=c},mine);
      if(!list||mine!==turn)return;
      const rows=[];
      for(const seder of [...new Set(list.map(m=>m.sederHebrew))]){
        const row=el('div','boards-src-seder');
        row.append(el('strong',null,seder),grid('masechtos',seder,list.filter(m=>m.sederHebrew===seder).map(m=>button(m.hebrew,m.english,()=>use({id:m.key,hebrew:m.hebrew,perakim:m.perakim,file:m.file})))));
        rows.push(row);
      }
      box.replaceChildren(...rows);
    }
    function drawPerakim(box){
      turn++;
      const other=button(st.kind==='mishnah'?'◀ Other masechtos':'◀ Other sefarim','Choose another one',()=>{st.level='books';draw()},'ht-small');
      box.replaceChildren(other,grid('perakim','Perek',Array.from({length:st.book.perakim},(_,i)=>{
        const b=button(hebNum(i+1),'פרק '+hebNum(i+1),()=>{if(st.perek!==i+1){st.perek=i+1;st.texts={};st.total=0;clearPick()}st.level='nums';draw()});
        b.setAttribute('aria-label','Perek '+(i+1));b.setAttribute('aria-pressed',String(st.perek===i+1));return b;
      })));
    }
    async function drawNums(box,bar,next){
      const mine=++turn,book=st.book,perek=st.perek;
      if(!st.total){
        const texts=await load(box,async()=>{
          const parts=await o.parts();hebNum=parts.cycle.hebNum;
          if(st.kind==='pasuk')return parts.text.loadPerek(book.id,perek,{sefariaName:book.sefaria});
          const sefer=await mishnayos(book.file);
          return sefer.perakim.find(p=>p.perek===perek).mishnayos.map(m=>m.text);
        },mine);
        if(!texts||mine!==turn)return;
        texts.forEach((t,i)=>{st.texts[i+1]=t});st.total=texts.length;remember();body.querySelector('.ht-field bdi').textContent=placeName();
        wantTrop();
      }
      const name=st.kind==='mishnah'?'Mishnah':'Posuk',hebrew=st.kind==='mishnah'?'משנה ':'פסוק ';
      box.replaceChildren(grid('nums',name,Array.from({length:st.total},(_,i)=>{
        const n=i+1,b=button(hebNum(n),hebrew+hebNum(n),()=>{
          if(st.ranging&&st.from){st.nums=S.tap(st.nums,n,st.from);st.ranging=false;st.from=0}
          else if(st.ranging){st.from=n;st.nums=S.order(st.nums.concat(n))}
          else st.nums=S.tap(st.nums,n);
          st.part=null;st.partFrom=-1;say('');mark();
        });
        b.dataset.n=String(n);b.setAttribute('aria-label',name+' '+n);return b;
      })));
      // Only what changed is drawn again, so the button that was pressed keeps its place for the keyboard.
      function mark(){
        for(const b of box.querySelectorAll('[data-n]')){const n=Number(b.dataset.n);b.setAttribute('aria-pressed',String(st.nums.includes(n)));b.classList.toggle('range-start',st.ranging&&st.from===n)}
        const n=st.nums.length,count=el('strong','boards-src-count',st.ranging?(st.from?'Now tap the last one':'Tap the first one'):n?counted()+' selected':'Tap the '+many()+' you want');count.setAttribute('role','status');
        const range=button('Pick a range','Tap the first and the last, and everything between is picked',()=>{st.ranging=!st.ranging;st.from=0;mark();bar.querySelector('button')?.focus()},'ht-small');range.setAttribute('aria-pressed',String(st.ranging));
        const all=button('All','Pick the whole perek',()=>{clearPick();st.nums=Array.from({length:st.total},(_,i)=>i+1);mark()},'ht-small');
        const clear=button('Clear','Take away everything that is picked',()=>{clearPick();mark()},'ht-small');clear.disabled=!n;
        bar.replaceChildren(count,range,all,clear);next();
      }
      mark();
    }

    // ---------- 2. Choose activity ----------
    // Each pasuk by itself, with its whole text: a phrase that was chosen is marked in it. A word can mean something else in another pasuk.
    function tell(){
      if(st.kind!=='pasuk'||!st.nums.length)return;
      o.chooser.setStyle(st.style);
      const from=pick(),list=S.passagesOf(from,hebNum),nums=list.map(p=>p.place.pasuk);
      o.chooser.usePassages(list,{together:st.together,title:ps=>S.refOf(from,hebNum,ps.map(p=>nums[p])),name:ps=>'פסוק '+ps.map(p=>hebNum(nums[p])).join(', ')});
    }
    // The boards that would be made now, in order: [{label, passages:[{mark,text,part}], activity}] (activity: null for Show Text).
    function boardsNow(){
      const nums=st.nums,name=list=>(list.length===1?(st.kind==='mishnah'?'Mishnah ':'Pasuk '):(st.kind==='mishnah'?'Mishnayos ':'Pesukim '))+S.runs(list).map(([a,b])=>hebNum(a)+(b>a?'–'+hebNum(b):'')).join(', ');
      const words=list=>list.map(n=>({mark:list.length>1?hebNum(n):'',text:st.texts[n],trop:trops()[n],part:nums.length===1?st.part:null}));
      if(at()&&st.act!=='text'){
        const got=o.chooser.info(st.act);
        if(got.list.length)return got.list.map(b=>({label:name(b.passages.map(p=>nums[p]))+(b.piece?' ('+b.piece[0]+'/'+b.piece[1]+')':''),passages:b.activity.source||words(b.passages.map(p=>nums[p])),activity:b.activity}));
      }
      return(at()&&!st.together&&nums.length>1?nums.map(n=>[n]):[nums]).map(list=>({label:name(list),passages:words(list),activity:null}));
    }
    function drawActivity(){
      if(!st.nums.length){go('pesukim');return}
      tell();if(st.kind!=='pasuk')st.act='text';
      const field=button('','Change the sefer or the perek',()=>{st.level='perakim';go('pesukim')},'ht-field');field.append(el('bdi',null,placeName()),el('span','ht-arrow',''));
      const picks=el('div','ht-chips'),most=6;picks.setAttribute('role','group');picks.setAttribute('aria-label','Selected '+many());
      for(const n of st.nums.slice(0,st.nums.length>most+1?most:st.nums.length)){
        const x=button('','Take this one off',()=>{st.nums=st.nums.filter(k=>k!==n);st.part=null;st.partFrom=-1;st.board=0;if(st.nums.length)draw();else go('pesukim')},'ht-chip');
        x.append(el('bdi',null,hebNum(n)),el('span',null,'✕'));x.setAttribute('aria-label','Take off '+hebNum(n));picks.append(x);
      }
      if(st.nums.length>most+1)picks.append(el('span','ht-more','+'+(st.nums.length-most)+' more'));
      picks.append(button('✎ Edit selection','Back to the '+many(),()=>{st.level='nums';go('pesukim')},'ht-small'));
      const card=(act,sub)=>choice('activity',act,{art:act,name:ACTS[act],sub,picked:st.act===act,pick:()=>{st.act=act;st.board=0}});
      const cards=[card('text','Display the selected '+many()+' as text on the board.')];
      if(st.kind==='pasuk')cards.push(card('meaning','Students match Hebrew words to their English meaning.'),card('shoresh','Identify the shoresh (root) of the words.'));
      const tools=el('div','ht-tools'),styled=restyled(st.style);
      if(st.nums.length>1){
        const how=el('select');how.setAttribute('aria-label','How many boards');
        for(const [value,label] of [['together',st.together&&boardsNow().length>1?'As few boards as fit ('+boardsNow().length+')':'All on one board'],['each','One board per '+one()]]){const x=el('option',null,label);x.value=value;how.append(x)}
        how.value=st.together?'together':'each';how.addEventListener('change',()=>{st.together=how.value==='together';st.board=0;draw();body.querySelector('select')?.focus()});tools.append(how);
      }
      tools.append(button('🎨 Style'+(styled?' ✓':''),'Font, size, color and place of the words, before you send them',styleNow,'ht-small boards-style-open'+(styled?' changed':'')));
      const top=el('div','ht-title small'),h=el('h3',null,'Selected '+many());top.append(icon('book'),h);
      body.replaceChildren(top,field,picks,el('hr'),heading('Choose activity','list'),radios('Activity',cards),tools);drawSide();
      const info=st.act==='text'?null:o.chooser.info(st.act);if(info?.left)say(info.left);
      footer('Next: Destination →',()=>go('destination'),['Back',()=>go('pesukim')],!ready());
    }

    // ---------- The live preview: the whole pesukim, and under them the very tiles of the board ----------
    let shownNow=null;
    function drawSide(){
      if(side.hidden)return;
      if(!st.nums.length){shownNow=null;side.replaceChildren(top(),el('p','ht-empty',st.kind==='mishnah'?'The mishnayos you pick show here.':'The pesukim you pick show here.'));return}
      const boards=boardsNow();st.board=Math.min(st.board,boards.length-1);const b=boards[st.board],parts=[top()];
      if(boards.length>1){
        const tabs=el('div','ht-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Boards');
        boards.forEach((x,i)=>{const t=button('','See this board',()=>{st.board=i;drawSide();side.querySelectorAll('.ht-tabs button')[i]?.focus()});t.append(el('bdi',null,x.label));t.setAttribute('aria-pressed',String(i===st.board));tabs.append(t)});parts.push(tabs);
      }
      const boxes=markBoxes(),text=words(b);if(boxes)parts[0].querySelector('h3').after(boxes);parts.push(text);
      if(at()&&st.act!=='text')parts.push(...tiles(b));
      side.replaceChildren(...parts);shownNow={text,grid:side.querySelector('.ht-tiles')};fitSide();
    }
    const top=()=>{const row=el('div','ht-title'),h=el('h3',null,'Live preview'),n=st.nums.length;row.append(icon('eye'),h);if(n)row.append(el('bdi','ht-where',S.refOf(pick(),hebNum,st.nums)));return row};
    // The end of a pasuk is a plain colon, as on the boards (the other mark runs into the last letter).
    const shownText=text=>String(text||'').replace(/\u05c3/g,':');
    // With one pasuk the words are buttons: tap the first and the last word to use only a phrase.
    function words(b){
      const text=el('div','boards-src-text'),sings=showsTrop(),look={...(at()&&st.act==='text'?st.style:{trop:st.style.trop,tropColor:st.style.tropColor,nekudos:st.style.nekudos}),...(sings?{}:{trop:false})},say=p=>shownText(S.shownOf(p,look));text.lang='he';text.dir='rtl';text.tabIndex=0;text.setAttribute('role','group');text.setAttribute('aria-label','The words');dress(text,look);
      if(st.nums.length===1&&st.view!=='destination'){
        const list=S.words(say({text:st.texts[st.nums[0]],trop:trops()[st.nums[0]]})),ends=st.part?[Math.min(...st.part),Math.max(...st.part)]:[0,list.length-1];text.tabIndex=-1;
        list.forEach((w,i)=>{
          const x=button(w,'Tap the first and the last word of a phrase to use only that part',()=>{
            if(st.partFrom<0){st.partFrom=i;st.part=[i,i]}else{st.part=[st.partFrom,i];st.partFrom=-1}
            st.board=0;draw();side.querySelectorAll('.boards-src-word')[i]?.focus();
          },'boards-src-word');
          x.setAttribute('aria-pressed',String(i>=ends[0]&&i<=ends[1]));text.append(x,w.endsWith('\u05be')?'':' ');
        });
        const box=el('div','ht-phrase'),row=el('div','ht-hint',st.partFrom>=0?'Now tap the last word of the phrase.':'For only a phrase, tap its first word and then its last word.');
        if(st.part)row.append(button('Whole '+one(),'Use every word again',()=>{st.part=null;st.partFrom=-1;st.board=0;draw()},'ht-small'));
        box.append(text,row);return box;
      }
      for(const p of b.passages){
        const line=el('p');if(p.mark)line.append(el('b',null,p.mark+' '));
        if(!p.part)line.append(say(p));
        else{const [from,to]=[Math.min(...p.part),Math.max(...p.part)],list=S.words(say(p));list.forEach((w,i)=>{const x=el(i>=from&&i<=to?'mark':'span',null,w);line.append(x,w.endsWith('\u05be')?'':' ')})}
        text.append(line);
      }
      return text;
    }
    function dress(node,look){
      const font=look?.trop?S.tropFont(look):look?.font,stack=font&&window.ClassPointerCore?.fontStack?.(font);if(stack)node.style.fontFamily=stack;
      if(look?.color)node.style.color=look.color;if(look?.bold)node.style.fontWeight='700';
    }
    function tiles(b){
      const info=o.chooser.info(st.act),row=el('div','ht-title ht-tiles-top'),check=button('✎ Check words','See every word, fill in what is missing, change it or leave it out',()=>{o.chooser.check(st.act);go('words')},'ht-small');
      check.disabled=!!info.waiting;row.append(icon('tiles'),el('h3',null,'Tiles in this activity'),el('span','ht-count',info.text.replace(/ · \d+ boards$/,'')));
      if(st.view==='activity'){row.append(check);if(info.ok)row.append(button('👁 Try it','Do it yourself first, on your own practice board. No student sees it',()=>void run('demo'),'ht-small'))}
      row.append(el('span','ht-only','Preview only'));
      const grid=el('div','ht-tiles');grid.setAttribute('role','group');grid.setAttribute('aria-label','Tiles in this activity');grid.tabIndex=0;
      if(!b.activity){grid.append(el('p','ht-empty',info.waiting?info.text:'At least two words are needed. Fill in more with Check words, or pick another '+one()+'.'));return[row,grid]}
      const n=b.activity.tiles.length;grid.dataset.cols=n<=4?4:n<=10?5:n<=12?6:7;
      const heb=el('ul','ht-row he'),eng=el('ul','ht-row '+st.act);heb.setAttribute('aria-label','Words');eng.setAttribute('aria-label','Boxes');
      for(const t of b.activity.tiles){const x=el('li',null,S.shownOf(t,b.activity.style));x.lang='he';x.dir='rtl';dress(x,b.activity.style);heb.append(x)}
      for(const t of b.activity.boxes){const x=el('li',null,S.shownOf({text:t.label},b.activity.style));x.dir='auto';eng.append(x)}
      grid.append(heb,eng);return[row,grid];
    }
    // As large as there is room for: the whole text and all the tiles are seen together. Only when even small letters do not fit does a box scroll.
    function fitSide(){
      if(!shownNow?.text.isConnected)return;
      const {text,grid}=shownNow,inner=text.classList.contains('boards-src-text')?text:text.firstChild,fits=node=>!node||node.scrollHeight<=node.clientHeight&&node.scrollWidth<=node.clientWidth;
      // A word stays clear of the edge of its tile.
      const line=document.createRange(),inside=x=>{line.selectNodeContents(x);return line.getBoundingClientRect().width<=x.clientWidth-6};
      // Beside tiles the text has up to half of the room, and both get smaller together.
      side.classList.toggle('both',!!grid);const n=Number(grid?.dataset.cols);
      const set=(size,more,flow=false)=>{grid?.classList.toggle('flow',flow);inner.style.fontSize=size+'px';grid?.style.setProperty('--letters',size+'px');grid?.style.setProperty('--cols',n+more);return fits(inner)&&fits(grid)&&(!grid||[...grid.querySelectorAll('li')].every(inside))};let done=false;
      for(const [size,more] of [[40,0],[36,0],[33,0],[30,0],[28,0],[26,0],[24,0],[24,1],[22,1],[22,2],[20,2],[20,3]]){
        if(!set(size,more))continue;
        done=true;
        // More tiles in a row can leave room again: the letters grow back into it.
        if(more){let big=size;while(big<34&&set(big+2,more))big+=2;set(big,more)}
        break;
      }
      // A whole pasuk of words: each tile is only as wide as its own word, so many more fit in a row.
      if(!done&&grid)done=[26,24,22,20,18].some(size=>set(size,0,true));
      // A very short screen with many tiles: whole words in a size to read, and the tiles scroll in their own box.
      if(!done&&grid)set(20,0,true);
    }
    new ResizeObserver(()=>fitSide()).observe(side);document.fonts?.ready?.then(fitSide);
    function drawWords(){
      const row=el('div','ht-title'),h=el('h3',null,'Check words');row.append(icon(st.act),h,el('bdi','ht-where',S.refOf(pick(),hebNum,st.nums)));
      shownNow=null;side.replaceChildren(row,o.chooser.root);for(const x of body.querySelectorAll('button,select,input'))x.disabled=true;
      footer('Use these words',()=>{o.chooser.keepWords();st.board=0;go('activity')},['Back',()=>go('activity')]);
    }

    // ---------- 3. Where should it go? ----------
    function drawDestination(){
      if(!ready()){go('activity');return}
      const open=o.studentsReady(),card=(dest,name,sub)=>choice('where',dest,{art:dest,name,sub,picked:st.dest===dest,pick:()=>{st.dest=dest}});
      const n=boardsNow().length;
      body.replaceChildren(heading('Where should it go?','mine'),radios('Where should it go?',[
        card('mine','My Whiteboard',open?'Private teacher demonstration. The student whiteboards close while you use yours.':'Private teacher demonstration. Students see it only when you press Show to students.'),
        card('students','Student Whiteboards',open?'One copy for each boy, sent now.':'One copy for each boy. It asks you first, then opens a whiteboard on every student’s screen.'),
        card('list','Add to Board List','Prepare for later. Nothing opens now; the list stays until you close or reload this page.')]));
      if(n>1)sum.lastChild.textContent+=' • '+n+' boards';
      drawSide();
      footer({mine:'Open My Whiteboard',students:'Send to Students'+(open?'':'…'),list:'Add to Board List'}[st.dest],finish,['Back',()=>go('activity')]);
    }
    async function finish(){
      // The board gets the trop it should show. It also goes with a board on the list, so its 🎨 Style can show it later. Without the
      // internet the board is made without it.
      if(st.kind==='pasuk'&&(st.dest==='list'||st.style.trop===true&&!noTrop())){if(sending)return;sending=true;try{await Promise.race([loadTrop(),new Promise(done=>setTimeout(done,3000))])}catch(_){}finally{sending=false}}
      if(st.dest==='list'){
        if(st.act==='text')add(current());else void run('add');return}
      if(st.act==='text')await send(st.dest==='mine'?o.toTeacher:o.toStudents,current());else await run(st.dest==='mine'?'live':'send');
    }
    // An activity, made and handed on by the chooser. Says why when nothing came of it.
    async function run(where){
      if(sending)return;
      sending=true;if(where==='live')say('Making the board…');
      try{const why=await o.chooser.run(st.act,where);if(where!=='add')say(why||'')}
      catch(error){say(error?.message||'That did not work. Try again.')}
      finally{sending=false}
    }
    // On the Board List every board is one of its own.
    function add(list){
      if(st.list.length+list.length>20){say('That is more than 20 boards. Send the ones on your list first.');return}
      st.list.push(...list);clearPick();st.board=0;st.level='nums';go('pesukim');say('Added to your Board List. Pick the next one, or open the list.');
    }
    const addActivity=list=>add(list.map(made=>({title:(ACTS[st.act]||made.name)+' · '+made.title,made})));

    // ---------- The Board List ----------
    function drawList(){
      if(!st.list.length){go('pesukim');return}
      const rows=el('ol','ht-list');rows.setAttribute('aria-label','Boards, in this order');
      st.list.forEach((b,i)=>{
        const chip=el('li','boards-src-chip'),name=el('bdi',null,(i+1)+'. '+b.title);
        const move=(to,label,text)=>{const m=button(label,text,()=>{const [x]=st.list.splice(i,1);st.list.splice(to,0,x);draw()});m.disabled=to<0||to>=st.list.length;m.setAttribute('aria-label',text+': board '+(i+1));return m};
        const gone=button('✕','Take this board off the list',()=>{st.list.splice(i,1);draw()});gone.setAttribute('aria-label','✕ Take board '+(i+1)+' off the list');
        const look=button('🎨','How the words of this board look',()=>styleOne(i));look.setAttribute('aria-label','Style of board '+(i+1));look.classList.toggle('changed',restyled(b.style||b.made?.activity.style));
        chip.append(name,look,move(i-1,'▲','Earlier'),move(i+1,'▼','Later'),gone);rows.append(chip);
      });
      // Activities open on the teacher's practice board; words go on the teacher's own whiteboard.
      const acts=st.list.some(b=>b.made),open=o.studentsReady(),row=el('div','ht-tools');
      row.append(acts?button('👁 Try these boards','Do them yourself first, on your own practice board. No student sees it',()=>void send(async make=>{const got=make(16/9);if(!got)return'That is too much for one list. Take a board off.';o.demo(got.pages.map(p=>p.made?{made:p.made}:{marks:marksOf(p)}));return''},st.list),'ht-small')
        :button('On my whiteboard','Add them to your own whiteboard as new pages. Nothing already there changes, and students see it only when you show it',()=>void send(o.toTeacher,st.list,true),'ht-small'),
        button('Clear the list','Take every board off the list',()=>{st.list.length=0;draw()},'ht-small'));
      body.replaceChildren(heading('Board List','list'),rows,row);
      footer('Send to Students'+(open?'':'…'),()=>void send(o.toStudents,st.list,true),['Add more',()=>go('pesukim')]);
    }
    // used: the list is empty again after its boards were sent.
    async function send(where,boards,used){
      if(sending||!boards.length)return;
      sending=true;say('Making the board…');
      try{
        const why=await where(aspect=>{
          const width=measure,pages=[];
          for(const b of boards){if(b.made){pages.push({made:b.made});continue}const got=S.pagesOf(b,{width,aspect});if(!got)return null;pages.push(...got)}
          return{pages,width,hebNum};
        });
        if(used&&!why)st.list.length=0;
        say(why||'');
      }catch(error){say(error?.message||'That did not work. Try again.')}
      finally{sending=false}
    }
    function draw(){
      drawFrame();
      ({pesukim:drawPesukim,activity:drawActivity,words:drawWords,destination:drawDestination,list:drawList})[st.view]();
    }
    // The word lists load a moment after the window: what the cards say changes then.
    o.chooser.onReady(()=>{if(st.view==='activity')draw()});
    // Opens on the perek used last time (kind: 'pasuk' or 'mishnah').
    async function show(kind){
      if(st.kind===kind&&st.book){draw();return}
      const mine=++turn,last=recall();
      st.kind=kind;st.book=null;st.perek=0;st.texts={};st.total=0;st.level='books';st.view='pesukim';clearPick();say('');draw();
      if(last.kind!==kind||!last.book)return;
      try{
        const parts=await o.parts();hebNum=parts.cycle.hebNum;let book=null;
        if(kind==='pasuk'){const s=parts.cycle.seferInfo(last.book);if(s)book={id:s.id,hebrew:s.hebrew,perakim:s.perakim,sefaria:s.sefaria}}
        else{catalog=catalog||await data('masechtos.json');const m=catalog.find(x=>x.key===last.book);if(m)book={id:m.key,hebrew:m.hebrew,perakim:m.perakim,file:m.file}}
        if(!book||st.book||st.kind!==kind||turn>mine+1)return;
        st.book=book;st.perek=last.perek>=1&&last.perek<=book.perakim?Number(last.perek):0;st.level=st.perek?'nums':'perakim';draw();
      }catch(_){/* the grid says what went wrong */}
    }
    return{add:addActivity,show};
  }
  window.ClassPointerSourcePicker={mount,icon};
})();
