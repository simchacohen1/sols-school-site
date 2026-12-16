// Regression: Teacher Home showed 16 on Rashi Letters and 4 on Posuk Practice while the tools showed nothing waiting.
// The rule: every red number is exactly what the teacher finds waiting when the tool is opened. One test for each badge: the same data
// goes through Teacher Home's counter and through the REAL code of the tool's own page, and both must give the same number.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const Rules = require('../shared/waiting-rules.js');
const Open = require('../shared/submission-open-core.js');
const C = require('../shared/approval-counts.js');
const W = require('../shared/teacher-home-waiting.js');
const Q = require('../approval-queue.js');
require('../shared/home-tool-registry.js');
const R = globalThis.B3HomeToolRegistry;
globalThis.B3SubmissionOpenCore = Open;
const cut = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return s.slice(a, b); };
const run = (code, ctx) => { vm.createContext(ctx); vm.runInContext(code, ctx); return expr => vm.runInContext(expr, ctx); };

// Teacher Home's real counter, on a stand-in database and stand-in Cloud Functions.
async function home({ db = {}, functions = {}, grants, owner = false, ticked = {}, openConfig, classes = ['A', 'B'] }) {
  const on = {}, handlers = {};
  Object.assign(globalThis, {
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener: (n, f) => { handlers[n] = f; }, removeEventListener() {}, dispatchEvent: () => true, B3ApprovalCounts: C,
    fetch: async (url, init) => { const b = JSON.parse(init.body), f = functions[b.action]; return { ok: !!f, status: f ? 200 : 500, json: async () => (f ? f(b) : {}) }; }
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => ticked[k] || null } });
  const snap = p => ({ val: () => db[p] ?? null });
  let v;
  const api = W.create({ workspaceId: 'ws', projectId: 'p', owner, getToken: async () => 't', openConfig, onChange: x => { v = x; },
    db: { ref: p => ({ on: (_e, f) => { on[p] = f; setTimeout(() => f(snap(p)), 0); }, off() {}, once: async () => snap(p) }) } });
  try {
    api.setClasses(classes.map(id => ({ id, name: id, grants })));
    if (grants['student-rewards']) handlers['b3-prize-pending']({ detail: { count: 1, items: [{ id: 'x', studentId: 'r1' }] } });
    for (let i = 0; i < 200 && v.loading; i++) await new Promise(r => setTimeout(r, 5));
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(v.unknown.filter(u => !/^Bug/.test(u)), []);
    return { of: (key, id) => ((v.line.find(x => x.key === key) || { by: [] }).by.find(c => c.id === id) || { count: 0 }).count, total: key => (v.line.find(x => x.key === key) || { count: 0 }).count };
  } finally { api.destroy(); delete globalThis.localStorage; }
}

test('Rashi Letters: with "Only show items I have opened" ticked, 16 hidden readings are not a red 16', async () => {
  const requests = [...Array.from({ length: 16 }, (_, i) => ({ id: 'r' + i, sendOpen: false })), { id: 'open', sendOpen: true }, { id: 'older-server' }];
  const page = (list, on) => run(cut(read('rashi-letters/teacher.html'), 'function renderRecordings(allRows,recent){', '/* Two tabs.') + cut(read('rashi-letters/teacher.html'), 'let recState=', 'function recMarkedNow()'), {
    B3WaitingRules: Rules, openOnlyPref: () => on, recRows: {}, pendingLegacyIds: [], drawRecTab() {}, document: { getElementById: () => ({ classList: { toggle() {} } }) }, list
  })('renderRecordings(list,[]); recWaitingNow().length');
  for (const on of [false, true]) {
    const h = await home({ grants: { 'rashi-letters': true }, ticked: on ? { b3RashiGradeOpenOnly: '1' } : {}, functions: { 'rashi-list-pending': b => ({ requests: b.classId === 'A' ? requests : requests.slice(0, 16) }) } });
    assert.equal(h.of('rashi', 'A'), page(requests, on)); assert.equal(h.of('rashi', 'A'), on ? 2 : 18);
    assert.equal(h.of('rashi', 'B'), page(requests.slice(0, 16), on), on ? 'nothing on the page: no red number' : '');
  }
  assert.ok(read('rashi-letters/teacher.html').includes("const OPEN_ONLY_KEY='" + Rules.OPEN_ONLY.rashi + "'"), 'the same saved box');
});

