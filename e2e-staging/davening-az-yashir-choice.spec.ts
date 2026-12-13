import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Davening ET and WT: the full Az Yashir (3:42) sits right after the usual Az Yashir as a second choice.
// Teacher picks either one; his boys follow whichever he picked; Next goes on to Yishtabach (never both Az Yashirs).
// Own temporary class, staging preview only, fictional accounts only.
//   FTT_AZ_PREVIEW = the preview address. On GitHub run with students=5 (fresh boys, FTT_AZ_BOYS), so no other
//   session's live lesson can pull the boys into its class.
const SITE = String(process.env.FTT_AZ_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_AZ_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_AZ_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_AZ_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_AZ_CLASS || '');
const SHOTS = process.env.FTT_AZ_SHOTS || path.join('staging-results', 'davening-az-yashir-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string } | undefined);
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacherAccount || boys.length < 2, 'NOT VERIFIED: run on GitHub with students=5 (fresh boys) and the staging preview address.');
test.setTimeout(300000);

const USUAL = 'אז ישיר';
const FULL = 'אז ישיר (מלא)';
const VAYOSHA = 'ויושע';
const YISHTABACH = 'ישתבח';
let n = 0;
const shot = async (page: Page, name: string, el?: string) => {
  n += 1;
  const file = path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png');
  if (el) await page.locator(el).screenshot({ path: file }); else await page.screenshot({ path: file });
};
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, width = 1366, height = 768) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInBoy(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: FRESH!.className });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.goto(SITE + '/davening_student_app_et/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toHaveClass(/role-student/, { timeout: 45000 });
}
async function signInTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
}
async function openAsTeacher(page: Page, url: string) {
  await page.goto(SITE + url, { waitUntil: 'domcontentloaded' });
  // The tool may first ask which class to open it for: pick this run's temporary class.
  const pick = page.getByRole('button', { name: FRESH!.className, exact: true });
  await pick.or(page.locator('body.role-teacher')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('body')).toHaveClass(/role-teacher/, { timeout: 45000 });
}
const trackBtn = (page: Page, name: string) => page.locator('#grid .track-btn', { hasText: new RegExp('^' + name.replace(/[()]/g, '\\$&') + '$') });

test('teacher picks either Az Yashir; boys follow; Next goes on to Yishtabach', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInTeacher(teacher);
  await openAsTeacher(teacher, '/davening_student_app_et/index.html');
  await teacher.locator('#syncClass').selectOption(CLASS);
  await expect(teacher.locator('#syncNote')).toContainText('Sharing with', { timeout: 30000 });
  await teacher.locator('#autoNext').uncheck(); // pick places without starting the sound
  await teacher.locator('#selectAllBtn').click();

  // The two Az Yashirs sit side by side in the list, the usual one first.
  const names: string[] = await teacher.evaluate(() => (window as any).__daveningPage.tracks.map((t: any) => t.name));
  const iUsual = names.indexOf(USUAL);
  expect(iUsual).toBeGreaterThan(0);
  expect(names[iUsual - 1]).toBe(VAYOSHA);
  expect(names[iUsual + 1]).toBe(FULL);
  expect(names[iUsual + 2]).toBe(YISHTABACH);
  await expect(trackBtn(teacher, USUAL)).toHaveCount(1);
  await expect(trackBtn(teacher, FULL)).toHaveCount(1);
  await trackBtn(teacher, FULL).scrollIntoViewIfNeeded();
  await shot(teacher, 'teacher-list-both-az-yashir-side-by-side', '.list');

  // A fresh class starts with everything closed: the teacher opens it from the 'What can the boys use?' panel, as before davening.
  const access = await teacher.context().newPage();
  await access.goto(SITE + '/multiplayer/index.html?classId=' + CLASS + '&class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await access.locator('#whatBoysBtn').click({ timeout: 45000 });
  const openAll = access.locator('[id^="chooserOpenGroup-"]');
  await expect(openAll.first()).toBeVisible({ timeout: 30000 });
  for (let k = 0; k < await openAll.count(); k++) await openAll.nth(k).click();
  await access.locator('#chooserCloseBtn').click();
  await expect(access.locator('#gameLockStatus')).toContainText('open', { timeout: 30000 });
  await access.close();

  const boy1 = await newPage(browser, 1100, 760);
  const boy2 = await newPage(browser, 1100, 760);
  await signInBoy(boy1, boys[0]);
  await signInBoy(boy2, boys[1]);

  // Teacher picks the full one: it loads (3:42), both boys show it.
  await trackBtn(teacher, FULL).click();
  await expect(teacher.locator('#title')).toHaveText(FULL);
  await expect(teacher.locator('#pageNumber')).toHaveText('עמוד 39');
  await expect(teacher.locator('#duration')).toHaveText('3:42', { timeout: 30000 });
  for (const b of [boy1, boy2]) { await expect(b.locator('#title')).toHaveText(FULL, { timeout: 20000 }); await expect(b.locator('#title')).toBeVisible(); await expect(b.getByText('Closed right now')).toHaveCount(0); }
  await teacher.evaluate(() => window.scrollTo(0, 0));
  await shot(teacher, 'teacher-picked-full-az-yashir-3-42');
  await shot(boy1, 'boy1-follows-full-az-yashir');

  // Next from the full one goes to Yishtabach.
  await teacher.locator('#nextBtn').click();
  await expect(teacher.locator('#title')).toHaveText(YISHTABACH);
  for (const b of [boy1, boy2]) await expect(b.locator('#title')).toHaveText(YISHTABACH, { timeout: 20000 });

  // Previous from Yishtabach goes back to the usual one (unchanged recording), and Next from it skips the full one.
  await teacher.locator('#prevBtn').click();
  await expect(teacher.locator('#title')).toHaveText(USUAL);
  await expect(teacher.locator('#duration')).toHaveText('0:53', { timeout: 30000 });
  for (const b of [boy1, boy2]) { await expect(b.locator('#title')).toHaveText(USUAL, { timeout: 20000 }); await expect(b.locator('#title')).toBeVisible(); await expect(b.getByText('Having trouble checking access')).toHaveCount(0); }
  await shot(boy2, 'boy2-follows-usual-az-yashir');
  await teacher.locator('#nextBtn').click();
  await expect(teacher.locator('#title')).toHaveText(YISHTABACH);
  await teacher.locator('#prevBtn').click();
  await teacher.locator('#prevBtn').click();
  await expect(teacher.locator('#title')).toHaveText(VAYOSHA);

  // The full recording really plays.
  await trackBtn(teacher, FULL).click();
  await teacher.locator('#playBtn').click();
  await teacher.waitForFunction(() => { const a = (window as any).__daveningPage.audio; return !a.paused && a.currentTime > 1; }, null, { timeout: 30000 });
  await teacher.locator('#playBtn').click();

  // Davening WT has the same track list (checked by tests/davening-az-yashir-choice.test.cjs). Opening a second gated page
  // in the same teacher session shows the staging "Please sign in again" gate, so it is not opened here.
});
