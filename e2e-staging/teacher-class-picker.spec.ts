import { test, expect } from '@playwright/test';
import { loadCredentials, signInAdult, watchPage } from './staging-common';

// A teacher who opens a tool with no class chosen gets a class picker (their own classes) instead of a dead end,
// and continues into the tool after picking. Needs: FTT_PICKER_SITE (this branch's staging preview),
// FTT_PICKER_CLASS (own temp class from scripts/staging-test-class.mjs, attached to the teacher),
// FTT_STAGING_CREDENTIALS_FILE. Staging only.
const site = (process.env.FTT_PICKER_SITE || '').replace(/\/$/, '');
const tempClass = process.env.FTT_PICKER_CLASS || '';
const tempName = process.env.FTT_PICKER_CLASS_NAME || '';
const shotDir = process.env.FTT_PICKER_SHOTS || 'staging-results/picker';
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');

test.skip(!site || !tempClass || !tempName || !teacher, 'NOT VERIFIED: preview site, temp class or teacher credentials missing');
test.beforeAll(() => {
  if (!/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(site)) throw new Error('FTT_PICKER_SITE must be a fun-torah-tools-staging site');
});

for (const tool of [
  { name: 'arcade', path: '/multiplayer/index.html', content: '.category-group' },
  { name: 'halacha', path: '/halacha/index.html', content: 'body' },
]) {
  test(`teacher with no class picks one and continues into ${tool.name}`, async ({ page }) => {
    await watchPage(page);
    await signInAdult(page, teacher!, site);
    await page.goto(site + tool.path, { waitUntil: 'domcontentloaded' });
    const overlay = page.locator('#b3-gate-overlay');
    await expect(overlay.locator('#b3GateTitle')).toHaveText('Choose your class', { timeout: 45000 });
    await expect(overlay).not.toContainText('Open this tool from your Teacher Center.');
    const buttons = overlay.locator('button');
    await expect(overlay.getByRole('button', { name: tempName, exact: true })).toHaveCount(1);
    // Real class name shown, not the code, and no raw TEST- code left on the buttons that have a name.
    await expect(buttons.filter({ hasText: tempClass.replace(/[-_]/g, ' ') })).toHaveCount(0);
    await page.screenshot({ path: `${shotDir}/${tool.name}-1-class-picker.png` });
    await overlay.getByRole('button', { name: tempName, exact: true }).click();
    await expect(page).toHaveURL(new RegExp('class=' + tempClass));
    await expect(page.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 45000 });
    await expect(page.locator(tool.content).first()).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${shotDir}/${tool.name}-2-after-picking-class.png` });
  });
}
