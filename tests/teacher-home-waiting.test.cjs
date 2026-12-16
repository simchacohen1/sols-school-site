// Regression: Teacher Home shows what is waiting for the teacher in ALL of the teacher's OWN classes, whichever class is picked:
// red totals on the tiles / menu and one line that names the class ("Posuk ET 3 · WT 1"). "All classes" shows each class's own
// counts. The owner and a principal never get the whole school. Counts change by themselves.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const W = require('../shared/teacher-home-waiting.js');
const C = require('../shared/approval-counts.js');
const Rules = require('../shared/waiting-rules.js');
const L = require('../shared/teacher-home-layout.js');
require('../shared/home-tool-registry.js');
const R = globalThis.B3HomeToolRegistry;
const ALL = { homework: true, 'posuk-practice-scroll': true, 'rashi-letters': true, chazara: true, shorashim: true, 'student-rewards': true };
const until = async ok => { for (let i = 0; i < 200 && !ok(); i++) await wait(10); };
const wait = ms => new Promise(r => setTimeout(r, ms));

test('counting: only this class, only what is still waiting', () => {
  assert.equal(W.pendingCount({ a: { id: 'a', status: 'pending' }, b: { id: 'b', status: 'graded' }, c: { status: 'pending' } }), 1);
  const bugs = { reports: [{ classId: 'A', status: 'pending_teacher' }, { classId: 'A', status: 'forwarded' }, { classId: 'B', status: 'pending_teacher' }, { classId: 'A', status: 'resolved' }] };
  assert.equal(W.bugCount(bugs, 'A', false), 1, 'a report already sent on no longer waits for the teacher');
  assert.equal(W.bugCount(bugs, 'A', true), 2, 'the owner also handles the ones sent on');
  assert.equal(W.bugCount({}, 'A', true), null);
  const inbox = { groups: [{ id: 'A', contacts: [{ unread: 2 }, { unread: 0 }, {}] }, { id: 'B', contacts: [{ unread: 5 }] }] };
  assert.equal(W.messageCount(inbox, 'A'), 2); assert.equal(W.messageCount(inbox, 'B'), 5); assert.equal(W.messageCount(null, 'A'), null);
  assert.equal(Rules.purchases({ s1: { a: { status: 'pending' }, b: { status: 'ready' }, c: {} }, s2: { d: { status: 'pending' } } }, { s1: true }).length, 1);
  assert.equal(Rules.refunds({ s1: { a: { status: 'pending' }, b: { status: 'approved' }, c: { status: 'processing' } }, s2: { d: { status: 'pending' } } }, { s1: true }).length, 2);
});

const two = (g = ALL, g2 = g) => [{ id: 'et', name: 'B3 ET', grants: g }, { id: 'wt', name: 'B3 WT', grants: g2 }];
const none = { homework: 0, posuk: 0, rashi: 0, chazara: 0, shorashim: 0, rewards: 0, messages: 0, bugs: 0 };
const words = v => v.line.map(x => x.label + ' ' + x.by.map(c => c.tag + ' ' + c.count).join(' · '));

