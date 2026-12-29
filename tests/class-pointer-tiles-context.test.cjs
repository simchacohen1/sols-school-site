'use strict';
// Hebrew tiles, Match the meanings: a word that means something else in one pasuk. Bereishis 23 had two wrong labels:
// (later two more in pasuk 17: "the tree" for all the trees, and "his border" for the border of the field)
// שְׁנֵי חַיֵּי שָׂרָה said "two", and וַיָּקׇם of the field (pesukim 17 and 20) said "and he got up".
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const P=require('../class-pointer-prototype/board-posuk-core.js');
const T=require('../class-pointer-prototype/board-tiles-core.js');
const Bank=require('../shorashim/shoresh-bank.js');
const vocab=(()=>{const window={};new Function('window',read('shorashim/chumash-vocab.js'))(window);return window.FTT_CHUMASH_VOCAB})();
const find=P.lookup(Bank,vocab);
const PEREK={
  1:'וַיִּהְיוּ חַיֵּי שָׂרָה מֵאָה שָׁנָה וְעֶשְׂרִים שָׁנָה וְשֶׁבַע שָׁנִים שְׁנֵי חַיֵּי שָׂרָה׃',
  3:'וַיָּקׇם אַבְרָהָם מֵעַל פְּנֵי מֵתוֹ וַיְדַבֵּר אֶל־בְּנֵי־חֵת לֵאמֹר׃',
  7:'וַיָּקׇם אַבְרָהָם וַיִּשְׁתַּחוּ לְעַם־הָאָרֶץ לִבְנֵי־חֵת׃',
  17:'וַיָּקׇם שְׂדֵה עֶפְרוֹן אֲשֶׁר בַּמַּכְפֵּלָה אֲשֶׁר לִפְנֵי מַמְרֵא הַשָּׂדֶה וְהַמְּעָרָה אֲשֶׁר־בּוֹ וְכׇל־הָעֵץ אֲשֶׁר בַּשָּׂדֶה אֲשֶׁר בְּכׇל־גְּבֻלוֹ סָבִיב׃',
  20:'וַיָּקׇם הַשָּׂדֶה וְהַמְּעָרָה אֲשֶׁר־בּוֹ לְאַבְרָהָם לַאֲחֻזַּת־קָבֶר מֵאֵת בְּנֵי־חֵת׃{ס}',
};
const at=(pasuk,perek=23,book='Bereishis')=>({book,perek,pasuk});
const same=(a,b)=>P.norm(a)===P.norm(b);
const label=(rows,word)=>rows.filter(r=>same(r.word,word)).map(r=>r.label);
const meaning=(text,place)=>P.rows('meaning',P.words(text),find,place);

test('23:1 שְׁנֵי is "the years of", picked or pasted, and its box takes only that word',()=>{
  for(const place of [at(1),undefined]){
    const rows=meaning(PEREK[1],place);
    assert.deepEqual(label(rows,'שְׁנֵי'),['the years of']);
    assert.ok(!rows.some(r=>r.label==='two'));
    const made=P.make('meaning',rows,T.LIMITS),box=made.activity.boxes.find(b=>b.label==='the years of');
    assert.deepEqual(made.answers[box.id].map(id=>made.activity.tiles.find(t=>t.id===id).text).map(P.norm),[P.norm('שְׁנֵי')]);
  }
  // Only a phrase of it was picked, without the words after it.
  assert.deepEqual(label(meaning('וְשֶׁבַע שָׁנִים שְׁנֵי',at(1)),'שְׁנֵי'),['the years of']);
});

test('23:17 and 23:20 וַיָּקׇם of the field is left out, never "and he got up"',()=>{
  for(const pasuk of [17,20])for(const place of [at(pasuk),undefined]){
    const rows=meaning(PEREK[pasuk],place);
    assert.deepEqual(label(rows,'וַיָּקׇם'),[''],'pasuk '+pasuk);
    const made=P.make('meaning',rows,T.LIMITS);
    assert.ok(!made.activity.tiles.some(t=>same(t.text,'וַיָּקׇם')),'it is not on the board');
    assert.ok(!made.activity.boxes.some(b=>b.label==='and he got up'));
  }
  // The teacher may still fill in a meaning, and then it is on the board.
  const own=meaning(PEREK[17],at(17)).map(r=>same(r.word,'וַיָּקׇם')?{...r,label:'and it became his'}:r);
  assert.ok(P.make('meaning',own,T.LIMITS).activity.boxes.some(b=>b.label==='and it became his'));
});

