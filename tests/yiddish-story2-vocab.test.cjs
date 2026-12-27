// Story 2 reader: learned / practicing / new colors (yiddish/story2/vocab.js), on the real story and word lists.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const V=require('../yiddish/story2/vocab.js');
const box={window:{}};for(const f of ['content.js','story2/story.js','story2/words.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../yiddish',f),'utf8'),box);
const words1=box.window.YIDDISH_CONTENT.words,C=box.window.YIDDISH_STORY_2_CONTENT,words2=C.words,paras=box.window.YIDDISH_STORY_2.paras,all=[...words2,...words1];
const id=yi=>all.find(w=>w.yi===yi).id,learned=list=>Object.fromEntries(list.map(w=>[w.id,{credits:2,rounds:2}]));
const found=(step,kind)=>{const out={};for(let p=C.steps[step].first;p<=C.steps[step].last;p++)for(const r of V.ranges(paras[p],all,kind))out[r.word.yi]=r.kind;return out};

test('every learned Story 1 word in a step is green, also when it is not in the step\'s own review list',()=>{
 const kind=V.kinds({step:5,words1,words2,progress1:learned(words1)}),got=found(5,kind);
 for(const yi of ['נעכטן','גוטע','שיינע']){assert.ok(!C.known[5].includes(id(yi)),yi+' is not on the step 6 list');assert.equal(got[yi],'learned',yi)}
 // All 8 steps: every whole word of the text that is a Story 1 word is found, counted in a separate simple way.
 const plain=s=>s.replace(/ײ/g,'יי').replace(/װ/g,'וו').replace(/ױ/g,'וי').replace(/[֑-ׇ]/g,'');
 paras.forEach((t,p)=>assert.equal(V.ranges(t,words1,V.kinds({step:0,words1,progress1:learned(words1)})).length,plain(t).split(/[^א-ת]+/).filter(x=>words1.some(w=>w.yi===x)).length,'paragraph '+p));
});
test('colors follow the saved progress, with the same rule as Story 1',()=>{
 const p1={...learned(words1),[id('גוטע')]:{credits:1,rounds:1},[id('שיינע')]:{credits:0,rounds:1}};
 const kind=V.kinds({step:5,words1,words2,progress1:p1,progress2:{[id('שיינע')]:{credits:2,rounds:2},[id('מלכה')]:{credits:2},[id('פען')]:{credits:1},[id('נעכטן')]:{credits:0,rounds:1}}}),got=found(5,kind);
 assert.equal(got['גוטע'],'practicing');assert.equal(got['שיינע'],'learned','learned while practicing Story 2');
 assert.equal(got['נעכטן'],'learned','a miss in Story 2 does not take a learned word away');
 assert.equal(got['מלכה'],'learned');assert.equal(got['פען'],'practicing');assert.equal(got['פאפיר'],'new');
 assert.equal(kind[id('קעניג')],'practicing','a word of an earlier step');
});
test('unknown words and words of later steps are not colored',()=>{
 const kind=V.kinds({step:0,words1,words2,progress1:learned(words1)});
 assert.equal(kind[id('וועלט')],undefined);
 const got=found(0,kind);for(const w of words2)assert.equal(got[w.yi],w.step===0?'new':undefined,w.yi);
 assert.deepEqual(V.ranges('די גאַנצע לאַנד',all,kind),[]);
});
test('whole words and phrases only; nekudos are kept inside, punctuation stays outside',()=>{
 const words=[{id:'a',yi:'יאר',en:'year'},{id:'b',yi:'גוט יאר',en:'good year'},{id:'c',yi:'ווייט',en:'far'}],kind={a:'learned',b:'new',c:'learned'};
 const cut=t=>V.ranges(t,words,kind).map(r=>t.slice(r.start,r.end)+':'+r.kind);
 assert.deepEqual(cut('"יאָר, יאָרן פאריאר ס\'יאָר יאָר.'),['יאָר:learned','יאָר:learned']);
 assert.deepEqual(cut('אַ גוט  יאָר! גוט, יאָר'),['גוט  יאָר:new','יאָר:learned']);
 assert.deepEqual(cut('װײַט ווײַט וו\uFB1Fט'),['װײַט:learned','ווײַט:learned','וו\uFB1Fט:learned']);
});
test('the reader page loads both word lists and colors with the boy\'s own progress',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../yiddish/story2/index.html'),'utf8');
 assert.match(html,/<script src="\.\.\/content\.js"><\/script><script src="vocab\.js\?v=/);
 assert.match(html,/one: st\.story1Progress \|\| \{\}, two: st\.progress \|\| \{\}/);
 for(const css of ['.vw.learned{color:#11733b;background:#dcf5e5}','.vw.practicing{color:#a14b00;background:#ffecd2}','.vw.new{color:#1d4ed8;background:#dbeafe}']){
  assert.ok(html.includes(css));assert.ok(fs.readFileSync(path.join(__dirname,'../yiddish/reader.js'),'utf8').includes(css),'same colors as Story 1')}
});
