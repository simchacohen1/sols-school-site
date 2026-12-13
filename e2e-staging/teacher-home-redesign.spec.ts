import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Teacher Home redesign: owner view, regular teacher view and edit mode, on a staging preview with fictional accounts
// and the session's OWN temporary class (never the shared TEST-ALEF / TEST-BEIS).
//   FTT_THOME_PREVIEW, FTT_THOME_CLASS, FTT_THOME_SHOTS, FTT_STAGING_CREDENTIALS_FILE.
// ci:owner-teaches  (the GitHub workflow makes the fictional owner a teacher of the temporary class, so the owner shots show class tiles)
const SITE = String(process.env.FTT_THOME_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_THOME_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_THOME_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_THOME_SHOTS || path.join('staging-results', 'teacher-home');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_THOME_PREVIEW, FTT_THOME_CLASS and the fictional credentials');
test.setTimeout(4 * 60 * 1000);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

const pickClassIfAsked = async (page: Page) => {
  const sel = page.getByLabel('Choose a class');
  const ready = page.locator('.th-sec').first();
  await sel.or(ready).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) {
    await sel.selectOption(CLASS);
    await page.getByRole('button', { name: 'Open this class' }).click();
  }
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
};
const openHome = async (page: Page, account: { email: string; password: string }) => {
  await signInAdult(page, account, SITE);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await pickClassIfAsked(page);
};
const noPageScroll = async (page: Page) => page.evaluate(() => {
  const box = document.getElementById('thHomeBox');
  return { doc: document.documentElement.scrollHeight > innerHeight + 1, home: !!box && box.scrollHeight > box.clientHeight + 1 };
});
const toolIds = (page: Page) => page.$$eval('.th-sec [data-tool]', els => els.map(e => (e as HTMLElement).dataset.tool));
const sectionTitles = (page: Page) => page.$$eval('.th-sec', els => els.map(s => ((s.querySelector('.th-sec-title-in') as HTMLInputElement | null)?.value) || s.querySelector('.th-sec-title')?.textContent || ''));

test('teacher: sections, tiles each once, top menu, fits one screen, nothing overlaps', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, teacherAccount!);
    await expect(page.locator('#thEditBar')).toBeHidden();
    const ids = await toolIds(page);
    expect(ids.length).toBeGreaterThan(3);
    expect(new Set(ids).size, 'each tool appears once').toBe(ids.length);
    const top = await page.$$eval('.th-side [data-side]', els => els.map(e => (e as HTMLElement).dataset.side));
    expect(top.slice(0, 4)).toEqual(['manage-class', 'homework', 'approvals', 'follow-teacher']);
    expect(await page.locator('#thLock').count()).toBe(1);
    expect(await page.locator('#thScreens').count()).toBe(1);
    expect(await page.locator('#signOut').count()).toBe(1);
    for (const [w, h] of [[1366, 768], [1280, 720], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const m = await noPageScroll(page);
      expect(m.doc || m.home, `no page scroll at ${w}x${h}`).toBeFalsy();
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(500);   // tiles refit after the window changes
    expect((await noPageScroll(page)).home, 'tiles fit at 1366x768').toBeFalsy();
    // The quick buttons (Lock panel, Class Pointer) sit in the top bar, in their own space.
    await expect(page.locator('#fttQuickHost #fttTeacherQuickLock')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('#fttQuickHost #fttTeacherQuickPointer')).toBeVisible();
    // The old 👣 Follow the Teacher button is gone from the bar (2026-12-12).
    expect(await page.locator('#fttQuickHost [aria-label="Open or close Follow the Teacher"]').count(), 'no 👣 button').toBe(0);
    expect(await page.locator('#fttTeacherQuickStrip').count(), 'no floating strip above the page').toBe(0);
    await shot(page, '01-teacher-home-1366x768');
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, overlaps.join(' | ')).toEqual([]);
    await page.click('#thMoreBtn');
    await shot(page, '02-teacher-sidebar-more');
    await page.click('#thMoreBtn');
  } finally { await ctx.close(); }
});

