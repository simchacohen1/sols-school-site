import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';

// Posuk Practice "Split into parts" (feature test on a staging preview channel). Fictional staging accounts only.
// Run: FTT_POSUK_SITE=<channel url> FTT_STAGING_CREDENTIALS_FILE=<file> [FTT_SHOT_DIR=<dir>] \
//      playwright test -c playwright.staging.config.ts posuk-split-parts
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

const LONG = 11;     // Bereishis 1:11, about 18 words: splits into 3 parts
const SHORTER = 4;   // Bereishis 1:4, about 13 words: splits into 2 parts
// Two fresh fictional boys of the Alef test class: A2 does the whole split flow, A3 only looks at the default view.
const student = (name = 'Test Student A2') => credentials!.studentAccounts.find(s => s.name === name)!;
const teacher = () => credentials!.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test')!;
const openPosuk = (page: Page, n: number) => page.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=' + n, { waitUntil: 'domcontentloaded' });

async function recordPart(page: Page, i: number) {
  const row = page.locator('.split-row[data-part="' + i + '"]');
  await row.locator('.seal-btn').click();
  await expect(row.locator('.seal-btn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(2600);
  await row.locator('.seal-btn').click();
  await expect(row.locator('audio')).toBeVisible({ timeout: 20000 });
  await expect(row.locator('.status-tag')).toContainText(/and saved/, { timeout: 40000 });
}

test.describe.serial('posuk practice: split into parts', () => {
  let teacherPage: Page;

  test('teacher opens Bereishis perek 1 for sending to the class', async ({ browser }) => {
    teacherPage = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
    await relayFunctions(teacherPage);
    await signInAdult(teacherPage, teacher(), SITE);
    await teacherPage.goto(SITE + '/record_pesukim/teacher.html?class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
    await expect(teacherPage.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
    const result = await teacherPage.evaluate(async () => {
      try {
        const api = (window as any).B3SiteSettings;
        await api.manageClassAccessAction('TEST-ALEF', 'submissionOpenChange', { op: 'open', rule: 'p:Bereishis_1' });
        return { ok: true };
      } catch (e: any) { return { ok: false, error: String(e?.message || e) }; }
    });
    expect(result).toEqual({ ok: true });
    // Every tool starts closed for a class: open Posuk Practice with the teacher's own switch (it closes by itself at the end of the day).
    const panel = await teacherPage.context().newPage();
    await panel.goto(SITE + '/multiplayer/index.html?classId=TEST-ALEF&class=TEST-ALEF&view=panel', { waitUntil: 'domcontentloaded' });
    const sw = panel.locator('[data-switch="posuk-practice-scroll"]');
    await expect(sw).toBeVisible({ timeout: 60000 });
    await panel.waitForTimeout(2000);
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
    await shot(panel, '00-teacher-opened-posuk-practice');
    await panel.close();
  });

  test('normal one-recording way is still the default, with a Split button', async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
    await signInStudent(page, student('Test Student A3'));
    await openPosuk(page, SHORTER);
    await expect(page.locator('#combinedRecordBtn')).toBeVisible({ timeout: 60000 });
    await expect(page.locator('#splitToggleRow')).toBeVisible();
    await expect(page.locator('#splitPanel')).toBeHidden();
    await shot(page, '01-default-one-recording-with-split-button');
    // splitting then going back to one piece works and loses nothing
    await page.locator('#splitOnBtn').click();
    await expect(page.locator('.split-row')).toHaveCount(2);
    await expect(page.locator('#combinedRecordStage')).toBeHidden();
    await page.locator('#splitOffBtn').click();
    await expect(page.locator('#combinedRecordBtn')).toBeVisible();
    await expect(page.locator('#splitPanel')).toBeHidden();
    await page.context().close();
  });

  test('student records 3 parts, redoes one, leaves and returns, then sends all with one fee', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const page = await ctx.newPage();
    await signInStudent(page, student());
    await openPosuk(page, LONG);
    await expect(page.locator('#splitOnBtn').or(page.locator('#splitOffBtn')).first()).toBeVisible({ timeout: 60000 });
    // saved parts left behind by an earlier run come back on their own: throw them away to start clean
    await page.waitForTimeout(3000);
    if (await page.locator('#splitOffBtn').isVisible()) {
      page.once('dialog', d => d.accept());
      await page.locator('#splitOffBtn').click();
    }
    await expect(page.locator('#splitOnBtn')).toBeVisible();
    await page.locator('#splitOnBtn').click();
    const parts = await page.locator('.split-row').count();
    expect(parts).toBeGreaterThanOrEqual(2); expect(parts).toBeLessThanOrEqual(4);
    expect(parts).toBe(3);
    await shot(page, '02-split-into-3-parts-each-with-own-record-button');
    await expect(page.locator('#combinedSubmitBtn')).toBeHidden();

    await recordPart(page, 0);
    await shot(page, '03-part-1-recorded-and-saved');
    // redo part 1
    page.once('dialog', d => d.accept());
    await page.locator('.split-row[data-part="0"] .ghost-delete').click();
    await expect(page.locator('.split-row[data-part="0"] audio')).toBeHidden();
    await recordPart(page, 0);
    await recordPart(page, 1);
    await expect(page.locator('#combinedSubmitBtn')).toBeHidden();      // one part still missing
    await expect(page.locator('#combinedUnsentBox')).toContainText(/NOT SENT YET/);
    await shot(page, '04-two-of-three-parts-recorded-not-sent');

    // leave and come back: the saved parts return, still unsent
    await openPosuk(page, SHORTER);
    await openPosuk(page, LONG);
    await expect(page.locator('.split-row')).toHaveCount(3, { timeout: 60000 });
    await expect(page.locator('.split-row[data-part="0"] audio')).toBeVisible({ timeout: 40000 });
    await expect(page.locator('.split-row[data-part="1"] audio')).toBeVisible();
    await expect(page.locator('.split-row[data-part="2"] audio')).toBeHidden();
    await expect(page.locator('#combinedMsg')).toContainText(/saved parts/);
    await shot(page, '05-after-leaving-and-returning-saved-parts-are-back');

    await recordPart(page, 2);
    await expect(page.locator('#combinedSubmitBtn')).toBeVisible();
    await expect(page.locator('#combinedSubmitBtn')).toContainText(/Send all 3 parts/);
    await shot(page, '06-all-parts-recorded-one-send-button');

    page.once('dialog', d => d.accept());
    const sent = page.waitForResponse(r => /studentRewardsAutoAward|studentrewardsautoaward/i.test(r.url()) && r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
    await page.locator('#combinedSubmitBtn').click();
    const body = await (await sent).json();
    expect(body.ok).toBe(true);
    expect(body.pointsCharged).toBe(0);                                  // sending is free
    expect(body.submission.partAudio.map((p: any) => p.part)).toEqual([1, 2, 3]);
    await expect(page.locator('#combinedMsg')).toContainText(/All 3 parts sent/, { timeout: 30000 });
    await expect(page.locator('#combinedStateBox')).toContainText(/sent this to your teacher/i, { timeout: 30000 });
    await shot(page, '07-sent-one-fee-waiting-for-teacher');
    await ctx.close();
  });

  test('teacher hears the parts in order like one recording and grades with tap-the-words', async () => {
    await teacherPage.goto(SITE + '/record_pesukim/teacher.html?class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
    await teacherPage.locator('#gradeTabBtn').click();
    const card = teacherPage.locator('.wt-card').filter({ hasText: 'Test Student A2' }).filter({ hasText: 'Posuk ' + LONG }).first();
    await expect(card).toBeVisible({ timeout: 60000 });
    await card.locator('.wt-grade').click();
    const open = teacherPage.locator('.gm-open .grade-card').first();
    await expect(open).toBeVisible();
    await expect(open.locator('.gm-player[data-parts="3"] audio')).toHaveCount(3);
    await expect(open.locator('.gw-break')).toHaveText(['Part 1', 'Part 2', 'Part 3']);
    await expect(open).toContainText(/Sent in 3 parts/);
    await expect(open.locator('[data-partlabel]')).toHaveText('Part 1 of 3');
    await shot(teacherPage, '08-teacher-grading-screen-3-parts-one-player');
    // all three parts load (the sound links arrive a moment after the card)
    await expect.poll(() => open.locator('audio').evaluateAll(a => a.every((x: any) => x.readyState >= 1)), { timeout: 60000 }).toBe(true);
    // play from the start: it moves through part 2 to part 3 by itself
    await teacherPage.evaluate(() => { document.querySelectorAll('.gm-open audio').forEach((a: any) => { a.muted = true; }); });
    await open.locator('[data-play]').click();
    await expect(open.locator('[data-partlabel]')).toHaveText('Part 2 of 3', { timeout: 30000 });
    await shot(teacherPage, '09-teacher-playback-moved-on-to-part-2-by-itself');
    await expect(open.locator('[data-partlabel]')).toHaveText('Part 3 of 3', { timeout: 30000 });
    // jump with the scrubber back into part 1
    await open.locator('[data-scrub]').evaluate((el: any) => { el.value = '50'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect(open.locator('[data-partlabel]')).toHaveText('Part 1 of 3');
    // tap-the-words grading is the same as for one recording
    await open.locator('.gw-word[data-w="1"]').click();
    await open.locator('.gw-t[data-t="4"]').click();
    await expect(open.locator('[data-field="marksMsg"]')).toContainText(/Word marks saved/, { timeout: 30000 });
    await open.locator('[data-pts="7"]').click();
    await expect(open.locator('[data-field="msg"]')).toContainText(/Saved 7\/10/, { timeout: 30000 });
    await shot(teacherPage, '10-teacher-marked-words-and-graded-7-of-10');
  });

  test('student sees the grade; the posuk is free to try again; teacher closes perek 1 again', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const page = await ctx.newPage();
    await signInStudent(page, student());
    await openPosuk(page, LONG);
    await expect(page.locator('#combinedStateBox')).toContainText(/7\/10/, { timeout: 60000 });
    await expect(page.locator('.combined-history-row').first()).toContainText(/7\/10/);
    await expect(page.locator('.combined-history-row [data-listen]').first()).toBeVisible();
    await shot(page, '11-student-sees-7-of-10-and-can-try-again');
    await ctx.close();
    const closed = await teacherPage.evaluate(async () => {
      try { await (window as any).B3SiteSettings.manageClassAccessAction('TEST-ALEF', 'submissionOpenChange', { op: 'close', rule: 'p:Bereishis_1' }); return true; }
      catch (_e) { return false; }
    });
    expect(closed).toBe(true);
  });
});
