import { test, expect, type Page } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, shooter, LAUNCH } from './posuk-smaller-common';

// Posuk Practice: sending is free and a grade pays half of itself, rounded normally (at most 5). A retry pays only the
// improvement. The notices at the top never touch the My Progress / Not you? buttons.
// Needs the staging studentRewardsAutoAward of this branch (or of main once merged).
const SITE = (process.env.FTT_SMALLER_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_SMALLER_CLASS || '';
const shot = shooter(process.env.FTT_SMALLER_SHOTS || '');
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/studentRewardsAutoAward';
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_SMALLER_SITE, FTT_SMALLER_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(420000);
const POSUK = 3;
const words = (n: number) => n + (n === 1 ? ' point' : ' points');

const apiCall = (page: Page, action: RegExp) => page.waitForResponse(r => r.request().method() === 'POST' && action.test(r.request().postData() || ''), { timeout: 60000 });
async function noticesClearOfButtons(page: Page) {
  const boxes = await page.evaluate(() => {
    const r = (e: Element) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; };
    return { buttons: [...document.querySelectorAll('#whoRow .btn')].map(r), notices: ['#newGrades', '#redoList', '#bonusNotices'].map(s => document.querySelector(s)!).filter(e => e.getBoundingClientRect().height > 0).map(r) };
  });
  expect(boxes.buttons).toHaveLength(2);
  // +4: the buttons' own shadow edge
  for (const n of boxes.notices) for (const b of boxes.buttons) expect(n.top).toBeGreaterThanOrEqual(b.bottom + 4);
  return boxes.notices.length;
}
// The page's own Delete has no server address on staging (switched off there), so its question is read and the delete itself
// goes straight to the staging function, as in posuk-smaller-parts-send.spec.ts.
async function deleteWaiting(page: Page) {
  await page.waitForTimeout(4000);
  const btns = page.locator('[data-delete-sub]');
  if (!await btns.count()) return;
  const paid = await btns.first().getAttribute('data-paid');
  let asked = '';
  page.once('dialog', d => { asked = d.message(); d.dismiss(); });
  await btns.first().click();
  expect(asked).toContain('delete this recording');
  if (paid === '0') expect(asked).not.toContain('given back'); else expect(asked).toContain('5 points will be given back');
  const id = await btns.first().getAttribute('data-delete-sub');
  const body = await page.evaluate(async ({ fn, id }) => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    return (await fetch(fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'posuk-student-delete', submissionId: id }) })).json();
  }, { fn: FN, id });
  expect(body.error).toBeUndefined();
  expect(body.refunded).toBe(Number(paid));
  await openPosuk(page, SITE, 23, POSUK);
}
async function recordAndSend(page: Page) {
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(2600);
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  await expect(page.locator('#combinedSubmitBtn')).toHaveText('📤 Send to my teacher (free)');
  let asked = '';
  page.once('dialog', d => { asked = d.message(); d.accept(); });
  const res = apiCall(page, /posuk-submit/);
  await page.locator('#combinedSubmitBtn').click();
  const body = await (await res).json();
  expect(body.error).toBeUndefined();
  expect(body.pointsCharged).toBe(0);
  expect(asked).toContain('It is free, and you can earn up to 5 points');
  await expect(page.locator('#combinedMsg')).toContainText('Sent to your teacher');
  await expect(page.locator('#combinedMsg')).not.toContainText('points were taken');
}
async function gradeIt(tp: Page, score: number) {
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  const card = tp.locator('.wt-card').filter({ hasText: 'Test Student A1' }).filter({ hasText: new RegExp(`Perek 23 · Posuk ${POSUK}(?!\\d)`) });
  await expect(card).toHaveCount(1, { timeout: 60000 });
  await card.locator('.wt-grade').click();
  const open = tp.locator('.gm-open .grade-card').first();
  const res = apiCall(tp, /posuk-grade/);
  await open.locator(`[data-pts="${score}"]`).click();
  const body = await (await res).json();
  await expect(open.locator('[data-field="msg"]')).toContainText(`Saved ${score}/10`, { timeout: 30000 });
  expect(body.score).toBe(score);
  // A posuk an earlier run already graded pays only the improvement.
  expect(body.pointsTotal).toBe(Math.max(0, Math.round(score / 2) - Math.round((body.priorPoints || 0) / 2)));
  return { open, body };
}

test('free send; 7 pays 4, a retry with 9 pays only 1 more; deleting a free recording gives nothing back', async ({ browser }) => {
  const tp = await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  // A recording an earlier run left waiting hides the record button: take it back first.
  await page.goto(`${SITE}/record_pesukim/student.html?sefer=Bereishis&perek=23&posuk=${POSUK}`, { waitUntil: 'domcontentloaded' });
  await deleteWaiting(page);
  await openPosuk(page, SITE, 23, POSUK);
  await wholePosuk(page);
  if (await page.locator('#combinedDeleteBtn').isVisible()) { page.once('dialog', d => d.accept()); await page.locator('#combinedDeleteBtn').click(); }

  // sent and taken back: nothing charged, nothing given back
  await recordAndSend(page);
  await shot(page, 'free-1-boy-sent-for-free', true);
  await deleteWaiting(page);

  await recordAndSend(page);
  const first = await gradeIt(tp, 7);
  await expect(first.open.locator('[data-field="msg"]')).toContainText('4 points');
  await shot(tp, 'free-2-teacher-grades-7-worth-4-points');
  await openPosuk(page, SITE, 23, POSUK);
  await expect(page.locator('#combinedStateBox')).toContainText(`7/10 (+${words(first.body.pointsTotal)})`, { timeout: 60000 });
  await expect(page.locator('#newGrades')).toContainText('Your grades are in', { timeout: 30000 });
  expect(await noticesClearOfButtons(page)).toBeGreaterThan(0);
  await shot(page, 'free-3-boy-sees-7-of-10-and-its-points', true);

  await recordAndSend(page);
  const second = await gradeIt(tp, 9);
  expect(second.body.priorPoints).toBeGreaterThanOrEqual(7);
  await openPosuk(page, SITE, 23, POSUK);
  await expect(page.locator('#combinedStateBox')).toContainText(`9/10 (+${words(second.body.pointsTotal)})`, { timeout: 60000 });
  await openPosuk(page, SITE, 23, POSUK);   // the new-grades box is gone now: only the REDO notices, right under the buttons
  await expect(page.locator('#redoList .b3-redo-row').first()).toBeVisible({ timeout: 30000 });
  expect(await noticesClearOfButtons(page)).toBeGreaterThan(0);
  await shot(page, 'free-4-redo-notice-below-the-buttons', true);
  await page.context().close(); await tp.context().close();
});