test('view: every own class on the line with its tag; the tiles and the Approvals count show the total', () => {
  const v = W.view(two(), { et: { ...none, homework: 7, posuk: 3, messages: 4 }, wt: { ...none, posuk: 1, chazara: 1, rewards: 2, bugs: 1 } });
  assert.deepEqual(words(v), ['Homework ET 7', 'Posuk ET 3 · WT 1', 'Chazara WT 1', 'Rewards WT 2', 'Messages ET 4', 'Bug reports WT 1']);
  assert.deepEqual(v.tiles, { 'posuk-practice-scroll': 4, chazara: 1, 'student-rewards': 2 });
  assert.deepEqual(v.side.homework.map(x => [x.key, x.count]), [['homework', 7], ['messages', 4]]);
  assert.equal(v.approvals, 14, 'messages and bug reports are not approvals');
  assert.deepEqual([v.loading, v.unknown], [false, []]);
  // "All classes": each card has its own class's numbers.
  assert.deepEqual(v.byClass.et.tiles, { 'posuk-practice-scroll': 3 }); assert.equal(v.byClass.et.total, 14); assert.equal(v.byClass.et.approvals, 10);
  assert.deepEqual(v.byClass.wt.tiles, { 'posuk-practice-scroll': 1, chazara: 1, 'student-rewards': 2 }); assert.equal(v.byClass.wt.total, 5);
});
test('view: a boy in two of the classes is counted once in the total, and in both class numbers', () => {
  const v = W.view(two(), { '*': { posuk: 4 }, et: { ...none, posuk: 3 }, wt: { ...none, posuk: 3 } });
  assert.deepEqual(words(v), ['Posuk ET 3 · WT 3']); assert.equal(v.tiles['posuk-practice-scroll'], 4);
  // A total that has not caught up yet is never shown next to bigger class numbers.
  assert.equal(W.view(two(), { '*': { posuk: 1 }, et: { ...none, posuk: 3 }, wt: none }).tiles['posuk-practice-scroll'], 3);
});
test('view: a count that could not load is named with its class, never shown as "nothing waiting"', () => {
  const hw = { homework: true }, ok = { homework: 0, messages: 0, bugs: 0 };
  let v = W.view(two(hw), { et: ok, wt: { ...ok, homework: null } });
  assert.deepEqual(v.unknown, ['Homework (WT)']); assert.deepEqual(v.line, []); assert.equal(v.loading, false);
  v = W.view(two(hw), { et: { ...ok, homework: null }, wt: { ...ok, homework: null } });
  assert.deepEqual(v.unknown, ['Homework']);
  assert.equal(W.view(two(hw), { et: ok, wt: { messages: 0, bugs: 0 } }).loading, true, 'one class has not answered yet');
});
test('view: tools a class does not have are never counted for it', () => {
  assert.deepEqual(W.itemsFor({}).map(i => i.key), ['bugs']);
  assert.deepEqual(words(W.view(two({}, { homework: true }), { et: { bugs: 0, homework: 5 }, wt: { bugs: 0, homework: 2, messages: 0 } })), ['Homework WT 2']);
});
test('own classes only: a principal never gets the supervised teachers\' classes; a teacher and the owner get theirs', () => {
  const principal = { role: 'teacher', accountType: 'principal', supervisedTeachers: { t1: { classIds: { a: true, b: true } }, t2: { classIds: { c: true } } } };
  assert.deepEqual(W.ownClasses(['a', 'b', 'c'], principal), []);
  assert.deepEqual(W.ownClasses(['a', 'b', 'c', 'mine'], principal), ['mine']);
  assert.deepEqual(W.ownClasses(['a', 'b'], { role: 'teacher', accountType: 'teacher', supervisedTeachers: {} }), ['a', 'b']);
  assert.deepEqual(W.ownClasses(['et', 'wt'], { role: 'admin' }), ['et', 'wt']);
  const html = read('teacher-home.html');
  assert.ok(html.includes('readOwnClasses(db,WS,user)'), "the owner's page lists only the classes the owner teaches");
  assert.ok(html.includes("(access.role!=='admin'||ownerHome)?B3TeacherHomeWaiting.ownClasses(ids,access):[]"));
});
test('a tap on a red number: straight in when only the picked class has work, otherwise the teacher picks the class', () => {
  const v = W.view(two(), { et: { ...none, posuk: 3, homework: 2 }, wt: { ...none, posuk: 1, chazara: 5 } });
  const et = { id: 'et', name: 'B3 ET' }, pick = (h, c) => { const l = W.choices(v, h, c); return l && l.map(x => x.id + ' ' + x.count); };
  assert.equal(pick('homework', et), null);
  assert.deepEqual(pick('posuk-practice-scroll', et), ['et 3', 'wt 1']);
  assert.deepEqual(pick('chazara', et), ['wt 5', 'et 0'], 'never moved to the other class without asking');
  assert.equal(pick('student-rewards', et), null, 'nothing waiting: the tile is a plain link');
  assert.equal(W.choices(null, 'homework', et), null);
});
test('every badge has a real tile or menu item, and every link a real page', () => {
  for (const i of W.ITEMS) {
    if (i.tile) assert.ok(L.TILES.some(t => t.id === i.tile), i.tile);
    if (i.side) assert.ok(L.SIDE.includes(i.side), i.side);
    assert.ok(i.tile || i.side);
    assert.ok(fs.existsSync(path.join(root, i.href.split('?')[0])), i.href);
    assert.match(R.withClass(i.href, 'et'), /[?&]class=et$/);
  }
  const hw = read('assignment-center/teacher.html');
  assert.ok(hw.includes("v==='assignments'") && hw.includes("v==='messages'") && hw.includes('load().then(openAskedView)'));
});

