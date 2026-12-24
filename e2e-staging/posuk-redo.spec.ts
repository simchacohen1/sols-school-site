import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult, takeBackWaitingRecordings } from './staging-common';

// Posuk Practice "Redo" (teacher gives a grade AND asks for a redo). Feature test on a staging preview channel.
// Fictional staging accounts only, in YOUR OWN temporary test class (never TEST-ALEF / TEST-BEIS):
//   node scripts/staging-test-class.mjs create --name posuk-redo --student test_student_alef --teacher <teacher.alef uid>
//   FTT_REDO_SITE=<preview url> FTT_REDO_CLASS=TEST-POSUK-REDO FTT_STAGING_CREDENTIALS_FILE=<file> [FTT_SHOT_DIR=<dir>] \
//     playwright test -c playwright.staging.config.ts posuk-redo --workers=1
//   node scripts/staging-test-class.mjs delete TEST-POSUK-REDO
const SITE = (process.env.FTT_REDO_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_REDO_CLASS || '';
const SHOTS = process.env.FTT_SHOT_DIR || '';
const credentials = loadCredentials();
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_REDO_SITE, FTT_REDO_CLASS and credentials are required');
test.use({
  permissions: ['microphone'],
  viewport: { width: 1100, height: 900 },
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const STAGING_FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net';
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
async function signInStudent(page: Page, st: { name: string; passcode: string }) {
  await relayFunctions(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(st.name);
  await page.locator('#classPinInput').fill(st.passcode);
  await page.locator('#studentSignInBtn').click();
  // He is in two classes (the shared fixture and my temporary one): always choose the temporary one.
  try { await page.getByRole('button', { name: new RegExp(CLASS.replace(/^TEST-/, ''), 'i') }).click({ timeout: 15000 }); } catch (_e) { /* single-class */ }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
async function shot(page: Page, name: string) {
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); }
}
async function recordAndSend(page: Page, posuk: number) {
  await page.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=' + posuk, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  // A recording of his that is still waiting for a teacher (left by an earlier run, saved under the boy not the class) blocks a new one.
  // The page's own Delete button posts to an empty address on the staging site (Posuk scoring is switched off there), so ask the staging
  // function directly, as the page does, with the boy's own sign-in: one call per waiting recording, then reload the page.
  const waiting = await page.locator('[data-delete-sub]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.deleteSub));
  if (waiting.length) {
    for (const id of waiting) {
      const out = await page.evaluate(async ({ fn, id }) => {
        const token = await (window as any).firebase.auth().currentUser.getIdToken();
        const r = await fetch(fn + '/studentRewardsAutoAward', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'posuk-student-delete', submissionId: id }) });
        return r.status + ' ' + (await r.text()).slice(0, 200);
      }, { fn: STAGING_FN, id });
      console.log('STUDENTDELETE', id, out);
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6000);
  }
  await expect(page.locator('#combinedRecordBtn')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#combinedRecordBtn')).toBeEnabled({ timeout: 30000 });
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(2600);
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  page.once('dialog', d => d.accept());
  const sent = page.waitForResponse(r => /studentrewardsautoaward|run\.app/i.test(r.url()) && r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
  await page.locator('#combinedSubmitBtn').click();
  const body = await (await sent).json();
  expect(body.ok).toBe(true);
  expect(body.pointsCharged).toBe(0);
  return body;
}

const POSUK = 6;
const student = () => credentials!.studentAccounts.find(s => s.name === 'Test Student A1')!;
const teacher = () => credentials!.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test')!;

test('teacher grades 10 AND asks for a redo: points count, he is notified live, the posuk reopens, he re-sends and the redo clears', async ({ browser }) => {
  test.setTimeout(420000);
  // ---- teacher opens Bereishis 1 for sending in my temporary class
  const tctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const tp = await tctx.newPage();
  tp.on('pageerror', e => console.log('TEACHER PAGEERROR', e.message));
  tp.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('TEACHER CONSOLE', m.type(), m.text().slice(0, 300)); });
  await relayFunctions(tp);
  await signInAdult(tp, teacher(), SITE);
  await tp.goto(SITE + '/record_pesukim/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
  const openRule = (op: string) => tp.evaluate(async ({ op, cls }) => { try { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op, rule: 'p:Bereishis_1' }); return true; } catch (_e) { return false; } }, { op, cls: CLASS });
  expect(await openRule('open')).toBe(true);
  // The class's practice window: the teacher's own write to his own class (a Posuk Practice teacher control the rules must keep allowing).
  const windowSet = await tp.evaluate(async cls => { try { await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').set({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 31 }); return true; } catch (e) { return String(e); } }, CLASS);
  expect(windowSet).toBe(true);

  // ---- the boy records and sends posuk 6 (free), then waits on the home page
  const sctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const sp = await sctx.newPage();
  await signInStudent(sp, student());
  await takeBackWaitingRecordings(sp);
  await recordAndSend(sp, POSUK);
  await shot(sp, 'redo-1-boy-sent-posuk-waiting-for-teacher');
  await sp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  const tile = sp.locator('a.game-card[data-game-id="posuk-practice-scroll"]:not([data-tile-key])').first();
  await expect(tile).toBeVisible({ timeout: 60000 });
  await sp.waitForTimeout(5000);   // the home page has finished its first look at his grades

  // ---- teacher: Start marking, R then G (gold 10) = grade AND redo
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  await expect(tp.locator('.wt-card').filter({ hasText: 'Test Student A1' }).filter({ hasText: 'Posuk ' + POSUK }).first()).toBeVisible({ timeout: 60000 });
  await tp.addScriptTag({ content: "window.__gv = gradeView; window.__rr = gradeRerender;" });   // the page's own marking state (top-level const)
  await tp.evaluate(async () => { (window as any).__gv.sid = 'test_student_alef'; await (window as any).__rr(); });   // only this boy
  await tp.waitForTimeout(4000);   // the list finishes its own re-draw first
  await tp.locator('#gradeBoyStart').click();
  const card = tp.locator('#gradeCard_mark');
  await expect(card).toBeVisible({ timeout: 30000 });
  await expect(tp.locator('.gm-mark-keys')).toContainText('R = redo (press R, then a grade');
  await tp.keyboard.press('r');
  await expect(card.locator('[data-redo]')).toHaveClass(/on/);
  await shot(tp, 'redo-2-teacher-pressed-R-redo-on-before-the-grade');
  await tp.keyboard.press('g');
  await expect(tp.locator('#gradeMarkingLast')).toContainText(/Saved .* 10\/10/, { timeout: 40000 });
  await tp.locator('[data-mback]').first().click();
  await expect(tp.locator('#gradeBoyList .gm-chip.redo').first()).toContainText('Redo requested', { timeout: 30000 });
  await shot(tp, 'redo-3-teacher-list-shows-redo-requested');

  // ---- the boy, still on the home page: small notice at once and a red "redo" badge on the Posuk Practice tile
  await expect(sp.locator('#b3RedoToast')).toBeVisible({ timeout: 40000 });
  await expect(sp.locator('#b3RedoToast')).toContainText('Your teacher asked you to record');
  await shot(sp, 'redo-4-boy-online-notice-and-red-redo-badge');
  await expect(tile.locator('.b3-grade-badge')).toHaveText(/^redo( \d+)?$/, { timeout: 40000 });   // the badge counts his open redos ("redo 3")

  // ---- Messages: the redo message is in his thread with the teacher
  const thread = await tp.evaluate(async ({ fn, cls }) => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    const r = await fetch(fn + '/homeworkPortal', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'dmThread', classId: cls, studentId: 'test_student_alef' }) });
    return r.json();
  }, { fn: STAGING_FN, cls: CLASS });
  expect(JSON.stringify(thread.messages || [])).toContain('Please record Bereishis · Perek 1 · Posuk ' + POSUK + ' again');

  // ---- the teacher closes sending: the redo must still open the posuk for him (even though 10/10 would be locked a month)
  expect(await openRule('close')).toBe(true);
  await sp.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=' + POSUK, { waitUntil: 'domcontentloaded' });
  // Only this posuk's row: the fixture boy can carry open redos from earlier runs. The "Your grades are in!" box may hide the row while it is up, so check it is in the list.
  const thisRedo = sp.locator('#redoList .b3-redo-row').filter({ hasText: new RegExp('Posuk ' + POSUK + '(?!\\d)') });
  await expect(thisRedo.first()).toBeAttached({ timeout: 60000 });
  await expect(thisRedo.first().locator('.tag')).toHaveText('Redo');
  await expect(sp.locator('#combinedStateBox')).toContainText('asked you to record this again', { timeout: 30000 });
  await expect(sp.locator('#combinedRecordBtn')).toBeEnabled();
  await shot(sp, 'redo-5-boy-posuk-page-redo-at-top-and-posuk-open');
  const again = await recordAndSend(sp, POSUK);   // normal 5-point fee
  expect(again.submission.redoFrom).toBeTruthy();
  await expect(thisRedo).toHaveCount(0, { timeout: 30000 });
  await shot(sp, 'redo-6-boy-resent-redo-cleared');

  // ---- teacher: "Redo requested" is gone; the new recording waits to be graded
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  await expect(tp.locator('.wt-card').filter({ hasText: 'Test Student A1' }).filter({ hasText: 'Posuk ' + POSUK }).first()).toBeVisible({ timeout: 60000 });
  await expect(tp.locator('#gradeEarlier .gm-chip.redo').filter({ hasText: 'Posuk ' + POSUK })).toHaveCount(0);
  await shot(tp, 'redo-7-teacher-new-recording-waiting-redo-cleared');
  await tctx.close(); await sctx.close();
});
