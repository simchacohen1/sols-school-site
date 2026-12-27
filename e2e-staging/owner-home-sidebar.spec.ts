import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// One home page for the owner: Teacher Home with an Admin sidebar section, no owner/teacher switching; other teachers and the principal never see it.
// Staging preview channel + fictional accounts + the session's OWN temporary class only.
//   FTT_OWNERHOME_PREVIEW = the preview address, FTT_OWNERHOME_CLASS = the temporary class id (TEST-...),
//   FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
const SITE = String(process.env.FTT_OWNERHOME_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OWNERHOME_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_OWNERHOME_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const SHOTS = process.env.FTT_OWNERHOME_SHOTS || path.join('staging-results', 'owner-home-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const INVITE = 'b3Games/workspaces/b3-2026/teacherInvites/owner_funtorahtools_staging_test';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.skip(!SITE || !CLASS || !owner || !teacher, 'Needs FTT_OWNERHOME_PREVIEW, FTT_OWNERHOME_CLASS and the staging credentials file.');
test.describe.configure({ mode: 'serial' });

let ownerPage: Page;
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  ownerPage = await context.newPage();
  await signInAdult(ownerPage, owner!, SITE);
  // The owner's own teacher invitation for the temporary class (removed in afterAll).
  await ownerPage.evaluate(async ({ invite, cls }) => {
    await (window as any).firebase.database().ref(invite).set({
      email: 'owner@funtorahtools-staging.test', name: 'Test Staging Owner', role: 'teacher', active: true, classIds: { [cls]: true }
    });
  }, { invite: INVITE, cls: CLASS });
});
test.afterAll(async () => {
  try { await ownerPage.evaluate(async invite => { await (window as any).firebase.database().ref(invite).remove(); }, INVITE); } catch (_) {}
  await ownerPage.context().close();
});

test('owner signs in on the home page and lands on Teacher Home with the sidebar', async () => {
  await ownerPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await ownerPage.waitForURL(/teacher-home\.html/, { timeout: 45000 });
  await expect(ownerPage.locator('#thSide')).toBeVisible({ timeout: 30000 });
  await expect(ownerPage.locator('#homeClassPick option'), 'only the owner\'s own class').toHaveCount(1, { timeout: 30000 });
  await expect(ownerPage.locator('.th-sec').first()).toBeVisible({ timeout: 30000 });
  await shot(ownerPage, 'owner-lands-on-teacher-home-with-sidebar');
  const items = await ownerPage.locator('#thSide .th-nav, #thSide .th-nav-home').allInnerTexts();
  expect(items.some(t => /Owner Admin/.test(t))).toBe(true);
  expect(items.some(t => /Students & passcodes/.test(t))).toBe(true);
  expect(items.some(t => /Teacher Home/.test(t))).toBe(true);
});

test('one home page: the front page always returns the owner to Teacher Home (no owner/teacher switching)', async () => {
  for (let i = 0; i < 2; i += 1) {
    await ownerPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await ownerPage.waitForURL(/teacher-home.html/, { timeout: 45000 });
    await expect(ownerPage.locator('#thSide')).toBeVisible({ timeout: 30000 });
  }
  await shot(ownerPage, 'front-page-always-returns-to-teacher-home');
});

test('Admin is a section of the sidebar: Teacher Home first, then the Admin heading with the owner tools', async () => {
  await ownerPage.setViewportSize({ width: 1366, height: 768 });
  await ownerPage.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(ownerPage.locator('#thSide')).toBeVisible({ timeout: 30000 });
  await expect(ownerPage.locator('#thAdminHeading')).toHaveText('Admin');
  const order = await ownerPage.evaluate(() => Array.from(document.querySelectorAll('#thSide .th-side-scroll > *')).slice(0, 4).map(e => (e.textContent || '').trim()));
  expect(order[0]).toMatch(/Teacher Home/);
  expect(order[1]).toBe('Admin');
  expect(order[2]).toMatch(/View as teacher/);
  expect(order[3]).toMatch(/Owner Admin/);
  await shot(ownerPage, 'sidebar-teacher-home-then-admin-section');
});

