'use strict';
// One lock, step 5 (docs/ONE-LOCK-PLAN.md): the server follows the one lock once the switch is on, and nothing changes while it is off.
// Regression for the Arcade bug (owner, 20 Dec 2026): with the whole site locked, boys could still open and play the multiplayer
// games, and on 3 Dec a boy got into Dreidel Battle, possibly through an invite. With the switch on, every Arcade action, invites
// and joining included, asks the one lock for this boy; the per-game "Lock game for students" switch stays as an extra lock.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const L = require('../shared/one-lock.js');
const server = require('../backend/functions/one-lock-server.cjs');

const WS = 'testSchool';
// Monday 14 Dec 2026, New York (EST = UTC-5).
const at = (hh, mm) => Date.UTC(2026, 11, 14, hh + 5, mm);
const yes = () => ({ on: true, at: 1, by: 'Rabbi A' });
const store = data => ({ get: async p => String(p).split('/').filter(Boolean).reduce((v, k) => v?.[k], data) ?? null });

// ---------- class times come from the Class times page ----------
const TIMES = { mon: { a: { start: '09:00', end: '10:00' }, b: { start: '10:15', end: '11:00' } } };

test('class times come from the Class times page: p1 is the first class time, b1 the break after it', () => {
  const record = L.withTimes({ class: { every: { p1: { open: { learning: yes() } }, b1: { open: { recess: yes() } } } } }, TIMES);
  const o = { emergency: false, classes: { c1: record } };
  assert.equal(L.isOpen(o, 'shorashim', at(9, 30)), true, 'a learning game in class time 1');
  assert.equal(L.isOpen(o, 'checkers', at(9, 30)), false, 'a recess game is not open in class time 1');
  assert.equal(L.isOpen(o, 'checkers', at(10, 5)), true, 'the break after it opens the recess games');
  assert.equal(L.isOpen(o, 'shorashim', at(10, 30)), false, 'class time 2: nothing was chosen, so it is closed');
  assert.equal(L.decides(o, at(10, 5)).kind, 'class', 'the break is inside the class hours');
  assert.equal(L.decides(o, at(11, 30)).kind, 'free', 'after the last class time it is free time');
});

test('changing the times on the Class times page moves the slots with them (one source)', () => {
  const choices = { class: { every: { p1: { open: { learning: yes() } } } } };
  const later = { mon: { a: { start: '13:00', end: '14:00' } } };
  const o = { emergency: false, classes: { c1: L.withTimes(choices, later) } };
  assert.equal(L.isOpen(o, 'shorashim', at(9, 30)), false);
  assert.equal(L.isOpen(o, 'shorashim', at(13, 30)), true);
});

test('Class Pointer is always open; a time nobody set anything for is closed', () => {
  const o = { emergency: false, classes: { c1: L.withTimes(null, TIMES) } };
  for (const t of [at(9, 30), at(10, 5), at(12, 0), at(22, 0)]) {
    assert.equal(L.isOpen(o, 'class-pointer', t), true);
    for (const item of ['checkers', 'shorashim', 'my-island', 'yiddish', 'class-activities', 'multiplayer-center', 'chazara']) assert.equal(L.isOpen(o, item, t), false, item);
  }
});

// ---------- the switch and one boy's picture ----------
function data({ on, record, settings = {}, schedule = { days: TIMES }, second } = {}) {
  const d = { b3Games: { siteSettings: settings, workspaces: { [WS]: { oneLock: { grade3: record } } },
    students: { avi: { memberships: { [WS + '_grade3']: { workspaceId: WS, classId: 'grade3', active: true } } } } },
    multiplayerCenter: { workspaces: { [WS]: { classes: { grade3: { schedule } } } } } };
  if (on !== undefined) d.b3Games.workspaces[WS].oneLockSwitch = { on };
  if (second) {
    d.b3Games.workspaces[WS].oneLock.grade4 = second.record;
    d.multiplayerCenter.workspaces[WS].classes.grade4 = { schedule: { days: second.times } };
    d.b3Games.students.avi.memberships[WS + '_grade4'] = { workspaceId: WS, classId: 'grade4', active: true };
  }
  return d;
}