test('Posuk Practice: the same box, the number on the Marking tab and the list all agree with Teacher Home', async () => {
  const html = read('record_pesukim/teacher.html');
  const subs = { s1: { a: { id: 'a', status: 'pending', posukKeys: ['Noach_6_9'] }, b: { id: 'b', status: 'pending', selectionKey: 'Vayeira_18_1-3' }, c: { id: 'c', status: 'gold' } },
    s2: { d: { id: 'd', status: 'pending', posukKeys: ['Noach_6_9'] }, e: { status: 'pending' }, f: { id: 'f', status: 'deleted' } } };
  const answer = { all: false, rules: [{ rule: 'p:Vayeira_18' }], students: { s2: { all: true, rules: [] } } };
  const site = { manageClassAccessAction: async () => answer };
  const page = async on => {
    const count = { textContent: '' };
    const ev = run(cut(html, 'async function refreshWaitingBadge(){', 'async function openStartTab') + cut(html, 'function loadOpenConfigForGrading', '/* ---------- Marking list: one place') + 'let gradeView={sid:""};let gradeData;' + cut(html, 'function gradeShownByOpenFilter(s){', '/* Earlier:'), {
      window: { B3SiteSettings: site }, B3WaitingRules: Rules, B3SubmissionOpenCore: Open, openOnlyPref: () => on, subs, B3PosukGradingQueue: { submissionsPath: 'x', isPending: s => !!(s && s.id && s.status === 'pending') },
      markingScopeClassIds: async () => ['A'], scopedRosterSnapshot: async () => ({ val: () => ({ s1: { classId: 'A' }, s2: { classId: 'A' } }) }), scopedStudentData: async () => ({ val: () => subs }), document: { getElementById: () => count } });
    const badge = await ev('refreshWaitingBadge()');
    await ev("(async()=>{gradeData={roster:{s1:{classId:'A'},s2:{classId:'A'}},openConfigs:{A:await loadOpenConfigForGrading('A')},items:Object.entries(subs).flatMap(([sid,o])=>Object.values(o).filter(s=>s.id).map(s=>({sid,...s})))}})()");
    assert.equal(ev('gradeWaiting().length'), badge, 'the tab number is the list'); return badge;
  };
  for (const on of [false, true]) {
    const h = await home({ classes: ['A'], grants: { 'posuk-practice-scroll': true }, ticked: on ? { b3PosukGradeOpenOnly: '1' } : {}, openConfig: id => Rules.loadPosukOpen(site, id),
      db: { 'b3Games/workspaces/ws/classes/A/members': { s1: {}, s2: {} }, 'posukPractice/submissions/s1': subs.s1, 'posukPractice/submissions/s2': subs.s2 } });
    assert.equal(h.of('posuk', 'A'), await page(on)); assert.equal(h.total('posuk'), on ? 2 : 3);
  }
  assert.ok(html.includes("const OPEN_ONLY_KEY = '" + Rules.OPEN_ONLY.posuk + "'"));
  // Opened for one class, the owner's saved "all classes" switch does not bring in every other class.
  const scope = (q, ticked) => run(cut(html, 'let markingAllTicked=false;', '// MY classes: a teacher') + 'markingAllTicked=ticked;', { teacherAccess: { role: 'admin' }, markingAllClassesPref: () => true, markingViewRequested: false, requestedTeacherClass: q, ticked })('markingAllClassesOn()');
  assert.equal(scope('et', false), false); assert.equal(scope('et', true), true); assert.equal(scope('', false), true);
});

