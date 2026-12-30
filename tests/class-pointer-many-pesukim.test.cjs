'use strict';
// Hebrew tiles from one pasuk or many: the whole text of every pasuk on top of the board, each word read in its own pasuk, and an
// activity that works on the teacher's own whiteboard (board-live.js) without a word about the answers leaving the page.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const P=require('../class-pointer-prototype/board-posuk-core.js');
const T=require('../class-pointer-prototype/board-tiles-core.js');
const S=require('../class-pointer-prototype/board-source-core.js');
const C=require('../class-pointer-prototype/classroom-core.js');
const w={};{const c=vm.createContext({window:w,globalThis:w,console});for(const f of ['shorashim/shoresh-bank.js','shorashim/chumash-vocab.js'])vm.runInContext(read(f),c)}
const find=P.lookup(w.ShorashimBank,w.FTT_CHUMASH_VOCAB);
// Bereishis 23, pesukim 1, 3, 7, 17 and 20 (Hebrew only).
const PEREK={
  1:'וַיִּהְיוּ חַיֵּי שָׂרָה מֵאָה שָׁנָה וְעֶשְׂרִים שָׁנָה וְשֶׁבַע שָׁנִים שְׁנֵי חַיֵּי שָׂרָה׃',
  3:'וַיָּקׇם אַבְרָהָם מֵעַל פְּנֵי מֵתוֹ וַיְדַבֵּר אֶל־בְּנֵי־חֵת לֵאמֹר׃',
  7:'וַיָּקׇם אַבְרָהָם וַיִּשְׁתַּחוּ לְעַם־הָאָרֶץ לִבְנֵי־חֵת׃',
  17:'וַיָּקׇם שְׂדֵה עֶפְרוֹן אֲשֶׁר בַּמַּכְפֵּלָה אֲשֶׁר לִפְנֵי מַמְרֵא הַשָּׂדֶה וְהַמְּעָרָה אֲשֶׁר־בּוֹ וְכׇל־הָעֵץ אֲשֶׁר בַּשָּׂדֶה אֲשֶׁר בְּכׇל־גְּבֻלוֹ סָבִיב׃',
  20:'וַיָּקׇם הַשָּׂדֶה וְהַמְּעָרָה אֲשֶׁר־בּוֹ לְאַבְרָהָם לַאֲחֻזַּת־קָבֶר מֵאֵת בְּנֵי־חֵת׃'
};
const heb=n=>({1:'א',3:'ג',7:'ז',17:'יז',20:'כ',23:'כג'})[n]||String(n);
const pick=(nums,part=null)=>({kind:'pasuk',book:'Bereishis',bookHebrew:'בראשית',perek:23,nums,texts:PEREK,part});
const seed=()=>{let n=7;return()=>(n=(n*16807)%2147483647)/2147483647};
const make=(kind,nums,o={})=>{const list=S.passagesOf(pick(nums,o.part),heb),rows=(o.rows||(r=>r))(P.passageRows(kind,list,find,T.sourceWords));
  return{list,rows,...P.boardsFrom(kind,list,rows,{limits:T.LIMITS,fits:T.fitsBoard,together:o.together!==false,rand:seed()})}};
const shown=n=>PEREK[n].replace('׃',':');

test('two or more pesukim give both activities, on one board together or one board for each',()=>{
  for(const kind of ['meaning','shoresh']){
    const one=make(kind,[1,3]);assert.equal(one.boards.length,1,kind);assert.deepEqual(one.boards[0].passages,[0,1]);
    const each=make(kind,[1,3],{together:false});assert.deepEqual(each.boards.map(b=>b.passages),[[0],[1]]);
    const all=make(kind,[1,3,7,17,20]);
    assert.deepEqual([...new Set(all.boards.flatMap(b=>b.passages))],[0,1,2,3,4],'no pasuk is lost');
    assert.equal(all.boards.reduce((n,b)=>n+b.activity.tiles.length,0),all.rows.filter(r=>r.label).length,'no word is lost');
  }
});

