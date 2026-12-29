'use strict';
// Class Reports, Daily points and Attendance: B3 ET said "Nothing was saved" while the days were saved (22 Dec 2026).
// B3 ET and B3 WT each have TWO Student Rewards classes: an older one with all the days, and "b3_et" with none. Fictional boys only.
const test = require('node:test'), assert = require('node:assert/strict');
const D = require('../student-rewards/class-days.js');
const OLD = 'class-1111', NEW = 'b3_et';
const boy = (id, name) => ({ id, name, b3StudentId: 's_' + id, active: true });
const root = () => ({
  classes: { [NEW]: { id: NEW, name: 'B3 ET', active: true, b3ClassId: 'et' }, [OLD]: { id: OLD, name: 'B3 ET', active: true, b3ClassId: 'et' },
    b3_wt: { id: 'b3_wt', name: 'B3 WT', active: true, b3ClassId: 'wt' }, gone: { id: 'gone', active: false, b3ClassId: 'et' } },
  students: { avi: boy('avi', 'Fictional Avi'), ben: boy('ben', 'Fictional Ben'), dov: boy('dov', 'Fictional Dov'), left: boy('left', 'Fictional Left'), wes: boy('wes', 'Fictional Wes') },
  enrollments: { [NEW]: { avi: true, ben: true, dov: true }, [OLD]: { avi: true, ben: true, left: true }, b3_wt: { wes: true } },
  dailyAttendance: { avi: { [OLD]: { '2026-12-14': { status: 'present' }, '2026-12-21': { status: 'absent' } }, b3_wt: { '2026-12-15': { status: 'absent' } } }, ben: { [OLD]: { '2026-12-14': { status: 'absent' } } } },
  dailyAwards: { avi: { [OLD]: { '2026-12-14': { points: 8, savedAt: '2026-12-14T15:00:00Z' } } }, ben: { [OLD]: { '2026-12-14': { points: 0 } } }, wes: { b3_wt: { '2026-12-14': { points: 5 } } } }
});
const lastWeek = d => d >= '2026-12-13' && d <= '2026-12-19', onList = s => s.id !== 'left';
const of = (r, id) => r.rows.find(x => x.s.id === id);

test('the days saved in the older class are found, although the newer class has none', () => {
  const r = D.read(root(), 'et', lastWeek, onList);
  assert.deepEqual(r.ids.sort(), [NEW, OLD]);
  assert.deepEqual(of(r, 'avi').days, { '2026-12-14': { status: 'present', points: 8 } });
  assert.deepEqual(of(r, 'ben').days, { '2026-12-14': { status: 'absent', points: 0 } });
});
test('every boy of the class once, A to Z; one who left only when he has days in these dates', () => {
  assert.deepEqual(D.read(root(), 'et', lastWeek, onList).rows.map(x => x.s.id), ['avi', 'ben', 'dov']);
  const d = root(); d.dailyAwards.left = { [OLD]: { '2026-12-16': { points: 3 } } };
  assert.ok(of(D.read(d, 'et', lastWeek, onList), 'left'));
});
test('another class is never mixed in', () => {
  const r = D.read(root(), 'et', () => true, onList);
  assert.equal(of(r, 'wes'), undefined);
  assert.equal(of(r, 'avi').days['2026-12-15'], undefined, 'his day in B3 WT');
  assert.deepEqual(D.read(root(), 'b5', () => true, onList), { ids: [], rows: [] });
  assert.deepEqual(D.read(root(), '', () => true, onList), { ids: [], rows: [] });
});
test('a day saved in both classes: absent wins, and the points saved last count', () => {
  const d = root();
  d.dailyAttendance.avi[NEW] = { '2026-12-14': { status: 'absent' } };
  d.dailyAwards.avi[NEW] = { '2026-12-14': { points: 6, savedAt: '2026-12-14T18:00:00Z' } };
  assert.deepEqual(of(D.read(d, 'et', lastWeek, onList), 'avi').days['2026-12-14'], { status: 'absent', points: 6 });
});
test('a teacher whose load lists only "b3_et" still sees the days; other classes stay out', () => {
  const d = root(); d.classes = { [NEW]: d.classes[NEW] }; d.enrollments = { [NEW]: d.enrollments[NEW] };
  d.dailyAwards.avi.b3_b5_et_afternoon = { '2026-12-16': { points: 9 } };
  const r = D.read(d, 'et', lastWeek, onList);
  assert.deepEqual(of(r, 'avi').days, { '2026-12-14': { status: 'present', points: 8 } });
  d.classes = { b3_b5: { id: 'b3_b5', active: true, b3ClassId: 'b5' } }; d.enrollments = { b3_b5: { avi: true } };
  assert.deepEqual(of(D.read(d, 'b5', lastWeek, onList), 'avi').days, {}, 'only B3 ET and B3 WT have an older class');
});

