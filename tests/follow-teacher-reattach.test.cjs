'use strict';
/* Follow me, student side, when the connection misbehaves (found by the 12-boy stability check):
   1. a failed live listener used to stay dead, so later Follow me / Lock broadcasts never arrived until a reload;
   2. there was no fallback read;
   3. a failed permission check, or a connection drop longer than the 90-second heartbeat, quietly lifted the lock. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const C = require('../follow-teacher/core.js');
const KEY = 'b3Games/workspaces/b3-2026/classes/et/access/followTeacher';

function harness(overrides = {}) {
  let now = Date.now();
  class FakeDate extends Date { static now() { return now; } }
  const listeners = new Map(), errors = new Map(), onCalls = [], timers = new Map(), intervals = [];
  let nextTimer = 0;
  const stored = new Map([['b3Games_studentId', 'boy1'], ['b3Games_studentClass', 'et']]);
  const values = {
    'b3Games/workspaces/b3-2026/classes/et/members/boy1': { active: true, toolAccess: { shorashim: true, chazara: true } },
    'b3Games/students/boy1/profile/active': true,
    'b3Games/workspaces/b3-2026/classes/et/toolGrants/shorashim': true,
    'b3Games/workspaces/b3-2026/classes/et/toolGrants/chazara': true,
    'b3Games/workspaces/b3-2026/classes/et/active': true,
    'b3Games/siteSettings': {}
  };
  const h = { values, readFails: false };
  const snap = value => ({ val: () => value, exists: () => value != null, child: p => snap(p.split('/').reduce((r, k) => r?.[k], value)) });
  const db = { ref(key) { return {
    on(event, fn, err) { listeners.set(key, fn); if (err) errors.set(key, err); onCalls.push(key); },
    off(event, fn) { if (listeners.get(key) === fn) { listeners.delete(key); errors.delete(key); } },
    once: async () => { if (h.readFails) throw new Error('permission_denied'); return snap(values[key] ?? null); }
  }; } };
  const user = { uid: 'studentToken1', getIdTokenResult: async () => ({ claims: { b3StudentRole: 'student', b3StudentId: 'boy1', b3ClassId: 'et' } }) };
  const navigations = [];
  const document = { body: { appendChild() {} }, querySelector: () => null, createElement: () => ({ style: {}, dataset: {}, remove() {}, setAttribute() {}, textContent: '' }) };
  const storage = { getItem: k => stored.get(k) || null, setItem: (k, v) => stored.set(k, v), removeItem: k => stored.delete(k) };
  const location = { href: 'https://funtorahtools.com/chazara/index.html', origin: 'https://funtorahtools.com', assign: url => navigations.push(url) };
  const ctx = { window: null, document, location,
    firebase: { auth: () => ({ currentUser: user }), database: () => db },
    FTTFollowTeacherCore: C, sessionStorage: storage, B3FollowRetryMs: 3000,
    CustomEvent: class { constructor(type, p = {}) { this.type = type; this.cancelable = p.cancelable; } },
    setInterval: fn => { intervals.push(fn); return ++nextTimer; }, clearInterval: () => {},
    setTimeout: fn => { const id = ++nextTimer; timers.set(id, fn); return id; }, clearTimeout: id => timers.delete(id),
    console: { warn() {} }, URL, Date: FakeDate, addEventListener() {}, dispatchEvent: () => true };
  ctx.window = ctx; ctx.top = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'follow-teacher/student.js'), 'utf8'), ctx);
  const state = () => ({ workspaceId: 'b3-2026', classId: 'et', studentId: 'boy1', teacherUid: 'teacher1', mode: 'locked', destination: 'chazara',
    targets: 'all', revision: 'rev1', issuedAt: now - 5000, heartbeatAt: now - 1000, expiresAt: now + 500000 });
  return Object.assign(h, { ctx, listeners, errors, onCalls, timers, intervals, navigations, state,
    advance: ms => { now += ms; }, connected: v => listeners.get('.info/connected')?.({ val: () => v }),
    push: s => { values[KEY] = s; listeners.get(KEY)?.({ val: () => s }); } });
}
async function settle() { for (let k = 0; k < 12; k++) await new Promise(r => setImmediate(r)); }
async function runTimers(h) { for (const [id, fn] of [...h.timers]) { h.timers.delete(id); await fn(); } await settle(); }
async function begin(h) { await h.ctx.FTTFollowStudent.start({ workspaceId: 'b3-2026', classId: 'et', studentId: 'boy1' }); }
const locked = h => h.ctx.FTTFollowStudent.activityPolicy('chazara');

test('a failed live listener is attached again by itself and then receives broadcasts', async () => {
  const h = harness();
  await begin(h);
  assert.equal(h.onCalls.filter(k => k === KEY).length, 1);
  h.errors.get(KEY)(new Error('permission_denied'));         // the listener dies
  assert.equal(h.listeners.has(KEY), true, 'still registered but dead until it is re-attached');
  await runTimers(h);                                         // the retry timer
  assert.equal(h.onCalls.filter(k => k === KEY).length, 2, 'attached again');
  h.push(h.state()); await settle();
  assert.ok(locked(h), 'a broadcast after the re-attach locks the boy to the activity');
});

test('it keeps trying: a second failure is attached again too', async () => {
  const h = harness();
  await begin(h);
  for (let round = 2; round <= 4; round++) {
    h.errors.get(KEY)(new Error('permission_denied'));
    await runTimers(h);
    assert.equal(h.onCalls.filter(k => k === KEY).length, round);
  }
});

test('the 15-second fallback read finds a broadcast the live listener never delivered', async () => {
  const h = harness();
  await begin(h);
  h.values[KEY] = h.state();                                  // the listener stays silent
  assert.equal(locked(h), null);
  await h.intervals[0](); await settle();                     // the 15 s timer
  assert.ok(locked(h), 'the fallback read applied it');
});

test('a connection drop longer than the 90-second heartbeat does not lift a Follow me lock', async () => {
  const control = harness();
  await begin(control); control.push(control.state()); await settle();
  assert.ok(locked(control));
  control.advance(120000); await control.intervals[0](); await settle();
  assert.equal(locked(control), null, 'control: with no drop, a broadcast that is two minutes old has lapsed');

  const h = harness();
  await begin(h); h.push(h.state()); await settle();
  assert.ok(locked(h));
  h.connected(false);                                         // the internet drops
  h.advance(120000); await h.intervals[0](); await settle();
  assert.ok(locked(h), 'still locked during the drop');
  h.connected(true);                                          // it returns and the teacher has stopped meanwhile
  h.push({ ...h.state(), mode: 'independent', revision: 'rev2' }); await settle();
  assert.equal(locked(h), null, 'released at once when the current broadcast says so');
});

test('a held lock still ends with the teacher\'s own lease', async () => {
  const h = harness();
  await begin(h); h.push(h.state()); await settle();
  h.connected(false);
  h.advance(11 * 60 * 1000); await h.intervals[0](); await settle();
  assert.equal(locked(h), null, 'the hold is limited (10 minutes) and the lease is over');
});

test('a permission check that fails during a drop does not lift the lock, and is tried again', async () => {
  const h = harness();
  await begin(h); h.push(h.state()); await settle();
  assert.ok(locked(h));
  h.readFails = true;
  h.push({ ...h.state(), heartbeatAt: Date.now() }); await settle();   // a new heartbeat arrives while reads fail
  assert.ok(h.timers.size > 0, 'a retry is scheduled');
  assert.ok(locked(h) !== null, 'the lock is not lifted by a failed check');
  h.readFails = false;
  await runTimers(h);
  assert.ok(locked(h), 'and it checks again and stays locked');
});

test('a boy who is NOT allowed in the activity is still never moved or locked', async () => {
  const h = harness();
  h.values['b3Games/workspaces/b3-2026/classes/et/members/boy1'] = { active: true, toolAccess: { chazara: false } };
  await begin(h); h.push(h.state()); await settle(); await runTimers(h);
  assert.equal(locked(h), null);
  assert.equal(h.navigations.length, 0);
});
