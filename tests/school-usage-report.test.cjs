const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../school-usage-report/core.js');

const NOW = new Date('2026-12-02T12:00:00').getTime(); // a Wednesday
const day = n => NOW - n * 86400000;
let seq = 0;
const row = (sid, classId, tool, when, extra) => Object.assign({ id: tool + sid + when + (seq++), sid, student: sid, classId, className: classId, tool, when, what: '', result: '', status: '' }, extra);

test('periods: this week, last week and this month run Sunday to Saturday / whole month', () => {
  assert.deepEqual(C.periodRange('week', NOW), { from: '2026-11-29', to: '2026-12-05' });
  assert.deepEqual(C.periodRange('lastweek', NOW), { from: '2026-11-22', to: '2026-11-28' });
  assert.deepEqual(C.periodRange('month', NOW), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(C.periodRange('custom', NOW, { from: '2026-10-01', to: '2026-10-09' }), { from: '2026-10-01', to: '2026-10-09' });
});

test('grade comes from the grade field, then the class name', () => {
  assert.equal(C.gradeOf({ grade: '3' }), 'Grade 3');
  assert.equal(C.gradeOf({ name: '4th Grade Alef' }), 'Grade 4');
  assert.equal(C.gradeOf({ name: 'ET' }), 'Grade not set');
  /* Real class names: B + grade number first, and a later number never wins. */
  assert.equal(C.gradeOf({ name: 'B3 ET' }), 'Grade 3');
  assert.equal(C.gradeOf({ name: 'B5 ET Morning' }), 'Grade 5');
  assert.equal(C.gradeOf({ name: 'B8 ET2' }), 'Grade 8');
  assert.equal(C.gradeOf({ name: 'b10 WT' }), 'Grade 10');
  assert.equal(C.gradeOf({ name: 'B3 ET 2' }), 'Grade 3');
});

test('prepare: a posuk try with a Questions score also counts as Chidon; reading is the posuk score', () => {
  const rows = C.prepare([row('a', 'c1', 'posuk', 1, { scores: { read: 80, trans: 70, comp: 90 } }), row('a', 'c1', 'quiz', 2, { score: 75 }), row('a', 'c1', 'bogus', 3)]);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(r => r.tool === 'posuk').score, 80);
  assert.equal(rows.find(r => r.tool === 'chidon').score, 90);
});

const classes = [
  { id: 'c1', name: '3rd Grade A', schoolId: 's', schoolName: 'School S', teacherNames: ['Rabbi A'] },
  { id: 'c2', name: '3rd Grade B', schoolId: 's', schoolName: 'School S', teacherNames: ['Rabbi B'] }
];
const students = [
  { id: 'a', name: 'Aaron', classId: 'c1', className: '3rd Grade A' },
  { id: 'b', name: 'Baruch', classId: 'c1', className: '3rd Grade A' },
  { id: 'z', name: 'Zev', classId: 'c2', className: '3rd Grade B' }
];
const teachers = [{ id: 't1', name: 'Rabbi A', classIds: ['c1'] }, { id: 't2', name: 'Rabbi B', classIds: ['c2'] }];

test('usage: active vs total, tools used, no-activity classes and teachers; teacher-posted points do not make a boy active', () => {
  const rows = C.prepare([row('a', 'c1', 'quiz', day(1), { score: 80 }), row('a', 'c1', 'shorashim', day(1)), row('z', 'c2', 'daily', day(1))]);
  const u = C.usage({ rows, classes, students, teachers, range: C.periodRange('week', NOW) });
  const list = u.schools[0].grades[0].classes;
  const c1 = list.find(c => c.id === 'c1'), c2 = list.find(c => c.id === 'c2');
  assert.equal(u.schools[0].grades[0].grade, 'Grade 3');
  assert.deepEqual([c1.total, c1.active, c1.activities, c1.toolCount], [2, 1, 2, 2]);
  assert.equal(c2.active, 0);
  assert.equal(c2.noActivity, false, 'a teacher using Daily Points is still activity in the class');
  assert.equal(u.teachers.find(t => t.id === 't1').total, 2);
  assert.ok(u.most[0].count > 0);
  assert.ok(u.least.every(t => t.count === 0));
  const none = C.usage({ rows: [], classes, students, teachers, range: C.periodRange('week', NOW) });
  assert.equal(none.noActivityClasses.length, 2);
  assert.equal(none.noActivityTeachers.length, 2);
});

