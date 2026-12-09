import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Multiplayer Center teacher view: ONE "What can the boys use?" button at the top (no old on/off box, no button bar),
// Game points + Linked classes inside a Settings side panel, and the pop-up's "Separate window" opening a full-page
// version of the same panel (sections side by side, nothing to scroll at 1366x768). Fictional staging teacher + owner and
// this session's OWN temporary class (never TEST-ALEF / TEST-BEIS, never live). Set FTT_LOCKBTN_PREVIEW to the preview address.
const SITE = String(process.env.FTT_LOCKBTN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOCKBTN_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOCKBTN_SHOTS || path.join('staging-results', 'lockbtn-shots');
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
test.setTimeout(8 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_LOCKBTN_PREVIEW and the fictional staging credentials to run this');
test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } });

let ctx: BrowserContext, teacher: Page, watch: PageWatch, shotNo = 0;
const shot = async (page: Page, name: string) => { shotNo += 1; await page.screenshot({ path: path.join(SHOTS, String(shotNo).padStart(2, '0') + '-' + name + '.png') }); };
const lock = (page: Page) => page.locator('#fttTeacherQuickLock');

test.beforeAll(async ({ browser }, info) => {
  await getOwnerToken();
  const slug = 'lockbtn-' + info.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  try { tempClass('delete', 'TEST-' + slug.toUpperCase()); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', slug, '--closed', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!);
  ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  teacher = await ctx.newPage();
  watch = await watchPage(teacher);
  await signInAdult(teacher, teacherAccount!, SITE);
});
test.afterAll(async () => {
  expect(watch.productionRequests, 'requests to production').toEqual([]);
  expect(watch.pageErrors, 'browser errors').toEqual([]);
  if (ctx) await ctx.close();
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function go(page: Page, url: string, readySelector: string) {
  await page.goto(`${SITE}${url}${url.includes('?') ? '&' : '?'}class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const sel = page.getByLabel('Choose a class');
  const ready = page.locator(readySelector).first();
  await sel.or(ready).first().waitFor({ timeout: 60000 });
  if (await sel.isVisible()) { await sel.selectOption(CLASS); await page.getByRole('button', { name: 'Open this class' }).click(); }
  await ready.waitFor({ timeout: 60000 });
}

test('1. the old box and button bar are gone; one clear button sits at the top', async () => {
  await go(teacher, '/multiplayer/index.html', '#whatBoysBtn');
  for (const gone of ['#gameSwitchesSettings', '#gameOpenBtn', '#gameCloseBtn', '#gameChooseBtn', '#gameLockSection']) await expect(teacher.locator(gone), gone).toHaveCount(0);
  const btn = teacher.locator('#whatBoysBtn');
  await expect(btn).toHaveText(/What can the boys use\?/);
  const box = (await btn.boundingBox())!;
  expect(box.y, 'the button is the first thing on the page, above the title and tiles').toBeLessThan(260);
  await expect(teacher.locator('#gameLockStatus')).toContainText(/closed/i, { timeout: 30000 });
  await shot(teacher, 'multiplayer-center-top-button');
  await btn.click();
  await expect(teacher.locator('#itemChooser')).toBeVisible();
  await expect(teacher.locator('#itemChooser [data-switch]').first()).toBeVisible();
  await shot(teacher, 'button-opens-the-panel');
  await teacher.locator('#chooserCloseBtn').click();
  await expect(teacher.locator('#itemChooser')).toBeHidden();
});

test('2. Settings side panel holds Game points and Linked classes (search + chips)', async () => {
  await teacher.locator('#mcSettingsBtn').click();
  const panel = teacher.locator('#mcSettings');
  await expect(panel).toBeVisible();
  await expect(panel.locator('#gamePointsSettings')).toBeVisible({ timeout: 45000 });
  await expect(panel.locator('#linkedClassesSettings')).toBeVisible({ timeout: 45000 });
  await expect(panel.locator('#gamePointsSettings')).toContainText('Game Center points');
  await expect(panel.locator('#linkedClassesList [data-chip]').first()).toContainText('(this class)', { timeout: 45000 });
  const search = panel.locator('#linkedClassSearch');
  await search.fill('zzzz-no-such-class');
  await expect(panel.locator('#linkedClassResults [data-add-class]')).toHaveCount(0);
  await search.fill('');
  // search + chips: add a class chip, then remove it (not saved, so no shared class gets linked)
  const firstResult = panel.locator('#linkedClassResults [data-add-class]').first();
  if (await firstResult.count()) {
    const cid = (await firstResult.getAttribute('data-add-class'))!;
    await firstResult.click();
    await expect(panel.locator(`#linkedClassesList [data-chip="${cid}"]`)).toBeVisible();
    await panel.locator(`#linkedClassesList [data-chip="${cid}"] .chip-x`).click();
    await expect(panel.locator(`#linkedClassesList [data-chip="${cid}"]`)).toHaveCount(0);
  }
  await shot(teacher, 'settings-panel-points-and-linked-classes');
  // nothing overlaps: the panel stays inside the window
  const pb = (await panel.boundingBox())!;
  expect(pb.x + pb.width).toBeLessThanOrEqual(1366 + 1);
  expect(pb.y + pb.height).toBeLessThanOrEqual(768 + 1);
  await panel.locator('#mcSettingsClose').click();
  await expect(panel).toBeHidden();
});

test('3. "Separate window" opens the full-page panel: sections side by side, no scrolling, stays in sync', async () => {
  await go(teacher, '/teacher-home.html', '#fttTeacherQuickLock, #fttHomeBoysBtn');
  await lock(teacher).click();
  const frame = teacher.frameLocator('iframe[title="What can the boys use?"]');
  await expect(frame.locator('[data-switch]').first()).toBeVisible({ timeout: 45000 });
  const [full] = await Promise.all([ctx.waitForEvent('page'), teacher.locator('#fttTeacherQuickModal .ftt-quick-popout').click()]);
  await full.setViewportSize({ width: 1366, height: 768 });
  await full.waitForLoadState('domcontentloaded');
  expect(full.url()).toContain('view=panel');
  await expect(full.locator('#panelPage [data-switch]').first()).toBeVisible({ timeout: 60000 });
  // same design: three coloured sections with their own Open all / Close all, side by side in columns
  const ys: number[] = [], xs: number[] = [];
  for (const sid of ['tool', 'learning', 'recess']) {
    const h = full.locator(`h3[data-section="${sid}"]`);
    await expect(h).toBeVisible();
    await expect(full.locator(`#chooserOpenGroup-${sid}`)).toBeVisible();
    await expect(full.locator(`#chooserCloseGroup-${sid}`)).toBeVisible();
    const b = (await h.boundingBox())!; ys.push(Math.round(b.y)); xs.push(Math.round(b.x));
  }
  expect(new Set(ys).size, 'the three sections share one row').toBe(1);
  expect(xs[0] < xs[1] && xs[1] < xs[2], 'left to right').toBe(true);
  // everything shows with no scrolling at 1366x768
  const fit = await full.evaluate(() => ({ docH: document.documentElement.scrollHeight, winH: window.innerHeight, docW: document.documentElement.scrollWidth, winW: window.innerWidth, bottom: Math.max(...Array.from(document.querySelectorAll('#panelPage .bp-item, #panelPage .bp-foot')).map(n => n.getBoundingClientRect().bottom)) }));
  console.log('FULLPAGE fit ' + JSON.stringify(fit));
  await shot(full, 'full-page-panel-1366x768-all-closed');
  expect(fit.docH, 'no vertical scroll').toBeLessThanOrEqual(fit.winH + 1);
  expect(fit.docW, 'no sideways scroll').toBeLessThanOrEqual(fit.winW + 1);
  expect(fit.bottom, 'last row and footer are on screen').toBeLessThanOrEqual(fit.winH + 1);
  // in sync with the pop-up (both directions)
  const id = (await full.locator('[data-switch]').first().getAttribute('data-switch'))!;
  await full.locator(`[data-switch="${id}"]`).click();
  await expect(full.locator(`[data-switch="${id}"]`)).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await expect(frame.locator(`[data-switch="${id}"]`)).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('1 open', { timeout: 30000 });
  await shot(full, 'full-page-panel-one-open');
  await frame.locator(`[data-switch="${id}"]`).click();
  await expect(full.locator(`[data-switch="${id}"]`)).toHaveAttribute('aria-checked', 'false', { timeout: 30000 });
  await expect(teacher.locator('#fttBoysStatus')).toHaveText('All closed', { timeout: 30000 });
  await shot(teacher, 'popup-and-full-page-back-in-sync');
  await full.close();
});
