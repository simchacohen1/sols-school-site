import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// "What can the boys use?" is reachable from the class bar on every teacher page, from Teacher Home and from Class Pointer,
// opens as a pop-up (the page stays put), and shows "N open" / "All closed". Fictional staging teacher + owner, and this
// session's OWN temporary class (never TEST-ALEF / TEST-BEIS, never live). Set FTT_BOYS_PANEL_PREVIEW to the preview address.
const SITE = String(process.env.FTT_BOYS_PANEL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BOYS_PANEL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_BOYS_PANEL_SHOTS || path.join('staging-results', 'boys-panel-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
let CLASS = '';
let ownerToken = '';
async function getOwnerToken() {
  if (ownerToken) return ownerToken;
  const cfg = await (await fetch('https://fun-torah-tools-staging.web.app/staging/firebase-config.generated.js')).text();
  const key = JSON.parse(/Object\.freeze\((\{.*?\})\)/.exec(cfg)![1]).apiKey;
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: (ownerAccount as any).email, password: (ownerAccount as any).password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken; return ownerToken;
}
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_BOYS_PANEL_PREVIEW and the fictional staging credentials to run this');
test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } });

const contexts: BrowserContext[] = [];
const watches: { who: string; watch: PageWatch }[] = [];
let teacher: Page, owner: Page, shotNo = 0;
const shot = async (page: Page, name: string) => { shotNo += 1; await page.screenshot({ path: path.join(SHOTS, String(shotNo).padStart(2, '0') + '-' + name + '.png') }); };
const panel = (page: Page) => page.frameLocator('iframe[title="What can the boys use?"]');

test.beforeAll(async ({ browser }, info) => {
  await getOwnerToken();
  const slug = 'boys-panel-' + info.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  try { tempClass('delete', 'TEST-' + slug.toUpperCase()); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', slug, '--closed', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!);
  for (const who of ['teacher', 'owner']) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    contexts.push(ctx);
    const page = await ctx.newPage();
    watches.push({ who, watch: await watchPage(page) });
    if (who === 'teacher') teacher = page; else owner = page;
  }
  await Promise.all([signInAdult(teacher, teacherAccount!, SITE), signInAdult(owner, ownerAccount!, SITE)]);
});
test.afterAll(async () => {
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, `${who} requests to production`).toEqual([]);
    expect(watch.pageErrors, `${who} browser errors`).toEqual([]);
  }
  for (const c of contexts) await c.close();
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