const requests = [
  { id: 'c1', source: 'chazara', status: 'pending', practiceStudentId: 's1' }, { id: 'c2', source: 'chazara', status: 'approved', practiceStudentId: 's1' },
  { id: 'auto', source: 'reading100', status: 'pending', practiceStudentId: 's1' }, { id: 'old', source: 'shorashim-recording', status: 'pending', practiceStudentId: 's1', eventId: 'e1' },
  { id: 'lost', source: 'shorashim-no-hints', status: 'pending', practiceStudentId: 's2', eventId: 'e9', createdAt: 5 }
];
test('Chazara: the page list and the red number', async () => {
  const ctx = { $: () => ({ classList: { add() {}, remove() {} } }), auth: { currentUser: {} }, pendingPointRequests: {}, loadedPointRequests: {}, teacherScope: { selected: 'A', classes: { A: {} } }, scopeGeneration: 1, setApprovalStatus() {}, renderApprovals() {}, sweepAutomaticPoints() {}, console,
    window: { FunTorahTeacherScope: { recordAllowed: () => true }, FunTorahApprovalQueue: Q }, teacherApi: async () => ({ requests: requests.filter(r => r.status === 'pending') }) };
  const ev = run(cut(read('chazara/teacher.html'), 'async function loadApprovals(){', 'let automaticSweepRunning'), ctx); await ev('loadApprovals()');
  const h = await home({ grants: { chazara: true }, classes: ['A'], functions: { 'list-chazara-pending': () => ({ requests }) } });
  assert.equal(h.of('chazara', 'A'), Object.keys(ctx.pendingPointRequests).length); assert.equal(h.of('chazara', 'A'), 1);
});

test('Shorashim: the Recordings list follows the server: old marks and other classes never count, a lost one is shown; the tile opens that list', async () => {
  const js = read('shorashim/teacher.js'), badge = { classList: { toggle() {} } };
  const ctx = { $: id => (id === 'recordingsBadge' ? badge : { innerHTML: '' }), B3WaitingRules: Rules, console, esc: String, recordingModeLabel: () => '', recordingPoints: () => 2, recordingTime: () => '',
    shorashimTeacherPointsAction: async b => (assert.equal(b.action, 'list-chazara-pending'), { requests }),
    shorashimRecordingRows: [{ studentId: 's1', eventId: 'e1', pointRequestId: 'old' }, { studentId: 's1', eventId: 'e2', pointRequestId: 'handled', status: 'pending' }, { studentId: 'other-class', eventId: 'e3', pointRequestId: 'x' }, { studentId: 's1', eventId: 'e4', pointRequestId: 'y', pointRequestStatus: 'approved' }] };
  await run(cut(js, 'async function markShorashimWaiting(){', 'async function teacherRewardsToken'), ctx)('markShorashimWaiting()');
  const h = await home({ grants: { shorashim: true }, classes: ['A'], functions: { 'list-chazara-pending': () => ({ requests }) } });
  assert.equal(String(h.of('shorashim', 'A')), badge.textContent); assert.equal(badge.textContent, '2');
  assert.ok(ctx.shorashimRecordingRows.slice(0, 2).every(Rules.isShorashimWaiting), 'what waits is on top');
  assert.equal(ctx.shorashimRecordingRows.length, 5, 'nothing is dropped from the list');
  assert.deepEqual([...Rules.SHORASHIM], [...Q.SHORASHIM_SOURCES]);
  assert.match(js, /await markShorashimWaiting\(\);/);
  // The everyday Shorashim page has no recordings, so a tile with a number goes to the page that has them.
  const tile = R.groups.flatMap(g => g.tiles).find(t => t.id === 'shorashim');
  assert.equal(W.waitHref('shorashim', R.withClass(tile.teacherHref || tile.href, 'A')), 'shorashim/teacher.html?tab=recordings&class=A');
});

