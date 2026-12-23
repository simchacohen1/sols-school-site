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
