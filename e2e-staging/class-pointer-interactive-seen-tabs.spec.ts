import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "x/y see it" with two tabs (owner, 16 Dec 2026). In B3 ET the bar said 5/11 and named boys "he is on another tab or window" while
// the workbook was in front of them: they had a second sols.tools tab behind it. Rule: ANY tab showing it in front counts; red only
// if none of his tabs shows it. Two fresh boys: boy A has two tabs, boy B one. Both modes.
//   1. A gets the workbook, then opens a second sols.tools tab: the workbook is in front there, the first tab is behind (hidden);
//   2. the front tab is quiet for 9 seconds at a time (a slow line) while the tab behind keeps saying "hidden": never red;
//   3. Student Screens (second teacher tab) at that moment: the workbook, "2 tabs open";
//   4. he leaves the front tab too: red, named; he comes back: green; he closes the front tab: red again.
// Headless Chromium does not hide a tab that is behind, so the test says it for the page (document.hidden + visibilitychange).
// Run on GitHub (Staging browser tests, students=5): FTT_IATABS_PREVIEW / _BOYS / _CLASS / _SHOTS are filled in by the run.
const SITE = String(process.env.FTT_IATABS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IATABS_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_IATABS_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_IATABS_BOYS, 'utf8')) as { classId: string; className?: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_IATABS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_IATABS_SHOTS || path.join('staging-results', 'interactive-seen-tabs-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !teacher || boys.length < 2 || !CLASS, 'NOT VERIFIED: needs the preview, the staging credentials and 2 fresh boys in a temporary class (students=5).');
test.setTimeout(20 * 60 * 1000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// The staging sign-in function lost the preview-address CORS on 2026-12-14 (see class-pointer-auto-open.spec.ts): relay only it.
async function relaySignIn(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/^https:\/\/us-central1-fun-torah-tools-staging\.cloudfunctions\.net\/funTorahStudentAuth/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function newPage(browser: Browser, size = { width: 1366, height: 768 }) {
  const ctx = await browser.newContext({ viewport: size });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await relaySignIn(page);
  return page;
}
async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 60000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const bar = page.locator('#studentBar:not(.hidden)');
  const pick = FRESH?.className ? page.getByRole('button', { name: FRESH.className }) : bar;
  await pick.or(bar).first().waitFor({ timeout: 90000 });
  if (await pick.isVisible() && FRESH?.className) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
}

const FILE = { id: 'iaChayeiSarahReal', name: 'Chayei Sarah Interactive SOLS' };
// My files downloads on a preview address: the staging bucket allows only the main staging address (not a preview channel).
async function relayStorageDownloads(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/firebasestorage\.googleapis\.com\/v0\/b\/fun-torah-tools-staging[^/]*\/o\/[^?]+\?alt=media/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization', 'access-control-allow-methods': 'GET, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}

const pill = (t: Page) => t.locator('#cpiaSee');
const note = (t: Page) => t.locator('#cpiaSeeNote');
const behind = (p: Page, on: boolean) => p.evaluate(hide => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hide });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hide ? 'hidden' : 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
}, on);
// Counts what this tab tells the teacher; while __quiet is on, its "shown" reports do not get through (a slow line).
const listen = (p: Page) => p.evaluate(() => {
  const w = window as any, br = w.ClassPointerBridge, real = br.sendTeacher; w.__said = []; w.__quiet = false;
  br.sendTeacher = (m: any) => {
    if (m?.type !== 'ia-shown') return real(m);
    if (w.__quiet) return true;
    w.__said.push(m.why); return real(m);
  };
});
const seen = (p: Page) => p.evaluate(() => (window as any).ClassPointerInteractiveView?.seen?.() || '');

