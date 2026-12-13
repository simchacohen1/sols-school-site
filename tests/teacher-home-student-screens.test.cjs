const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Teacher Home Student Screens button opens Class Pointer on the Student Screens view of the current class', () => {
  const html = read('teacher-home.html');
  const hrefs = html.match(/classroom\.html\?dashboard=teacher[^'"]*/g) || [];
  assert.ok(hrefs.length >= 3, 'initial link, default link and per-class link');
  for (const h of hrefs) assert.match(h, /view=screens/, h);
  assert.match(html, /screens\.href=R\.withClass\('class-pointer-prototype\/classroom\.html\?dashboard=teacher&view=screens',id\)/);
  assert.doesNotMatch(html, /sendEveryoneShare/);
});

test('the sidebar no longer has "Send Everyone to Share Screen" (the top-bar button replaces it)', () => {
  assert.doesNotMatch(read('teacher-home.html'), /Send Everyone to Share Screen|side\['send-share'\]/);
  assert.ok(!/send-share/.test(read('shared/teacher-home-layout.js')));
});

test('Class Pointer opens the Student Screens tab for view=screens, and that view has a Send everyone to share screen button at the top', () => {
  const cls = read('class-pointer-prototype/classroom.js');
  assert.match(cls, /searchParams\.get\('view'\)==='screens'\)openStudentScreensTab\(\)/);
  assert.match(cls, /\.cp-workspace-tab\[data-workspace=\\?"screens\\?"\]/);
  const sb = read('class-pointer-prototype/student-boards.js');
  assert.match(sb, /sendTop=button\('📣 Send everyone to share screen'/);
  assert.match(sb, /view\.append\(sendRow,(?:\.\.\.\(presentBar\?\[presentBar\]:\[\]\),)?gridBar,/);   // Show to class bar (#1288) may sit just under the Send row
  assert.match(sb, /\.send-share-row.*simple teacher view|simple teacher view hides the first/);
  assert.match(sb, /sendRow\.hidden=mode!=='screens'/);
  assert.match(sb, /dockBoards,sendTop\]/);
});

test('changed Class Pointer scripts and styles are loaded with a fresh version tag everywhere they are referenced', () => {
  for (const f of ['class-pointer-prototype/classroom.html', 'class-pointer-prototype/activity-share.js']) {
    const s = read(f);
    assert.ok(!/ask4/.test(s), f + ' still loads the old version');
  }
});

test('the sidebar no longer links Vocabulary Progress (the Word Bank page and its saved words are untouched)', () => {
  assert.doesNotMatch(read('teacher-home.html'), /Vocabulary Progress|side\['vocab-progress'\]/);
  assert.ok(!/vocab-progress/.test(read('shared/teacher-home-layout.js')));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'word-bank', 'teacher.html')), 'the page itself stays');
});

test('opening the Student Screens view keeps retrying until the tab is really selected', () => {
  const fs = require('fs'), path = require('path');
  const js = fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', 'classroom.js'), 'utf8');
  const fn = js.slice(js.indexOf('function openStudentScreensTab'), js.indexOf('async function requestEveryoneToShare'));
  assert.ok(/aria-selected/.test(fn), 'must check the tab became selected (the button is disabled just after the lesson starts)');
});
