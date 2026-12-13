'use strict';
// Teacher Labs "Follow me": the tool helper (labs/sols-lab.js), the page's bridge (labs/bridge.js) and the decisions
// (labs/follow.js). Regression tests for: lock + go-to-page, late join, a tool that moves away while locked, teacher going
// away, the "14 / 15 following" count, unsupported tools, and messages from the wrong window.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const bridge = require('../labs/bridge.js');
const Follow = require('../labs/follow.js');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 5));

// ---- the helper inside the tool ----
function loadHelper() {
  const listeners = [];
  const posted = [];
  const parent = { postMessage: (m) => posted.push(m) };
  const win = { parent, addEventListener: (t, f) => listeners.push(f) };
  win.window = win;
  const ctx = { window: win, localStorage: { getItem() { return null; }, setItem() {} }, Promise, setTimeout, clearTimeout };
  vm.runInNewContext(read('labs/sols-lab.js'), ctx);
  const fromParent = (data, source = parent) => listeners.forEach((f) => f({ source, data }));
  return { lab: win.SolsLab, posted, fromParent };
}

test('helper: page() tells SOLS the page; bad pages are refused before anything is sent', async () => {
  const h = loadHelper();
  const p = h.lab.page(2, 4);
  const msg = h.posted.pop();
  assert.deepEqual(JSON.parse(JSON.stringify({ op: msg.op, args: msg.args })), { op: 'page', args: { page: 2, total: 4 } });
  h.fromParent({ solsLab: 1, id: msg.id, ok: true, result: true });
  assert.equal(await p, true);
  for (const [n, t] of [[0, 4], [5, 4], [1.5, 4], [1, 501], ['x', 2]]) {
    await assert.rejects(h.lab.page(n, t), /whole number/);
  }
  assert.equal(h.posted.length, 0);
});

test('helper: onGoToPage and onLock get the pushes; a push that came before the tool listened is kept', async () => {
  const h = loadHelper();
  h.fromParent({ solsLab: 1, push: 'goToPage', page: 3 });
  h.fromParent({ solsLab: 1, push: 'lock', locked: true });
  const pages = [], locks = [];
  h.lab.onGoToPage((n) => pages.push(n));
  h.lab.onLock((l) => locks.push(l));
  await tick();
  assert.deepEqual(pages, [3], 'late join: the waiting page is delivered once');
  assert.deepEqual(locks, [true], 'the lock that is already on is delivered');
  h.fromParent({ solsLab: 1, push: 'goToPage', page: 4 });
  h.fromParent({ solsLab: 1, push: 'lock', locked: false });
  assert.deepEqual(pages, [3, 4]);
  assert.deepEqual(locks, [true, false]);
});

test('helper: pushes from another window or with bad values are ignored', async () => {
  const h = loadHelper();
  const pages = [], locks = [];
  h.lab.onGoToPage((n) => pages.push(n));
  h.lab.onLock((l) => locks.push(l));
  h.fromParent({ solsLab: 1, push: 'goToPage', page: 2 }, { postMessage() {} });
  h.fromParent({ solsLab: 1, push: 'goToPage', page: 0 });
  h.fromParent({ solsLab: 1, push: 'goToPage', page: '2' });
  h.fromParent({ solsLab: 1, push: 'goToPage', page: 2.5 });
  h.fromParent({ solsLab: 1, push: 'lock', locked: 'yes' });
  h.fromParent({ solsLab: 1, push: 'navigate', url: 'https://example.com' });
  await tick();
  assert.deepEqual(pages, []);
  assert.deepEqual(locks, []);
});

test('helper: opened on your own computer, page() still works (pretend mode)', async () => {
  const ctx = { window: { addEventListener() {} }, localStorage: { getItem() { return null; }, setItem() {} }, Promise, setTimeout, clearTimeout };
  ctx.window.parent = ctx.window;
  vm.runInNewContext(read('labs/sols-lab.js'), ctx);
  assert.equal(await ctx.window.SolsLab.page(1, 3), true);
});

