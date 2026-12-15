// Regression: Teacher Home shows what is waiting for the teacher in the SELECTED class: a red count on each tile / menu item
// and one line "Waiting for you: Homework 7 · Posuk 3 · Rewards 2". Counts are per class and change by themselves.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const W = require('../shared/teacher-home-waiting.js');
const C = require('../shared/approval-counts.js');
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
  const pending = { count: 3, items: [{ studentId: 's1' }, { studentId: 's2' }, { studentId: 's1' }] };
  assert.equal(W.prizeCount(pending, { s1: true }), 2);
  assert.equal(W.prizeCount({ count: 0, items: [] }, null), 0);
  assert.equal(W.prizeCount({ count: 25, items: pending.items }, { s1: true }), null, 'a cut-off list is never trusted');
  assert.equal(W.purchasesIn({ s1: { a: { status: 'pending' }, b: { status: 'collected' }, c: {} }, s2: { d: { status: 'pending' } } }, { s1: true }), 2);
  assert.equal(W.refundCount({ s1: { a: { status: 'pending' }, b: { status: 'approved' }, c: { status: 'processing' } }, s2: { d: { status: 'pending' } } }, { s1: true }), 2);
});

test('view: badges, the line, and the Approvals total, each item counted once', () => {
  const v = W.view(ALL, { homework: 7, posuk: 3, rashi: 0, chazara: 1, shorashim: 0, rewards: 2, messages: 4, bugs: 1 });
  assert.deepEqual(v.line.map(x => x.label + ' ' + x.count), ['Homework 7', 'Posuk 3', 'Chazara 1', 'Rewards 2', 'Messages 4', 'Bug reports 1']);
  assert.deepEqual(v.tiles, { 'posuk-practice-scroll': 3, chazara: 1, 'student-rewards': 2 });
  assert.deepEqual(v.side.homework.map(x => [x.key, x.count]), [['homework', 7], ['messages', 4]]);
  assert.equal(v.approvals, 13, 'messages and bug reports are not approvals');
  assert.deepEqual([v.loading, v.unknown], [false, []]);
});
test('view: a count that could not load is named, never shown as "nothing waiting"', () => {
  const v = W.view({ homework: true }, { homework: null, messages: 0, bugs: 0 });
  assert.deepEqual(v.unknown, ['Homework']); assert.deepEqual(v.line, []); assert.equal(v.loading, false);
  assert.equal(W.view({ homework: true }, { messages: 0, bugs: 0 }).loading, true);
});
test('view: tools the class does not have are never counted', () => {
  assert.deepEqual(W.itemsFor({}).map(i => i.key), ['bugs']);
  assert.deepEqual(W.view({}, { bugs: 0, homework: 5 }).line, []);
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
  'studentRewardsTeacher:load': () => ({ root: { enrollments: { b3_A: { r1: true }, b3_B: { r2: true } } } })
};
const seed = db => {
  db.data['b3Games/workspaces/ws/classes/A/members'] = { s1: { active: true }, s2: { active: true }, gone: { active: false } };
  db.data['b3Games/workspaces/ws/classes/B/members'] = { s3: { active: true } };
  db.data['posukPractice/submissions/s1'] = { x: { id: 'x', status: 'pending' } };
  db.data['posukPractice/submissions/s3'] = { y: { id: 'y', status: 'pending' }, z: { id: 'z', status: 'pending' } };
};
const grants = { homework: true, 'posuk-practice-scroll': true, 'student-rewards': true };
const show = v => v.line.map(x => x.label + ' ' + x.count).join(' · ');

test('live: numbers are for the selected class, change by themselves, and switch with the class', async () => {
  const w = world({ functions: fns }); seed(w.db);
  let last, lastClass;
  const api = W.create({ db: w.db, workspaceId: 'ws', projectId: 'p', owner: false, getToken: async () => 't', onChange: (v, id) => { last = v; lastClass = id; } });
  try {
    api.setClass({ id: 'A', grants });
    w.handlers['b3-prize-pending']({ detail: { count: 3, items: [{ studentId: 'r1' }, { studentId: 'r2' }, { studentId: 'r1' }] } });
    await until(() => /Messages/.test(show(last)) && /Rewards/.test(show(last)) && !last.loading);
    assert.equal(show(last), 'Homework 7 · Posuk 1 · Rewards 2 · Messages 1');
    const asked = w.calls.length;
    api.setClass({ id: 'A', grants: { ...grants } });
    assert.equal(w.calls.length, asked, 'the same class again asks nothing again');
    w.db.set('posukPractice/submissions/s2', { n: { id: 'n', status: 'pending' } });
    assert.match(show(last), /Posuk 2/, 'a new recording shows at once');
    w.db.set('posukPractice/submissions/s1', { x: { id: 'x', status: 'graded' } });
    assert.match(show(last), /Posuk 1/, 'a marked recording leaves at once');
    assert.equal(await api.when('posuk'), 1);

    api.setClass({ id: 'B', grants });
    assert.equal(show(last), '', 'the old class numbers are gone right away');
    w.handlers['b3-prize-pending']({ detail: { count: 1, items: [{ studentId: 'r2' }] } });
    await until(() => /Rewards/.test(show(last)) && !last.loading);
    assert.equal(lastClass, 'B');
    assert.equal(show(last), 'Homework 1 · Posuk 2 · Rewards 1 · Messages 2 · Bug reports 1');
    assert.ok(!w.db.listening().some(p => /\/(s1|s2)$|classes\/A/.test(p)), 'class A is no longer listened to');
    assert.ok(!w.db.listening().some(p => /classes$/.test(p)), 'the whole class list is never read (a regular teacher may not)');
    api.setClass(null);
    assert.deepEqual(w.db.listening(), []);
  } finally { api.destroy(); }
});

test('live: the owner also sees refund requests of this class; a later failed check keeps the last number', async () => {
  const w = world({ functions: { ...fns } }); seed(w.db);
  w.db.data['studentRewards/enrollments/b3_A'] = { r1: true };
  w.db.data['studentRewards/refundRequests'] = { r1: { a: { status: 'pending' } }, r2: { b: { status: 'pending' } } };
  let last;
  const api = W.create({ db: w.db, workspaceId: 'ws', projectId: 'p', owner: true, getToken: async () => 't', onChange: v => { last = v; } });
  try {
    api.setClass({ id: 'A', grants });
    w.handlers['b3-prize-pending']({ detail: { count: 0, items: [] } });
    await until(() => !last.loading);
    assert.match(show(last), /Rewards 1/);
    assert.ok(!w.calls.includes('studentRewardsTeacher:load:'), 'the owner never loads the whole rewards record for this');
    fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    api.refresh(); await wait(40);
    assert.match(show(last), /Homework 7/); assert.deepEqual(last.unknown, []);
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
  assert.ok(html.includes('Waiting for you:') && html.includes('setWaitingClass(user,cur);') && html.includes('setWaitingClass(user,null);'));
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