const lock = (page: Page) => page.locator('#fttTeacherQuickLock');
// Opens a teacher page; if the "Which class?" screen shows first, picks this test's own temporary class.
async function go(page: Page, url: string, readySelector = '#fttTeacherQuickLock, #fttHomeBoysBtn') {
  await page.goto(`${SITE}${url}${url.includes('?') ? '&' : '?'}class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const sel = page.getByLabel('Choose a class');
  const ready = page.locator(readySelector).first();
  await sel.or(ready).first().waitFor({ timeout: 60000 });
  // The "Which class?" screen can appear a moment AFTER the lock button shows (it waits for the teacher's class list),
  // so keep watching for a few seconds and answer it if it comes.
  for (let i = 0; i < 25; i++) {
    if (await sel.isVisible().catch(() => false)) {
      await sel.selectOption(CLASS);
      await page.getByRole('button', { name: 'Open this class' }).click();
      await page.locator('#b3ClassGate').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
      await ready.waitFor({ timeout: 60000 });
      return;
    }
    if (i >= 10 && !(await page.locator('#b3ClassGate').count())) return;
    await page.waitForTimeout(200);
  }
}

test('1. the lock button and "All closed" are on the teacher pages, and the page does not move when it opens', async () => {
  for (const [name, url] of [['teacher-home', '/teacher-home.html'], ['tool-page', '/halacha/index.html'], ['multiplayer-center', '/multiplayer/index.html']] as const) {
    await go(teacher, url);
    await expect(lock(teacher)).toBeVisible({ timeout: 45000 });
    await expect(teacher.locator('#fttBoysStatus')).toHaveText('All closed', { timeout: 30000 });
    await shot(teacher, name + '-lock-and-status');
    const before = teacher.url();
    await lock(teacher).click();
    await expect(teacher.locator('#fttTeacherQuickModal')).toBeVisible();
    await expect(panel(teacher).locator('[data-switch]').first()).toBeVisible({ timeout: 45000 });
    await shot(teacher, name + '-popup-open');
    expect(teacher.url(), 'the page did not navigate').toBe(before);
    await teacher.locator('#fttTeacherQuickModal .ftt-quick-close').click();
    await expect(teacher.locator('#fttTeacherQuickModal')).toBeHidden();
  }
});

test('2. switching something on in the pop-up changes the status at once; the pop-up closes with its X', async () => {
  await go(teacher, '/halacha/index.html');
  await lock(teacher).click();
  const f = panel(teacher);
  await f.locator('[data-switch]').first().click({ timeout: 45000 });
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('1 open', { timeout: 30000 });
  await shot(teacher, 'status-one-open');
  await teacher.locator('#fttTeacherQuickModal .ftt-quick-close').click();
  await expect(teacher.locator('#fttTeacherQuickModal')).toBeHidden({ timeout: 30000 });
  await lock(teacher).click();
  await panel(teacher).locator('[data-switch]').first().waitFor({ timeout: 45000 });
  await teacher.keyboard.press('Escape');
  // Close it all again from the Multiplayer Center's own top button (the same panel).
  await go(teacher, '/multiplayer/index.html');
  await teacher.locator('#whatBoysBtn').click();
  for (const sid of ['tool', 'learning', 'recess']) await teacher.locator('#chooserCloseGroup-' + sid).click();
  await teacher.locator('#chooserCloseBtn').click();
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('All closed', { timeout: 30000 });
  await expect(teacher.locator('#gameLockStatus')).toContainText(/closed/i);
  await shot(teacher, 'multiplayer-center-panel-still-there');
});

test('3. Class Pointer top bar has the button and status', async () => {
  await go(teacher, '/class-pointer-prototype/classroom.html?dashboard=teacher', '.cp-topbar [data-top="lock"]');
  // Class Pointer has its own labeled top bar; its Lock button opens the same pop-up and carries the status (badge + hover text).
  const ptrLock = teacher.locator('.cp-topbar [data-top="lock"]');
  await expect(ptrLock).toBeVisible({ timeout: 45000 });
  await expect(ptrLock).toHaveAttribute('title', /All closed|\d+ open/, { timeout: 30000 });
  await expect(ptrLock.locator('.cp-boys-pill')).toHaveText(/All closed|\d+ open/);
  await shot(teacher, 'class-pointer-top-bar');
  await ptrLock.click();
  await expect(panel(teacher).locator('[data-switch]').first()).toBeVisible({ timeout: 45000 });
  await expect(teacher).toHaveURL(/class-pointer-prototype\/classroom\.html/);
  await shot(teacher, 'class-pointer-popup');
});

test('4. Teacher Home (owner) has the button on its top bar, with the status', async () => {
  await go(owner, '/index.html', '#fttHomeBoysBtn');
  await expect(owner.locator('#homeClassBar #fttHomeBoysBtn')).toBeVisible({ timeout: 45000 });
  await expect(owner.locator('#homeClassLock'), 'one lock on the home bar, not two').toBeHidden();
  await expect(owner.locator('#fttHomeBoysStatus')).toHaveText(/open|All closed/, { timeout: 30000 });
  await shot(owner, 'owner-home-bar');
  await owner.locator('#fttHomeBoysBtn').click();
  await expect(panel(owner).locator('[data-switch]').first()).toBeVisible({ timeout: 45000 });
  await shot(owner, 'owner-home-popup');
});

test('5. panel matches the mockup: banner, three sections, icon + name + toggle, one header, scrolls inside', async () => {
  await go(teacher, '/teacher-home.html');
  await lock(teacher).click();
  const f = panel(teacher);
  await expect(f.locator('[data-switch]').first()).toBeVisible({ timeout: 45000 });
  // One header: the window's own title, nothing repeated inside the panel; one close button inside.
  await expect(teacher.locator('#fttTeacherQuickModal')).toContainText('What can the boys use?');
  await expect(f.getByText('What can the boys use?', { exact: true })).toHaveCount(0);
  await expect(f.locator('#chooserCloseBtn')).toHaveCount(0);
  await expect(teacher.locator('#fttTeacherQuickModal .ftt-quick-close')).toBeVisible();
  // Three coloured sections with their own Open all / Close all; footer timer and settings link; no checkboxes.
  for (const sid of ['tool', 'learning', 'recess']) {
    await expect(f.locator(`h3[data-section="${sid}"]`)).toBeVisible();
    await expect(f.locator(`#chooserOpenGroup-${sid}`)).toBeVisible();
    await expect(f.locator(`#chooserCloseGroup-${sid}`)).toBeVisible();
  }
  await expect(f.locator('#itemChooser input[type="checkbox"]')).toHaveCount(0);
  await expect(f.locator('#itemTimerDlg')).toBeVisible();
  await expect(f.locator('#chooserSettingsLink')).toBeVisible();
  // The page never scrolls: the panel's list scrolls inside its own box; the footer stays on screen.
  const footBox = await f.locator('.bp-foot').boundingBox();
  expect(footBox && footBox.y + footBox.height <= 768).toBeTruthy();
  expect(await f.locator('body').evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBeTruthy();   // the panel itself never scrolls; its lists do
  await shot(teacher, 'panel-mockup-layout');
  const sw = (id: string) => f.locator(`[data-switch="${id}"]`);
  const first = (await f.locator('[data-switch]').first().getAttribute('data-switch'))!;
  await expect(sw(first)).toHaveText('Closed');
  await sw(first).click();
  await expect(sw(first)).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await expect(sw(first)).toHaveText('Open');
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('1 open', { timeout: 30000 });
  await shot(teacher, 'one-toggle-open-saved-at-once');
  await sw(first).click();
  await expect(sw(first)).toHaveAttribute('aria-checked', 'false', { timeout: 30000 });
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('All closed', { timeout: 30000 });
  await f.locator('#chooserOpenGroup-recess').click();
  await expect(teacher.locator('#fttBoysStatus')).not.toHaveText('All closed', { timeout: 30000 });
  await shot(teacher, 'recess-open-all');
  await f.locator('#chooserCloseGroup-recess').click();
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('All closed', { timeout: 30000 });
  await f.locator('#chooserOpenGroup-tool').click();
  await expect(teacher.locator('#fttBoysStatus')).not.toHaveText('All closed', { timeout: 30000 });
  await f.locator('#chooserCloseGroup-tool').click();
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('All closed', { timeout: 30000 });
  await shot(teacher, 'all-closed-again');
});