// A small stand-in for the page: a database with live listeners, and the Cloud Functions.
function world({ functions = {} } = {}) {
  const on = {}, handlers = {}, calls = [];
  const db = { data: {}, set(p, v) { db.data[p] = v; (on[p] || []).forEach(f => f({ val: () => v })); },
    listening: () => Object.keys(on).filter(p => on[p].length),
    ref: p => ({ on(_e, f) { (on[p] = on[p] || []).push(f); setTimeout(() => (on[p] || []).includes(f) && f({ val: () => db.data[p] ?? null }), 0); }, off(_e, f) { on[p] = (on[p] || []).filter(x => x !== f); },
      once: async () => ({ val: () => db.data[p] ?? null }) }) };
  Object.assign(globalThis, {
    document: { hidden: false, addEventListener: (n, f) => { handlers[n] = f; }, removeEventListener() {} },
    addEventListener: (n, f) => { handlers[n] = f; }, removeEventListener() {}, dispatchEvent: () => true, B3ApprovalCounts: C,
    fetch: async (url, init) => { const fn = url.split('/').pop(), body = JSON.parse(init.body); calls.push(fn + ':' + body.action + ':' + (body.classId || '')); const f = functions[fn + ':' + body.action]; if (!f) return { ok: false, status: 500, json: async () => ({}) }; return { ok: true, json: async () => f(body) }; }
  });
  return { db, handlers, calls };
}
const fns = {
  'homeworkPortal:teacherList': b => ({ assignments: [{ counts: { waiting: b.classId === 'A' ? 7 : 1 } }] }),
  'homeworkPortal:dmUnread': () => ({ unread: 3 }),
  'homeworkPortal:dmInbox': () => ({ groups: [{ id: 'A', contacts: [{ unread: 1 }] }, { id: 'B', contacts: [{ unread: 2 }] }] }),
  'bugReport:list': () => ({ reports: [{ classId: 'B', status: 'pending_teacher' }] }),
  'studentRewardsTeacher:load': () => ({ root: { enrollments: { b3_A: { r1: true }, b3_B: { r2: true } }, redemptionsByStudent: { r1: { p1: { status: 'pending' }, p2: { status: 'pending' }, given: { status: 'collected' } }, r2: { p3: { status: 'pending' } } } } })
};
const seed = db => {
  db.data['b3Games/workspaces/ws/classes/A/members'] = { s1: { active: true }, s2: { active: true }, gone: { active: false } };
  db.data['b3Games/workspaces/ws/classes/B/members'] = { s3: { active: true } };
  db.data['posukPractice/submissions/s1'] = { x: { id: 'x', status: 'pending' } };
  db.data['posukPractice/submissions/s3'] = { y: { id: 'y', status: 'pending' }, z: { id: 'z', status: 'pending' } };
};
const grants = { homework: true, 'posuk-practice-scroll': true, 'student-rewards': true };
const show = v => v.line.map(x => x.label + ' ' + x.count).join(' · ');

const AB = (g = grants) => [{ id: 'A', name: 'B3 A', grants: g }, { id: 'B', name: 'B3 B', grants: g }];
const prize3 = { detail: { count: 3, items: [{ studentId: 'r1' }, { studentId: 'r2' }, { studentId: 'r1' }] } };

test('live: both classes are counted at once, change by themselves, and picking another class asks for nothing', async () => {
  const w = world({ functions: fns }); seed(w.db);
  let last;
  const api = W.create({ db: w.db, workspaceId: 'ws', projectId: 'p', owner: false, getToken: async () => 't', onChange: v => { last = v; } });
  try {
    api.setClasses(AB());
    w.handlers['b3-prize-pending'](prize3);
    await until(() => !last.loading);
    assert.deepEqual(words(last), ['Homework A 7 · B 1', 'Posuk A 1 · B 2', 'Rewards A 2 · B 1', 'Messages A 1 · B 2', 'Bug reports B 1']);
    assert.deepEqual(last.tiles, { 'posuk-practice-scroll': 3, 'student-rewards': 3 });
    for (const once of ['homeworkPortal:dmUnread:', 'homeworkPortal:dmInbox:', 'bugReport:list:', 'studentRewardsTeacher:load:']) assert.equal(w.calls.filter(c => c === once).length, 1, once + ' is asked once for all classes');
    const asked = w.calls.length;
    api.setClasses(AB({ ...grants }));
    assert.equal(w.calls.length, asked, 'the same classes again ask nothing again');
    w.db.set('posukPractice/submissions/s2', { n: { id: 'n', status: 'pending' } });
    assert.equal(last.tiles['posuk-practice-scroll'], 4, 'a new recording shows at once'); assert.equal(last.byClass.A.tiles['posuk-practice-scroll'], 2);
    w.db.set('posukPractice/submissions/s3', { y: { id: 'y', status: 'graded' }, z: { id: 'z', status: 'pending' } });
    assert.ok(words(last).includes('Posuk A 2 · B 1'), 'a marked recording leaves at once');
    assert.equal(await api.when('posuk', 'A'), 2); assert.equal(await api.when('posuk', 'B'), 1);
    assert.equal(api.when('posuk', 'other'), undefined, 'a class that is not counted is never waited for');
    // A boy who joins the second class too: in both class numbers, once in the total, and listened to once.
    w.db.set('b3Games/workspaces/ws/classes/B/members', { s3: { active: true }, s2: { active: true } });
    await wait(5);
    assert.ok(words(last).includes('Posuk A 2 · B 2')); assert.equal(last.tiles['posuk-practice-scroll'], 3);
    assert.equal(w.db.listening().filter(p => p.endsWith('/s2')).length, 1);
    assert.ok(!w.db.listening().some(p => /classes$/.test(p)), 'the whole class list is never read (a regular teacher may not)');
    api.setClasses([]);
    assert.deepEqual(w.db.listening(), []);
  } finally { api.destroy(); }
});

