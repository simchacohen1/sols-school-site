import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Davening WT (live bug 2026-12-09): the teacher page starts sharing at once on opening, without waiting for the class list; every boy's "We are up to" place changes live when the teacher changes it, and a boy who lost his connection
// (or left the tab) catches up by himself. Own temporary class, staging preview only.
//   FTT_FASTSHARE_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_FASTSHARE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_FASTSHARE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_FASTSHARE_SHOTS || path.join('staging-results', 'davening-fastshare-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const CLASS = String(process.env.FTT_FASTSHARE_CLASS || '');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const students = credentials?.studentAccounts.filter(a => a.classId === 'TEST-ALEF' && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount?.uid || students.length < 2 || !CLASS, 'NOT VERIFIED: needs FTT_FASTSHARE_CLASS and FTT_FASTSHARE_PREVIEW and the fictional staging credentials file.');
test.setTimeout(300000);

const PAGE = '/davening_student_app_wt/index.html';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
});

async function newPage(browser: Browser, width = 1100, height = 800) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  return { page: await ctx.newPage(), ctx };
}
async function signInStudentToDavening(page: Page, account: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(account.name);
  await page.locator('#classPinInput').fill(account.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toHaveClass(/role-student/, { timeout: 45000 });
}
const place = (page: Page) => page.locator('#title');
const teacherGoes = (teacher: Page, i: number) => teacher.evaluate(i => (window as any).__daveningPage.load(i, false), i);

test('teacher page shares the moment it opens, a boy follows, and the class list still fills in', async ({ browser }) => {
  const { page: teacher } = await newPage(browser);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('body')).toHaveClass(/role-teacher/, { timeout: 45000 });
  // No class picked by hand: it must already be sharing with its starting class.
  await expect(teacher.locator('#syncNote')).toContainText('Sharing with', { timeout: 15000 });
  await shot(teacher, 'teacher-sharing-on-open');
  // The class list fills in afterwards and offers our temporary class.
  await expect(teacher.locator('#syncClass option[value="' + CLASS + '"]')).toHaveCount(1, { timeout: 60000 });
  await teacher.locator('#syncClass').selectOption(CLASS);
  await expect(teacher.locator('#syncNote')).toContainText('Sharing with', { timeout: 30000 });
  const names: string[] = await teacher.evaluate(() => (window as any).__daveningPage.tracks.map((t: any) => t.name));
  const { page: boy1 } = await newPage(browser, 900, 700);
  await signInStudentToDavening(boy1, students.find(s => s.name === 'Test Student A1')!);
  await teacherGoes(teacher, 5);
  await expect(place(boy1)).toHaveText(names[5], { timeout: 20000 });
  await shot(boy1, 'boy-shows-teachers-place');
  await expect(boy1.locator('#liveStatus')).not.toHaveText(/Connecting to your teacher/);
  await shot(teacher, 'teacher-final');
});
