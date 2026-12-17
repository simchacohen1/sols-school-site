import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The class lock bar at the top of the 🔒 "What can the boys use?" panel: shows a SCHEDULED lock and when it ends, and has
// Unlock now (for how long), Lock now and Keep to schedule. The items below stay as they are.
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

test('lock bar in the panel: scheduled lock shown, unlock now (how long), lock now, keep to schedule; items still there', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' });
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
    await expect(page.locator('#classLockState')).toContainText('It’s class time', { timeout: 45000 });
    await expect(page.locator('[data-switch]').first()).toBeVisible();   // the items part is still there
    await shot(page, 'panel-top-scheduled-lock-with-end-time');

    await page.locator('#classLockMinutes').selectOption('30');
    await page.locator('#classLockUnlock > span').click();
    await expect(page.locator('#classLockState')).toContainText('Class is open until', { timeout: 30000 });
    const timed = await readWt(page);
    expect(Number(timed.openUntil) - Date.now()).toBeGreaterThan(25 * 60000);
    expect(Number(timed.openUntil) - Date.now()).toBeLessThan(31 * 60000);
    await shot(page, 'unlocked-30-minutes');

    // The new choices: Rest of today, Custom (any number of minutes, past the old 3-hour cap) and Until next class time.
    const relock = async () => {
      await page.locator('#classLockNow').click();
      await expect(page.locator('#classLockSub')).toContainText('Until the next class time', { timeout: 30000 });
    };
    expect(await page.locator('#classLockMinutes option').allTextContents()).toEqual(['Until next class time', 'Rest of today', '15 min', '30 min', '45 min', '60 min', 'Custom…']);
    await relock();
    await page.locator('#classLockMinutes').selectOption('today');
    await expect(page.locator('#classLockCustom')).toBeHidden();
    await page.locator('#classLockUnlock > span').click();
    await expect(page.locator('#classLockState')).toContainText('Class is open until', { timeout: 30000 });
    await expect(page.locator('#classLockMsg')).toContainText('rest of today');
    await expect(page.locator('#classLockState')).toContainText('Class is open until midnight');
    const midnight = await page.evaluate(() => { const d = new Date(); d.setHours(24, 0, 0, 0); return d.getTime(); });
    expect(Math.abs(Number((await readWt(page)).openUntil) - midnight)).toBeLessThan(2 * 60000);
    await shot(page, 'unlocked-rest-of-today');

    await relock();
    await page.locator('#classLockMinutes').selectOption('custom');
    await expect(page.locator('#classLockCustomMinutes')).toBeVisible();
    await page.locator('#classLockUnlock > span').click();          // nothing typed: asks for the minutes, does not unlock
    await expect(page.locator('#classLockMsg')).toContainText('Type how many minutes');
    expect((await readWt(page)).mode).toBe('locked');
    await page.locator('#classLockCustomMinutes').fill('200');
    await expect(page.locator('#classLockMsg')).toHaveText('');   // typing clears the "type the minutes" warning
    await shot(page, 'custom-200-minutes-typed');
    await page.locator('#classLockCustomMinutes').press('Enter');
    await expect(page.locator('#classLockState')).toContainText('Class is open until', { timeout: 30000 });
    const custom = Number((await readWt(page)).openUntil) - Date.now();
    expect(custom).toBeGreaterThan(195 * 60000);
    expect(custom).toBeLessThan(201 * 60000);
    await shot(page, 'unlocked-custom-200-minutes');

    await relock();
    await page.locator('#classLockMinutes').selectOption('keep');
    await page.locator('#classLockUnlock > span').click();
    await expect(page.locator('#classLockSub')).toContainText('Until the next class time', { timeout: 30000 });
    await expect(page.locator('#classLockState')).toHaveText('Class is open', { timeout: 30000 });
    const kept = await readWt(page);
    expect(kept.mode).toBe('open');
    expect(kept.openUntil || 0).toBe(0);
    expect(Number(kept.modeUntil), 'Open ends at the next class time').toBeGreaterThan(Date.now());
    await expect(page.locator('#classLockNow')).toBeVisible();
    await shot(page, 'unlocked-until-next-class-time');

    // Open now: the banner offers Lock class now.
    await page.locator('#classLockNow').click();
    await expect(page.locator('#classLockState')).toContainText('Class is locked', { timeout: 30000 });
    await expect(page.locator('#classLockSub')).toContainText('Until the next class time');
    expect((await readWt(page)).mode).toBe('locked');
    await shot(page, 'lock-class-now');

    await page.locator('#classLockFollow').click();
    await expect(page.locator('#classLockState')).toContainText('It’s class time', { timeout: 30000 });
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
