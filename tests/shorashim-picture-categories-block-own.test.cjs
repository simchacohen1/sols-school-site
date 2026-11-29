const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..','shorashim',f),'utf8');
const PG=require('../shorashim/picture-categories.js');
const js=read('teacher.js'),app=read('app.js'),own=read('own-picture.js'),idx=read('index.html'),html=read('teacher.html');

function universe(){
  const w={};w.window=w;vm.createContext(w);
  for(const f of ['student-art-rules.js','chumash-emoji.js','chumash-vocab.js','builtin-pictures.js','booklet-3rd-grade.js'])vm.runInContext(read(f),w);
  const set=new Set(),add=a=>(Array.isArray(a)?a:[]).forEach(x=>x&&set.add(String(x)));
  for(const [,ch] of w.FTT_STUDENT_ART.ART_RULES)add(ch);
  for(const l of [w.FTT_CHUMASH_VOCAB,w.FTT_BOOKLET_SHORASHIM])for(const i of l||[]){add(i.art);add(i.artPool);add(w.FTT_CHUMASH_EMOJI.suggest(i));}
  w.FTT_BUILTIN_PICTURES.allBuiltIn().forEach(p=>set.add(p.key));
  return [...set];
}
test('every picture lands in exactly one clear group, none in Other',()=>{
  const all=universe(),g=PG.groupAll(all,[]);
  let n=0;for(const [,v] of g)n+=v.length;
  assert.equal(n,all.length);
  assert.deepEqual(g.get('Other'),[]);
  for(const name of ['People','Animals','Food','Nature','Body','Home and objects','Actions','Places','Time','Feelings','Holy things'])assert.ok(g.get(name).length>0,name);
  assert.equal(PG.autoGroup('🐑'),'Animals');assert.equal(PG.autoGroup('🍞'),'Food');assert.equal(PG.autoGroup('🕎'),'Holy things');
});
test('a teacher move wins over the automatic group',()=>{
  assert.equal(PG.groupOf('🐑',[{v:'🐑',g:'Food'}]),'Food');
  assert.equal(PG.groupOf('🐑',{0:{v:'🐑',g:'Bogus'}}),'Animals');
  assert.match(js,/movePictureToGroup/);assert.match(js,/data-move-art/);
});
test('admin block is site-wide, separate group, teachers cannot unblock',()=>{
  assert.match(js,/adminBlockedArt/);assert.match(js,/Blocked by admin/);
  assert.match(js,/function unblockPicture[\s\S]{0,160}adminBlockedList\(\)\.includes\(v\)\)return/);
  assert.match(js,/async function adminBlockPicture\(v\)\{[^}]*!isSiteAdmin/);
  assert.match(app,/function blockedArtList\(\)\{return \[\.\.\.new Set\(\[[^\]]*adminBlockedList\(\)/);
  assert.match(app,/adminBlockedList\(\)\.includes\(x\.value\)/);
  const rules=JSON.parse(fs.readFileSync(path.join(__dirname,'..','firebase-rules.hardened.json'),'utf8')).rules.posukPractice.shorashimLearning.adminBlockedArt;
  assert.ok(/admins/.test(rules['.write'])&&!/classIds/.test(rules['.write']));
});
test('student own picture: paste, upload, snapshot; teacher list and remove',()=>{
  assert.match(own,/paste/);assert.match(own,/type="file"/);assert.match(own,/getUserMedia/);
  assert.match(own,/myPictures/);assert.ok(idx.includes('own-picture.js'));
  assert.match(js,/studentOwnPictures/);assert.match(js,/removedStudentPictures/);assert.match(app,/applyRemovedOwnPictures/);
  assert.ok(html.includes('picture-categories.js'));
});
