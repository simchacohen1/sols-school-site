// Story 2 (Living Dream) game content matches the story and the word list.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ROOT=path.join(__dirname,'..');
const box={window:{}};
for(const f of ['yiddish/story2/story.js','yiddish/story2/words.js','yiddish/story2/activities.js'])vm.runInNewContext(fs.readFileSync(path.join(ROOT,f),'utf8'),box);
// Plain copies: objects made inside the vm sandbox are not deepEqual to ordinary ones.
const own=v=>JSON.parse(JSON.stringify(v));
const S=own(box.window.YIDDISH_STORY_2),W=own(box.window.YIDDISH_STORY_2_CONTENT),A=own(box.window.YIDDISH_STORY_2_ACTIVITIES);
const backend=require('../backend/functions/yiddish-service/story2.json');
const plain=s=>String(s).replace(/[֑-ׇ]/g,'');

test('page and backend have the same Story 2 steps and words',()=>{
 assert.deepEqual(W.words.map(w=>w.id),backend.words.map(w=>w.id));
 assert.deepEqual(W.sections,backend.sections);assert.deepEqual(W.known,backend.known);assert.deepEqual(W.steps,backend.steps);
});
test('every Story 2 word has a Missing Word sentence and a Sound Builder that spells it',()=>{
 for(const w of W.words){
  assert.match(A.sentences[w.yi]||'',/___/,w.yi+' needs a sentence');
  const parts=A.sounds[w.yi];assert.ok(parts,w.yi+' needs sounds');
  assert.equal(parts.map(p=>p.raw).join(''),w.yi,'sound parts spell '+w.yi);
  assert.ok(parts.some(p=>p.choices),w.yi+' has something to build');
  for(const p of parts)if(p.choices){assert.ok(p.choices.includes(p.answer));assert.equal(plain(p.answer),p.raw);assert.equal(new Set(p.choices).size,p.choices.length)}
 }
});
test('Story Detective: each section has paragraphs with a main idea and clues from the text',()=>{
 A.sectionParas.forEach((list,g)=>{
  const sec=W.sections[g];assert.ok(list.length>=4);
  for(const i of list){assert.ok(i>=sec.first&&i<=sec.last,'paragraph '+i+' is in section '+(g+1));assert.ok(A.summaries[i],'summary for '+i)}
 });
 for(const [i,clues] of Object.entries(A.clues)){
  const found=clues.filter(([yi])=>S.paras[i].includes(yi));
  assert.ok(found.length>=1,'paragraph '+i+' has at least one clue that appears in it');
 }
});
