'use strict';
// Opening sols.tools as a signed-in teacher, principal or the owner goes straight to Teacher Home; boys stay on their home page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const home = read('index.html'), th = read('teacher-home.html'), ui = read('teacher-home-ui.js');
const source = home.match(/function startsOnTeacherHome\(o\)\{[\s\S]*?\n  \}/);
assert.ok(source, 'index.html has the one landing rule');
const starts = vm.runInNewContext('(' + source[0] + ')');
const teacher = { authorized: true, role: 'teacher', owner: false, search: '', hash: '', studentTab: false, framed: false };

test('teachers, principals (role teacher) and the owner start on Teacher Home', () => {
  assert.equal(starts(teacher), true);
  assert.equal(starts({ ...teacher, role: 'admin', owner: true }), true);
});

test('boys, guests and signed-out visitors stay on the home page', () => {
  assert.equal(starts({ ...teacher, authorized: false, role: '' }), false);
  assert.equal(starts({ ...teacher, authorized: false, role: 'student', studentTab: true }), false);
});

test('no endless bounce: whoever Teacher Home sends back to the home page is not sent there again', () => {
  assert.equal(starts({ ...teacher, studentTab: true }), false, "a boy's tab or student view");
  assert.equal(starts({ ...teacher, role: 'admin', owner: false }), false, 'an admin who is not the owner');
  const block = home.slice(home.indexOf('const studentTab=Boolean('), home.indexOf('window.location.replace("teacher-home.html")'));
  for (const key of ['b3Games_studentId', 'b3ActingAsStudent', 'b3Games_classPin']) {
    assert.ok(read('teacher-page-guard.js').includes("getItem('" + key + "')"), 'the guard checks ' + key);
    assert.ok(block.includes('getItem("' + key + '")'), 'the home page checks ' + key);
  }
});

test("the boys' home page still opens for a teacher from the link, and inside admin frames", () => {
  assert.equal(starts({ ...teacher, search: '?boys=1' }), false);
  assert.equal(starts({ ...teacher, search: '?adminPage=1' }), false);
  assert.equal(starts({ ...teacher, hash: '#x' }), false);
  assert.equal(starts({ ...teacher, framed: true }), false);
  assert.ok(th.includes("boysHref:previewActive?'':'index.html?boys=1'"), 'the sidebar link, not in a read-only preview');
  assert.ok(th.includes('id="phBoysHome" href="index.html?boys=1"'), 'Principal Home has the link too');
  assert.match(th, /pdLinks=\[[^\]]*#phBoysHome/, 'the principal dashboard shows it; anything not handed over is hidden');
  assert.match(ui, /id: 'thBoysHome', href: o\.boysHref, text: 'See the boys’ home page'/);
});

test('the sign-in form does not flash while a teacher is on the way to Teacher Home', () => {
  assert.match(home, /function finishHomepageBootstrap\(\)\{\s*if\(goingToTeacherHome\)return;/);
  assert.ok(home.indexOf('goingToTeacherHome=true;') < home.indexOf('finishHomepageBootstrap();\n    // Finish a Teacher Sign In card'), 'the landing is decided first');
});

test('the out-of-date lock note is gone', () => assert.ok(!home.includes('locks do not apply')));
