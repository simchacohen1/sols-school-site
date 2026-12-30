import { test, expect } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, recordPart, shooter, LAUNCH } from './posuk-smaller-common';
import { branchBuild } from './branch-build';

// 24 Dec 2026: after a refresh the same posuk opens by itself with the parts already recorded, also when the saved parts come slowly.
// Fictional boy and teacher, the run's own temporary class.
const SITE = (process.env.FTT_PARTSBACK_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_PARTSBACK_CLASS || '';
const shot = shooter(process.env.FTT_PARTSBACK_SHOTS || '');
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_PARTSBACK_SITE, FTT_PARTSBACK_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(300000);

test('a refresh in the middle of Smaller parts: same posuk, saved parts back, he goes on', async ({ browser: real }) => {
  const browser = await branchBuild(real, SITE);   // no free preview place: this branch's own pages, only in this browser
  await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  // He opens the page from Home and picks 23:9 there, so the address does not say which posuk it is.
  await openPosuk(page, SITE, 23, 9);
  await wholePosuk(page);
  await page.goto(SITE + '/record_pesukim/student.html', { waitUntil: 'domcontentloaded' });
  const pick = (label: RegExp) => page.locator('.pk-btn').filter({ hasText: label }).filter({ visible: true }).first();
  await pick(/Bereishis/).click({ timeout: 60000 });
  await pick(/^כ״ג/).click(); await pick(/^ט׳/).click();
  await expect(page.locator('#smallOnBtn')).toBeVisible({ timeout: 60000 });
  await page.locator('#smallOnBtn').click();
  await recordPart(page, 0); await recordPart(page, 1);
  await shot(page, '1-two-parts-saved');

  await page.reload({ waitUntil: 'domcontentloaded' });
  const tag = (i: number) => page.locator(`.split-row[data-part="${i}"] .status-tag`);
  await expect(tag(0)).toContainText(/saved/i, { timeout: 60000 });
  await expect(tag(1)).toContainText(/saved/i);
  await expect(page.locator('#combinedMsg')).toContainText('are back');
  await page.locator('#splitPanel').scrollIntoViewIfNeeded();
  await shot(page, '2-after-the-refresh-both-parts-are-back');

  // Slow internet: the lookup of what he saved is held up. He cannot start an empty list meanwhile.
  await page.addInitScript(() => {
    const hold = () => {
      const w = window as any, d = w.firebase?.database?.Reference?.prototype;
      if (!d) { setTimeout(hold, 5); return; }
      const once = d.once;
      d.once = function (...a: any[]) { const wait = /posukPractice\/submissions\//.test(String(this)) ? new Promise(r => setTimeout(r, 5000)) : Promise.resolve(); return wait.then(() => once.apply(this, a)); };
    };
    hold();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#combinedStatus')).toHaveText('Looking for your saved recordings…', { timeout: 60000 });
  await expect(page.locator('#smallOnBtn')).toBeHidden();
  await expect(page.locator('#combinedRecordBtn')).toBeDisabled();
  await page.locator('#combinedStatus').scrollIntoViewIfNeeded();
  await shot(page, '3-slow-internet-looking-for-saved-recordings');
  await expect(tag(1)).toContainText(/saved/i, { timeout: 30000 });
  await recordPart(page, 2);
  await expect(page.locator('.split-row.recorded')).toHaveCount(3);
  await shot(page, '4-he-goes-on-with-part-3');
  await wholePosuk(page);   // leaves nothing behind
  await expect(page.locator('#combinedRecordBtn')).toBeEnabled();
});
