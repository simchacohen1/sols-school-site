import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// OPEN always clears every lock of the class: after LOCK then OPEN the panel says OPEN (not "PARTLY LOCKED"),
// the class record has no locked feature left, and a signed-in student tab that was behind the padlock gets in
// by itself, with no reload. Done twice (LOCK, OPEN, LOCK, OPEN).
// Runs on a staging preview channel with the fictional accounts and the session's OWN temporary class only:
//   node scripts/staging-test-class.mjs create --name open-clears-locks --student test_student_alef --teacher <teacher.alef uid>
//   FTT_OPENLOCKS_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_OPENLOCKS_CLASS=TEST-OPEN-CLEARS-LOCKS
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_OPENLOCKS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OPENLOCKS_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_OPENLOCKS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_OPENLOCKS_SHOTS || path.join('staging-results', 'class-open-clears-all-locks-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_OPENLOCKS_PREVIEW, FTT_OPENLOCKS_CLASS and the fictional staging credentials to run this');
test.setTimeout(5 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, viewport = { width: 1200, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInBoy(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test('LOCK then OPEN leaves nothing locked, and the student gets in without a reload', async ({ browser }) => {
  const teacher = await newPage(browser, { width: 1100, height: 900 });
  const student = await newPage(browser);
  try {
    await signInAdult(teacher, teacherAccount!, SITE);
    await signInBoy(student);
    // The boy is on a tool page the whole time; he is never reloaded.
    await student.goto(SITE + '/daily-checklist/index.html', { waitUntil: 'domcontentloaded' });
    await expect(student.locator('#b3StudentLockCover')).toBeHidden({ timeout: 45000 });
    await shot(student, 'boy-class-open-before-lock');

    await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const openBtn = teacher.locator('[data-cp-big="open"]'), lockBtn = teacher.locator('[data-cp-big="locked"]');
    const status = teacher.locator('.cp-status');
    await expect(openBtn).toBeVisible({ timeout: 60000 });
    const lockedFeatures = () => teacher.evaluate(async cls => {
      const db = (window as any).firebase.database();
      const snap = await db.ref('b3Games/workspaces/b3-2026/classes/' + cls + '/locks/features').once('value');
      return Object.values(snap.val() || {}).filter((f: any) => f && f.locked === true).length;
    }, CLASS);

    for (let round = 1; round <= 2; round++) {
      // LOCK: the panel says LOCKED, features are locked, the boy sees the padlock.
      await lockBtn.click();
      await expect(status).toContainText('is LOCKED', { timeout: 30000 });
      await expect.poll(lockedFeatures, { message: `round ${round}: LOCK locks the features`, timeout: 30000 }).toBeGreaterThan(0);
      await expect(student.locator('#b3StudentLockCover')).toBeVisible({ timeout: 45000 });
      await shot(student, `boy-round-${round}-locked-padlock`);
      await shot(teacher, `teacher-round-${round}-locked`);

      // OPEN: fully open, no feature left locked, no error message, and the boy is let back in (no reload).
      await openBtn.click();
      // Wait until the panel has finished saving (it shows "Saving…" first, then a result), then read the result.
      await expect(teacher.locator('#cpMsg')).toHaveText(/\S/, { timeout: 60000 });
      await expect(teacher.locator('#cpMsg')).not.toHaveText('Saving…', { timeout: 60000 });
      const msg = (await teacher.locator('#cpMsg').textContent()) || '';
      console.log(`round ${round} message after OPEN:`, msg);
      await expect(status, `round ${round}: not PARTLY LOCKED`).not.toContainText('PARTLY LOCKED');
      expect(msg, `round ${round}: no save error`).not.toContain('Could not save');
      expect(await lockedFeatures(), `round ${round}: OPEN clears every feature lock`).toBe(0);
      await expect(student.locator('#b3StudentLockCover'), `round ${round}: the boy is let in without a reload`).toBeHidden({ timeout: 45000 });
      await shot(student, `boy-round-${round}-let-back-in-no-reload`);
      await shot(teacher, `teacher-round-${round}-open`);
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
