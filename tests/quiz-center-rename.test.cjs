'use strict';
// "Weekly Quiz" was renamed "Quiz Center" for teachers and boys. Internal names, paths, data keys and Nigri sending
// stay exactly as they were, so old links, saved results and marks keep working. This fails if a later session
// undoes either half.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('old links still open: the weekly-quiz/ pages are still at the same addresses', () => {
  for (const f of ['weekly-quiz/index.html', 'weekly-quiz/teacher.html', 'weekly-quiz/practice.html', 'weekly-quiz/B3SchoolMarksBridge.html', 'weekly-quiz/chossid-lamdan.html']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' must still exist (old links and bookmarks use it)');
  }
  // every tile and link still points at the old addresses
  const reg = read('shared/home-tool-registry.js');
  assert.match(reg, /href:"weekly-quiz\/index\.html",teacherHref:"weekly-quiz\/teacher\.html"/);
  assert.match(read('multiplayer/center.js'), /url: "\.\.\/weekly-quiz\/practice\.html"/);
  assert.match(read('sync-to-nigri/school-marks.html'), /href="\.\.\/weekly-quiz\/teacher\.html"/);
});

test('internal names are untouched: tool key, data and server function', () => {
  assert.match(read('student-lock-core.js'), /id: 'weekly-quiz', label: 'Quiz Center'/);
  assert.match(read('backend/functions/student-lock-core.js'), /id: 'weekly-quiz', label: 'Quiz Center'/);
  assert.match(read('weekly-quiz/teacher.html'), /toolGrants\['weekly-quiz'\]/);
  assert.match(read('weekly-quiz/practice.html'), /gameKey:'weekly-quiz'/);
  assert.match(read('backend/functions/index.js'), /exports\.weeklyQuizStudent = /);
  assert.match(read('assignment-center/homework-items.js'), /weeklyQuiz: \{ name: 'Quiz Center'.*weekly-quiz\/index\.html/);
  assert.match(read('principal-dashboard/core.js'), /id: 'quiz', label: 'Quiz Center'/);
});

test('Nigri sending keeps its old names (marks and sources are not renamed)', () => {
  assert.match(read('weekly-quiz/nigri-sync.js'), /snap\.title \|\| 'Weekly Quiz'/);
  assert.match(read('weekly-quiz/nigri-quiz-marks.js'), /snap\.title \|\| 'Weekly Quiz'/);
  assert.match(read('weekly-quiz/B3SchoolMarksBridge.html'), /source:'B3 Weekly Quiz'/);
});

test('teachers and boys see "Quiz Center" on the pages, tabs, menus, reports and exports', () => {
  assert.match(read('weekly-quiz/index.html'), /<title>Quiz Center · SOLS<\/title>/);
  assert.match(read('weekly-quiz/teacher.html'), /<title>Quiz Center Teacher · SOLS<\/title>/);
  assert.match(read('weekly-quiz/index.html'), /<h1>Quiz Center<\/h1>/);
  assert.match(read('weekly-quiz/teacher.html'), /<h1>Quiz Center<\/h1>/);
  assert.match(read('scripts/page-identity-table.md'), /weekly-quiz\/index\.html` \| Quiz Center · SOLS/);
  assert.match(read('shared/home-tool-registry.js'), /id:"weekly-quiz",title:"Quiz Center",icon:"📝"/);
  assert.doesNotMatch(read('shared/home-tool-registry.js'), /Quiz Center &/); // tile is just "Quiz Center", no "& Practice"
  assert.match(read('student-report/index.html'), /Quiz Center<\/div>|📝 Quiz Center/);
  assert.match(read('student-report/quiz-export.js'), /Quiz Center Report/);
  assert.match(read('school-usage-report/core.js'), /label: 'Quiz Center'/);
  assert.match(read('activity-history/core.js'), /label: 'Quiz Center'/);
});

test('no teacher or student screen still says "Weekly Quiz" (Nigri/PDF files and code comments excepted)', () => {
  const screens = ['weekly-quiz/index.html', 'weekly-quiz/teacher.html', 'weekly-quiz/practice.html', 'student-report/index.html',
    'student-report/quiz-export.js', 'principal-dashboard/core.js', 'principal-dashboard/dashboard.js', 'school-usage-report/core.js',
    'shared/home-tool-registry.js', 'student-lock-core.js', 'owner-admin.html', 'multiplayer/center.js', 'follow-teacher/core.js',
    'assignment-center/homework-common.js', 'assignment-center/homework-items.js', 'activity-history/core.js', 'index.html',
    'backend/functions/weekly-quiz-student-core.cjs', 'backend/functions/student-lock-core.js'];
  for (const f of screens) {
    const bad = read(f).split('\n').filter(l => /Weekly Quiz|weekly quiz/i.test(l) && !/^\s*(\/\/|\/\*|\*)/.test(l));
    assert.deepEqual(bad.map(l => l.trim().slice(0, 90)), [], f + ' still shows the old name');
  }
});
