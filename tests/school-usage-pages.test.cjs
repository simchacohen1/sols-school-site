/* School usage report: the six pages (school-usage-report/pages.js) and the counting rules behind them. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const U = require('../school-usage-report/core.js'), P = require('../school-usage-report/pages.js');
const DAY = 86400000, NOW = new Date('2026-12-22T15:00:00').getTime(), WEEK = { from: '2026-12-20', to: '2026-12-26' };
const cls = (id, name, x) => Object.assign({ id, name, grade: U.gradeOf({ name }), schoolId: 's', schoolName: 'School', teacherIds: ['u1'], teacherNames: ['Rabbi One'] }, x);
const boy = (id, classId, name) => ({ id, classId, name: name || 'Boy ' + id });
const row = (sid, classId, tool, when, x) => Object.assign({ id: [tool, classId, sid, when].join(':'), sid, classId, className: classId, tool, when, what: 'x' }, x);
const lesson = (classId, when, by, l) => ({ id: 'l' + when, sid: '', classId, className: classId, tool: 'pointer', when, teacherUid: by, byTeacher: true, lesson: Object.assign({ minutes: null, joined: null, features: null, ended: false }, l) });
const base = x => Object.assign({ classes: [cls('am', 'B5 ET Morning'), cls('pm', 'B5 ET Afternoon'), cls('b3', 'B3 ET', { teacherIds: ['u2'], teacherNames: ['Rabbi Two'] })],
  students: [boy('a', 'am'), boy('b', 'am'), boy('a', 'pm'), boy('b', 'pm'), boy('c', 'b3')], unread: [], rows: [], people: [], notes: [], failed: {}, rewardsFailed: false,
  teachers: [{ id: 't1', name: 'Rabbi One', uid: 'u1', classIds: ['am', 'pm'] }, { id: 't2', name: 'Rabbi Two', uid: 'u2', classIds: ['b3'] }], range: WEEK, now: NOW }, x);
const show = (d, s) => P.view(P.model(d), Object.assign(P.newState(), s));
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const card = (html, id) => text((new RegExp('id="' + id + '"[\\s\\S]*?class="stathint">[\\s\\S]*?</span></(?:div|button)>').exec(html) || [''])[0]);

test('a boy in a morning and an afternoon class counts once for the school and the grade, and is still listed in both classes', () => {
  const try1 = NOW - DAY, rows = U.prepare([row('a', 'am', 'posuk', try1, { scores: { read: 90 } }), row('a', 'pm', 'posuk', try1, { scores: { read: 90 } })]);
  const d = base({ rows }), m = P.model(d);
  assert.deepEqual([m.sum.boysActive, m.sum.boysTotal], [1, 3]);
  assert.deepEqual(m.list.filter(c => c.id !== 'b3').map(c => [c.active, c.total]), [[1, 2], [1, 2]]);
  assert.deepEqual(m.u.schools[0].grades.find(g => g.grade === 'Grade 5').boys, { total: 2, active: 1, prevActive: 0 });
  assert.equal(m.u.toolTotals.find(t => t.id === 'posuk').count, 1, 'the same try is one use, not two');
  assert.match(card(show(d).html, 'stBoys'), /1 \/ 3/);
});
test('two different tries at different times still count as two', () => {
  const rows = U.prepare([row('a', 'am', 'posuk', NOW - DAY, { scores: { read: 90 } }), row('a', 'am', 'posuk', NOW - DAY + 5, { scores: { read: 80 } })]);
  assert.equal(P.model(base({ rows })).u.toolTotals.find(t => t.id === 'posuk').count, 2);
});
test('data that could not be loaded shows "Not enough data", never 0, on the page and in the CSV', () => {
  const d = base({ failed: { b3: { log: true, boys: true } } }), v = show(d);
  for (const id of ['stBoys', 'stClasses', 'stTeachers', 'stLessons']) assert.match(card(v.html, id), /Not enough data/, id);
  assert.equal(v.csv.lines[0][1], 'Not enough data');
  const c = show(d, { page: 'classes' });
  assert.deepEqual(c.csv.lines.map(l => l[3]), ['Not enough data', 0, 0]);
  assert.equal(show(d, { page: 'classes', status: 'none' }).csv.lines.length, 2, 'an unread class is not called inactive');
  assert.equal(show(d, { page: 'teaching', status: 'nolessons' }).csv.lines.length, 2);
  assert.match(card(show(base({ rewardsFailed: true })).html, 'stTeachers'), /Not enough data/);
});
test('before recording began: lessons say "Not enough data"; a period that starts earlier says from when it is counted', () => {
  const old = base({ range: { from: '2026-11-01', to: '2026-11-07' } }), part = base({ range: { from: '2026-12-01', to: '2026-12-31' } });
  assert.match(card(show(old).html, 'stLessons'), /Not enough data/);
  assert.match(card(show(part).html, 'stLessons'), /Counted from Dec 6/);
  assert.ok(P.model(part).notes.some(n => /recording began/.test(n)));
  assert.deepEqual(P.model(base()).notes, []);
});
test('lessons are compared with last week only when last week was recorded', () => {
  const rows = [lesson('am', NOW - DAY, 'u1'), lesson('am', NOW - 8 * DAY, 'u1'), lesson('b3', NOW - 8 * DAY - 9, 'u2')];
  assert.match(card(show(base({ rows })).html, 'stLessons'), /1 fewer than last week/);
  const dec8 = new Date('2026-12-08T15:00:00').getTime();
  assert.doesNotMatch(card(show(base({ now: dec8, range: { from: '2026-12-06', to: '2026-12-12' } })).html, 'stLessons'), /than last week/);
});
test('class usage: search, grade, status filters and sorting drive both the table and the CSV', () => {
  const d = base({ rows: [row('c', 'b3', 'games', NOW - DAY)] }), names = s => show(d, Object.assign({ page: 'classes' }, s)).csv.lines.map(l => l[0]);
  assert.deepEqual(names({}), ['B3 ET', 'B5 ET Afternoon', 'B5 ET Morning']);
  assert.deepEqual(names({ grade: 'Grade 5' }), ['B5 ET Afternoon', 'B5 ET Morning']);
  assert.deepEqual(names({ query: 'rabbi two' }), ['B3 ET']);
  assert.deepEqual(names({ status: 'active' }), ['B3 ET']);
  assert.deepEqual(names({ sort: { classes: { k: 'name', d: -1 } } }), ['B5 ET Morning', 'B5 ET Afternoon', 'B3 ET']);
  assert.match(show(d, { page: 'classes', query: 'zzz' }).html, /No matching classes/);
});
test('Class Pointer: who used it and who did not; names of those who did not only when asked', () => {
  const d = base({ rows: [lesson('am', NOW - DAY, 'u1', { minutes: 30, joined: 5, features: ['po'], ended: true })] });
  const used = show(d, { page: 'teaching' }), not = show(d, { page: 'teaching', teacherList: 'not' });
  const side = h => h.slice(h.indexOf('id="teacherList"'), h.indexOf('View Class Pointer history'));
  assert.match(side(used.html), /Rabbi One/); assert.doesNotMatch(side(used.html), /Rabbi Two/);
  assert.match(side(not.html), /Rabbi Two/); assert.doesNotMatch(side(not.html), /Rabbi One/);
});
test('learning progress: too few tries shows "Not enough data" and the number of tries, never a score', () => {
  const d = base({ rows: U.prepare([row('c', 'b3', 'quiz', NOW - DAY, { score: 40 })]) }), v = show(d, { page: 'progress' });
  assert.equal(v.csv.lines[0][2], 'Not enough data'); assert.doesNotMatch(text(v.html), /40%/);
  assert.doesNotMatch(text(P.panel(P.model(d), 'progress', 'b3').html), /40%/, 'nor for the boy');
  const rows = U.prepare(Array.from({ length: 8 }, (_, i) => row('c', 'b3', 'quiz', NOW - DAY - i, { score: 90 })));
  assert.equal(show(base({ rows }), { page: 'progress' }).csv.lines[0][2], '90%');
});
test('students: one class at a time; what he did in this class; last active anywhere; an unread boy is not "no activity"', () => {
  const d = base({ rows: [row('a', 'am', 'games', NOW - DAY), row('a', 'pm', 'games', NOW - 9 * DAY)], unread: [{ id: 'z', name: 'Boy z', classId: 'am' }] });
  const l = show(d, { page: 'students', studentClass: 'am' }).csv.lines;
  assert.deepEqual(l.map(x => [x[0], x[2], x[4]]), [['Boy a', 'Active', 1], ['Boy b', 'No activity', 0], ['Boy z', 'Not enough data', 'Not enough data']]);
  const pm = show(d, { page: 'students', studentClass: 'pm' }).csv.lines[0];
  assert.deepEqual([pm[4], pm[5]], [0, 'Dec 21, 2026']);
});
test('activity log: lessons and games apart; missing details are a dash; the teacher is who really taught', () => {
  const rows = [lesson('am', NOW - DAY, 'u1', { minutes: 30, joined: 5, features: ['po'], ended: true }), lesson('am', NOW - DAY - 9, 'nobody'), Object.assign(row('c', 'b3', 'games', NOW - DAY), { game: 'gematria' })];
  const v = show(base({ rows }), { page: 'activity' });
  assert.deepEqual(v.csv.lines.map(l => [l[0], l[4], l[5], l[6]]), [['Rabbi One', 30, 5, 'Poll'], ['Not recorded', '', '', '']]);
  assert.deepEqual(show(base({ rows }), { page: 'activity', activityTab: 'games' }).csv.lines, [['Gematria', 1, 1, 'b3 (1)']]);
});
test('no boy names on Overview, Class usage, Class Pointer, Activity log or the class panel', () => {
  const d = base({ rows: [row('a', 'am', 'games', NOW - DAY), lesson('am', NOW - DAY, 'u1')] });
  for (const page of ['overview', 'classes', 'teaching', 'activity']) assert.doesNotMatch(text(show(d, { page }).html), /Boy [abc]\b/, page);
  assert.doesNotMatch(text(P.panel(P.model(d), 'class', 'am').html), /Boy [abc]\b/);
});
test('names and searches are escaped everywhere', () => {
  const bad = '<img src=x onerror=1>"\'', d = base({ classes: [cls('am', bad, { teacherNames: [bad] })], students: [boy('a', 'am', bad)], teachers: [{ id: 't1', name: bad, uid: 'u1', classIds: ['am'] }], people: [], rows: [lesson('am', NOW - DAY, 'u1'), row('a', 'am', 'games', NOW - DAY)], notes: [bad] });
  const m = P.model(d);
  for (const [page] of P.NAV) assert.doesNotMatch(P.view(m, Object.assign(P.newState(), { page, query: page === 'progress' ? '' : bad })).html, /<img/, page);
  for (const k of ['class', 'progress', 'tools', 'notes']) assert.doesNotMatch(P.panel(m, k, 'am').html, /<img/, k);
});
test('the period is written like the mockup', () => {
  assert.equal(P.rangeText(WEEK), 'Dec 20 – 26, 2026');
  assert.equal(P.rangeText({ from: '2026-12-22', to: '2026-12-22' }), 'Dec 22, 2026');
  assert.equal(P.rangeText({ from: '2026-12-27', to: '2027-01-02' }), 'Dec 27, 2026 – Jan 2, 2027');
});
test('the page: six pages, period choices, a failed read is never "nothing there", export of what is shown', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8');
  assert.deepEqual(P.NAV.map(n => n[2]), ['Overview', 'Class usage', 'Class Pointer', 'Learning progress', 'Students', 'Activity log']);
  for (const v of ['today', 'week', 'lastweek', 'month', 'custom']) assert.ok(html.includes('<option value="' + v + '">'), v);
  assert.match(html, /\[att,chz,sh,rashiP\]\.some\(v=>v===undefined\)/);
  assert.match(html, /pointer===undefined\|\|usageLog===undefined/);
  assert.match(html, /download\(shown\.csv,state\.page\)/);
  assert.doesNotMatch(html, /db\.ref\([^;]*?\)\.(set|update|push|remove|transaction)\(/, 'read only');
});
test('no two controls share an id with the page itself (a filter called "status" hid itself on small laptops)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8').split('<script src="../vendor')[0], m = P.model(base());
  for (const [page] of P.NAV) {
    const ids = [...(html + P.view(m, Object.assign(P.newState(), { page })).html + P.panel(m, 'class', 'am').html).matchAll(/ id="([^"]+)"/g)].map(x => x[1]);
    assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], page);
  }
});
test('no teachers linked to a principal: "Not enough data", never "0 / 0"', () => {
  const d = base({ teachers: [], rows: [lesson('am', NOW - DAY, 'u1')] });
  assert.match(card(show(d).html, 'stTeachers'), /Not enough data/);
  assert.match(card(show(d, { page: 'teaching' }).html, 'stCpTeachers'), /Not enough data/);
  assert.doesNotMatch(text(show(d).html), /0 of 0/);
  assert.doesNotMatch(text(show(d, { page: 'teaching' }).html), /Not opened in this period/, 'there was a lesson, only its teacher is unknown');
  assert.match(card(show(d).html, 'stLessons'), /1/);
  assert.ok(P.model(d).notes.some(n => /No teachers are linked/.test(n)));
});

test('Class Pointer page: opened, with boys, no boys and not known are apart, and minutes say how many times they come from', () => {
  const rows = [lesson('am', NOW - DAY, 'u1', { minutes: 30, joined: 8, features: [], ended: true }), lesson('am', NOW - DAY + 9, 'u1', { minutes: 1, joined: 0, features: [], ended: true }), lesson('am', NOW - DAY + 99, 'u1'), lesson('b3', NOW - DAY, 'u2')];
  const d = base({ rows }), v = show(d, { page: 'teaching' });
  assert.match(card(v.html, 'stLessons'), /Class Pointer opened .*4 1 with boys · 1 no boys · 2 not known/);
  assert.match(card(v.html, 'stWith'), /Classes where boys joined .*1 \/ 3 Opened in 2 classes/);
  assert.match(text(v.html), /31 min \(2 of 3 timed\)/);
  assert.match(text(v.html), /Length not recorded/);
  const am = v.csv.lines.find(l => l[0] === 'B5 ET Morning'), H = v.csv.header, at = h => am[H.indexOf(h)];
  assert.deepEqual(['Opened', 'With boys', 'No boys joined', 'Not known', 'Minutes recorded', 'Times with a length', 'Status'].map(at), [3, 1, 1, 1, 31, 2, 'Boys joined']);
  assert.doesNotMatch(v.html, /<th[^>]*>(<button[^>]*>)?Status/, 'Status is only in the CSV: with it the table scrolled sideways');
  assert.match(v.html, /<span class="muted">Not known<\/span>/, 'a class with only unknown times does not say 0');
  const st = id => v.csv.lines.find(l => l[0] === id).at(-1);
  assert.equal(st('B3 ET'), 'Not known'); assert.equal(st('B5 ET Afternoon'), 'Not opened');
  const names = s => show(d, { page: 'teaching', status: s }).csv.lines.map(l => l[0]);
  assert.deepEqual([names('joined'), names('nojoined'), names('nolessons')], [['B5 ET Morning'], ['B3 ET'], ['B5 ET Afternoon']]);
});
test('a time with nobody recorded is never listed under a teacher assigned to that class, by the filter or by typing his name', () => {
  const d = base({ rows: [lesson('am', NOW - DAY, 'u1'), lesson('am', NOW - DAY + 9, 'uStranger'), lesson('am', NOW - DAY + 99, '')] }), n = s => show(d, Object.assign({ page: 'activity' }, s)).csv.lines.length;
  assert.deepEqual([n({}), n({ activityTeacher: 't1' }), n({ query: 'Rabbi One' }), n({ activityTeacher: 'none' })], [3, 1, 1, 2]);
  assert.match(show(base({ rows: [] }), { page: 'activity', activityTeacher: 't1' }).html, /<option value="t1" selected>Rabbi One/, 'the filter still shows whose times these are when he has none');
});
test('from a teacher to his own times, and by whether boys joined', () => {
  const rows = [lesson('am', NOW - DAY, 'u1', { minutes: 30, joined: 8, ended: true }), lesson('am', NOW - DAY + 9, 'u1', { minutes: 1, joined: 0, ended: true }), lesson('b3', NOW - DAY, 'u2')], d = base({ rows });
  assert.match(show(d, { page: 'teaching' }).html, /data-arg="\{&quot;page&quot;:&quot;activity&quot;,&quot;activityTab&quot;:&quot;lessons&quot;,&quot;activityTeacher&quot;:&quot;t1&quot;\}"/);
  const n = s => show(d, Object.assign({ page: 'activity' }, s)).csv.lines.length;
  assert.deepEqual([n({ activityTeacher: 't1' }), n({ activityKind: 'withBoys' }), n({ activityKind: 'noBoys' }), n({ activityKind: 'notKnown' }), n({ activityKind: 'withBoys', activityClass: 'b3' })], [2, 1, 1, 1, 0]);
  assert.match(text(show(d, { page: 'activity', activityKind: 'notKnown' }).html), /Not known/);
});
test('Class Pointer teachers: "No named use" is never said as "did not", and tells unrecorded, known empty and unread apart', () => {
  const side = x => { const h = show(base(x), { page: 'teaching', teacherList: 'not' }).html; return text(h.slice(h.indexOf('aria-label="Teachers"'), h.indexOf('View Class Pointer history'))); };
  const unnamed = side({ rows: [lesson('am', NOW - DAY, 'u1'), lesson('b3', NOW - DAY, 'nobody')] });
  assert.match(unnamed, /No named use · 1/); assert.match(unnamed, /Not sure: 1 time had no teacher recorded, so one of these may have opened it\./); assert.match(unnamed, /Rabbi Two/);
  const empty = side({ rows: [lesson('am', NOW - DAY, 'u1')] });
  assert.match(empty, /Nothing is recorded in their name in this period\./); assert.doesNotMatch(empty, /Not sure/);
  const unread = side({ failed: { b3: { log: true } } });
  assert.match(unread, /Not enough data/); assert.doesNotMatch(unread, /No named use ·|Nothing is recorded|Rabbi Two/);
  for (const t of [unnamed, empty, unread]) assert.doesNotMatch(t, /did not/i);
});
