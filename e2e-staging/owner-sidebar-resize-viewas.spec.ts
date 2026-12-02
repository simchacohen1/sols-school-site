import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner sidebar: "View as teacher" at the top, resizable + collapsible sidebars (outer and inner), Sign out not over the panel.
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
const sidebarWidth = () => page.locator('#b3OwnerSidebar').evaluate(el => Math.round(el.getBoundingClientRect().width));

async function drag(p: Page, handle: any, dx: number) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2, y = box.y + Math.min(box.height / 2, 300);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + dx / 2, y, { steps: 5 });
  await p.mouse.move(x + dx, y, { steps: 5 });
  await p.mouse.up();
}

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

test('View as teacher is first in the sidebar, opens a picker, shows the banner, and Back to owner returns', async () => {
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#classes .class-card')).toHaveCount(1, { timeout: 30000 });
  const first = page.locator('#b3OwnerSidebar .b3-sb-scroll button').first();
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
  await expect(page.locator('#b3OwnerSidebar')).toHaveCount(0);
  await expect(page.locator('#classes .class-card')).toHaveCount(1);
  await shot('03-viewing-as-teacher-banner');
  await banner.locator('a', { hasText: 'Back to owner' }).click();
  await expect(page).not.toHaveURL(/previewTeacher=/);
  await expect(page.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 45000 });
  await shot('04-back-to-owner');
});

test('the main sidebar can be dragged wider/narrower, collapsed to icons, and remembers both', async () => {
  await page.evaluate(() => { try { localStorage.removeItem('b3Sidebar:owner-sidebar'); } catch (_) {} });
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 45000 });
  const start = await sidebarWidth();
  expect(start).toBeGreaterThan(200);
  await drag(page, page.locator('#b3OwnerSidebar .b3-rs-handle'), 90);
  const wider = await sidebarWidth();
  expect(wider).toBeGreaterThan(start + 60);
  await shot('05-sidebar-wider');
  await drag(page, page.locator('#b3OwnerSidebar .b3-rs-handle'), -(wider - 180));
  const narrower = await sidebarWidth();
  expect(narrower).toBeLessThan(wider - 40);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 45000 });
  expect(Math.abs((await sidebarWidth()) - narrower)).toBeLessThanOrEqual(2);
  // Collapse to icons only.
  await page.locator('#b3OwnerSidebar .b3-rs-toggle').click();
  expect(await sidebarWidth()).toBeLessThan(80);
  await expect(page.locator('#b3OwnerSidebar .b3-lb').first()).toBeHidden();
  await expect(page.locator('#b3OwnerSidebar .b3-ic').first()).toBeVisible();
  await shot('06-sidebar-icons-only');
  // The tool panel still fits next to it, and a tool still opens from an icon.
  await page.locator('#b3OwnerSidebar button', { hasText: /^\s*🔐/ }).first().click();
  await expect(page.locator('#b3OwnerPane')).toBeVisible();
  const paneLeft = await page.locator('#b3OwnerPane').evaluate(el => Math.round(el.getBoundingClientRect().left));
  expect(Math.abs(paneLeft - (await sidebarWidth()))).toBeLessThanOrEqual(2);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 45000 });
  expect(await sidebarWidth()).toBeLessThan(80);
  await page.locator('#b3OwnerSidebar .b3-rs-toggle').click();
  expect(await sidebarWidth()).toBeGreaterThan(150);
  await page.evaluate(() => { try { localStorage.removeItem('b3Sidebar:owner-sidebar'); } catch (_) {} });
});

test('Sign out sits in the sidebar, not over the panel; Owner Admin shows no header Back button and its own menu resizes', async () => {
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#signOut')).toBeHidden();
  await expect(page.locator('#b3OwnerSidebar [data-b3-sign-out]')).toBeVisible();
  await page.locator('#b3OwnerSidebar button', { hasText: 'Owner Admin' }).first().click();
  const frame = page.frameLocator('#b3OwnerPane iframe');
  await expect(frame.locator('#oaNav .oa-nav-btn').first()).toBeVisible({ timeout: 45000 });
  await expect(frame.locator('header .back')).toBeHidden();
  // Nothing from Teacher Home (teacher bar, class pill) paints over the panel: the top of the panel belongs to the frame.
  const topHit = await page.evaluate(() => { const pane = document.getElementById('b3OwnerPane')!.getBoundingClientRect(); const hit = document.elementFromPoint(pane.left + 300, 40); return hit ? hit.tagName : ''; });
  expect(topHit).toBe('IFRAME');
  await shot('07-owner-admin-panel');
  // Inner menu: drag its edge.
  const inner = frame.locator('.oa-sidebar');
  const w0 = await inner.evaluate(el => Math.round(el.getBoundingClientRect().width));
  const handle = frame.locator('.oa-sidebar > .b3-rs-handle');
  const hb = await handle.boundingBox();
  const frameBox = await page.locator('#b3OwnerPane iframe').boundingBox();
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

test('Student Rewards panel: its own menu keeps a sensible width and collapses to icons', async () => {
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 45000 });
  await page.locator('#b3OwnerSidebar button', { hasText: 'Student Rewards' }).first().click();
  const frame = page.frameLocator('#b3OwnerPane iframe');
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
