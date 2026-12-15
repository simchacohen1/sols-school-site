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
  assert.deepEqual(a.strengths, ['Quiz Center 95%']);
  assert.deepEqual(b.weak, ['Quiz Center 30%']);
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
  assert.deepEqual(a.toolNames, ['Quiz Center']);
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

/* ---- usage log (b3UsageLog): Class Pointer lessons, Class Activities opens, games ---- */
const ev = (tool, by, at, game) => ({ tool, by, at, game });
test('usageLogRows: lessons, Class Activities opens and games become rows; games only for boys of the class', () => {
  const rows = C.usageLogRows({ classId: 'c1', className: '3rd Grade A', studentIds: ['a', 'b'], events: {
    k1: ev('class-pointer', 't1', day(1)), k2: ev('class-activities', 't1', day(1)), k3: ev('class-activities', 'a', day(2)),
    k4: ev('game', 'a', day(2), 'game-show'), k5: ev('game', 'stranger', day(2), 'gematria'), k6: ev('bogus', 'a', day(1)), k7: ev('game', 'b', 0)
  } });
  const by = t => rows.filter(r => r.tool === t);
  assert.equal(by('pointer').length, 1); assert.equal(by('activities').length, 2); assert.equal(by('games').length, 1);
  assert.equal(by('games')[0].sid, 'a'); assert.equal(by('activities')[0].sid, '', 'class-level: no boy and no teacher id');
  assert.equal(rows.every(r => r.classId === 'c1'), true);
  assert.equal(C.usageLogRows({ classId: 'c1', className: 'x', studentIds: [], events: null }).length, 0);
});
test('usageLogRows: a lesson still saved as a Class Pointer session is not counted twice once the log has lessons', () => {
  const session = (at) => ({ id: 'pointer:c1:' + at, sid: '', classId: 'c1', tool: 'pointer', when: at });
  const events = { k1: ev('class-pointer', 't1', day(1)) };
  const rows = C.usageLogRows({ classId: 'c1', className: 'x', studentIds: [], events, sessionRows: [session(day(10)), session(day(1))] });
  assert.deepEqual(rows.filter(r => r.tool === 'pointer').map(r => r.when).sort(), [day(10), day(1)].sort(), 'older saved lesson kept, the logged one not doubled');
  const noLog = C.usageLogRows({ classId: 'c1', className: 'x', studentIds: [], events: null, sessionRows: [session(day(1))] });
  assert.equal(noLog.length, 1, 'with no log yet the saved lessons still count');
});
test('usage tab counts the three tools per class and per teacher; games make a boy active, opens do not; CSV has the columns', () => {
  const logRows = C.usageLogRows({ classId: 'c1', className: '3rd Grade A', studentIds: ['a', 'b'], events: {
    k1: ev('class-pointer', 't1', day(1)), k2: ev('class-activities', 't1', day(1)), k3: ev('class-activities', 'b', day(1)), k4: ev('game', 'a', day(1), 'game-show') } });
  const rows = C.prepare(logRows);
  const u = C.usage({ rows, classes, students, teachers, range: { from: '2026-11-29', to: '2026-12-05' } });
  const c1 = u.schools[0].grades[0].classes.find(c => c.id === 'c1');
  assert.equal(c1.tools.pointer, 1); assert.equal(c1.tools.activities, 2); assert.equal(c1.tools.games, 1);
  assert.equal(c1.active, 1, 'only the boy who played a game is active'); assert.equal(c1.activities, 1);
  assert.equal(u.teachers.find(t => t.id === 't1').tools.activities, 2);
  assert.equal(u.toolTotals.find(t => t.id === 'games').count, 1);
  const csv = C.usageCsv(u);
  assert.match(csv, /Class Activities opens/); assert.match(csv, /Games played/);
  const detail = C.studentDetail({ rows, students, range: { from: '2026-11-29', to: '2026-12-05' } });
  assert.equal(detail.find(s => s.id === 'a').tools.games, 1);
  assert.equal(detail.find(s => s.id === 'b').activities, 0, 'a Class Activities open is not a boy activity');
});