test('Student Rewards: the Prize Store number and its list, for the class, also for the owner who can open every class', async () => {
  const js = read('student-rewards/teacher.js');
  const data = { classes: { b3_A: { id: 'b3_A', name: 'A', b3ClassId: 'A' }, b3_B: { id: 'b3_B', name: 'B', b3ClassId: 'B' } }, students: {}, rewards: {}, enrollments: { b3_A: { r1: true }, b3_B: { r2: true }, b3_other: { r3: true } },
    redemptionsByStudent: { r1: { p1: { status: 'pending' }, p2: { status: 'ready' }, p3: { status: 'collected' } }, r2: { p4: { status: 'pending' }, p5: { status: 'pending' } }, r3: { p6: { status: 'pending' } } },
    refundRequests: { r1: { q1: { status: 'processing' }, q2: { status: 'approved' } }, r3: { q3: { status: 'pending' } } } };
  const page = (id, teacherMode) => {
    const ev = run(cut(js, 'function getRedemptions(){', 'function getActivityPointRequests(){') + cut(js, '// What waits in the Prize Store', 'function pendingCount(){') + cut(js, 'function pendingRefundRequests(boys){', 'function refundItemInfo') + cut(js, 'function waitingStoreHTML(){', 'function prizeClassesLine'), {
      state: { root: teacherMode ? { ...data, redemptionsByStudent: { r1: data.redemptionsByStudent.r1, r2: data.redemptionsByStudent.r2 } } : data, classId: 'b3_' + id, teacherMode }, B3WaitingRules: Rules, timeMs: () => 0, esc: String, cls: () => ({ name: id }), waitingBuyRow: x => '<row-' + x.item.status + '>', refundRequestRow: () => '<row-refund>', safeColor: () => '', prizePill: () => '', prizeState: () => '', initials: () => '', when: () => '' });
    const n = ev('waitingStoreCount()'), html = ev('waitingStoreHTML()');
    assert.equal(Number(/class="queue-count">(\d+)</.exec(html)[1]), n, 'the number over the list is the number in the menu');
    assert.equal((html.split('<details')[0].match(/<row-(pending|refund)>/g) || []).length, n, 'and as many rows'); return n;
  };
  const db = { 'studentRewards/refundRequests': data.refundRequests };
  for (const [k, v] of Object.entries(data.enrollments)) db['studentRewards/enrollments/' + k] = v;
  for (const [k, v] of Object.entries(data.redemptionsByStudent)) db['studentRewards/redemptionsByStudent/' + k] = v;
  const own = { enrollments: { b3_A: { r1: true }, b3_B: { r2: true } }, redemptionsByStudent: { r1: data.redemptionsByStudent.r1, r2: data.redemptionsByStudent.r2 } };
  for (const owner of [true, false]) {
    const h = await home({ owner, db, grants: { 'student-rewards': true }, functions: { load: () => ({ root: own }) } });
    for (const id of ['A', 'B']) assert.equal(h.of('rewards', id), page(id, !owner), (owner ? 'owner ' : 'teacher ') + id);
    assert.equal(h.total('rewards'), owner ? 4 : 3, 'another teacher\'s class is never counted');
  }
  assert.match(W.waitHref('student-rewards', 'student-rewards/teacher.html?class=A'), /\?class=A&tab=Prize%20Store$/);
});

test('Homework: the server count on the badge is the "waiting" list on the page', async () => {
  const work = [
    { id: 'a1', publicationState: 'published', students: { s1: { status: 'submitted' }, s2: { status: 'approved' }, s3: { status: 'assigned' }, s4: { status: 'approved', checkedAt: 5, approvedAt: 5, files: [{ id: 'f', at: 9, createdAt: 9, uploadedAt: 9 }] } } },
    { id: 'a2', publicationState: 'draft', students: { s1: { status: 'submitted' } } },
    { id: 'a3', publicationState: 'published', autoDone: true, students: { s1: { status: 'in_progress', files: [{ id: 'f' }] }, s2: { status: 'approved', files: [{ id: 'f' }] }, s3: { status: 'assigned' },
      // Sent back: what he sent before does not wait again (s4); a new photo after that does (s5).
      s4: { status: 'returned', files: [{ id: 'old' }], handIns: [{ fileIds: ['old'], voiceIds: [] }] },
      s5: { status: 'returned', files: [{ id: 'old' }, { id: 'new' }], handIns: [{ fileIds: ['old'], voiceIds: [] }] } } }];
  // A photo sent after he was Done waits too; the server tells the page so with newFiles.
  const HF = require('../backend/functions/homework-files-core.cjs');
  work.forEach(a => Object.values(a.students).forEach(s => { s.newFiles = HF.newFilesSinceDone(s); }));
  assert.equal(work[0].students.s4.newFiles, true);
  const server = {}, html = read('assignment-center/teacher.html');
  vm.createContext(server); vm.runInContext(cut(read('backend/functions/homework-core.cjs'), 'const handInsOf = ', 'const publicHandIns = ') + cut(read('backend/functions/homework-core.cjs'), 'const sentWork = ', '// Simple assignments (def.autoDone)'), Object.assign(server, { HF, has: (o, k) => Object.prototype.hasOwnProperty.call(o, k), publicationState: a => a.publicationState }));
  const assignments = work.map(a => ({ ...a, counts: { waiting: vm.runInContext('(a => Object.values(a.students).filter(s => isWaiting(a, s)).length)', server)(a) } }));
  const line = n => html.split('\n').find(l => l.startsWith('function ' + n + '('));
  const page = run(['pubOf', 'isWaiting', 'sentAt', 'sentWork'].map(line).filter(Boolean).join('\n') + '\n' + cut(html, 'function waitingList(){', 'function drawWaitingCount'), { H: require('../assignment-center/homework-common.js'), state: { data: { assignments: work } } })('waitingList().length');
  const h = await home({ classes: ['A'], grants: { homework: true }, functions: { teacherList: () => ({ assignments }), dmUnread: () => ({ unread: 0 }) } });
  assert.equal(h.of('homework', 'A'), page); assert.equal(page, 4);
});

