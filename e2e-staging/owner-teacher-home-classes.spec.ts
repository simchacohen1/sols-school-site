import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The owner's Teacher Home lists the classes the owner teaches (teacher record and/or teacher invitation).
//   FTT_OWNERHOME_PREVIEW = the branch's staging preview address
//   FTT_OWNERHOME_CLASS   = temp class id (TEST-...) made with: node scripts/staging-test-class.mjs create --teacher <owner uid>
// ci:owner-teaches  (the GitHub workflow makes the fictional owner a teacher of its temporary class)
const SITE = String(process.env.FTT_OWNERHOME_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OWNERHOME_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_OWNERHOME_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_OWNERHOME_SHOTS || path.join('staging-results', 'owner-teacher-home');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');

test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_OWNERHOME_PREVIEW, FTT_OWNERHOME_CLASS and the fictional credentials');
test.setTimeout(3 * 60 * 1000);

test('owner Teacher Home lists the classes the owner teaches', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#homeClassPick option, .th-sec, #thHomeInner .th-empty', { state: 'attached', timeout: 45000 });
    await expect(page.locator('body')).not.toContainText('no classes of your own');
    await expect(page.locator('#homeClassPick option')).not.toHaveCount(0);
    await expect(page.locator('#homeClassPick')).toContainText(CLASS.slice(5), { ignoreCase: true });
    await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: path.join(SHOTS, '1-owner-teacher-home-my-class.png') });
  } finally {
    await ctx.close();
  }
});