/* ---- Today period, hidden test classes, Class Pointer lesson details, per-game breakdown ---- */
test('periods: Today is just the one day', () => {
  assert.deepEqual(C.periodRange('today', NOW), { from: '2026-12-02', to: '2026-12-02' });
});
test('test classes and teachers are recognised (Testing, TEST-ALEF, YGoodman) but real names like Contest are not', () => {
  ['Testing', 'TEST-ALEF', 'Principal Test Class', 'YGoodman', 'ygoodman class'].forEach(n => assert.ok(C.isTestClass({ name: n }), n));
  assert.ok(C.isTestClass({ id: 'TEST-BEIS', name: 'B3 ET' }));
  ['B3 ET', 'B5 ET Morning', 'Contest Winners', 'Attestation'].forEach(n => assert.ok(!C.isTestClass({ name: n }), n));
  assert.ok(C.isTestTeacher({ name: 'Y Goodman', id: 'ygoodman' }) && C.isTestTeacher({ name: 'Test Teacher' }) && !C.isTestTeacher({ name: 'Rabbi Cohen' }));
});
test('the report page filters test classes and teachers on load, and offers Today and the Class Pointer tab', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.match(html, /data-p="today"/);
  assert.match(html, /data-t="pointer"/);
  assert.match(html, /filter\(t=>SHOW_TEST\|\|!U\.isTestTeacher\(t\)\)/, "test teachers hidden unless the staging-only switch is on");
  assert.match(html, /\(SHOW_TEST\|\|!U\.isTestClass\(\{id,name:all\[id\]\.name\}\)\)/, "test classes hidden unless the staging-only switch is on");
});
const T0 = new Date('2026-12-02T10:00:00').getTime();
test('a lesson end record gives the lesson its length, boys joined and features; a lesson without one shows no detail', () => {
  const rows = C.usageLogRows({ classId: 'c1', className: 'B3 ET', studentIds: [], events: {
    a: { tool: 'class-pointer', by: 'tUid', at: T0, s: 'L1' },
    b: { tool: 'class-pointer-end', by: 'tUid', at: T0 + 41 * 60000, s: 'L1', st: T0, n: 17, f: 'wb,po,lk,bogus' },
    c: { tool: 'class-pointer', by: 'tUid', at: T0 + 3600000, s: 'L2' } } });
  const list = C.lessonList({ rows: C.prepare(rows), classes: [{ id: 'c1', name: 'B3 ET', teacherNames: ['Rabbi Cohen'] }], range: { from: '2026-12-02', to: '2026-12-02' } });
  assert.equal(list.length, 2, 'the end record is not a second lesson');
  const l2 = list[0], l1 = list[1];
  assert.deepEqual([l1.teacher, l1.className, l1.minutes, l1.joined, l1.detailed], ['Rabbi Cohen', 'B3 ET', 41, 17, true]);
  assert.deepEqual(l1.features, ['Whiteboard', 'Poll', 'Lock'], 'unknown feature codes are dropped');
  assert.deepEqual([l2.minutes, l2.joined, l2.features, l2.detailed], [null, null, null, false]);
  assert.equal(C.usage({ rows: C.prepare(rows), classes: [{ id: 'c1', name: 'B3 ET', schoolId: 's' }], students: [], teachers: [], range: { from: '2026-12-02', to: '2026-12-02' } }).toolTotals.find(t => t.id === 'pointer').count, 2);
});
test('a lesson whose start record is missing but whose end record exists still counts, using the saved start time', () => {
  const rows = C.usageLogRows({ classId: 'c1', className: 'x', studentIds: [], events: { b: { tool: 'class-pointer-end', by: 't', at: T0 + 30 * 60000, s: 'L9', st: T0, n: 5, f: '' } } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].when, T0);
  assert.equal(rows[0].lesson.minutes, 30);
  assert.deepEqual(rows[0].lesson.features, []);
});
test('game breakdown: each game, how many times, how many boys and which classes; only boys of the class; period respected', () => {
  const mk = (cid, cname, ids, ev) => C.usageLogRows({ classId: cid, className: cname, studentIds: ids, events: ev });
  const rows = C.prepare([].concat(
    mk('c1', 'B3 ET', ['a', 'b'], { 1: { tool: 'game', by: 'a', at: T0, game: 'gematria' }, 2: { tool: 'game', by: 'b', at: T0 + 1, game: 'gematria' }, 3: { tool: 'game', by: 'a', at: T0 + 2, game: 'game-show' }, 4: { tool: 'game', by: 'zzz', at: T0 + 3, game: 'gematria' } }),
    mk('c2', 'B4 WT', ['c'], { 1: { tool: 'game', by: 'c', at: T0, game: 'gematria' }, 2: { tool: 'game', by: 'c', at: T0 - 9 * 86400000, game: 'gematria' } })));
  const g = C.gameBreakdown({ rows, range: { from: '2026-12-02', to: '2026-12-02' } });
  assert.deepEqual(g.map(x => [x.label, x.plays, x.boys]), [['Gematria', 3, 3], ['Game Show', 1, 1]]);
  assert.deepEqual(g[0].classes, [{ name: 'B3 ET', count: 2 }, { name: 'B4 WT', count: 1 }]);
});
test('lessons and games CSV has the requested columns', () => {
  const csv = C.lessonsCsv([{ teacher: 'Rabbi Cohen', className: 'B3 ET', when: T0, minutes: 41, joined: 17, features: ['Poll'] }], [{ label: 'Gematria', plays: 3, boys: 2, classes: [{ name: 'B3 ET', count: 3 }] }]);
  assert.match(csv, /Teacher,Class,Date,Start time,Length \(minutes\),Boys joined,Whiteboard,Slides,Student Screens,Spotlight,Poll,Groups,Lock/);
  assert.match(csv, /Rabbi Cohen,B3 ET,2026-12-02,10:00,41,17,,,,,Yes,,/);
  assert.match(csv, /Gematria,3,2,B3 ET \(3\)/);
});

