'use strict';
// The Master Schedule 5787 times on the Class times page (master-schedule.js): the right times, saved only by the teacher.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const M = require('../master-schedule.js'), D = require('../class-day.js'), S = require('../class-schedule.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// The recess table of PR 1409 (docs/SCHOOL-SCHEDULE.md there): class -> [Monday to Thursday recess, Friday recess, has Sunday classes].
const B456_ET = ['10:30-10:45, 12:00-12:45, 13:45-14:00', '10:30-10:45', false];
const RECESS = {
  'b1-et': ['10:15-10:30', '10:15-10:30', false],
  'b1-wt': ['13:45-14:00', '12:30-12:45', false],
  'b2-et': ['10:15-10:25, 11:10-11:20, 12:00-12:45, 13:30-13:40', '10:15-10:25, 11:10-11:20', false],
  'b2-wt': ['14:35-14:45, 15:30-16:15, 17:00-17:10', '12:30-12:40, 13:20-13:30', false],
  'b3-et': ['10:15-10:25, 11:05-11:15, 12:00-12:45, 13:30-13:40, 14:25-14:35', '10:15-10:25, 11:05-11:15', false],
  'b3-wt': ['13:50-14:00, 14:45-14:55, 15:35-16:15, 17:00-17:10, 17:55-18:05', '12:30-12:40, 13:25-13:35', false],
  'b4-et-1': B456_ET,
  'b4-et-2': B456_ET,
  'b4-wt': ['14:00-14:15, 15:35-16:15, 17:15-17:30', '12:55-13:10', false],
  'b5-et': B456_ET,
  'b5-wt': ['14:00-14:15, 15:30-16:15, 17:15-17:30', '12:55-13:10', false],
  'b6-et-1': B456_ET,
  'b6-et-2': B456_ET,
  'b6-wt': ['14:00-14:15, 15:35-16:15, 17:15-17:30', '12:55-13:10', false],
  'b7-et-1': ['10:30-10:45, 12:00-12:50, 13:45-14:00', '10:30-10:45', true],
  'b7-et-2': ['10:30-10:45, 12:00-12:45, 13:45-14:00', '10:30-10:45', true],
  'b7-wt': ['14:10-14:25, 15:45-16:15, 17:15-17:30', '12:45-13:00', true],
  'b8-et-1': ['12:30-13:05', '', true],
  'b8-et-2': ['12:30-13:10', '', true],
  'b8-wt': ['15:50-16:15', '', true]
};
const gaps = list => list.slice(1).map((w, i) => list[i].end + '-' + w.start).join(', ');

test('all 20 classes: what is left between the class times is exactly the recess of the Master Schedule', () => {
  assert.deepEqual(Object.keys(M.CLASSES), Object.keys(RECESS));
  for (const [key, [weekday, friday, sunday]] of Object.entries(RECESS)) {
    const week = M.timesOf(key, 'all');
    for (const d of ['mon', 'tue', 'wed', 'thu']) assert.equal(gaps(week[d]), weekday, key + ' ' + d);
    assert.equal(gaps(week.fri), friday, key + ' fri');
    assert.equal(!!week.sun, sunday, key + ' sun');
    assert.ok(!week.sat, key + ' sat');
  }
});
test('a morning or an afternoon always fits the 3 times a day the database allows, and saves as it is', () => {
  for (const key of Object.keys(M.CLASSES)) for (const part of ['first', 'second']) {
    const days = M.timesOf(key, part);
    if (!Object.keys(days).length) continue;
    assert.ok(!S.problem({ days }, 3), key + ' ' + part);
    assert.deepEqual(S.toDraft(S.toRecord({ days }), 3).days, days, key + ' ' + part);
  }
  assert.deepEqual(M.partsOf('b3-et', 3).map(p => p.id), ['first', 'second']);
  assert.deepEqual(M.partsOf('b3-et', 6).map(p => p.id), ['first', 'second', 'all']);
  assert.deepEqual(M.partsOf('b1-et', 3).map(p => p.id), ['first', 'all'], 'no lunch: nothing after it');
});
test('a morning class and its afternoon class are never both in class', () => {
  for (const key of Object.keys(M.CLASSES)) {
    const a = M.timesOf(key, 'first'), b = M.timesOf(key, 'second');
    for (const d of Object.keys(b)) assert.ok(a[d][a[d].length - 1].end < b[d][0].start, key + ' ' + d);
  }
});
test('the class name picks the column and the part of the day; a name that does not say picks nothing', () => {
  const is = (name, key, part) => assert.deepEqual(M.suggest(name), key ? { key, part } : null, name);
  is('B4 ET 1 · Morning', 'b4-et-1', 'first');
  is('B8 ET 2 · Afternoon', 'b8-et-2', 'second');
  is('B6 WT · Afternoon', 'b6-wt', 'second');
  is('B4 ET 1+2 · Afternoon', 'b4-et-1', 'second');
  is('B3 WT', 'b3-wt', 'all');
  for (const name of ['B8 Combined · Afternoon', 'B4 ET · Morning', 'Testing', '']) is(name, null);
  assert.deepEqual(M.timesOf('b4-et-1', 'second'), M.timesOf('b4-et-2', 'second'), 'the combined B4 ET afternoon has one timetable');
});
test('B5 ET in the morning: closed in class, open at recess, in New York time', () => {
  const schedule = S.toRecord({ days: M.timesOf('b5-et', 'first') }, true);
  const open = t => D.isOpen({ classId: 'x', access: {}, schedule }, Date.parse('2026-12-14T' + t + ':00-05:00'));
  assert.deepEqual(['10:29', '10:30', '10:44', '10:45', '12:00'].map(open), [false, true, true, false, true]);
});
test('only the Class times page uses it: it never decides by itself whether a class is open', () => {
  assert.match(read('class-schedule.html'), /master-schedule\.js\?v=[^"]+"><\/script>\s*<script src="class-schedule-editor\.js/);
  for (const f of ['game-gate.js', 'student-lock.js', 'class-day.js', 'index.html', 'site-settings.js', 'multiplayer/center.js']) assert.doesNotMatch(read(f), /B3MasterSchedule/, f);
});
