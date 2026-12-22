import { test, expect, type Page } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, recordPart, partTexts, shooter, LAUNCH } from './posuk-smaller-common';

// Posuk Practice "Smaller parts", the server side: 10 parts, one Send, one 5-point fee, one grade; and a teacher's saved
// breaks reach the boys. Needs the staging studentRewardsAutoAward of this branch (or of main once merged).
const SITE = (process.env.FTT_SMALLER_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_SMALLER_CLASS || '';
const shot = shooter(process.env.FTT_SMALLER_SHOTS || '');
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/studentRewardsAutoAward';
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_SMALLER_SITE, FTT_SMALLER_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(420000);

// A recording an earlier run left waiting for a teacher blocks a new one: the boy takes it back.
async function takeBackWaiting(page: Page) {
  await page.waitForTimeout(4000);
  const ids = await page.locator('[data-delete-sub]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.deleteSub));
  for (const id of ids) await page.evaluate(async ({ fn, id }) => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    await fetch(fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'posuk-student-delete', submissionId: id }) });
  }, { fn: FN, id });
  if (ids.length) await page.reload({ waitUntil: 'domcontentloaded' });
}

for (const [level, btn, posuk, total] of [['smaller', '#smallOnBtn', 9, 10], ['split', '#splitOnBtn', 1, 3]] as const) test(`23:${posuk} in ${total} parts (${level}): one Send, one fee, one grade`, async ({ browser }) => {
  const tp = await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  await page.goto(`${SITE}/record_pesukim/student.html?sefer=Bereishis&perek=23&posuk=${posuk}`, { waitUntil: 'domcontentloaded' });
  await takeBackWaiting(page);
  await wholePosuk(page);
  await page.locator(btn).click();
  await expect(page.locator('.split-row')).toHaveCount(total);
  for (let i = 0; i < total; i++) {
    await expect(page.locator('#combinedSubmitBtn')).toBeHidden();   // never before every part is recorded
    await recordPart(page, i);
  }
  await expect(page.locator('#combinedSubmitBtn')).toContainText(`Send all ${total} parts`);
  await shot(page, `send-${level}-1-all-recorded-one-send-button`, true);
  page.once('dialog', d => d.accept());
  const sent = page.waitForResponse(r => r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
  await page.locator('#combinedSubmitBtn').click();
  const body = await (await sent).json();
  expect(body.error).toBeUndefined();
  expect(body.pointsCharged).toBe(5);
  expect(body.submission.partAudio.map((p: any) => p.part)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
  await expect(page.locator('#combinedStateBox')).toContainText(/sent this to your teacher/i, { timeout: 30000 });

  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  const cards = tp.locator('.wt-card').filter({ hasText: 'Test Student A1' }).filter({ hasText: new RegExp(`Posuk ${posuk}(?!\\d)`) });
  await expect(cards).toHaveCount(1, { timeout: 60000 });
  await cards.locator('.wt-grade').click();
  const open = tp.locator('.gm-open .grade-card').first();
  await expect(open.locator(`.gm-player[data-parts="${total}"] audio`)).toHaveCount(total);
  await expect(open.locator('.gw-break')).toHaveCount(total);
  await shot(tp, `send-${level}-2-teacher-one-card-one-player`);
  await open.locator('[data-pts="7"]').click();
  await expect(open.locator('[data-field="msg"]')).toContainText(/Saved 7\/10/, { timeout: 30000 });
  await openPosuk(page, SITE, 23, posuk);
  await expect(page.locator('#combinedStateBox')).toContainText(/7\/10/, { timeout: 60000 });
  await shot(page, `send-${level}-3-boy-sees-one-grade`, true);
  await page.context().close(); await tp.context().close();
});

test('a teacher adds breaks to 22:2, the boys get them; he removes them, the button is gone', async ({ browser }) => {
  const tp = await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  const edit = async (change: () => Promise<void>) => {
    await tp.locator('#translationsTabBtn').click();
    await tp.locator('[data-trview="smaller"]').click();
    await tp.locator('#spPerek').selectOption('Bereishis|22');
    await tp.locator('.sp-chip[data-n="2"]').click();
    if (await tp.locator('#spClear').isEnabled()) await tp.locator('#spClear').click();
    await change();
    if (await tp.locator('#spSave').isEnabled()) { await tp.locator('#spSave').click(); await expect(tp.locator('#spMsg')).toContainText('Saved for every class', { timeout: 30000 }); }
  };
  try {
    await edit(async () => { for (const g of [1, 3, 6]) await tp.locator(`.sp-gap[data-g="${g}"]`).click(); });
    await expect(tp.locator('.sp-chip.on')).toHaveClass(/has/);
    await shot(tp, 'edit-1-teacher-saved-breaks-on-22-2');
    await openPosuk(page, SITE, 22, 2);
    await wholePosuk(page);
    await page.locator('#smallOnBtn').click();
    expect(await partTexts(page)).toEqual((await tp.locator('.sp-part').evaluateAll(els => els.map(e => (e.lastChild as Text).data))).map(t => t.replace(/[^א-ת־ ]/g, '').replace(/ +/g, ' ').trim()));
    await expect(page.locator('.split-row')).toHaveCount(4);
    await shot(page, 'edit-2-boy-gets-the-teachers-parts', true);
  } finally {
    await edit(async () => {});
  }
  await openPosuk(page, SITE, 22, 2);
  await wholePosuk(page);
  await expect(page.locator('#splitOnBtn')).toBeVisible();
  await expect(page.locator('#smallOnBtn')).toBeHidden();
  // a boy cannot use the teachers' save
  const status = await page.evaluate(async fn => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    return (await fetch(fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'posuk-smaller-parts', sefer: 'Bereishis', perek: 22, posuk: 2, words: 10, breaks: [2] }) })).status;
  }, FN);
  expect(status).toBe(401);
  await page.context().close(); await tp.context().close();
});