/* ---------- Redesigned Usage tab (cards, top numbers, tool ranking, class side panel) ---------- */
test('class card colour, by the boys only: green = half or more boys active, yellow = some boys, red = no boys', () => {
  assert.equal(C.classStatus({ total: 16, active: 8, noActivity: false }), 'green');
  assert.equal(C.classStatus({ total: 16, active: 7, noActivity: false }), 'yellow');
  assert.equal(C.classStatus({ total: 16, active: 1, noActivity: false }), 'yellow');
  assert.equal(C.classStatus({ total: 16, active: 0, noActivity: false, teacherUsed: true }), 'red', 'only the teacher used something: still red (the teacher mark shows it apart)');
  assert.equal(C.classStatus({ total: 16, active: 0, noActivity: true }), 'red');
  assert.equal(C.classStatus({ total: 0, active: 0, noActivity: false }), 'red');
});
test('teacher mark: a class with 0 boys but an active teacher is red, and only that teacher is marked', () => {
  const cls = [Object.assign({}, classes[0], { teacherIds: ['uidA'] }), Object.assign({}, classes[1], { teacherIds: ['uidB'] })];
  const ts = [{ id: 't1', name: 'Rabbi A', uid: 'uidA', classIds: ['c1'] }, { id: 't2', name: 'Rabbi B', uid: 'uidB', classIds: ['c2'] }];
  const log = C.usageLogRows({ classId: 'c2', className: '3rd Grade B', studentIds: ['z'], events: { 1: { tool: 'class-pointer', by: 'uidB', at: day(1) }, 2: { tool: 'class-activities', by: 'z', at: day(1) } } });
  assert.equal(log.find(r => r.tool === 'activities').byTeacher, false, 'a boy opening Class Activities is not the teacher');
  assert.equal(log.find(r => r.tool === 'activities').teacherUid, undefined);
  assert.equal(log.find(r => r.tool === 'pointer').teacherUid, 'uidB');
  const rows = C.prepare(log.concat([row('a', 'c1', 'quiz', day(1), { score: 80 })]));
  const u = C.usage({ rows, classes: cls, students, teachers: ts, range: C.periodRange('week', NOW) });
  const list = C.allUsageClasses(u), c1 = list.find(c => c.id === 'c1'), c2 = list.find(c => c.id === 'c2');
  assert.equal(c2.active, 0);
  assert.equal(c2.teacherUsed, true);
  assert.deepEqual(c2.teachersUsed, [{ id: 't2', name: 'Rabbi B', count: 1 }]);
  assert.equal(C.classStatus(c2), 'red');
  assert.equal(c1.teacherUsed, false, 'a boy\'s quiz is not teacher activity');
  assert.equal(C.classStatus(c1), 'green');
  const s = C.usageSummary(u);
  assert.deepEqual([s.teachersActive, s.teachersTotal, s.classesActive, s.attention], [1, 2, 1, 1]);
  assert.equal(C.isTeacherRow({ tool: 'daily' }), true);
  assert.equal(C.isTeacherRow({ tool: 'games' }), false);
});
test('teachers are counted one by one: two teachers share a class, only the one whose sign-in id did it counts', () => {
  const cls = [{ id: 'c1', name: 'B3 ET', teacherIds: ['uidA', 'uidB'] }];
  const ts = [{ id: 'inviteA', name: 'Rabbi A', uid: 'uidA', email: 'a@x.org', classIds: ['c1'] }, { id: 'inviteB', name: 'Rabbi B', uid: 'uidB', email: 'b@x.org', classIds: ['c1'] }];
  const st = [{ id: 'a', classId: 'c1' }];
  const run = rows => { const u = C.usage({ rows: C.prepare(rows), classes: cls, students: st, teachers: ts, range: C.periodRange('week', NOW) }); return { u, c: C.allUsageClasses(u)[0], t: id => u.teachers.find(x => x.id === id) }; };
  /* A lesson by A (sign-in id) and Daily Points by B (email): each counts only for himself. */
  let r = run(C.usageLogRows({ classId: 'c1', className: 'B3 ET', studentIds: ['a'], events: { 1: { tool: 'class-pointer', by: 'uidA', at: day(1) } } })
    .concat([row('a', 'c1', 'daily', day(1), { teacherEmail: 'B@x.org' })]));
  assert.equal(r.t('inviteA').teacherActive, true);
  assert.equal(r.t('inviteB').teacherActive, true);
  assert.deepEqual(r.c.teachersUsed.map(x => [x.name, x.count]), [['Rabbi A', 1], ['Rabbi B', 1]]);
  /* Only A: B is not counted just for sharing the class. */
  r = run(C.usageLogRows({ classId: 'c1', className: 'B3 ET', studentIds: ['a'], events: { 1: { tool: 'class-activities', by: 'uidA', at: day(1) }, 2: { tool: 'class-activities', by: 'uidA', at: day(2) } } }));
  assert.equal(r.t('inviteA').teacherActive, true);
  assert.equal(r.t('inviteB').teacherActive, false, 'the other teacher of the class is not counted');
  assert.equal(C.usageSummary(r.u).teachersActive, 1);
  assert.deepEqual(r.c.teachersUsed.map(x => x.id), ['inviteA']);
  /* Ids that cannot be matched are left out, never counted for everyone in the class. */
  r = run(C.usageLogRows({ classId: 'c1', className: 'B3 ET', studentIds: ['a'], events: { 1: { tool: 'class-pointer', by: 'uidStranger', at: day(1) } } })
    .concat([row('a', 'c1', 'points', day(1), { teacherEmail: 'nobody@x.org' }), row('a', 'c1', 'daily', day(1))]));
  assert.equal(C.usageSummary(r.u).teachersActive, 0);
  assert.equal(r.c.teacherUsed, false);
  assert.deepEqual(r.c.teachersUsed, []);
  /* A sign-in id that the class does not list does not count, even if it is a known teacher's. */
  const other = C.teacherMatcher(ts, [{ id: 'c1', teacherIds: ['uidB'] }]);
  assert.equal(other({ tool: 'pointer', classId: 'c1', teacherUid: 'uidA' }), '');
  assert.equal(other({ tool: 'pointer', classId: 'c1', teacherUid: 'uidB' }), 'inviteB');
  /* A teacher not assigned to the class does not count there. */
  assert.equal(C.teacherMatcher([{ id: 'x', uid: 'uidA', classIds: ['c9'] }], [{ id: 'c1', teacherIds: ['uidA'] }, { id: 'c9', teacherIds: ['uidA'] }])({ tool: 'pointer', classId: 'c1', teacherUid: 'uidA' }), '');
});
test('principal view: a sign-in id is never guessed from the class lists (it credited the owner\'s lessons to another teacher)', () => {
  const cls = [{ id: 'et', teacherIds: ['uOwner'] }, { id: 'wt', teacherIds: ['uOwner'] }];
  const hall = { id: 'hall', name: 'Rabbi Hall', classIds: ['et', 'wt'] };
  const lesson = { tool: 'pointer', classId: 'et', teacherUid: 'uOwner' };
  assert.equal(C.teacherMatcher([hall], cls)(lesson), '', 'the only teacher with those classes is still not credited');
  const people = C.staffFromSignIns({ hall: 'uHall', owner_x: 'uOwner', other: '' }, id => ({ hall: 'Rabbi Hall', owner_x: 'Rabbi Owner' })[id] || '');
  assert.deepEqual(people.map(p => p.uid), ['uHall', 'uOwner']);
  assert.equal(C.teacherMatcher([hall], cls, people)(lesson), 'owner_x');
  assert.equal(C.teacherMatcher([Object.assign({ uid: 'uHall' }, hall)], cls, people)({ tool: 'pointer', classId: 'wt', teacherUid: 'uHall' }), 'hall');
  assert.equal(C.teacherMatcher([hall], cls)({ tool: 'games', classId: 'et', teacherUid: 'uOwner' }), '', 'games are a boy\'s action');
});
test('summary card filters: classes active, need attention, teacher used it, one tool', () => {
  const list = [{ id: 'g', active: 9, total: 10, tools: { quiz: 2 } }, { id: 'y', active: 1, total: 10, tools: { games: 1 } }, { id: 'r', active: 0, total: 10, tools: { pointer: 1 }, teacherUsed: true }];
  const ids = f => C.filterClasses(list, f).map(c => c.id);
  assert.deepEqual(ids(''), ['g', 'y', 'r']);
  assert.deepEqual(ids('active'), ['g', 'y']);
  assert.deepEqual(ids('attention'), ['r']);
  assert.deepEqual(ids('teachers'), ['r']);
  assert.deepEqual(ids('tool:quiz'), ['g']);
});
test('tools panel groups: Teaching, Learning, Games & rewards; every tool in exactly one group; which classes used a tool', () => {
  const ids = [].concat.apply([], C.TOOL_GROUPS.map(g => g.tools));
  assert.deepEqual(ids.slice().sort(), C.TOOLS.map(t => t.id).sort());
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(C.TOOL_GROUPS.map(g => g.label), ['Teaching', 'Learning', 'Games & rewards']);
  assert.deepEqual(C.TOOL_GROUPS[0].tools, ['pointer', 'activities', 'quiz']);
  ['shorashim', 'posuk', 'rashi', 'chazara', 'chayus'].forEach(id => assert.ok(C.TOOL_GROUPS[1].tools.includes(id), id));
  ['games', 'daily', 'prize'].forEach(id => assert.ok(C.TOOL_GROUPS[2].tools.includes(id), id));
  const rows = C.prepare([row('a', 'c1', 'games', day(1)), row('a', 'c1', 'games', day(1)), row('b', 'c1', 'games', day(1)), row('z', 'c2', 'games', day(1)), row('a', 'c1', 'shorashim', day(1))]);
  const u = C.usage({ rows, classes, students, teachers, range: C.periodRange('week', NOW) });
  const g = C.toolGroups(u.toolTotals);
  assert.deepEqual(g[2].used.map(t => [t.id, t.count]), [['games', 4]]);
  assert.deepEqual(g[1].used.map(t => t.id), ['shorashim']);
  assert.equal(g[0].used.length, 0);
  assert.ok(g[0].unused.some(t => t.id === 'pointer'));
  assert.deepEqual(C.toolClasses(u, 'games'), [{ id: 'c1', name: '3rd Grade A', count: 3 }, { id: 'c2', name: '3rd Grade B', count: 1 }]);
});
test('▲ / ▼ vs last week: boys active now vs the same days one week earlier', () => {
  const cmp = C.compareRange(C.periodRange('week', NOW), NOW);
  assert.equal(cmp.weekly, true);
  assert.equal(cmp.from, new Date('2026-11-22T00:00:00').getTime(), 'last Sunday');
  assert.equal(cmp.to, NOW - 7 * 86400000, 'up to the same time last week, so a week that is not over is fair');
  const rows = C.prepare([row('a', 'c1', 'quiz', day(1)), row('a', 'c1', 'quiz', day(8)), row('b', 'c1', 'quiz', day(9)), row('z', 'c2', 'quiz', day(1)), row('z', 'c2', 'daily', day(8))]);
  const u = C.usage({ rows, classes, students, teachers, range: C.periodRange('week', NOW), compare: cmp });
  const list = C.allUsageClasses(u), c1 = list.find(c => c.id === 'c1'), c2 = list.find(c => c.id === 'c2');
  assert.deepEqual([c1.active, c1.prevActive, c1.change], [1, 2, -1]);
  assert.deepEqual([c2.active, c2.prevActive, c2.change], [1, 0, 1], 'teacher points last week do not count as a boy');
  const month = C.compareRange(C.periodRange('month', NOW), NOW);
  assert.equal(month.weekly, false);
  assert.equal(C.compareRange({ from: '', to: '' }, NOW), null);
  const noCmp = C.usage({ rows, classes, students, teachers, range: C.periodRange('week', NOW) });
  assert.equal(C.allUsageClasses(noCmp)[0].change, null);
});
test('top numbers: boys active, classes active, most used tool, classes needing attention', () => {
  const rows = C.prepare([row('a', 'c1', 'games', day(1)), row('a', 'c1', 'games', day(1)), row('b', 'c1', 'quiz', day(1), { score: 90 })]);
  const u = C.usage({ rows, classes, students, teachers, range: C.periodRange('week', NOW) });
  const s = C.usageSummary(u);
  assert.deepEqual([s.boysActive, s.boysTotal, s.classesActive, s.classesTotal, s.attention], [2, 3, 1, 2, 1]);
  assert.equal(s.mostUsed.id, 'games');
  const empty = C.usageSummary(C.usage({ rows: [], classes, students, teachers, range: C.periodRange('week', NOW) }));
  assert.equal(empty.mostUsed, null);
  assert.equal(empty.attention, 2);
});
test('tool ranking: most used first, with each share; unused tools listed apart', () => {
  const r = C.toolRanking([{ id: 'quiz', label: 'Quiz Center', count: 1 }, { id: 'games', label: 'Games played', count: 3 }, { id: 'rashi', label: 'Rashi Letters', count: 0 }]);
  assert.deepEqual(r.used.map(t => [t.id, t.rank, t.pct]), [['games', 1, 75], ['quiz', 2, 25]]);
  assert.deepEqual(r.unused.map(t => t.id), ['rashi']);
  assert.equal(r.total, 4);
});
test('class side panel: tools with counts and a day-by-day count, no names, never past today', () => {
  const rows = C.prepare([row('a', 'c1', 'games', day(1)), row('b', 'c1', 'games', day(1)), row('a', 'c1', 'quiz', day(0), { score: 80 }), row('z', 'c2', 'games', day(0)), row('a', 'c1', 'pointer', day(2))]);
  const d = C.classDetail({ rows, classId: 'c1', range: C.periodRange('week', NOW), now: NOW });
  assert.deepEqual(d.tools.map(t => [t.id, t.count]), [['games', 2], ['pointer', 1], ['quiz', 1]]);
  assert.equal(d.days.length, 4, 'Sunday to Wednesday (today), not the rest of the week');
  assert.deepEqual(d.days.map(x => x.count), [0, 1, 2, 1]);
  assert.equal(d.boysActive, 2);
  assert.equal(d.activities, 4);
  assert.ok(!JSON.stringify(d).includes('Aaron'), 'no boy names');
  const year = C.classDetail({ rows, classId: 'c1', range: { from: '2026-01-01', to: '2026-12-31' }, now: NOW });
  assert.ok(year.byWeek && year.days.length <= 53, 'a long period is drawn by week');
  assert.equal(year.days.reduce((n, x) => n + x.count, 0), 4);
});
test('the Usage tab page: top cards, class cards, tools list and the class side panel without boy names', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  ['id="kBoys"', 'id="kClasses"', 'id="kTeachers"', 'id="kMost"', 'id="kAttention"', 'teacher used it', 'class="tgh"', 'data-tool=', 'id="fClear"', 'id="uvGrid"', 'id="uvSide"', 'class="ccard ', 'id="cpClose"', 'id="dl"'].forEach(s => assert.ok(html.includes(s), s));
  ['data-p="today"', 'data-p="week"', 'data-p="lastweek"', 'data-p="month"', 'data-p="custom"', 'id="fFrom"', 'id="fTo"', 'data-t="progress"', 'data-t="students"', 'data-t="pointer"'].forEach(s => assert.ok(html.includes(s), s));
  const side = html.slice(html.indexOf('function classSide('), html.indexOf('function drawSide('));
  assert.ok(side.length > 100);
  assert.ok(!/students|\.name\b(?!\))|s\.name/.test(side.replace(/c\.name/g, '')), 'the class panel never reads boy names');
});
test('B3 ET / B3 WT teacher: the report shows the owner\'s name, not "Me", in both the owner and the principal view', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.match(html, /const teacherName=\(id,name\)=>B3SchoolScope\.teacherDisplayName\(id,name\)/);
  assert.match(html, /name:teacherName\(x\.id,x\.rec\.name\|\|x\.rec\.email\)/, 'owner view');
  assert.match(html, /name:teacherName\(id,access\.supervisedTeachers\[id\]\.name\)/, 'principal view');
});
test('a school with no classes does not stay on "Loading classes…"', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.match(html, /No classes found for this school\.<\/div>';\$\('status'\)\.textContent='0 classes, 0 students'/);
});

