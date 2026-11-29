'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const WQT=require('../weekly-quiz/question-types.js');
const {weeklyQuizStudentAction,safeLaunch,completedRecord}=require('../backend/functions/weekly-quiz-student-core.cjs');
const stagingCore=require('../backend/functions-staging/weekly-quiz-student-core.cjs');

const QUESTIONS={
  mc:{q:'Where?',choices:['Tent','Tree','Cave'],correctIndex:1},
  checkbox:{type:'checkbox',q:'Pick all',choices:['A','B','C','D'],correctIndexes:[0,2]},
  truefalse:{type:'truefalse',q:'Avraham ran.',choices:['True','False'],correctIndex:0},
  highlight:{type:'highlight',q:'Tap the tent',text:'והוא ישב פתח האהל',correctWords:[3]},
  gap:{type:'gap',q:'Fill',text:'He sat at the ___ of the ___.',gapMode:'typed',answers:[['opening'],['tent','ohel']]},
  gapDrop:{type:'gap',q:'Pick',text:'Sat at the ___.',gapMode:'dropdown',options:['tent','cave','house'],answers:[['tent']]},
  sorter:{type:'sorter',q:'Order',items:['first','second','third','fourth']},
  categorizer:{type:'categorizer',q:'Group',categories:['Food','Animals'],items:[{t:'Bread',c:0},{t:'Camel',c:1},{t:'Water',c:0},{t:'Lion',c:1}]}
};

test('the three engine copies are byte-identical',()=>{
  const a=fs.readFileSync(path.join(root,'weekly-quiz/question-types.js'));
  assert.deepEqual(fs.readFileSync(path.join(root,'backend/functions/weekly-quiz-question-types.cjs')),a);
  assert.deepEqual(fs.readFileSync(path.join(root,'backend/functions-staging/weekly-quiz-question-types.cjs')),a);
});

test('grading: mc, true/false, checkbox partial credit, highlight',()=>{
  assert.equal(WQT.grade(QUESTIONS.mc,{choiceIndex:1}).correct,true);
  assert.equal(WQT.grade(QUESTIONS.mc,{choiceIndex:0}).points,0);
  assert.equal(WQT.grade(QUESTIONS.mc,{choiceIndex:9}).valid,false);
  assert.equal(WQT.grade(QUESTIONS.truefalse,{choiceIndex:0}).correct,true);
  assert.equal(WQT.grade(QUESTIONS.truefalse,{choiceIndex:1}).correct,false);
  assert.equal(WQT.grade(QUESTIONS.checkbox,{choiceIndexes:[0,2]}).points,1);
  assert.equal(WQT.grade(QUESTIONS.checkbox,{choiceIndexes:[0]}).points,0.5);
  assert.equal(WQT.grade(QUESTIONS.checkbox,{choiceIndexes:[0,2,1]}).points,0.5);
  assert.equal(WQT.grade(QUESTIONS.checkbox,{choiceIndexes:[1,3]}).points,0);
  assert.equal(WQT.grade(QUESTIONS.checkbox,{choiceIndexes:[]}).valid,false);
  assert.equal(WQT.grade(QUESTIONS.highlight,{words:[3]}).correct,true);
  assert.equal(WQT.grade(QUESTIONS.highlight,{words:[2]}).points,0);
  assert.equal(WQT.grade(QUESTIONS.highlight,{words:[99]}).valid,false);
});

test('grading: typed gaps ignore nekudos, case and punctuation; dropdown gaps; sorter; categorizer',()=>{
  assert.equal(WQT.grade(QUESTIONS.gap,{gaps:['Opening','OHEL.']}).correct,true);
  assert.equal(WQT.grade(QUESTIONS.gap,{gaps:['opening','house']}).correct,false);
  assert.equal(WQT.grade(QUESTIONS.gap,{gaps:['opening']}).valid,false);
  const heb={type:'gap',q:'x',text:'ויאמר ___',answers:[['אברהם']]};
  assert.equal(WQT.grade(heb,{gaps:['אַבְרָהָם']}).correct,true);
  assert.equal(WQT.grade(QUESTIONS.gapDrop,{gaps:['tent']}).correct,true);
  assert.equal(WQT.grade(QUESTIONS.gapDrop,{gaps:['cave']}).correct,false);
  for(const seed of ['L1','L2','other']){
    const sv=WQT.publicQuestion(QUESTIONS.sorter,{seed,reveal:true});
    assert.equal(WQT.grade(QUESTIONS.sorter,{order:sv.solution},{seed}).correct,true);
    assert.equal(WQT.grade(QUESTIONS.sorter,{order:sv.items.map((_,i)=>i)},{seed}).correct,false);
    assert.notDeepEqual(sv.items,QUESTIONS.sorter.items);
    assert.deepEqual(sv.solution.map(k=>sv.items[k]),QUESTIONS.sorter.items);
    const cv=WQT.publicQuestion(QUESTIONS.categorizer,{seed,reveal:true});
    assert.equal(WQT.grade(QUESTIONS.categorizer,{assign:cv.solution},{seed}).correct,true);
    assert.equal(WQT.grade(QUESTIONS.categorizer,{assign:cv.solution.map(c=>1-c)},{seed}).correct,false);
    assert.equal(WQT.grade(QUESTIONS.categorizer,{assign:[0]},{seed}).valid,false);
  }
});

