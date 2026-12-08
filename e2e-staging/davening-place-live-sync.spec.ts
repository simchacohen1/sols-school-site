import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Davening ET: every boy's "We are up to" place changes live when the teacher changes it, and a boy who lost his connection
// (or left the tab) catches up by himself. Own temporary class, staging preview only.
//   FTT_PLACE_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_PLACE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PLACE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PLACE_SHOTS || path.join('staging-results', 'davening-place-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const students = credentials?.studentAccounts.filter(a => a.classId === 'TEST-ALEF' && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount?.uid || students.length < 2, 'Needs FTT_PLACE_PREVIEW and the fictional staging credentials file.');
test.setTimeout(300000);

const PAGE = '/davening_student_app_et/index.html';
let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'place-sync', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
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

test('the place changes live on every boy, also paused, and a boy who lost his connection catches up alone', async ({ browser }) => {
  const { page: teacher } = await newPage(browser);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('body')).toHaveClass(/role-teacher/, { timeout: 45000 });
  await teacher.locator('#syncClass').selectOption(CLASS);
  await expect(teacher.locator('#syncNote')).toContainText('Sharing with', { timeout: 30000 });
  const names: string[] = await teacher.evaluate(() => (window as any).__daveningPage.tracks.map((t: any) => t.name));

  const { page: boy1 } = await newPage(browser, 900, 700);
  const { page: boy2, ctx: ctx2 } = await newPage(browser, 900, 700);
  await signInStudentToDavening(boy1, students.find(s => s.name === 'Test Student A1')!);
  await signInStudentToDavening(boy2, students.find(s => s.name === 'Test Student A2')!);

  // 1. Teacher moves to a place (paused): both boys show it, no refresh.
  await teacherGoes(teacher, 3);
  for (const b of [boy1, boy2]) await expect(place(b)).toHaveText(names[3], { timeout: 20000 });
  await shot(teacher, 'teacher-at-place-4');
  await shot(boy1, 'boy1-shows-place-4-live');
  await shot(boy2, 'boy2-shows-place-4-live');

  // 2. Again, while still paused: both follow.
  await teacherGoes(teacher, 9);
  for (const b of [boy1, boy2]) await expect(place(b)).toHaveText(names[9], { timeout: 20000 });

  // 3. Boy 2 loses his connection; the teacher moves twice; boy 2 returns and catches up by himself (no refresh).
  await ctx2.setOffline(true);
  await boy2.waitForTimeout(3000);
  await teacherGoes(teacher, 12);
  await teacher.waitForTimeout(1500);
  await teacherGoes(teacher, 16);
  await expect(place(boy1)).toHaveText(names[16], { timeout: 20000 });
  await expect(place(boy2)).toHaveText(names[9]); // still old while offline
  await shot(boy2, 'boy2-offline-still-old-place');
  await ctx2.setOffline(false);
  await expect(place(boy2)).toHaveText(names[16], { timeout: 30000 });
  await shot(boy2, 'boy2-back-online-caught-up');

  // 4. Tab return: the boy's page is hidden while the teacher moves; when it is visible again it re-reads the place.
  await boy2.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
  await teacherGoes(teacher, 20);
  await expect(place(boy1)).toHaveText(names[20], { timeout: 20000 });
  await boy2.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(place(boy2)).toHaveText(names[20], { timeout: 15000 });
  await shot(boy2, 'boy2-tab-return-caught-up');
});
