import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Guest Mode on the homepage: the owner's "My Island — shop items" tile is not in the Teacher Tools preview. No account is used.
const SITE = String(process.env.FTT_GUESTSHOP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_GUESTSHOP_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_GUESTSHOP_SHOTS || path.join('staging-results', 'my-island-guest-shop-tile-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE, 'NOT VERIFIED: needs the workflow (staging preview address)');

test('a guest sees the teacher tools preview without "My Island — shop items"', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' });
  const page = await context.newPage();
  await page.goto(SITE + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).B3Guest);
  test.skip(!await page.evaluate(() => (window as any).B3Guest.isAvailable()), 'NOT VERIFIED: Guest Mode is closed Monday to Thursday, 8:45 am to 6:00 pm New York time');
  await page.evaluate(() => (window as any).B3Guest.start());
  await page.reload({ waitUntil: 'domcontentloaded' });
  const tools = page.locator('#teacherToolsSection');
  await expect(tools.locator('a[href^="gematria/teacher.html"]')).toBeVisible({ timeout: 30000 });
  await expect(tools.locator('a[href^="student-rewards/teacher.html"]').last()).toBeVisible();
  await expect(tools.locator('a[href^="my-island/"]')).toHaveCount(1);
  await expect(tools.locator('a[href^="my-island/"]')).toBeHidden();
  await expect(tools.getByText('My Island', { exact: false }).filter({ visible: true })).toHaveCount(0);
  await page.waitForTimeout(600);
  await tools.screenshot({ path: path.join(SHOTS, '01-guest-teacher-tools-no-shop-items.png') });
  await context.close();
});
