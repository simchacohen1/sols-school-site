import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Chanukah theme on a staging preview channel (own temp class TEST-<BRANCH>, fictional student only).
//   FTT_CHANUKAH_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_CHANUKAH_CLASS=TEST-CHANUKAH
//   FTT_STAGING_CREDENTIALS_FILE=staging/test-credentials.local.json
//   node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts chanukah-theme --workers=1
const SITE = String(process.env.FTT_CHANUKAH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('Staging address only.');
const CLASS = String(process.env.FTT_CHANUKAH_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_CHANUKAH_SHOTS || path.join('staging-results', 'chanukah-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const boy = loadCredentials()?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !boy, 'NOT VERIFIED: needs FTT_CHANUKAH_PREVIEW, FTT_CHANUKAH_CLASS and the fictional credentials');
test.setTimeout(3 * 60 * 1000);

const themed = (p: Page) => p.evaluate(() => document.documentElement.classList.contains('b3-chanukah'));

test('home page: theme on, menorah in flow below the subtitle, nothing overlaps it, screenshots', async ({ browser }) => {
  for (const [w, h, tag] of [[1366, 768, 'laptop'], [1024, 640, 'small-laptop'], [1280, 720, 'chromebook']] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    await page.goto(SITE + '/?chanukah=on', { waitUntil: 'load' });
    await expect(page.locator('#b3-chanukah-menorah')).toBeVisible({ timeout: 15000 });
    expect(await themed(page)).toBe(true);
    const box = (await page.locator('#b3-chanukah-menorah').boundingBox())!;
    const sub = (await page.locator('.subtitle').boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(sub.y + sub.height - 1);          // below the subtitle, not on it
    const admin = await page.locator('.admin-button').boundingBox();
    if (admin) expect(box.x + box.width <= admin.x || box.y + box.height <= admin.y || box.x >= admin.x + admin.width || box.y >= admin.y + admin.height).toBe(true);
    const behind = await page.evaluate(() => { const s = getComputedStyle(document.body, '::before'); return { z: s.zIndex, ev: s.pointerEvents, pos: s.position }; });
    expect(behind).toEqual({ z: '-1', ev: 'none', pos: 'fixed' });
    await page.screenshot({ path: path.join(SHOTS, `home-${tag}.png`) });
    await ctx.close();
  }
});

test('owner / date switch: ?chanukah=off removes everything on that tab', async ({ page }) => {
  await page.goto(SITE + '/?chanukah=off', { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  expect(await themed(page)).toBe(false);
  await expect(page.locator('#b3-chanukah-menorah')).toHaveCount(0);
});

test('excluded pages: lessons, quizzes, recording never get the backdrop (even forced on)', async ({ page }) => {
  for (const p of ['/class-pointer-prototype/index.html', '/class-pointer-prototype/dashboard.html', '/weekly-quiz/index.html', '/record_pesukim/student.html']) {
    await page.goto(SITE + p + '?chanukah=on', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    // A signed-out visitor may be sent home (which is themed); judge the page only when it stayed where it was sent.
    if (new URL(page.url()).pathname === p) expect(await themed(page), p).toBe(false);
  }
});

test('signed-in student: a game page has the backdrop behind it, the page still works', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await page.goto(SITE + '/?chanukah=on', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.screenshot({ path: path.join(SHOTS, 'home-signed-in-student.png') });
  await page.goto(SITE + '/shorashim/index.html?chanukah=on', { waitUntil: 'load' });
  await page.waitForTimeout(4000);
  expect(await themed(page)).toBe(true);
  await page.screenshot({ path: path.join(SHOTS, 'game-shorashim-student.png') });
  await ctx.close();
});

test('close-ups: both menorahs have straight diagonal arms and a raised shamash', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 4 });
  const page = await ctx.newPage();
  await page.goto(SITE + '/?chanukah=on', { waitUntil: 'load' });
  await expect(page.locator('#b3-chanukah-menorah')).toBeVisible({ timeout: 15000 });
  await page.locator('#b3-chanukah-menorah').screenshot({ path: path.join(SHOTS, 'closeup-home-menorah.png') });
  // The backdrop menorahs, drawn from the live theme file at the same art, enlarged.
  const svg = await page.evaluate(() => (window as any).B3ChanukahTheme.tileSvg());
  await page.setContent('<body style="margin:0;background:#f5f7fa"><div style="width:440px;height:440px;position:relative">' + svg + '</div></body>');
  await page.setViewportSize({ width: 440, height: 440 });
  await page.screenshot({ path: path.join(SHOTS, 'closeup-backdrop-menorah-top.png'), clip: { x: 190, y: 10, width: 120, height: 100 } });
  await page.screenshot({ path: path.join(SHOTS, 'closeup-backdrop-menorah-bottom.png'), clip: { x: 320, y: 335, width: 120, height: 100 } });
  await ctx.close();
});
