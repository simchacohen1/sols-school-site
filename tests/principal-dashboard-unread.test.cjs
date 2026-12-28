/* A class that could not be READ is not a class where nothing happened (PR 1573 review, Dec 27). Made-up classes and teachers only.
   The first half checks the numbers; the second half runs the real page (principal-dashboard/dashboard.js) on a pretend database. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../principal-dashboard/core.js');
const U = require('../school-usage-report/core.js');

const NOW = Date.now(), RANGE = C.periodRange('last30', NOW), YES = NOW - 86400000;
const ALL = { log: true, quizzes: true, completions: true, roster: true };
const two = src => ({
  classes: [{ id: 'a', name: 'Class A', teacherIds: ['u1'], studentIds: ['s1'], teacherNames: ['Rabbi A'], src: ALL }, { id: 'b', name: 'Class B', teacherIds: ['u2'], studentIds: ['s2'], teacherNames: ['Rabbi B'], src: { ...ALL, ...src } }],
  teachers: [{ id: 't1', name: 'Rabbi A', uid: 'u1', classIds: ['a'] }, { id: 't2', name: 'Rabbi B', uid: 'u2', classIds: ['b'] }],
  people: [], events: [{ classId: 'a', tool: 'pointer', when: YES, by: 'u1', session: 'x' }], quizzes: [], completions: [], logSince: NOW - 40 * 86400000
});
const T = (r, id) => r.teachers.find(t => t.id === id), K = (r, id) => r.classes.find(c => c.id === id);

test('B could not be read: A keeps his 1, B is not known, and the school total is only "at least"', () => {
  const d = two({ log: false }), r = C.build(d, RANGE, NOW), pointer = r.tools.find(t => t.id === 'pointer');
  assert.equal(T(r, 't1').lessons, 1);
  assert.deepEqual([T(r, 't2').lessons, T(r, 't2').active], [null, null]);
  assert.deepEqual(r.notStarted, []); assert.deepEqual(r.notKnown.map(t => [t.id, t.unreadNames]), [['t2', ['Class B']]]);
  assert.match(r.headline.sentence, /at least 1 of 2 teachers used sols\.tools, 1 not known/);
  assert.deepEqual([pointer.count, pointer.partial, r.complete], [1, true, false]);
  assert.deepEqual([K(r, 'b').tools.pointer, K(r, 'b').pct, K(r, 'b').known.quiz], [null, null, true]);
  assert.deepEqual([r.weeks[7].unread, r.weeks[7].activeUnread], [true, true]);
  assert.deepEqual(r.pointer.map(p => [p.id, p.lessons]), [['t1', 1], ['t2', null]]);
  assert.deepEqual(C.unreadForTool(r, 'pointer').map(c => c.id), ['b']); assert.deepEqual(C.unreadForTool(r, 'pointer', 'a'), []);
  assert.deepEqual(C.fullTable(d, RANGE).filter(x => x.classId === 'b').map(x => x.pointer), [null, null]);
});

test('B was read and is empty: a real zero, not started, and full totals', () => {
  const d = two({}), r = C.build(d, RANGE, NOW);
  assert.deepEqual([T(r, 't2').lessons, T(r, 't2').active], [0, false]);
  assert.deepEqual(r.notStarted.map(t => t.id), ['t2']); assert.deepEqual(r.notKnown, []);
  assert.match(r.headline.sentence, /: 1 of 2 teachers used sols\.tools \(/);
  assert.deepEqual([r.tools.find(t => t.id === 'pointer').partial, r.complete, K(r, 'b').pct], [false, true, 0]);
  assert.deepEqual(C.fullTable(d, RANGE).map(x => [x.teacherId, x.pointer]), [['t1', 1], ['t2', 0]]);
});

test('each source stands alone: unread quizzes, finished quizzes or class list never hide the opens', () => {
  const q = C.build(two({ quizzes: false }), RANGE, NOW);
  assert.deepEqual([q.quiz.find(c => c.id === 'b').given, q.quiz.find(c => c.id === 'a').given, T(q, 't2').active], [null, 0, false]);
  const f = C.build(two({ completions: false }), RANGE, NOW);
  assert.deepEqual([K(f, 'b').pct, T(f, 't2').joinPct, T(f, 't2').joinKnown, T(f, 't2').lessons], [null, null, false, 0]);
  const d = two({ roster: false }); Object.assign(d.classes[1], { teacherIds: [], studentIds: [] }); d.people = [{ id: 't2', uid: 'u2', name: 'Rabbi B' }];
  d.events.push({ classId: 'b', tool: 'pointer', when: YES, by: 'u2', session: 'y' }, { classId: 'b', tool: 'activities', when: YES, by: 'someone' });
  const r = C.build(d, RANGE, NOW);
  assert.deepEqual([T(r, 't2').lessons, K(r, 'b').boys, K(r, 'b').tools.pointer, K(r, 'b').tools.activities], [1, null, 1, null], 'an open by somebody who may be a boy is not called a teacher');
});

test('the sentence never says "at least 0"', () => {
  const d = two({ log: false }); d.events = [];
  const s = C.build(d, C.periodRange('week', NOW), NOW).headline.sentence;
  assert.equal(s, 'This week: no use of sols.tools found, but 1 of your 2 teachers is not known (last week not known).');
});

test('nothing at all could be read: not known, never "0 of 2"', () => {
  const d = two({ log: false }); d.classes[0].src = { ...ALL, log: false }; d.events = []; d.logSince = 0;
  const r = C.build(d, RANGE, NOW);
  assert.match(r.headline.sentence, /it is not known how many of your 2 teachers/);
  assert.deepEqual([r.notStarted.length, r.notKnown.length, r.covered], [0, 2, false]);
});

test('one sign-in saved for two people is credited to neither, in both reports; the class keeps the count', () => {
  const d = two({}); d.classes[0].teacherIds = ['u1']; d.teachers.push({ id: 't9', name: 'Rabbi Nine', uid: 'u1', classIds: ['a'] });
  for (const people of [[], [{ id: 't1', uid: 'u1', name: 'Rabbi A' }, { id: 't9', uid: 'u1', name: 'Rabbi Nine' }], [{ id: 't1', uid: 'u1', name: 'Rabbi A' }]]) for (const flip of [false, true]) {
    const x = { ...d, people: flip ? people.slice().reverse() : people, teachers: flip ? d.teachers.slice().reverse() : d.teachers }, r = C.build(x, RANGE, NOW);
    assert.deepEqual([T(r, 't1').total, T(r, 't9').total], [0, 0]);
    assert.deepEqual(K(r, 'a').by.pointer, [{ id: '', name: '', count: 1 }]);
    assert.equal(U.teacherMatcher(x.teachers, x.classes, x.people)({ tool: 'pointer', classId: 'a', teacherUid: 'u1', byTeacher: true }), '');
  }
  const same = { ...two({}), people: [{ id: 't1', uid: 'u1', name: 'Rabbi A' }] };
  assert.equal(T(C.build(same, RANGE, NOW), 't1').total, 1, 'the same person in both lists is not a duplicate');
});

/* ---------- The real page on a pretend database ---------- */
const WS = 'w', W = 'b3Games/workspaces/w';
const tree = () => ({
  [`${W}/classes/a`]: { name: 'Class A', teacherIds: { u1: true }, members: { s1: { name: 'Boy One' } } },
  [`${W}/classes/b`]: { name: 'Class B', teacherIds: { u2: true }, members: { s2: { name: 'Boy Two' } } },
  [`${W}/classes/other`]: { name: 'Another school', members: { s3: true } },
  'b3UsageLog/w/a': { e1: { tool: 'class-pointer', by: 'u1', at: NOW - 1000, s: 'x' } },
  'b3UsageLog/w/other': { e1: { tool: 'class-pointer', by: 'u1', at: NOW - 1000, s: 'z' } },
  [`${W}/teachers/uP`]: { email: 'p@example.test' },
  [`${W}/teacherInvites/key:p@example.test/staffSignIns`]: { t1: 'u1', t2: 'u2' },
  [`${W}/teacherInvites/key:owner@example.test/staffSignIns`]: { t1: 'u2', t2: 'u1' }
});
async function page({ fail = [], db = tree(), readOnly = false, boysTools = true } = {}) {
  const reads = [], on = {}, scripts = [];
  const el = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [], scrollIntoView() {}, contains: () => true, addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, removeEventListener() {} };
  const document = { currentScript: null, activeElement: null, body: { classList: { add() {}, remove() {} } }, addEventListener() {}, removeEventListener() {}, getElementById: () => null,
    createElement: () => ({}), head: { appendChild(s) { if (s.src) { scripts.push(s.src); setImmediate(() => s.onload()); } } } };
  const window = { PrincipalDashboardCore: C, SchoolUsageCore: U, ActivityHistoryCore: boysTools ? require('../activity-history/core.js') : undefined, B3SchoolScope: { inviteKey: e => 'key:' + e, OWNER_EMAIL: 'owner@example.test', OWNER_NAME: 'Rabbi Owner' }, innerWidth: 1366, innerHeight: 768, addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'principal-dashboard', 'dashboard.js'), 'utf8'), { window, document, localStorage: { getItem: () => null, setItem() { throw new Error('nothing is saved'); } }, URLSearchParams, console, setTimeout });
  const ref = p => ({ once: async () => { reads.push(p); if (fail.includes(p)) throw new Error('permission_denied'); return { val: () => db[p] === undefined ? null : db[p] }; } });
  window.B3PrincipalDashboard.mount({ el, db: { ref }, WS, user: readOnly ? { email: 'P' } : { uid: 'uP', email: 'p@example.test' }, readOnly, preview: readOnly ? '?previewTeacher=uP&previewType=teacher' : '',
    access: { classIds: ['a', 'b'], supervisedTeachers: { t1: { name: 'Rabbi A', classIds: { a: true } }, t2: { name: 'Rabbi B', classIds: { b: true } } } } });
  for (let i = 0; i < 200 && !/id="pdGrid"|Could not load/.test(el.innerHTML); i++) await new Promise(r => setTimeout(r, 5));
  const text = () => el.innerHTML.replace(/<[^>]*>/g, ' ').replace(/&[^;]+;/g, ' ').replace(/\s+/g, ' ');
  const click = (act, id = '') => { const b = { dataset: { act, id } }; on.click.forEach(f => f({ target: { closest: () => b } })); };
  const change = (id, value) => on.change.forEach(f => f({ target: { id, value } }));
  return { el, reads, text, click, change, card: id => { const m = el.innerHTML.split('data-card="' + id + '"')[1]; return m ? m.split('</section>')[0].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ') : ''; } };
}

test('page: B\'s usage log fails to load, so B is not known on every screen and A is untouched', async () => {
  const p = await page({ fail: ['b3UsageLog/w/b'] });
  assert.match(p.text(), /This week: at least 1 of 2 teachers used sols\.tools, 1 not known/);
  assert.match(p.text(), /Could not be read: Class Pointer, Class Activities and games \(Class B\)\./);
  assert.match(p.card('activity'), /Rabbi A 1 .*Rabbi B — Not known: Class B could not be read/);
  assert.match(p.card('notStarted'), /Rabbi B not known: Class B could not be read/);
  assert.match(p.card('participation'), /Class A 0% .*Class B not known —/);
  p.click('class', 'b'); assert.match(p.text(), /Class Pointer — Not known/); assert.match(p.text(), /Quiz Center — 0/);
  p.click('back'); p.click('teacher', 't2'); assert.match(p.text(), /Not known tools used/); assert.doesNotMatch(p.text(), /\b0 of 2/);
  p.click('back'); p.click('tool', 'pointer'); assert.match(p.text(), /Could not be read Class B Not known/);
});

test('page: B is read and empty, so it says 0 and there is no warning', async () => {
  const p = await page();
  assert.match(p.text(), /This week: 1 of 2 teachers used sols\.tools/);
  assert.doesNotMatch(p.text(), /Could not be read|not known/i);
  assert.match(p.card('activity'), /Rabbi B 0 No recorded activity this week/);
  assert.match(p.card('notStarted'), /No named activity .*Nothing recorded in their name this week.*Rabbi B none recorded since /);
  p.click('card-open', 'notStarted'); assert.match(p.text(), /Rabbi B Class B None recorded /); p.click('back');
  p.click('class', 'b'); assert.match(p.text(), /Class Pointer — 0/);
});

test('page: the class list of B fails, and B stays on the page instead of vanishing', async () => {
  const p = await page({ fail: [`${W}/classes/b`] });
  assert.match(p.card('participation'), /B not known/);
  p.click('class', 'b'); assert.match(p.text(), /are not listed: the class list could not be read/);
});

test('page: Back keeps the class and the dates', async () => {
  const p = await page({ fail: ['b3UsageLog/w/b'] });
  p.click('period', 'last30'); p.change('pdFClass', 'b'); p.click('fulltable', 'b'); assert.match(p.text(), /Full table · the last 30 days/);
  p.click('back');
  assert.match(p.el.innerHTML, /<option value="b" selected>Class B/); assert.match(p.el.innerHTML, /data-id="last30" aria-pressed="true"/);
});

test('page: the owner viewing as the principal reads only that principal\'s classes and invitation, and sees the same', async () => {
  for (const fail of [[], ['b3UsageLog/w/b']]) {
    const own = await page({ fail }), as = await page({ fail, readOnly: true });
    assert.equal(as.card('activity'), own.card('activity'));
    assert.equal(as.reads.some(r => /other|owner@/.test(r)), false, 'nothing of another school or of the owner');
    assert.deepEqual([...new Set(as.reads)].sort(), [...new Set(own.reads)].sort());
    assert.equal(as.reads.includes(`${W}/teachers`) || as.reads.includes(`${W}/teacherInvites`) || as.reads.includes(`${W}/classes`), false);
  }
});

test('page: a sign-in linked to two teachers is said out loud and credited to neither', async () => {
  const db = tree(); db[`${W}/teacherInvites/key:p@example.test/staffSignIns`] = { t1: 'u1', t2: 'u1' };
  const p = await page({ db });
  assert.match(p.text(), /One sign-in is linked to Rabbi A and Rabbi B, so what it did is not counted for either/);
  assert.match(p.card('activity'), /Rabbi A 0 .*Rabbi B 0/);
  p.click('class', 'a'); assert.match(p.text(), /Class Pointer Teacher not recorded \(1\) 1/);
});

test('page: when the boys\' data cannot load, a class page says so once instead of trying for ever', async () => {
  const p = await page({ boysTools: false }); p.click('class', 'a');
  for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 5));
  const n = p.reads.length; assert.match(p.text(), /Could not load the boys/);
  for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(p.reads.length, n);
});

