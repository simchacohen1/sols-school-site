// Story 2 reader: learned / practicing / new colors (yiddish/story2/vocab.js), on the real story and word lists.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const V=require('../yiddish/story2/vocab.js');
const box={window:{}};for(const f of ['content.js','story2/story.js','story2/words.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../yiddish',f),'utf8'),box);
const words1=box.window.YIDDISH_CONTENT.words,C=box.window.YIDDISH_STORY_2_CONTENT,words2=C.words,paras=box.window.YIDDISH_STORY_2.paras,all=[...words2,...words1];
const found=(step,kind)=>{const out={};for(let p=C.steps[step].first;p<=C.steps[step].last;p++)for(const r of V.ranges(paras[p],all,kind))out[r.word.yi]=r.kind;return out};
const id=yi=>all.find(w=>w.yi===yi).id;

test('every Story 1 word in every step is colored as introduced earlier, also when it is not in the step\'s own review list',()=>{
 const got=found(5,V.kinds({step:5,words1,words2}));
 for(const yi of ['נעכטן','גוטע','שיינע']){assert.ok(!C.known[5].includes(id(yi)),yi+' is not on the step 6 list');assert.equal(got[yi],'earlier',yi)}
 // All 8 steps: every whole word of the text that is a Story 1 word is found, counted in a separate simple way.
 const plain=s=>s.replace(/ײ/g,'יי').replace(/װ/g,'וו').replace(/ױ/g,'וי').replace(/[֑-ׇ]/g,'');
 paras.forEach((t,p)=>assert.equal(V.ranges(t,words1,V.kinds({step:0,words1})).length,plain(t).split(/[^א-ת]+/).filter(x=>words1.some(w=>w.yi===x)).length,'paragraph '+p));
});
test('each step: its own words are "now", earlier steps "earlier", later steps not colored',()=>{
 for(let step=0;step<8;step++){const kind=V.kinds({step,words1,words2});
  for(const w of words2)assert.equal(kind[w.id],w.step===step?'now':w.step<step?'earlier':undefined,w.yi+' in step '+(step+1));
  for(const w of words1)assert.equal(kind[w.id],'earlier');
  for(const w of words2.filter(w=>w.step===step))assert.equal(found(step,kind)[w.yi],'now',w.yi+' is in the text of its own step');}
 assert.deepEqual(V.ranges('די גאַנצע לאַנד',all,V.kinds({step:7,words1,words2})),[],'an unknown word');
});
test('a boy\'s progress cannot change the colors',()=>{
 const progress1=Object.fromEntries(words1.map((w,i)=>[w.id,{credits:i%3,rounds:1}]));
 assert.deepEqual(V.kinds({step:5,words1,words2,progress1,progress2:progress1}),V.kinds({step:5,words1,words2}));
 for(const f of ['story2/vocab.js','reader.js'])assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'../yiddish',f),'utf8'),/credits|\.progress/,f+' does not read progress');
 assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'../yiddish/story2/index.html'),'utf8'),/story1Progress|\bst\.progress/);
});
test('a word the teacher took out of the class\'s Story 1 lessons is not colored as introduced',()=>{
 const story1Words=words1.map(w=>w.id).filter(x=>x!==id('נעכטן')),kind=V.kinds({step:5,words1,words2,story1Words}),got=found(5,kind);
 assert.equal(kind[id('נעכטן')],undefined);assert.equal(got['נעכטן'],undefined);assert.equal(got['גוטע'],'earlier');
 assert.deepEqual(V.kinds({step:5,words1,words2,story1Words:null}),V.kinds({step:5,words1,words2}),'list not known: the standard list');
 const html=fs.readFileSync(path.join(__dirname,'../yiddish/story2/index.html'),'utf8');
 assert.match(html,/id="vocabEarlier">Previously introduced</);assert.ok(html.includes("' (standard word list)'"),'the legend says so when the class\'s list is not known');
});
test('whole words and phrases only; nekudos are kept inside, punctuation stays outside',()=>{
 const words=[{id:'a',yi:'יאר',en:'year'},{id:'b',yi:'גוט יאר',en:'good year'},{id:'c',yi:'ווייט',en:'far'}],kind={a:'learned',b:'new',c:'learned'};
 const cut=t=>V.ranges(t,words,kind).map(r=>t.slice(r.start,r.end)+':'+r.kind);
 assert.deepEqual(cut('"יאָר, יאָרן פאריאר ס\'יאָר יאָר.'),['יאָר:learned','יאָר:learned']);
 assert.deepEqual(cut('אַ גוט  יאָר! גוט, יאָר'),['גוט  יאָר:new','יאָר:learned']);
 assert.deepEqual(cut('װײַט ווײַט וו\uFB1Fט'),['װײַט:learned','ווײַט:learned','וו\uFB1Fט:learned']);
});
test('both readers: the same two colors and legend, and Story 2 colors without a signed-in boy',()=>{
 assert.match(fs.readFileSync(path.join(__dirname,'../yiddish/reader.js'),'utf8'),/<span class="vw earlier">Previously introduced<\/span>/);
 const read=f=>fs.readFileSync(path.join(__dirname,'../yiddish',f),'utf8'),html=read('story2/index.html'),one=read('reader.js');
 assert.match(html,/<script src="\.\.\/content\.js"><\/script><script src="vocab\.js\?v=/);
 for(const part of ['.vw.earlier{color:#11733b;background:#dcf5e5}','.vw.now{color:#1d4ed8;background:#dbeafe}','<span class="vw now">Learning now</span>']){assert.ok(html.includes(part),part);assert.ok(one.includes(part),part)}
 const paint=html.slice(html.indexOf('function paintVocab()'),html.indexOf('// Without the class\'s own list'));
 assert.doesNotMatch(paint,/session|progress/i);
});

test('teacher colors: the class list is used even when the one-time sign-in signal answers too early',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const html=fs.readFileSync(path.join(__dirname,'../yiddish/story2/index.html'),'utf8').replace(/\r\n/g,'\n');
 const start=html.indexOf('  async function teacherStory1Words() {'),src=html.slice(start,html.indexOf('\n  }\n',start)+4);
 const teacher={getIdToken:async()=>'t'};
 // answers[n]: what listener n is told (once, never corrected, as on the real page); null = the sign-in code is not loaded yet.
 const run=async(first,answers)=>{const lists=[],calls=[],waits=[];let n=0;const window={B3TeacherAccountReady:Promise.resolve(first),YiddishAPI:{call:async(action,data)=>{calls.push([action,data.classId]);return {story1Words:['a']}}},
   get B3SiteSettings(){const a=answers[Math.min(n++,answers.length-1)];return a&&{onAuthStateChanged:cb=>setImmediate(()=>cb(...a))}}};
  const setTimeout=(f,ms)=>{waits.push(ms);setImmediate(()=>setImmediate(f))};
  await vm.runInNewContext('('+src.trim()+')',{window,setTimeout,location:{search:''},URLSearchParams,setStory1Words:l=>lists.push(l)})();await new Promise(r=>globalThis.setTimeout(r,100));return {lists,calls,listened:n,waits}};
 const access={classIds:['alpha']},asked=[['teacherStory1Words','alpha']],no=[null,false],yes=[teacher,true,access];
 const good=async(first,answers,lists,why)=>{const r=await run(first,answers);assert.deepEqual([r.lists,r.calls],[lists,asked],why);return r};
 await good({user:teacher,authorized:true,access},[yes],[['a']]);
 const late=await good({authorized:false},[no,no,yes],[null,['a']],'the first listeners are told no and never corrected');assert.equal(late.listened,3,'stops once he is known');
 await good({authorized:false},[null,null,yes],[null,['a']],'the sign-in code arrives late');
 const never=await run({authorized:false},[no]);assert.deepEqual([never.lists,never.calls,never.listened],[[null],[],10],'not a teacher: the standard list, nothing asked, and it stops');
 assert.deepEqual(never.waits,[1,2,3,4,5,6,7,8,9,10].map(x=>x*1000));
});
