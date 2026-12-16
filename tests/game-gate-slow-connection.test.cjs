'use strict';
// A slow, failed or refused check is never shown as "Games are closed" (one boy in an open class was always told "closed", 15 Dec 2026).
// The real game-gate.js runs here with a fake clock and a fake network: "Checking… (slow connection)" while it retries for 30 s, then
// "Can't reach the server", and "closed" only when the class's record really says closed. Nothing opens without a real answer.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');
const policy = require('../arcade-open-policy.js');
globalThis.B3ArcadeOpen = policy;
const allowCore = require('../lock-allow-core.js');
const WS = '/b3Games/workspaces/b3-2026/classes/c1', ARC = '/multiplayerCenter/workspaces/b3-2026/classes/c1';
const source = fs.readFileSync('game-gate.js', 'utf8').replace(/\r\n/g, '\n');
const CHECKING = 'Checking… (slow connection)', NO_SERVER = "Can't reach the server";

// net(path) → 'ok' | 'hang' | 'fail' | 401. open = a game is open for the class.
function boot({ net, open = true, sdk = () => true, signedIn = true }) {
  let now = 1800000000000, seq = 0; const start = now, timers = new Map(), titles = [], handlers = {}, noop = () => {};
  const set = (fn, ms, every) => { timers.set(++seq, { at: now + (ms || 0), fn, every }); return seq; };
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const storage = new Map(Object.entries({ b3Games_studentId: 'child', b3Games_studentClass: 'c1' }));
  let shown = null, win, loads = 0;
  const makeEl = () => {
    const kids = {};
    const el = { style: {}, dataset: {}, isConnected: true, setAttribute: noop, contains: () => false, append: noop, insertBefore: noop, remove: noop, addEventListener: noop,
      getBoundingClientRect: () => ({ width: 900, height: 700 }),
      appendChild(child) {
        child.parentNode = el;
        if (child.id === 'b3-gate-overlay') shown = child;
        if (child.src && /firebase-app-compat/.test(child.src)) { loads++; const ok = sdk(now - start); set(() => { if (ok) win.firebase = firebase; (ok ? child.onload : child.onerror)({}); }, 10); }
      },
      removeChild(child) { if (child === shown) shown = null; child.parentNode = null; },
      querySelector: q => (kids[q] = kids[q] || { style: {}, set textContent(v) { this.t = v; if (q === '#b3GateTitle' && titles[titles.length - 1] !== v) titles.push(v); }, get textContent() { return this.t; } }) };
    return el;
  };
  const document = { currentScript: { src: 'https://example.test/game-gate.js', getAttribute: k => k === 'data-game-id' ? 'multiplayer-center' : null }, head: makeEl(), documentElement: makeEl(), body: makeEl(), readyState: 'complete', visibilityState: 'visible', createElement: makeEl, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop };
  const auth = { authStateReady: async () => {}, currentUser: signedIn ? { getIdToken: async () => 'synthetic' } : null };
  const firebase = { SDK_VERSION: '12.15.0', apps: [1], auth: () => auth, database: () => ({ ref: () => ({ on: noop, off: noop }) }) };
  firebase.auth.call = Function.prototype.call;
  const data = {
    '/b3Games/students/child/profile': { active: true }, '/b3Games/students/child/memberships': { a: { workspaceId: 'b3-2026', classId: 'c1', active: true } },
    [WS + '/active']: true, [WS + '/siteEnabled']: true, [WS + '/access']: { mode: 'open' }, [WS + '/toolGrants']: { 'multiplayer-center': true }, [WS + '/members/child']: { active: true },
    [ARC + '/itemAccess']: open ? { openUntil: { checkers: now + 36e5 } } : {}, '/b3Games/siteSettings': {}
  };
  win = { B3StudentTools: require('../backend/functions/student-tool-policy.js'), B3ArcadeOpen: policy, B3LockAllowCore: allowCore, B3ClassSchedule: require('../class-schedule.js'), B3_FIREBASE_CONFIG: {}, B3SiteSettings: { onAuthStateChanged: cb => cb(null, false, null) },
    B3UsageLog: { record: noop }, FTTFollowStudent: { start: noop, allowsLockedActivity: async () => false }, addEventListener: (type, fn) => { handlers[type] = fn; }, dispatchEvent: noop };
  if (sdk(0)) win.firebase = firebase;
  const fetch = (url, opts) => new Promise((resolve, reject) => {
    const u = new URL(url), p = u.pathname.replace(/\.json$/, ''), authed = u.searchParams.has('auth');
    const how = !authed && p !== '/b3Games/siteSettings' ? 401 : net(p, now - start);
    opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
    if (how === 'ok') resolve({ ok: true, json: async () => data[p] ?? null });
    else if (how === 'fail') reject(new TypeError('Failed to fetch'));
    else if (how !== 'hang') resolve({ ok: false, status: how });
  });
  const ss = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const ctx = { document, window: win, location: { search: '', pathname: '/multiplayer/index.html', hostname: 'x', href: 'https://example.test/multiplayer/index.html' }, sessionStorage: ss, localStorage: ss, URL, URLSearchParams, AbortController, Intl, Date: FakeDate, console: { warn: noop, log: noop }, Event: function () {}, CustomEvent: function () {}, getComputedStyle: () => ({ display: 'flex', visibility: 'visible', opacity: '1', pointerEvents: 'auto' }), performance: {}, fetch,
    setTimeout: (f, ms) => set(f, ms), clearTimeout: id => timers.delete(id), setInterval: (f, ms) => set(f, ms, ms) };
  vm.runInNewContext(source, ctx);
  const settle = async () => { for (let i = 0; i < 25; i++) await new Promise(r => setImmediate(r)); };
  const until = async ms => {
    await settle();
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= start + ms).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, t] = next; now = Math.max(now, t.at);
      if (t.every) t.at = now + t.every; else timers.delete(id);
      t.fn(); await settle();
    }
    now = start + ms;
  };
  return { until, titles, title: () => shown ? shown.querySelector('#b3GateTitle').textContent : null, locked: () => win.B3GameGate.isLocked(), decided: () => win.B3LockAllow !== undefined, loads: () => loads,
    back: () => handlers.pageshow({ persisted: true }), playing: game => win.B3GameGate.setPlaying(game, true) };
}
const itemsOnly = how => p => p.startsWith(ARC) ? how : 'ok';

