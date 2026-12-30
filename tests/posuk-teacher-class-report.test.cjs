const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const H = require('../rashi-letters/history-core.js');
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');

// The Class Report numbers (who recorded, how long ago, grades) are plain functions: run them on fictional boys.
const a = html.indexOf('const crState = {');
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
  ctx.__subs = subs; ctx.__missing = missing; vm.runInContext('crState.subs = __subs; crState.missing = __missing', ctx);
  return ctx;
}
const rec = (id, ago, status, score, extra) => ({ id, status, score, submittedAt: noon - ago * DAY, sefer: 'Bereishis', perek: 21, startPosuk: 3, ...(extra || {}) });
// What "Who did it?" says each boy is missing (the rule itself is tested in posuk-who-did-it.test.cjs). Ben recorded only 3 days ago, but is 1 behind.
const missing = { a: [], b: [{ perek: 21, posuk: 4 }], c: [], d: [{ perek: 21, posuk: 3 }, { perek: 21, posuk: 4 }] };
const names = { a: 'Fictional Avi', b: 'Fictional Ben', c: 'Fictional Chaim', d: 'Fictional Dov' };
const subs = {
  a: { r1: rec('r1', 7, 'scored', 8), r2: rec('r2', 9, 'scored', 6) },
  b: { r1: rec('r1', 3, 'scored', 9) },
  c: { r1: rec('r1', 0, 'pending'), r2: rec('r2', 1, 'gold', 10), r3: rec('r3', 1, 'deleted', 0) },
  d: {},
};

test('status: behind when he is missing a pasuk most of the class recorded, however many days went by', () => {
  const { crStatusOf } = load(subs, names);
  assert.deepEqual([0, 1, 3, 40].map(crStatusOf), ['ok', 'over', 'over', 'over']);
});

test('rows: last recording, this week, average of graded only, waiting, deleted ignored', () => {
  const ctx = load(subs, names);
  const rows = Object.fromEntries(vm.runInContext('crRows()', ctx).map(r => [r.sid, r]));
  assert.equal(rows.a.days, 7); assert.equal(rows.a.status, 'ok', '7 days without a recording is not behind by itself'); assert.equal(rows.a.avg, 7);
  assert.equal(rows.b.status, 'over');
  assert.equal(rows.c.status, 'ok'); assert.equal(rows.c.total, 2, 'the deleted recording is not counted');
  assert.equal(rows.c.pending, 1); assert.equal(rows.c.avg, 10, 'a recording still waiting has no grade');
  assert.equal(rows.d.total, 0); assert.equal(rows.d.avg, null); assert.equal(rows.d.status, 'over'); assert.equal(rows.d.days, null);
  assert.equal(vm.runInContext('crPillText(crRows().find(r => r.sid === "d"))', ctx), 'Missing 2');
  assert.equal(vm.runInContext('crPillText(crRows().find(r => r.sid === "a"))', ctx), '✓ Up to date');
  assert.equal(vm.runInContext('crPillText(crRows().find(r => r.sid === "b"))', ctx), 'Missing 1');
});

test('sorted: the most missing first, then A-Z; A-Z on request', () => {
  const ctx = load(subs, names);
  assert.deepEqual(vm.runInContext('crSorted(crRows()).map(r => r.sid).join()', ctx), ['d', 'b', 'a', 'c'].join());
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
    'reportsTabBtn', 'accessTabBtn', 'studentTabBtn', 'teacherSeferSelect', 'whoRecordedStrip', 'mainContent', 'studentList'])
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

test('cleanup: one class picker (the class bar), no Student view button, no empty strip above the Teacher/Student version bar', () => {
  // The class bar on the teacher strip is the only class picker; the page's own duplicate (it showed "B3 WT") is gone.
  assert.doesNotMatch(html, /id="classPickSelect"/);
  assert.doesNotMatch(html, /setupClassPicker/);
  // The "Student view" button in the blue bar is gone (the shared "Student version" link does the same job).
  assert.doesNotMatch(html, /id="studentViewLink"|id="viewSwitch"|>Student view</);
  // The shared Teacher version / Student version bar stays, right under the class bar with no gap.
  assert.match(html, /#b3ToolVersions\{margin-top:0!important\}/);
  // The sefer picker stays in the blue bar.
  assert.match(html, /<div class="pp-pickers">\s*<label class="pp-pick" title="Sefer">[^\n]*id="teacherSeferSelect"/);
});

test('Marking tab: Waiting to mark and Earlier recordings are Class Report cards side by side, each list scrolls in its own box', () => {
  assert.match(html, /<section class="gp-section cr-sec cr-amber" id="gradePanelWaiting"><h2>[^\n]*Waiting to mark/);
  assert.match(html, /<section class="gp-section cr-sec cr-blue earlier" id="gradePanelEarlier"><h2>[^\n]*Earlier recordings/);
  assert.match(html, /document\.body\.classList\.toggle\('pp-grade', tab === 'grade'\)/);
  assert.match(html, /body\.pp-grade #gradeList\{[^}]*display:grid; grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
  assert.match(html, /body\.pp-grade \.gp-body\{[^}]*overflow:auto/);
  // every id the marking code and the tests use is still there
  for (const id of ['gradeWaiting', 'gradeWaitingN', 'gradeStartBtn', 'gradeEarlier', 'gradeSearch', 'gradeNav', 'gradeList', 'gradeMarking'])
    assert.match(html, new RegExp('id="' + id + '"'), id);
});

test('opening tab: Marking when recordings wait (and the badge shows the number), Class Report when none, Marking for the Approval Center link', async () => {
  const a = html.indexOf('async function refreshWaitingBadge'), b = html.indexOf('/* ---------- More (under the Class Report)');
  assert.ok(a > 0 && b > a);
  async function run({ pending, linked, fail, principal }) {
    const badge = { textContent: '' }, opened = [];
    const ctx = {
      markingViewRequested: linked, setTab: t => opened.push(t), console: { warn() {} },
      principalView: { on: () => !!principal, open: () => opened.push('where he was') },
      markingScopeClassIds: async () => ['x'],
      scopedRosterSnapshot: async () => ({ val: () => ({ a: {}, b: {} }) }),
      scopedStudentData: async () => { if (fail) throw new Error('offline'); return { val: () => ({ a: Object.fromEntries(Array.from({ length: pending }, (_, i) => ['k' + i, { id: 'k' + i, status: 'pending' }])), b: { z: { id: 'z', status: 'gold' } } }) }; },
      B3PosukGradingQueue: { isPending: s => !!(s && s.id && s.status === 'pending') }, openOnlyPref: () => false,
      document: { getElementById: id => id === 'gradeTabCount' ? badge : null },
    };
    vm.createContext(ctx); vm.runInContext(html.slice(a, b), ctx);
    await vm.runInContext('openStartTab()', ctx);
    return { opened: opened.join(), badge: badge.textContent };
  }
  assert.deepEqual(await run({ pending: 3 }), { opened: 'grade', badge: '3' });
  assert.deepEqual(await run({ pending: 0 }), { opened: 'overview', badge: '' });
  assert.deepEqual(await run({ pending: 3, principal: true }), { opened: 'where he was', badge: '3' }, 'a principal opens on the tab he left (the Class Report the first time), not on Marking');
  assert.deepEqual(await run({ pending: 0, linked: true }), { opened: 'grade', badge: '' });
  assert.deepEqual(await run({ pending: 0, fail: true }), { opened: 'grade', badge: '' }, 'if the count cannot be read it opens Marking, as before');
});
