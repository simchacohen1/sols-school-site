import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The student's connection banner: nothing during normal connecting, ONE small banner only when connecting takes longer than
// about 5 seconds, never stacked, and gone the moment he is connected. Runs in the session's OWN temporary class.
//   FTT_BANNER_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_BANNER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BANNER_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_BANNER_SHOTS || path.join('staging-results', 'banner-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !studentAccount, 'Needs FTT_BANNER_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'banner', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

// Watches every banner-like element on the student's page: how many are visible at once, and when the first one showed.
const WATCH = () => {
  const w = window as any;
  w.__banner = { maxVisible: 0, firstVisibleAt: 0, firstStatusAt: 0, visibleNow: 0, texts: [] as string[] };
  const t0 = performance.now();
  setInterval(() => {
    if (w.ClassPointerLinkStatus && !w.__banner.firstStatusAt) w.__banner.firstStatusAt = Math.round(performance.now() - t0); // the first connection step
    const els = Array.from(document.querySelectorAll('#fttConnectionSign,#fttClassLinkStatus'));
    const vis = els.filter(e => getComputedStyle(e).display !== 'none' && (e as HTMLElement).offsetHeight > 0);
    w.__banner.visibleNow = vis.length;
    if (vis.length > w.__banner.maxVisible) w.__banner.maxVisible = vis.length;
    if (vis.length && !w.__banner.firstVisibleAt) w.__banner.firstVisibleAt = Math.round(performance.now() - t0);
    for (const e of vis) { const t = (e.textContent || '').trim(); if (t && !w.__banner.texts.includes(t)) w.__banner.texts.push(t); }
  }, 100);
};
// Makes the connection services unreachable while window.__blockPeer is true, like a school network that blocks them.
const BLOCKABLE = () => {
  const Real = window.WebSocket;
  (window as any).__blockPeer = false;
  (window as any).WebSocket = function (url: string, protocols?: string | string[]) {
    const blocked = (window as any).__blockPeer && /peerjs\.com|peer\.sols\.tools/.test(String(url));
    return new Real(blocked ? 'wss://127.0.0.1:1/' : url, protocols as any);
  } as any;
  Object.assign((window as any).WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3, prototype: Real.prototype });
};

async function newPage(browser: Browser, width: number, height: number, student: boolean, blockedAtStart = false) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  if (student) {
    await ctx.addInitScript(BLOCKABLE);
    if (blockedAtStart) await ctx.addInitScript(() => { (window as any).__blockPeer = true; });
    await ctx.addInitScript(WATCH);
  }
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}
async function openTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
}
async function signInStudent(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const banner = (page: Page) => page.evaluate(() => (window as any).__banner as { maxVisible: number; firstVisibleAt: number; firstStatusAt: number; visibleNow: number; texts: string[] });

test('normal connecting: no banner, no "Connected" note, nothing stacked', async ({ browser }) => {
  const teacher = await newPage(browser, 1400, 900, false);
  const boy = await newPage(browser, 1100, 850, true);
  await openTeacher(teacher);
  await signInStudent(boy);
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 120000 });
  await boy.waitForTimeout(4000); // the old green "Connected to class" note used to show for 3 seconds now
  const b = await banner(boy);
  console.log('NORMAL banner log', JSON.stringify(b));
  expect(b.visibleNow, 'connected: no banner showing').toBe(0);
  expect(b.maxVisible, 'never two banners at once').toBeLessThanOrEqual(1);
  expect(b.texts.join(' | '), 'no "Connected to class" note and no "moved to a new lesson" note').not.toMatch(/Connected to class|moved to a new lesson/);
  expect(await boy.locator('#fttClassLinkStatus').count()).toBe(0);
  await shot(boy, 'normal-connected-no-banner');
});

test('trouble: nothing for the first seconds, then ONE small banner, gone when connected', async ({ browser }) => {
  const teacher = await newPage(browser, 1400, 900, false);
  const boy = await newPage(browser, 1100, 850, true, true); // connection services blocked from the start
  await openTeacher(teacher);
  await signInStudent(boy);
  // After about 5 seconds of trouble one small banner appears (and not before).
  await expect.poll(async () => (await banner(boy)).visibleNow, { timeout: 40000 }).toBe(1);
  const first = await banner(boy);
  console.log('BANNER log', JSON.stringify(first));
  expect(first.firstStatusAt, 'the connection attempt was seen').toBeGreaterThan(0);
  expect(first.firstVisibleAt - first.firstStatusAt, 'no banner during the first ~5 seconds').toBeGreaterThanOrEqual(4500);
  expect(first.firstVisibleAt - first.firstStatusAt, 'but it does appear soon after').toBeLessThanOrEqual(15000);
  await shot(boy, 'trouble-one-banner');
  await boy.waitForTimeout(8000); // stays one banner, text may change from amber "Connecting" to a reason
  const mid = await banner(boy);
  expect(mid.maxVisible, 'never stacked').toBe(1);
  expect(mid.texts.join(' | ')).toMatch(/Connecting to your teacher|Can.t reach your teacher|Reconnecting/);
  expect(mid.texts.join(' | '), 'plain words only').not.toMatch(/peerjs|port|443|server|service|network|error/i);
  await shot(boy, 'trouble-still-one-banner');
  // The network comes back: the banner disappears by itself and the teacher sees the boy.
  await boy.evaluate(() => { (window as any).__blockPeer = false; });
  await expect.poll(async () => (await banner(boy)).visibleNow, { timeout: 90000 }).toBe(0);
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 90000 });
  const end = await banner(boy);
  expect(end.maxVisible).toBe(1);
  await shot(boy, 'recovered-banner-gone');
});
