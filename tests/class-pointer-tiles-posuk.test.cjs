'use strict';
// Hebrew tiles from a posuk (board-posuk-core.js): the three ready-made activities, our own words only, and the ✓ that
// only the teacher sees.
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
const seeded=seed=>()=>(seed=(seed*16807)%2147483647)/2147483647;
const POSUK='וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר וַיְהִי־אוֹר׃';
// Puts every tile in a box: pairs = {box id: tile id}.
const place=(activity,pairs)=>{let s=T.defaultState(activity);for(const [box,id] of Object.entries(pairs))s=T.move(activity,s,{id,x:.5,y:.5,box});return s};
const solve=made=>{const used=new Set(),pairs={};for(const b of made.activity.boxes){const id=made.answers[b.id].find(x=>!used.has(x));used.add(id);pairs[b.id]=id}return pairs};

test('a posuk becomes words: a maqaf ends a word and the end mark is gone (it would give away the last word)',()=>{
  assert.deepEqual(P.words(POSUK),['וַיֹּאמֶר','אֱלֹהִים','יְהִי','אוֹר','וַיְהִי־','אוֹר']);
  assert.deepEqual(P.words('  '),[]);
});

test('put it in order: numbered boxes, mixed words, and the same word twice may go in either place',()=>{
  for(let seed=1;seed<40;seed++){
    const words=P.words(POSUK),made=P.make('order',P.rows('order',words),T.LIMITS,seeded(seed));
    assert.deepEqual(made.activity.boxes.map(b=>b.label),['1','2','3','4','5','6']);
    assert.notDeepEqual(made.activity.tiles.map(t=>t.text),words,'the words are mixed up');
    assert.deepEqual(made.activity.tiles.map(t=>t.text).sort(),words.slice().sort());
    assert.equal(made.answers.b4.length,2);assert.deepEqual(made.answers.b4,made.answers.b6);
    const pairs=solve(made);
    assert.equal(P.isRight(made.answers,place(made.activity,pairs)),true);
    assert.equal(P.isRight(made.answers,place(made.activity,{...pairs,b4:pairs.b6,b6:pairs.b4})),true,'אוֹר and אוֹר swapped');
    assert.equal(P.isRight(made.answers,place(made.activity,{...pairs,b1:pairs.b2,b2:pairs.b1})),false);
    const {b1,...rest}=pairs;assert.equal(P.isRight(made.answers,place(made.activity,rest)),false,'one word is still out');
  }
  assert.equal(P.isRight(null,[]),false);assert.equal(P.isRight({},[]),false);
});

test('two words are always mixed, and one word is refused',()=>{
  for(let seed=1;seed<20;seed++)assert.deepEqual(P.make('order',P.rows('order',['אָב','בֵּן']),T.LIMITS,seeded(seed)).activity.tiles.map(t=>t.text),['בֵּן','אָב']);
  assert.ok(P.make('order',P.rows('order',['אָב']),T.LIMITS).error);
  assert.ok(P.make('order',P.rows('order',Array(41).fill('אָב')),T.LIMITS).error);
});

test('meanings and shorashim come from our own Shorashim words; a word we do not know stays empty',()=>{
  assert.equal(find.meaning('וַיֹּאמֶר'),'and he said');
  assert.equal(find.meaning('הָאָרֶץ'),'the land');
  assert.equal(find.meaning('וְהַנָּחָשׁ'),'and the snake');
  assert.equal(find.meaning('אַבְרָהָם'),'');
  assert.deepEqual(['וַיֵּשֶׁב','וַיִּתֵּן','וְהָאָרֶץ','אַבְרָהָם'].map(find.shoresh),['ישב','נתן','ארץ','']);
});

test('words that only look like a known word are left out, not guessed',()=>{
  assert.equal(find.meaning('וְנָתַן'),'','"and he will give", never "and he gave"');
  assert.equal(find.meaning('יָרֶד'),'','the name Yered is not "went down"');
  assert.notEqual(find.meaning('יָלְדָה'),'a girl');
  assert.equal(find.meaning('הָהָרָה'),'');
  assert.deepEqual(['מֵאוֹת','שֵׁמוֹת','הָהָרָה'].map(find.shoresh),['','','']);
});

test('find the shoresh: unknown words are left out, and two words of one shoresh may go in either of its boxes',()=>{
  const list=['וַיֹּאמֶר','אַבְרָהָם','לֵאמֹר','וַיִּתֵּן'],made=P.make('shoresh',P.rows('shoresh',list,find),T.LIMITS,seeded(3));
  assert.deepEqual(made.activity.boxes.map(b=>b.label),['אמר','אמר','נתן']);
  assert.equal(made.activity.tiles.length,3);
  assert.equal(made.answers.b1.length,2);
  const pairs=solve(made);
  assert.equal(P.isRight(made.answers,place(made.activity,{...pairs,b1:pairs.b2,b2:pairs.b1})),true);
  assert.equal(P.isRight(made.answers,place(made.activity,{...pairs,b1:pairs.b3,b3:pairs.b1})),false);
});

test('what the teacher fills in is used, and an emptied word is left out',()=>{
  const made=P.make('meaning',[{word:'אַבְרָהָם',label:' Avraham '},{word:'אָב',label:''},{word:'בֵּן',label:'son'}],T.LIMITS,seeded(1));
  assert.deepEqual(made.activity.boxes.map(b=>b.label),['Avraham','son']);
});

