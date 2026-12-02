'use strict';
// Owner admin sidebar on Teacher Home: menu only, owner-only, never widens access.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../owner-sidebar.js');
const vm = require('node:vm');
const regWin = {}; regWin.window = regWin;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'shared', 'home-tool-registry.js'), 'utf8'), regWin);
const R = regWin.B3HomeToolRegistry;
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('items: base tools first, admin-only registry tools added, no duplicates, no teacher tools', () => {
  const list = S.items(R, 'kita_a');
  const ids = list.map(i => i.id);
  assert.equal(new Set(ids).size, ids.length);
  S.BASE_ITEMS.forEach(b => assert.ok(ids.includes(b.id)));
  assert.ok(ids.includes('quiz-dash'));
  assert.ok(!ids.includes('homework'), 'tools teachers also have stay on Teacher Home');
  assert.ok(!ids.includes('act-as-student'));
  list.forEach(i => assert.ok(i.href && i.title));
});
test('items: class is carried into tool links', () => {
  const q = S.items(R, 'kita_a').find(i => i.id === 'quiz-dash');
  assert.match(q.href, /kita_a/);
});
test('items: works with no registry', () => {
  assert.deepEqual(S.items(null, '').map(i => i.id), S.BASE_ITEMS.map(i => i.id));
});
test('mount does nothing for anyone but the verified owner', () => {
  let touched = false;
  const body = { classList: { add() { touched = true; } }, append() { touched = true; } };
  const doc = { body, head: { appendChild() { touched = true; } }, getElementById: () => null, createElement() { touched = true; return {}; } };
  const V = require('../owner-teacher-view.js');
  global.window = undefined;
  const root = { document: doc, B3OwnerTeacherView: V };
  // load a fresh copy bound to our fake root
  const ctx = { window: root, document: doc };
  root.window = root;
  vm.runInNewContext(read('owner-sidebar.js'), Object.assign(root, ctx));
  const api = root.B3OwnerSidebar;
  api.mount({ user: { email: 'teacher@example.test', emailVerified: true }, registry: R });
  api.mount({ user: { email: 'simcha5770@gmail.com', emailVerified: false }, registry: R });
  api.mount({});
  assert.equal(touched, false);
});
test('Teacher Home: owner stays (no bounce to index) and the sidebar is wired in', () => {
  const t = read('teacher-home.html');
  assert.match(t, /owner-sidebar\.js/);
  assert.match(t, /isOwnerUser\(user\)/);
  assert.match(t, /B3OwnerSidebar\.mount/);
  assert.match(t, /else\{location\.replace\("index\.html"\);return\}/, 'non-owner admins still go home');
});
test('home page sends only the verified owner to Teacher Home, once per tab', () => {
  const i = read('index.html');
  assert.match(i, /b3OwnerLanded/);
  assert.match(i, /emailVerified===true&&String\(user\.email\|\|""\)\.toLowerCase\(\)==="simcha5770@gmail\.com"/);
});

test('every sidebar link points at a real page in the site (no "Page not found")', () => {
  const list = S.items(R, 'kita_a').concat(S.items(R, ''));
  assert.ok(list.length >= 15);
  list.forEach(i => {
    const file = i.href.split(/[?#]/)[0];
    assert.ok(!file.startsWith('/') && !/^https?:/.test(file), i.id + ' must be a site-relative path');
    assert.ok(fs.existsSync(path.join(ROOT, file)), i.id + ' -> ' + file + ' does not exist');
  });
});
test('the old class-locks/index.html page is not linked (it never existed)', () => {
  assert.ok(!S.items(R, 'x').some(i => /class-locks/.test(i.href)));
});

test('View as teacher: the picker link opens the read-only teacher view, and the page wires it up', () => {
  assert.strictEqual(S.viewAsHref({ id: 'abc', type: 'invite' }), 'teacher-home.html?previewTeacher=abc&previewType=invite');
  assert.strictEqual(S.viewAsHref({ id: 'a b' }), 'teacher-home.html?previewTeacher=a%20b&previewType=teacher');
  const th = read('teacher-home.html');
  assert.match(th, /listTeachers:\(\)=>B3TeacherPreview\.list\(/);
  assert.match(th, /teacherPreviewBanner/);
  assert.match(th, /back\.href='teacher-home\.html';back\.textContent='Back to owner'/);
});

test('resizable sidebars: every sidebar page loads the shared script; storage failures never throw', () => {
  ['teacher-home.html', 'owner-admin.html', 'admin.html', 'student-rewards/teacher.html'].forEach(f => assert.match(read(f), /resizable-sidebar\.js/, f));
  const mod = require(path.join(ROOT, 'resizable-sidebar.js'));
  assert.deepStrictEqual(mod.read('nothing-saved'), {});
  assert.doesNotThrow(() => mod.write('x', { w: 300, c: true }));
});
