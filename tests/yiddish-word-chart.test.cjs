// Yiddish teacher page: the boy-by-word chart (yiddish/word-chart.js, issue 1578), on the real word lists. Fictional boys only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const W=require('../yiddish/word-chart.js');
const box={window:{}};for(const f of ['content.js','story2/words.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../yiddish',f),'utf8'),box);
const words1=box.window.YIDDISH_CONTENT.words,C2=box.window.YIDDISH_STORY_2_CONTENT,words2=C2.words;
const sections=[0,1,2,3].map(g=>({words:words1.filter(w=>w.group===g).map(w=>w.id)}));
const data=(over={})=>({words1,words2,track:'all',teacherOnly:true,config:{sections,unlocked:{et:4,wt:1},unlockedSteps:{et:8,wt:1}},config2:{sections:C2.sections,unlocked:{et:1,wt:0},unlockedSteps:{et:1,wt:0}},
 roster:{a:{name:'Boy A',classId:'et'},b:{name:'Boy B',classId:'et'},c:{name:'Boy C',classId:'wt'},gone:{name:'No class'}},
 students:{a:{words:{[words1[0].id]:{credits:2,rounds:2},[words1[1].id]:{credits:1,rounds:3},[words1[2].id]:{credits:0,rounds:1}},lastActive:5},b:{},c:{}},
 students2:{a:{words:{[words1[1].id]:{credits:2,rounds:2},[words1[0].id]:{credits:0,rounds:1},[words2[0].id]:{credits:1,rounds:1}},lastActive:9}},...over});
const plan=d=>W.plan(d.words1,d.words2,d.config,d.config2),by=(list,id)=>list.find(x=>x.id===id);

test('all 64 words once, in lesson order, with their step',()=>{
 const p=plan(data());assert.equal(p.length,64);assert.equal(new Set(p.map(w=>w.id)).size,64);
 for(const n of [1,2])assert.deepEqual(p.filter(w=>w.story===n).map(w=>w.step),Array.from({length:32},(_,i)=>Math.floor(i/4)+1));
});
test('learned, practicing, not started, and not opened are told apart; every boy is there',()=>{
 const d=data(),p=plan(d),boys=W.boys(d),s=(w,b)=>W.status(by(p,w.id),by(boys,b));
 assert.deepEqual(boys.map(b=>b.name),['Boy A','Boy B','Boy C'],'also boys with no records; not one without a class');
 assert.equal(s(words1[0],'a'),'learned');assert.equal(s(words1[2],'a'),'practicing','a wrong answer is still practice');assert.equal(s(words1[5],'a'),'none');
 assert.equal(s(words1[0],'b'),'none');assert.equal(s(words1[0],'c'),'none');assert.equal(s(words1[4],'c'),'closed','his class has only step 1 open');
 assert.equal(s(words2[4],'a'),'closed');assert.equal(s(words2[1],'a'),'none');assert.equal(s(words2[0],'c'),'closed');
});
test('a Story 1 word practiced in Story 2 is one word with the better record; one learned in neither is not promoted',()=>{
 const d=data(),p=plan(d),a=by(W.boys(d),'a');
 assert.equal(W.status(by(p,words1[1].id),a),'learned','learned in Story 2');assert.equal(W.status(by(p,words1[0].id),a),'learned','a miss in Story 2 takes nothing away');
 assert.equal(W.status(by(p,words2[0].id),a),'practicing');assert.equal(p.filter(w=>w.id===words1[1].id).length,1);
});
test('practice on a step closed later still counts; missing progress and dropped words are not "not started"',()=>{
 const d=data();d.config.unlockedSteps.et=0;let p=plan(d),b=W.boys(d);
 assert.equal(W.status(by(p,words1[0].id),by(b,'a')),'learned');assert.equal(W.status(by(p,words1[5].id),by(b,'a')),'closed');
 const e=data();delete e.students.b;e.config.sections=sections.map((s,i)=>i?s:{words:s.words.slice(1)});p=plan(e);b=W.boys(e);
 assert.equal(W.status(by(p,words1[5].id),by(b,'b')),'unknown');assert.equal(W.status(by(p,words1[0].id),by(b,'c')),'off');assert.equal(W.status(by(p,words1[0].id),by(b,'a')),'learned');
});
test('Story 2 is "not started" only for a boy the server lets in: a server that still needs Story 1 finished shows it as not opened',()=>{
 const done=Object.fromEntries(words1.map(w=>[w.id,{credits:0,rounds:1}])),almost={...done};delete almost[words1[31].id];
 for(const [teacherOnly,want] of [[true,{b:'none',d:'none',f:'none'}],[undefined,{b:'closed',d:'none',f:'closed'}]]){
  const d=data({teacherOnly});d.roster={b:{name:'No record',classId:'et'},d:{name:'Finished',classId:'et'},f:{name:'Almost',classId:'et'}};d.students={b:{},d:{words:done},f:{words:almost}};d.students2={f:{words:{[words2[0].id]:{credits:2,rounds:2}}}};
  const p=plan(d),b=W.boys(d);
  for(const id of ['b','d','f']){assert.equal(W.status(by(p,words2[1].id),by(b,id)),want[id],id+' '+teacherOnly);assert.equal(W.status(by(p,words2[4].id),by(b,id)),'closed','a closed step, always')}
  assert.equal(W.status(by(p,words2[0].id),by(b,'f')),'learned','what he has practiced always shows');
 }
});
test('counts and percent use only the boys it applies to',()=>{
 assert.deepEqual(W.tally(['learned','practicing','none','none','closed','unknown','off']),{learned:1,practicing:1,none:2,closed:1,off:1,unknown:1,total:4,percent:25});
 assert.equal(W.tally(['closed']).percent,null);
});
test('filters: story, step, status, class and search by word, meaning or boy',()=>{
 const d=data(),p=plan(d),b=W.boys(d),f=o=>W.filtered(p,b,{story:'all',step:'all',show:'all',search:'',...o});
 assert.equal(f({story:'2'}).words.length,32);assert.equal(f({story:'1',step:'3'}).words.length,4);
 assert.deepEqual(f({show:'learned'}).words.map(w=>w.id).sort(),[words1[0].id,words1[1].id].sort());assert.deepEqual(f({show:'learned'}).boys.map(x=>x.id),['a']);
 assert.deepEqual(f({search:'money'}).words.map(w=>w.en),['money']);assert.deepEqual(f({search:words1[0].yiNikud}).words.map(w=>w.id),[words1[0].id]);
 assert.deepEqual(f({search:'boy b'}).boys.map(x=>x.id),['b']);assert.equal(f({search:'boy b'}).words.length,64);assert.equal(f({search:'zzz'}).words.length,0);
 assert.deepEqual(W.boys(data({track:'wt'})).map(x=>x.id),['c']);
});
test('a class with only opened sections saved (no steps) and a class without Story 2',()=>{
 const d=data();delete d.config.unlockedSteps;assert.equal(W.openSteps(d.config,'wt'),2);assert.equal(W.openSteps(d.config,'zz'),0);
 assert.equal(plan(data({config2:null})).length,32);
});
test('the chart never reads or saves by itself and shows names as plain text',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../yiddish/word-chart.js'),'utf8');
 assert.doesNotMatch(src,/YiddishAPI|fetch\(|firebase|localStorage|sessionStorage|innerHTML|insertAdjacentHTML/);
});
