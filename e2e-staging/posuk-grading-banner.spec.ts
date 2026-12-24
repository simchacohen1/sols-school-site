import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult, takeBackWaitingRecordings } from './staging-common';

// Pasuk Practice grading, two changes (feature test on a staging preview channel, fictional accounts, own temporary class):
//  1) teacher: Redo toggles; with Redo on a "Send redo (no mark)" button appears; pressing it saves the redo with no mark and
//     jumps to the next recording; R + a number still gives a redo WITH a mark; a plain number still marks and moves on.
//  2) boy: home page banner "Your grades are in!" -> Pasuk Practice shows what was graded since he last looked (redos first,
//     mark or "Redo", the note, Try again) -> once seen the banner is gone.
//   FTT_GRADING_SITE=<preview url> FTT_STAGING_CREDENTIALS_FILE=<file> [FTT_SHOT_DIR=<dir>] \
//     playwright test -c playwright.staging.config.ts posuk-grading-banner --workers=1
const SITE = (process.env.FTT_GRADING_SITE || '').replace(/\/$/, '');
const SHOTS = process.env.FTT_SHOT_DIR || path.join('staging-results', 'grading-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccount = credentials?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !studentAccount, 'NOT VERIFIED: FTT_GRADING_SITE and the staging credentials file are required');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_GRADING_SITE must be a fun-torah-tools-staging address.');
test.use({
  permissions: ['microphone'],
  viewport: { width: 1100, height: 900 },
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});
test.describe.configure({ mode: 'serial' });

