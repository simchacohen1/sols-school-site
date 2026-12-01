import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';

// Posuk Practice one-recording send (the default way) (feature test on a staging preview channel). Fictional staging accounts only.
// Run: FTT_POSUK_SITE=<channel url> FTT_STAGING_CREDENTIALS_FILE=<file> [FTT_SHOT_DIR=<dir>] \
//      playwright test -c playwright.staging.config.ts posuk-one-recording-send
const SITE = (process.env.FTT_POSUK_SITE || '').replace(/\/$/, '');
const SHOTS = process.env.FTT_SHOT_DIR || '';
const credentials = loadCredentials();
test.skip(!SITE || !credentials, 'NOT VERIFIED: FTT_POSUK_SITE and credentials are required');
test.use({
  permissions: ['microphone'],
  viewport: { width: 1100, height: 900 },
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

// The staging student-sign-in function only allows the main staging origin (CORS), so on a preview channel
// the test relays that one call from Node and adds the CORS headers. The app and function are untouched.
const CLASS_LABEL: Record<string, string> = { 'TEST-ALEF': 'Test Class Alef', 'TEST-BEIS': 'Test Class Beis', 'CUSTOM-PRINCIPAL': 'Principal Test Class' };
async function signInStudent(page: Page, st: { name: string; passcode: string; classId?: string }) {
  const origin = new URL(SITE).origin;
  await page.route('**/funTorahStudentAuth*', async route => {
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...route.request().headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
  // Same relay for the functions the practice page calls (send, status): the staging functions only allow the main staging origin.
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    if (/funTorahStudentAuth/i.test(req.url())) return route.fallback();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(st.name);
  await page.locator('#classPinInput').fill(st.passcode);
  await page.locator('#studentSignInBtn').click();
  // Students in more than one class choose which one to enter: always the Alef test class here.
  try { await page.getByRole('button', { name: CLASS_LABEL['TEST-ALEF'] }).click({ timeout: 15000 }); } catch (_e) { /* single-class student */ }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
async function relayFunctions(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function shot(page: Page, name: string) {
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); }
}

const POSUK = 5;
const student = () => credentials!.studentAccounts.find(s => s.name === 'Test Student A3')!;
const teacher = () => credentials!.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test')!;

test('normal one-recording send: record, send once for 5 points, teacher grades it', async ({ browser }) => {
  const tp = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  await relayFunctions(tp);
  await signInAdult(tp, teacher(), SITE);
  await tp.goto(SITE + '/record_pesukim/teacher.html?class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
  const open = (op: string) => tp.evaluate(async op => { try { await (window as any).B3SiteSettings.manageClassAccessAction('TEST-ALEF', 'submissionOpenChange', { op, rule: 'p:Bereishis_1' }); return true; } catch (_e) { return false; } }, op);
  expect(await open('open')).toBe(true);

  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  await signInStudent(page, student());
  await page.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=' + POSUK, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#combinedRecordBtn')).toBeVisible({ timeout: 60000 });
  // saved whole recordings left behind by older runs come back on their own: throw one away to start clean
  await page.waitForTimeout(3000);
  if (await page.locator('#combinedDeleteBtn').isVisible()) { page.once('dialog', d => d.accept()); await page.locator('#combinedDeleteBtn').click(); }
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(2600);
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  await expect(page.locator('#combinedSubmitBtn')).toHaveText(/Send to my teacher \(costs 5 points\)/);
  await shot(page, 'one-1-recorded-and-saved-ready-to-send');
  page.once('dialog', d => d.accept());
  const sent = page.waitForResponse(r => /studentrewardsautoaward/i.test(r.url()) && r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
  await page.locator('#combinedSubmitBtn').click();
  const body = await (await sent).json();
  expect(body.ok).toBe(true);
  expect(body.pointsCharged).toBe(5);
  expect(body.submission.partAudio).toBeUndefined();
  expect(body.submission.audioStoragePath).toBeTruthy();
  await expect(page.locator('#combinedMsg')).toContainText(/Sent to your teacher/, { timeout: 30000 });
  await shot(page, 'one-2-sent-one-recording-waiting-for-teacher');
  await ctx.close();

  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  const card = tp.locator('.wt-card').filter({ hasText: 'Test Student A3' }).filter({ hasText: 'Posuk ' + POSUK }).first();
  await expect(card).toBeVisible({ timeout: 60000 });
  await card.locator('.wt-grade').click();
  const gc = tp.locator('.gm-open .grade-card').first();
  await expect(gc.locator('.gm-player audio')).toHaveCount(1);
  await expect(gc.locator('.gw-break')).toHaveCount(0);
  await gc.locator('[data-pts="8"]').click();
  await expect(gc.locator('[data-field="msg"]')).toContainText(/Saved 8\/10/, { timeout: 30000 });
  await shot(tp, 'one-3-teacher-graded-8-of-10');
  expect(await open('close')).toBe(true);
});