test('Messages: chats and older class messages, only the owner\'s own classes', async () => {
  const html = read('assignment-center/teacher.html'), V = require('../owner-teacher-view.js');
  const inbox = { groups: [{ id: 'A', contacts: [{ unread: 2 }, {}] }, { id: 'other', contacts: [{ unread: 9 }] }], unread: 11 };
  const list = { assignments: [], students: { s1: {} }, messages: { s1: [{ role: 'student', unread: true }, { role: 'teacher', unread: true }, { role: 'student' }], left: [{ role: 'student', unread: true }] } };
  const ev = run('var ownClassIds=null;' + html.split('\n').find(l => l.startsWith('var dmOnly=')) + cut(html, 'async function dmApi(body){', 'var Msgs='), { location: { search: '?view=messages&class=A&own=A' }, window: { B3WaitingRules: Rules, B3OwnerTeacherView: V }, api: async b => (b.action === 'dmInbox' ? inbox : { unread: 11 }) });
  const page = (await ev("dmApi({action:'dmUnread'})")).unread + Rules.oldMessages(list);
  const h = await home({ owner: true, classes: ['A'], grants: { homework: true }, functions: { teacherList: () => list, dmUnread: () => ({ unread: 11 }), dmInbox: () => inbox } });
  assert.equal(h.of('messages', 'A'), page); assert.equal(page, 3);
  assert.ok(html.includes('legacyUnread=window.B3WaitingRules.oldMessages({students:students,messages:threads});'));
  const homePage = read('teacher-home.html'); assert.ok(homePage.includes("ownOnly(R.withClass('assignment-center/teacher.html',id))"));
});

test('Bug reports: the list opens on exactly what is counted, for a teacher and for the owner', async () => {
  const reports = [{ classId: 'A', status: 'pending_teacher' }, { classId: 'A', status: 'forwarded' }, { classId: 'A', status: 'resolved' }, { classId: 'B', status: 'pending_teacher' }, { classId: 'other', status: 'pending_teacher' }];
  const page = (owner, search, list) => run(cut(read('bug-reports/index.html'), "let user=null,role=''", 'async function call(body){') + "role=r;filter='waiting';", { window: { B3WaitingRules: Rules }, params: new URLSearchParams(search), location: { search }, r: owner ? 'owner' : 'teacher', reports2: list })('reports2.filter(shown).length');
  for (const owner of [true, false]) {
    const list = owner ? reports : reports.slice(0, 4); // the server gives a teacher the own classes only
    const h = await home({ owner, grants: {}, functions: { list: () => ({ reports: list }) } });
    assert.equal(h.total('bugs'), page(owner, '?view=waiting' + (owner ? '&own=A,B' : ''), list)); assert.equal(h.total('bugs'), owner ? 3 : 2);
    for (const id of ['A', 'B']) assert.equal(h.of('bugs', id), page(owner, '?view=waiting&class=' + id + (owner ? '&own=A,B' : ''), list));
  }
});

test('every badge on Teacher Home has its test here, and every page loads the shared rules', () => {
  assert.deepEqual(W.ITEMS.map(i => i.key).sort(), ['bugs', 'chazara', 'homework', 'messages', 'posuk', 'rashi', 'rewards', 'shorashim'], 'a new badge needs its own test in this file');
  for (const f of ['teacher-home.html', 'rashi-letters/teacher.html', 'record_pesukim/teacher.html', 'shorashim/teacher.html', 'student-rewards/teacher.html', 'bug-reports/index.html', 'assignment-center/teacher.html']) assert.match(read(f), /shared\/waiting-rules\.js/, f);
});
