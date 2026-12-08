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
test('home page always sends only the verified owner to Teacher Home (one home page, no once-per-tab)', () => {
  const i = read('index.html');
  assert.doesNotMatch(i, /b3OwnerLanded/);
  assert.ok(i.includes('window.location.replace("teacher-home.html");return;'));
  assert.ok(i.includes('isAuthorizedAdmin?"teacher-home.html":"admin.html"'), 'the owner never gets the separate Admin page from the front page');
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

// ---- One home page for the owner: Teacher Home + an "Admin" section, no owner/teacher switching ----
function fakeDom() {
  const made = [];
  const el = tag => {
    const e = { tag, children: [], dataset: {}, className: '', textContent: '', id: '', style: {}, attrs: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute() {}, remove() {},
      appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); },
      replaceChildren() { this.children = []; } };
    made.push(e); return e;
  };
  const doc = { body: el('body'), head: el('head'), getElementById: () => null, createElement: el };
  return { doc, made };
}
function mountOwner(extra) {
  const { doc, made } = fakeDom();
  const vm2 = require('node:vm');
  const root = { document: doc, B3OwnerTeacherView: require('../owner-teacher-view.js'), location: {}, open() {} };
  root.window = root;
  const ctx = vm2.createContext(root);
  vm2.runInContext(fs.readFileSync(path.join(ROOT, 'owner-sidebar.js'), 'utf8'), ctx);
  ctx.B3OwnerSidebar.mount(Object.assign({ user: { email: 'simcha5770@gmail.com', emailVerified: true }, registry: R, classId: 'kita_a', listTeachers: async () => [] }, extra));
  return { made, api: ctx.B3OwnerSidebar };
}
const rowText = made => made.filter(e => e.tag === 'button').map(b => b.textContent || (b.children.map(c => c.textContent).join(' '))).filter(Boolean);

test('sidebar: "Teacher Home" first, then an "Admin" section that holds View as teacher and the owner tools', () => {
  const { made } = mountOwner();
  const nav = made.find(e => e.attrs['aria-label'] === 'Teacher Home and Admin');
  assert.ok(nav, 'the sidebar is one menu for the one home page');
  const scroll = nav.children[0];
  const kids = scroll.children;
  assert.match(kids[0].textContent, /Teacher Home/, 'Teacher Home is first');
  assert.equal(kids[1].tag, 'h2');
  assert.equal(kids[1].textContent, 'Admin', 'the section is called Admin');
  assert.ok(kids[2].dataset.b3ViewAs, 'View as teacher is the first row of the Admin section');
  assert.ok(kids.slice(3).some(k => /Owner Admin/.test(k.title || '')), 'the owner tools follow');
  const moreBtn = kids.find(k => k.id === 'b3AdminMoreBtn');
  const moreBox = kids.find(k => k.id === 'b3AdminMore');
  assert.ok(moreBtn && moreBox, 'the long list of other admin tools folds into "More admin tools" so the sidebar fits one screen');
  assert.equal(moreBox.hidden, true, 'folded at first');
  assert.ok(moreBox.children.length >= 8, 'the registry tools live inside the fold');
  assert.ok(!kids.some(k => /Daily Points|Game Show/.test(k.title || '')), 'they are not in the main list');
  assert.ok(!made.some(e => /Switch to Teacher view|Set up Teacher view|Owner view/.test(e.textContent || '')), 'no owner/teacher switch');
});

test('sidebar: ?adminPanel=<id> opens that Admin tool at once (old Owner Admin and Admin addresses land here)', () => {
  const { made } = mountOwner({ openPanel: 'tool-access', openPanelHash: '' });
  const frame = made.find(e => e.tag === 'iframe');
  assert.match(frame.src, /^owner-admin\.html\?embedded=1#tool-access-overview\//);
  const folded = mountOwner({ openPanel: 'quiz-dash' });
  assert.match(folded.made.find(e => e.tag === 'iframe').src, /quiz/i, 'a tool inside the fold opens too');
  assert.equal(folded.made.find(e => e.id === 'b3AdminMore').hidden, false, 'and the fold opens so the selected row is visible');
  const none = mountOwner({ openPanel: 'not-a-tool' });
  assert.equal(none.made.find(e => e.tag === 'iframe').src, undefined, 'an unknown id opens nothing');
});

test('sidebar: every Admin panel id the old pages redirect to exists', () => {
  const ids = S.items(R, 'kita_a').map(i => i.id);
  for (const id of ['owner-admin', 'tool-access', 'class-access', 'student-tools', 'class-activities']) assert.ok(ids.includes(id), id);
  assert.ok(read('admin.html').includes('{access:"class-access",students:"student-tools",activities:"class-activities",administration:"owner-admin"}'));
});

test('Teacher Home passes the deep link to the sidebar', () => {
  assert.ok(read('teacher-home.html').includes("openPanel:new URLSearchParams(location.search).get('adminPanel')||''"));
});

test('no page offers a Teacher view / Owner view switch any more', () => {
  for (const f of ['index.html', 'teacher-home.html', 'admin.html', 'owner-admin.html', 'site-settings.js', 'owner-sidebar.js']) {
    assert.doesNotMatch(read(f), /Switch to Teacher view|Set up Teacher view|Back to owner view|toTeacherView\(|\bmountSwitch\(/, f);
  }
});
