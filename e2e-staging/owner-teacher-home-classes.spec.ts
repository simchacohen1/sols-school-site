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
  let ownerUid = '';
  try {
    await signInAdult(page, owner!, SITE);
    await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    // The class has to be one the owner teaches: the owner's own teacher record + the class teacher list (what "assign the class to my own email" writes).
    ownerUid = await page.evaluate(async cls => {
      const w = window as any, uid = w.firebase.auth().currentUser.uid, db = w.firebase.database(), ws = 'b3-2026';
      await db.ref(`b3Games/workspaces/${ws}/teachers/${uid}/classIds/${cls}`).set(true);
      await db.ref(`b3Games/workspaces/${ws}/classes/${cls}/teacherIds/${uid}`).set(true);
      return uid;
    }, CLASS);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#homeClassPick option, .th-sec, #thHomeInner .th-empty', { state: 'attached', timeout: 45000 });
    await expect(page.locator('body')).not.toContainText('no classes of your own');
    await expect(page.locator('#homeClassPick option')).not.toHaveCount(0);
    await expect(page.locator('#homeClassPick')).toContainText(CLASS.slice(5), { ignoreCase: true });
    await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: path.join(SHOTS, '1-owner-teacher-home-my-class.png') });
  } finally {
    if (ownerUid) await page.evaluate(async ({ cls, uid }) => {
      const db = (window as any).firebase.database(), ws = 'b3-2026';
      await db.ref(`b3Games/workspaces/${ws}/teachers/${uid}/classIds/${cls}`).remove().catch(() => undefined);
      await db.ref(`b3Games/workspaces/${ws}/classes/${cls}/teacherIds/${uid}`).remove().catch(() => undefined);
    }, { cls: CLASS, uid: ownerUid }).catch(() => undefined);
    await ctx.close();
  }
});
