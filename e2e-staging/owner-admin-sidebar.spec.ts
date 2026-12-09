import { test, expect, type Page, type FrameLocator } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Live bug 2026-12-09: Owner Admin > Class Access showed an empty panel and admin.html?tab=access opened Teacher Home inside
// Teacher Home (two sidebars). Cause: the teacher guard on admin.html never got an answer and sent the owner home after ~20 s.
// This opens EVERY Admin sidebar item and the old direct addresses, and fails on a loop, nesting or an empty panel.
// Staging preview + fictional owner account only. FTT_ADMINSIDEBAR_PREVIEW = preview address (the workflow passes it).
const SITE = String(process.env.FTT_ADMINSIDEBAR_PREVIEW || process.env.FTT_STAGING_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('Use a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ADMINSIDEBAR_SHOTS || path.join('staging-results', 'owner-admin-sidebar-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT VERIFIED: needs a staging preview address and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

// Sidebar title -> the page its panel must hold.
const ITEMS: { title: string; url: RegExp; panel?: string }[] = [
  { title: 'Owner Admin', url: /owner-admin\.html/ },
  { title: 'Tool access overview', url: /owner-admin\.html/ },
  { title: 'Class Access', url: /admin\.html\?tab=access/, panel: '#ownerControlPanel' },
  { title: 'Students & passcodes', url: /admin\.html\?tab=students/ },
  { title: 'Class Activities', url: /class-activities\/teacher\.html/ },
  { title: 'Games & tools defaults', url: /admin\.html\?tab=activities/ },
  { title: 'School usage report', url: /school-usage-report/ },
  { title: 'Bug reports', url: /bug-reports/ }
];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

async function openHome(page: Page) {
  await page.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3OwnerSidebar')).toHaveCount(1, { timeout: 60000 });
}
const pane = (page: Page): FrameLocator => page.frameLocator('#b3OwnerPane iframe');

test('every Admin sidebar item opens its real page: no loop, no nested Teacher Home, not empty', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await signInAdult(page, owner!, SITE);
  await openHome(page);
  await shot(page, 'teacher-home-one-sidebar');
  for (const item of ITEMS) {
    await page.locator('#b3OwnerSidebar button', { hasText: item.title }).first().click();
    await expect(page.locator('#b3OwnerPane iframe')).toHaveAttribute('src', item.url, { timeout: 30000 });
    const inner = pane(page);
    await expect(inner.locator('body')).toBeVisible({ timeout: 45000 });
    if (item.panel) await expect(inner.locator(item.panel)).toBeVisible({ timeout: 45000 });
    await expect(inner.locator('#b3OwnerSidebar'), `${item.title}: Teacher Home is nested inside the panel`).toHaveCount(0);
    await expect.poll(async () => (await inner.locator('body').innerText()).trim().length, { message: `${item.title}: panel is empty`, timeout: 45000 }).toBeGreaterThan(40);
    expect(page.frames().some(f => f !== page.mainFrame() && /teacher-home\.html/.test(f.url())), `${item.title}: sent to Teacher Home`).toBe(false);
    await shot(page, 'panel-' + slug(item.title));
  }
  // Admin pages must still be there after the old fail-closed window (about 20 s) would have fired.
  await page.locator('#b3OwnerSidebar button', { hasText: 'Class Access' }).first().click();
  await page.waitForTimeout(25000);
  await expect(pane(page).locator('#ownerControlPanel')).toBeVisible();
  await expect(page.locator('#b3OwnerSidebar')).toHaveCount(1);
  expect(page.frames().some(f => f !== page.mainFrame() && /teacher-home\.html/.test(f.url()))).toBe(false);
  await shot(page, 'class-access-still-there-after-25s');
  await ctx.close();
});

test('old direct addresses (admin.html?tab=...) land on ONE Teacher Home with the right panel open', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await signInAdult(page, owner!, SITE);
  for (const [tab, want] of [['access', /admin\.html\?tab=access/], ['students', /admin\.html\?tab=students/], ['administration', /owner-admin\.html/]] as const) {
    await page.goto(`${SITE}/admin.html?tab=${tab}`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/teacher-home\.html/, { timeout: 60000 });
    await expect(page.locator('#b3OwnerSidebar')).toHaveCount(1, { timeout: 60000 });
    await expect(page.locator('#b3OwnerPane iframe')).toHaveAttribute('src', want, { timeout: 30000 });
    await expect(pane(page).locator('#b3OwnerSidebar')).toHaveCount(0);
    await page.waitForTimeout(3000);
    expect(page.url()).toMatch(/teacher-home\.html/);
    await shot(page, 'direct-admin-' + tab);
  }
  await ctx.close();
});