test('the whole text of every pasuk is on its board, word for word, also the words there is nothing to do with',()=>{
  for(const together of [true,false])for(const b of make('shoresh',[1,3,7,17,20],{together}).boards){
    const act=T.cleanActivity(JSON.parse(JSON.stringify(b.activity)));assert.deepEqual(act,b.activity,'the boys’ page accepts it unchanged');
    assert.deepEqual(act.source.map(s=>s.text),b.passages.map(p=>shown([1,3,7,17,20][p])));
    const drawn=T.planOf(act).lines.flat().filter(x=>!x.mark).map(x=>x.text);
    assert.deepEqual(drawn,act.source.flatMap(s=>T.sourceWords(s.text)),'every word is drawn, in order');
    assert.deepEqual(T.planOf(act).lines.flat().filter(x=>x.mark).map(x=>x.text),b.passages.length>1?b.passages.map(p=>heb([1,3,7,17,20][p])+'.'):[]);
  }
});

test('a phrase: the whole pasuk is still written, the phrase stands out, and only its words are tiles',()=>{
  const {boards}=make('meaning',[17],{part:[0,7]}),act=boards[0].activity;
  assert.deepEqual(act.source,[{mark:'',text:shown(17),part:[0,7]}]);
  assert.deepEqual(T.planOf(act).lines.flat().map(x=>x.on),T.sourceWords(shown(17)).map((_,i)=>i<=7));
  const inside=P.words(T.sourceWords(shown(17)).slice(0,8).join(' '));for(const t of act.tiles)assert.ok(inside.includes(t.text));
});

test('each word keeps the meaning it has in its own pasuk',()=>{
  const {rows,boards}=make('meaning',[1,3,17,20]),label=(p,word)=>rows.filter(r=>r.p===p&&P.norm(r.word)===P.norm(word)).map(r=>r.label);
  assert.deepEqual(label(0,'שְׁנֵי'),['the years of']);
  assert.deepEqual(label(1,'וַיָּקׇם'),['and he got up']);assert.deepEqual(label(2,'וַיָּקׇם'),['and he got up']);assert.deepEqual(label(3,'וַיָּקׇם'),['and he got up']);
  assert.deepEqual(rows.filter(r=>P.norm(r.word)===P.norm('וַיָּקׇם')).map(r=>r.why||''),['','','']);
  for(const b of boards)for(const box of b.activity.boxes)assert.notEqual(box.label,'two');
});

test('the same word with another meaning in each pasuk: the tile says which pasuk, and only that one is right',()=>{
  const fill=rows=>rows.map(r=>P.norm(r.word)===P.norm('וַיָּקׇם')&&r.p===1?{...r,label:'and it became his'}:r);
  const {boards}=make('meaning',[3,20],{rows:fill}),b=boards[0],tiles=b.activity.tiles.filter(t=>t.text.startsWith('וַיָּקׇם'));
  assert.deepEqual(tiles.map(t=>t.text).sort(),['וַיָּקׇם (ג)','וַיָּקׇם (כ)'].sort());
  const box=text=>b.activity.boxes.find(x=>x.label===text).id;
  assert.deepEqual(b.answers[box('and he got up')],[tiles.find(t=>t.text.endsWith('(ג)')).id]);
  assert.deepEqual(b.answers[box('and it became his')],[tiles.find(t=>t.text.endsWith('(כ)')).id]);
  assert.ok(!make('meaning',[3,7]).boards[0].activity.tiles.some(t=>t.text.includes('(')),'the same meaning in both: nothing is added');
});

test('a word that is left out says why: nothing to match, or not in our list; nothing is made up',()=>{
  const text='וַיִּקַּח אֶת־הַכֶּסֶף אֲשֶׁר לוֹ חֲמִשָּׁה זָרְבָּבֶל',list=[{text,mark:'',part:null,place:null}];
  const by=kind=>new Map(P.passageRows(kind,list,find,T.sourceWords).map(r=>[P.norm(r.word),r]));
  const m=by('meaning'),s=by('shoresh'),at=(map,word)=>map.get(P.norm(word));
  assert.equal(at(m,'אֶת').why,'small');assert.equal(at(s,'אֶת').why,'small');assert.equal(at(s,'אֲשֶׁר').why,'small');
  assert.equal(at(s,'זָרְבָּבֶל').why,'unknown');assert.equal(at(s,'זָרְבָּבֶל').label,'');
  for(const r of [...m.values(),...s.values()])assert.equal(!!r.why,!r.label);
});

