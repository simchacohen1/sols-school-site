'use strict';
/* The lock check must not give up for good when it fails to start (a sign-in that is slow to come back, a connection that is down while
   the page loads). Real bug found in the 12-boy stability check: the tool stayed open with no lock check until a reload.
   Same stand-in setup as tests/student-lock-browser.test.cjs: the database is replaced, the test pushes the lock data. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const ORIGIN = 'https://lock.test';
let chromium = null;
try { chromium = require('playwright').chromium; } catch { /* not installed */ }
const {blockLiveNetwork}=require('./helpers/block-live-network.cjs');
const skip = chromium ? false : 'Playwright is not installed';

const PAGE = '<!doctype html><title>Gematria</title><body><main id="app">GEMATRIA ACTIVITY</main>' +
  '<script defer src="/student-lock.js?v=test" data-feature="gematria"></script>';

// `failReads` = how many membership reads fail (permission denied, as before the saved sign-in is back) before they work.
const stubs = failReads => `(() => {
  try { if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');sessionStorage.setItem('b3Games_studentId','test-boy');} } catch (e) {}
  window.B3_FIREBASE_CONFIG = { projectId: 'x' };
  window.B3LockRetryMs = 150;
  let left = ${failReads}; window.__reads = 0;
  const handlers = {};
  const memberships = { 'b3-2026_ET1': { workspaceId: 'b3-2026', classId: 'ET1', active: true } };
  const db = { ref: p => ({
    once: async () => { if (p.endsWith('/memberships')) { window.__reads++; if (left-- > 0) throw new Error('permission_denied'); return { val: () => memberships }; } return { val: () => null }; },
    on: (_e, cb) => { handlers[p] = cb; } }) };
  window.firebase = { apps: [{}], database: () => db, auth: () => ({ authStateReady: async () => {} }) };
  window.__push = (classId, locks) => { const cb = handlers['b3Games/workspaces/b3-2026/classes/' + classId + '/locks']; if (!cb) throw new Error('not subscribed'); cb({ val: () => locks }); };
  window.__subscribed = () => Object.keys(handlers);
})();`;

async function open(t, failReads) {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const context = await browser.newContext(); await blockLiveNetwork(context);
  await context.addInitScript(stubs(failReads));
  await context.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    if (u.pathname === '/gematria/index.html') return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
    const file = path.join(ROOT, u.pathname);
    if (file.startsWith(ROOT) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(file) });
    return route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  await page.goto(ORIGIN + '/gematria/index.html');
  return page;
}
const coverUp = page => page.evaluate(() => { const c = document.getElementById('b3StudentLockCover'); return !!c && !c.hidden && getComputedStyle(c).display !== 'none'; });
const noticeUp = page => page.evaluate(() => { const n = document.getElementById('b3LockCheckNotice'); return !!n && !n.hidden && getComputedStyle(n).display !== 'none'; });

test('a lock check that fails to start twice keeps trying, then locks the page with no reload', { skip }, async t => {
  const page = await open(t, 2);
  await page.waitForFunction(() => window.__subscribed && window.__subscribed().length >= 1, null, { timeout: 8000 });
  assert.ok(await page.evaluate(() => window.__reads) >= 3, 'it read again after each failure');
  await page.evaluate(() => window.__push('ET1', { features: { gematria: { locked: true } } }));
  await page.waitForFunction(() => { const c = document.getElementById('b3StudentLockCover'); return c && !c.hidden; }, null, { timeout: 3000 });
  assert.equal(await noticeUp(page), false, 'two failures are not worth a message');
  assert.equal(await page.evaluate(() => window.B3StudentLock.checkFailures()), 0, 'working again');
});

test('a check that still cannot start shows a small notice in its own row, and it goes away by itself when the check works', { skip }, async t => {
  const page = await open(t, 5);
  await page.waitForFunction(() => { const n = document.getElementById('b3LockCheckNotice'); return n && !n.hidden; }, null, { timeout: 8000 });
  assert.match(await page.locator('#b3LockCheckNotice').innerText(), /Can't check your teacher's locks right now/);
  // In its own row: part of the page flow (not floating), and the page content is pushed below it.
  const geo = await page.evaluate(() => {
    const n = document.getElementById('b3LockCheckNotice'), m = document.getElementById('app'), a = n.getBoundingClientRect(), b = m.getBoundingClientRect();
    return { position: getComputedStyle(n).position, noticeBottom: a.bottom, contentTop: b.top };
  });
  assert.notEqual(geo.position, 'fixed'); assert.notEqual(geo.position, 'absolute');
  assert.ok(geo.contentTop >= geo.noticeBottom - 0.5, 'the notice does not sit on top of the page');
  // It keeps trying and recovers on its own.
  await page.waitForFunction(() => window.__subscribed().length >= 1, null, { timeout: 8000 });
  await page.waitForFunction(() => { const n = document.getElementById('b3LockCheckNotice'); return !n || n.hidden; }, null, { timeout: 3000 });
  await page.evaluate(() => window.__push('ET1', { features: { gematria: { locked: true } } }));
  await page.waitForFunction(() => { const c = document.getElementById('b3StudentLockCover'); return c && !c.hidden; }, null, { timeout: 3000 });
  assert.equal(await coverUp(page), true);
});

test('the notice has a close button that works', { skip }, async t => {
  const page = await open(t, 1000);
  await page.waitForFunction(() => { const n = document.getElementById('b3LockCheckNotice'); return n && !n.hidden; }, null, { timeout: 8000 });
  await page.locator('#b3LockCheckNotice button').click();
  assert.equal(await noticeUp(page), false);
  await page.waitForTimeout(600);
  assert.equal(await noticeUp(page), false, 'a closed notice stays closed while the problem lasts');
  assert.ok(await page.evaluate(() => window.__reads) > 4, 'and it is still trying in the background');
});

test('a healthy start shows no notice and does not keep reading the memberships', { skip }, async t => {
  const page = await open(t, 0);
  await page.waitForFunction(() => window.__subscribed().length >= 1, null, { timeout: 5000 });
  await page.waitForTimeout(800);
  assert.equal(await noticeUp(page), false);
  assert.equal(await page.evaluate(() => window.__reads), 1, 'one read, no retry loop left running');
});
