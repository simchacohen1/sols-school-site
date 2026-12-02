import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner lands on their own Teacher Home with an admin sidebar; other teachers never see it.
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
  await expect(ownerPage.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 30000 });
  await expect(ownerPage.locator('#classes .class-card')).toHaveCount(1, { timeout: 30000 });
  await shot(ownerPage, 'owner-lands-on-teacher-home-with-sidebar');
  const items = await ownerPage.locator('#b3OwnerSidebar button').allInnerTexts();
  expect(items.some(t => /Owner Admin/.test(t))).toBe(true);
  expect(items.some(t => /Student tool access/.test(t))).toBe(true);
  expect(items.some(t => /Teacher Home/.test(t))).toBe(true);
});

test('the landing happens once per tab: the home page stays reachable', async () => {
  await ownerPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await ownerPage.waitForTimeout(6000);
  expect(ownerPage.url()).not.toMatch(/teacher-home\.html/);
  await shot(ownerPage, 'owner-can-still-open-home-page');
});

test('sidebar tools open in a panel on the same page and Teacher Home closes it', async () => {
  await ownerPage.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(ownerPage.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 30000 });
  for (const label of ['Owner Admin', 'Student tool access', 'Class Access']) {
    await ownerPage.locator('#b3OwnerSidebar button', { hasText: label }).first().click();
    await expect(ownerPage.locator('#b3OwnerPane')).toHaveClass(/open/);
    const frame = ownerPage.frameLocator('#b3OwnerPane iframe');
    await expect(frame.locator('body')).toBeVisible({ timeout: 30000 });
    await ownerPage.waitForTimeout(4000);
    expect(ownerPage.url()).toMatch(/teacher-home\.html/);
    await shot(ownerPage, 'panel-' + label.toLowerCase().replace(/[^a-z]+/g, '-'));
    // Same Google sign-in: the panel must not show a sign-in prompt.
    const text = await frame.locator('body').innerText();
    expect(text).not.toMatch(/Sign in with Google/i);
  }
  await ownerPage.locator('#b3OwnerSidebar button', { hasText: 'Teacher Home' }).click();
  await expect(ownerPage.locator('#b3OwnerPane')).not.toHaveClass(/open/);
  await shot(ownerPage, 'teacher-home-button-closes-panel');
});

for (const size of [{ w: 1366, h: 768 }, { w: 1024, h: 600 }, { w: 700, h: 800 }, { w: 420, h: 800 }]) {
  test(`nothing overlaps the sidebar at ${size.w}x${size.h}`, async () => {
    await ownerPage.setViewportSize({ width: size.w, height: size.h });
    await ownerPage.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await expect(ownerPage.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 30000 });
    await expect(ownerPage.locator('#classes .class-card')).toHaveCount(1, { timeout: 30000 });
    const clash = await ownerPage.evaluate(() => {
      const sb = document.getElementById('b3OwnerSidebar')!.getBoundingClientRect();
      const hits: string[] = [];
      document.querySelectorAll<HTMLElement>('h1, #homeTopBar, #app, .class-card, #signOut, .teacher-bar').forEach(el => {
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

test('Back to Teacher Tools from the admin page goes to Teacher Home', async () => {
  await ownerPage.setViewportSize({ width: 1366, height: 768 });
  await ownerPage.goto(SITE + '/admin.html', { waitUntil: 'domcontentloaded' });
  const back = ownerPage.locator('#backToTools');
  await expect(back).toBeVisible({ timeout: 30000 });
  await ownerPage.waitForTimeout(4000);
  await back.click();
  await ownerPage.waitForURL(/teacher-home\.html/, { timeout: 30000 });
  await expect(ownerPage.locator('#b3OwnerSidebar')).toBeVisible({ timeout: 30000 });
  await shot(ownerPage, 'back-to-teacher-tools-lands-on-teacher-home');
});

test('a regular teacher sees no sidebar and keeps their own Teacher Home', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  try {
    await signInAdult(page, teacher!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#classes .class-card').first()).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#b3OwnerSidebar')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.classList.contains('b3-owner-sidebar'))).toBe(false);
    await shot(page, 'regular-teacher-has-no-sidebar');
  } finally { await context.close(); }
});
