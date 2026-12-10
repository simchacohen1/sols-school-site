import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner sidebar: "View as teacher" in the Admin section, Sign out in the top bar (not over the panel), and the Owner Admin panel's own resizable menu.
// The drag-to-resize / collapse handle on the main Teacher Home sidebar was removed by the Teacher Home redesign, so its test is gone.
// Staging preview channel + fictional owner + own temporary class and a fictional teacher invite.
//   FTT_OWNERLINKS_PREVIEW = preview address, FTT_OWNERLINKS_CLASS = temporary class id (TEST-...).
const SITE = String(process.env.FTT_OWNERLINKS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OWNERLINKS_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_OWNERLINKS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const SHOTS = process.env.FTT_OWNERLINKS_SHOTS || path.join('staging-results', 'owner-resize-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
const BASE = 'b3Games/workspaces/b3-2026/teacherInvites/';
const OWNER_INVITE = BASE + 'owner_funtorahtools_staging_test';
const TEACHER_INVITE = BASE + 'viewasteacher_funtorahtools_staging_test';

test.skip(!SITE || !CLASS || !owner, 'Needs FTT_OWNERLINKS_PREVIEW, FTT_OWNERLINKS_CLASS and the staging credentials file.');
test.describe.configure({ mode: 'serial' });

let page: Page;
const shot = (name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  page = await context.newPage();
  await signInAdult(page, owner!, SITE);
  await page.evaluate(async ({ own, teach, cls }) => {
    const db = (window as any).firebase.database();
    await db.ref(own).set({ email: 'owner@funtorahtools-staging.test', name: 'Test Staging Owner', role: 'teacher', active: true, classIds: { [cls]: true } });
    await db.ref(teach).set({ email: 'viewasteacher@funtorahtools-staging.test', name: 'Viewable Test Teacher', role: 'teacher', active: true, classIds: { [cls]: true } });
  }, { own: OWNER_INVITE, teach: TEACHER_INVITE, cls: CLASS });
});
test.afterAll(async () => {
  try { await page.evaluate(async ({ own, teach }) => { const db = (window as any).firebase.database(); await db.ref(own).remove(); await db.ref(teach).remove(); }, { own: OWNER_INVITE, teach: TEACHER_INVITE }); } catch (_) {}
  await page.context().close();
});

test('View as teacher is the first Admin item, opens a picker, shows the banner, and Back to owner returns', async () => {
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#thSide')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#homeClassPick option')).toHaveCount(1, { timeout: 30000 });
  const first = page.locator('#thSide .th-nav[data-b3-view-as], #thSide [data-admin]').first();
  await expect(first).toContainText('View as teacher');
  await shot('01-sidebar-view-as-first');
  await first.click();
  await expect(page.locator('#b3ViewAsDialog')).toBeVisible();
  await expect(page.locator('#b3ViewAsList button', { hasText: 'Viewable Test Teacher' })).toBeVisible({ timeout: 20000 });
  await shot('02-teacher-picker');
  await page.locator('#b3ViewAsList button', { hasText: 'Viewable Test Teacher' }).click();
  await expect(page).toHaveURL(/previewTeacher=/);
  const banner = page.locator('#teacherPreviewBanner');
  await expect(banner).toContainText('Viewing as', { timeout: 30000 });
  await expect(banner).toContainText('Back to owner');
  await expect(page.locator('#thAdminHeading')).toHaveCount(0);
  await expect(page.locator('[data-admin]')).toHaveCount(0);
  await expect(page.locator('#homeClassPick option')).toHaveCount(1);
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 30000 });
  await shot('03-viewing-as-teacher-banner');
  await banner.locator('a', { hasText: 'Back to owner' }).click();
  await expect(page).not.toHaveURL(/previewTeacher=/);
  await expect(page.locator('#thAdminHeading')).toBeVisible({ timeout: 45000 });
  await shot('04-back-to-owner');
});

