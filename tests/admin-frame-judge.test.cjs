const { test } = require('node:test');
const assert = require('node:assert/strict');
const { judgeAdminItem } = require('../e2e-staging/admin-frame-judge.cjs');
// Regression guard for the crawl's Admin sidebar check: it must catch the live bug (Teacher Home nested inside itself).
test('flags Teacher Home shown inside an Admin item, with a second sidebar', () => {
  const nested = [{ path: '/teacher-home.html', text: 'Choose a class or open one of the tools enabled for it.', nestedTeacherHome: true, frames: [] }];
  const r = judgeAdminItem('Class Access', nested, 2);
  assert.ok(r.some(m => /Teacher Home is shown inside itself/.test(m)));
  assert.ok(r.some(m => /2 sidebars/.test(m)));
  assert.ok(r.some(m => /its own page \/admin\.html is not shown/.test(m)));
});
test('flags an item whose frame is empty or missing', () => {
  assert.ok(judgeAdminItem('Class Access', [], 1).length);
  assert.ok(judgeAdminItem('Students & passcodes', [{ path: '/admin.html', text: '', frames: [] }], 1).some(m => /content/.test(m)));
});
test('accepts each Admin item showing its own page, content in a nested frame, one sidebar', () => {
  const ok = (p, t, nested) => [{ path: nested ? '/admin.html' : p, text: nested ? 'Staging banner' : t, frames: nested ? [{ path: p, text: t, frames: [] }] : [] }];
  assert.deepEqual(judgeAdminItem('Class Access', [{ path: '/admin.html', text: 'ET WT All school classes ET is OPEN', frames: [] }], 1), []);
  assert.deepEqual(judgeAdminItem('Students & passcodes', [{ path: '/admin.html', text: 'Class management Add Student', frames: [] }], 1), []);
  assert.deepEqual(judgeAdminItem('Class Activities', ok('/class-activities/teacher.html', '🧩 Class Activities Upload', false), 1), []);
  assert.deepEqual(judgeAdminItem('School usage report', ok('/school-usage-report/index.html', 'Tools used (all classes)', false), 1), []);
});
