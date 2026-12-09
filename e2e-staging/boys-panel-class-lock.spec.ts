import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The class lock bar at the top of the 🔒 "What can the boys use?" panel: shows a SCHEDULED lock and when it ends, and has
// Unlock now (for how long), Lock now and Follow the schedule. The items below stay as they are.
// Staging only, fictional owner account, staging class "wt" site settings (put back at the end, also on failure).
// FTT_LOCKBAR_PREVIEW = preview address (the Actions workflow passes it).
const SITE = String(process.env.FTT_LOCKBAR_PREVIEW || process.env.FTT_STAGING_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('Use a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOCKBAR_SHOTS || path.join('staging-results', 'boys-panel-class-lock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT VERIFIED: needs a staging preview address and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

const CLASS = 'wt';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const readWt = (page: Page) => page.evaluate(async cls => (await (window as any).B3SiteSettings.readOnce()).classAccess[cls], CLASS);

test('lock bar in the panel: scheduled lock shown, unlock now (how long), lock now, follow the schedule; items still there', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await signInAdult(page, owner!, SITE);
  await page.goto(`${SITE}/multiplayer/index.html?class=${CLASS}&embed=boys-panel`, { waitUntil: 'domcontentloaded' });
  const bar = page.locator('#classLockBar');
  await expect(bar).toBeVisible({ timeout: 60000 });
  await page.waitForFunction(() => !!(window as any).B3SiteSettings, null, { timeout: 30000 });
  const original = await readWt(page);
  try {
    // A scheduled lock that covers right now.
    await page.evaluate(async cls => {
      const api = (window as any).B3SiteSettings;
      const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      const m = Number(p.find(x => x.type === 'hour')!.value) * 60 + Number(p.find(x => x.type === 'minute')!.value);
      const t = (x: number) => String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
      const windows: Record<string, { start: string; end: string }[]> = {};
      ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].forEach(d => { windows[d] = [{ start: t(Math.max(0, m - 5)), end: t(Math.min(23 * 60 + 59, m + 120)) }]; });
      await api.updateClassLockWindows(cls, windows);
      await api.updateClassMode(cls, 'auto');
    }, CLASS);
    await expect(page.locator('#classLockState')).toContainText('Locked by the schedule until', { timeout: 45000 });
    await expect(page.locator('#chooserTab-open')).toBeVisible();   // the items part is still there
    await shot(page, 'panel-top-scheduled-lock-with-end-time');

    await page.locator('#classLockMinutes').selectOption('30');
    await page.locator('#classLockUnlock').click();
    await expect(page.locator('#classLockState')).toContainText('Open until', { timeout: 30000 });
    const timed = await readWt(page);
    expect(Number(timed.openUntil) - Date.now()).toBeGreaterThan(25 * 60000);
    expect(Number(timed.openUntil) - Date.now()).toBeLessThan(31 * 60000);
    await shot(page, 'unlocked-30-minutes');

    await page.locator('#classLockFollow').click();
    await expect(page.locator('#classLockState')).toContainText('Locked by the schedule', { timeout: 30000 });

    await page.locator('#classLockNow').click();
    await expect(page.locator('#classLockState')).toContainText('Locked (locked by a teacher)', { timeout: 30000 });
    expect((await readWt(page)).mode).toBe('locked');
    await shot(page, 'lock-now');

    await page.locator('#classLockFollow').click();
    await expect(page.locator('#classLockState')).toContainText('Locked by the schedule', { timeout: 30000 });
    // The bar does not cover the items.
    const barBox = await bar.boundingBox(), noteBox = await page.locator('#chooserNote').boundingBox();
    expect(barBox && noteBox && noteBox.y >= barBox.y + barBox.height - 1).toBeTruthy();
    await shot(page, 'follow-the-schedule');
  } finally {
    await page.evaluate(async o => {
      const api = (window as any).B3SiteSettings;
      await api.updateClassLockWindows('wt', o.lockWindows);
      await api.updateClassMode('wt', o.mode || 'auto');
    }, original).catch(() => undefined);
    await ctx.close();
  }
});
