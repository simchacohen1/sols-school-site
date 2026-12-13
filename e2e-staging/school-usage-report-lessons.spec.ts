import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// School usage report on a staging preview (fictional accounts only, read only, writes nothing):
//  Today period, test classes hidden on every tab, tab 4 (Class Pointer lessons + games) fits 1366x768 with no page scroll.
//   FTT_USAGE_PREVIEW=<preview url> FTT_STAGING_CREDENTIALS_FILE=<fictional creds> -> run this spec
const SITE = String(process.env.FTT_USAGE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_USAGE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_USAGE_SHOTS || path.join('staging-results', 'school-usage-report-lessons');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT VERIFIED: set FTT_USAGE_PREVIEW and the fictional credentials');
test.setTimeout(8 * 60 * 1000);

test('owner: Today, hidden test classes, tab 4 on one screen', async ({ browser }) => {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(`${SITE}/school-usage-report/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#app')).toBeVisible({ timeout: 60000 });
    await expect(page.locator('#periods button[data-p="today"]')).toBeVisible();
    await expect(page.locator('#status')).toContainText(/classes,/, { timeout: 180000 });
    // Today
    await page.locator('#periods button[data-p="today"]').click();
    await page.locator('.tabs button[data-t="usage"]').click();
    await expect(page.locator('#periods button[data-p="today"]')).toHaveAttribute('aria-pressed', 'true');
    const day = await page.evaluate(() => (document.getElementById('fFrom') as HTMLInputElement).value === (document.getElementById('fTo') as HTMLInputElement).value);
    expect(day, 'Today is one day').toBe(true);
    await expect(page.locator('#panel')).toContainText('today');
    await page.screenshot({ path: path.join(SHOTS, '1-usage-tab-today.png') });
    // No test class or test teacher on any tab
    for (const t of ['cp', 'usage', 'progress', 'students', 'pointer']) {
      await page.locator(`.tabs button[data-t="${t}"]`).click();
      await expect(page.locator(`.tabs button[data-t="${t}"]`)).toHaveAttribute('aria-selected', 'true');
      const text = await page.locator('#panel').innerText();
      // The staging school itself is called "Test School" and fictional boys "Test Student ..."; only class and teacher names must be free of test words.
      const hit = text.replace(/Test (School|Student \w+)/g, '').match(/.{0,30}(\btest|ygoodman).{0,30}/i);
      expect(hit && hit[0], `tab ${t} shows no test class`).toBeNull();
    }
    // Tab 4 on a week and a month: fits one screen
    for (const p of ['week', 'month']) {
      await page.locator(`#periods button[data-p="${p}"]`).click();
      await expect(page.locator('.ptwrap')).toBeVisible();
      const fit = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, ih: window.innerHeight }));
      expect(fit.sh, `tab 4 (${p}) needs no page scrolling at 1366x768`).toBeLessThanOrEqual(fit.ih);
      await page.screenshot({ path: path.join(SHOTS, `2-class-pointer-and-games-${p}.png`) });
    }
    await expect(page.locator('.ptwrap')).toContainText('Class Pointer lessons');
    await expect(page.locator('.ptwrap')).toContainText('Games played');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#dl').click()]);
    expect(dl.suggestedFilename()).toMatch(/class-pointer-and-games/);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally { await ctx.close(); }
});
