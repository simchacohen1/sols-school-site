/* Principal Home: find a class, find a student, one class picker (issue 347). Made-up classes, teachers and boys only.
   First the plain rules (principal-dashboard/finder-core.js), then the dashboard page on a pretend database, then the wiring. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('../principal-dashboard/finder-core.js');
const U = require('../school-usage-report/core.js');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

const SUP = { t1: { name: 'Rabbi Alef', classIds: { c3e: true, c3w: true } }, t2: { name: 'Rabbi Beis', classIds: { c4e: true } }, t3: { name: 'Rabbi Gimel', classIds: { c3e: true, c4e: false } } };
const info = (id, row) => F.classInfo(id, row, SUP);
const school = () => [
  info('c4e', { name: 'B4 ET', members: { s4: { name: 'Moshe Test' }, s5: { name: 'Left Already', active: false } } }),
  info('c3w', { name: 'B3 WT', members: { s1: { name: 'Moshe Test' } } }),
  info('c3e', { name: 'B3 ET', members: { s2: { name: 'Levi Sample' }, s3: { name: 'Dovid Demo' }, s4: { name: 'Moshe Test' } } })
];

test('a class\'s grade follows the same rule as the School usage report', () => {
  for (const c of [{ name: 'B3 ET' }, { name: 'B8 ET2' }, { name: 'b10 WT' }, { name: '4th grade' }, { name: 'Pre1a' }, { name: 'B13 x' }, { name: 'Choir' }, { name: 'x', grade: 5 }, { name: 'B3 ET', grade: 'Mechina' }, {}, null])
    assert.equal(F.gradeOf(c), U.gradeOf(c), JSON.stringify(c));
});

test('classes are grouped by grade, tracks side by side, with teacher and number of boys', () => {
  const g = F.groups(school());
  assert.deepEqual(g.map(x => [x.grade, x.classes.map(c => c.name)]), [['Grade 3', ['B3 ET', 'B3 WT']], ['Grade 4', ['B4 ET']]]);
  assert.deepEqual(g[0].classes[0].teachers, ['Rabbi Alef', 'Rabbi Gimel']);
  assert.equal(g[1].classes[0].count, 1, 'a boy who left is not counted');
  assert.deepEqual(g[1].classes[0].teachers, ['Rabbi Beis'], 'classIds false is not his class');
});

test('only real class ids of the supervision list are used; a class that could not be read is "not known", never 0 boys', () => {
  assert.deepEqual(F.safeIds(['c3e', 'c3e', '*', '../x', '', null, 'c4e']), ['c3e', 'c4e']);
  assert.deepEqual(F.safeIds('*'), []);
  const lost = info('c4e', undefined);
  assert.equal(lost.count, null); assert.equal(lost.read, false);
  assert.equal(info('c4e', null), null, 'a class that is gone is not shown');
  assert.equal(info('c4e', { name: 'B4 ET', active: false }), null);
});

test('finding a class: by name, grade, track or teacher', () => {
  const names = q => F.searchClasses(school(), q).map(c => c.name).sort();
  assert.deepEqual(names('b3'), ['B3 ET', 'B3 WT']); assert.deepEqual(names('grade 4'), ['B4 ET']); assert.deepEqual(names('wt'), ['B3 WT']);
  assert.deepEqual(names('alef'), ['B3 ET', 'B3 WT']); assert.deepEqual(names('  '), ['B3 ET', 'B3 WT', 'B4 ET']); assert.deepEqual(names('zzz'), []);
});

test('finding a student: two boys with one name are two lines; one boy in two classes is one line with both', () => {
  const r = F.searchBoys(school(), 'mo te');
  assert.deepEqual(r.map(b => [b.id, b.sameName, b.classes.map(c => c.name)]), [['s4', true, ['B3 ET', 'B4 ET']], ['s1', true, ['B3 WT']]]);
  assert.deepEqual(F.searchBoys(school(), 'left'), [], 'a boy who left is not found');
  assert.deepEqual(F.searchBoys(school(), ''), []);
});

test('links name the class, and a class link lets go of a boy picked earlier', () => {
  assert.equal(F.reportHref('c3e', 'posuk'), 'class-reports/index.html?class=c3e&tool=posuk&boy=all');
  assert.equal(F.reportHref('c3e', 'posuk', 's2'), 'class-reports/index.html?class=c3e&tool=posuk&boy=s2');
  assert.equal(F.posukHref('c3e', 's2'), 'record_pesukim/teacher.html?class=c3e&student=s2');
});

/* ---------- School reports: the chosen tool stays when a boy is opened ---------- */
const NOW = Date.now(), W = 'b3Games/workspaces/w';
async function page(more = {}) {
  const on = {}, reads = [], said = [], db = {
    [`${W}/classes/a`]: { name: 'B3 ET', teacherIds: { u1: true }, members: { s1: { name: 'Boy One' } } },
    [`${W}/classes/b`]: { name: 'B4 ET', teacherIds: { u2: true }, members: { s2: { name: 'Boy Two' } } }
  };
  const el = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [], scrollIntoView() {}, contains: () => true, addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, removeEventListener() {} };
  const document = { currentScript: null, activeElement: null, body: { classList: { add() {}, remove() {} } }, addEventListener() {}, removeEventListener() {}, getElementById: () => null, createElement: () => ({}), head: { appendChild(s) { if (s.src) setImmediate(() => s.onload()); } } };
  const window = { PrincipalDashboardCore: require('../principal-dashboard/core.js'), SchoolUsageCore: U, ActivityHistoryCore: require('../activity-history/core.js'), B3SchoolScope: { inviteKey: e => e, OWNER_EMAIL: 'owner@example.test', OWNER_NAME: 'Rabbi Owner' }, innerWidth: 1366, innerHeight: 768, addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(read('principal-dashboard/dashboard.js'), { window, document, localStorage: { getItem: () => null, setItem() {} }, URLSearchParams, console, setTimeout });
  const ref = p => ({ once: async () => { reads.push(p); return { val: () => db[p] === undefined ? null : db[p] }; } });
  const api = window.B3PrincipalDashboard.mount({ el, db: { ref }, WS: 'w', user: { uid: 'uP', email: 'p@example.test' }, onClass: id => said.push(id), ...more,
    access: { classIds: ['a', 'b'], supervisedTeachers: { t1: { name: 'Rabbi A', classIds: { a: true } }, t2: { name: 'Rabbi B', classIds: { b: true } } } } });
  const wait = async re => { for (let i = 0; i < 300 && !re.test(el.innerHTML); i++) await new Promise(r => setTimeout(r, 5)); assert.match(el.innerHTML, re); };
  await wait(/id="pdGrid"|class="pd-back|data-act="boy"/);
  const text = () => el.innerHTML.replace(/<[^>]*>/g, ' ').replace(/&[^;]+;/g, ' ').replace(/\s+/g, ' ');
  return { api, el, reads, said, wait, text, click: (act, id = '') => on.click.forEach(f => f({ target: { closest: () => ({ dataset: { act, id } }) } })), change: (id, value) => on.change.forEach(f => f({ target: { id, value } })) };
}

test('School reports: a boys\' tool asks for a class first, keeps the tool on the boy\'s page and on the way back', async () => {
  const p = await page();
  p.change('pdFTool', 'shorashim'); assert.match(p.text(), /choose a class/);
  assert.equal(p.reads.some(r => /students\//.test(r)), false, 'nothing about any boy is read before a class is chosen');
  p.click('class', 'a'); await p.wait(/data-act="boy"/); assert.equal(p.api.state.f.tool, 'shorashim');
  p.click('boy', 's1'); assert.equal(p.api.state.f.tool, 'shorashim'); assert.equal(p.api.state.f.boy, 's1'); assert.match(p.text(), /Showing .* only/);
  p.click('back'); assert.equal(p.api.state.f.tool, 'shorashim'); assert.equal(p.api.state.f.boy, '');
});

test('School reports: the header\'s class picker keeps tool and dates and lets go of a boy of another class', async () => {
  const p = await page({ cls: 'a' });
  assert.doesNotMatch(p.el.innerHTML, /id="pdFClass"/, 'one class picker, not two');
  p.click('period', 'last30'); p.change('pdFTool', 'shorashim'); await p.wait(/data-act="boy"/); p.click('boy', 's1');
  p.api.setClass('b'); await p.wait(/Boy Two/);
  assert.deepEqual([p.api.state.f.cls, p.api.state.f.tool, p.api.state.f.boy, p.api.state.period], ['b', 'shorashim', '', 'last30']);
  assert.equal(p.said.at(-1), 'b');
});

/* ---------- Wiring ---------- */
test('Principal Home reads only his own classes, one by one, and never writes', () => {
  const js = read('principal-dashboard/home.js');
  assert.match(js, /F\.safeIds\(access\.classIds\)/);
  assert.match(js, /WSP \+ '\/classes\/' \+ id/);
  assert.doesNotMatch(js, /\/classes'\s*\)/, 'never the whole list of classes');
  assert.doesNotMatch(js + read('principal-dashboard/class-picker.js'), /\)\.(set|update|remove|push|transaction)\(/);
  assert.match(js, /return readOnly \? null : window\.B3ClassGate/, 'view-as never changes the owner\'s own class');
});

test('the toolbar\'s grade-by-grade class list is only for principals; teachers keep theirs', () => {
  const js = read('teacher-global-controls.js');
  assert.match(js, /if \(principal && !preview && window\.B3PrincipalClassPicker\)/);
  assert.match(js, /if \(access\.accountType === 'principal'\) await principalRows/);
  assert.match(js, /if \(principal && id !== shownClass\(\)\) \['student', 'boy', 'posuk'\]/);
});

test('Class Reports: a principal keeps the tool in a class that does not have it, a teacher still gets his first tool', () => {
  const html = read('class-reports/index.html');
  assert.match(html, /is not turned on for/);
  assert.match(html, /\(!principal\|\|!state\.tool\)\)state\.tool=list\[0\]\.id/);
  assert.match(html, /B3SwitchClassHere=id=>\{if\(!principal\|\|!classes\[id\]\)return false/);
});

test('Posuk Practice: only a principal\'s view is kept between classes, and never a boy', () => {
  const html = read('record_pesukim/teacher.html');
  assert.match(html, /on: \(\) => teacherAccess\.accountType === 'principal' && !globalThis\.B3Report/);
  assert.match(html, /if\(tab !== 'student' && !\(tab === 'grade' && gradeView\.sid\)\) principalView\.keep\(\{ tab \}\)/);
  assert.match(html, /Posuk Practice is not turned on for /);
  assert.match(html, /who-did-it\.js\?v=20261229-finder1/);
});

test('report shortcuts: only tools Class Reports has, and each link names one class', () => {
  const F = require('../principal-dashboard/finder-core.js'), ids = [...require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'class-reports', 'core.js'), 'utf8').matchAll(/\{ id: '([a-z]+)', title/g)].map(m => m[1]);
  assert.deepEqual(F.QUICK.map(q => q.id), ['posuk', 'chazara', 'shorashim', 'homework']);
  F.QUICK.forEach(q => { assert.ok(ids.includes(q.id), q.id); assert.match(F.reportHref('k1', q.id, ''), new RegExp('\\?class=k1&tool=' + q.id + '&boy=all$')); });
  assert.equal(F.quick('all'), null); assert.equal(F.quick(null), null);
});