/* ---- Only what was saved: points are not attendance (28 Dec 2026) ---- */
const X = 'b3_x', DAY = '2026-12-14';
const one = (att, aw, more) => ({ classes: { [X]: { id: X, active: true, b3ClassId: 'x' } }, enrollments: { [X]: { avi: true } }, students: { avi: boy('avi', 'Fictional Avi') },
  dailyAttendance: { avi: { [X]: att === undefined ? {} : { [DAY]: att } } }, dailyAwards: { avi: { [X]: aw === undefined ? {} : { [DAY]: aw } } }, ...more });
const gridDay = d => D.read(d, 'x', () => true).rows[0].days[DAY] || {};
const CASES = [
  ['points only', undefined, { points: 3 }, '', 3],
  ['present', { status: 'present' }, { points: 3 }, 'present', 3],
  ['absent', { status: 'absent' }, { points: 0 }, 'absent', 0],
  ['zero points saved', { status: 'present' }, { points: 0 }, 'present', 0],
  ['attendance only: no points recorded', { status: 'present' }, undefined, 'present', undefined],
  ['an attendance row with no status', { savedAt: 'x' }, { points: 3 }, '', 3],
  ['a points row with no points', { status: 'absent' }, { savedAt: 'x' }, 'absent', undefined]
];
for (const [name, att, aw, status, points] of CASES) test('as saved, in the grid and in the history: ' + name, () => {
  const d = one(att, aw), before = JSON.stringify(d), g = gridDay(d), h = D.savedDays(d, 'avi', X);
  assert.equal(g.status || '', status); assert.equal(g.points, points);
  assert.deepEqual(h, [{ date: DAY, status, points }], 'the history and the CSV say the same as the grid');
  assert.equal(JSON.stringify(d), before, 'nothing saved is changed');
});
test('the words: not recorded is never present, absent or 0', () => {
  assert.deepEqual([D.statusText(''), D.statusText('present'), D.statusText('absent')], ['not recorded', 'present', 'absent']);
  assert.deepEqual([D.pointsText(undefined, ' ★'), D.pointsText(0, ' ★'), D.pointsText(3)], ['not recorded', '0 ★', '3']);
});
test('two linked classes: absent wins over present, present over not recorded, whatever the order', () => {
  const both = (a, b) => { const d = root(); d.dailyAttendance.avi = { [OLD]: { [DAY]: a }, [NEW]: { [DAY]: b } }; return of(D.read(d, 'et', lastWeek, onList), 'avi').days[DAY].status; };
  const P = { status: 'present' }, A = { status: 'absent' }, U = { savedAt: 'x' };
  assert.deepEqual([both(P, A), both(A, P), both(U, A), both(A, U), both(U, P), both(P, U)], ['absent', 'absent', 'absent', 'absent', 'present', 'present']);
  assert.equal(both(U, U), undefined);
});
/* The grid, drawn by the page's own code. saved = { boy: { day: [status, points] } }; undefined = that part was not saved. */
const js = require('node:fs').readFileSync(require('node:path').join(__dirname, '../student-rewards/teacher.js'), 'utf8');
const src = js.slice(js.indexOf('function reportGrid(){'), js.indexOf('if(window.B3Report)window.B3Report.onChange'));
function draw(tool, saved, problems) {
  const root = { classes: { [X]: { id: X, active: true, b3ClassId: 'x' } }, enrollments: { [X]: {} }, students: {}, dailyAttendance: {}, dailyAwards: {} };
  for (const [name, days] of Object.entries(saved)) {
    root.enrollments[X][name] = true; root.students[name] = boy(name, name); root.dailyAttendance[name] = { [X]: {} }; root.dailyAwards[name] = { [X]: {} };
    for (const [day, [status, points]] of Object.entries(days)) {
      if (status !== undefined) root.dailyAttendance[name][X][day] = { status };
      if (points !== undefined) root.dailyAwards[name][X][day] = { points };
    }
  }
  const before = JSON.stringify(root);
  const R = { tool, filters: () => ({ classId: 'x', roster: {}, problems: !!problems }), inDay: () => true, inClass: () => true, sameName: () => true, keep: () => true, shortDay: d => d, text: () => '', emptyText: () => 'No problems here' };
  const html = new Function('window', 'state', 'esc', src + ';return reportGrid()')({ B3Report: R, B3RewardsClassDays: D }, { root }, String);
  assert.equal(JSON.stringify(root), before, 'nothing saved is changed');
  const words = h => h.replace(/<small[^>]*> · /g, ' | ').replace(/<[^>]*>/g, '');
  const rows = Object.fromEntries([...html.matchAll(/<tr><th scope="row">(.*?)<\/th>(.*?)<\/tr>/g)].map(m => [m[1], [...m[2].matchAll(/<td([^>]*)>(.*?)<\/td>/g)].map(c => words(c[2]) + (/rg-bad/.test(c[1]) ? ' !' : ''))]));
  return { html, rows, note: (html.match(/<caption[^>]*>(.*?)<\/caption>/) || [])[1] || '' };
}
const D1 = '2026-12-14', D2 = '2026-12-15';
test('points grid: every saved number is shown as saved, also a minus, and the total agrees', () => {
  const g = draw('points', { minus: { [D1]: ['present', -3] }, zero: { [D1]: ['present', 0] }, plus: { [D1]: [undefined, 3] } });
  assert.deepEqual(g.rows, { minus: ['-3 ★', '-3 ★ !'], zero: ['0 ★', '0 !'], plus: ['3 ★', '3 ★'] });
  assert.equal(g.note, '', 'every day was recorded');
});
test('points grid: absent is shown beside the saved points, never instead of them', () => {
  const g = draw('points', { a: { [D1]: ['absent', 0] }, b: { [D1]: ['absent', 4] }, c: { [D1]: ['absent', -2] }, d: { [D1]: ['absent', undefined] } });
  assert.deepEqual(g.rows, { a: ['0 ★', 'Absent · 0 !'], b: ['4 ★', 'Absent · 4 ★ !'], c: ['-2 ★', 'Absent · -2 ★ !'], d: ['— | 1 day not recorded', 'Absent · — !'] });
});
test('a day that was not saved is a dash and is counted apart: totals say how much is missing', () => {
  const saved = { some: { [D1]: ['present', 5] }, all: { [D1]: ['present', 5], [D2]: ['present', -1] }, none: {} };
  const p = draw('points', saved), a = draw('attendance', saved);
  assert.deepEqual(p.rows.some, ['5 ★ | 1 day not recorded', '—', '5 ★']);
  assert.deepEqual(p.rows.all, ['4 ★', '-1 ★ !', '5 ★']);
  assert.deepEqual(p.rows.none, ['— | 2 days not recorded', '—', '—']);
  assert.deepEqual(a.rows.some, ['0 | 1 day not recorded', '—', '✓']);
  assert.deepEqual(a.rows.all, ['0', '✓', '✓']);
  assert.deepEqual(a.rows.none, ['— | 2 days not recorded', '—', '—']);
  for (const g of [p, a]) assert.match(g.note, /nothing was saved for that day: no school, or not filled in/, 'the report cannot tell which');
});
test('attendance grid: points are not attendance', () => {
  const g = draw('attendance', { a: { [D1]: [undefined, 3] }, b: { [D1]: ['present', undefined] }, c: { [D1]: ['absent', 0] } });
  assert.deepEqual(g.rows, { a: ['— | 1 day not recorded', '—'], b: ['0', '✓'], c: ['1', 'Absent !'] });
});
test('only problems: a saved absence or saved points of 0 or less; days not recorded are not a problem, and are said apart', () => {
  const saved = { good: { [D1]: ['present', 5], [D2]: ['present', 5] }, gap: { [D1]: ['present', 5] }, none: {}, zero: { [D1]: ['present', 0], [D2]: ['present', 5] }, minus: { [D1]: ['present', -3], [D2]: ['present', 5] }, away: { [D1]: ['absent', 5], [D2]: ['present', 5] } };
  const p = draw('points', saved, true), a = draw('attendance', saved, true);
  assert.deepEqual(Object.keys(p.rows).sort(), ['away', 'minus', 'zero']);
  assert.deepEqual(Object.keys(a.rows), ['away']);
  for (const g of [p, a]) assert.match(g.note, /Not listed: 2 boys have no recorded problem, but some days not recorded/);
  assert.match(draw('points', { good: saved.good, gap: saved.gap }, true).html, /No problems were recorded, but 1 boy has days with nothing recorded, so this is not certain/);
  assert.match(draw('points', { good: saved.good }, true).html, /No problems here/);
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '../class-reports/core.js'), 'utf8'), /id: 'points'.*problems: 'absent, or 0 points or less saved'/, 'the line above the grid says the same rule');
});
test('the history and the CSV keep a minus as saved', () => {
  assert.deepEqual(D.savedDays(one({ status: 'present' }, { points: -3 }), 'avi', X), [{ date: DAY, status: 'present', points: -3 }]);
  assert.equal(D.pointsText(-3, ' ★'), '-3 ★');
});
