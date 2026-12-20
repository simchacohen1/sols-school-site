import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner, 20 Dec 2026: "What's open, when" sits at the top of Teacher Home's sidebar for EVERY teacher, also when the owner uses
// "View as teacher" (it was left out there: viewing as a teacher showed only Manage Class, Teacher Approvals and More), and the
// teacher's lock controls (top-bar lock button, Keep to schedule / Locked / Open) show in view-as too, view only.
// 1. The owner views Teacher Home as several fictional teachers: the link is the first sidebar item each time, and it opens the
//    page on that teacher's class.  2. A fictional teacher signed in as himself sees it first and the page lists only his classes.
// The new lock is never turned on here. Staging only, fictional accounts.
const SITE = String(process.env.FTT_WHATSOPEN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WHATSOPEN_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_WHATSOPEN_CLASS || '');
const SHOTS = process.env.FTT_WHATSOPEN_SHOTS || path.join('staging-results', 'whats-open-sidebar-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS.startsWith('TEST-') || !owner || !teacher, 'NOT VERIFIED: run on GitHub (Staging browser tests) with the preview address.');
test.setTimeout(8 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => undefined));   // never confirm anything (the owner's switch above all)
  return page;
}
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// The first item in the sidebar's class tools (under the Admin items, if any).
const firstClassItem = (page: Page) => page.locator('#thSide [data-side]').first();

test('"What\'s open, when" is first in the sidebar for every teacher, also in view-as, and opens his class', async ({ browser }) => {
  await test.step('View as teacher: first in the sidebar for each teacher, and it opens the page on his class', async () => {
    const page = await newPage(browser);
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#thSide')).toBeVisible({ timeout: 45000 });
    await page.waitForFunction(() => !!(window as any).B3TeacherPreview, null, { timeout: 30000 });
    const list = await page.evaluate(async () => {
      const w = window as any, db = w.firebase.database(), uid = w.firebase.auth().currentUser.uid;
      const items = await w.B3TeacherPreview.list(db, 'b3-2026', { authorized: true, role: 'admin' }, uid);
      return items.filter((t: any) => t.type === 'teacher' && Object.keys(t.classIds || {}).length).map((t: any) => ({ id: t.id, type: t.type, name: t.name }));
    });
    expect(list.length).toBeGreaterThan(0);
    for (const t of list.slice(0, 3)) {
      await page.goto(`${SITE}/teacher-home.html?previewTeacher=${encodeURIComponent(t.id)}&previewType=${t.type}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#teacherPreviewBanner')).toContainText('Viewing as', { timeout: 45000 });
      await expect(firstClassItem(page)).toContainText("What's open, when", { timeout: 45000 });
      // His lock controls show too (owner, 20 Dec 2026), view only: the top-bar lock button and Keep to schedule / Locked / Open.
      await expect(page.locator('#fttQuickHost #fttTeacherQuickLock')).toBeVisible({ timeout: 45000 });
      await expect(page.locator('#thClassChoice .cch-one')).toHaveCount(3, { timeout: 45000 });
      await expect(page.locator('#thClassChoice .cch-one').first()).toBeVisible();
      for (const b of await page.locator('#thClassChoice .cch-one').all()) await expect(b).toBeDisabled();
      await shot(page, 'view-as-' + t.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
    }
    const href = await firstClassItem(page).getAttribute('href');
    expect(href).toMatch(/one-lock\.html\?class=/);
    await firstClassItem(page).click();
    await expect(page).toHaveURL(/one-lock\.html\?class=/, { timeout: 30000 });
    await expect(page.locator('#rows .grow')).toHaveCount(4, { timeout: 45000 });   // the simple page (PR 1466): four rows
    await expect(page.locator('#pick')).toHaveValue(/.+/, { timeout: 30000 });
    await shot(page, 'view-as-link-opens-the-page-on-his-class');
  });

  await test.step('A teacher signed in as himself: first in his sidebar, and the page lists only his classes', async () => {
    const page = await newPage(browser);
    await signInAdult(page, teacher!, SITE);
    await page.goto(`${SITE}/teacher-home.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    const gate = page.locator('#b3ClassGate');
    for (let i = 0; i < 16; i++) {
      if (await gate.isVisible().catch(() => false)) {
        await gate.locator('select').selectOption(CLASS);
        await gate.getByRole('button', { name: 'Open this class' }).click();
        await gate.waitFor({ state: 'detached', timeout: 30000 });
        i = 8;
      }
      await page.waitForTimeout(500);
    }
    await expect(firstClassItem(page)).toContainText("What's open, when", { timeout: 45000 });
    await expect(page.locator('#fttQuickHost #fttTeacherQuickLock')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#thClassChoice .cch-one').first()).toBeEnabled({ timeout: 45000 });   // his own: he can use them
    await shot(page, 'teacher-own-sidebar-and-lock-controls');
    await firstClassItem(page).click();
    await expect(page.locator('#rows .grow')).toHaveCount(4, { timeout: 45000 });
    await expect(page.locator('#switchBox')).toBeHidden();
    const mine = await page.evaluate(async () => {
      const w = window as any, uid = w.firebase.auth().currentUser.uid;
      const m = (await w.firebase.database().ref('b3Games/workspaces/b3-2026/teachers/' + uid + '/classIds').once('value')).val() || {};
      return Object.keys(m).filter(k => m[k] === true).length;
    });
    // Only his classes: a picker with exactly his classes, or just the name when he has one.
    if (mine > 1) await expect(page.locator('#pick option')).toHaveCount(mine, { timeout: 30000 });
    else await expect(page.locator('#className')).toBeVisible({ timeout: 30000 });
    await shot(page, 'teacher-page-lists-only-his-classes');
  });
});
