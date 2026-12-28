const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../principal-dashboard/core.js');

const NOW = new Date('2026-12-09T12:00:00').getTime(); // a Wednesday
const day = n => NOW - n * 86400000;
const LOG_START = new Date('2026-12-05T09:00:00').getTime();

const data = () => ({
  classes: [
    { id: 'a', name: 'B3 ET', teacherIds: ['u1'], studentIds: ['s1', 's2', 's3', 's4'], teacherNames: ['Rabbi A'] },
    { id: 'b', name: 'B4 ET', teacherIds: ['u2'], studentIds: ['s5', 's6'], teacherNames: ['Rabbi B'] },
    { id: 'c', name: 'B5 ET', teacherIds: ['u3'], studentIds: ['s7'], teacherNames: ['Rabbi C'] }
  ],
  teachers: [
    { id: 't1', name: 'Rabbi A', uid: 'u1', classIds: ['a'] },
    { id: 't2', name: 'Rabbi B', uid: 'u2', classIds: ['b'] },
    { id: 't3', name: 'Rabbi C', uid: 'u3', classIds: ['c'] }
  ],
  events: [
    { classId: 'a', tool: 'pointer', when: day(1), by: 'u1', session: 'x1' },
    { classId: 'a', tool: 'pointer', when: day(0), by: 'u1', session: 'x2' },
    { classId: 'a', tool: 'activities', when: day(1), by: 'u1', studentEvent: false },
    { classId: 'a', tool: 'games', when: day(1), by: 's1', studentEvent: true },
    { classId: 'a', tool: 'activities', when: day(1), by: 's2', studentEvent: true },
    { classId: 'b', tool: 'pointer', when: LOG_START + 1000, by: 'u2', session: 'y1' }
  ],
  quizzes: [
    { id: 'a:q1', classId: 'a', when: day(2), nigriCount: 3, nigriSent: true },
    { id: 'a:q2', classId: 'a', when: day(1), nigriCount: 0, nigriSent: false }
  ],
  completions: [{ classId: 'a', sid: 's3', when: day(1) }],
  logSince: LOG_START
});

test('periods: this week, last week and last 30 days, each with the period before it', () => {
  const w = C.periodRange('week', NOW), lw = C.periodRange('lastweek', NOW), m = C.periodRange('last30', NOW);
  assert.equal(C.ymd(w.from), '2026-12-06'); // Sunday
  assert.equal(C.ymd(lw.from), '2026-11-29');
  assert.equal(C.ymd(lw.to), '2026-12-05');
  assert.equal(C.ymd(m.from), '2026-11-10');
  assert.equal(w.prevTo, w.from - 1);
  assert.equal(m.prevTo, m.from - 1);
  assert.equal(C.weekBuckets(NOW, 8).length, 8);
});

test('headline is one plain sentence with last period in brackets', () => {
  const r = C.build(data(), C.periodRange('lastweek', NOW), NOW);
  assert.match(r.headline.sentence, /^Last week: \d of 3 teachers used sols\.tools \(the week before: not enough data yet\)\.$/);
  const t = C.build(data(), C.periodRange('week', NOW), NOW);
  assert.equal(t.headline.active, 1); // only Rabbi A in Sun 6 Dec - Sat 12 Dec
  assert.equal(t.headline.sentence, 'This week: 1 of 3 teachers used sols.tools (last week 1).');
});

test('teacher activity counts tools, lessons and the share of his class that took part', () => {
  const r = C.build(data(), C.periodRange('last30', NOW), NOW), a = r.teachers.find(t => t.id === 't1');
  assert.equal(a.tools.pointer, 2);
  assert.equal(a.tools.quiz, undefined, 'a quiz does not record who gave it, so it is never his');
  assert.equal(a.classQuizzes, 2);
  assert.equal(a.tools.activities, 1); // the boy's open does not count for the teacher
  assert.equal(a.toolCount, 2);
  assert.equal(a.lessons, 2);
  assert.equal(a.joined, 3); // s1 game, s2 activities, s3 finished quiz
  assert.equal(a.joinPct, 75);
});

test('not started: never used vs last used long ago', () => {
  const r = C.build(data(), C.periodRange('week', NOW), NOW);
  assert.deepEqual(r.notStarted.map(t => t.id).sort(), ['t2', 't3']);
  assert.equal(r.notStarted.find(t => t.id === 't3').last, 0);
  assert.ok(r.notStarted.find(t => t.id === 't2').daysSince >= 3);
});

test('class participation is per class', () => {
  const r = C.build(data(), C.periodRange('last30', NOW), NOW);
  assert.equal(r.classes.find(c => c.id === 'a').pct, 75);
  assert.equal(r.classes.find(c => c.id === 'b').pct, 0);
});