// ---- the bridge on the SOLS page ----
function fakeWindows() {
  const listeners = [], sent = [];
  const toolWin = { postMessage: (m) => sent.push(m) };
  const win = { addEventListener: (t, f) => listeners.push(f), removeEventListener: (t, f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); } };
  const fire = (data, source = toolWin) => listeners.forEach((f) => f({ source, data }));
  return { win, frame: { contentWindow: toolWin }, sent, fire };
}
const baseOps = { me: () => ({}), save: () => true, load: () => null, classList: () => [], allWork: () => [] };

test('bridge: page reports reach the page only from its own frame and only when valid', async () => {
  const w = fakeWindows(); const got = [];
  bridge.attach({ frame: w.frame, win: w.win, ops: { ...baseOps, page: (p) => got.push(p) } });
  w.fire({ solsLab: 1, id: 1, op: 'page', args: { page: 2, total: 5 } }, { postMessage() {} });
  w.fire({ solsLab: 1, id: 2, op: 'page', args: { page: 2, total: 5 } });
  w.fire({ solsLab: 1, id: 3, op: 'page', args: { page: 6, total: 5 } });
  w.fire({ solsLab: 1, id: 4, op: 'page', args: { page: 1, total: 900 } });
  await tick();
  assert.deepEqual(got, [{ page: 2, total: 5 }]);
  assert.deepEqual(w.sent.map((m) => [m.id, m.ok]).sort(), [[2, true], [3, false], [4, false]]);
});

test('bridge: a page without Follow me (no page op) still answers true, so old pages never break a tool', async () => {
  const w = fakeWindows();
  bridge.attach({ frame: w.frame, win: w.win, ops: baseOps });
  w.fire({ solsLab: 1, id: 1, op: 'page', args: { page: 1, total: 1 } });
  await tick();
  assert.deepEqual(w.sent.pop(), { solsLab: 1, id: 1, ok: true, result: true });
});

test('bridge: push sends only goToPage and lock, with plain values, and nothing after detach', () => {
  const w = fakeWindows();
  const b = bridge.attach({ frame: w.frame, win: w.win, ops: baseOps });
  assert.equal(b.push('goToPage', { page: 3 }), true);
  assert.equal(b.push('lock', { locked: true }), true);
  assert.equal(b.push('goToPage', { page: 0 }), false);
  assert.equal(b.push('lock', { locked: 1 }), false);
  assert.equal(b.push('navigate', { url: 'x' }), false);
  assert.deepEqual(w.sent, [{ solsLab: 1, push: 'goToPage', page: 3 }, { solsLab: 1, push: 'lock', locked: true }]);
  b.detach();
  assert.equal(b.push('lock', { locked: false }), false);
  assert.equal(w.sent.length, 2);
});

// ---- the decisions ----
function fakeClock() {
  let t = 1000000; const every = [];
  return {
    now: () => t,
    setInterval: (f, ms) => { every.push({ f, ms, last: t }); return every.length - 1; },
    clearInterval: (id) => { every[id] = null; },
    setTimeout: (f, ms) => { every.push({ f, ms, last: t, once: true }); return every.length - 1; },
    clearTimeout: (id) => { every[id] = null; },
    advance(ms) {
      const end = t + ms;
      while (t < end) {
        t = Math.min(end, t + 1000);
        every.forEach((e, i) => { if (e && t - e.last >= e.ms) { e.last = t; if (e.once) every[i] = null; e.f(); } });
      }
    }
  };
}
function fakeStore() {
  const s = { stateCbs: [], seenCbs: [], seenWrites: [], stateWrites: [], cleared: 0, fail: false };
  s.api = {
    watchState: (cb) => { s.stateCbs.push(cb); return () => {}; },
    watchSeen: (cb) => { s.seenCbs.push(cb); return () => {}; },
    writeSeen: (p) => s.seenWrites.push(p),
    clearSeen: () => { s.cleared += 1; },
    setState: (v) => { if (s.fail) return Promise.reject(new Error('denied')); s.stateWrites.push(v); return Promise.resolve(); }
  };
  s.state = (v) => s.stateCbs.forEach((cb) => cb(v));
  s.seen = (v) => s.seenCbs.forEach((cb) => cb(v));
  return s;
}

