'use strict';
// Class Reports: what the shared filters mean in every tool (class-reports/core.js).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const C = require('../class-reports/core.js');
const TODAY = '2026-12-22', roster = { a: 'Moshe Lapine', b: 'Mendel Cohen', c: 'Levi Lapine' };   // a Tuesday; fictional boys
const st = x => Object.assign(C.clean(null), x);

test('every tool the owner asked for is listed, once, on a page that exists', () => {
  const ids = C.TOOLS.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['posuk', 'homework', 'rashi', 'shorashim', 'chazara', 'quiz', 'chidon', 'points', 'attendance']) assert.ok(ids.includes(id) && !C.tool(id).more, id);
  for (const t of C.TOOLS) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', t.page.split('?')[0])), t.page);
    assert.ok(t.times.length && t.times.every(x => C.TIMES.some(y => y[0] === x)), t.id + ' times');
    if (t.times.length < C.TIMES.length) assert.ok(t.noTime, t.id + ' says why a time is not offered');
    if (!t.problems) assert.ok(t.noProblems, t.id + ' says why "only problems" is not offered');
    if (t.fallback) assert.ok(t.times.includes(t.fallback));
  }
});
test('only the tools the class has', () => {
  assert.deepEqual(C.toolsFor({ toolGrants: { 'rashi-letters': true, homework: false } }).map(t => t.id), ['rashi', 'wordbank']);
});
test('days: today, this week (Sunday to Saturday), last week, own dates in any order', () => {
  assert.deepEqual(C.range('today', TODAY), { from: TODAY, to: TODAY });
  assert.deepEqual(C.range('week', TODAY), { from: '2026-12-20', to: '2026-12-26' });
  assert.deepEqual(C.range('lastweek', TODAY), { from: '2026-12-13', to: '2026-12-19' });
  assert.deepEqual(C.range('week', '2026-12-20'), { from: '2026-12-20', to: '2026-12-26' });
  assert.deepEqual(C.range('custom', TODAY, '2026-12-10', '2026-12-01'), { from: '2026-12-01', to: '2026-12-10' });
  assert.deepEqual(C.range('any', TODAY), { from: '', to: '' });
});
test('a day starts at midnight in New York, winter, summer and on both clock changes', () => {
  assert.equal(C.startMs('2026-12-22'), Date.parse('2026-12-22T05:00:00Z'));
  assert.equal(C.startMs('2026-07-01'), Date.parse('2026-07-01T04:00:00Z'));
  assert.equal(C.startMs('2026-11-01'), Date.parse('2026-11-01T04:00:00Z'));
  assert.equal(C.startMs('2026-11-02'), Date.parse('2026-11-02T05:00:00Z'));
  assert.equal(C.startMs('2027-03-15'), Date.parse('2027-03-15T04:00:00Z'));
});
test('search: a pasuk in numbers or Hebrew letters, or part of a boy\'s name', () => {
  assert.deepEqual(C.pasukRef('41:3'), { perek: 41, pasuk: 3 });
  assert.deepEqual(C.pasukRef('מא:ג'), { perek: 41, pasuk: 3 });
  assert.deepEqual(C.pasukRef('perek 41'), { perek: 41, pasuk: 0 });
  assert.equal(C.pasukRef('Moshe'), null);
  assert.deepEqual(C.matchBoys('mo la', roster), ['a']);
  assert.deepEqual(C.matchBoys('lapine', roster), ['a', 'c']);
});
test('the search box finds a boy, a pasuk or an assignment, by tool', () => {
  assert.deepEqual(C.resolve(st({ text: 'lapine' }), 'posuk', 'k', roster, TODAY).boys, ['a', 'c']);
  let f = C.resolve(st({ text: '41:3' }), 'posuk', 'k', roster, TODAY); assert.equal(f.item, '41:3'); assert.equal(f.boys, null);
  f = C.resolve(st({ text: 'Workbook' }), 'homework', 'k', roster, TODAY); assert.equal(f.item, 'Workbook'); assert.equal(f.boys, null);
  f = C.resolve(st({ text: 'Zzz' }), 'rashi', 'k', roster, TODAY); assert.deepEqual(f.boys, []); assert.match(f.hint, /No boy is named/);
});
test('boys are picked per class and work together with the search', () => {
  const s = st({ boys: { k: ['a', 'b', 'gone'], other: ['c'] } });
  assert.deepEqual(C.resolve(s, 'rashi', 'k', roster, TODAY).boys, ['a', 'b']);
  assert.equal(C.resolve(s, 'rashi', 'third', roster, TODAY).boys, null);
  assert.deepEqual(C.resolve(Object.assign(s, { text: 'lapine' }), 'rashi', 'k', roster, TODAY).boys, ['a']);
});
test('a filter a tool cannot use is skipped there, said so, and still set for the next tool', () => {
  const s = st({ time: 'lastweek', problems: true }), before = JSON.stringify(s);
  const g = C.resolve(s, 'gematria', 'k', roster, TODAY);
  assert.equal(g.time, 'any'); assert.equal(g.from, ''); assert.equal(g.problems, true);
  assert.match(C.describe(g, s).skipped, /running totals/);
  assert.equal(C.resolve(s, 'halacha', 'k', roster, TODAY).problems, false);
  assert.equal(C.resolve(s, 'chazara', 'k', roster, TODAY).time, 'week');
  assert.equal(JSON.stringify(s), before);
  const p = C.resolve(s, 'posuk', 'k', roster, TODAY);
  assert.deepEqual([p.from, p.to], ['2026-12-13', '2026-12-19']); assert.equal(C.describe(p, s).skipped, '');
});
test('one-day tools get the whole chosen time, never a day still to come', () => {
  let f = C.resolve(st({ time: 'week' }), 'checklist', 'k', roster, TODAY); assert.deepEqual([f.from, f.to], ['2026-12-20', TODAY]);
  f = C.resolve(st({ time: 'lastweek' }), 'chayus', 'k', roster, TODAY); assert.deepEqual([f.from, f.to], ['2026-12-13', '2026-12-19']);
  f = C.resolve(st({ time: 'today' }), 'chayus', 'k', roster, TODAY); assert.deepEqual([f.from, f.to], [TODAY, TODAY]);
});
test('one-day tools open the newest day with something saved, not an empty Saturday', () => {
  const saved = { '2026-12-14': ['a', 'b'], '2026-12-18': ['b'], '2026-12-19': [], '2026-12-21': ['a'] }, all = () => true;
  assert.equal(C.pickDay(saved, '2026-12-13', '2026-12-19', all), '2026-12-18');
  assert.equal(C.pickDay(saved, '2026-12-13', '2026-12-19', id => id === 'a'), '2026-12-14', 'the chosen boy');
  assert.equal(C.pickDay(saved, '2026-12-13', '2026-12-19', id => id === 'c'), '2026-12-18', 'he has nothing: the class day');
  assert.equal(C.pickDay({}, '2026-12-13', '2026-12-19', all), '2026-12-19');
  assert.deepEqual(C.daysToShow(saved, '2026-12-20', TODAY), ['2026-12-20', '2026-12-21', TODAY]);
  assert.deepEqual(C.daysToShow(saved, '2026-12-01', TODAY), ['2026-12-14', '2026-12-18', '2026-12-21', TODAY]);
  const s = st({ time: 'lastweek' }), f = C.resolve(s, 'checklist', 'k', roster, TODAY);
  assert.match(C.describe(Object.assign(f, { day: '2026-12-18' }), s).text, /Fri, Dec 18/);
  assert.match(C.describe(Object.assign(f, { day: '2026-12-22' }), s).text, /Sat, Dec 19/, 'a day of the filters before is not shown');
});
test('damaged saved filters never break the page', () => {
  const s = C.clean({ tool: 'nope', time: 'x', from: 'bad', boys: { k: 'no', j: ['a', 4] }, problems: 'yes' });
  assert.deepEqual(s, { tool: '', time: 'week', from: '', to: '', problems: false, text: '', boys: { j: ['a'] } });
});
test('the tool page opens on the class, marked as a report', () => {
  assert.equal(C.pageUrl('homework', 'TEST-1'), '../assignment-center/teacher.html?view=assignments&class=TEST-1&report=1&reportTool=homework');
  assert.equal(C.pageUrl('chazara', 'k'), '../chazara-cycle/teacher.html?class=k&report=1&reportTool=chazara');
});