test('show test classes: only with ?showTestClasses=1 and only on the staging site, never on the live site', () => {
  assert.equal(C.showTestClasses('fun-torah-tools-staging.web.app', '?showTestClasses=1'), true);
  assert.equal(C.showTestClasses('fun-torah-tools-staging--my-branch-ab12cd.web.app', '?showTestClasses=1'), true);
  assert.equal(C.showTestClasses('fun-torah-tools-staging.web.app', ''), false);
  ['sols.tools', 'www.sols.tools', 'other-site.web.app', 'fun-torah-tools-staging.web.app.evil.com', 'localhost', 'other-site--preview-x.web.app']
    .forEach(h => assert.equal(C.showTestClasses(h, '?showTestClasses=1'), false, h));
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.match(html, /const SHOW_TEST=U\.showTestClasses\(location\.hostname,location\.search\);/);
  assert.match(html, /SHOW_TEST\|\|!U\.isTestClass/);
  assert.match(html, /SHOW_TEST\|\|!U\.isTestTeacher/);
});

/* ---------- Tab 1: Class Pointer (the principal's main question) ---------- */
test('Class Pointer tab: teachers who used it (x / all), lessons, classes with a lesson, who taught each class, teachers who did not', () => {
  const cls = [
    { id: 'k1', name: 'B3 ET', schoolId: 's', schoolName: 'S', teacherNames: ['Rabbi A'], teacherIds: ['uA'] },
    { id: 'k2', name: 'B4 ET', schoolId: 's', schoolName: 'S', teacherNames: ['Rabbi A', 'Rabbi B'], teacherIds: ['uA', 'uB'] },
    { id: 'k3', name: 'B5 ET', schoolId: 's', schoolName: 'S', teacherNames: ['Rabbi C'], teacherIds: ['uC'] }
  ];
  const teachers = [
    { id: 'tA', name: 'Rabbi A', uid: 'uA', classIds: ['k1', 'k2'] },
    { id: 'tB', name: 'Rabbi B', uid: 'uB', classIds: ['k2'] },
    { id: 'tC', name: 'Rabbi C', uid: 'uC', classIds: ['k3'] }
  ];
  const L = (cid, uid, when, extra) => row('', cid, 'pointer', when, Object.assign({ teacherUid: uid, byTeacher: true, lesson: { minutes: 30 } }, extra));
  const rows = C.prepare([
    L('k1', 'uA', day(1)), L('k1', 'uA', day(0)),            // B3 ET: 2 lessons by A -> green
    L('k2', 'uB', day(1)),                                    // B4 ET: 1 lesson by B...
    L('k2', 'uZ', day(2)),                                    // ...and 1 by an unknown sign-in: counts for the class, not for a teacher -> green
    L('k1', 'uA', day(9)),                                    // last week: not this week
    row('a', 'k3', 'games', day(1), { game: 'gematria' })     // games and boys never count as Class Pointer
  ]);
  const p = C.pointerUsage({ rows, classes: cls, teachers, range: C.periodRange('week', NOW), compare: C.compareRange(C.periodRange('week', NOW), NOW) });
  assert.equal(p.summary.teachersUsed, 2);
  assert.equal(p.summary.teachersTotal, 3);
  assert.equal(p.summary.lessons, 4, 'the unmatched lesson still counts in the total');
  assert.equal(p.summary.unmatched, 1);
  assert.equal(p.summary.classesWith, 2);
  assert.equal(p.summary.classesTotal, 3);
  const k1 = p.classes.find(c => c.id === 'k1'), k2 = p.classes.find(c => c.id === 'k2'), k3 = p.classes.find(c => c.id === 'k3');
  assert.equal(k1.lessons, 2); assert.deepEqual(k1.taughtBy.map(t => [t.name, t.count]), [['Rabbi A', 2]]); assert.equal(k1.minutes, 60);
  assert.equal(k2.lessons, 2); assert.equal(k2.unmatched, 1); assert.deepEqual(k2.taughtBy.map(t => t.name), ['Rabbi B']);
  assert.equal(k3.lessons, 0);
  assert.deepEqual([C.pointerStatus(k1), C.pointerStatus(k2), C.pointerStatus(k3)], ['green', 'green', 'red']);
  assert.deepEqual(p.notUsed.map(t => t.name), ['Rabbi C']);
  assert.deepEqual(C.filterPointer(p.classes, 'none').map(c => c.id), ['k3']);
  assert.deepEqual(C.filterPointer(p.classes, 'with').map(c => c.id).sort(), ['k1', 'k2']);
  assert.equal(C.filterPointer(p.classes, '').length, 3);
  assert.equal(k1.prevLessons, 1, 'one lesson in the same days last week');
  const csv = C.pointerCsv(p);
  assert.match(csv, /Class Pointer lessons/); assert.match(csv, /Rabbi A \(2\)/);
  // The lesson list names the teacher who taught it, or nothing when the lesson cannot be matched.
  const list = C.lessonList({ rows, classes: cls, teachers, range: C.periodRange('week', NOW) });
  assert.deepEqual(list.filter(l => l.classId === 'k2').map(l => l.taughtBy).sort(), ['', 'Rabbi B']);
});

