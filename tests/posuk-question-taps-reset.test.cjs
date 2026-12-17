// Words tapped on one posuk must not stay tapped (unseen) on the next one. They did: the leftover positions went past the end of a
// shorter posuk, the server refused every try ("Invalid selection") and the boy only saw "Could not check your answer".
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {gradePosukAnswer}=require('../backend/functions/posuk-answer-grading.cjs');
const html=fs.readFileSync(process.env.STUDENT_HTML||'record_pesukim/student.html','utf8');
function fn(name){   // the real function, cut out of the page: from its first line to the closing brace in column 0
  const at=html.search(new RegExp('^(async )?function '+name+'\\(','m'));
  assert.ok(at>=0,name+' not found');
  return html.slice(at,at+html.slice(at).search(/^\}/m)+1);
}
const LONG='one two three four five six seven eight nine ten',SHORT='alpha beta gamma delta';
function page(){
  const els={},timers=[],sent=[];
  const el=id=>els[id]||(els[id]={id,textContent:'',kids:[],set innerHTML(v){this.kids=[];},get innerHTML(){return '';},
    appendChild(k){this.kids.push(k);},setAttribute(){},classList:{toggle(){},add(){},remove(){},contains(){return false;}}});
  const c={window:{POSUK_TOOL_MODE:'test-me'},console,timers,sent,el,
    document:{getElementById:el,createElement:()=>el('button'+Math.random())},
    setTimeout:f=>timers.push(f),
    GRADE_QUESTION_ANSWER_URL:'x',currentPosukNum:1,currentPosukText:'',currentPosukTranslation:'t',currentSelectionParts:[],
    generatedQuestionLoadToken:0,comprehensionQuestionLoadFailed:false,
    comprehensionQuestions:[],comprehensionQIndex:0,comprehensionQResults:{},questionTryCounts:{},questionSelectionDrafts:{},comprehensionMode:'questions',
    renderComprehensionQuestionUI(){const q=c.comprehensionQuestions[c.comprehensionQIndex];if(q)c.renderQuestionWordChoices(q,c.comprehensionQResults[c.comprehensionQIndex]);},
    renderQuestionResult(){},renderAnsweredQuestionHistory(){},renderQuestionFinalScore(){},autosaveComprehensionQuestions:async()=>{},
    restoreSavedQuestionResults:async()=>{},generatedQuestionCacheKey:()=>'k',
    getGeneratedQuestionsForPart:async part=>part.questions,
    // the real server check, so a refused selection fails here exactly as it does live
    B3PaidApi:{fetch:async(_u,o)=>{const input=JSON.parse(o.body);sent.push(input);
      try{const r=await gradePosukAnswer(input,async()=>{throw new Error('no AI in tests');},c.key);return {ok:true,json:async()=>r};}
      catch(e){c.serverError=e.message;return {ok:false};}}}};
  vm.createContext(c);
  const names=['buildComprehensionQuestions','completeGeneratedComprehensionQuestions','resetComprehensionQuestionState','gradeCurrentQuestionAnswer','getQuestionPosukWords','renderQuestionWordChoices'];
  if(/function wordsInThisPosuk\(/.test(html))names.push('wordsInThisPosuk');
  vm.runInContext(names.map(fn).join('\n'),c);
  c.open=async(posukNum,text,answers)=>{
    c.currentPosukNum=posukNum;c.currentPosukText=text;
    c.currentSelectionParts=[{posukNum,text,translation:'t',questions:answers.map((a,i)=>({posukNum,question:'q'+posukNum+'-'+i,answerWordSets:[a]}))}];
    c.resetComprehensionQuestionState();await new Promise(r=>setImmediate(r));
    c.key=c.comprehensionQuestions[0];
  };
  c.buttons=()=>el('questionWordChoices').kids;
  c.tapped=()=>c.buttons().map((b,i)=>/selected/.test(b.className)?i:-1).filter(i=>i>=0);
  return c;
}
test('taps on a long posuk do not block the answer on the next, shorter posuk',async()=>{
  const c=page();
  await c.open(1,LONG,[[8,9]]);
  c.buttons()[8].onclick();c.buttons()[9].onclick();
  await c.open(2,SHORT,[[1]]);
  c.buttons()[1].onclick();
  await c.gradeCurrentQuestionAnswer();
  assert.equal(c.serverError,undefined);
  assert.deepEqual(c.sent.at(-1).selectionIndices,[1]);
  assert.equal(c.comprehensionQResults[0].verdict,'correct');
});
test('the next posuk starts with no word already tapped',async()=>{
  const c=page();
  await c.open(1,LONG,[[2]]);
  c.buttons()[2].onclick();
  await c.open(2,SHORT,[[1]]);
  assert.deepEqual(c.tapped(),[]);
  await c.gradeCurrentQuestionAnswer();
  assert.equal(c.sent.length,0);
  assert.match(c.el('comprehensionGradingMsg').textContent,/Tap one or more words/);
});
test('going between questions of the same posuk still keeps what he tapped',async()=>{
  const c=page();
  await c.open(1,LONG,[[2],[3]]);
  c.buttons()[2].onclick();
  c.comprehensionQIndex=1;c.renderComprehensionQuestionUI();
  assert.deepEqual(c.tapped(),[]);
  c.comprehensionQIndex=0;c.renderComprehensionQuestionUI();
  assert.deepEqual(c.tapped(),[2]);
});
test('a position past the last word is never shown or sent',async()=>{
  const c=page();
  await c.open(2,SHORT,[[1]]);
  c.questionSelectionDrafts[0]=[1,9];
  c.renderComprehensionQuestionUI();
  assert.deepEqual(c.tapped(),[1]);
  await c.gradeCurrentQuestionAnswer();
  assert.deepEqual(c.sent.at(-1).selectionIndices,[1]);
});
test('moving on right after a correct answer does not skip the first question of the new posuk',async()=>{
  const c=page();
  await c.open(1,LONG,[[2],[3]]);
  c.buttons()[2].onclick();
  await c.gradeCurrentQuestionAnswer();
  await c.open(2,SHORT,[[1],[2]]);
  c.timers.forEach(f=>f());
  assert.equal(c.comprehensionQIndex,0);
});