test('no owner/teacher switch anywhere: no Switch to Teacher view button, no banner, an old flag is ignored', async () => {
  await ownerPage.evaluate(() => { try { localStorage.setItem('b3OwnerViewMode', 'teacher'); } catch { /* none */ } });
  for (const page of ['/teacher-home.html', '/index.html?stay=1']) {
    await ownerPage.goto(SITE + page, { waitUntil: 'domcontentloaded' });
    await ownerPage.waitForTimeout(6000);
    await expect(ownerPage.locator('#b3OwnerTeacherSwitch, #b3OwnerTeacherView')).toHaveCount(0);
    expect(await ownerPage.locator('body').innerText()).not.toMatch(/Switch to Teacher view|Set up Teacher view/);
  }
  expect(await ownerPage.evaluate(() => localStorage.getItem('b3OwnerViewMode'))).toBeNull();
  await ownerPage.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(ownerPage.locator('#thSide')).toBeVisible({ timeout: 30000 });
  await shot(ownerPage, 'old-teacher-view-flag-ignored-no-switch-button');
});

test('old Owner Admin and Admin addresses land on Teacher Home with the tool open in the Admin section', async () => {
  // "Tool access overview" is a section inside Owner Admin (no menu row of its own since 9 Dec 2026): its old address opens that section.
  for (const [url, label, section] of [['/owner-admin.html', 'Owner Admin', ''], ['/owner-admin.html#tool-access-overview/', 'Owner Admin', '#toolAccessCard'], ['/admin.html?tab=access', 'Class Access', ''], ['/admin.html?tab=students', 'Students & passcodes', '']] as const) {
    await ownerPage.goto('about:blank');   // the same page with another #part would not load again
    await ownerPage.goto(SITE + url, { waitUntil: 'domcontentloaded' });
    await ownerPage.waitForURL(/teacher-home.html/, { timeout: 45000 });
    await expect(ownerPage.locator('#thSide')).toBeVisible({ timeout: 30000 });
    await expect(ownerPage.locator('#thBody')).toHaveClass(/pane-open/, { timeout: 30000 });
    await expect(ownerPage.locator('#thPane')).toBeVisible();
    await expect(ownerPage.locator('#thSide [data-admin].on')).toContainText(label);
    if (section) await expect(ownerPage.frameLocator('#thPaneFrame').locator(section)).toBeVisible({ timeout: 45000 });
    await ownerPage.waitForTimeout(3000);
    await shot(ownerPage, 'old-address-opens-in-admin-section-' + (section ? 'tool access overview' : label).toLowerCase().replace(/[^a-z]+/g, '-'));
  }
});

test('one screen: Teacher Home fits 1366x768 with no page scrolling, and the Admin panel too', async () => {
  await ownerPage.setViewportSize({ width: 1366, height: 768 });
  await ownerPage.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(ownerPage.locator('.th-sec').first()).toBeVisible({ timeout: 30000 });
  // The "Staging test site" strip exists only on staging and takes a row the real page keeps for the tiles: measure without it.
  await ownerPage.evaluate(() => { document.querySelectorAll('.b3-staging-notice').forEach(n => n.remove()); window.dispatchEvent(new Event('resize')); });
  await ownerPage.waitForTimeout(2500);
  const metrics = await ownerPage.evaluate(() => {
    const box = document.getElementById('thHomeBox') as HTMLElement;
    const body = document.getElementById('thBody') as HTMLElement;
    return { h: document.documentElement.scrollHeight, bodyH: document.body.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth,
      homeScroll: box.scrollHeight - box.clientHeight, appBox: body.getBoundingClientRect().bottom };
  });
  await shot(ownerPage, 'teacher-home-1366x768');
  expect(metrics.w).toBeLessThanOrEqual(metrics.iw + 1);
  expect(metrics.h, 'the page itself does not scroll').toBeLessThanOrEqual(metrics.ih + 1);
  expect(metrics.bodyH).toBeLessThanOrEqual(metrics.ih + 1);
  expect(metrics.homeScroll, 'the tiles fit their box without scrolling').toBeLessThanOrEqual(1);
  expect(metrics.appBox).toBeLessThanOrEqual(metrics.ih + 1);
  // Only the sidebar list may scroll, inside its own box. The Admin pane never scrolls the page either.
  await ownerPage.locator('#thSide [data-admin="owner-admin"]').click();
  await ownerPage.waitForTimeout(4000);
  const pane = await ownerPage.evaluate(() => { const r = document.getElementById('thPane')!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, ih: innerHeight, docH: document.documentElement.scrollHeight }; });
  expect(pane.top).toBeGreaterThanOrEqual(0);
  expect(pane.bottom).toBeLessThanOrEqual(pane.ih + 1);
  expect(pane.docH, 'the page does not scroll with the pane open').toBeLessThanOrEqual(pane.ih + 1);
  await shot(ownerPage, 'admin-panel-1366x768');
});

