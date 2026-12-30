'use strict';
// Hebrew Tiles "Show trop": the trop is only for showing. Words are matched, laid out and checked exactly as without it, the plain text
// of Chazara and Posuk Practice never changes, and a board without trop is the same as before. Fictional boards only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),at=(...p)=>path.join(root,...p),read=(...p)=>fs.readFileSync(at(...p),'utf8');
const Text=require('../chazara-cycle/pesukim-text.js'),P=require('../class-pointer-prototype/board-posuk-core.js'),T=require('../class-pointer-prototype/board-tiles-core.js');
const S=require('../class-pointer-prototype/board-source-core.js'),C=require('../class-pointer-prototype/classroom-core.js'),Fonts=require('../scripts/hebrew-trop/make-color-fonts.cjs');
const RAW=JSON.parse(read('tests','fixtures','bereishis-24-1-3-trop.json')).he;
const ACCENT=/[\u0591-\u05af]/,BLUE='#1d4ed8';
const plain=RAW.map((h,i)=>Text.cleanPasuk(h,'Bereishis',24,i+1)),sung=RAW.map((h,i)=>Text.cleanPasukTrop(h,'Bereishis',24,i+1));
const hebNum=n=>['','א','ב','ג'][n],width=(line,look)=>T.letterCount(line)*.5;
const pick=(nums,part=null)=>({kind:'pasuk',book:'Bereishis',bookHebrew:'בראשית',perek:24,nums,part,texts:{1:plain[0],2:plain[1],3:plain[2]},trops:{1:sung[0],2:sung[1],3:sung[2]}});
const boardOf=(nums,part)=>{
  const passages=S.passagesOf(pick(nums,part),hebNum),find={meaning:w=>'word '+P.norm(w),shoresh:()=>''};
  const rows=P.passageRows('meaning',passages,find,T.sourceWords);
  return{rows,...P.boardsFrom('meaning',passages,rows,{limits:T.LIMITS,fits:T.fitsBoard,rand:()=>.4})};
};

test('the trop text is the plain text with the trop added, word for word',()=>{
  sung.forEach((t,i)=>{
    assert.match(t,ACCENT);assert.doesNotMatch(plain[i],ACCENT);assert.equal(Text.dropTrop(t),plain[i]);
    assert.equal(T.sourceWords(t).length,T.sourceWords(plain[i]).length);
  });
  // The four words the owner asked about, one with two trop marks.
  for(const w of ['וְאַבְרָהָ֣ם','זָקֵ֔ן','אֶל־','עַבְדּוֹ֙','ל֑וֹ','וְאַשְׁבִּ֣יעֲךָ֔'])assert.ok(sung.some(t=>T.sourceWords(t.normalize('NFD')).includes(w.normalize('NFD'))),w);
});
test('the Name stays ה׳ with its own trop, a meteg is left out, and the line under the last word stays',()=>{
  assert.doesNotMatch(sung.join(' '),/י[\u0591-\u05c7]*ה[\u0591-\u05c7]*ו[\u0591-\u05c7]*ה/);
  assert.match(sung[0],/ה\u059b׳/);
  const last=t=>T.sourceWords(t).at(-1);
  for(const t of sung){assert.match(last(t),/\u05bd/);assert.equal(t.split('\u05bd').length,2)}
  assert.equal(Text.cleanPasukTrop('אָמַ֥ר ׀ לוֹ֙ טֽוֹב׃','Bereishis',1,1),'אָמַ֥ר׀ לוֹ֙ טֽוֹב׃');
});
test('the two texts are kept apart, and the plain one is what it always was',async()=>{
  const kept={},storage={getItem:k=>kept[k]??null,setItem:(k,v)=>{kept[k]=v}},fetchImpl=async()=>({ok:true,json:async()=>({he:RAW})}),o={fetchImpl,storage,sefariaName:'Genesis'};
  const withTrop=await Text.loadPerekTrop('Test','24',o),without=await Text.loadPerek('Test','24',o);
  assert.match(withTrop[0],ACCENT);assert.doesNotMatch(without.join(''),ACCENT);
  assert.deepEqual(Object.keys(kept).sort(),['chazaraCycle_text_v1_Test_24','chazaraCycle_trop_v1_Test_24']);
  assert.doesNotMatch(kept.chazaraCycle_text_v1_Test_24,ACCENT);
});

