import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult, takeBackWaitingRecordings } from './staging-common';
import { branchBuild } from './branch-build';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Posuk Practice > Teacher > Marking, two things (staging preview, fictional accounts, own temporary class):
//  1) pick a boy: all his recordings in one list, newest first (posuk, date, length, grade). Opening one shows "3 of 6" with
//     Previous / Next and the arrow keys, in All, Waiting to mark and Earlier recordings. Nothing plays by itself.
//  2) a comment with any grade (not only a redo). The boy sees it with his grade: home pop-up, the new-grades list, the posuk page.
//   FTT_BOYLIST_SITE=<preview url> FTT_STAGING_CREDENTIALS_FILE=<file> [FTT_SHOT_DIR=<dir>] \
//     playwright test -c playwright.staging.config.ts posuk-boy-recordings --workers=1
const SITE = (process.env.FTT_BOYLIST_SITE || '').replace(/\/$/, '');
const SHOTS = process.env.FTT_SHOT_DIR || path.join('staging-results', 'boylist-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccount = credentials?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !studentAccount, 'NOT VERIFIED: FTT_BOYLIST_SITE and the staging credentials file are required');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BOYLIST_SITE must be a fun-torah-tools-staging address.');
test.use({
  permissions: ['microphone'],
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const log = (m: string) => console.log(new Date().toISOString().slice(11, 19), m);
let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'boylist', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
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

// Never a 10 here: gold would lock the posuk for a month and the next run could not send it.
const POSUKIM = [24, 25, 26, 27];
const COMMENTS = { p27: 'Beautiful reading, very clear', p26: 'Go slower at the end', p25: 'Much better than last time', p24: 'Remember the last word' };

test('one boy: his list, Previous / Next and arrow keys; a comment with any grade reaches the boy', async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE);
  test.setTimeout(540000);
  const tp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  tp.on('pageerror', e => console.log('TEACHER PAGEERROR', e.message));
  await tp.addInitScript(() => {
    (window as any).__plays = 0;
    const native = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { (window as any).__plays++; return native.apply(this); };
  });
  await relayFunctions(tp);
  await signInAdult(tp, teacherAccount!, SITE);
  await tp.goto(SITE + '/record_pesukim/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
  expect(await tp.evaluate(async cls => { try { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'open', rule: 'p:Bereishis_1' }); return true; } catch (_e) { return false; } }, CLASS)).toBe(true);
  expect(await tp.evaluate(async cls => { try { await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').set({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 31 }); return true; } catch (e) { return String(e); } }, CLASS)).toBe(true);

  const sp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  sp.on('pageerror', e => console.log('BOY PAGEERROR', e.message));
  await signInStudent(sp);
  await takeBackWaitingRecordings(sp);
  for (const n of POSUKIM) await recordAndSend(sp, n);

  // ---- pick the boy: one list, newest first
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  await expect(tp.locator('#gradeWaiting .wt-card').first()).toBeVisible({ timeout: 60000 });
  await shot(tp, 'boylist-1-teacher-marking-everyone');
  await tp.locator('#whoRecordedStrip [data-wr-sid="test_student_alef"]').click();
  const rows = tp.locator('#gradeBoyList .gb-row'), pos = tp.locator('#gradeBoyPos'), card = tp.locator('#gradeBoyOne .grade-card');
  const prev = tp.locator('#gradeBoyPrev'), next = tp.locator('#gradeBoyNext');
  await expect(rows.first()).toContainText('Posuk 27', { timeout: 30000 });
  await expect(tp.locator('#gradePanelWaiting')).toBeHidden();
  await expect(tp.locator('#gradePanelEarlier')).toBeHidden();
  const total = await rows.count();
  expect(total).toBeGreaterThanOrEqual(4);
  const sentAt = await tp.evaluate(`[...document.querySelectorAll('#gradeBoyList .gb-row')].map(b => Number(gradeData.items.find(s => gradeKey(s) === b.dataset.boyrow).submittedAt))`) as number[];
  expect(sentAt).toEqual([...sentAt].sort((a, b) => b - a));
  await expect(rows.first().locator('.gb-len')).toHaveText(/\d/);
  await expect(rows.first().locator('.gm-chip')).toHaveText(/Needs grading/);
  await shot(tp, 'boylist-2-teacher-one-boy-list-newest-first');

  // ---- open one: "1 of N", then Next, the arrow keys, Previous
  await rows.first().click();
  await expect(card).toContainText('Posuk 27');
  await expect(pos).toHaveText('1 of ' + total);
  await expect(prev).toBeDisabled();
  await next.click();
  await expect(pos).toHaveText('2 of ' + total); await expect(card).toContainText('Posuk 26');
  await tp.keyboard.press('ArrowRight');
  await expect(pos).toHaveText('3 of ' + total); await expect(card).toContainText('Posuk 25');
  await expect(rows.nth(2)).toHaveClass(/on/);
  await shot(tp, 'boylist-3-teacher-3-of-N-with-previous-and-next');
  await tp.keyboard.press('ArrowLeft');
  await expect(pos).toHaveText('2 of ' + total);
  await prev.click();
  await expect(pos).toHaveText('1 of ' + total);
  expect(await tp.evaluate(() => (window as any).__plays), 'going through them plays nothing by itself').toBe(0);
  // One screen: the page itself does not scroll, and nothing sticks out sideways.
  expect(await tp.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
  expect(await tp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // The words, Play, the grades and the comment box are all on the screen without scrolling.
  for (const part of ['.gm-play', '[data-pts="0"]', '[data-field="redoNote"]']) await expect(card.locator(part)).toBeInViewport({ ratio: 1 });
  // Nothing overlaps at a laptop, a small laptop and a Chromebook size, also with every redo control showing.
  await card.locator('[data-redo]').click();
  await expect(card.locator('[data-redonomark]')).toBeVisible();
  const problems = await overlapsAtEverySize(tp);
  expect(problems, problems.join('\n')).toEqual([]);
  await tp.setViewportSize({ width: 1366, height: 768 });
  await card.locator('[data-redo]').click();

  // ---- Waiting to mark: a comment, then a plain 8. No redo.
  const tab = (k: string) => tp.locator('[data-boyshow="' + k + '"]');
  const box = card.locator('[data-field="redoNote"]'), msg = card.locator('[data-field="msg"]');
  await tab('waiting').click();
  await expect(rows.first()).toContainText('Posuk 27');
  const waiting = await rows.count();
  await rows.first().click();
  await expect(pos).toHaveText('1 of ' + waiting);
  await expect(box).toBeVisible();
  await box.fill(COMMENTS.p27);
  await tp.keyboard.press('ArrowLeft');              // in the box the arrow only moves the cursor
  await expect(pos).toHaveText('1 of ' + waiting);
  await card.locator('[data-pts="8"]').click();
  await expect(msg).toContainText('Saved 8/10', { timeout: 40000 });
  await expect(msg).toContainText('He sees your comment with his grade');
  await expect(rows.first().locator('.gm-chip')).toHaveText('8/10');
  await shot(tp, 'boylist-4-teacher-comment-with-a-plain-grade');

  // he keeps his place after marking; a comment typed before going on is still there when he comes back
  await next.click();
  await expect(pos).toHaveText('2 of ' + waiting); await expect(card).toContainText('Posuk 26');
  await box.fill(COMMENTS.p26);
  await expect(msg).toContainText('Now pick a grade');
  await next.click(); await expect(card).toContainText('Posuk 25');
  await prev.click(); await expect(card).toContainText('Posuk 26');
  await expect(box).toHaveValue(COMMENTS.p26);
  await card.locator('[data-pts="6"]').click();
  await tp.keyboard.press('ArrowRight');             // going on saves the tap at once
  await expect(card).toContainText('Posuk 25', { timeout: 40000 });
  await expect(rows.nth(1).locator('.gm-chip')).toHaveText('6/10');

  // the comment is optional, and can be added after the grade
  await card.locator('[data-pts="9"]').click();
  await expect(msg).toContainText('Saved 9/10', { timeout: 40000 });
  await expect(msg).not.toContainText('comment');
  await box.fill(COMMENTS.p25); await box.press('Enter');
  await expect(msg).toContainText('Comment saved', { timeout: 40000 });

  // ---- Earlier recordings: the same arrows
  await tab('earlier').click();
  const earlier = await rows.count();
  await expect(rows.first()).toContainText('Posuk 27');
  await rows.first().click();
  await expect(pos).toHaveText('1 of ' + earlier);
  await expect(box).toHaveValue(COMMENTS.p27);
  await tp.keyboard.press('ArrowRight');
  await expect(pos).toHaveText('2 of ' + earlier); await expect(box).toHaveValue(COMMENTS.p26);
  await shot(tp, 'boylist-5-teacher-earlier-recordings-2-of-N');

  // ---- Start marking (one after another): C, comment, Enter, number
  await tp.locator('#gradeBoyStart').click();
  const mark = tp.locator('#gradeCard_mark');
  await expect(mark).toBeVisible({ timeout: 30000 });
  for (let i = 0; i < 10 && !/Posuk 24\b/.test(await mark.innerText()); i++) { await tp.locator('[data-mskip]').click(); await tp.waitForTimeout(800); }
  await expect(mark).toContainText('Posuk 24');
  await tp.keyboard.press('c');
  await tp.keyboard.type(COMMENTS.p24);
  await tp.keyboard.press('Enter');
  await shot(tp, 'boylist-6-teacher-start-marking-comment-before-the-grade');
  await tp.keyboard.press('7');
  await expect(tp.locator('#gradeMarkingLast')).toContainText(/Saved .*Posuk 24.* 7\/10/, { timeout: 40000 });
  await tp.locator('[data-mback]').first().click();
  await tp.locator('#whoRecordedStrip [data-clear]').click();   // Show everyone: the two lists are back
  await expect(tp.locator('#gradePanelEarlier')).toBeVisible();
  await expect(tp.locator('#gradeBoyPanel')).toBeHidden();

  // ---- the boy: pop-up on the home page, then the new grades and the posuk itself
  await sp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(sp.locator('#b3GradeDialog')).toBeVisible({ timeout: 60000 });
  const popup = await sp.locator('#b3GradeDialog').innerText();
  await sp.screenshot({ path: path.join(SHOTS, 'boylist-7-boy-home-grades-are-in.png') });
  log('popup: ' + popup.replace(/\s+/g, ' ').slice(0, 600));
  await sp.locator('#b3GradeDialog footer button').click();
  await sp.locator('#b3GradesBanner').click();
  const fresh = (n: number) => sp.locator('#newGrades .ng-row').filter({ hasText: 'Posuk ' + n }).first();
  await expect(fresh(27)).toContainText('8/10', { timeout: 60000 });
  await expect(fresh(27)).toContainText(COMMENTS.p27); await expect(fresh(27)).not.toHaveClass(/redo/);
  await expect(fresh(26)).toContainText(COMMENTS.p26);
  await expect(fresh(25)).toContainText('9/10'); await expect(fresh(25)).toContainText(COMMENTS.p25);
  await expect(fresh(24)).toContainText(COMMENTS.p24);
  await sp.screenshot({ path: path.join(SHOTS, 'boylist-8-boy-new-grades-with-comments.png') });
  await sp.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=27', { waitUntil: 'domcontentloaded' });
  await expect(sp.locator('#combinedStateBox')).toContainText('8/10', { timeout: 60000 });
  await expect(sp.locator('#combinedStateBox')).toContainText(COMMENTS.p27);
  await expect(sp.locator('.combined-history-row').first()).toContainText('💬 ' + COMMENTS.p27);
  await sp.locator('#combinedStateBox').scrollIntoViewIfNeeded();
  await sp.screenshot({ path: path.join(SHOTS, 'boylist-9-boy-posuk-page-shows-the-comment.png') });
});
