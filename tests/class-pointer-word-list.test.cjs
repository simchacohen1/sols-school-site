'use strict';
// Hebrew tiles: the reviewed words of Bereishis 23 and 24:1-3. The fixture has every word of those pesukim, in order, with exactly what
// a teacher gets: word | English | shoresh or base word. "(name)" and so on = why the word is left out.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const P=require('../class-pointer-prototype/board-posuk-core.js');
const T=require('../class-pointer-prototype/board-tiles-core.js');
const LIST=require('../class-pointer-prototype/board-word-list.js');
const Bank=require('../shorashim/shoresh-bank.js');
const vocab=(()=>{const window={};new Function('window',read('shorashim/chumash-vocab.js'))(window);return window.FTT_CHUMASH_VOCAB})();
const find=P.lookup(Bank,vocab,LIST),plain=P.lookup(Bank,vocab);
const PESUKIM=[];
for(const line of read('tests/fixtures/hebrew-tiles-words-bereishis-23-24.txt').trim().split(/\r?\n/)){
  const place=/^(\d+):(\d+)$/.exec(line);
  if(place)PESUKIM.push({perek:+place[1],pasuk:+place[2],words:[]});
  else{const [word,meaning,shoresh]=line.split(' | ');PESUKIM.at(-1).words.push({word,meaning,shoresh})}
}
const placeOf=p=>({book:'Bereishis',perek:p.perek,pasuk:p.pasuk}),textOf=p=>p.words.map(w=>w.word).join(' ').replace(/־ /g,'־')+'׃';
const passage=(p,place=placeOf(p))=>({text:textOf(p),mark:'',part:null,place});
const got=(kind,p,place)=>P.passageRows(kind,[passage(p,place)],find,T.sourceWords);
const pointed=text=>/[\u05b0-\u05bb]/.test(text);
const entries=LIST.flatMap(part=>part.words.trim().split('\n').flatMap(line=>{const [word,pesukim,english,root]=line.trim().split('|');return pesukim.split(',').map(n=>({perek:part.perek,pasuk:+n,word,english,root}))}));

test('all 275 words of perek 23 and 41 words of 24:1-3 give exactly the reviewed English and shoresh or base word',()=>{
  const count=n=>PESUKIM.filter(p=>p.perek===n).reduce((sum,p)=>sum+p.words.length,0);
  assert.equal(count(23),275);assert.equal(count(24),41);
  for(const p of PESUKIM)for(const kind of ['meaning','shoresh'])
    assert.deepEqual(got(kind,p).map(r=>r.word+' '+(r.label||'('+r.why+')')),p.words.map(w=>w.word+' '+w[kind]),p.perek+':'+p.pasuk+' '+kind);
});

test('every word has its English; only אֶת is left out, and no word is "not in our list"',()=>{
  for(const p of PESUKIM){
    for(const r of got('meaning',p))assert.equal(!r.label,/^ו?את$/.test(r.word.replace(/[^א-ת]/g,'')),r.word);
    for(const r of got('shoresh',p))assert.notEqual(r.why,'unknown',p.perek+':'+p.pasuk+' '+r.word);
  }
});

test('the owner’s words of 23:17: literal English, and nouns by their base word, never a made-up shoresh',()=>{
  const p=PESUKIM.find(x=>x.perek===23&&x.pasuk===17),m=got('meaning',p),s=got('shoresh',p);
  const label=(rows,word)=>rows.find(r=>P.norm(r.word)===P.norm(word));
  for(const [word,english] of [['שְׂדֵה','the field of'],['הַשָּׂדֶה','the field'],['בַּשָּׂדֶה','in the field'],['בְּכׇל','in all'],['וַיָּקׇם','and he got up'],['הָעֵץ','the tree'],['עֶפְרוֹן','Efron'],['מַמְרֵא','Mamre'],['בַּמַּכְפֵּלָה','in Machpelah']])
    assert.equal(label(m,word).label,english);
  for(const [word,base] of [['שְׂדֵה','שָׂדֶה'],['הַשָּׂדֶה','שָׂדֶה'],['בַּשָּׂדֶה','שָׂדֶה'],['וְהַמְּעָרָה','מְעָרָה'],['הָעֵץ','עֵץ'],['וְכׇל','כָּל'],['בְּכׇל','כָּל']])assert.equal(label(s,word).label,base);
  for(const name of ['עֶפְרוֹן','מַמְרֵא','בַּמַּכְפֵּלָה']){assert.equal(label(s,name).label,'');assert.equal(label(s,name).why,'name')}
  const made=P.make('shoresh',s,T.LIMITS);
  assert.equal(made.activity.instruction,'Drag each word to its shoresh or base word');
  // Any of the three "field" words is right in any of the three boxes that say שָׂדֶה.
  const boxes=made.activity.boxes.filter(b=>b.label==='שָׂדֶה');assert.equal(boxes.length,3);
  for(const b of boxes)assert.equal(made.answers[b.id].length,3);
  assert.equal(P.make('shoresh',s.filter(r=>r.label&&!pointed(r.label)),T.LIMITS).activity.instruction,'Drag each word to its shoresh');
});