test('a board without trop is exactly what it was: no trop in it, also when the words came with it',()=>{
  const made=boardOf([1,2,3]).boards[0].activity;
  for(const style of [undefined,{font:'frank'},{trop:false,tropColor:BLUE},{tropColor:BLUE}]){
    const act=T.cleanActivity({...made,...(style?{style}:{})}),text=JSON.stringify(act);
    assert.doesNotMatch(text,ACCENT);assert.doesNotMatch(text,/trop/);
  }
});
test('with trop: every tile and every word on top has it, and nothing else about the board changes',()=>{
  for(const nums of [[1],[2],[1,2,3]]){
    const {boards}=boardOf(nums);assert.ok(boards.length);
    for(const b of boards){
      const off=T.cleanActivity(b.activity),on=T.cleanActivity({...b.activity,style:{trop:true,tropColor:BLUE}});
      assert.deepEqual(on.style,{trop:true,tropColor:BLUE});
      const bare=JSON.parse(JSON.stringify(on));delete bare.style;for(const x of [...bare.tiles,...bare.source])delete x.trop;
      assert.deepEqual(bare,off);
      on.tiles.forEach(t=>assert.equal(P.norm(t.trop),P.norm(t.text)));assert.ok(on.tiles.some(t=>ACCENT.test(t.trop)));
      assert.ok(on.source.every(s=>ACCENT.test(s.trop)));
      assert.deepEqual(T.defaultState(on),T.defaultState(off));assert.deepEqual(T.boxLayout(on),T.boxLayout(off));
      // Saved and opened again.
      assert.deepEqual(T.cleanActivity(JSON.parse(JSON.stringify(on))),on);
    }
  }
});
test('answers are found and checked the same way with trop in the words',()=>{
  const with_=boardOf([1,2]),without=(()=>{const p=S.passagesOf({...pick([1,2]),trops:undefined},hebNum),find={meaning:w=>'word '+P.norm(w),shoresh:()=>''};return P.boardsFrom('meaning',p,P.passageRows('meaning',p,find,T.sourceWords),{limits:T.LIMITS,fits:T.fitsBoard,rand:()=>.4})})();
  assert.deepEqual(with_.boards.map(b=>b.answers),without.boards.map(b=>b.answers));
  assert.equal(P.norm('וְאַשְׁבִּ֣יעֲךָ֔'),P.norm('וְאַשְׁבִּיעֲךָ'));
});
test('words that are not the same words are never shown as the trop of a tile',()=>{
  const act=T.cleanActivity({kind:'tiles',tiles:[{id:'t1',text:'זָקֵן',trop:'בָּ֖א'},{id:'t2',text:'בָּא',trop:'בָּ֖א'},{id:'t3',text:'לוֹ',trop:7}],boxes:[],style:{trop:true,tropColor:'red'}});
  assert.deepEqual(act.tiles,[{id:'t1',text:'זָקֵן'},{id:'t2',text:'בָּא',trop:'בָּ֖א'},{id:'t3',text:'לוֹ'}]);assert.deepEqual(act.style,{trop:true});
});