test('publicQuestion without reveal leaks no answer key',()=>{
  for(const [name,q] of Object.entries(QUESTIONS)){
    const v=WQT.publicQuestion(q,{seed:'x'}),json=JSON.stringify(v);
    for(const key of ['correctIndex','correctIndexes','correctWords','answers','solution'])assert.ok(!json.includes('"'+key+'"'),`${name} leaks ${key}`);
    assert.equal(v.pub,true);
  }
  const s=WQT.publicQuestion(QUESTIONS.sorter,{seed:'x'});
  assert.notDeepEqual(s.items,QUESTIONS.sorter.items);
  const c=JSON.stringify(WQT.publicQuestion(QUESTIONS.categorizer,{seed:'x'}).items);
  assert.ok(!c.includes('"c"'));
  assert.ok(JSON.stringify(WQT.publicQuestion(QUESTIONS.categorizer,{seed:'x',reveal:true})).includes('solution'));
});

test('CSV import: the sample file gives one question of every type',()=>{
  const r=WQT.importRows(WQT.parseCSV(WQT.sampleCSV()),{skillType:'general'});
  assert.deepEqual(r.problems,[]);
  const types=new Set(r.questions.map(x=>WQT.typeOf(x.question)));
  assert.deepEqual([...types].sort(),[...WQT.TYPE_IDS].sort());
  const gaps=r.questions.filter(x=>x.question.type==='gap').map(x=>x.question.gapMode).sort();
  assert.deepEqual(gaps,['dropdown','typed','typed']);
  assert.ok(r.questions.some(x=>x.question.type==='gap'&&WQT.gapCount(x.question.text)===2),'a two-gap example');
  const hl=r.questions.find(x=>x.question.type==='highlight').question;
  assert.equal(hl.text,"וַיֵּרָא אֵלָיו ה' בְּאֵלֹנֵי מַמְרֵא וְהוּא יֹשֵׁב פֶּתַח הָאֹהֶל.");
});

test('Hint, Explanation and Points columns import; the explanation only reaches students with the answer',()=>{
  const r=WQT.importRows(WQT.parseCSV(WQT.sampleCSV()),{skillType:'general'});
  const mc=r.questions[0].question;
  assert.equal(mc.hint,'Think about the heat of the day.');
  assert.match(mc.explanation,/opening of the tent/);
  assert.equal(mc.points,1);
  assert.equal(WQT.publicQuestion(mc,{}).hint,mc.hint);
  assert.equal(WQT.publicQuestion(mc,{}).explanation,undefined);
  assert.equal(WQT.publicQuestion(mc,{reveal:true}).explanation,mc.explanation);
  const bad=WQT.importRows(WQT.parseCSV('Type,Question,Choice A,Choice B,Correct answer,Points\nMultiple choice,Q?,a,b,A,lots'),{});
  assert.equal(bad.questions.length,1);assert.equal(bad.questions[0].question.points,undefined);assert.equal(bad.warnings.length,1);
  // editor round trip keeps the extras
  const row=WQT.toEditor(mc,'general');assert.equal(row.hint,mc.hint);
  assert.deepEqual(WQT.cleanQuestion(row,'general').question.points,1);
  // the sample sheets
  assert.ok(WQT.helpRows().some(x=>/Sorter/.test(x[0])&&/CORRECT order/.test(x[1])));
  assert.ok(WQT.helpRows().some(x=>/Categorizer/.test(x[0])&&/Extra/.test(x[1])&&/group number/.test(x[1])));
  assert.ok(WQT.helpRows().some(x=>/Checkboxes/.test(x[0])&&/;/.test(x[1])));
});

test('CSV import: old no-header format, pasted tabs, and malformed rows',()=>{
  const old=WQT.importRows(WQT.parseCSV('What?\tA\tB\tC\tB\nWho?\tX\tY\tZ\tc'));
  assert.equal(old.questions.length,2);
  assert.equal(old.questions[0].question.correctIndex,1);
  const bad=WQT.importRows(WQT.parseCSV('Type,Question,Choice A,Choice B,Correct answer\nBogus,Hi,a,b,A\nTrue/False,Statement,,,maybe\nMultiple choice,Q?,a,b,Z\nCheckboxes,Q?,a,b,c,A'));
  assert.equal(bad.questions.length,0);
  assert.equal(bad.problems.length,4);
});

