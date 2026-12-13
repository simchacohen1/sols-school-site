import { test, expect, type BrowserContext, type Page, type CDPSession } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Show to class: the teacher shows ONE boy's live page to every boy, large, with his name on top, until the teacher presses Stop.
// A boy can only ask ("I want to show"); the teacher approves or declines. Runs on a staging preview with the fictional boys only:
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="present-to-class.spec.ts" -f students=3
// (the workflow makes its own temporary class and sets FTT_PRESENT_PREVIEW / FTT_PRESENT_CLASS / FTT_PRESENT_SHOTS).
const SITE = String(process.env.FTT_PRESENT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PRESENT_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_PRESENT_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_PRESENT_SHOTS || path.join('staging-results', 'present-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = (credentials?.adultAccounts.find(a => a.role === 'owner') || credentials?.adultAccounts.find(a => a.role === 'teacher')) as any;
const boys = (credentials?.studentAccounts || []).filter(b => b.classId === 'TEST-ALEF').slice(0, 3);   // the runner enrols the fictional boys A1, A2, A3 in the temporary class
test.skip(!SITE || !CLASS || !teacher || boys.length < 3, 'NOT VERIFIED: needs FTT_PRESENT_PREVIEW, FTT_PRESENT_CLASS, the fictional credentials and 3 fictional boys.');
test.setTimeout(900000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const cpu = async (cdp: CDPSession, ms: number) => {
  const read = async () => { const { metrics } = await cdp.send('Performance.getMetrics'); return { task: metrics.find(m => m.name === 'TaskDuration')?.value || 0, at: Date.now() }; };
  const a = await read(); await new Promise(r => setTimeout(r, ms)); const b = await read();
  return Math.round(((b.task - a.task) / ((b.at - a.at) / 1000)) * 1000) / 10;
};

test('the teacher shows one boy to the class: request, decline, approve, big view with his name, one at a time, Stop', async ({ browser }) => {
  const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);

  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const bar = p.locator('#studentBar:not(.hidden)');
    if (!(await bar.isVisible().catch(() => false))) {
      await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
      await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
      const pick = p.getByRole('button', { name: /Temp Test/ }).first();
      await pick.or(bar).first().waitFor({ timeout: 60000 });
      if (await pick.isVisible().catch(() => false)) await pick.click();
    }
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  };
  const [A, B, C] = [await mk(), await mk(), await mk()];
  await signIn(A, boys[0]); await signIn(B, boys[1]); await signIn(C, boys[2]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000, message: 'all 3 boys connect to the lesson' }).toBeGreaterThanOrEqual(3);
  console.log('DIAG presence', JSON.stringify(await t.evaluate(() => Array.from((window as any).ClassPointerBridge.presence().values()).map((p: any) => ({ name: p.name, admitted: p.admitted, act: p.activity, open: p.connection?.open })))));

  // Every boy has the "I want to show" button, and nothing is shown yet.
  for (const p of [A, B, C]) await expect(p.locator('#fttPresentAsk')).toHaveText(/I want to show/, { timeout: 60000 });
  expect(await A.locator('#fttPresentOverlay').count()).toBe(0);
  await shot(A, 'boy-A-sees-I-want-to-show-button');

  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(3);
  await expect(t.locator('.board-show:visible')).toHaveCount(3);
  const tile = (boy: { name: string }) => t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: new RegExp(boy.name, 'i') }) }).first();
  await shot(t, 'teacher-every-tile-has-Show-button');

  // Boy B asks. The teacher sees the request, declines; B is told; B asks again; the teacher approves.
  await B.locator('#fttPresentAsk').click();
  await expect(B.locator('#fttPresentAsk')).toHaveText(/Asked your teacher/);
  const row = t.locator('.present-row.ask');
  await expect(row).toContainText(new RegExp(boys[1].name, 'i'), { timeout: 30000 });
  await shot(t, 'teacher-sees-request-Approve-or-Not-now');
  await row.locator('button', { hasText: /Not now/ }).click();
  await expect(B.locator('#fttPresentAsk')).toHaveText(/not now/i, { timeout: 30000 });
  expect(await A.locator('#fttPresentOverlay').count(), 'a declined request shows nothing').toBe(0);
  await shot(B, 'boy-B-told-not-now');
  await expect(B.locator('#fttPresentAsk')).toHaveText(/I want to show/, { timeout: 30000 });
  await B.waitForTimeout(15500);
  await B.locator('#fttPresentAsk').click();
  await expect(t.locator('.present-row.ask')).toContainText(new RegExp(boys[1].name, 'i'), { timeout: 30000 });
  await t.locator('.present-row.ask').locator('button', { hasText: /Approve/ }).click();
  await expect(t.locator('.present-row.on')).toContainText(new RegExp(boys[1].name, 'i'));

  // B draws something unmistakable on his own page; the other boys see his page large, with his name on top.
  await B.evaluate(() => { const d = document.createElement('div'); d.id = 'presentMark'; d.textContent = 'PRESENT-MARK-7731'; d.style.cssText = 'position:fixed;left:25%;top:35%;font:800 48px sans-serif;background:#fde68a;padding:12px;z-index:5'; document.body.appendChild(d); });
  const seen = (p: Page) => p.evaluate(() => Array.from(document.querySelectorAll('#fttPresentOverlay iframe')).map(f => { try { return (f as HTMLIFrameElement).contentDocument?.body.innerText || ''; } catch { return ''; } }).join('|'));
  for (const p of [A, C]) {
    await expect(p.locator('#fttPresentOverlay')).toBeVisible({ timeout: 60000 });
    await expect(p.locator('#fttPresentOverlay')).toContainText(new RegExp(boys[1].name + '.* is showing the class', 'i'));
    await expect.poll(() => seen(p), { timeout: 90000 }).toMatch(/PRESENT-MARK-7731/);
    const box = await p.locator('#fttPresentOverlay').boundingBox();
    expect(box!.width, 'covers the whole page').toBeGreaterThan(1300);
  }
  await shot(A, 'boy-A-sees-boy-B-large-with-his-name');
  await shot(C, 'boy-C-sees-boy-B-large-with-his-name');
  await expect(B.locator('#fttPresentOverlay')).toHaveCount(0);
  await expect(B.locator('#fttPresentAsk')).toHaveText(/You are showing the class/);
  await shot(B, 'boy-B-sees-You-are-showing-the-class-not-his-own-page');
  await shot(t, 'teacher-bar-says-B-is-showing-with-Stop');

  // The page the class is watching is light for the watchers' computers.
  const cdp = await A.context().newCDPSession(A); await cdp.send('Performance.enable');
  const percent = await cpu(cdp, 8000);
  console.log('WATCHER main-thread percent of one core while the overlay is up:', percent);
  expect(percent, 'watching must stay light').toBeLessThan(60);

  // Only one at a time: showing A replaces B for everyone.
  await tile(boys[0]).locator('.board-show').click();
  await expect(t.locator('.present-row.on')).toContainText(new RegExp(boys[0].name, 'i'));
  await expect(C.locator('#fttPresentOverlay')).toContainText(new RegExp(boys[0].name + '.* is showing the class', 'i'), { timeout: 60000 });
  await expect(B.locator('#fttPresentOverlay')).toContainText(new RegExp(boys[0].name + '.* is showing the class', 'i'), { timeout: 60000 });
  await expect(A.locator('#fttPresentOverlay')).toHaveCount(0);
  await expect(A.locator('#fttPresentAsk')).toHaveText(/You are showing the class/);
  await shot(C, 'boy-C-now-sees-boy-A-only-one-at-a-time');

  // Only the teacher stops it (a boy has no Stop control at all): the tile button now says Stop.
  await tile(boys[0]).locator('.board-show').click();   // the tile button now says Stop
  await expect(t.locator('.present-row.on')).toHaveCount(0);
  for (const p of [A, B, C]) { await expect(p.locator('#fttPresentOverlay')).toHaveCount(0, { timeout: 60000 }); await expect(p.locator('#fttPresentAsk')).toHaveText(/I want to show/, { timeout: 30000 }); }
  await shot(C, 'after-Stop-boy-C-back-to-his-own-page');
  await shot(t, 'teacher-after-Stop');
});