test('boy: locked and sent to the teacher page; moves with him; free again when off', () => {
  const c = fakeClock(), st = fakeStore(), pushed = [];
  const boy = Follow.student({ ...c, store: st.api, push: (type, d) => pushed.push([type, d]) });
  assert.deepEqual(st.seenWrites, [0], 'he is counted as having the tool open before it reports a page');
  st.state({ on: true, page: 3, total: 5, at: c.now() });
  assert.deepEqual(pushed, [], 'nothing is pushed before the tool has reported a page (it may not be listening yet)');
  boy.toolPage({ page: 1, total: 5 });
  assert.deepEqual(pushed, [['lock', { locked: true }], ['goToPage', { page: 3 }]]);
  boy.toolPage({ page: 3, total: 5 });
  st.state({ on: true, page: 4, total: 5, at: c.now() });
  assert.deepEqual(pushed.slice(2), [['goToPage', { page: 4 }]]);
  boy.toolPage({ page: 4, total: 5 });
  st.state({ on: false, page: 4, total: 5, at: c.now() });
  assert.deepEqual(pushed.slice(3), [['lock', { locked: false }]]);
  boy.toolPage({ page: 2, total: 5 });
  assert.equal(pushed.length, 4, 'when off he moves freely');
  assert.deepEqual(st.seenWrites, [0, 1, 3, 4, 2]);
});

test('boy: a tool that moves away by itself while locked is sent back', () => {
  const c = fakeClock(), st = fakeStore(), pushed = [];
  const boy = Follow.student({ ...c, store: st.api, push: (type, d) => pushed.push([type, d]) });
  st.state({ on: true, page: 2, total: 5, at: c.now() });
  boy.toolPage({ page: 2, total: 5 });
  boy.toolPage({ page: 5, total: 5 });
  assert.deepEqual(pushed, [['lock', { locked: true }], ['goToPage', { page: 2 }]]);
});

test('boy: joining late, refreshing or reconnecting lands on the teacher page', () => {
  const c = fakeClock(), st = fakeStore(), pushed = [];
  const boy = Follow.student({ ...c, store: st.api, push: (type, d) => pushed.push([type, d]) });
  st.state({ on: true, page: 4, total: 6, at: c.now() - 20000 });
  boy.toolPage({ page: 1, total: 6 });
  assert.deepEqual(pushed, [['lock', { locked: true }], ['goToPage', { page: 4 }]]);
});

test('boy: a teacher who went away (no refresh for 90 seconds) no longer holds him', () => {
  const c = fakeClock(), st = fakeStore(), pushed = [];
  const boy = Follow.student({ ...c, store: st.api, push: (type, d) => pushed.push([type, d]) });
  st.state({ on: true, page: 2, total: 3, at: c.now() });
  boy.toolPage({ page: 2, total: 3 });
  c.advance(Follow.STALE_MS + 6000);
  assert.deepEqual(pushed, [['lock', { locked: true }], ['lock', { locked: false }]]);
  boy.stop();
  assert.equal(st.cleared, 1, 'closing the tool clears his own entry');
});

test('boy: a tool that never reports a page is never pushed anything', () => {
  const c = fakeClock(), st = fakeStore(), pushed = [];
  Follow.student({ ...c, store: st.api, push: (type, d) => pushed.push([type, d]) });
  st.state({ on: true, page: 2, total: 3, at: c.now() });
  c.advance(60000);
  assert.deepEqual(pushed, []);
});