test('final review: one word is one label everywhere, and "and plead!" follows Rashi on 23:8',()=>{
  const all=kind=>PESUKIM.flatMap(p=>got(kind,p).map(r=>({at:p.perek+':'+p.pasuk,word:r.word.replace(/[^א-ת]/g,''),label:r.label})));
  const meaning=(at,word)=>all('meaning').find(r=>r.at===at&&r.word===word).label;
  assert.equal(meaning('23:8','ופגעו'),'and plead!');
  assert.equal(meaning('23:9','בכסף'),'with silver');
  assert.equal(meaning('23:6','בתוכנו'),'in our midst');assert.equal(meaning('23:9','בתוככם'),'in your midst');
  // A word that belongs to the next one says "of", like "the cave of".
  for(const [at,word,english] of [['23:7','לעם','to the nation of'],['23:12','עם','the nation of'],['23:13','עם','the nation of'],['23:10','שער','the gate of'],['23:18','שער','the gate of'],['23:13','כסף','the silver of']])assert.equal(meaning(at,word),english,at);
  // Two boxes for one base (פנה and פָּנִים, or עיר and עִיר) would mark a right answer wrong.
  const byLetters=new Map();
  for(const {label} of all('shoresh'))if(label){const bare=label.replace(/[^א-ת]/g,'');byLetters.set(bare,(byLetters.get(bare)||new Set()).add(label))}
  for(const [bare,labels] of byLetters)assert.equal(labels.size,1,bare+': '+[...labels]);
  assert.ok(!byLetters.has('פנים'));
});

test('a noun’s base word has nekudos and a shoresh is plain letters; the undecided ones are left to the teacher',()=>{
  for(const e of entries){
    if(!e.root)continue;
    if(e.root[0]==='@')assert.match(e.root,/^@(name|number|small|ask)$/);
    else if(!pointed(e.root))assert.match(e.root,/^[א-ת]{3}$/,e.word);
  }
  assert.deepEqual([...new Set(entries.filter(e=>e.root==='@ask').map(e=>e.word))].sort(),['גֵּר','וַיִּשְׁתַּחוּ','יִכְלֶה'].sort());
});

test('every line of the list is really used in its pasuk, once, and fits a box',()=>{
  const seen=new Set();
  for(const e of entries){
    const p=PESUKIM.find(x=>x.perek===e.perek&&x.pasuk===e.pasuk),key=[e.perek,e.pasuk,P.norm(e.word)].join(' ');
    assert.ok(p?.words.some(w=>P.norm(w.word)===P.norm(e.word)),e.perek+':'+e.pasuk+' '+e.word);
    assert.ok(!seen.has(key),'written twice: '+key);seen.add(key);
    assert.ok(e.english.length<=T.LIMITS.label);
  }
});

test('nowhere else changes: the same words in another pasuk, perek or sefer, or pasted, are read by the bank alone',()=>{
  const bank=(kind,word)=>plain[kind](word);
  for(const p of PESUKIM)for(const place of [null,{book:'Shemos',perek:p.perek,pasuk:p.pasuk},{book:'Bereishis',perek:p.perek+20,pasuk:p.pasuk},{book:'Bereishis',perek:p.perek,pasuk:p.pasuk+60}])for(const kind of ['meaning','shoresh'])
    for(const r of got(kind,p,place))if(!['the years of','its border'].includes(r.label))assert.equal(r.label,bank(kind,r.word),r.word);
  for(const item of vocab)for(const kind of ['meaning','shoresh'])assert.equal(find[kind](item.front),plain[kind](item.front));
});

test('what a teacher types or clears still wins, and the answers stay off the board',()=>{
  const p=PESUKIM.find(x=>x.perek===24&&x.pasuk===1),rows=got('meaning',p).map((r,i)=>i===0?{...r,label:'my own words'}:i===1?{...r,label:''}:r),made=P.make('meaning',rows,T.LIMITS);
  const labels=made.activity.boxes.map(b=>b.label);
  assert.ok(labels.includes('my own words'));assert.ok(!labels.includes('old'));assert.ok(!JSON.stringify(made.activity).includes('answers'));
  assert.deepEqual(T.cleanActivity?T.cleanActivity(made.activity)?.boxes:made.activity.boxes,made.activity.boxes);
});

test('only the teacher’s page loads the list, with the other word lists',()=>{
  const s=read('class-pointer-prototype/student-boards.js');
  assert.match(s,/add\('class-pointer-prototype\/board-word-list\.js\?v=/);assert.match(s,/Posuk\.lookup\(window\.ShorashimBank,window\.FTT_CHUMASH_VOCAB,window\.ClassPointerWordList\)/);
  assert.doesNotMatch(read('class-pointer-prototype/classroom.html'),/board-word-list/);
});
