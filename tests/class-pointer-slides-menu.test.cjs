'use strict';
// Regression guard (Rabbi Steinberg, Dec 7): the teacher must always be able to ADD a slide, DUPLICATE a slide and VIEW ALL
// slides (drag to reorder, duplicate, delete) from the Slides menu. These were never deleted, but a Nov 28 restyle hid the
// page strip and left them buried in the ⋯ menu, so they looked gone. If a later change drops one of them, this fails.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype',name),'utf8');
const annotate=read('classroom-annotate.js'),pdf=read('pdf-mode.js'),css=read('teacher-dashboard.css'),pages=require('../class-pointer-prototype/board-pages-core.js');
const slidesMenu=annotate.slice(annotate.indexOf('function slidesItems(){'),annotate.indexOf('function clearItems(){'));

test('the Slides menu offers Add slide, Duplicate slide and View slides on a whiteboard',()=>{
  assert.match(slidesMenu,/label:'Add slide'[^\n]*api\.addPage\?\.\(false\)/);
  assert.match(slidesMenu,/label:'Duplicate slide'[^\n]*api\.duplicateCurrentPage\?\.\(\)/);
  assert.match(slidesMenu,/label:'View slides'[^\n]*api\.openSlidesOverview\?\.\(\)/);
  assert.match(slidesMenu,/nav\.kind==='board'/,'only for a whiteboard');
  assert.match(annotate,/id:'slides',icon:'🎞️',label:'Slides'[^\n]*items:slidesItems/);
});

test('the pdf-mode API still exposes what the menu calls',()=>{
  for(const name of ['addPage','showPage','duplicateCurrentPage','openSlidesOverview','togglePagesPanel'])assert.match(pdf,new RegExp('(^|[^A-Za-z])'+name+'([^A-Za-z]|$)'),name);
  assert.match(pdf,/duplicateCurrentPage:\(\)=>addPage\(true\)/);
  assert.match(pdf,/openSlidesOverview:\(\)=>\{if\(!pagesInfo\(\)\)return false;pagesPanelOpen=true/,'View slides opens the overview, it never toggles it shut');
});

test('the overview lets a slide be dragged to a new place, duplicated, deleted, moved and added',()=>{
  const overview=pdf.slice(pdf.indexOf('function renderPages('),pdf.indexOf('function syncPagesBar'));
  assert.match(overview,/addEventListener\('dragstart'/);assert.match(overview,/addEventListener\('drop'[^\n]*movePage\(id,i\)/);
  assert.match(overview,/'Duplicate slide'/);assert.match(overview,/'Delete slide'/);assert.match(overview,/'Move this slide earlier'/);
  assert.match(overview,/＋ Add slide/);assert.match(overview,/✕ Close/);
  assert.match(overview,/document\.body\|\|pagesBar/,'the dialog lives on the page body, the stage would clip it');
  assert.match(css,/\.board-pages-panel\{position:fixed[^}]*overflow:hidden/,'a dialog, not a strip over the board');
  assert.match(css,/\.board-slides-grid\{[^}]*overflow-y:auto/,'long decks scroll inside their own box');
});

test('the page logic behind reordering and duplicating still works',()=>{
  const list=['a','b','c'].map(id=>({id}));
  assert.deepEqual(pages.move(list,'c',0).map(p=>p.id),['c','a','b']);
  assert.deepEqual(pages.insert(list,1,{id:'copy'}).map(p=>p.id),['a','copy','b','c']);
  assert.equal(pages.remove([{id:'only'}],'only').length,1,'never below one slide');
});
