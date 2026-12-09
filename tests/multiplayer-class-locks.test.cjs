'use strict';
// The Arcade bug: it ignored the lock. The server now refuses a student's Arcade actions while the class locks the Arcade
// (the Arcade switch, a schedule of ANY of his teachers, or a temporary lock), and honours a temporary unlock.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const core = require('../student-lock-core.js');

const WS = 'testSchool';
function seed(locks, arcade = { itemAccess: { defaultOn: require('./arcade-all-open.cjs') } }) {
  const classes = { grade3: { active: true, toolGrants: { 'multiplayer-center': true }, members: { avi: { name: 'Avi', active: true }, benny: { name: 'Benny', active: true } }, teacherIds: { teacher1: true } } };
  if (locks) classes.grade3.locks = locks;
  return { b3Games: { workspaces: { [WS]: { classes, teachers: { teacher1: { active: true, role: 'teacher', classIds: { grade3: true }, displayName: 'Teacher One' } } } },
    students: { avi: { memberships: { [WS + '_grade3']: { workspaceId: WS, classId: 'grade3', active: true } } } } },
    multiplayerCenter: { workspaces: { [WS]: { classes: { grade3: arcade } } } } };
}
function load(data) {
  const parts = p => String(p || '').split('/').filter(Boolean);
  const read = p => parts(p).reduce((v, k) => v?.[k], data) ?? null;
  const snap = v => ({ val: () => (v == null ? null : structuredClone(v)), exists: () => v != null });
  const database = { ref: p => ({ get: async () => snap(read(p)) }) };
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
const asStudent = (action, data) => action({ auth: { uid: 'auth_avi', token: { b3StudentId: 'avi', b3StudentName: 'Avi', b3ClassId: 'grade3' } }, data: { workspaceId: WS, classId: 'grade3', ...data } });
const asTeacher = (action, data) => action({ auth: { uid: 'teacher1', token: { name: 'Teacher One' } }, data: { workspaceId: WS, classId: 'grade3', ...data } });
const refusal = /locked by your teacher/i;
// A schedule line covering right now (New York time), for whichever day it is.
const coveringNow = (targets) => { const now = Date.now(), p = core.nyParts(now), hhmm = m => String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0') + ':' + String(((m % 1440) + 1440) % 1440 % 60).padStart(2, '0');
  return { t1: { name: 'Mr. Cohen', rules: { r1: { days: [p.day], start: hhmm(p.minutes - 3), end: hhmm(p.minutes + 20), targets } } } }; };

test('unlocked: the student can use the Arcade', async () => {
  const action = load(seed());
  assert.ok(Array.isArray((await asStudent(action, { action: 'classmates' })).classmates));
});

test('the Arcade switch locks every Arcade action for students, but not the teacher', async () => {
  const action = load(seed({ features: { 'multiplayer-center': { locked: true } } }));
  for (const a of ['classmates', 'list-rooms', 'quick-play', 'create', 'online-list', 'send-invite', 'respond-invite', 'join', 'start-queued-round']) {
    await assert.rejects(asStudent(action, { action: a, gameKey: 'connect-four' }), refusal, a);
  }
  assert.ok(Array.isArray((await asTeacher(action, { action: 'classmates' })).classmates), 'the teacher is not locked out of his own class');
});

test('a schedule of any teacher locks it, and the group "games" covers the Arcade; another feature does not', async () => {
  await assert.rejects(asStudent(load(seed({ schedules: coveringNow(['@games']) })), { action: 'classmates' }), refusal);
  await assert.rejects(asStudent(load(seed({ schedules: coveringNow(['multiplayer-center']) })), { action: 'classmates' }), refusal);
  assert.ok((await asStudent(load(seed({ schedules: coveringNow(['gematria']) })), { action: 'classmates' })).classmates, 'locking Gematria does not touch the Arcade');
});

test('a temporary unlock opens the Arcade despite the switch and the schedule; a temporary lock closes it', async () => {
  const unlock = { features: { 'multiplayer-center': { locked: true } }, schedules: coveringNow(['@games']), overrides: { '@games': { state: 'open', until: Date.now() + 60000, byName: 'Mr. Cohen' } } };
  assert.ok((await asStudent(load(seed(unlock)), { action: 'classmates' })).classmates);
  const ended = { ...unlock, overrides: { '@games': { state: 'open', until: Date.now() - 1000 } } };
  await assert.rejects(asStudent(load(seed(ended)), { action: 'classmates' }), refusal, 'when the time is up the lock is back');
  const lock = { overrides: { '*': { state: 'locked', until: Date.now() + 60000 } } };
  await assert.rejects(asStudent(load(seed(lock)), { action: 'classmates' }), refusal);
});

test('closed by default: with no open data the student is refused and the teacher is still allowed', async () => {
  const action = load(seed(null, {}));
  await assert.rejects(asStudent(action, { action: 'classmates' }), refusal);
  assert.ok(Array.isArray((await asTeacher(action, { action: 'classmates' })).classmates));
});

test('a future openUntil for only ONE game opens that game and refuses another game; a past one closes it again', async () => {
  const open = { itemAccess: { openUntil: { 'tic-tac-toe': Date.now() + 60000 } } };
  assert.ok((await asStudent(load(seed(null, open)), { action: 'classmates' })).classmates, 'one open game opens the Arcade');
  await assert.rejects(asStudent(load(seed(null, open)), { action: 'create', gameKey: 'checkers' }), /not opened this game/i);
  await assert.rejects(asStudent(load(seed(null, open)), { action: 'join', gameKey: 'checkers', roomCode: 'ABCD' }), /not opened this game/i);
  const past = { itemAccess: { openUntil: { 'tic-tac-toe': Date.now() - 1000 } } };
  await assert.rejects(asStudent(load(seed(null, past)), { action: 'classmates' }), refusal);
});

test('both copies of the Arcade function carry the lock check', () => {
  const fs = require('node:fs');
  for (const f of ['backend/functions/multiplayer-games.js', 'backend/functions-staging/multiplayer-games.js']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.match(src, /featureLockedForClass\(/);
    assert.match(src, /featureLockedForClass\(store, classId, 'multiplayer-center', Date\.now\(\), workspaceId\)/);
    assert.match(src, /classGamesLocked\(db, actor\.workspaceId, actor\.classId/);
    assert.match(src, /Multiplayer Arcade is locked by your teacher/);
  }
});

// ---- Daily minutes, extra minutes for one boy, school defaults (server side) ----
const arcadePolicy = require('../backend/functions/arcade-open-policy.cjs');
const TODAY = () => arcadePolicy.dayKey(Date.now());
function seedMinutes({ itemAccess = {}, school, used } = {}) {
  const data = seed(null, { itemAccess: { defaultOn: { checkers: true }, ...itemAccess } });
  const ws = data.multiplayerCenter.workspaces[WS];
  if (school) Object.assign(ws, school);
  if (used !== undefined) ws.classes.grade3.gameTime = { [TODAY()]: { avi: { checkers: used } } };
  return data;
}
const tryJoin = (data, who = asStudent) => who(load(data), { action: 'join', gameKey: 'checkers', roomCode: 'ABCD' });
const usedUp = /You have used your 10 minutes of Checkers today\./;
const notRefusedForTime = async promise => { await promise.then(() => {}, e => { assert.doesNotMatch(String(e.message), /You have used your|not opened this game/); }); };

test('daily minutes: a boy who used up the allowance is refused with the friendly message', async () => {
  await assert.rejects(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 } }, used: 600 })), usedUp);
  await assert.rejects(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 } }, used: 900 })), usedUp, 'more than the allowance');
  await assert.rejects(asStudent(load(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 } }, used: 600 })), { action: 'create', gameKey: 'checkers' }), usedUp);
});
test('daily minutes: time left, no usage record, or yesterday only is allowed', async () => {
  await notRefusedForTime(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 } }, used: 599 })));
  await notRefusedForTime(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 } } })));
});
test('daily minutes: extra minutes for that boy today let him play on', async () => {
  const extra = { [TODAY()]: { avi: { checkers: 5 } } };
  await notRefusedForTime(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 }, extraMinutes: extra }, used: 600 })));
  await assert.rejects(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 }, extraMinutes: extra }, used: 900 })), /You have used your 10 minutes/, 'the extra is used up too');
  const other = { [TODAY()]: { benny: { checkers: 30 } } };
  await assert.rejects(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 }, extraMinutes: other }, used: 600 })), usedUp, 'extra for another boy does not help');
  const yesterday = { '2020-01-01': { avi: { checkers: 30 } } };
  await assert.rejects(tryJoin(seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 }, extraMinutes: yesterday }, used: 600 })), usedUp, 'extra minutes are for one day only');
});
test('daily minutes: no allowance means no limit, and the teacher is never limited', async () => {
  await notRefusedForTime(tryJoin(seedMinutes({ used: 86400 })));
  const limited = seedMinutes({ itemAccess: { dailyMinutes: { checkers: 10 } }, used: 99999 });
  await notRefusedForTime(tryJoin(limited, asTeacher));
  assert.ok((await asTeacher(load(limited), { action: 'classmates' })).classmates);
});
test('school defaults: the school allowance applies, and the class value overrides it (0 = unlimited)', async () => {
  const school = { schoolDefaults: { dailyMinutes: { checkers: 10 } } };
  await assert.rejects(tryJoin(seedMinutes({ school, used: 600 })), usedUp);
  await notRefusedForTime(tryJoin(seedMinutes({ school, itemAccess: { dailyMinutes: { checkers: 0 } }, used: 99999 })));
  await notRefusedForTime(tryJoin(seedMinutes({ school, itemAccess: { dailyMinutes: { checkers: 20 } }, used: 600 })));
});
test('school defaults: school open + class default false = closed; school open alone opens; school closed + class open opens', async () => {
  const schoolOpen = { schoolDefaults: { defaultOn: { checkers: true } } };
  const bare = (itemAccess) => { const d = seed(null, { itemAccess }); Object.assign(d.multiplayerCenter.workspaces[WS], schoolOpen); return d; };
  await notRefusedForTime(tryJoin(bare({})));
  await assert.rejects(tryJoin(bare({ defaultOn: { checkers: false } })), /locked by your teacher|not opened this game/i);
  await assert.rejects(asStudent(load(bare({ defaultOn: { checkers: false } })), { action: 'classmates' }), refusal, 'the Arcade itself stays closed when no game is open');
  await assert.rejects(tryJoin(bare({ defaultOn: { checkers: false, 'tic-tac-toe': true } })), /not opened this game/i, 'class false beats school open while another game keeps the Arcade open');
  await assert.rejects(tryJoin(seed(null, {})), /locked by your teacher|not opened this game/i);
});
test('both copies of the Arcade function read school defaults and enforce the daily allowance', () => {
  const fs = require('node:fs');
  for (const f of ['backend/functions/multiplayer-games.js', 'backend/functions-staging/multiplayer-games.js']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.match(src, /\/schoolDefaults`/);
    assert.match(src, /\/gameTime\/\$\{arcadeOpen\.dayKey\(at\)\}\/\$\{studentId\}\/\$\{gameKey\}/);
    assert.match(src, /arcadeOpen\.evaluateFor\(state, gameKey, studentId, used, at\)/);
    assert.match(src, /You have used your \$\{result\.limitMinutes\} minutes of \$\{name\} today\./);
  }
});
