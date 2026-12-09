const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const H = require('../rashi-letters/history-core.js');
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');

// The Class Report numbers (who recorded, how long ago, grades) are plain functions: run them on fictional boys.
const a = html.indexOf('const CR_FEW_DAYS');
const b = html.indexOf('function crPaintStats');
assert.ok(a > 0 && b > a, 'the Class Report helpers are present');
const DAY = 86400000;
const noon = new Date(2026, 11, 9, 12, 0, 0).getTime();   // Wednesday Dec 9
function load(subs, names) {
  const ctx = {
    studentsMap: names, RashiHistoryCore: H, window: { RashiHistoryCore: H },
    B3PosukGradingQueue: { isPending: s => !!(s && s.id && s.status === 'pending') },
    gradeScoreOf: s => (!s || s.status === 'pending' || s.status === 'deleted' || s.status === 'redo' || !s.status) ? null : Number(s.score),
    daysSince: ts => { if (!ts) return null; const t = new Date(noon); t.setHours(0, 0, 0, 0); const d = new Date(Number(ts)); d.setHours(0, 0, 0, 0); return Math.max(0, Math.round((t - d) / DAY)); },
    Date: class extends Date { constructor(...x) { super(...(x.length ? x : [noon])); } static now() { return noon; } },

  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b), ctx);
  ctx.__subs = subs; vm.runInContext('crState.subs = __subs', ctx);
  return ctx;
}
const rec = (id, ago, status, score, extra) => ({ id, status, score, submittedAt: noon - ago * DAY, sefer: 'Bereishis', perek: 21, startPosuk: 3, ...(extra || {}) });
const names = { a: 'Fictional Avi', b: 'Fictional Ben', c: 'Fictional Chaim', d: 'Fictional Dov' };
const subs = {
  a: { r1: rec('r1', 7, 'scored', 8), r2: rec('r2', 9, 'scored', 6) },
  b: { r1: rec('r1', 3, 'scored', 9) },
  c: { r1: rec('r1', 0, 'pending'), r2: rec('r2', 1, 'gold', 10), r3: rec('r3', 1, 'deleted', 0) },
  d: {},
};

test('status: up to date 0-2 days, few days 3-5, overdue 6+ or never', () => {
  const { crStatusOf } = load(subs, names);
  assert.deepEqual([0, 2, 3, 5, 6, 30, null].map(crStatusOf), ['ok', 'ok', 'few', 'few', 'over', 'over', 'over']);
});

test('rows: last recording, this week, average of graded only, waiting, deleted ignored', () => {
  const ctx = load(subs, names);
  const rows = Object.fromEntries(vm.runInContext('crRows()', ctx).map(r => [r.sid, r]));
  assert.equal(rows.a.days, 7); assert.equal(rows.a.status, 'over'); assert.equal(rows.a.avg, 7);
  assert.equal(rows.b.status, 'few');
  assert.equal(rows.c.status, 'ok'); assert.equal(rows.c.total, 2, 'the deleted recording is not counted');
  assert.equal(rows.c.pending, 1); assert.equal(rows.c.avg, 10, 'a recording still waiting has no grade');
  assert.equal(rows.d.total, 0); assert.equal(rows.d.avg, null); assert.equal(rows.d.status, 'over'); assert.equal(rows.d.days, null);
  assert.equal(vm.runInContext('crPillText(crRows().find(r => r.sid === "d"))', ctx), 'Never recorded');
  assert.equal(vm.runInContext('crPillText(crRows().find(r => r.sid === "a"))', ctx), 'Overdue (6+ days)');
  assert.equal(vm.runInContext('crPillText(crRows().find(r => r.sid === "b"))', ctx), 'Few days (3–5)');
});

test('sorted: boys who need attention first, the longest wait first; A-Z on request', () => {
  const ctx = load(subs, names);
  assert.deepEqual(vm.runInContext('crSorted(crRows()).map(r => r.sid).join()', ctx), ['d', 'a', 'b', 'c'].join());
  vm.runInContext('crState.sort = "name"', ctx);
  assert.deepEqual(vm.runInContext('crSorted(crRows()).map(r => r.sid).join()', ctx), ['a', 'b', 'c', 'd'].join());
});

