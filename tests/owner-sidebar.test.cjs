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

const ADMIN_ONLY = ['owner-admin', 'class-access', 'student-tools', 'class-activities', 'games-defaults', 'school-usage-report', 'bug-reports', 'student-ideas'];
test('items: ONLY the real admin tools, in order, no duplicates (regression: teacher tools must never come back)', () => {
  const ids = S.items(R, 'kita_a').map(i => i.id);
  assert.deepEqual(ids, ADMIN_ONLY);
  assert.equal(new Set(ids).size, ids.length);
  S.items(R, 'kita_a').forEach(i => assert.ok(i.href && i.title));
});
test('items: no registry teacher tool is listed (Daily Points, Game Show, Teacher Dashboards, Quiz Center, Halacha, Class Dashboard, Davening ...)', () => {
  const ids = new Set(S.items(R, 'kita_a').map(i => i.id));
  const titles = S.items(R, 'kita_a').map(i => i.title).join('|');
  for (const t of R.teacherTools) {
    if (!ADMIN_ONLY.includes(t.id)) assert.ok(!ids.has(t.id), t.id + ' is a teacher tool and belongs on Teacher Home only');
  }
  for (const id of ['quiz-dash', 'daily-points-dashboard', 'game-show-host', 'class-dashboard', 'halacha-lesson', 'davening-et', 'posuk-dash']) assert.ok(!ids.has(id), id);
  assert.doesNotMatch(titles, /Teacher Dashboard|Quiz Center|Halacha|Daily Points|Game Show|Class Dashboard|Davening/);
});
test('items: same list with or without a registry or class', () => {
  assert.deepEqual(S.items(null, '').map(i => i.id), ADMIN_ONLY);
  assert.deepEqual(S.items(R, 'x').map(i => i.id), ADMIN_ONLY);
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
  assert.match(t, /B3OwnerSidebar\.items\(\)/, 'the Admin section of the new Teacher Home reads the owner sidebar items');
  assert.match(t, /adminCfg=ownerHome\?/, 'Admin section only for the verified owner');
  assert.match(t, /else\{location\.replace\("index\.html"\);return\}/, 'non-owner admins still go home');
});
test('home page always sends only the verified owner to Teacher Home (one home page, no once-per-tab)', () => {
  const i = read('index.html');
  assert.doesNotMatch(i, /b3OwnerLanded/);
  assert.ok(i.includes('window.location.replace("teacher-home.html");return;'));
  assert.ok(i.includes('window.location.href=isAuthorizedTeacher?"teacher-home.html":"teacher-home.html?signin=1"'), 'the owner never gets the separate Admin page from the front page (the Teacher Tools button leads to Teacher Home)');
  assert.match(i, /emailVerified===true&&String\(user\.email\|\|""\)\.toLowerCase\(\)==="simcha5770@gmail\.com"/);
});

