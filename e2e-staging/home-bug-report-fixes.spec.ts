import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Dec 7-8 bug reports, home page: (2) a wrong name/passcode says so plainly, (5) tapping a closed tile says why,
// (1) a class without a usable Rashi tile never asks the server for Rashi grades (that call was the 403s in the reports).
// Runs on the 'Staging browser tests' workflow, which makes and deletes the temporary class (FTT_HOMEFIX_CLASS). Fictional staging boy only.
//   FTT_HOMEFIX_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_HOMEFIX_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HOMEFIX_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_HOMEFIX_CLASS || '');
const SHOTS = process.env.FTT_HOMEFIX_SHOTS || path.join('staging-results', 'home-bug-fixes-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !boy, 'NOT VERIFIED: set FTT_HOMEFIX_PREVIEW, FTT_HOMEFIX_CLASS and the fictional staging credentials');
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test('home: wrong passcode message, closed tile message, no pointless Rashi 403', async ({ browser }) => {
  test.setTimeout(6 * 60 * 1000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const page = await ctx.newPage();
    const rashiCalls: string[] = [];
    const rewardRefusals: string[] = [];
    page.on('request', r => { if (/studentRewardsAutoAward/.test(r.url()) && /rashi-student-status/.test(r.postData() || '')) rashiCalls.push(r.url()); });
    page.on('response', r => { if (/studentRewardsAutoAward/.test(r.url()) && r.status() === 403) rewardRefusals.push(r.url()); });

    // (2) wrong passcode -> plain message
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await page.locator('#studentNameInput').fill(boy!.name);
    await page.locator('#classPinInput').fill('0000-wrong');
    await page.locator('#studentSignInBtn').click();
    await expect(page.locator('#loginMsg')).toHaveText('Name or passcode is wrong. Ask your teacher.', { timeout: 45000 });
    await shot(page, 'wrong-passcode-message');

    // Sign in properly (this temporary class).
    await page.locator('#classPinInput').fill(boy!.passcode);
    await page.locator('#studentSignInBtn').click();
    const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    // (5) a closed tile. The site's per-tool closing only exists for the ET and WT classes (shared, never touched by tests), so the
    // tile is put in the closed state the page itself gives it (class + badge) and the page's own tap handler is what is tested.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    const tile = page.locator('a.game-card[data-game-id="gematria"]');
    await expect(tile).toBeVisible({ timeout: 45000 });
    await tile.evaluate(el => { el.classList.add('activity-closed'); const b = document.createElement('span'); b.className = 'activity-closed-badge'; b.textContent = 'Closed right now'; el.appendChild(b); });
    await shot(page, 'closed-tile-before-tap');
    const before = page.url();
    await tile.click({ force: true });
    const note = tile.locator('.activity-closed-note');
    await expect(note).toHaveText('Your teacher has closed this for now');
    expect(page.url()).toBe(before);                         // still on the home page
    await shot(page, 'closed-tile-message');
    await expect(note).toHaveCount(0, { timeout: 8000 });    // goes away by itself

    // (1) Control: this class HAS a usable Rashi tile, so the home page may ask for Rashi grades (and the server answers it).
    await page.waitForTimeout(6000);
    expect(rashiCalls.length, 'control: a class with a usable Rashi tile still gets its grade check').toBeGreaterThan(0);
    expect(rewardRefusals, 'no refused (403) rewards calls for this class').toEqual([]);
    // Now the Rashi tile is closed for the boy (same state the page gives a class without Rashi): reload this same signed-in tab with the
    // tile forced closed from the first paint; no Rashi call may go out, so no 403.
    rashiCalls.length = 0;
    await page.addInitScript(() => {
      let queued = false;
      const close = () => { queued = false; document.querySelectorAll('a.game-card[data-game-id="rashi-letters"]:not(.activity-closed)').forEach(c => c.classList.add('activity-closed')); };
      new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(close); } })
        .observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('a.game-card[data-game-id="rashi-letters"]')).toHaveClass(/activity-closed/, { timeout: 30000 });
    await page.waitForTimeout(8000);
    expect(rashiCalls, 'no rashi-student-status call while the Rashi tile is closed').toEqual([]);
    await shot(page, 'rashi-closed-no-call');
  } finally {
    await ctx.close();
  }
});
