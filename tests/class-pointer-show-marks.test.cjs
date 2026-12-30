'use strict';
// Hebrew Tiles "Show nekudos" and "Show trop": they change only what is drawn. The words on a board always keep every mark, so meanings,
// shorashim and Check answers are the same, and a board that was made before looks the same. Fictional boards only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=(...p)=>fs.readFileSync(path.join(__dirname,'..',...p),'utf8');
const Text=require('../chazara-cycle/pesukim-text.js'),P=require('../class-pointer-prototype/board-posuk-core.js'),T=require('../class-pointer-prototype/board-tiles-core.js'),S=require('../class-pointer-prototype/board-source-core.js');
const RAW=JSON.parse(read('tests','fixtures','bereishis-24-1-3-trop.json')).he,TROP=/[\u0591-\u05af]/,NEKUDA=/[\u05b0-\u05bc\u05bf\u05c1\u05c2\u05c7]/;
const plain=RAW.map((h,i)=>Text.cleanPasuk(h,'Bereishis',24,i+1)),sung=RAW.map((h,i)=>Text.cleanPasukTrop(h,'Bereishis',24,i+1)),heb=n=>['','א','ב','ג'][n];
const pick={kind:'pasuk',book:'Bereishis',bookHebrew:'בראשית',perek:24,nums:[1,2,3],part:null,texts:{1:plain[0],2:plain[1],3:plain[2]},trops:{1:sung[0],2:sung[1],3:sung[2]}};
const letters=s=>s.normalize('NFD').replace(/[\u0591-\u05bd\u05bf-\u05c2\u05c7]/g,'');
const WAYS=[{trop:true},{},{trop:true,nekudos:false},{nekudos:false}];
const made=(()=>{const passages=S.passagesOf(pick,heb),find={meaning:w=>'word '+P.norm(w),shoresh:()=>''};return P.boardsFrom('meaning',passages,P.passageRows('meaning',passages,find,T.sourceWords),{limits:T.LIMITS,fits:T.fitsBoard,rand:()=>.4}).boards})();

test('each of the four ways shows exactly the marks that are on, and every letter',()=>{
  for(const style of WAYS)for(const b of made){
    const act=T.cleanActivity({...b.activity,...(Object.keys(style).length?{style}:{})}),drawn=act.tiles.map(t=>T.drawnOf(act,t)).join(' ');
    assert.equal(TROP.test(drawn),style.trop===true);assert.equal(NEKUDA.test(drawn),style.nekudos!==false);
    act.tiles.forEach(t=>assert.equal(letters(T.drawnOf(act,t)),letters(t.text)));
    // The board itself keeps the whole word.
    act.tiles.forEach((t,i)=>assert.equal(t.text,b.activity.tiles[i].text));
    assert.deepEqual(T.cleanActivity(JSON.parse(JSON.stringify(act))),act);
    const off=T.cleanActivity(b.activity);assert.deepEqual(T.defaultState(act),T.defaultState(off));assert.deepEqual(T.boxLayout(act),T.boxLayout(off));
  }
});
test('without nekudos the letters stand as in a sefer Torah: no dagesh and no shin or sin dot, and the trop stays when it is on',()=>{
  const act=style=>({style}),word={text:'הַשָּׁמַיִם',trop:'הַשָּׁמַ֔יִם'};
  assert.equal(T.drawnOf(act({nekudos:false}),word),'השמים');assert.equal(S.shownOf(word,{nekudos:false}),'השמים');
  assert.equal(T.drawnOf(act({nekudos:false,trop:true}),word),'השמ֔ים');assert.equal(S.shownOf(word,{nekudos:false,trop:true}),'השמ֔ים');
  assert.equal(S.shownOf({text:'\ufb2aלום'},{nekudos:false}),'שלום');assert.equal(S.shownOf({text:'his field'},{nekudos:false}),'his field');
  // Only marks: something is still seen.
  assert.equal(S.shownOf({text:'\u05b8'},{nekudos:false}),'\u05b8');
});
test('both files show the same, for every word',()=>{
  for(const style of WAYS)plain.forEach((p,i)=>{const words=T.sourceWords(p),trops=T.sourceWords(sung[i]);words.forEach((text,k)=>assert.equal(T.drawnOf({style},{text,trop:trops[k]}),S.shownOf({text,trop:trops[k]},style)))});
});
test('Show Text: the marks that are on, the same letters in every way, and a Mishnah never gets trop',()=>{
  const width=line=>T.letterCount(line)*.5,textOf=(board,style)=>S.pagesOf({...board,...(style?{style}:{})},{width}).flatMap(p=>p.lines.map(l=>l.text)).join(' '),[board]=S.boardsOf(pick,heb,true);
  for(const style of WAYS){const t=textOf(board,style);assert.equal(TROP.test(t),style.trop===true);assert.equal(NEKUDA.test(t),style.nekudos!==false);assert.equal(letters(t),letters(textOf(board)))}
  const [mishnah]=S.boardsOf({kind:'mishnah',book:'x',bookHebrew:'ברכות',perek:1,nums:[1],texts:{1:'מֵאֵימָתַי קוֹרִין'}},heb,true);
  assert.equal(textOf(mishnah,{trop:true}).includes('מֵאֵימָתַי'),true);assert.doesNotMatch(textOf(mishnah,{trop:true}),TROP);assert.match(textOf(mishnah,{nekudos:false}),/מאימתי קורין/);
});
test('a board from before has no such setting, and keeps its nekudos and no trop',()=>{
  for(const style of [undefined,{color:'#1d4ed8'},{nekudos:true},{nekudos:0}]){
    const act=T.cleanActivity({...made[0].activity,...(style?{style}:{})});assert.equal('nekudos' in (act.style||{}),false);
    act.tiles.forEach(t=>assert.equal(T.drawnOf(act,t),t.text));
  }
  assert.equal(S.cleanStyle({nekudos:true}),null);assert.deepEqual(S.cleanStyle({nekudos:false}),{nekudos:false});
});
test('looking up words never sees the choice: the passages for an activity are always the full words',()=>{
  const passages=S.passagesOf(pick,heb);passages.forEach((p,i)=>assert.equal(p.text,plain[i].replace(/\u05c3/g,':')));
  const picker=read('class-pointer-prototype','board-source-picker.js');
  assert.match(picker,/const shows=\{trop:true,nekudos:true/,'both are on at first');
  assert.doesNotMatch(picker,/usePassages\([^)]*shownOf/);
});
