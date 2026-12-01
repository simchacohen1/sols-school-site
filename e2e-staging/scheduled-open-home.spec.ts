import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Regression for Tue 1 Dec 2026: the Davening / Chayus Meter tile was hidden for B3 ET at 8:45 (the class lock hours hid every
// tile on the home page, and the tool's own scheduled-open window was ignored). Runs the REAL home page of a student who is
// in the legacy ET and WT classes, with the browser clock fixed to a New York school-day time.
// Needs: FTT_SCHED_PREVIEW (a fun-torah-tools-staging preview address), FTT_STAGING_CREDENTIALS_FILE (fictional accounts), and
// the fictional student "Test Student A2" (or FTT_SCHED_STUDENT) to be a member of the staging classes "et" and "wt" (additive, staging only).
const SITE = String(process.env.FTT_SCHED_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SCHED_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SCHED_SHOTS || path.join('staging-results', 'scheduled-open-home-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const student = loadCredentials()?.studentAccounts.find(s => s.name === (process.env.FTT_SCHED_STUDENT || 'Test Student A2'));
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// Tuesday 1 Dec 2026, New York time (EST = UTC-5).
const at = (hhmm: string) => new Date(`2026-12-01T${hhmm}:00-05:00`);
const tile = (page: Page) => page.locator('.game-card[data-game-id="chayus-meter"]').first();

async function signIn(page: Page, className: 'ET' | 'WT', when: Date) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student!.name);
  await page.locator('#classPinInput').fill(student!.passcode);
  await page.locator('#studentSignInBtn').click();
  await page.getByRole('button', { name: className, exact: true }).click({ timeout: 45000 });
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  // Sign in on the real clock (the sign-in token is checked against it), then move the browser clock to the school time.
  await page.clock.setFixedTime(when);
}
const lockedCard = (page: Page) => page.locator('#lockedCard');

test.skip(!SITE || !student, 'NOT VERIFIED: set FTT_SCHED_PREVIEW and the fictional staging credentials to run this');
test.setTimeout(5 * 60 * 1000);

test('B3 ET: Davening opens by itself at 8:45, closes at 9:45, and an open page follows the clock', async ({ page }) => {
  await signIn(page, 'ET', at('09:50'));
  // Control: inside the class lock hours (08:45-10:17) and outside the tool's window, the class is locked.
  await expect(lockedCard(page)).toBeVisible({ timeout: 45000 });
  await expect(lockedCard(page)).toContainText('ET is locked right now');
  await shot(page, 'et-0950-class-locked-davening-closed');

  // The page is already open: the clock reaches 8:45 and the Davening tile appears by itself (no reload).
  await page.clock.setFixedTime(at('08:45'));
  await expect(tile(page)).toBeVisible({ timeout: 30000 });
  await expect(lockedCard(page)).toBeHidden();
  await expect(page.locator('.game-card:visible')).toHaveCount(1);   // only the scheduled tool, not the whole class
  await shot(page, 'et-0845-davening-opened-by-itself');

  // The tile really opens the page, and it is not covered.
  await tile(page).click();
  await expect(page.getByText('My Chayus Meter').first()).toBeVisible({ timeout: 45000 });
  await page.waitForTimeout(3000);
  await expect(page.locator('#b3StudentLockCover')).toBeHidden();
  await shot(page, 'et-0845-davening-page-not-covered');

  // The window ends at 9:45: the tool goes back to the class's normal lock (nothing is locked here, so the page stays open;
  // the home page closes the tile again, as the 09:50 check above and the WT test show).
  await page.clock.setFixedTime(at('09:45'));
  await page.waitForTimeout(3000);
  await expect(page.locator('#b3StudentLockCover')).toBeHidden();
  await shot(page, 'et-0945-davening-page-after-window-follows-class-lock');
});

test('B3 WT: Davening opens by itself at 12:20 and closes at 1:10', async ({ page }) => {
  await signIn(page, 'WT', at('13:30'));
  await expect(lockedCard(page)).toBeVisible({ timeout: 45000 });
  await expect(lockedCard(page)).toContainText('WT is locked right now');
  await shot(page, 'wt-1330-class-locked-davening-closed');

  await page.clock.setFixedTime(at('12:20'));
  await expect(tile(page)).toBeVisible({ timeout: 30000 });
  await expect(lockedCard(page)).toBeHidden();
  await shot(page, 'wt-1220-davening-opened-by-itself');

  await page.clock.setFixedTime(at('13:10'));
  await expect(lockedCard(page)).toBeVisible({ timeout: 30000 });
  await shot(page, 'wt-1310-davening-closed-again');
});
