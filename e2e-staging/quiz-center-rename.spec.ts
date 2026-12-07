import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// "Weekly Quiz" is now "Quiz Center" for teachers and boys; the weekly-quiz/ addresses are unchanged (old links open).
// Run on a staging PREVIEW with your OWN temporary class (see scripts/staging-test-class.mjs):
//   FTT_QC_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_QC_CLASS=TEST-<SLUG> FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/quiz-center-rename.spec.ts --workers=1
const SITE = String(process.env.FTT_QC_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_QC_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_QC_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_QC_CLASS must be your own temporary TEST-… class.');
const SHOTS = process.env.FTT_QC_SHOTS || path.join('staging-results', 'quiz-center-rename');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const student = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || !student || !teacherAccount, 'NOT VERIFIED: set FTT_QC_PREVIEW, FTT_QC_CLASS and the fictional staging credentials');
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('teacher: the OLD teacher link opens and says Quiz Center', async ({ page }) => {
  await signInAdult(page, teacherAccount!, SITE);
  await page.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await expect(page).toHaveTitle(/Quiz Center Teacher/);
  await expect(page.locator('h1').first()).toHaveText('Quiz Center');
  expect(await page.locator('body').innerText()).not.toMatch(/Weekly Quiz/);
  await shot(page, '01-teacher-old-link-quiz-center');
});

test('boy: signs in, the tile and the OLD student link say Quiz Center', async ({ page }) => {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student!.name);
  await page.locator('#classPinInput').fill(student!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: new RegExp('Temp Test ' + CLASS.slice(5), 'i') });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await shot(page, '02-boy-home');
  await page.goto(`${SITE}/weekly-quiz/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/Quiz Center/);
  await expect(page.locator('h1').first()).toHaveText('Quiz Center');
  expect(await page.locator('body').innerText()).not.toMatch(/Weekly Quiz/);
  await shot(page, '03-boy-old-link-quiz-center');
});