test('the dashboard counts opens, it does not claim lessons', async () => {
  const p = await page();
  const seen = [];
  for (const [act, id] of [['home'], ['teacher', 't1'], ['class', 'a'], ['tool', 'pointer'], ['card-open', 'activity'], ['card-open', 'trend'], ['card-open', 'tools'], ['customize']]) { p.click('home'); p.click(act, id); seen.push(p.text()); }
  assert.doesNotMatch(seen.join(' '), /lesson/i);
  assert.match(seen.join(' '), /Class Pointer opened/); assert.match(seen.join(' '), /Class Pointer opens and quizzes/);
});

test('page: three different states, three different words: not known, no teacher recorded, nothing recorded', async () => {
  const db = tree(); db['b3UsageLog/w/b'] = { x: { tool: 'class-pointer', at: Date.now() - 1000 } };
  const p = await page({ db });
  assert.match(p.card('notStarted'), /Rabbi B not sure: 1 with no teacher recorded/);
  assert.match(p.card('activity'), /Rabbi B 0 None in his name; 1 in his classes with no teacher recorded/);
  p.click('card-open', 'notStarted'); assert.match(p.text(), /None in his name 1 in his classes with no teacher recorded/);
  const failed = await page({ fail: ['b3UsageLog/w/b'] });
  assert.match(failed.card('notStarted'), /Rabbi B not known: Class B could not be read/);
  for (const q of [p, failed, await page()]) assert.doesNotMatch(q.text(), /not started|did not|not used/i);
});
