import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz Center teacher page, ?class=et (fictional staging accounts only):
//  - the staging owner (admin) opens B3 ET straight away, no "sign in" / "no class assigned" message;
//  - a non-B3 teacher (TEST-ALEF) is sent to their own class, never the shared B3 quiz and never "No class is assigned".
// (Teacher view / a B3-assigned teacher need the real owner email or an et/wt teacher record, so that path is covered by
//  tests/weekly-quiz-teacher-b3-signin.test.cjs, which runs the page's own sign-in code.)
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-teacher-b3-signin.spec.ts --workers=1
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-teacher-b3-signin');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !owner || !teacher, 'NOT VERIFIED: set FTT_WQ_PREVIEW and the fictional staging credentials');
test.setTimeout(3 * 60 * 1000);

async function open(account: { email: string; password: string }, url: string): Promise<Page> {
  const page = await (globalThis as any).__browser.newContext({ viewport: { width: 1366, height: 768 } }).then((c: any) => c.newPage()) as Page;
  await signInAdult(page, account, SITE);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}
test('owner opens ?class=et with no sign-in or no-class message', async ({ browser }) => {
  (globalThis as any).__browser = browser;
  const page = await open(owner!, `${SITE}/weekly-quiz/teacher.html?class=et`);
  await expect(page.locator('#lockOverlay')).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  await expect(page.locator('body')).not.toContainText('No class is assigned');
  await page.screenshot({ path: path.join(SHOTS, '01-owner-opens-b3-et.png') });
});
test('a non-B3 teacher opening ?class=et lands on their own class, not an error', async ({ browser }) => {
  (globalThis as any).__browser = browser;
  const page = await open(teacher!, `${SITE}/weekly-quiz/teacher.html?class=et`);
  // This teacher has several classes, so the site asks which one: only their own are listed, never B3 ET/WT.
  const picker = page.getByRole('combobox', { name: 'Choose a class' });
  await expect(picker).toBeVisible({ timeout: 60000 });
  await expect(page.locator('body')).not.toContainText('No class is assigned');
  await expect(picker.locator('option', { hasText: /B3 (ET|WT)/ })).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, '02-non-b3-teacher-is-asked-which-of-their-own-classes.png') });
  await picker.selectOption({ label: 'Test Class Alef' });
  await page.getByRole('button', { name: 'Open this class' }).click();
  await expect(page).toHaveURL(/class=TEST-ALEF/, { timeout: 60000 });
  await expect(page.locator('#lockOverlay')).toBeHidden({ timeout: 60000 });
  await page.screenshot({ path: path.join(SHOTS, '02-non-b3-teacher-lands-on-own-class.png') });
});