test('live: a teacher with one class', async () => {
  const w = world({ functions: fns }); seed(w.db);
  let last;
  const api = W.create({ db: w.db, workspaceId: 'ws', projectId: 'p', owner: false, getToken: async () => 't', onChange: v => { last = v; } });
  try {
    api.setClasses(AB().slice(0, 1));
    w.handlers['b3-prize-pending'](prize3);
    await until(() => !last.loading);
    assert.equal(last.classes, 1); assert.equal(show(last), 'Homework 7 · Posuk 1 · Rewards 2 · Messages 1');
  } finally { api.destroy(); }
});

test('live: the owner also sees refund requests, per own class; a later failed check keeps the last number', async () => {
  const w = world({ functions: { ...fns } }); seed(w.db);
  w.db.data['studentRewards/enrollments/b3_A'] = { r1: true };
  w.db.data['studentRewards/enrollments/b3_B'] = { r2: true };
  w.db.data['studentRewards/refundRequests'] = { r1: { a: { status: 'pending' } }, r2: { b: { status: 'pending' }, c: { status: 'pending' } }, other: { d: { status: 'pending' } } };
  let last;
  const api = W.create({ db: w.db, workspaceId: 'ws', projectId: 'p', owner: true, getToken: async () => 't', onChange: v => { last = v; } });
  try {
    api.setClasses(AB());
    w.handlers['b3-prize-pending']({ detail: { count: 0, items: [] } });
    await until(() => !last.loading);
    assert.ok(words(last).includes('Rewards A 1 · B 2'), 'a refund from another teacher\'s class is not counted');
    assert.equal(last.tiles['student-rewards'], 3);
    assert.ok(!w.calls.includes('studentRewardsTeacher:load:'), 'the owner never loads the whole rewards record for this');
    fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    api.refresh(); await wait(40);
    assert.match(show(last), /Homework 8/); assert.deepEqual(last.unknown, []);
  } finally { api.destroy(); }
});

test('the Approvals pop-up uses the same Posuk and Rewards numbers as the badges', async () => {
  world();
  const out = C.load({ grants: { 'posuk-practice-scroll': true, 'student-rewards': true }, classId: 'A', projectId: 'p', getToken: () => 't', posuk: Promise.resolve(4), rewards: Promise.resolve(2) });
  assert.equal(await out['posuk-practice-scroll'], 4); assert.equal(await out['student-rewards'], 2);
});

test('Teacher Home wiring: one line with its own row, no second (all-classes) badges, nothing while viewing as another teacher', () => {
  const html = read('teacher-home.html'), css = read('teacher-home.css'), ui = read('teacher-home-ui.js');
  assert.ok(ui.includes('[data-admin="bug-reports"]'), "the owner's Bug reports item in the Admin list gets its count too");
  assert.ok(html.indexOf('id="thWaiting"') < html.indexOf('id="weeklyMarksNote"') && html.includes('id="thWaiting"'));
  assert.ok(html.includes('Waiting for you:'));
  assert.equal(html.split('setWaitingClasses(user,ownRows());').length - 1, 2, 'one class picked and "All classes" both count every own class');
  assert.ok(html.includes('setWaitingClasses(user,[]);'), 'the Principal Home counts nothing');
  assert.ok(ui.includes('if (st.overview) paintOverview(w);'), 'the "All classes" cards show their counts');
  assert.ok(html.includes("const uid=!previewActive&&user&&user.uid||'';"));
  assert.ok(!html.includes('teacher-home-unread.js') && !html.includes('data-prize-badge-host'), 'the old all-classes counts are gone from this page');
  assert.match(read('prize-alerts.js'), /if \(window\.B3TeacherHomeWaiting\) return;/);
  assert.ok(ui.includes('drawDrawer(); paintWaiting(); fit();'), 'badges are painted before the tiles are fitted to the screen');
  assert.match(css, /\.th-badge\{[^}]*background:#dc2626/);
  assert.match(css, /body\.th\.editing \.th-waiting\{display:none\}/);
});

test('a count never squeezes the picture: the count column has a fixed width, not one that grows with the tool name', () => {
  assert.match(read('teacher-home.css'), /\.has-wait\{display:grid;grid-template-columns:[^;]*minmax\(var\(--badge-w,22px\),1fr\)/);
});
