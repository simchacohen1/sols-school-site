const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', f), 'utf8');

test("a student's own board shows one toolbar: the old tool row hides when the drawing toolbar is there", () => {
  const js = read('student-boards.js');
  assert.match(js, /const oneToolbar=boardsOn&&!!window\.FTTAnnotate;view\.classList\.toggle\('boards-annotated',oneToolbar\);/);
  assert.match(js, /drawGroup\.hidden=!boardsOn\|\|oneToolbar;/);
});

test('the slim top bar keeps page arrows, Back to Activity and Full screen; Save and My files are added to it; Paste moved into Insert; no Copy board or New Slides for a student', () => {
  const js = read('student-boards.js');
  assert.match(js, /📋 Paste/);
  assert.match(js, /if\(o\.by!=='student'\)root\.append\(button\('📄 Copy board'/);
  assert.doesNotMatch(js, /button\('🆕 New Slides'/);
  assert.match(js, /setToolActions\?\.\(\(\)=>\[\{id:'insert',icon:'🖼️',label:'Insert'/);
  assert.match(js, /label:'Paste'[^\n]*clip\.paste\(\)/);
  assert.match(read('student-boards.css'), /\.student-board\.boards-annotated \.boards-clip>button,\.student-board\.boards-annotated \.board-pages-group button:not\(\.board-pages-step\)\{display:none\}/);
  assert.match(js, /↩ Back to Activity/);
  assert.match(js, /⛶ Full screen/);
  assert.match(read('saved-work.js'), /#myBoard \.boards-bar/);
});

test('the bar and the board start to the right of the floating toolbar so it cannot cover Back to Activity', () => {
  const css = read('student-boards.css');
  assert.match(css, /\.student-board\.boards-annotated \.boards-bar\{padding-left:84px\}/);
  assert.match(css, /\.student-board\.boards-annotated \.boards-focus\{padding-left:84px\}/);
});

test('the new version tokens are used by both pages that load the board', () => {
  for (const f of ['classroom.html', 'activity-share.js']) {
    const text = read(f);
    assert.match(text, /student-boards\.js\?v=\d{8}-\w+/, f);
    assert.match(text, /student-boards\.css\?v=\d{8}-\w+/, f);
  }
});