test('Sign out sits in the top bar, not over the panel; Owner Admin shows no header Back button and its own menu resizes', async () => {
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#thSide')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#signOut')).toBeVisible();
  await expect(page.locator('#b3OwnerSidebar')).toHaveCount(0);
  await page.locator('#thSide [data-admin="owner-admin"]').click();
  const frame = page.frameLocator('#thPaneFrame');
  await expect(frame.locator('#oaNav .oa-nav-btn').first()).toBeVisible({ timeout: 45000 });
  await expect(frame.locator('header .back')).toBeHidden();
  // Nothing from Teacher Home (teacher bar, class pill) paints over the panel: the top of the panel belongs to the frame.
  const topHit = await page.evaluate(() => { const pane = document.getElementById('thPane')!.getBoundingClientRect(); const hit = document.elementFromPoint(pane.left + 300, pane.top + 40); return hit ? hit.tagName : ''; });
  expect(topHit).toBe('IFRAME');
  await shot('07-owner-admin-panel');
  // Inner menu: drag its edge.
  const inner = frame.locator('.oa-sidebar');
  const w0 = await inner.evaluate(el => Math.round(el.getBoundingClientRect().width));
  const handle = frame.locator('.oa-sidebar > .b3-rs-handle');
  const hb = await handle.boundingBox();
  const frameBox = await page.locator('#thPaneFrame').boundingBox();
  const hx = (hb as any).x + (hb as any).width / 2, hy = (hb as any).y + 200;
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx + 40, hy, { steps: 4 }); await page.mouse.move(hx + 80, hy, { steps: 4 }); await page.mouse.up();
  const w1 = await inner.evaluate(el => Math.round(el.getBoundingClientRect().width));
  expect(w1).toBeGreaterThan(w0 + 50);
  expect(frameBox).toBeTruthy();
  await shot('08-owner-admin-menu-wider');
  await frame.locator('.oa-sidebar > .b3-rs-toggle').click();
  expect(await inner.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBeLessThan(80);
  await shot('09-owner-admin-menu-icons');
  await frame.locator('.oa-sidebar > .b3-rs-toggle').click();
  await page.evaluate(() => { try { localStorage.removeItem('b3Sidebar:owner-admin-menu'); } catch (_) {} });
});

test('Student Rewards page (opened from its Teacher Home tile): its own menu keeps a sensible width and collapses to icons', async () => {
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#thSide')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('a.th-tile[data-tool="student-rewards"]')).toBeVisible({ timeout: 45000 });
  await page.locator('a.th-tile[data-tool="student-rewards"]').click();
  await page.waitForURL(/student-rewards\/teacher\.html/, { timeout: 45000 });
  const frame = page;   // the tool is a page of its own now (it used to be an in-page panel)
  const side = frame.locator('aside.side');
  await expect(frame.locator('aside.side > .b3-rs-toggle')).toBeAttached({ timeout: 45000 });
  // A brand-new browser first sees the one-time "Which class?" question, so the menu is not on screen yet:
  // check what the page set up (its width and collapsed state) instead of measuring pixels.
  await expect(side).toHaveAttribute('data-b3-rs', '1');
  const w0 = await side.evaluate(el => parseInt((el as HTMLElement).style.width, 10));
  expect(w0).toBeGreaterThanOrEqual(170);
  await frame.locator('aside.side > .b3-rs-toggle').evaluate(b => (b as HTMLElement).click());
  await expect(side).toHaveClass(/b3-collapsed/);
  expect(await side.evaluate(el => parseInt((el as HTMLElement).style.width, 10))).toBeLessThan(90);
  await frame.locator('aside.side > .b3-rs-toggle').evaluate(b => (b as HTMLElement).click());
  await expect(side).not.toHaveClass(/b3-collapsed/);
  await page.evaluate(() => { try { localStorage.removeItem('b3Sidebar:student-rewards-menu'); } catch (_) {} });
});
