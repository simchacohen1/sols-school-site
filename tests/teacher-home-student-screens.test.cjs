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

test('Class Pointer opens the Student Screens tab for view=screens, and its Students toolbar has a small Ask all to share screen button', () => {
  const cls = read('class-pointer-prototype/classroom.js');
  assert.match(cls, /searchParams\.get\('view'\)==='screens'\)openStudentScreensTab\(\)/);
  assert.match(cls, /\.cp-workspace-tab\[data-workspace=\\?"screens\\?"\]/);
  const sb = read('class-pointer-prototype/student-boards.js');
  const css = read('class-pointer-prototype/student-boards.css');
  // Owner 2026-12-14: the big green "Send everyone to share screen" row was too prominent and unclear.
  assert.doesNotMatch(sb, /Send everyone to share screen|send-share-row|send-share-top/);
  assert.doesNotMatch(css, /send-share-row|send-share-top/);
  assert.match(sb, /const sendTop=button\('Ask all to share screen',ASK_ALL_TIP,\(\)=>void toggleAskAll\(\),'ask-all-share'\);sendTop\.id='askAllShareScreen'/);
  assert.match(sb, /const ASK_ALL_TIP='Each boy gets a request to share his whole screen, so you can see apps and websites outside sols\.tools\. Without it you only see his sols\.tools page\.'/);
  assert.match(sb, /gridBar\.append\(el\('strong','boards-title','🧑‍🎨 Students'\),count,modes,chooseParticipants,sendTop,/, 'right after Choose students');
  assert.match(sb, /sendTop\.hidden=mode!=='screens'/, 'Student Screens only');
  // Plain like Choose students: no colour, no bold, no bigger size.
  assert.doesNotMatch(css, /ask-all-share[^{]*\{[^}]*(font-weight|font-size|min-height)/);
  // The simple teacher view must never hide the Students toolbar that holds the button.
  assert.match(sb, /gridBar\.classList\.add\('boards-students-bar'\)/);
  assert.match(read('class-pointer-prototype/teacher-dashboard.css'), /\.boards-bar:first-child:not\(\.boards-students-bar\)\{display:none!important\}/);
  // It really asks every boy (and later arrivals) to share his whole screen, the same ask as the tile's Ask to share.
  assert.match(sb, /function askNewArrivals\(\)\{[\s\S]{0,200}askedShare\.add\(key\)/);
  assert.match(sb, /function syncAsks\(\)\{\s*if\(!B\.presence\)return;const now=Date\.now\(\);\s*askNewArrivals\(\);/);
  // Let declared before controls() can render the button (no temporal dead zone).
  assert.ok(sb.indexOf('let askAll=false') < sb.indexOf('function controls()'));
});

test('Ask to share on a boy\'s tile explains the same thing in its tooltip', () => {
  const sb = read('class-pointer-prototype/student-boards.js');
  assert.match(sb, /'Ask '\+m\.name\+' to share his whole screen, so you can see apps and websites outside sols\.tools\. Without it you only see his sols\.tools page\.'/);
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
