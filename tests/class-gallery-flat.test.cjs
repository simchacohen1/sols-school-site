'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('class-gallery/index.html','utf8');

test('the gallery is a flat page: no 3D hallway and no tag games',()=>{
  assert.ok(!/three\.min\.js|THREE\./.test(html),'the 3D library is gone');
  assert.ok(!/tagJoinBtn|manhunt|powerShop|presenceRoot|classGalleryTag/i.test(html),'tag games are gone');
});
test('it has the add button, filters, boys view, stars, pin and remove',()=>{
  for(const id of ['addBtn','search','boyFilter','sortBy','subjectChips','tabBoys','boysView','lbPrev','lbNext','starBtn','pinBtn','removeBtn'])assert.ok(html.includes(id),id);
  assert.match(html,/const SUBJECTS=\['Chumash','Mishnayos','Shorashim','Whiteboard','Other'\]/);
  assert.match(html,/classGalleryStars\//);
  assert.match(html,/pinned:!p\.pinned/);
});
test('existing posts keep showing: old categories map to the new subjects',()=>{
  const fn=html.match(/function subjectOf\(p\)\{[\s\S]*?\n\}/)[0];
  const subjectOf=new Function('SUBJECTS',fn+';return subjectOf;')(['Chumash','Mishnayos','Shorashim','Whiteboard','Other']);
  assert.equal(subjectOf({category:'Chumash'}),'Chumash');
  assert.equal(subjectOf({category:'Parsha'}),'Chumash');
  assert.equal(subjectOf({category:'Halacha'}),'Other');
  assert.equal(subjectOf({subject:'Mishnayos',category:'Other'}),'Mishnayos');
  assert.equal(subjectOf({}),'Other');
});
test('pictures that could run code are never put in the page',()=>{
  const fn=html.match(/function safeImg\(src\)\{[^\n]*\}/)[0];
  const safeImg=new Function(fn+';return safeImg;')();
  assert.equal(safeImg('javascript:alert(1)'),'');
  assert.equal(safeImg('data:text/html;base64,AAA'),'');
  assert.equal(safeImg('data:image/jpeg;base64,AAA'),'data:image/jpeg;base64,AAA');
  assert.equal(safeImg('https://firebasestorage.googleapis.com/x.jpg'),'https://firebasestorage.googleapis.com/x.jpg');
});
test('star rules: a boy may only write his own star, and only the value true',()=>{
  for(const file of ['firebase-rules.hardened.json','staging/database.rules.json']){
    const stars=JSON.parse(fs.readFileSync(file,'utf8')).rules.classGalleryStars.$classId;
    assert.match(stars['.read'],/auth\.token\.b3ClassId == \$classId/);
    const mine=stars.$postId.$studentId;
    assert.match(mine['.write'],/auth\.token\.b3StudentId == \$studentId/);
    assert.match(mine['.write'],/auth\.token\.b3ClassId == \$classId/);
    assert.equal(mine['.validate'],'newData.val() === true');
    assert.match(stars.$postId['.write'],/teachers\//);
  }
});
test('the same boy is one boy, whatever the capitals or spacing',()=>{
  const fn=html.match(/const normName=[^\n]*/)[0];
  const normName=new Function(fn+';return normName;')();
  assert.equal(normName('  Moshe   lapine '),normName('Moshe Lapine'));
  assert.equal(normName('Test Student A1'),'test student a1');
});