test('a pasuk with fewer than two words we know is named, not dropped in silence; beside another pasuk it still has its text',()=>{
  const only=rows=>rows.map(r=>r.p===1?{...r,label:''}:r);
  const each=make('meaning',[1,3],{together:false,rows:only});assert.deepEqual(each.skipped,[1]);assert.equal(each.boards.length,1);
  const both=make('meaning',[1,3],{rows:only});assert.deepEqual(both.skipped,[]);assert.equal(both.boards[0].activity.source.length,2);
  assert.deepEqual(make('meaning',[1],{rows:l=>l.map(r=>({...r,label:''}))}).boards,[]);
});

test('too much for one board goes on to the next; a very long pasuk is cut in parts, each with the whole pasuk on top',()=>{
  const fill=rows=>rows.map((r,i)=>({...r,label:r.label||'word '+i}));
  const {boards,rows,skipped}=make('meaning',[17],{rows:fill});assert.deepEqual(skipped,[]);
  const long=PEREK[17].replace('׃','')+' '+PEREK[1].replace('׃','')+' '+PEREK[20],list=[{text:long,mark:'',part:null,place:null}],lr=fill(P.passageRows('meaning',list,find,T.sourceWords));
  const cut=P.boardsFrom('meaning',list,lr,{limits:T.LIMITS,fits:T.fitsBoard,rand:seed()});
  assert.ok(cut.boards.length>1);assert.deepEqual(cut.boards.map(b=>b.piece),cut.boards.map((_,i)=>[i+1,cut.boards.length]));
  let next=0;for(const b of cut.boards){const s=b.activity.source[0];assert.equal(s.text,long);assert.ok(s.part[0]>=next);next=s.part[1]+1}
  assert.equal(cut.boards.reduce((n,b)=>n+b.activity.tiles.length,0),lr.length);assert.equal(rows.length,boards.reduce((n,b)=>n+b.activity.tiles.length,0));
});

test('nothing on a board touches: the text, the waiting words, the boxes, and the name under a word in its box',()=>{
  const sets=[[1],[3],[17],[1,3],[1,3,7],[3,17],[17,20],[1,3,7,17,20]],fill=rows=>rows.map((r,i)=>({...r,label:r.label||'word '+i}));
  for(const kind of ['meaning','shoresh'])for(const nums of sets)for(const rows of [r=>r,fill])for(const size of ['', 'large'])for(const b of make(kind,nums,{rows}).boards){
    const act=T.cleanActivity({...b.activity,style:size?{size}:undefined}),plan=T.planOf(act),name=kind+nums+size;
    assert.ok(plan.fits,name);assert.ok(plan.text>=.0185&&plan.font>=.025,'letters stay large enough to read');
    const tall=plan.font*1.9*16/9,home=T.defaultState(act),end=.085+plan.lines.length*plan.text*1.5*16/9;
    for(const t of home)assert.ok(t.y-tall/2>=end,name+': a word is on the text');
    const boxes=T.boxLayout(act),ys=[...new Set(home.map(t=>t.y))].sort((x,y)=>x-y);
    for(let i=1;i<ys.length;i++)assert.ok(ys[i]-ys[i-1]>=tall-1e-3,name+': two rows of words');
    for(const x of boxes){
      assert.ok(x.y-x.h/2>=Math.max(...ys)+tall/2,name+': a box is under a waiting word');assert.ok(x.y+x.h/2<=.98&&x.x-x.w/2>=0&&x.x+x.w/2<=1,name+': a box is off the board');
      assert.ok(x.ty-tall/2>=x.y-x.h/2&&x.ty+tall/2<=x.y+x.h/2,name+': a word is out of its box');
      const under=T.labelRoom(act);assert.ok(under.size>=.018,name+' '+under.size);assert.ok(x.y+under.at-under.size/2>=x.ty+tall/2-1e-3&&x.y+under.at+under.size/2<=x.y+x.h/2,name+': the name is out of its place');
    }
  }
});