test('weeks before the usage log began say "not enough data", never zero', () => {
  const r = C.build(data(), C.periodRange('week', NOW), NOW);
  assert.equal(r.weeks.length, 8);
  assert.equal(r.weeks[0].active, null);
  assert.equal(r.weeks[0].lessons, null);
  assert.equal(r.weeks[7].known, true);
  const none = data(); none.logSince = 0; none.events = []; none.quizzes = [];
  const rn = C.build(none, C.periodRange('week', NOW), NOW);
  assert.equal(rn.covered, false);
  assert.match(rn.headline.sentence, /Not enough data yet/);
  assert.equal(rn.pointer[0].lessons, null);
});

test('a period fully before the log starts shows null, not 0, for log tools', () => {
  const r = C.build(data(), { ...C.periodRange('week', NOW), from: day(40), to: day(34), prevFrom: day(47), prevTo: day(41) }, NOW);
  const p = r.tools.find(t => t.id === 'pointer');
  assert.equal(p.count, null);
  assert.equal(p.prev, null);
  assert.equal(r.newKnown, false);
});

test('new this period needs the log to start before the period', () => {
  const d = data(); d.logSince = day(40);
  d.events.push({ classId: 'c', tool: 'pointer', when: day(1), by: 'u3', session: 'z1' });
  const r = C.build(d, C.periodRange('last30', NOW), NOW);
  assert.equal(r.newKnown, true);
  assert.ok(r.newTools.some(n => n.teacherId === 't3' && n.tool === 'pointer'));
  assert.equal(C.build(data(), C.periodRange('lastweek', NOW), NOW).newKnown, false); // the log began Dec 5, inside last week
});

test('Quiz Center is per class: quizzes given and whether marks went to Nigri', () => {
  const r = C.build(data(), C.periodRange('last30', NOW), NOW), q = r.quiz.find(t => t.id === 'a');
  assert.equal(q.given, 2);
  assert.equal(q.sent, 1);
});

test('drill-down: start from a tool, a teacher, a class or a boy', () => {
  assert.equal(C.resolveView({}), 'home');
  assert.equal(C.resolveView({ tool: 'pointer' }), 'teachersByTool');
  assert.equal(C.resolveView({ tool: 'shorashim' }), 'studentsByTool');
  assert.equal(C.resolveView({ teacher: 't1' }), 'teacher');
  assert.equal(C.resolveView({ cls: 'a' }), 'class');
  assert.equal(C.resolveView({ cls: 'a', boy: 's1' }), 'boy');
  const r = C.build(data(), C.periodRange('last30', NOW), NOW);
  assert.deepEqual(C.teachersForTool(r, 'pointer').map(t => t.id), ['t1', 't2']);
  assert.deepEqual(C.teachersForTool(r, 'pointer', 'b').map(t => t.id), ['t2']);
  assert.equal(C.fullTable(data(), C.periodRange('last30', NOW)).length, 4, 'one row per teacher and class, and one for the quizzes, which have no teacher recorded');
});

test('boys: Shorashim level is cards learned, scored tools need 3 tries for an average', () => {
  const rows = [
    ...[1, 2, 3].map(n => ({ sid: 's1', classId: 'a', tool: 'shorashim', when: day(n), score: null })),
    ...[80, 90].map((s, i) => ({ sid: 's1', classId: 'a', tool: 'posuk', when: day(i), score: s }))
  ];
  const [b] = C.boySummary([{ id: 's1', name: 'Boy', classId: 'a', className: 'B3 ET' }], rows, C.periodRange('last30', NOW));
  assert.equal(C.levelOf(b, 'shorashim').text, '3 cards learned');
  assert.match(C.levelOf(b, 'posuk').text, /2 tries, not enough/);
  assert.equal(C.levelOf(b, 'chidon').text, 'None yet');
});

test('customize: default cards, show/hide, reorder, bad saved data is ignored', () => {
  const def = C.normalizeLayout(null);
  assert.deepEqual(def.filter(c => c.on).map(c => c.id), ['activity', 'notStarted', 'participation', 'trend']);
  assert.equal(def.length, 8);
  let l = C.moveCard(def, 'trend', -3);
  assert.equal(l[0].id, 'trend');
  l = l.map(c => (c.id === 'quiz' ? { ...c, on: true } : { ...c, on: c.id === 'activity' ? false : c.on }));
  const again = C.normalizeLayout(JSON.parse(JSON.stringify(C.layoutToSave(l))));
  assert.deepEqual(again.map(c => c.id), l.map(c => c.id));
  assert.equal(again.find(c => c.id === 'quiz').on, true);
  assert.equal(again.find(c => c.id === 'activity').on, false);
  assert.equal(C.normalizeLayout({ order: ['nope', 'tools'], hidden: 'x' }).length, 8);
});

