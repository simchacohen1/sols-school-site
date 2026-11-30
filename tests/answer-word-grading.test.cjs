const test=require('node:test'),assert=require('node:assert/strict');
const {gradeByAnswerWords,findKeyedQuestion}=require('../backend/functions/answer-word-grading.cjs');
const {gradePosukAnswer}=require('../backend/functions/posuk-answer-grading.cjs');
test('exact match is full credit',()=>{const r=gradeByAnswerWords([2,1],[[1,2]],6);assert.equal(r.verdict,'correct');assert.equal(r.credit,1);assert.equal(r.partial,false);});
test('any stored set can match',()=>{assert.equal(gradeByAnswerWords([4],[[1,2],[4]],6).credit,1);});
test('close overlap is partial credit and still correct',()=>{const r=gradeByAnswerWords([1,2,3],[[1,2]],6);assert.equal(r.verdict,'correct');assert.equal(r.partial,true);assert.equal(r.credit,0.67);});
test('tiny overlap is a close hint, not correct',()=>{const r=gradeByAnswerWords([1,2,3,4,5],[[1,2]],6);assert.equal(r.verdict,'incorrect');assert.match(r.feedback,/close/);});
test('no overlap is incorrect',()=>{const r=gradeByAnswerWords([5],[[1,2]],6);assert.equal(r.verdict,'incorrect');assert.deepEqual(r.answerWordSets,[]);});
test('no stored words or bad sets -> null (AI fallback)',()=>{assert.equal(gradeByAnswerWords([1],[],6),null);assert.equal(gradeByAnswerWords([1],undefined,6),null);assert.equal(gradeByAnswerWords([1],[[99]],6),null);});
test('finds question by text when index is off',()=>{assert.equal(findKeyedQuestion([{question:'A?'},{question:'B?'}],'b?',0).question,'B?');});
const base={question:'Who?',posukText:'ויבאו שני המלאכים סדמה',posukTranslation:'The two angels came.'};
test('Chumash: stored words grade with no AI call',async()=>{
 const r=await gradePosukAnswer({...base,selectionIndices:[1,2]},async()=>{throw Error('AI must not be called')},{answerWordSets:[[1,2]]});
 assert.equal(r.verdict,'correct');assert.equal(r.gradedBy,'answer-words');
});
test('Chumash: no stored words falls back to AI',async()=>{
 let called=false;
 const r=await gradePosukAnswer({...base,selectionIndices:[2]},async()=>{called=true;return {verdict:'correct',answerHebrewPhrases:['המלאכים']}},{});
 assert.equal(called,true);assert.equal(r.verdict,'correct');
});