test('the answers never travel: not in the activity, and the activity is accepted unchanged by the boys’ page',()=>{
  const made=P.make('order',P.rows('order',P.words(POSUK)),T.LIMITS,seeded(5));
  assert.deepEqual(Object.keys(made.activity).sort(),['boxes','instruction','kind','tiles']);
  assert.deepEqual(T.cleanActivity(made.activity),made.activity);
  assert.equal(T.cleanActivity({...made.activity,answers:made.answers}).answers,undefined);
  const s=read('class-pointer-prototype/student-boards.js');
  assert.doesNotMatch(s,/message\.(answers|right|allRight)/);
  assert.match(s,/tileAnswers\.clear\(\);if\(item&&opts\.answers\)tileAnswers\.set\(activity,opts\.answers\)/);
  // They are kept in one map on the teacher's page. No line that sends something, and nothing on the student's side, reads it.
  assert.doesNotMatch(s,/(B\.send|sendBoard|sendTeacher)\([^\n]*tileAnswers/);
  const student=s.slice(s.indexOf('if(!isTeacher){'),s.indexOf('window.ClassPointerBoards={fromTeacher'));
  assert.ok(student.length>1000);assert.doesNotMatch(student,/tileAnswers|answersOf|Posuk/);
});

test('check answers: nothing is said until every box is filled; then only right or not for each box, never what belongs there',()=>{
  const made=P.make('meaning',[{word:'אָב',label:'father'},{word:'בֵּן',label:'son'},{word:'אֵם',label:'mother'}],T.LIMITS,seeded(2)),pairs=solve(made);
  const {b3,...two}=pairs;
  assert.equal(P.score(made.answers,place(made.activity,two)),null);
  assert.equal(T.isFull(made.activity,place(made.activity,two)),false);
  assert.deepEqual(P.score(made.answers,place(made.activity,pairs)),{marks:{b1:true,b2:true,b3:true},right:3,total:3});
  const some=P.score(made.answers,place(made.activity,{...pairs,b1:pairs.b2,b2:pairs.b1}));
  assert.deepEqual(some,{marks:{b1:false,b2:false,b3:true},right:1,total:3});
  assert.equal(P.score(null,[]),null);
  // Moving a word takes the mark off its box; the score of the last check stays.
  const r={...some,tries:1,first:1};
  assert.deepEqual(T.unmark(r,['b1','']).marks,{b2:false,b3:true});assert.equal(T.unmark(r,['b1']).right,1);assert.equal(T.unmark(r,['']),r);
  // Anything a result should not hold is dropped, and a bad one is refused.
  assert.deepEqual(T.cleanResult(made.activity,{...r,answers:made.answers}),r);
  for(const bad of [{...r,total:4},{...r,right:9},{...r,tries:0},{...r,marks:null},null])assert.equal(T.cleanResult(made.activity,bad),null);
});

test('no outside translation: the tiles files never name one, and only our own word files are loaded',()=>{
  const s=read('class-pointer-prototype/student-boards.js')+read('class-pointer-prototype/board-posuk-core.js');
  assert.doesNotMatch(s,/Metsudah|Kehot|classroomTranslations|fetchChapterTranslation/i);
  const loaded=[...s.matchAll(/[ [,]add\('([a-z-]+\/[^'?]+)/g)].map(m=>m[1]);
  assert.deepEqual(loaded,['chazara-cycle/cycle-core.js','chazara-cycle/pesukim-text.js','shorashim/shoresh-bank.js','shorashim/chumash-vocab.js','class-pointer-prototype/board-word-list.js']);
  for(const file of loaded)assert.ok(fs.existsSync(path.join(root,file)),file);
});

test('the teacher page loads the posuk file before the whiteboards, and pasting is still there',()=>{
  const html=read('class-pointer-prototype/classroom.html'),s=read('class-pointer-prototype/student-boards.js');
  assert.ok(html.indexOf('board-posuk-core.js')>0&&html.indexOf('board-posuk-core.js')<html.indexOf('student-boards.js'));
  assert.match(s,/Paste or type/);assert.match(s,/Already split into parts/);
  assert.match(read('class-pointer-prototype/student-boards.css'),/\.board-tile\.all-right \.board-name::before\{content:'✓ '/);
});

test('a long meaning goes on two even lines; a short one stays on one',()=>{
  const width=t=>t.length;
  assert.deepEqual(T.labelLines('in the beginning',width,20),['in the beginning']);
  assert.deepEqual(T.labelLines('and they became mighty',width,12),['and they','became mighty']);
  assert.deepEqual(T.labelLines('extraordinarily',width,5),['extraordinarily']);
});

test('a long posuk fits: no waiting tile sits on another, and boxes are not closer than a tile is high',()=>{
  for(let n=2;n<=40;n++){
    const words=Array.from({length:n},(_,i)=>['אֱלֹהִים','אֶת','וַיֹּאמֶר','כׇּל','הָאָרֶץ'][i%5]);
    const {activity}=P.make('order',P.rows('order',words),T.LIMITS,seeded(n)),W=1600,H=900,state=T.defaultState(activity);
    const size=state.map(s=>T.tileSize(activity,activity.tiles.find(t=>t.id===s.id).text,W));
    for(let a=0;a<n;a++)for(let b=a+1;b<n;b++)assert.ok(Math.abs(state[a].x-state[b].x)*W>=(size[a].w+size[b].w)/2-1||Math.abs(state[a].y-state[b].y)*H>=size[a].h-1,n+' words: tiles overlap in the tray');
    const ys=[...new Set(T.boxLayout(activity).map(b=>b.y))].sort((a,b)=>a-b);
    for(let i=1;i<ys.length;i++)assert.ok((ys[i]-ys[i-1])*H>=size[0].h-1,n+' words: rows of boxes are too close');
  }
});