test('a board saved before this looks and works exactly as it did',()=>{
  const act=T.cleanActivity(P.make('meaning',P.rows('meaning',P.words(PEREK[17]),find,{book:'Bereishis',perek:23,pasuk:17}),T.LIMITS,seed()).activity);
  assert.equal(T.planOf(act),null);assert.ok(!('source' in act));assert.ok(T.boxLayout(act).every(b=>!('ty' in b)));
  assert.ok(Math.abs(T.boxLayout(act)[0].y-(.54+T.boxLayout(act)[0].h/2+.01))<.05);
});

test('text from the network is checked: a broken or endless text is no text, never half a pasuk',()=>{
  const act=source=>T.cleanActivity({kind:'tiles',tiles:[{id:'t1',text:'אב'}],boxes:[{id:'b1',label:'x'}],source});
  assert.ok(!('source' in act([{text:'א '.repeat(900)}])));assert.ok(!('source' in act([{text:''}])));assert.ok(!('source' in act(Array(13).fill({text:'אב'}))));
  assert.deepEqual(act([{text:'אב גד',part:[0,9],mark:'ג'}]).source,[{mark:'ג',text:'אב גד'}],'a part that is not in the text is no part');
});

// ---------- The activity on the teacher's own whiteboard ----------
function live(){
  const ctx={fillRect(){}},store=new Map();let n=0;
  const root={ClassPointerTiles:{...T,paint(){}},ClassPointerPosuk:P,ClassPointerCore:C};
  const box={window:root,sessionStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},setTimeout:f=>{f();return 1},clearTimeout(){},JSON,Map,Array,Math,
    document:{createElement:()=>({getContext:()=>ctx,toDataURL:()=>'data:image/jpeg;base64,'+Buffer.from('p'+(++n)).toString('base64')})}};
  vm.runInNewContext(read('class-pointer-prototype/board-live.js'),box);return{L:root.ClassPointerLiveTiles,store};
}
test('on the whiteboard: a word moves, a check marks it, Try again sends the wrong ones back, and an older picture still has its own places',()=>{
  const {L}=live(),b=make('meaning',[1,3]).boards[0],act=T.cleanActivity(b.activity),first=L.keep({act,tiles:T.defaultState(act),result:null,answers:b.answers}),ref=C.pictureRef(first);
  let s=L.get(ref);const tile=s.tiles[0],spot=T.boxLayout(act)[0];
  const work=L.begin(s,{x:tile.x,y:tile.y},()=>{});assert.ok(work);work.end({x:spot.x,y:spot.y});
  assert.equal(work.state.tiles.find(t=>t.id===tile.id).box,spot.id);assert.equal(L.get(ref).tiles.find(t=>t.id===tile.id).box,'','Undo finds the old places');
  assert.equal(L.check(work.state),null,'nothing is said before every box is full');
  let full=T.defaultState(act);const ids=act.tiles.map(t=>t.id);act.boxes.forEach((x,i)=>{full=T.move(act,full,{id:ids[i],x:.5,y:.5,box:x.id})});
  s=L.check({...s,tiles:full});assert.equal(s.result.total,act.boxes.length);assert.ok(s.result.right<s.result.total);
  const back=L.again(s);assert.equal(back.tiles.filter(t=>t.box).length,s.result.right);
  assert.equal(L.begin(s,{x:.5,y:.02},()=>{}),null,'a click on the text moves nothing');
});

