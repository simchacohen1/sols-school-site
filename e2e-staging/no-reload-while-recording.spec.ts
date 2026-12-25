import { test, expect } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, shooter, LAUNCH } from './posuk-smaller-common';

// 24 Dec 2026: a boy's page loaded again while he recorded a posuk in parts. While he records (or a part is not saved yet) no script of
// ours may load the page again or move him, and a refresh from outside the site is asked about first. Once he is done, the move goes on
// and his saved part comes back. Fictional boy and teacher, the run's own temporary class.
const SITE = (process.env.FTT_HOLD_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_HOLD_CLASS || '';
const shot = shooter(process.env.FTT_HOLD_SHOTS || '');
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_HOLD_SITE, FTT_HOLD_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(300000);

test('nothing loads the page again while a boy records; afterwards it does, and his part is back', async ({ browser }) => {
  await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  await openPosuk(page, SITE, 23, 1);
  await wholePosuk(page);
  await page.locator('#smallOnBtn').click();
  const w = <T>(fn: () => T) => page.evaluate(fn);
  await page.waitForFunction(() => !!(window as any).B3ClassMeeting, null, { timeout: 60000 });
  await w(() => { (window as any).__samePage = true; });
  const same = () => w(() => (window as any).__samePage === true);
  const move = () => page.evaluate(c => (window as any).B3ClassMeeting.move(c), CLASS);
  expect(await w(() => (window as any).B3UnsavedWork.busy())).toBe(false);

  const row = page.locator('.split-row[data-part="0"]');
  await row.locator('.seal-btn').click();
  await expect(row.locator('.seal-btn')).toHaveText('⏹️', { timeout: 15000 });
  // 1. our own class change
  expect(await move()).toBe('busy');
  // 2. a refresh from outside the site: the browser asks, he stays
  const asked = page.waitForEvent('dialog', { timeout: 15000 });
  await w(() => { setTimeout(() => location.reload(), 0); });
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await page.waitForTimeout(1500);
  expect(await same()).toBe(true);
  await expect(row.locator('.seal-btn')).toHaveText('⏹️');
  await shot(page, '1-still-recording-after-a-class-change-and-a-refresh');

  await row.locator('.seal-btn').click();
  await expect(row.locator('.status-tag')).toContainText(/and saved/, { timeout: 40000 });
  await expect.poll(() => w(() => (window as any).B3UnsavedWork.busy()), { timeout: 20000 }).toBe(false);
  await shot(page, '2-part-saved');
  // 3. done: the same class change now goes through, the page loads again without a question
  let questions = 0; page.on('dialog', d => { questions++; void d.accept(); });
  await Promise.all([page.waitForEvent('load', { timeout: 60000 }), move().catch(() => 'moved')]);
  expect(await same()).toBe(false);
  expect(questions).toBe(0);
  await openPosuk(page, SITE, 23, 1);
  await expect(page.locator('.split-row[data-part="0"] .status-tag')).toContainText(/saved/i, { timeout: 60000 });
  await shot(page, '3-page-loaded-again-part-is-back');
  page.removeAllListeners('dialog');   // wholePosuk answers its own question
  await wholePosuk(page);   // leaves nothing behind
});