test('teacher: the class picker has an "All classes" view with one card per class, each opening its class', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, teacherAccount!);
    const pick = page.locator('#homeClassPick');
    await expect(pick.locator('option[value="all"]')).toHaveCount(1);
    await pick.selectOption('all');
    await expect(page.locator('[data-all-classes] .th-ov-card').first()).toBeVisible();
    expect(await page.locator('[data-all-classes] .th-ov-card').count()).toBeGreaterThan(1);
    await page.waitForTimeout(400);
    expect((await noPageScroll(page)).doc, 'the page itself does not scroll').toBeFalsy();
    await shot(page, '09-all-classes');
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, overlaps.join(' | ')).toEqual([]);
    await page.locator('[data-open-class="' + CLASS + '"]').click();
    await expect(page.locator('.th-sec').first()).toBeVisible();
    await expect(pick).toHaveValue(CLASS);
  } finally { await ctx.close(); }
});

test('teacher: edit mode renames, adds, hides, pins, and the layout is still there after a reload; reset restores the default', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, teacherAccount!);
    const original = await sectionTitles(page);
    expect(original.slice(0, 4)).toEqual(['Teach Live', 'Learning', 'Class', 'Reports'].slice(0, Math.min(4, original.length)));
    await page.click('#thEditBtn');
    await expect(page.locator('#thEditBar')).toBeVisible();
    expect(await page.locator('a.th-tile').count(), 'tiles are not links while editing').toBe(0);
    await shot(page, '03-teacher-edit-mode');
    await page.fill('[data-rename="live"]', 'Lesson time');
    await page.keyboard.press('Enter');
    await page.click('#thAddSection');
    expect(await sectionTitles(page)).toContain('New section');
    const firstHide = page.locator('[data-hide]').first();
    const hiddenId = await firstHide.getAttribute('data-hide');
    await firstHide.click();
    expect(await toolIds(page)).not.toContain(hiddenId);
    await page.click('#thAllTools');
    await expect(page.locator('[data-chip="' + hiddenId + '"]')).toHaveCount(1);
    await shot(page, '04-teacher-edit-all-tools-drawer');
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, overlaps.join(' | ')).toEqual([]);
    await page.waitForTimeout(1500);   // let the save finish (cloud or this device)
    await page.click('#thDone');
    await shot(page, '05-teacher-custom-view');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pickClassIfAsked(page);
    expect(await sectionTitles(page)).toContain('Lesson time');
    // Reset to default
    await page.click('#thEditBtn');
    await page.click('#thReset');
    await page.click('#thReset');
    await page.waitForTimeout(500);
    expect(await sectionTitles(page)).toEqual(original);
    await page.click('#thDone');
    await page.waitForTimeout(1200);
  } finally { await ctx.close(); }
});

test('owner: sidebar has Teacher Home then Admin, tools open inside the page, edit mode and drawer do not overlap', async ({ browser }) => {
  test.skip(!ownerAccount, 'NOT VERIFIED: no fictional owner account in the credentials file');
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, ownerAccount!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    // The owner account may have no class of its own on staging: the Admin side is what matters here, and the class tiles when there is one.
    await expect(page.locator('[data-admin]').first()).toBeVisible({ timeout: 60000 });
    await page.locator('#homeClassPick option[value="' + CLASS + '"]').first().waitFor({ state: 'attached', timeout: 25000 }).catch(() => undefined);
    const hasClass = await page.locator('#homeClassPick option[value="' + CLASS + '"]').count();
    if (hasClass) await page.locator('#homeClassPick').selectOption(CLASS);
    const admin = await page.$$eval('[data-admin]', els => els.map(e => (e as HTMLElement).dataset.admin));
    expect(admin.length).toBeGreaterThan(2);
    expect(admin).toContain('class-activities'); // main lists Class Activities in the Admin section (#1302); it is also a class tile
    await shot(page, '06-owner-home-1366x768');
    const m = await noPageScroll(page);
    expect(m.doc || m.home, 'no page scroll for the owner').toBeFalsy();
    await page.waitForTimeout(1500); // the shared Report a bug button finds its free spot a moment after the layout settles
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, overlaps.join(' | ')).toEqual([]);
    await page.locator('[data-admin]').first().click();
    await expect(page.locator('#thPane')).toBeVisible();
    await expect(page.locator('#thMain')).toBeHidden();
    await shot(page, '07-owner-admin-tool-in-page');
    await page.click('#thHomeBtn');
    await expect(page.locator('#thMain')).toBeVisible();
    await page.click('#thEditBtn');
    await page.click('#thAllTools');
    await shot(page, '08-owner-edit-mode-drawer');
    const o2 = await overlapsAtEverySize(page);
    expect(o2, o2.join(' | ')).toEqual([]);
    await page.click('#thDone');
  } finally { await ctx.close(); }
});