test('the switch is off unless it is exactly true', async () => {
  assert.equal(await server.isOn(store(data()), WS), false, 'missing');
  assert.equal(await server.isOn(store(data({ on: false })), WS), false);
  assert.equal(await server.isOn(store(data({ on: 'true' })), WS), false);
  assert.equal(await server.isOn(store(data({ on: true })), WS), true);
  await assert.rejects(server.isOn({ get: async () => { throw new Error('offline'); } }, WS), 'an unreadable switch is never taken as on or off');
});

test('a boy in two classes: in one class\'s time only that class decides; the other class cannot open it then', async () => {
  const mine = { class: { every: { p1: { open: { learning: yes() } } } } };
  const other = { free: { every: { s1: { start: '00:00', end: '24:00', open: { recess: yes() }, early: true } } } };
  const s = store(data({ on: true, record: mine, second: { record: other, times: {} } }));
  const v = await server.forBoy(s, { workspaceId: WS, studentId: 'avi', classId: 'grade3', item: 'checkers', now: at(9, 30) });
  assert.equal(v.open, false, 'grade3 is in class and did not open recess games');
  const after = await server.forBoy(s, { workspaceId: WS, studentId: 'avi', classId: 'grade3', item: 'checkers', now: at(12, 0) });
  assert.equal(after.open, true, 'after school grade4\'s free-time slot counts');
});

test('emergency lock and unreadable data close everything but Class Pointer (the teacher controls it himself)', async () => {
  const s = store(data({ on: true, record: { now: { n1: { who: 'class', items: { checkers: true }, at: 1, until: at(23, 0) } } }, settings: { siteEnabled: false } }));
  assert.equal((await server.forBoy(s, { workspaceId: WS, studentId: 'avi', classId: 'grade3', item: 'checkers', now: at(12, 0) })).open, false);
  assert.equal((await server.forBoy(s, { workspaceId: WS, studentId: 'avi', classId: 'grade3', item: 'class-pointer', now: at(12, 0) })).open, true);
  const broken = { get: async p => { if (p.includes('oneLock/')) throw new Error('offline'); return store(data({ on: true }))?.get(p); } };
  assert.equal((await server.forBoy(broken, { workspaceId: WS, studentId: 'avi', classId: 'grade3', item: 'checkers', now: at(12, 0) })).open, false);
});

// ---------- the Arcade (multiplayerGameAction) ----------
function arcadeData(opts) {
  const d = data(opts);
  d.b3Games.workspaces[WS].classes = { grade3: { active: true, toolGrants: { 'multiplayer-center': true }, teacherIds: { teacher1: true },
    members: { avi: { name: 'Avi', active: true }, benny: { name: 'Benny', active: true } } } };
  d.b3Games.workspaces[WS].teachers = { teacher1: { active: true, role: 'teacher', classIds: { grade3: true }, displayName: 'Teacher One' } };
  Object.assign(d.multiplayerCenter.workspaces[WS].classes.grade3, opts.arcade || {});
  return d;
}
function loadArcade(d) {
  const parts = p => String(p || '').split('/').filter(Boolean);
  const read = p => parts(p).reduce((v, k) => v?.[k], d) ?? null;
  const write = (p, fn) => { const k = parts(p); let o = d; k.slice(0, -1).forEach(x => { o = o[x] = o[x] || {}; }); fn(o, k[k.length - 1]); };
  const snap = v => ({ val: () => (v == null ? null : structuredClone(v)), exists: () => v != null });
  const ref = p => ({ get: async () => snap(read(p)), once: async () => snap(read(p)),
    update: async v => write(p, (o, k) => { o[k] = { ...(o[k] || {}), ...v }; }), set: async v => write(p, (o, k) => { o[k] = v; }),
    remove: async () => write(p, (o, k) => { delete o[k]; }), transaction: async fn => { let v; write(p, (o, k) => { v = fn(o[k] ?? null); if (v !== undefined) o[k] = v; }); return { committed: true, snapshot: snap(v) }; } });
  const database = { ref };
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return { apps: [], initializeApp() { this.apps.push({}); }, database: () => database };
    if (request === 'firebase-functions/v2/https') return { onCall: (_o, handler) => handler, HttpsError };
    return original.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../backend/functions/multiplayer-games.js')];
    return require('../backend/functions/multiplayer-games.js').multiplayerGameAction;
  } finally { Module._load = original; }
}
const asAvi = (action, data) => action({ auth: { uid: 'auth_avi', token: { b3StudentId: 'avi', b3StudentName: 'Avi', b3ClassId: 'grade3' } }, data: { workspaceId: WS, classId: 'grade3', ...data } });
const asTeacher = (action, data) => action({ auth: { uid: 'teacher1', token: { name: 'Teacher One' } }, data: { workspaceId: WS, classId: 'grade3', ...data } });
const CLOSED = /locked|closed right now|not opened/i;
const ALL_OPEN = require('./arcade-all-open.cjs');
const openNow = items => ({ now: { n1: { who: 'class', items, at: 1, until: Date.now() + 3600000, by: 'Rabbi A' } } });
const invite = game => ({ invites: { avi: { benny: { status: 'pending', gameKey: game, roomCode: 'ROOM1', expiresAt: Date.now() + 60000, fromName: 'Benny' } } } });

