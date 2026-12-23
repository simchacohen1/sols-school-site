'use strict';
// Class Reports shows each tool's OWN page. shared/report-view.js must do nothing anywhere else, and every tool must load it early.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const C = require('../class-reports/core.js'), src = read('shared/report-view.js');
function open(search, host, sameWindow) {
  const added = [], classes = [];
  const w = { location: { search }, URLSearchParams, console,
    document: { documentElement: { classList: { add: (...c) => classes.push(...c) } }, head: { appendChild: e => added.push(e) }, createElement: () => ({}), addEventListener() {}, querySelector: () => null } };
  w.window = w; w.parent = sameWindow ? w : { B3ClassReports: host };
  vm.runInNewContext(src, w);
  return { w, added, classes };
}
const filters = x => Object.assign({ classId: 'k', from: '2026-12-20', to: '2026-12-26', boys: null, item: '', roster: { a: 'Avi Alef', b: 'Ben Beis' }, problems: false, hint: '' }, x);

test('a tool opened the normal way is not changed at all', () => {
  const host = { core: C, filters: () => filters() };
  for (const [q, h, same] of [['', host], ['?class=k', host], ['?report=1&reportTool=posuk', undefined], ['?report=1&reportTool=posuk', host, true]]) {
    const r = open(q, h, same);
    assert.equal(r.w.B3Report, undefined, q); assert.equal(r.added.length, 0); assert.equal(r.classes.length, 0);
  }
});
test('inside Class Reports the tool reads the live filters', () => {
  let f = filters({ boys: ['a'] });
  const { w } = open('?report=1&reportTool=rashi', { core: C, filters: () => f }), R = w.B3Report;
  assert.ok(R.keep('a', 'Avi Alef') && !R.keep('b', 'Ben Beis'));
  assert.ok(R.keep('rewards-7', 'avi  ALEF') && !R.keep('rewards-8', 'Ben Beis'), 'Rewards has its own ids: the name decides');
  assert.ok(R.inDay('2026-12-20') && !R.inDay('2026-12-19'));
  assert.ok(R.inRange(Date.parse('2026-12-27T04:59:00Z')) && !R.inRange(Date.parse('2026-12-27T05:00:00Z')), 'until the end of Saturday in New York');
  let told = 0; R.onChange(() => told++); f = filters(); R.changed();
  assert.equal(told, 1); assert.ok(R.keep('b', 'Ben Beis'));
});
test('every tool page loads the helper before its own scripts', () => {
  for (const p of new Set(C.TOOLS.map(t => t.page.split('?')[0]))) {
    const html = read(p), at = html.indexOf('shared/report-view.js?v=');
    assert.ok(at > 0 && at < html.lastIndexOf('<script'), p);
  }
});
test('the main tools use the filters in their own by-boy view', () => {
  for (const p of ['record_pesukim/teacher.html', 'assignment-center/teacher.html', 'rashi-letters/teacher.html', 'shorashim/revamp/teacher.js', 'chazara-cycle/teacher.html', 'student-rewards/teacher.js', 'weekly-quiz/teacher.html'])
    assert.match(read(p), /B3Report/, p);
});
test('Daily points and Attendance take their days from every Student Rewards class of this class, and only this class', () => {
  const js = read('student-rewards/teacher.js'), html = read('student-rewards/teacher.html');
  const grid = js.slice(js.indexOf('function reportGrid()'), js.indexOf('function exportCSV()'));
  assert.match(grid, /B3RewardsClassDays\.read\(state\.root,f\.classId,R\.inDay,onList\)/);
  assert.doesNotMatch(grid, /state\.classId|roster\(\)/, 'never one Student Rewards class only: B3 ET has two, and the first one has no days');
  assert.match(js, /if\(globalThis\.B3Report\)\{state\.classId=wanted;return\}/);
  assert.ok(html.indexOf('class-days.js?v=') > 0 && html.indexOf('class-days.js?v=') < html.indexOf('"teacher.js?v='));
});
test('the page only reads, and is on Teacher Home', () => {
  const html = read('class-reports/index.html');
  assert.doesNotMatch(html, /\.(set|update|push|remove|transaction)\(/);
  assert.match(html, /data-guest="block"/);
  assert.match(read('shared/home-tool-registry.js'), /id:"class-reports"[^}]*href:"class-reports\/index\.html"/);
  assert.match(read('teacher-home.html'), /'class-reports'/);
  assert.match(read('shared/teacher-home-layout.js'), /id: 'class-reports', section: 'reports'/);
});
test('a tool does not repeat the filter bar with its own class, day or boy pickers', () => {
  for (const [t, s] of [['chidon', '.report-filters'], ['checklist', '#app>.bar'], ['chayus', '.toolbar'], ['mishnayos', '#viewSwitch'], ['posuk', '.wdi-modes']])
    assert.ok(open('?report=1&reportTool=' + t, { core: C, filters: () => filters() }).added[0].textContent.split('{display:none')[0].includes(s), t);
});
test('Word Bank: a teacher (not the owner) reads only his own classes, one by one', () => {
  const html = read('word-bank/teacher.html');
  assert.match(html, /if\(admin\)classes=\(await db\.ref\(base\)/);
  assert.match(html, /db\.ref\(base\+'\/'\+id\)/);
});
test('text typed in the search box is kept when another filter is clicked right away', () => {
  const html = read('class-reports/index.html');
  for (const h of ["$('fTime').onclick", "$('fStatus').onclick", "$('boyList').onchange", "$('boyAll').onclick", "$('tools').onclick"]) {
    const line = html.split(/\r?\n/).find(l => l.includes(h));
    assert.match(line, /readText\(\)/, h);
  }
});
test('the tool list styling never touches the site-wide class bar, which is a nav of its own', () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(read('class-reports/index.html'))[1].replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /(^|[\s{},])nav[\s{.,>]/);
});
test('Daily Checklist and Chayus Meter tell the report which days have something saved', () => {
  for (const p of ['daily-checklist/teacher.html', 'chayus-meter/teacher.html']) assert.match(read(p), /window\.B3ReportDays=/, p);
  assert.match(src, /C\.pickDay\(saved, x\.from, x\.to/);
});
test('Chumash Chidon: a pasuk learned last week stays in last week when it is graded or read again this week', () => {
  const ready = [], given = [], els = {};
  const f = filters({ from: '2026-12-13', to: '2026-12-19', problems: false });
  const w = { location: { search: '?report=1&reportTool=chidon' }, URLSearchParams, console, setInterval() {}, CSS: { escape: x => x },
    effComprehensionScore: a => (typeof a.score === 'number' ? a.score : null), effComprehensionVerdict: a => a.verdict || null,
    getSelectedStudentIds: () => null, renderByStudentView() {}, renderReportResults() {}, buildReportRows: (all, reviews) => { given.push({ all, reviews }); return []; },
    document: { documentElement: { classList: { add() {} } }, head: { appendChild() {} }, createElement: () => ({}), addEventListener: (_e, fn) => ready.push(fn), querySelector: s => (s === '#reportViewMode' ? null : els[s] || null) } };
  w.window = w; w.parent = { B3ClassReports: { core: C, filters: () => f, away() {}, day() {} } };
  vm.runInNewContext(src, w); ready.forEach(fn => fn());
  const wed = Date.parse('2026-12-16T15:00:00Z'), sun = Date.parse('2026-12-20T15:00:00Z');
  const all = { a: { V_44_1: { x: { timestamp: wed, score: 80 }, y: { timestamp: sun, reading: 95 } }, V_44_2: { z: { timestamp: sun, score: 90 } }, V_44_3: { q: { timestamp: wed, reading: 70 } }, V_44_4: { v: { timestamp: wed, verdict: 'correct' } } } };
  const plain = x => JSON.parse(JSON.stringify(x));
  w.buildReportRows(all, { a: { V_44_1: { gradedAt: sun } } });
  assert.deepEqual(plain(given[0]), { all: { a: { V_44_1: { x: { timestamp: wed, score: 80 } }, V_44_4: { v: { timestamp: wed, verdict: 'correct' } } } }, reviews: {} });
  f.from = '2026-12-20'; f.to = '2026-12-26'; w.buildReportRows(all, {});
  assert.deepEqual(plain(given[1].all), { a: { V_44_2: { z: { timestamp: sun, score: 90 } } } }, 'and it does not show up this week');
});