test('Class Pointer card colour: green = 2 or more lessons, yellow = 1, red = none', () => {
  assert.equal(C.pointerStatus({ lessons: 5 }), 'green');
  assert.equal(C.pointerStatus({ lessons: 2 }), 'green');
  assert.equal(C.pointerStatus({ lessons: 1 }), 'yellow');
  assert.equal(C.pointerStatus({ lessons: 0 }), 'red');
});

test('the report page opens on the Class Pointer tab; boys active and games are on a later tab; no boy names on it', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.match(html, /data-t="cp" aria-selected="true">1 · Class Pointer</);
  assert.match(html, /data-t="usage" aria-selected="false">2 · Boys &amp; games</);
  assert.match(html, /tab='cp'/);
  ['id="kpTeachers"', 'id="kpLessons"', 'id="kpClasses"', 'id="kpNone"', 'id="kpGrid"', 'id="kpSide"', 'id="kpIdle"', 'Teachers who did not use Class Pointer'].forEach(s => assert.ok(html.includes(s), s));
  const tab = html.slice(html.indexOf('/* ---------- Tab 1: Class Pointer'), html.indexOf('function usageView('));
  assert.ok(tab.length > 500);
  assert.ok(!/loaded\.students|boysActive|\.active\b/.test(tab), 'the Class Pointer tab never reads boys or their names');
  // The first tab's top numbers are about Class Pointer, not boys active or games.
  const kpis = tab.slice(tab.indexOf("let h='<div class=\"kpis\">'"), tab.indexOf('id="kpMain"'));
  assert.ok(!/Boys active|Games/i.test(kpis));
  // A school with no teachers listed never says "Every teacher used Class Pointer".
  assert.match(tab, /!p\.teachers\.length\?'No teachers are listed for this school yet\.'/);
});