test('switch OFF: the Arcade answers exactly as before (old open list counts, the one lock record does not)', async () => {
  const action = loadArcade(arcadeData({ record: null, arcade: { itemAccess: { defaultOn: ALL_OPEN } } }));
  assert.ok(Array.isArray((await asAvi(action, { action: 'classmates' })).classmates), 'old system: open');
  const closedOld = loadArcade(arcadeData({ record: openNow({ checkers: true }), arcade: {} }));
  await assert.rejects(asAvi(closedOld, { action: 'classmates' }), CLOSED, 'old system: closed by default, the one lock is not asked');
});

test('switch ON, nothing opened: every Arcade action a boy can take is refused, invites and joining included; the teacher is not', async () => {
  // The old system would have everything open: the one lock alone decides.
  const action = loadArcade(arcadeData({ on: true, record: null, arcade: { itemAccess: { defaultOn: ALL_OPEN }, ...invite('dreidel-battle') } }));
  for (const a of ['classmates', 'list-rooms', 'online-list', 'quick-play', 'create', 'join', 'spectate', 'send-invite', 'respond-invite']) {
    await assert.rejects(asAvi(action, { action: a, gameKey: 'dreidel-battle', roomCode: 'ROOM1', fromStudentId: 'benny', toStudentId: 'benny', accept: true }), CLOSED, a);
  }
  assert.ok(Array.isArray((await asTeacher(action, { action: 'classmates' })).classmates));
});

test('switch ON, the old whole-site lock is on but the teacher opened Checkers now: Checkers is open, Dreidel Battle and its invite are not', async () => {
  const locked = { classAccess: { grade3: { locked: true } }, classLockedGameOverride: {} };
  const d = arcadeData({ on: true, record: openNow({ checkers: true }), settings: locked, arcade: invite('dreidel-battle') });
  d.b3Games.workspaces[WS].classes.grade3.access = { locked: true };
  const action = loadArcade(d);
  assert.ok(Array.isArray((await asAvi(action, { action: 'classmates' })).classmates), 'the Arcade is open: one game is open for him');
  const create = await asAvi(action, { action: 'create', gameKey: 'checkers' }).then(() => null, e => e);
  assert.ok(!create || !CLOSED.test(create.message), 'creating Checkers is not refused by a lock: ' + (create && create.message));
  for (const a of ['create', 'join', 'quick-play', 'send-invite']) {
    await assert.rejects(asAvi(action, { action: a, gameKey: 'dreidel-battle', roomCode: 'ROOM1', toStudentId: 'benny' }), /Dreidel Battle is closed right now/, a);
  }
  await assert.rejects(asAvi(action, { action: 'respond-invite', fromStudentId: 'benny', accept: true }), /Dreidel Battle is closed right now/, 'accepting an invite to a closed game');
});