test('the dashboard is wired above the three tiles, only for the principal home, never writes to the database', () => {
  const home = fs.readFileSync(path.join(__dirname, '..', 'teacher-home.html'), 'utf8');
  assert.match(home, /id="principalDashboard"/);
  assert.match(home, /principal-dashboard\/dashboard\.js/);
  assert.ok(home.indexOf('id="principalDashboard"') < home.indexOf('id="principalSummary"'));
  assert.match(home, /phStudentReport/); // the three tiles are still there
  assert.match(home, /phUsage/);
  assert.match(home, /phExport/);
  const js = fs.readFileSync(path.join(__dirname, '..', 'principal-dashboard', 'dashboard.js'), 'utf8');
  assert.doesNotMatch(js, /ref\([^)]*\)\.(set|update|remove|push|transaction)\(|\.transaction\(/);
  assert.doesNotMatch(js, /b3UsageLog\/'\s*\+\s*WS\s*\)/); // never reads the whole workspace log: always one class
  assert.match(js, /'b3UsageLog\/' \+ WS \+ '\/' \+ id/);
});

test('usage bars are plain thin progress bars, not pill/toggle-looking, and never clickable', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'principal-dashboard', 'dashboard.js'), 'utf8');
  const track = js.match(/\.pd-track\{([^}]*)\}/)[1];
  const h = Number(track.match(/height:(\d+)px/)[1]);
  assert.ok(h <= 6, 'track must be thin (<= 6px), was ' + h);
  assert.match(track, /pointer-events:none/);
  const r = Number((track.match(/border-radius:(\d+)px/) || [0, 0])[1]);
  assert.ok(r <= 2, 'track must not be pill shaped');
  assert.match(js, /class="pd-track" aria-hidden="true"/);
  assert.doesNotMatch(js, /pd-track[^>]*(role="switch"|data-act=)/);
});

test('Principal Center shows the owner\'s real name, not "Me", in its teacher lists and the Supervised teachers line', () => {
  const fs = require('node:fs'), path = require('node:path');
  const js = fs.readFileSync(path.join(__dirname, '..', 'principal-dashboard', 'dashboard.js'), 'utf8');
  assert.match(js, /S\.teacherDisplayName\(id, name\)/);
  assert.match(js, /name: teacherName\(id, t\.name\), classIds:/, 'teachers of the dashboard cards');
  assert.match(js, /name: teacherName\(id, access\.supervisedTeachers\[id\]\.name\), n:/, 'teacher list');
  const home = fs.readFileSync(path.join(__dirname, '..', 'teacher-home.html'), 'utf8');
  assert.match(home, /B3SchoolScope\.teacherDisplayName\(id,t&&t\.name\)/, 'Supervised teachers line on Principal Home');
  assert.match(home, /school-scope\.js\?v=20261211-ownername/, 'Teacher Home loads the school-scope.js that has the owner\'s name');
  const S = require('../school-scope.js');
  assert.equal(S.teacherDisplayName('x', 'Me'), S.OWNER_NAME);
});

/* ---------- Who really did it (issue 347, Dec 27): the event's own sign-in, never every teacher of the class ---------- */
const shared = () => ({
  classes: [{ id: 'k', name: 'B6 ET', teacherIds: ['uOne', 'uTwo'], studentIds: ['s1'], teacherNames: ['Rabbi One', 'Rabbi Two'] }, { id: 'm', name: 'B7 ET', teacherIds: ['uTwo'], studentIds: ['s2'], teacherNames: ['Rabbi Two'] }],
  teachers: [{ id: 'one', name: 'Rabbi One', uid: 'uOne', classIds: ['k'] }, { id: 'two', name: 'Rabbi Two', uid: 'uTwo', classIds: ['k', 'm'] }],
  people: [{ id: 'one', uid: 'uOne', name: 'Rabbi One' }, { id: 'two', uid: 'uTwo', name: 'Rabbi Two' }, { id: 'own', uid: 'uOwner', name: 'Rabbi Owner' }],
  events: [], quizzes: [], completions: [], logSince: LOG_START
});
const WEEK = C.periodRange('week', NOW), of = (r, id) => r.teachers.find(t => t.id === id), sum = (rows, k) => rows.reduce((n, x) => n + x[k], 0);