test('23:17 הָעֵץ is "the trees" (all of them) and גְּבֻלוֹ is "its border" (the field\'s), picked or pasted',()=>{
  for(const place of [at(17),undefined]){
    const rows=meaning(PEREK[17],place);
    assert.deepEqual(label(rows,'הָעֵץ'),['the trees']);assert.deepEqual(label(rows,'גְּבֻלוֹ'),['its border']);
    assert.deepEqual(label(rows,'וְכׇל'),['and all'],'its own tile, so the two boxes read "and all" "the trees"');
    const boxes=P.make('meaning',rows,T.LIMITS).activity.boxes.map(b=>b.label);
    assert.ok(!boxes.includes('the tree')&&!boxes.includes('his border'));
  }
  // The usual meanings stay for the same words anywhere else, picked or pasted.
  assert.equal(find.meaning('הָעֵץ'),'the tree');assert.equal(find.meaning('גְּבֻלוֹ'),'his border');
  for(const place of [at(16),at(17,24),at(17,23,'Shemos')]){
    const rows=meaning(PEREK[17],place);
    assert.deepEqual(label(rows,'הָעֵץ'),['the tree']);assert.deepEqual(label(rows,'גְּבֻלוֹ'),['his border']);
  }
  // One tree, as in Bereishis 3, and a border without the field's words around it.
  assert.deepEqual(label(meaning('וּמִפְּרִי הָעֵץ אֲשֶׁר בְּתוֹךְ־הַגָּן',{book:'Bereishis',perek:3,pasuk:3}),'הָעֵץ'),['the tree']);
  assert.deepEqual(label(meaning('מִן הָעֵץ אֲשֶׁר בַּשָּׂדֶה'),'הָעֵץ'),['the tree'],'pasted without "all" before it');
  assert.deepEqual(label(meaning('אֶת גְּבֻלוֹ סָבִיב'),'גְּבֻלוֹ'),['his border']);
});

test('23:3 and 23:7 keep the ordinary "and he got up"',()=>{
  for(const pasuk of [3,7])for(const place of [at(pasuk),undefined])assert.deepEqual(label(meaning(PEREK[pasuk],place),'וַיָּקׇם'),['and he got up'],'pasuk '+pasuk);
});

test('nothing else changes: other places, other words, Find the shoresh and the word bank itself',()=>{
  assert.equal(find.meaning('שְׁנֵי'),'two');assert.equal(find.meaning('וַיָּקׇם'),'and he got up');
  assert.deepEqual(label(meaning('שְׁנֵי אֲנָשִׁים'),'שְׁנֵי'),['two']);
  // The same words picked from another pasuk, perek or sefer are not touched.
  for(const place of [at(2),at(1,24),at(1,23,'Shemos')])assert.deepEqual(label(meaning(PEREK[1],place),'שְׁנֵי'),['two']);
  assert.deepEqual(label(meaning(PEREK[17],at(17,24)),'וַיָּקׇם'),['and he got up']);
  const special=['שְׁנֵי','וַיָּקׇם','הָעֵץ','גְּבֻלוֹ'];
  for(const pasuk of Object.keys(PEREK).map(Number)){
    const list=P.words(PEREK[pasuk]);
    for(const r of meaning(PEREK[pasuk],at(pasuk)))if(!special.some(w=>same(w,r.word)))assert.equal(r.label,find.meaning(r.word));
    assert.deepEqual(P.rows('shoresh',list,find,at(pasuk)),P.rows('shoresh',list,find));
    for(const w of special)assert.ok(list.filter(x=>same(x,w)).length<=1,'the word is in the pasuk once, so the place is exact');
  }
  assert.deepEqual(label(P.rows('shoresh',P.words(PEREK[17]),find,at(17)),'וַיָּקׇם'),['קום']);
});

test('the picker says which pasuk the words are from, and every button and Check words use it',()=>{
  const s=read('class-pointer-prototype/student-boards.js');
  assert.match(read('class-pointer-prototype/board-source-core.js'),/place:\{book:pick\.book,perek:pick\.perek,pasuk:n\}/);
  assert.match(read('class-pointer-prototype/board-source-picker.js'),/S\.passagesOf\(from,hebNum\)/);
  // One place reads the words (rowsOf), and it always goes pasuk by pasuk.
  assert.equal((s.match(/Posuk\.passageRows\(kind,passages,find,Tiles\.sourceWords\)/g)||[]).length,1);
  assert.equal((s.match(/Posuk\.rows\(/g)||[]).length,1,'only for tiles that were cut by hand');
  assert.equal(require('../chazara-cycle/cycle-core.js').seferInfo('Bereishis').id,'Bereishis');
});