test('every sidebar link points at a real page in the site (no "Page not found")', () => {
  const list = S.items(R, 'kita_a').concat(S.items(R, ''));
  assert.equal(list.length, 16, 'only the 8 admin tools (listed for both calls)');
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
  ['owner-admin.html', 'admin.html', 'student-rewards/teacher.html'].forEach(f => assert.match(read(f), /resizable-sidebar\.js/, f));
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

test('sidebar: "Teacher Home" first, then an "Admin" section with View as teacher and the real admin tools only', () => {
  const { made } = mountOwner();
  const nav = made.find(e => e.attrs['aria-label'] === 'Teacher Home and Admin');
  assert.ok(nav, 'the sidebar is one menu for the one home page');
  const scroll = nav.children[0];
  const kids = scroll.children;
  assert.match(kids[0].textContent, /Teacher Home/, 'Teacher Home is first');
  assert.equal(kids[1].tag, 'h2');
  assert.equal(kids[1].textContent, 'Admin', 'the section is called Admin');
  assert.ok(kids[2].dataset.b3ViewAs, 'View as teacher is the first row of the Admin section');
  assert.deepEqual(kids.slice(3).map(k => k.title), ['Owner Admin', 'Class Access', 'Students & passcodes', 'Class Activities', 'Games & tools defaults', 'School usage report', 'Bug reports', 'Student ideas']);
  assert.equal(kids.length, 11, 'Teacher Home, heading, View as teacher and the 8 admin tools: nothing else');
  assert.ok(!made.some(e => e.id === 'b3AdminMore' || e.id === 'b3AdminMoreBtn'), 'no "More admin tools" fold');
  assert.ok(!made.some(e => /Fewer admin tools|More admin tools/.test(e.textContent || '') || /More admin tools/.test(e.title || '')), 'no Fewer/More admin tools text');
  assert.ok(!made.some(e => /Daily Points|Game Show|Teacher Dashboard|Quiz Center|Halacha|Class Dashboard|Davening/.test(e.textContent || '') || /Daily Points|Game Show|Teacher Dashboard|Quiz Center|Halacha|Class Dashboard|Davening/.test(e.title || '')), 'no teacher tools in the sidebar');
  assert.ok(!made.some(e => /Switch to Teacher view|Set up Teacher view|Owner view/.test(e.textContent || '')), 'no owner/teacher switch');
});

test('sidebar: ?adminPanel=<id> opens that Admin tool at once (old Owner Admin and Admin addresses land here)', () => {
  const { made } = mountOwner({ openPanel: 'tool-access', openPanelHash: '' });
  const frame = made.find(e => e.tag === 'iframe');
  assert.ok(frame.src.startsWith('owner-admin.html?embedded=1#tool-access-overview/'), frame.src);
  const none = mountOwner({ openPanel: 'not-a-tool' });
  assert.equal(none.made.find(e => e.tag === 'iframe').src, undefined, 'an unknown id opens nothing');
  const teacherTool = mountOwner({ openPanel: 'quiz-dash' });
  assert.equal(teacherTool.made.find(e => e.tag === 'iframe').src, undefined, 'a teacher tool id is no longer a sidebar panel');
});

test('sidebar: every Admin panel id the old pages redirect to exists', () => {
  const ids = S.items(R, 'kita_a').map(i => i.id);
  for (const id of ['owner-admin', 'class-access', 'student-tools', 'class-activities', 'games-defaults']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('tool-access'), 'Tool access overview is a section inside Owner Admin, not a second row');
  assert.ok(read('admin.html').includes('{access:"class-access",students:"student-tools",activities:"games-defaults",administration:"owner-admin"}'), 'admin.html?tab=activities goes to Games & tools defaults, not Class Activities');
});

test('Teacher Home passes the deep link to the sidebar', () => {
  assert.ok(read('teacher-home.html').includes("dlPanel=dl.get('adminPanel')||''"));
  // The redesigned Teacher Home opens an old address through the same alias list (26 Dec 2026: it opened nothing for "Tool access overview").
  assert.ok(read('teacher-home.html').includes('B3OwnerSidebar.resolvePanel(dlPanel,dlHash)'));
  assert.deepEqual(S.resolvePanel('tool-access', ''), { panel: 'owner-admin', hash: '#tool-access-overview/' });
  assert.deepEqual(S.resolvePanel('class-access', ''), { panel: 'class-access', hash: '' });
  for (const p of ['tool-access', 'owner-admin', 'class-access', 'student-tools', 'games-defaults']) assert.ok(S.BASE_ITEMS.some(i => i.id === S.resolvePanel(p, '').panel), p);
});

test('no page offers a Teacher view / Owner view switch any more', () => {
  for (const f of ['index.html', 'teacher-home.html', 'admin.html', 'owner-admin.html', 'site-settings.js', 'owner-sidebar.js']) {
    assert.doesNotMatch(read(f), /Switch to Teacher view|Set up Teacher view|Back to owner view|toTeacherView\(|\bmountSwitch\(/, f);
  }
});

test('teacher tools stay as tiles on Teacher Home for the same audience every teacher uses (the page still renders them from the registry)', () => {
  const th = read('teacher-home.html');
  assert.ok(th.includes('R.teacherTools.find(x=>x.id===key)') && th.includes('classCatalog'), 'the new Teacher Home still reads the teacher tools from the registry');
  const teacherIds = R.teacherTools.filter(t => t.audiences.includes('teacher')).map(t => t.id);
  assert.ok(teacherIds.includes('homework') && teacherIds.includes('davening'));
  assert.ok(!read('owner-sidebar.js').includes('teacherTools'), 'the sidebar never reads the teacher tool list');
});

test('owner Teacher Home tiles: the admin-only teacher tools show as tiles for the owner only, never for other teachers or in a teacher preview', () => {
  const base = { audience: 'teacher', classId: 'kita_a', isOn: () => true, isOwner: false, preview: false, previewHref: () => '#' };
  const wanted = ['student-rewards/teacher.html', 'game-show/teacher.html', 'weekly-quiz/teacher.html', 'halacha/teacher.html', 'class-dashboard/index.html', 'chazara/teacher.html', 'davening_student_app_et/index.html', 'davening_student_app_wt/index.html', 'gematria/teacher.html'];
  const plain = R.renderTeacherTools(base);
  const owner = R.renderTeacherTools(Object.assign({}, base, { isOwner: true, ownerAdminTools: true }));
  const previewing = R.renderTeacherTools(Object.assign({}, base, { isOwner: false, ownerAdminTools: true, preview: true }));
  for (const href of wanted) {
    assert.ok(owner.includes('href="' + href), 'owner tile: ' + href);
    // A regular teacher's Davening Player tile opens the same ET/WT page by class, so for those two pages check the owner-only tiles by title.
    if (/^davening_student_app_(et|wt)\//.test(href)) continue;
    assert.ok(!plain.includes('href="' + href), 'a regular teacher has no tile: ' + href);
    assert.ok(!previewing.includes('href="' + href), 'a teacher preview has no tile: ' + href);
  }
  for (const title of ['Davening Player — ET', 'Davening Player — WT']) { assert.ok(owner.includes(title), 'owner tile: ' + title); assert.ok(!plain.includes(title) && !previewing.includes(title), 'no owner-only tile for teachers: ' + title); }
  for (const t of R.teacherTools) if (t.audiences.includes('teacher') && t.href && !t.classHref) assert.ok(plain.includes('href="' + t.href.split('?')[0]) || t.grant || t.ownerOnly, t.id + ' keeps its teacher tile');
  const th = read('teacher-home.html');
  assert.ok(th.includes("!(owner&&t.audiences.includes('admin'))") && th.includes('function isOwnerUser(user){return !previewActive&&'), 'admin-only tiles only for the verified owner, never in a preview');
});

// Regression (stability check, 2026-12-09): the sidebar listed "Owner Admin" and "Tool access overview", which opened the same page.
test('one entry per page: no two sidebar rows open the same page, and Admin has no tab that repeats a sidebar row', () => {
  const rows = S.items(R, '');
  assert.equal(rows.filter(i => /owner-admin\.html/.test(i.href)).length, 1, 'owner-admin.html is opened by exactly one row');
  assert.equal(new Set(rows.map(i => i.href)).size, rows.length, 'no two rows share an address');
  const admin = read('admin.html');
  assert.doesNotMatch(admin, /id="activitiesNav"|id="administrationNav"/, 'Admin own menu no longer repeats Games & tools defaults / Owner Admin');
  assert.match(admin, /data-tab="access"/); assert.match(admin, /data-tab="students"/);
});
test('an old ?adminPanel=tool-access address opens Owner Admin on its Tool access overview section', () => {
  const { made } = mountOwner({ openPanel: 'tool-access', openPanelHash: '' });
  assert.equal(made.find(e => e.tag === 'iframe').src, 'owner-admin.html?embedded=1#tool-access-overview/');
});