test('two teachers share a class, one recorded actor: only he is credited, and the class has it once', () => {
  const d = shared(); d.events = [{ classId: 'k', tool: 'pointer', when: day(1), by: 'uOne', session: 'x' }, { classId: 'k', tool: 'activities', when: day(1), by: 'uOne' }];
  const r = C.build(d, WEEK, NOW), k = r.classes.find(c => c.id === 'k');
  assert.deepEqual([of(r, 'one').total, of(r, 'two').total], [2, 0]);
  assert.equal(of(r, 'two').active, false);
  assert.equal(of(r, 'two').last, 0, 'no invented last use either');
  assert.deepEqual(k.tools, { pointer: 1, activities: 1 });
  assert.deepEqual(k.by.pointer, [{ id: 'one', name: 'Rabbi One', count: 1 }]);
  assert.equal(r.headline.active, 1);
  assert.deepEqual(C.teachersForTool(r, 'pointer', 'k').map(t => t.id), ['one']);
  assert.equal(sum(C.fullTable(d, WEEK), 'pointer'), 1, 'once in the full table');
  assert.deepEqual(r.pointer.map(p => [p.id, p.lessons]), [['one', 1], ['two', 0]]);
});

test('no actor, or a sign-in nobody knows: one class event with teacher unknown, credited to nobody, and the total is kept', () => {
  for (const by of [undefined, '', 'uStranger']) {
    const d = shared(); d.events = [{ classId: 'k', tool: 'pointer', when: day(1), by, session: 'x' }];
    const r = C.build(d, WEEK, NOW);
    assert.deepEqual(r.teachers.map(t => t.total), [0, 0]);
    assert.deepEqual(r.classes.find(c => c.id === 'k').by.pointer, [{ id: '', name: '', count: 1 }]);
    assert.equal(r.tools.find(t => t.id === 'pointer').count, 1);
    assert.deepEqual(C.unknownForTool(r, 'pointer'), [{ id: 'k', name: 'B6 ET', count: 1 }]);
    assert.equal(r.unknown.pointer, 1);
    const rows = C.fullTable(d, WEEK);
    assert.equal(sum(rows, 'pointer'), 1); assert.equal(rows.filter(x => !x.teacherId).length, 1);
    assert.equal(r.weeks[7].lessons, 1); assert.equal(r.weeks[7].active, null, 'the number of teachers is not known, it is not 0');
    assert.deepEqual(r.notStarted.map(t => t.unknownInClasses), [1, 1], 'the list says it is not sure about them');
  }
});

test('a quiz in a shared class is one quiz for the class, not one for each teacher', () => {
  const d = shared(); d.quizzes = [{ id: 'k:q', classId: 'k', when: day(1), nigriSent: true }];
  const r = C.build(d, WEEK, NOW);
  assert.equal(r.tools.find(t => t.id === 'quiz').count, 1);
  assert.equal(sum(r.quiz, 'given'), 1); assert.equal(sum(r.quiz, 'sent'), 1);
  assert.equal(sum(C.fullTable(d, WEEK), 'quiz'), 1);
  assert.deepEqual(r.teachers.map(t => t.total), [0, 0]);
});

test('the owner or a cover who taught the class is named himself, and is not added to the number of teachers', () => {
  const d = shared(); d.events = [{ classId: 'k', tool: 'pointer', when: day(1), by: 'uOwner', session: 'x' }, { classId: 'm', tool: 'pointer', when: day(1), by: 'uOne', session: 'y' }];
  const r = C.build(d, WEEK, NOW);
  assert.deepEqual(r.classes.find(c => c.id === 'k').by.pointer.map(w => w.name), ['Rabbi Owner']);
  assert.equal(r.headline.teachers, 2);
  assert.deepEqual(r.others.map(o => o.name), ['Rabbi Owner']);
  assert.equal(of(r, 'one').tools.pointer, 1, 'covering a class that is not on his list still counts for him');
  assert.deepEqual(C.teachersForTool(r, 'pointer', 'm').map(t => t.id), ['one']);
  assert.equal(sum(C.fullTable(d, WEEK), 'pointer'), 2);
});

test('the dashboard reads sign-ins only from the principal\'s own invitation, and loads the shared matching rule first', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'principal-dashboard', 'dashboard.js'), 'utf8');
  assert.match(js, /'\/teacherInvites\/' \+ inviteId \+ '\/staffSignIns'/);
  assert.doesNotMatch(js, /get\(WSP \+ '\/teacherInvites'\)|get\(WSP \+ '\/teachers'\)/, 'never the whole staff list');
  assert.match(js, /Promise\.all\(\[loadScript\(USAGE_CORE\), staffSignIns\(\)\]\)/);
  assert.match(js, /staffFromSignIns\(/);
  // Viewing as a principal whose sign-in has no claimed invitation: found by email in both reports, or everyone shows as not recorded.
  assert.match(js, /obj\(r\)\.inviteId \|\| \(obj\(r\)\.email && S && S\.inviteKey \? S\.inviteKey\(r\.email\) : viewId\)/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'school-usage-report', 'index.html'), 'utf8'), /preview\.type==='teacher'\?obj\(await get\(WSP\+'\/teachers\/'\+preview\.id\)\)\.inviteId\|\|B3SchoolScope\.inviteKey\(preview\.email\)/);
});