test('progress: a class with too little data is marked, not judged; an idle class flags nobody', () => {
  const rows = C.prepare([row('a', 'c1', 'quiz', day(1), { score: 20 })]);
  const p = C.progress({ rows, classes, students, range: C.periodRange('week', NOW), now: NOW });
  const c1 = p.classes.find(c => c.id === 'c1');
  assert.equal(c1.enough, false);
  assert.match(c1.reason, /Only 1 scored try/);
  assert.deepEqual(c1.students.find(s => s.id === 'a').flags, [], 'no Low scores flag without enough data');
  assert.deepEqual(c1.students.find(s => s.id === 'b').flags, ['No activity at all'], 'class is active so a boy with no activity is flagged');
  const c2 = p.classes.find(c => c.id === 'c2');
  assert.deepEqual(c2.students[0].flags, [], 'a class that does not use the site flags nobody');
});

test('progress: averages, trend, strengths, weak spots and falling-behind flags with enough data', () => {
  const r = [];
  for (let i = 0; i < 6; i++) r.push(row('a', 'c1', 'quiz', day(i % 3), { score: 95 }));
  for (let i = 0; i < 6; i++) r.push(row('b', 'c1', 'quiz', day(i % 3), { score: 30 }));
  for (let w = 1; w <= 3; w++) for (let i = 0; i < 3; i++) r.push(row('a', 'c1', 'quiz', day(7 * w + i), { score: 40 }));
  const p = C.progress({ rows: C.prepare(r), classes, students, range: C.periodRange('week', NOW), now: NOW });
  const c1 = p.classes.find(c => c.id === 'c1');
  assert.equal(c1.enough, true);
  assert.equal(c1.tools.quiz.avg, 63);
  assert.equal(c1.tools.quiz.trend, 'improving');
  const a = c1.students.find(s => s.id === 'a'), b = c1.students.find(s => s.id === 'b');
  assert.deepEqual(a.strengths, ['Weekly Quiz 95%']);
  assert.deepEqual(b.weak, ['Weekly Quiz 30%']);
  assert.deepEqual(b.flags, ['Low scores']);
  assert.equal(c1.students[0].id, 'b', 'flagged boys come first');
  assert.equal(p.grades.length, 1);
  assert.equal(p.grades[0].classes.length, 2, 'classes of one grade sit together');
});

test('a boy idle for 14+ days while his class is active is flagged', () => {
  const r = [row('a', 'c1', 'quiz', day(30), { score: 80 })];
  for (let i = 0; i < 9; i++) r.push(row('b', 'c1', 'quiz', day(i % 3), { score: 80 }));
  const p = C.progress({ rows: C.prepare(r), classes, students, range: C.periodRange('week', NOW), now: NOW });
  const a = p.classes.find(c => c.id === 'c1').students.find(s => s.id === 'a');
  assert.match(a.flags[0], /^No activity for \d+ days$/);
});

test('student detail lists tools used, activity count and last active ever', () => {
  const rows = C.prepare([row('a', 'c1', 'quiz', day(1), { score: 80 }), row('a', 'c1', 'shorashim', day(60))]);
  const d = C.studentDetail({ rows, students, range: C.periodRange('week', NOW) });
  const a = d.find(s => s.id === 'a');
  assert.equal(a.activities, 1);
  assert.deepEqual(a.toolNames, ['Weekly Quiz']);
  assert.equal(a.lastActive, day(1));
  assert.equal(d.find(s => s.id === 'b').lastActive, 0);
});

test('CSV: quotes, BOM, and spreadsheet formulas are neutralised', () => {
  const csv = C.toCsv(['A', 'B'], [['x,y', '=SUM(A1)'], ['say "hi"', '-5'], ['+cmd', 3]]);
  assert.ok(csv.startsWith('﻿A,B\r\n'));
  assert.match(csv, /"x,y",'=SUM\(A1\)/);
  assert.match(csv, /"say ""hi""",-5/);
  assert.match(csv, /'\+cmd,3/);
  const u = C.usage({ rows: [], classes, students, teachers, range: C.periodRange('week', NOW) });
  assert.match(C.usageCsv(u), /School S,Grade 3,3rd Grade A/);
  const p = C.progress({ rows: [], classes, students, range: C.periodRange('week', NOW), now: NOW });
  assert.match(C.progressCsv(p), /\(whole class\),No: /);
  assert.match(C.studentsCsv(C.studentDetail({ rows: [], students, range: C.periodRange('week', NOW) })), /Aaron,0,,Never/);
});