/* ---------- Who taught: the owner, admins, principals and covers ("teacher not recorded", Dec 2026) ---------- */
const whoInvites = {
  me_inv: { name: 'Me', email: 'Owner@x.org', active: true, classIds: { k1: true } },               // the owner's own invitation: never linked to his sign-in
  me_old: { name: 'old', email: 'owner@x.org', active: false },
  hall: { name: 'Rabbi Hall', email: 'hall@x.org', claimedUid: 'uHall', classIds: { k1: true } },
  moved: { name: 'Rabbi Moved', email: 'moved@x.org', claimedUid: 'uMoved', classIds: { k2: true } },
  prin: { name: 'Rabbi Principal', email: 'prin@x.org', claimedUid: 'uPrin', accountType: 'principal', classIds: { k1: true } }
};
const whoPeople = extra => C.staffPeople(Object.assign({ invites: whoInvites, records: { uGone: { displayName: 'Rabbi Gone' }, uHall: { displayName: 'other spelling' } },
  admins: { uOwner: { active: true, email: 'owner@x.org', displayName: 'Owner Person' }, uAdm: { active: true, displayName: 'Admin Two' } }, nameOf: (id, n) => n === 'Me' ? 'Rabbi Owner' : n }, extra));
test('staffPeople: the owner is linked to his own invitation by email; admins, principals and former teachers are known too', () => {
  const by = Object.fromEntries(whoPeople().map(p => [p.uid, [p.id, p.name]]));
  assert.deepEqual(by.uOwner, ['me_inv', 'Rabbi Owner'], 'the active invitation, not the old one');
  assert.deepEqual(by.uAdm, ['staff:uAdm', 'Admin Two']);
  assert.deepEqual(by.uHall, ['hall', 'Rabbi Hall']);
  assert.deepEqual(by.uPrin, ['prin', 'Rabbi Principal']);
  assert.deepEqual(by.uGone, ['staff:uGone', 'Rabbi Gone']);
  const me = C.staffPeople({ invites: whoInvites, me: { uid: 'uOwner', email: 'OWNER@x.org', displayName: 'O' } });
  assert.equal(me.find(p => p.uid === 'uOwner').id, 'me_inv', 'the signed-in owner is known even without an admin record');
  assert.deepEqual(C.staffPeople({}), []);
});
test('lessons started by the owner, an admin, a principal or a cover are recorded with that person\'s name, past lessons too', () => {
  const cls = [{ id: 'k1', name: 'B3 ET', schoolId: 's', teacherIds: ['uHall', 'uOwner', 'uMoved'] }, { id: 'k2', name: 'B5 ET', schoolId: 's', teacherIds: ['uMoved'] }];
  const ts = [{ id: 'me_inv', name: 'Rabbi Owner', uid: '', email: 'owner@x.org', classIds: ['k1'] }, { id: 'hall', name: 'Rabbi Hall', uid: 'uHall', classIds: ['k1'] }, { id: 'moved', name: 'Rabbi Moved', uid: 'uMoved', classIds: ['k2'] }];
  const events = {}; ['uOwner', 'uOwner', 'uHall', 'uMoved', 'uPrin', 'uAdm', 'uStranger'].forEach((by, i) => { events['e' + i] = { tool: 'class-pointer', by, at: day(1) + i, s: 'L' + i }; });
  const rows = C.prepare(C.usageLogRows({ classId: 'k1', className: 'B3 ET', studentIds: ['a'], events }).concat(C.usageLogRows({ classId: 'k2', className: 'B5 ET', studentIds: [], events: { z: { tool: 'class-pointer', by: 'uOwner', at: day(1) } } })));
  const input = { rows, classes: cls, teachers: ts, students: [], people: whoPeople(), range: C.periodRange('week', NOW) };
  const p = C.pointerUsage(input), k = id => Object.fromEntries(p.classes.find(c => c.id === id).taughtBy.map(t => [t.name, t.count]));
  assert.deepEqual(k('k1'), { 'Rabbi Owner': 2, 'Rabbi Hall': 1, 'Rabbi Moved': 1, 'Rabbi Principal': 1, 'Admin Two': 1 });
  assert.deepEqual(k('k2'), { 'Rabbi Owner': 1 }, 'the owner covering a class that is not his');
  assert.equal(p.summary.unmatched, 1, 'a sign-in nobody knows is still not recorded, never guessed');
  assert.equal(p.teachers.find(t => t.id === 'me_inv').lessons, 3, 'in Lessons by teacher once, under his own name');
  assert.equal(p.teachers.filter(t => t.name === 'Rabbi Owner').length, 1);
  assert.deepEqual([p.summary.teachersUsed, p.summary.teachersTotal], [5, 5], 'a principal and an admin who taught are added to both numbers');
  assert.equal(C.lessonList(input).filter(l => l.taughtBy === 'Rabbi Owner').length, 3);
  assert.equal(C.usage(input).teachers.find(t => t.id === 'me_inv').teacherActive, true);
  const none = C.pointerUsage(Object.assign({}, input, { rows: [] }));
  assert.equal(none.summary.teachersTotal, 3, 'someone outside the school is listed only when he taught here');
});
test('the report page loads every staff sign-in and gives it to every tab that names a teacher', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.match(html, /staffPeople=U\.staffPeople\(\{invites,records:recs,admins:adm,me:\{uid:user\.uid/);
  assert.equal((html.match(/teachers:loaded\.teachers/g) || []).length, (html.match(/teachers:loaded\.teachers,people:staffPeople/g) || []).length);
});
test('the principal page reads the sign-in ids from his own invitation only', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.match(html, /get\(WSP\+'\/teacherInvites\/'\+inviteId\+'\/staffSignIns'\)/);
  assert.match(html, /staffPeople=U\.staffFromSignIns\(signIns,/);
});