test('Show Text: trop only when it is asked for, whole or a phrase, and a mark keeps its font on every board',()=>{
  const board=S.boardsOf(pick([1]),hebNum,true)[0],phrase=S.boardsOf(pick([1],[1,2]),hebNum,true)[0],id=()=>'t1-'+Math.random().toString(36).slice(2,8);
  const pageOf=(b,style)=>S.pagesOf({...b,...(style?{style}:{})},{width})[0];
  assert.doesNotMatch(JSON.stringify(pageOf(board).lines),ACCENT);assert.equal(phrase.items[0].trop.normalize('NFD'),'זָקֵ֔ן בָּ֖א'.normalize('NFD'));
  for(const [style,font] of [[{trop:true},'trop'],[{trop:true,tropColor:BLUE},'tropblue'],[{trop:true,tropColor:'#7b1fa2'},'troppurple'],[{trop:true,tropColor:'#795548'},'tropbrown'],[{trop:true,tropColor:'#1f2937'},'tropblack']]){
    const page=pageOf(board,style);assert.match(page.lines.map(l=>l.text).join(' '),ACCENT);
    const [title,...boys]=S.boardMarks(page,{width,hebNum,id}),[head,...mine]=S.teacherMarks(page,{width,aspect:16/9,hebNum,block:()=>'b1x'});
    assert.equal(title.font,'david');assert.equal(head.font,'david');
    for(const m of [...boys,...mine])assert.equal(m.font,font);
    for(const m of mine)assert.equal(C.cleanStroke(m).font,font);
    assert.match(C.fontStack(font),/^"FTT Trop/);
  }
  // A Mishnah has no trop: its look does not change.
  const {trops,...bare}=pick([1]);assert.deepEqual(S.boardMarks(pageOf(S.boardsOf(bare,hebNum,true)[0],{trop:true}),{width,hebNum,id:()=>'t1'}),S.boardMarks(pageOf(S.boardsOf(bare,hebNum,true)[0]),{width,hebNum,id:()=>'t1'}));
});
test('every page knows the same trop fonts, and none is offered in a font list',()=>{
  const keys=['trop','tropblack','tropblue','troppurple','tropbrown'],toolbar=read('class-pointer-prototype','annotation-toolbar.js'),boards=read('class-pointer-prototype','student-boards.js');
  assert.deepEqual(Object.keys(C.TROP_FONTS),keys);for(const k of keys)assert.ok(!(k in C.FONTS));
  assert.ok(boards.includes("const TROP_FONT_KEYS=['"+keys.join("','")+"'];"));
  for(const k of keys){const family=/^"([^"]+)"/.exec(C.fontStack(k))[1],line=new RegExp(k+":\\['[^']+','([^']+)','([^']+)'\\]").exec(toolbar);assert.equal(line[1],family);assert.ok(fs.existsSync(at('class-pointer-prototype','fonts','NotoSerifHebrew-'+line[2]+'.ttf')))}
  assert.equal(C.fontStack('nothing'),'sans-serif');
});
test('the colored fonts are the licensed font with only a color added, and only to the trop',()=>{
  assert.match(read('class-pointer-prototype','fonts','OFL-NotoSerifHebrew.txt'),/Noto Project Authors[\s\S]*SIL Open Font License/i);
  const source=Fonts.read(fs.readFileSync(path.join(Fonts.DIR,Fonts.SOURCE))),map=Fonts.glyphs(source.find(t=>t.tag==='cmap').data);
  for(let u=0x591;u<=0x5af;u++)assert.ok(map.has(u),'no trop mark '+u.toString(16));
  for(const {file,data} of Fonts.build()){
    const kept=fs.readFileSync(path.join(Fonts.DIR,file));assert.ok(kept.equals(data),file+': run node scripts/hebrew-trop/make-color-fonts.cjs');
    const tables=Fonts.read(kept);
    for(const t of source)if(t.tag!=='head')assert.ok(tables.find(x=>x.tag===t.tag).data.equals(t.data),file+' '+t.tag);
    const colr=tables.find(t=>t.tag==='COLR').data,colored=new Set(Array.from({length:colr.readUInt16BE(2)},(_,i)=>colr.readUInt16BE(14+i*6)));
    for(const [u,g] of map)assert.equal(colored.has(g),Fonts.isTrop(u),file+' '+u.toString(16));
  }
});