test('two tabs: the workbook in front counts, whatever the tab behind says', async ({ browser }) => {
  const t = await newPage(browser); await relayStorageDownloads(t);
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  const classroom = `${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`;
  await t.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  const joined = () => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0);
  const [boyA, boyB] = boys;
  const first = await newPage(browser), b = await newPage(browser);
  await relayStorageDownloads(first); await relayStorageDownloads(b);
  await signInBoy(first, boyA); await signInBoy(b, boyB);
  await expect.poll(joined, { timeout: 300000, message: 'both boys join' }).toBeGreaterThanOrEqual(2);

  for (const mode of ['watch', 'own'] as const) {
    const opening = t.evaluate(f => (window as any).ClassPointerInteractive.openSaved(f).then((ok: unknown) => String(ok), (e: Error) => 'error: ' + e.message), FILE);
    const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
    await d.locator(`[data-mode="${mode}"]`).click();
    expect(await opening, mode + ': opened from My files').toBe('true');
    await expect(pill(t), mode + ': one tab each').toHaveText('✓ 2/2 see it', { timeout: 120000 });

    // 1. Boy A opens a second tab; the first one is now behind it.
    const front = await first.context().newPage(); await relaySignIn(front); await relayStorageDownloads(front);
    await behind(first, true);
    await signInBoy(front, boyA);   // every new tab asks him to sign in
    await expect.poll(() => seen(front), { timeout: 120000, message: mode + ': the workbook comes up in the new tab' }).toBe('shown');
    expect(await seen(first), mode + ': the first tab is behind').toBe('tab-hidden');
    await expect(pill(t)).toHaveText('✓ 2/2 see it', { timeout: 30000 });
    await listen(first); await listen(front);

    // 2. 40 seconds, the front tab quiet for 9 of every 12: the count never drops and his name never turns red.
    const wrong: string[] = []; const start = Date.now(); let shotDone = false;
    while (Date.now() - start < 40000) {
      const s = Math.floor((Date.now() - start) / 1000);
      await front.evaluate(q => {
        const w = window as any, was = w.__quiet; w.__quiet = q;
        if (was && !q) document.dispatchEvent(new Event('visibilitychange'));   // the line is back: his page reports at once
      }, s % 12 < 9);
      const now = await t.evaluate(() => ({ pill: document.querySelector('#cpiaSee')?.textContent || '', red: document.querySelectorAll('.cpia-names .cpia-nosee').length, note: (document.querySelector('#cpiaSeeNote') as HTMLElement)?.hidden ? '' : document.querySelector('#cpiaSeeNote')?.textContent || '' }));
      if (now.pill !== '✓ 2/2 see it' || now.red) { wrong.push(s + 's: ' + now.pill + ' ' + now.note); if (!shotDone) { shotDone = true; await shot(t, mode + '-WRONG-teacher-red-while-workbook-in-front'); } }
      await t.waitForTimeout(300);
    }
    const said = await first.evaluate(() => (window as any).__said as string[]);
    expect(said.filter(w => w === 'tab-hidden').length, mode + ': the tab behind really kept saying it is hidden').toBeGreaterThanOrEqual(5);
    expect(await seen(front)).toBe('shown');
    await shot(front, mode + '-boyA-front-tab-shows-workbook');
    expect(wrong, mode + ': never red while the workbook is in front of him').toEqual([]);
    await front.evaluate(() => { (window as any).__quiet = false; });
    await shot(t, mode + '-teacher-2-of-2-boyA-has-a-tab-behind');

    // 3. Student Screens at that moment, in a second teacher tab.
    const screens = await t.context().newPage(); screens.on('dialog', x => x.accept().catch(() => undefined));
    await screens.goto(classroom, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => screens.evaluate(() => (window as any).ClassPointerTeacherTabs?.isCompanion?.()), { timeout: 60000 }).toBe(true);
    // The button starts working a moment after the page has connected: click until the tiles are there.
    await expect(async () => {
      await screens.getByRole('button', { name: /^Student Screens/ }).click({ timeout: 5000 });
      await expect(screens.locator('.board-tile').first()).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 90000 });
    const tile = screens.locator('.board-tile').filter({ hasText: boyA.name });
    await expect(tile).toContainText('2 tabs open', { timeout: 60000 });
    await expect.poll(() => tile.locator('.board-mirror .replayer-wrapper').count(), { timeout: 120000 }).toBeGreaterThan(0);
    await screens.waitForTimeout(3000);
    await shot(screens, mode + '-student-screens-same-moment-2-tabs-open');
    await expect(pill(t), mode + ': both views agree').toHaveText('✓ 2/2 see it');
    await screens.close();

    // 4. Really not seeing it: red. Back: green. Front tab closed, only the hidden one left: red.
    await behind(front, true);
    await expect(pill(t), mode + ': none of his tabs shows it').toHaveText('⚠ 1/2 see it', { timeout: 20000 });
    await expect(note(t)).toContainText(boyA.name + ' (he is on another tab or window)');
    await t.waitForTimeout(700);   // the name's colour has finished changing
    await shot(t, mode + '-teacher-red-no-tab-shows-it');
    await behind(front, false);
    await expect(pill(t), mode + ': he is back').toHaveText('✓ 2/2 see it', { timeout: 20000 });
    await front.close();
    await expect(pill(t), mode + ': he closed the tab that showed it').toHaveText('⚠ 1/2 see it', { timeout: 90000 });
    await behind(first, false);
    await expect(pill(t), mode + ': back on his first tab').toHaveText('✓ 2/2 see it', { timeout: 30000 });
    await t.locator('.cpia-bar .cpia-stop').click();
    await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 30000 });
    await t.waitForTimeout(3000);
  }
});
