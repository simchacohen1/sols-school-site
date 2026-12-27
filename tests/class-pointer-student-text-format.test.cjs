'use strict';
// Students get the teacher's text strip on their own whiteboard, and a saved whiteboard sent from My files arrives as pieces.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const dir=path.join(__dirname,'../class-pointer-prototype');
const read=name=>fs.readFileSync(path.join(dir,name),'utf8');
const boards=read('student-boards.js'),toolbar=read('annotation-toolbar.js'),core=read('classroom-core.js'),pdf=read('pdf-mode.js'),saved=read('saved-work.js');

test('the fonts a student can pick are the same seven the teacher\'s whiteboard offers',()=>{
  const teacher=[...core.slice(core.indexOf('const FONTS={'),core.indexOf('const fontStack')).matchAll(/^\s+(\w+):\[/gm)].map(m=>m[1]);
  const student=[...toolbar.slice(toolbar.indexOf('const TEXT_FONTS={'),toolbar.indexOf('const textFontCss')).matchAll(/^\s+(\w+):\[/gm)].map(m=>m[1]);
  assert.deepEqual(student,teacher);
  assert.match(boards,/const TEXT_FONT_KEYS=\['sans','david','frank','miriam','serif','mono','comic'\]/);
});

test('a student\'s text mark may be bold and have a font; the usual look is stored as nothing',()=>{
  assert.match(boards,/if\(s\.bold===true\)out\.bold=true;/);
  assert.match(boards,/if\(typeof s\.font==='string'&&s\.font!=='sans'&&TEXT_FONT_KEYS\.includes\(s\.font\)\)out\.font=s\.font/);
  // The words are drawn with the same font the toolbar measures with, and a teacher's whole-box bold / font come along in pieces.
  assert.match(boards,/window\.FTTAnnotate\?\.textFontCss\?window\.FTTAnnotate\.textFontCss\(s,size\)/);
  assert.match(boards,/\.\.\.\(raw\.bold===true\?\{bold:true\}:\{\}\),\.\.\.\(typeof raw\.font==='string'\?\{font:raw\.font\}:\{\}\)/);
  assert.match(toolbar,/const textFontCss=\(mark,px\)=>\(mark&&mark\.bold===true\?'bold ':mark&&mark\.plain===true\?'400 ':'600 '\)\+px\+'px '\+/);
  assert.match(toolbar,/ctx\.font=textFontCss\(s,fs\);ctx\.textBaseline='top'/);
  assert.match(toolbar,/measurer\.font=textFontCss\(s,fs\);/);
});

test('the student\'s own board and the board the teacher opens large both turn the strip on',()=>{
  assert.match(boards,/const boardSurface=\{[^]*?textFormat:true,textSizeRange:\[\.01,\.08\]/);
  assert.match(boards,/hideUnused:true,noPencil:true,noHide:true,textFormat:true,textSizeRange:\[\.01,\.08\]/);
});

test('the strip: size, bold, font, colors and left / center / right, right above the words typed or picked',()=>{
  for(const label of ["'Text size'","'Smaller letters'","'Bigger letters'","'Bold'","'Font for the words'"])assert.ok(toolbar.includes(label),label);
  assert.match(toolbar,/'Line the words up on the '\+a/);
  assert.match(toolbar,/function textTarget\(\)\{\s*const s=surface\(\);if\(!s\.textFormat\|\|isDelegate\(s\)\)return null;/);
  assert.match(toolbar,/if\(editor&&editor\.s===s\)return\{kind:'typing'/);
  assert.match(toolbar,/st\.tool==='select'&&selected\?itemsOf\(s\)\.find\(i=>i\.id===selected&&i\.tool==='text'\)/);
  // It sits above the box being typed (or the picked words), and under it only when there is no room above.
  assert.match(toolbar,/let top=box\.top-h-8;if\(top<4\)top=box\.bottom\+8;/);
  // Pressing it does not take the typing cursor out of the words; the words only finish when the click is elsewhere.
  assert.match(toolbar,/textbar\.addEventListener\(type,e=>\{if\(!e\.target\.closest\('select'\)\)e\.preventDefault\(\)/);
  assert.match(toolbar,/!textbar\.contains\(document\.activeElement\)\)finishEditor\(true\)/);
  assert.match(toolbar,/document\.addEventListener\('pointerdown',e=>\{if\(editor&&!textbar\.contains\(e\.target\)&&e\.target!==editor\.ta\)finishEditor\(true\)\},true\)/);
  // The finished mark keeps bold and font only when they are not the usual.
  assert.match(toolbar,/\.\.\.\(s\.textFormat&&bold\?\{bold:true\}:\{\}\),\.\.\.\(s\.textFormat&&font!=='sans'\?\{font\}:\{\}\)/);
  // A page that is not a student board (no textFormat) is unchanged: no strip.
  assert.match(toolbar,/textbar\.hidden=true/);
});

test('a saved whiteboard sent from My files goes as pieces, read from the file (the whiteboard on the screen is not touched)',()=>{
  assert.match(pdf,/async function piecesFromSaved\(saved,only\)/);
  assert.match(pdf,/cleanLessonBoard\?\.\(saved,C\.cleanStroke\)/);
  assert.match(pdf,/pagesInfo,exportPagePngs,exportPieces,piecesFromSaved,showPage/);
  assert.doesNotMatch(pdf.slice(pdf.indexOf('async function piecesFromSaved'),pdf.indexOf('async function exportWhiteboard')),/\bopenWhiteboard\b|importWhiteboard|restoreMarks/,'it never opens the file on the board');
  const send=saved.slice(saved.indexOf('async function sendFile(file,ui)'),saved.indexOf('// The teacher\'s buttons for one whiteboard'));
  assert.match(send,/pdf\.piecesFromSaved\(await store\.readBoard\(file,'lesson-whiteboard'\),0\)/);
  assert.match(send,/boards\.sendPictureToAll\(picture,[^\n]*\{subject:file\.subject\|\|'',pieces\}\)/);
  assert.match(send,/can be selected, moved and resized/);
});
