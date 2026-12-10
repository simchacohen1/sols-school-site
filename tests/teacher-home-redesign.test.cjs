const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs');
const html = fs.readFileSync('teacher-home.html', 'utf8'), css = fs.readFileSync('teacher-home.css', 'utf8'), ui = fs.readFileSync('teacher-home-ui.js', 'utf8');
const index = fs.readFileSync('index.html', 'utf8');
require('../shared/home-tool-registry.js');
const R = globalThis.B3HomeToolRegistry, L = require('../shared/teacher-home-layout.js');

test('redesign: the old Teacher Tools button and box are gone from Teacher Home', () => {
  assert.ok(!html.includes('homeTeacherToolsBtn') && !html.includes('teacher-tools-section') && !html.includes('Teacher Tools</h3>'));
});
test('redesign: one tile or sidebar entry per tool (Activity History is a tile only)', () => {
  const tiles = new Set(L.TILES.map(t => t.id));
  assert.equal(tiles.size, L.TILES.length, 'every tile id is listed once');
  for (const side of L.SIDE) assert.ok(!tiles.has(side), side + ' is in the sidebar only, not also a tile');
  assert.ok(tiles.has('activity-history') && !L.SIDE.includes('activity-history'));
});
test('redesign: every tile the page can offer is known to the layout (so it can be placed, hidden and added back)', () => {
  const known = new Set(L.TILES.map(t => t.id)), keys = [];
  R.groups.forEach(g => g.tiles.forEach(t => keys.push(t.key || t.id)));
  for (const k of keys) assert.ok(known.has(k), 'layout knows tile ' + k);
  const m = html.match(/const TEACHER_TILES=\[([^\]]*)\]/)[1].match(/'([^']+)'/g).map(x => x.slice(1, -1));
  for (const k of m) assert.ok(known.has(k), 'layout knows tile ' + k);
  for (const id of ['homework', 'follow-teacher', 'manage-class', 'bug-reports', 'student-report', 'vocab-progress', 'approvals', 'act-as-student', 'send-share']) {
    assert.ok(L.SIDE.includes(id), 'sidebar knows ' + id);
    assert.ok(html.includes("'" + id + "'"), 'page offers ' + id);
  }
});
test('redesign: the page loads its layout, store and screen files and keeps the top bar (logo, class switcher, Lock, Student Screens, Sign out)', () => {
  for (const f of ['teacher-home.css', 'teacher-home-ui.js', 'shared/teacher-home-layout.js', 'shared/teacher-home-store.js']) assert.ok(html.includes(f), f);
  for (const id of ['homeClassPick', 'thLock', 'thScreens', 'signOut', 'weeklyMarksNote', 'thSide', 'thDrawer']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(html, /SOLS Tools/); assert.match(html, /Shluchim Online School/); assert.match(html, /Weekly marks ready to send/);
});
test('redesign: only teachers who are signed in can edit, never the owner previewing another teacher', () => {
  assert.ok(html.includes('const canEdit=!previewActive&&!!user?.uid;'));
  assert.ok(html.includes('save:layout=>canEdit?store.save(layout):Promise.resolve(\'device\')'));
});
test('redesign: nothing overlaps — floating controls were replaced by grid areas, and dialogs are the only layers', () => {
  assert.ok(/\.th-shell\{display:grid/.test(css) && /\.th-body\{display:grid/.test(css));
  assert.ok(!/position:\s*(fixed|absolute)/.test(css.replace(/\.approvals-modal\{[^}]*\}/, '')), 'only the approvals dialog is positioned');
  assert.ok(/body\.th\.editing \.th-strip\{display:none\}/.test(css), 'the weekly strip steps aside while editing, so it never crowds the edit bar');
  assert.ok(/\.th-body\.drawer-open\{grid-template-columns:230px minmax\(0,1fr\) 270px\}/.test(css), 'the All tools drawer is its own column');
});
test('redesign: fits one screen at 1366x768 — tiles shrink, the page never scrolls', () => {
  assert.ok(/body\.th\{[^}]*overflow:hidden/.test(css));
  assert.ok(ui.includes('function fit()') && ui.includes("o.inner.scrollHeight <= o.home.clientHeight + 1"));
  assert.ok(ui.includes("root.addEventListener('resize', fitSoon)"));
});
test('redesign: edit mode is off by default (no accidental drags in class) and tiles are links only when not editing', () => {
  assert.ok(ui.includes("edit: false"));
  assert.ok(ui.includes("if (!st.edit) return h('a', { class: 'th-tile'"), 'a normal tile is a link');
  assert.ok(ui.includes("class: 'th-tile editing', draggable: 'true'") || ui.includes("h('div', { class: 'th-tile editing', draggable: 'true'"), 'only editing tiles can be dragged');
  assert.ok(ui.includes("'Reset to default'") || ui.includes('Reset to default'));
  assert.ok(ui.includes('Click again to reset everything'), 'reset needs a second click');
});
test('redesign: the Learning Island teacher bar and Teacher Tools button only link to Teacher Home', () => {
  assert.ok(!/id="teacherToolsContainer"/.test(index.replace(/<!--[\s\S]*?-->/g, '')) || /teacher-home\.html/.test(index), 'index.html links to Teacher Home');
  assert.ok(/isAuthorizedAdmin\?"teacher-home\.html":"admin\.html"|"teacher-home\.html"/.test(index));
});

test('the teacher quick buttons (Lock panel, Follow the Teacher, Class Pointer) live in the Teacher Home top bar, not in a floating strip', () => {
  const read = n => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', n), 'utf8');
  const html = read('teacher-home.html'), ctl = read('teacher-global-controls.js'), css = read('teacher-home.css');
  assert.ok(!html.includes('window.__fttGlobalTeacherControls=true'), 'the quick buttons are not switched off any more');
  const head = html.slice(html.indexOf('<header class="th-top">'), html.indexOf('</header>'));
  assert.ok(head.includes('id="fttQuickHost"'), 'a reserved spot for them in the top bar');
  assert.ok(ctl.includes("getElementById('fttQuickHost')") && ctl.includes('host.appendChild(bar)'), 'the controls move into that spot instead of a strip');
  assert.ok(css.includes('#thLock') && css.includes('fttTeacherQuickLock'), 'the page Lock link steps aside when the quick Lock is there');
});

test('Teacher Home keeps an "All classes" choice in the class picker', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'teacher-home.html'), 'utf8');
  assert.ok(html.includes('<option value="all">All classes</option>'), 'the option is added when the teacher has more than one class');
  assert.ok(html.includes('home.setOverview'), 'choosing it draws one card per class');
});