test('period: this week counts from Sunday; all time counts everything', () => {
  const ctx = load(subs, names);
  const week = Object.fromEntries(vm.runInContext('crRows()', ctx).map(r => [r.sid, r.inPeriod]));
  assert.deepEqual(week, { a: 0, b: 1, c: 2, d: 0 });   // Wed Dec 9: the week starts Sunday Dec 6, so Ben (3 days ago, Sunday) counts
  vm.runInContext('crState.period = "all"', ctx);
  assert.deepEqual(Object.fromEntries(vm.runInContext('crRows()', ctx).map(r => [r.sid, r.inPeriod])), { a: 2, b: 1, c: 2, d: 0 });
});

test('page: tabs, picker, Class Report landing, Marking when recordings wait, every old tab and id still there', () => {
  for (const id of ['overviewTabBtn', 'gradeTabBtn', 'gradeTabCount', 'rosterTabBtn', 'summaryTabBtn', 'chazaraRecordingsTabBtn', 'translationsTabBtn',
    'reportsTabBtn', 'accessTabBtn', 'studentTabBtn', 'classPickSelect', 'teacherSeferSelect', 'whoRecordedStrip', 'mainContent', 'studentList'])
    assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.match(html, /id="overviewTabBtn">[^\n]*Class Report/);
  const tabs = ['overviewTabBtn', 'gradeTabBtn', 'rosterTabBtn', 'summaryTabBtn', 'chazaraRecordingsTabBtn', 'translationsTabBtn'].map(id => html.indexOf('id="' + id + '"'));
  assert.deepEqual([...tabs].sort((x, y) => x - y), tabs, 'tabs in the order: Class Report, Marking, Roster, By Posuk, Chazara, Translations');
  assert.match(html, /setTab\(waiting > 0 \? 'grade' : 'overview'\)/);
  assert.match(html, /if\(markingViewRequested\)\{ setTab\('grade'\); return; \}/, 'the Approval Center link still opens Marking');
  assert.match(html, /await openStartTab\(\);/);
  // the Who recorded chips stay, and the old Overview stays under "More"
  assert.match(html, /async function loadOverviewDetails\(mainEl\)/);
  assert.match(html, /id="crMoreBtn"/);
});

test('page: one screen, the long lists scroll inside their own box', () => {
  assert.match(html, /html,body\{height:100%;overflow:hidden\}/);
  assert.match(html, /#dashboard #mainContent\{[^}]*overflow:auto/);
  assert.match(html, /\.cr-tbl\{[^}]*overflow:auto/);
});

test('class picker lists the teacher\'s own classes and reopens the page on the chosen one', () => {
  const fn = html.slice(html.indexOf('async function setupClassPicker'), html.indexOf('</script>', html.indexOf('async function setupClassPicker')));
  assert.match(fn, /teacherAccess\.classIds/);
  assert.match(fn, /toolGrants[^\n]*posuk-practice-scroll/);
  assert.match(fn, /B3ClassGate\.setSite\(id\)/);
  assert.match(fn, /searchParams\.set\('class', id\)/);
});

test('opening tab: Marking when recordings wait (and the badge shows the number), Class Report when none, Marking for the Approval Center link', async () => {
  const a = html.indexOf('async function refreshWaitingBadge'), b = html.indexOf('/* Class picker in the top bar');
  assert.ok(a > 0 && b > a);
  async function run({ pending, linked, fail }) {
    const badge = { textContent: '' }, opened = [];
    const ctx = {
      markingViewRequested: linked, setTab: t => opened.push(t), console: { warn() {} },
      markingScopeClassIds: async () => ['x'],
      scopedRosterSnapshot: async () => ({ val: () => ({ a: {}, b: {} }) }),
      scopedStudentData: async () => { if (fail) throw new Error('offline'); return { val: () => ({ a: Object.fromEntries(Array.from({ length: pending }, (_, i) => ['k' + i, { id: 'k' + i, status: 'pending' }])), b: { z: { id: 'z', status: 'gold' } } }) }; },
      B3PosukGradingQueue: { isPending: s => !!(s && s.id && s.status === 'pending') },
      document: { getElementById: id => id === 'gradeTabCount' ? badge : null },
    };
    vm.createContext(ctx); vm.runInContext(html.slice(a, b), ctx);
    await vm.runInContext('openStartTab()', ctx);
    return { opened: opened.join(), badge: badge.textContent };
  }
  assert.deepEqual(await run({ pending: 3 }), { opened: 'grade', badge: '3' });
  assert.deepEqual(await run({ pending: 0 }), { opened: 'overview', badge: '' });
  assert.deepEqual(await run({ pending: 0, linked: true }), { opened: 'grade', badge: '' });
  assert.deepEqual(await run({ pending: 0, fail: true }), { opened: 'grade', badge: '' }, 'if the count cannot be read it opens Marking, as before');
});