test('a good connection: open is open, and a class with nothing open really says closed', async () => {
  const a = boot({ net: () => 'ok' }); await a.until(3000);
  assert.equal(a.title(), null); assert.ok(a.decided());
  const b = boot({ net: () => 'ok', open: false }); await b.until(3000);
  assert.equal(b.title(), 'Games are closed right now'); assert.equal(b.locked(), true);
});

for (const how of ['hang', 'fail', 503]) test('the open list does not answer (' + how + '): Checking, then no server, never "closed"', async () => {
  const g = boot({ net: itemsOnly(how) });
  await g.until(6000); assert.equal(g.title(), CHECKING);
  await g.until(29000); assert.equal(g.title(), CHECKING);
  await g.until(31000); assert.equal(g.title(), NO_SERVER);
  await g.until(90000); assert.equal(g.title(), NO_SERVER);
  assert.ok(!g.titles.some(t => /closed|locked/i.test(t)), g.titles.join(' | '));
  assert.equal(g.locked(), false, 'a slow check is not a lock');
});

test('nothing answers at all: the same two messages', async () => {
  const g = boot({ net: () => 'hang' });
  await g.until(6000); assert.equal(g.title(), CHECKING);
  await g.until(31000); assert.equal(g.title(), NO_SERVER);
});

test('it opens by itself when the answer comes, during Checking and after "Can\'t reach the server"', async () => {
  for (const back of [12000, 50000]) {
    const g = boot({ net: (p, t) => t < back ? 'fail' : 'ok' });
    await g.until(back - 500); assert.equal(g.title(), back < 30000 ? CHECKING : NO_SERVER);
    await g.until(back + 5000); assert.equal(g.title(), null);
  }
});

test('when the late answer is "closed", it says closed', async () => {
  const g = boot({ open: false, net: (p, t) => t < 12000 ? 'fail' : 'ok' });
  await g.until(11000); assert.equal(g.title(), CHECKING);
  await g.until(17000); assert.equal(g.title(), 'Games are closed right now');
});

test('a boy already inside stays inside when the open list stops answering for a while', async () => {
  const g = boot({ net: (p, t) => p.startsWith(ARC) && t > 5000 ? 'fail' : 'ok' });
  await g.until(60000);
  assert.deepEqual(g.titles, []); assert.equal(g.title(), null); assert.equal(g.locked(), false);
});

test('while it is still checking, a game change on the page never decides from the old answer (no cover lifted, no "sign in again")', async () => {
  const g = boot({ net: (p, t) => t > 5000 ? 'fail' : 'ok' });
  await g.until(4900); assert.equal(g.title(), null);
  await g.until(6000); g.back();                       // Back to this page: covered until a fresh answer comes, and none comes
  await g.until(16000); assert.equal(g.title(), CHECKING);
  for (const [i, game] of ['tag', 'manhunt', 'checkers'].entries()) { g.playing(game); await g.until(16500 + i * 500); assert.equal(g.title(), CHECKING, game); }
});

test('a refused sign-in is named, not blamed on the teacher or the internet', async () => {
  const g = boot({ net: itemsOnly(401) });
  await g.until(8000); assert.equal(g.title(), CHECKING);
  await g.until(35000); assert.equal(g.title(), 'Please sign in again');
});

test('sign-in scripts that failed to load are loaded again, so the page recovers without a reload', async () => {
  const g = boot({ net: () => 'ok', sdk: t => t > 15000 });
  await g.until(12000); assert.equal(g.title(), CHECKING);
  await g.until(28000); assert.ok(g.loads() >= 2); assert.equal(g.title(), null);
});