test('server: launch hides keys for every type until reveal or release',()=>{
  const launch={classId:'a',showScore:false,questionStates:{1:{open:true,reveal:true}},quizSnapshot:{title:'T',questions:[QUESTIONS.checkbox,QUESTIONS.sorter]}};
  for(const core of [{safeLaunch}]){
    const v=core.safeLaunch('L1',launch);
    assert.equal(JSON.stringify(v.quizSnapshot.questions[0]).includes('correctIndexes'),false);
    assert.ok(v.quizSnapshot.questions[1].solution);
  }
  assert.ok(stagingCore.safeLaunch('L1',{...launch,showScore:true}).quizSnapshot.questions[0].correctIndexes);
});

function fixture(questions,extra={}){
  const data={
    'b3Games/students/s1/profile':{name:'Student One',classId:'alpha'},
    'b3Games/students/s1/memberships':{alpha:{workspaceId:'b3-2026',classId:'alpha',active:true}},
    'b3Games/workspaces/b3-2026/classes/alpha':{active:true,toolGrants:{'weekly-quiz':true},members:{s1:{active:true}}},
    'b3Quiz/classes/alpha/launches/L1':{classId:'alpha',started:true,mode:'test',showScore:false,quizSnapshot:{title:'Mixed',questions},...extra}
  };
  const read=p=>{const parts=p.split('/');for(const k of Object.keys(data)){if(p===k)return structuredClone(data[k]);if(p.startsWith(k+'/')){let v=data[k];for(const part of p.slice(k.length+1).split('/'))v=v&&v[part];return v===undefined?null:structuredClone(v);}}
    const pre=p+'/',m=Object.entries(data).filter(([k])=>k.startsWith(pre));if(m.length){const r={};for(const [k,v] of m)r[k.slice(pre.length)]=structuredClone(v);return r;}return null;};
  const get=async p=>read(p),tx=async(p,u)=>{const cur=read(p),next=u(cur);if(next===undefined)return{committed:false};data[p]=structuredClone(next);return{committed:true};};
  return {data,get,set:async()=>{},tx};
}
const student={b3StudentRole:'student',b3StudentId:'s1',b3ClassId:'alpha'};
const act=(fx,body,now=1700000000000)=>weeklyQuizStudentAction({...fx,decoded:student,body,now});

test('server end-to-end: answer, partial credit, complete for a mixed quiz',async()=>{
  const qs=[QUESTIONS.mc,QUESTIONS.checkbox,QUESTIONS.truefalse,QUESTIONS.highlight,QUESTIONS.gap,QUESTIONS.sorter,QUESTIONS.categorizer];
  const fx=fixture(qs);
  const view=(await act(fx,{action:'launch',launchId:'L1'})).launch.quizSnapshot.questions;
  assert.deepEqual(view.map(q=>q.type),['mc','checkbox','truefalse','highlight','gap','sorter','categorizer']);
  const wrongSorter=view[5].items.map((_,i)=>i);
  await act(fx,{action:'answer',launchId:'L1',questionIndex:0,choiceIndex:1});
  await act(fx,{action:'answer',launchId:'L1',questionIndex:1,answer:{choiceIndexes:[0]}});
  await act(fx,{action:'answer',launchId:'L1',questionIndex:2,choiceIndex:1});
  await act(fx,{action:'answer',launchId:'L1',questionIndex:3,answer:{words:[3]}});
  await act(fx,{action:'answer',launchId:'L1',questionIndex:4,answer:{gaps:['opening','Tent']}});
  await act(fx,{action:'answer',launchId:'L1',questionIndex:5,answer:{order:wrongSorter}});
  const sol=WQT.publicQuestion(QUESTIONS.categorizer,{seed:'L1',reveal:true}).solution;
  assert.deepEqual(view[6].items.map(x=>x.t),WQT.publicQuestion(QUESTIONS.categorizer,{seed:'L1'}).items.map(x=>x.t));
  await act(fx,{action:'answer',launchId:'L1',questionIndex:6,answer:{assign:sol}});
  const saved=i=>fx.data['b3Quiz/classes/alpha/responses/L1/s1/'+i];
  assert.equal(saved(1).points,0.5);assert.equal(saved(1).correct,false);assert.equal(saved(1).choiceIndex,-1);
  assert.equal(saved(0).correct,true);assert.equal(saved(2).correct,false);
  assert.equal(saved(5).correct,false);assert.equal(saved(6).correct,true);
  await assert.rejects(act(fx,{action:'answer',launchId:'L1',questionIndex:3,answer:{words:[3]}}),{status:409});
  await assert.rejects(act(fx,{action:'answer',launchId:'L1',questionIndex:99,answer:{}}),{status:400});
  const done=await act(fx,{action:'complete',launchId:'L1'});
  assert.deepEqual(done.completion,{completedAt:1700000000000});
  const rec=fx.data['b3Quiz/classes/alpha/completions/L1/s1'];
  assert.equal(rec.correct,4.5); // mc 1 + checkbox .5 + highlight 1 + gap 1 + categorizer 1
  assert.equal(rec.total,7);assert.equal(rec.pct,64);
});

