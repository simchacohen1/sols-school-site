import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCredentials } from './staging-common';
import { classAccess, stagingDb } from './fresh-boys';

// How many seconds behind are the Student Screens? (owner, 2026-12-22: the teacher could not see what the boys are doing now.)
// Measured with fictional boys: a tile in the grid, the boy opened large, a boy on a slow line, and a boy who opens another page.
// Teacher and boys run on one machine, so one clock times both ends.
//   FTT_LATENCY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app   (GitHub Actions: students=5 to 12, FTT_LATENCY_BOYS)
const SITE = String(process.env.FTT_LATENCY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LATENCY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LATENCY_SHOTS || path.join('staging-results', 'latency-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacher = loadCredentials()?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const made = process.env.FTT_LATENCY_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_LATENCY_BOYS, 'utf8')) : null;
const boys: { id: string; name: string; passcode: string }[] = made?.boys || [];
const CLASS = made?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
test.skip(!SITE || !teacher?.email || boys.length < 3 || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs FTT_LATENCY_PREVIEW, the staging credentials and the run\'s fictional boys (students=5 or more).');
test.setTimeout(1500000);
test.use({ actionTimeout: 60000 });

const TOUR = ['/chazara/index.html', '/davening_student_app_et/index.html', '/shorashim/revamp/index.html', '/record_pesukim/student.html', '/rashi-letters/student.html', '/yiddish/index.html',
  '/gematria/index.html', '/halacha/index.html', '/sefer-hamitzvos/index.html', '/daily-checklist/index.html', '/weekly-quiz/index.html', '/'];
const SLOW_BYTES = 60000;   // a second: about half a megabit, a crowded school Wi-Fi
const contexts: BrowserContext[] = [];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
test.beforeAll(async () => {
  const policy = createRequire(path.resolve('package.json'))('./arcade-open-policy.js'), open: Record<string, boolean> = {};
  for (const item of policy.ITEMS) if (!item.exempt) open[item.id] = true;
  await stagingDb('PUT', `${classAccess(CLASS)}/defaultOn`, open);
});
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// On every boy page: a clock that travels with the picture, the page's address, and a line that can be made slow (what he sends waits
// in line exactly like on a real slow connection: the page's own "how much is waiting" number shows it).
function boyScript() {
  const w = window as any;
  if (window.top !== window) return;
  const put = (id: string, k: string, v: string) => { if (!document.body) return; let i = document.getElementById(id); if (!i) { i = document.createElement('i'); i.id = id; i.hidden = true; document.body.appendChild(i); } i.setAttribute(k, v); };
  setInterval(() => { put('fttWhere', 'data-where', location.pathname); put('fttClock', 'data-at', String(Date.now())); }, 100);
  document.addEventListener('DOMContentLoaded', () => put('fttWhere', 'data-where', location.pathname));
  const proto = RTCDataChannel.prototype as any, realSend = proto.send, real = Object.getOwnPropertyDescriptor(proto, 'bufferedAmount')!;
  const lines = new WeakMap<any, { list: any[]; bytes: number }>();
  const size = (d: any) => typeof d === 'string' ? d.length : d.byteLength ?? d.size ?? 0;
  proto.send = function (d: any) {
    if (!w.__slow) return realSend.call(this, d);
    let q = lines.get(this); if (!q) lines.set(this, q = { list: [], bytes: 0 });
    q.list.push(d instanceof ArrayBuffer ? d.slice(0) : ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d); q.bytes += size(d);
    if (q.list.length > 1) return;
    const next = () => { if (!q!.list.length) return; setTimeout(() => { const x = q!.list.shift(); q!.bytes -= size(x); try { if (this.readyState === 'open') realSend.call(this, x); } catch { /* closed */ } next(); }, w.__slow ? size(q!.list[0]) / w.__slow * 1000 : 0); };
    next();
  };
  Object.defineProperty(proto, 'bufferedAmount', { configurable: true, get() { return real.get!.call(this) + (lines.get(this)?.bytes || 0); } });
}
// On the teacher's page: how old is the clock in one boy's picture, sampled every 100 ms while it runs.
const lagOf = (t: Page, name: string, ms: number) => t.evaluate(async ({ who, ms }) => {
  const out: number[] = [], end = Date.now() + ms;
  while (Date.now() < end) {
    const tile = Array.from(document.querySelectorAll('.board-tile')).find(x => (x.querySelector('.board-name')?.textContent || '').startsWith(who));
    const large = document.querySelector('.board-mirror-large') as HTMLElement | null, box = large && large.offsetParent ? large : tile;
    for (const root of Array.from(box?.querySelectorAll('.lm-root') || []) as HTMLElement[]) if (root.style.visibility !== 'hidden') {
      const at = Number(root.querySelector('iframe')?.contentDocument?.getElementById('fttClock')?.getAttribute('data-at'));
      if (at) out.push(Date.now() - at);
    }
    await new Promise(r => setTimeout(r, 100));
  }
  out.sort((a, b) => a - b);
  const at = (p: number) => out.length ? Math.round(out[Math.min(out.length - 1, Math.floor(out.length * p))] / 10) / 100 : 999;
  return { samples: out.length, median: at(0.5), p95: at(0.95), worst: at(1) };
}, { who: name, ms });
const words = (t: Page, name: string) => t.evaluate(who => {
  const tile = Array.from(document.querySelectorAll('.board-tile')).find(x => (x.querySelector('.board-name')?.textContent || '').startsWith(who));
  return tile ? (Array.from(tile.querySelectorAll('span')) as HTMLElement[]).filter(s => s.offsetParent && s.textContent).map(s => s.textContent).join(' | ') : '(no tile)';
}, name);
// How long until his tile shows this page, and every label seen on the way.
const follow = (t: Page, name: string, want: string, ms = 40000) => t.evaluate(async ({ who, want, ms }) => {
  const from = Date.now(), labels: string[] = [];
  while (Date.now() - from < ms) {
    const tile = Array.from(document.querySelectorAll('.board-tile')).find(x => (x.querySelector('.board-name')?.textContent || '').startsWith(who));
    const tag = tile?.querySelector('.board-held-tag') as HTMLElement | null, text = tag && !tag.hidden ? tag.textContent || '' : '';
    if (text && labels[labels.length - 1] !== text) labels.push(text);
    for (const root of Array.from(tile?.querySelectorAll('.lm-root') || []) as HTMLElement[]) if (root.style.visibility !== 'hidden' && root.querySelector('iframe')?.contentDocument?.getElementById('fttWhere')?.getAttribute('data-where') === want) return { ok: true, secs: Math.round((Date.now() - from) / 100) / 10, labels };
    await new Promise(r => setTimeout(r, 50));
  }
  return { ok: false, secs: ms / 1000, labels };
}, { who: name, want, ms });

test('how many seconds behind the Student Screens are', async ({ browser }) => {
  const report: any = { boys: boys.length }, problems: string[] = [];
  const say = (what: string, r: any) => { report[what] = r; console.log('LATENCY ' + what + ' ' + JSON.stringify(r)); };
  const mk = async (boy: boolean) => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); if (boy) await c.addInitScript(boyScript); return c; };
  const t = await (await mk(false)).newPage();
  t.on('dialog', d => d.accept().catch(() => undefined));
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

  let passes = 0;   // how many times a boy's page asked the school server for a pass (each one reads the database)
  const pages: Page[] = [];
  for (const boy of boys) {
    const p = await (await mk(true)).newPage(); pages.push(p); p.on('dialog', d => d.accept().catch(() => undefined));
    p.on('request', r => { if (r.method() === 'POST' && /"action":"joinIssue"/.test(r.postData() || '')) passes += 1; });
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
    const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true }), bar = p.locator('#studentBar:not(.hidden)');
    await pick.or(bar).first().waitFor({ timeout: 60000 });
    if (await pick.isVisible()) await pick.click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  }
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 240000 }).toBeGreaterThanOrEqual(boys.length);
  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(boys.length);
  await expect.poll(() => t.evaluate(() => document.querySelectorAll('.board-tile .board-mirror .replayer-wrapper').length), { timeout: 120000 }).toBe(boys.length);
  await t.waitForTimeout(4000);
  const [one, two] = pages, [A, B] = boys;

  // ---- 1. Good line: the grid, then one boy large ----
  const grid = await lagOf(t, A.name, 10000); say('grid', grid); await shot(t, 'grid');
  if (grid.p95 > 2) problems.push('grid is ' + grid.p95 + ' s behind');
  await t.locator('.board-tile', { hasText: A.name }).click(); await t.waitForTimeout(3000);
  const large = await lagOf(t, A.name, 10000); say('large', large); await shot(t, 'one-boy-large');
  if (large.p95 > 1) problems.push('the boy opened large is ' + large.p95 + ' s behind');
  await t.getByRole('button', { name: /Back to gallery/ }).click();
  const again = await lagOf(t, B.name, 6000); say('grid after closing the large view', again);
  await t.waitForTimeout(3000);

  // ---- 2. Slow line: his page moves a lot (a game drawn on a canvas, and a list that keeps changing) ----
  await two.evaluate(rate => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; c.style.cssText = 'position:fixed;left:10px;top:120px;width:640px;height:360px;z-index:4'; document.body.appendChild(c);
    const x = c.getContext('2d')!;
    setInterval(() => { for (let i = 0; i < 500; i++) { x.fillStyle = `hsl(${Math.random() * 360} 80% 50%)`; x.fillRect(Math.random() * 640, Math.random() * 360, 24, 24); } }, 80);
    (window as any).__slow = rate;
  }, SLOW_BYTES);
  await t.locator('.board-tile', { hasText: B.name }).click(); await t.waitForTimeout(20000);
  const slow = await lagOf(t, B.name, 20000); say('slow line, large', slow);
  await shot(t, 'slow-line-large');
  if (slow.p95 > 5) problems.push('on a slow line the boy opened large is ' + slow.p95 + ' s behind');
  await t.getByRole('button', { name: /Back to gallery/ }).click(); await t.waitForTimeout(15000);
  const slowGrid = await lagOf(t, B.name, 15000); say('slow line, grid', { ...slowGrid, words: await words(t, B.name) });
  if (slowGrid.p95 > 6) problems.push('on a slow line the tile is ' + slowGrid.p95 + ' s behind');
  // A line so slow that he must fall behind: the tile has to say so.
  await two.evaluate(() => { (window as any).__slow = 6000; });
  let late = ''; for (const end = Date.now() + 60000; Date.now() < end && !/sec behind/.test(late);) { await t.waitForTimeout(500); late = await words(t, B.name); }
  say('very slow line, the tile says', late); await shot(t, 'very-slow-line-label');
  if (!/sec behind/.test(late)) problems.push('a tile that is behind does not say so');
  await two.goto(SITE + '/', { waitUntil: 'domcontentloaded' });

  // ---- 3. He opens another page ----
  const changes: any[] = [], passesBefore = passes;
  for (let round = 0; round < 2; round++) for (const where of TOUR) {
    await one.goto(SITE + where, { waitUntil: 'domcontentloaded' });
    const landed = await one.evaluate(() => location.pathname), r = await follow(t, A.name, landed);
    const conn = await one.evaluate(() => (window as any).ClassPointerConn?.state?.()).catch(() => null);
    changes.push({ where, ...r, failures: conn?.failures, second: conn?.secondTry, steps: conn?.steps, loaded: await one.evaluate(() => Math.round(performance.getEntriesByType('navigation').map((e: any) => e.domContentLoadedEventEnd)[0] || 0)).catch(() => 0) }); console.log('PAGE ' + JSON.stringify(changes[changes.length - 1]));
    await one.waitForTimeout(1500);
  }
  const secs = changes.map(c => c.secs).sort((a, b) => a - b);
  say('page changes', { count: secs.length, median: secs[Math.floor(secs.length / 2)], p90: secs[Math.floor(secs.length * 0.9)], worst: secs[secs.length - 1], passesAsked: passes - passesBefore, saidOpening: changes.filter(c => c.labels.some((l: string) => /Opening next page/.test(l))).length });
  await shot(t, 'after-page-changes');
  if (changes.some(c => !c.ok)) problems.push('a tile never showed the new page');
  if (secs[Math.floor(secs.length / 2)] > 3) problems.push('a page change usually takes ' + secs[Math.floor(secs.length / 2)] + ' s');
  if (secs[secs.length - 1] > 10) problems.push('the slowest page change took ' + secs[secs.length - 1] + ' s');

  report.changes = changes; fs.writeFileSync(path.join(SHOTS, 'latency-report.json'), JSON.stringify(report, null, 1));
  console.log('LATENCY REPORT ' + JSON.stringify({ ...report, changes: undefined }), JSON.stringify(problems));
  expect(problems, 'Student Screens are close to real time').toEqual([]);
});