test('only a picture is on the whiteboard: no answers in the mark, the saved file or anything sent, and no student whiteboard opens',()=>{
  const pdf=read('class-pointer-prototype/pdf-mode.js'),l=read('class-pointer-prototype/board-live.js'),s=read('class-pointer-prototype/student-boards.js');
  assert.deepEqual(Object.keys(C.cleanStroke({tool:'picture',points:[{x:0,y:0},{x:1,y:1}],image:'data:image/jpeg;base64,AAAA',answers:{b1:['t1']},act:{}})).sort(),['color','image','points','ref','size','tool']);
  assert.doesNotMatch(l,/\.send\(|sendTeacher|firebase|localStorage|fetch\(|sendEveryone/);
  assert.doesNotMatch(pdf.slice(pdf.indexOf('const savedStrokes')>0?0:pdf.indexOf('function savedStrokes'),pdf.indexOf('function savedPictures')),/answers|Live\(/);
  const mine=s.slice(s.indexOf('async function workOnMine'),s.indexOf('function openDemo('));
  assert.match(mine,/wordsToTeacher/);assert.doesNotMatch(mine,/openToSend|sendPieces|sendActivity|sendEveryone|shareBoard/);
  assert.match(pdf,/B\.swapMarks\(\[id\],\[\{\.\.\.rest,image\}\]\)/);
  const html=read('class-pointer-prototype/classroom.html'),at=f=>html.indexOf('src="'+f);
  assert.ok(at('classroom-core.js')<at('board-live.js')&&at('board-tiles-core.js')<at('board-live.js')&&at('board-posuk-core.js')<at('board-live.js')&&at('board-live.js')<at('student-boards.js'));
  assert.ok(!read('class-pointer-prototype/activity-share.js').includes('board-live.js'),'the boys’ pages never load it');
});

// 28 Dec 2026: the end mark became a colon on the way to the word lists, so the last word of every picked pasuk was "not in our list".
// Every pasuk of the Torah file goes through the picker's own code here, one at a time and many together.
test('the last word of a picked pasuk is known like any other word, for one pasuk and for many',()=>{
  const torah=JSON.parse(read('weekly-quiz/torah-pointed.json')).books.Genesis,END=String.fromCharCode(0x5c3);
  const real=perek=>Object.fromEntries(torah[perek-1].map((t,i)=>[i+1,t.replace(/\s*\{.\}\s*$/,'').replace(new RegExp('[:'+END+']+$'),'')+END]));
  let known=0;
  for(const perek of [1,23]){
    const texts=real(perek),all=Object.keys(texts).map(Number),from=nums=>S.passagesOf({kind:'pasuk',book:'Bereishis',bookHebrew:'בראשית',perek,nums,texts,part:null},n=>String(n));
    for(const kind of ['meaning','shoresh']){
      const many=P.passageRows(kind,from(all),find,T.sourceWords);
      all.forEach((n,p)=>{
        // What the word lists say about these words, with no picker in between.
        const want=P.rows(kind,P.words(texts[n]),find,{book:'Bereishis',perek,pasuk:n}).map(r=>[r.word,r.label]);
        const one=P.passageRows(kind,from([n]),find,T.sourceWords);
        assert.deepEqual(one.map(r=>[r.word,r.label]),want,perek+':'+n+' '+kind+' alone');
        assert.deepEqual(many.filter(r=>r.p===p).map(r=>[r.word,r.label]),want,perek+':'+n+' '+kind+' with the others');
        assert.doesNotMatch(want.at(-1)[0],/[:\u05c3]/,'the mark is not on the tile');
        if(want.at(-1)[1])known++;
      });
    }
  }
  assert.ok(known>=50,'many last words are in our lists: '+known);
  const last=(perek,n,kind)=>P.passageRows(kind,S.passagesOf({kind:'pasuk',book:'Bereishis',bookHebrew:'בראשית',perek,nums:[n],texts:real(perek),part:null},String),find,T.sourceWords).at(-1).label;
  assert.equal(last(1,1,'meaning'),'the land');assert.equal(last(1,1,'shoresh'),'ארץ');assert.equal(last(23,17,'meaning'),'around');assert.equal(last(23,17,'shoresh'),'סבב');
});

test('pasted text that ends with an ordinary colon: the same words, and the last one is on a tile',()=>{
  const plain=PEREK[17].replace('׃',''),want=P.words(plain);
  for(const end of ['',':','׃',' :',' ׃'])assert.deepEqual(P.words(plain+end),want,JSON.stringify(end));
  const rows=P.passageRows('meaning',[{text:plain+':',mark:'',part:null,place:null}],find,T.sourceWords),{boards}=P.boardsFrom('meaning',[{text:plain+':'}],rows,{limits:T.LIMITS,fits:T.fitsBoard,rand:seed()});
  assert.ok(boards.flatMap(b=>b.activity.tiles).some(t=>P.norm(t.text)===P.norm('סָבִיב')));
});