const log = (m: string) => console.log(new Date().toISOString().slice(11, 19), m);
let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'grading', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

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
async function signInStudent(page: Page) {
  await relayFunctions(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  try { await page.getByRole('button', { name: new RegExp(CLASS.replace(/^TEST-/, ''), 'i') }).click({ timeout: 15000 }); } catch (_e) { /* single class */ }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  log('boy signed in; class label = ' + (await page.locator('#studentClassLabel').innerText().catch(() => '?')) + '; pick buttons = ' + (await page.locator('#classPick button').allInnerTexts().catch(() => [])).join(' / '));
}
async function shot(page: Page, name: string) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); }
async function recordAndSend(page: Page, posuk: number) {
  log('boy: posuk ' + posuk + ' open');
  await page.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=' + posuk, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const del = page.getByRole('button', { name: /Delete/ });
  if (await del.count()) {   // a recording of his still waiting from an earlier run
    page.once('dialog', d => d.accept());
    const gone = page.waitForResponse(r => /posuk-student-delete/.test(r.request().postData() || ''), { timeout: 30000 }).catch(() => null);
    await del.first().click(); await gone; await page.waitForTimeout(4000);
  }
  // Already waiting for the teacher (left by an earlier run of this test): nothing to send, the teacher will grade that one.
  if (/sent this to your teacher/.test(await page.locator('#combinedStateBox').innerText().catch(() => ''))) { log('boy: posuk ' + posuk + ' already waiting, not sending again'); return; }
  await expect(page.locator('#combinedRecordBtn')).toBeEnabled({ timeout: 60000 });
  log('boy: record button ready; visible=' + await page.locator('#combinedRecordBtn').isVisible() + ' url=' + page.url() + ' open=' + (await page.locator('#combinedOpenBox').innerText().catch(() => '?')).slice(0, 120) + ' fetchMsg=' + (await page.locator('#fetchMsg').innerText().catch(() => '?')) + ' | ' + (await page.locator('#combinedStateBox').innerText().catch(() => '?')).slice(0, 160));
  await page.locator('#combinedRecordBtn').click({ timeout: 30000 });
  await expect(page.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(2600);
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  page.once('dialog', d => d.accept());
  const sent = page.waitForResponse(r => /studentrewardsautoaward|run\.app/i.test(r.url()) && r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
  await page.locator('#combinedSubmitBtn').click();
  expect((await (await sent).json()).ok).toBe(true);
  log('boy: posuk ' + posuk + ' sent');
}

const POSUKIM = [15, 16, 19];   // 15: redo with NO mark (+ note) · 16: redo WITH a mark (7) · 19: a plain mark (9)
const NOTE = 'Slower please';

test('teacher: Send redo (no mark), redo with a mark, plain mark; boy: banner, new-grades list, Try again, banner gone', async ({ browser }) => {
  test.setTimeout(420000);
  const tctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const tp = await tctx.newPage();
  tp.on('pageerror', e => console.log('TEACHER PAGEERROR', e.message));
  await relayFunctions(tp);
  await signInAdult(tp, teacherAccount!, SITE);
  await tp.goto(SITE + '/record_pesukim/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
  const opened = await tp.evaluate(async cls => { try { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'open', rule: 'p:Bereishis_1' }); return true; } catch (_e) { return false; } }, CLASS);
  expect(opened).toBe(true);
  // The class practice window (a new class has none, which means "closed" for him): Bereishis perek 1.
  const windowSet = await tp.evaluate(async cls => { try { await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').set({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 31 }); return true; } catch (e) { return String(e); } }, CLASS);
  expect(windowSet).toBe(true);

  // ---- the boy sends three posukim, then waits on the home page
  const sctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const sp = await sctx.newPage();
  sp.on('pageerror', e => console.log('BOY PAGEERROR', e.message));
  sp.on('response', async r => { if (r.status() >= 400 && /cloudfunctions|run\.app/.test(r.url())) log('BOY HTTP ' + r.status() + ' ' + r.url().slice(0, 90) + ' req=' + (r.request().postData() || '').slice(0, 80) + ' body=' + (await r.text().catch(() => '')).slice(0, 150)); });
  sp.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('BOY CONSOLE', m.type(), m.text().slice(0, 250)); });
  await signInStudent(sp);
  await takeBackWaitingRecordings(sp);
  for (const n of POSUKIM) await recordAndSend(sp, n);

  // ---- teacher: Start marking (only this boy)
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  await expect(tp.locator('.wt-card').filter({ hasText: 'Posuk 19' }).first()).toBeVisible({ timeout: 60000 });
  await tp.addScriptTag({ content: 'window.__gv = gradeView; window.__rr = gradeRerender;' });
  await tp.evaluate(async () => { (window as any).__gv.sid = 'test_student_alef'; await (window as any).__rr(); });
  await tp.waitForTimeout(4000);
  await tp.locator('#gradeBoyStart').click()   // one boy is picked: his own list and button;
  const card = tp.locator('#gradeCard_mark');
  await expect(card).toBeVisible({ timeout: 30000 });
  const noMark = card.locator('[data-redonomark]');
  // The boy may have an older recording waiting from an earlier run: skip anything that is not one of the three just sent.
  const goTo = async (n: number) => {
    for (let i = 0; i < 10; i++) {
      if (new RegExp('Posuk ' + n + '\\b').test(await card.innerText({ timeout: 5000 }))) return;
      await tp.locator('[data-mskip]').click(); await tp.waitForTimeout(800);
    }
  };
  await goTo(15);

  // 1st recording (Posuk 15): the button is hidden until Redo is on; pressing Redo alone does not send anything
  await expect(card).toContainText('Posuk 15');
  await expect(noMark).toBeHidden();
  await shot(tp, 'grading-1-teacher-redo-off-no-extra-button');
  await tp.keyboard.press('r');   // the R key still toggles Redo
  await expect(card.locator('[data-redo]')).toHaveClass(/on/);
  await expect(noMark).toBeVisible();
  await expect(noMark).toHaveText('Send redo (no mark)');
  await card.locator('[data-field="redoNote"]').fill(NOTE);
  await tp.waitForTimeout(2500);   // Redo alone must NOT save or move on
  await expect(card).toContainText('Posuk 15');
  await shot(tp, 'grading-2-teacher-redo-on-send-redo-no-mark-button-and-note');
  await noMark.click();
  await expect(tp.locator('#gradeMarkingLast')).toContainText(/Saved .*Posuk 15.* redo \(no mark\)/, { timeout: 40000 });
  await shot(tp, 'grading-3-teacher-moved-to-next-after-redo-no-mark');

  // 2nd recording (Posuk 16): R then 7 = redo WITH the mark, moves on as normal
  await goTo(16);
  await tp.keyboard.press('r');
  await expect(noMark).toBeVisible();
  await tp.keyboard.press('7');
  await expect(tp.locator('#gradeMarkingLast')).toContainText(/Saved .*Posuk 16.* 7\/10/, { timeout: 40000 });

  // 3rd recording (Posuk 19): a plain mark, exactly as before
  await goTo(19);
  await expect(noMark).toBeHidden();
  await tp.keyboard.press('9');
  await expect(tp.locator('#gradeMarkingLast')).toContainText(/Saved .*Posuk 19.* 9\/10/, { timeout: 40000 });
  await tp.locator('[data-mback]').first().click();
  const chip = (n: number) => tp.locator('#gradeBoyList .gb-row').filter({ hasText: 'Posuk ' + n }).first().locator('.gm-chip');
  await expect(chip(15)).toContainText('Redo requested · no mark', { timeout: 30000 });
  await expect(chip(16)).toContainText('Redo requested · 7/10');
  await expect(chip(19)).toHaveText('9/10');
  await shot(tp, 'grading-4-teacher-list-redo-no-mark-redo-with-mark-plain-mark');

  // ---- the boy on the home page: banner in its own row at the top
  await sp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  const tile = sp.locator('a.game-card[data-game-id="posuk-practice-scroll"]:not([data-tile-key])').first();
  await expect(tile).toBeVisible({ timeout: 60000 });
  const banner = sp.locator('#b3GradesBanner');
  await expect(banner).toBeVisible({ timeout: 60000 });
  await expect(banner).toContainText('🎉 Your grades are in!');
  const close = sp.locator('#b3GradeDialog footer button');
  if (await close.count()) { await shot(sp, 'grading-5a-boy-home-popup-and-banner'); await close.click(); }   // the older pop-up, still there once
  await shot(sp, 'grading-5-boy-home-banner-your-grades-are-in');
  // the banner has its own row: nothing sits on top of it and it sits above the games
  const b = await banner.boundingBox(), t = await tile.boundingBox();
  expect(b && t && b.y + b.height <= t.y + 1).toBe(true);

  // ---- tap it: Pasuk Practice, new grades at the very top
  await banner.click();
  await expect(sp).toHaveURL(/record_pesukim\/student\.html/);
  const rows = sp.locator('#newGrades .ng-row');
  await expect(rows.first()).toBeVisible({ timeout: 60000 });
  const row = (n: number) => sp.locator('#newGrades .ng-row').filter({ hasText: 'Posuk ' + n }).first();
  await expect(row(15)).toHaveClass(/redo/);
  await expect(row(15)).toContainText('Redo');
  await expect(row(15)).toContainText(NOTE);
  await expect(row(15).getByRole('link', { name: /Try again/ })).toBeVisible();
  await expect(row(16)).toHaveClass(/redo/);
  await expect(row(16)).toContainText('7/10');
  await expect(row(19)).not.toHaveClass(/redo/);
  await expect(row(19)).toContainText('9/10');
  // redos come first: the plain mark (Posuk 19) is below both redos
  const order = await rows.evaluateAll(els => els.map(e => /Posuk (\d+)/.exec(e.textContent || '')?.[1]));
  expect(order.indexOf('19')).toBeGreaterThan(order.indexOf('15'));
  expect(order.indexOf('19')).toBeGreaterThan(order.indexOf('16'));
  const y = await sp.locator('#newGrades').boundingBox();
  expect(y!.y).toBeLessThan(400);   // right at the top of the page
  await shot(sp, 'grading-6-boy-pasuk-practice-new-grades-redos-first');

  // ---- Try again goes straight to recording that posuk
  await row(15).getByRole('link', { name: /Try again/ }).click();
  await expect(sp).toHaveURL(/posuk=15/);
  await expect(sp.locator('#combinedRecordBtn')).toBeEnabled({ timeout: 60000 });
  await expect(sp.locator('#combinedStateBox')).toContainText('asked you to record this again', { timeout: 30000 });
  await expect(sp.locator('#newGrades .ng-row')).toHaveCount(0);   // already seen: not listed again
  await shot(sp, 'grading-7-boy-try-again-opens-the-posuk-ready-to-record');

  // ---- seen: the banner is gone until the teacher grades something new
  await sp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(tile).toBeVisible({ timeout: 60000 });
  await sp.waitForTimeout(8000);
  await expect(sp.locator('#b3GradesBanner')).toHaveCount(0);
  await shot(sp, 'grading-8-boy-home-banner-gone-after-seeing');
  await tctx.close(); await sctx.close();
});