test('sidebar tools open in a panel on the same page and Teacher Home closes it', async () => {
  await ownerPage.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(ownerPage.locator('#thSide')).toBeVisible({ timeout: 30000 });
  for (const [id, label] of [['owner-admin', 'Owner Admin'], ['student-tools', 'Students & passcodes'], ['class-access', 'Class Access']]) {
    await ownerPage.locator('#thSide [data-admin="' + id + '"]').click();
    await expect(ownerPage.locator('#thBody')).toHaveClass(/pane-open/);
    await expect(ownerPage.locator('#thMain')).toBeHidden();
    const frame = ownerPage.frameLocator('#thPaneFrame');
    await expect(frame.locator('body')).toBeVisible({ timeout: 30000 });
    await ownerPage.waitForTimeout(4000);
    expect(ownerPage.url()).toMatch(/teacher-home\.html/);
    await shot(ownerPage, 'panel-' + label.toLowerCase().replace(/[^a-z]+/g, '-'));
    // Same Google sign-in: the panel must not show a sign-in prompt.
    const text = await frame.locator('body').innerText();
    expect(text).not.toMatch(/Sign in with Google/i);
  }
  await ownerPage.locator('#thHomeBtn').click();
  await expect(ownerPage.locator('#thBody')).not.toHaveClass(/pane-open/);
  await expect(ownerPage.locator('#thMain')).toBeVisible();
  await shot(ownerPage, 'teacher-home-button-closes-panel');
});

for (const size of [{ w: 1366, h: 768 }, { w: 1024, h: 600 }, { w: 700, h: 800 }, { w: 420, h: 800 }]) {
  test(`nothing overlaps the sidebar at ${size.w}x${size.h}`, async () => {
    await ownerPage.setViewportSize({ width: size.w, height: size.h });
    await ownerPage.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await expect(ownerPage.locator('#thSide')).toBeVisible({ timeout: 30000 });
    await expect(ownerPage.locator('.th-sec').first()).toBeVisible({ timeout: 30000 });
    const clash = await ownerPage.evaluate(() => {
      const sb = document.getElementById('thSide')!.getBoundingClientRect();
      const hits: string[] = [];
      document.querySelectorAll<HTMLElement>('#thMain, #thHomeBox, .th-sec, #signOut, .th-top').forEach(el => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none') return;
        const ox = Math.min(r.right, sb.right) - Math.max(r.left, sb.left), oy = Math.min(r.bottom, sb.bottom) - Math.max(r.top, sb.top);
        if (ox > 1 && oy > 1) hits.push((el.id || el.className || el.tagName) + ' ' + Math.round(ox) + 'x' + Math.round(oy));
      });
      return hits;
    });
    expect(clash, 'page content overlapping the sidebar').toEqual([]);
    await shot(ownerPage, `no-overlap-${size.w}x${size.h}`);
  });
}

test('the principal keeps the Principal Home with no sidebar and no Admin section', async ({ browser }) => {
  const principal = credentials?.adultAccounts.find(a => a.role === 'principal');
  test.skip(!principal, 'No principal account in the credentials file.');
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  try {
    await signInAdult(page, principal!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(8000);
    await expect(page.locator('#b3OwnerSidebar')).toHaveCount(0);
    await expect(page.locator('[data-admin]')).toHaveCount(0);
    await expect(page.locator('#thAdminHeading')).toHaveCount(0);
    await shot(page, 'principal-unchanged-no-admin-section');
  } finally { await context.close(); }
});

test('a regular teacher gets the class sidebar but no Admin section, and keeps their own Teacher Home', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  try {
    await signInAdult(page, teacher!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#thSide')).toBeVisible();
    await expect(page.locator('#b3OwnerSidebar')).toHaveCount(0);
    await expect(page.locator('[data-admin]')).toHaveCount(0);
    await expect(page.locator('#thAdminHeading')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.classList.contains('b3-owner-sidebar'))).toBe(false);
    await shot(page, 'regular-teacher-has-no-sidebar');
  } finally { await context.close(); }
});