test('6. the pop-up never flashes the old arcade page: while the panel loads it shows a spinner, then the panel', async () => {
  await go(teacher, '/halacha/index.html');
  // Sample the pop-up every 40 ms from the click: whenever the frame is visible, the panel must already be drawn (never "Checking your sign-in").
  await teacher.evaluate(() => {
    (window as any).__flash = [];
    const t = setInterval(() => {
      const fr = document.querySelector('iframe[title="What can the boys use?"]') as HTMLIFrameElement | null;
      if (!fr || fr.hidden || getComputedStyle(fr).opacity === '0') return;
      let txt = '', drawn = false;
      try { const d = fr.contentDocument!; txt = d.body ? d.body.innerText : ''; drawn = !!d.querySelector('.bp-sec'); } catch (e) { return; }
      if (!drawn || /Checking your sign-in|No games are on right now/i.test(txt)) (window as any).__flash.push(txt.slice(0, 80) || '(blank)');
    }, 40);
    (window as any).__flashStop = () => clearInterval(t);
  });
  await lock(teacher).click();
  await expect(panel(teacher).locator('[data-switch]').first()).toBeVisible({ timeout: 45000 });
  await teacher.waitForTimeout(500);
  const flashes = await teacher.evaluate(() => { (window as any).__flashStop(); return (window as any).__flash as string[]; });
  expect(flashes, 'the old arcade page must never be visible in the pop-up').toEqual([]);
  await shot(teacher, 'popup-opens-straight-to-panel');
});