test('teacher: Follow me sends his page, follows his moves, refreshes, and counts who is with him', async () => {
  const c = fakeClock(), st = fakeStore(), views = [];
  const tch = Follow.teacher({ ...c, store: st.api, push: () => {}, onView: (v) => views.push(v) });
  st.state(null);
  tch.toolPage({ page: 2, total: 5 });
  assert.equal(await tch.setOn(true), true);
  assert.deepEqual(st.stateWrites, [{ on: true, page: 2, total: 5 }]);
  tch.toolPage({ page: 3, total: 5 });
  await tick();
  assert.deepEqual(st.stateWrites[1], { on: true, page: 3, total: 5 });
  const at = c.now();
  st.seen({ s1: { page: 3, at }, s2: { page: 3, at }, s3: { page: 1, at }, old: { page: 3, at: at - Follow.SEEN_FRESH_MS - 1 } });
  const v = tch.view();
  assert.deepEqual([v.on, v.following, v.present], [true, 2, 3], '2 / 3 following; a boy who left long ago is not counted');
  c.advance(Follow.HEARTBEAT_MS);
  await tick();
  assert.ok(st.stateWrites.length >= 3, 'the state is refreshed while on');
  await tch.setOn(false);
  assert.deepEqual(st.stateWrites.at(-1), { on: false, page: 3, total: 5 });
  const n = st.stateWrites.length;
  tch.toolPage({ page: 4, total: 5 });
  await tick();
  assert.equal(st.stateWrites.length, n, 'when off his moves are not sent');
});

test('teacher: a tool that does not report a page shows "does not support Follow me" and cannot be turned on', async () => {
  const c = fakeClock(), st = fakeStore();
  const tch = Follow.teacher({ ...c, store: st.api, push: () => {} });
  assert.equal(tch.view().unsupported, false, 'not decided before the wait');
  c.advance(Follow.SUPPORT_WAIT_MS);
  assert.equal(tch.view().unsupported, true);
  assert.equal(await tch.setOn(true), false);
  assert.deepEqual(st.stateWrites, []);
});

test('teacher: a refused write (not his class) shows an error and leaves Follow me off', async () => {
  const c = fakeClock(), st = fakeStore();
  const tch = Follow.teacher({ ...c, store: st.api, push: () => {} });
  tch.toolPage({ page: 1, total: 2 });
  st.fail = true;
  assert.equal(await tch.setOn(true), false);
  assert.equal(tch.view().on, false);
  assert.match(tch.view().error, /could not be changed/);
});

test('teacher: reloading while the class still follows him picks up on, and leaving lets the boys go', async () => {
  const c = fakeClock(), st = fakeStore(), pushed = [];
  const tch = Follow.teacher({ ...c, store: st.api, push: (type, d) => pushed.push([type, d]) });
  st.state({ on: true, page: 4, total: 5, at: c.now() - 10000 });
  tch.toolPage({ page: 1, total: 5 });
  assert.deepEqual(pushed, [['goToPage', { page: 4 }]], 'his own tool goes back to the page the class is on');
  assert.equal(tch.view().on, true);
  tch.toolPage({ page: 4, total: 5 });
  tch.stop();
  await tick();
  assert.deepEqual(st.stateWrites.at(-1), { on: false, page: 4, total: 5 });
});

test('the viewer loads the Follow me code and the guide tells ChatGPT about the page functions', () => {
  const view = read('labs/view.html');
  assert.match(view, /<script src="follow\.js\?v=[^"]+"><\/script>/);
  assert.match(view, /id="followBtn"/);
  // The switch box sets display:flex, so it needs its own [hidden] rule or boys see a Follow me button (staging run 2026-12-12).
  assert.match(view, /\.bar \.follow\[hidden\]\{display:none\}/);
  assert.match(view, /<span class="follow" id="follow" hidden>/);
  assert.match(view, /doesn.t support Follow me/);
  assert.match(view, /labFollow\//);
  const guide = read('labs/guide.html');
  assert.match(guide, /SolsLab\.page\(/);
  assert.match(guide, /SolsLab\.onGoToPage\(/);
  assert.match(guide, /SolsLab\.onLock\(/);
});

test('the sample tool is built in pages and uses all three Follow me functions', () => {
  const html = read('labs/samples/follow-me-sample.html');
  assert.match(html, /<script src="sols-lab\.js"><\/script>/);
  assert.match(html, /SolsLab\.page\(page, TOTAL\)/);
  assert.match(html, /SolsLab\.onGoToPage\(/);
  assert.match(html, /SolsLab\.onLock\(/);
  assert.doesNotMatch(html, /https?:\/\//, 'nothing from the internet');
  assert.match(read('labs/guide.html'), /samples\/follow-me-sample\.html/);
});