// Owner, 20 Dec 2026: opening one item opens only that item. Shorashim is an Arcade game, so the Arcade page opens with it,
// but no other Arcade game does.
test('switch ON, the teacher opened only Shorashim: the Arcade page opens, but Dreidel Battle, Checkers and every other game stay closed', async () => {
  const action = loadArcade(arcadeData({ on: true, record: openNow({ shorashim: true }) }));
  assert.ok(Array.isArray((await asAvi(action, { action: 'classmates' })).classmates), 'the Arcade page is open: Shorashim is open for him');
  const s = await asAvi(action, { action: 'create', gameKey: 'shorashim' }).then(() => null, e => e);
  assert.ok(!s || !CLOSED.test(s.message), 'Shorashim is not refused by a lock: ' + (s && s.message));
  for (const game of ['dreidel-battle', 'dreidel-classic', 'checkers', 'connect-four', 'uno-style', 'tag', 'game-show']) {
    for (const a of ['create', 'join', 'quick-play', 'send-invite']) {
      await assert.rejects(asAvi(action, { action: a, gameKey: game, roomCode: 'ROOM1', toStudentId: 'benny' }), CLOSED, game + ' ' + a);
    }
  }
});

test('switch ON: the per-game "Lock game for students" switch still closes a game the one lock opened', async () => {
  const action = loadArcade(arcadeData({ on: true, record: openNow({ checkers: true }), arcade: { disabledGames: { checkers: true } } }));
  await assert.rejects(asAvi(action, { action: 'create', gameKey: 'checkers' }), /turned this game off/);
});

test('switch ON: the emergency lock closes the Arcade even with a game open now', async () => {
  const action = loadArcade(arcadeData({ on: true, record: openNow({ checkers: true }), settings: { siteEnabled: false } }));
  await assert.rejects(asAvi(action, { action: 'classmates' }), CLOSED);
});

// ---------- every other server check asks the switch first, and keeps its old check for when it is off ----------
test('My Island, Yiddish, Labs and Class Activities ask the one lock only when the switch is on, for this boy', () => {
  const fs = require('node:fs');
  const files = { 'backend/functions/my-island.js': "'my-island'", 'backend/functions-staging/my-island.js': "'my-island'",
    'backend/functions/yiddish-service/core.cjs': "'yiddish'", 'backend/functions/teacher-labs-core.cjs': 'itemOf(id)',
    'backend/functions/class-activities-core.cjs': 'FEATURE', 'backend/functions-staging/class-activities-core.cjs': 'FEATURE' };
  for (const [file, item] of Object.entries(files)) {
    const src = fs.readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
    assert.match(src, /oneLockServer\.isOn\(/, file + ' checks the switch');
    assert.ok(src.includes(item), file + ' asks about its own item');
    assert.match(src, /allowsTool|allowedThroughLock|dayStatus|classDay\.isOpen/, file + ' keeps its old check for the switch off');
  }
  for (const f of ['multiplayer-games.js', 'teacher-labs-core.cjs', 'one-lock-server.cjs', 'one-lock.cjs']) {
    assert.equal(fs.readFileSync(`${__dirname}/../backend/functions-staging/${f}`, 'utf8'), fs.readFileSync(`${__dirname}/../backend/functions/${f}`, 'utf8'), f + ': staging copy matches');
  }
});

test('staging tests can switch on one fictional TEST- class alone; a real class id never can', async () => {
  const d = data();
  d.b3Games.workspaces[WS].oneLockSwitch = { testClasses: { 'TEST-ONE': true, grade3: true } };
  assert.equal(await server.isOn(store(d), WS, 'TEST-ONE'), true);
  assert.equal(await server.isOn(store(d), WS, 'TEST-TWO'), false);
  assert.equal(await server.isOn(store(d), WS, 'grade3'), false, 'only TEST- classes');
  assert.equal(await server.isOn(store(d), WS), false);
});