test('server: invalid payloads for new types are refused',async()=>{
  const fx=fixture([QUESTIONS.checkbox,QUESTIONS.sorter,QUESTIONS.gap]);
  await assert.rejects(act(fx,{action:'answer',launchId:'L1',questionIndex:0,choiceIndex:0}),{status:400});
  await assert.rejects(act(fx,{action:'answer',launchId:'L1',questionIndex:0,answer:{choiceIndexes:[7]}}),{status:400});
  await assert.rejects(act(fx,{action:'answer',launchId:'L1',questionIndex:1,answer:{order:[0,0,1,2]}}),{status:400});
  await assert.rejects(act(fx,{action:'answer',launchId:'L1',questionIndex:2,answer:{gaps:['x']}}),{status:400});
});

test('completedRecord sums partial points; old responses still count by correct flag',()=>{
  const launch={quizSnapshot:{questions:[{},{},{}]}};
  const rec=completedRecord(launch,{0:{correct:true},1:{points:0.33,correct:false},2:{correct:false}},5);
  assert.equal(rec.correct,1.33);assert.equal(rec.pct,44);assert.equal(rec.answered,3);
});

test('partial credit for highlight, gap, sorter and categorizer',()=>{
  const W=require('../weekly-quiz/question-types.js');
  const hl={type:'highlight',q:'t',text:'a b c d e',correctWords:[0,2]};
  assert.equal(W.grade(hl,{words:[0]}).points,0.5);
  assert.equal(W.grade(hl,{words:[0,2]}).points,1);
  assert.equal(W.grade(hl,{words:[0,1]}).points,0);
  const gap={type:'gap',q:'',text:'x ___ y ___',gapMode:'typed',answers:[['a'],['b']]};
  assert.equal(W.grade(gap,{gaps:['a','z']}).points,0.5);
  const so={type:'sorter',q:'s',items:['1','2','3','4']},v=W.publicQuestion(so,{reveal:true,seed:'S'});
  assert.equal(W.grade(so,{order:v.solution},{seed:'S'}).points,1);
  const swapped=v.solution.slice();[swapped[0],swapped[1]]=[swapped[1],swapped[0]];
  assert.equal(W.grade(so,{order:swapped},{seed:'S'}).points,0.5);
  const ca={type:'categorizer',q:'c',categories:['A','B'],items:[{t:'1',c:0},{t:'2',c:0},{t:'3',c:1},{t:'4',c:1}]},cv=W.publicQuestion(ca,{reveal:true,seed:'S'});
  const wrong=cv.solution.slice();wrong[0]=1-wrong[0];
  assert.equal(W.grade(ca,{assign:wrong},{seed:'S'}).points,0.75);
});

test('Hebrew read-aloud: pointed words become Ashkenazi English spellings, in order, nothing skipped',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  globalThis.window=globalThis;
  vm.runInThisContext(fs.readFileSync(require('node:path').join(__dirname,'..','weekly-quiz','hebrew-speech-fixes.js'),'utf8'));
  const H=require('../weekly-quiz/hebrew-speech.js');
  const expect={'בְּרֵאשִׁית':'berayshis','וַיַּרְא':'vayar','תּוֹרָה':'toyroh','שָׁלוֹם':'sholoym','מִצְוֹת':'mitzvoys','צֶדֶק':'tzedek','חַיִּים':'khayim','יְהֹוָה':'Hashem'};
  for(const [w,t] of Object.entries(expect))assert.equal(H.transliterate(w),t,w);
  assert.equal(H.speakable('Where was אברהם sitting? ויאמר אל לוט'),'Where was Avrohom sitting? vayoymer el Lot');
  assert.equal(H.speakable('Pick פֶּתַח־הָאֹהֶל now'),'Pick pesakh ho-oyhel now');
  assert.ok(!/[֐-׿]/.test(H.speakable('וַיֵּרָא אֵלָיו בְּאֵלֹנֵי מַמְרֵא')),'no Hebrew left');
  // the fix list wins, with or without nekudos
  globalThis.WQ_HEBREW_FIXES['תֹּהוּ']='toyhoo';
  assert.equal(H.transliterate('תֹּהוּ'),'toyhoo');
  delete globalThis.WQ_HEBREW_FIXES['תֹּהוּ'];
});
