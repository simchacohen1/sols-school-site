import { test, expect } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, recordPart, partTexts, shooter, LAUNCH, SMALL_1, SMALL_9 } from './posuk-smaller-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Posuk Practice "Smaller parts", the pages: whole posuk is the default, both levels, saved right away and back after leaving,
// no button without a stored list, and the teacher's editor (nothing is saved to the shared list here).
const SITE = (process.env.FTT_SMALLER_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_SMALLER_CLASS || '';
const shot = shooter(process.env.FTT_SMALLER_SHOTS || '');
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_SMALLER_SITE, FTT_SMALLER_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(300000);

test('boy: whole posuk, Split into parts and Smaller parts on 23:1 and 23:9; saved parts come back', async ({ browser }) => {
  const tp = await teacherPage(browser, SITE, CLASS);
  await tp.context().close();
  const page = await studentPage(browser, SITE, CLASS);
  for (const [n, split, small] of [[1, 3, SMALL_1], [9, 2, SMALL_9]] as const) {
    await openPosuk(page, SITE, 23, n);
    await wholePosuk(page);
    await expect(page.locator('#splitOnBtn')).toBeVisible();
    await expect(page.locator('#smallOnBtn')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#splitPanel')).toBeHidden();
    await shot(page, `23-${n}-1-whole-posuk-is-the-default`, true);
    await page.locator('#splitOnBtn').click();
    await expect(page.locator('.split-row')).toHaveCount(split);
    await page.locator('#splitPanel').scrollIntoViewIfNeeded();
    await shot(page, `23-${n}-2-split-into-parts`, true);
    await page.locator('#splitOffBtn').click();
    await page.locator('#smallOnBtn').click();
    expect(await partTexts(page)).toEqual(small);
    await shot(page, `23-${n}-3-smaller-parts`, true);
    if (n === 9) expect(await overlapsAtEverySize(page)).toEqual([]);
    await page.locator('#splitOffBtn').click();
    await expect(page.locator('#combinedRecordBtn')).toBeVisible();
  }
  // saved right away, and still there (as Smaller parts) after leaving
  await openPosuk(page, SITE, 23, 1);
  await wholePosuk(page);
  await page.locator('#smallOnBtn').click();
  await recordPart(page, 0);
  await recordPart(page, 4);
  await openPosuk(page, SITE, 23, 9);
  await openPosuk(page, SITE, 23, 1);
  await expect(page.locator('#splitList.small .split-row')).toHaveCount(6, { timeout: 60000 });
  await expect(page.locator('.split-row.recorded')).toHaveCount(2, { timeout: 40000 });
  await expect(page.locator('#combinedSubmitBtn')).toBeHidden();
  await shot(page, '23-1-4-two-parts-recorded-saved-and-back-after-leaving', true);
  await wholePosuk(page);
  // 23:12: עם הארץ stays one part (the owner's OK)
  await openPosuk(page, SITE, 23, 12);
  await wholePosuk(page);
  await page.locator('#smallOnBtn').click();
  expect(await partTexts(page)).toEqual(['וישתחו אברהם', 'לפני', 'עם הארץ']);
  await shot(page, '23-12-smaller-parts', true);
  // no stored list: no button. 
  for (const [perek, n] of [[22, 1], [22, 3]]) {
    await openPosuk(page, SITE, perek, n);
    await wholePosuk(page);
    await expect(page.locator('#splitOnBtn')).toBeVisible();
    await expect(page.locator('#smallOnBtn')).toBeHidden();
  }
  await page.context().close();
});

test('teacher: the editor shows the breaks, a tap adds or removes one, Undo brings them back', async ({ browser }) => {
  const page = await teacherPage(browser, SITE, CLASS);
  await page.locator('#translationsTabBtn').click();
  await page.locator('[data-trview="smaller"]').click();
  await page.locator('#spPerek').selectOption('Bereishis|23');
  await expect(page.locator('.sp-chip')).toHaveCount(20, { timeout: 30000 });
  await expect(page.locator('.sp-chip.has')).toHaveCount(20);
  await page.locator('.sp-chip[data-n="9"]').click();
  await expect(page.locator('.sp-gap.on')).toHaveCount(9);
  await expect(page.locator('#spSave')).toBeDisabled();
  await shot(page, 'teacher-1-editor-23-9');
  await page.locator('.sp-gap[data-g="1"]').click();
  await page.locator('.sp-gap[data-g="2"]').click();
  await expect(page.locator('.sp-gap.on')).toHaveCount(9);
  await page.locator('.sp-gap[data-g="2"]').click();
  await expect(page.locator('.sp-part')).toHaveCount(9);
  await expect(page.locator('#spSave')).toBeEnabled();
  await shot(page, 'teacher-2-editor-one-break-removed-not-saved');
  await page.locator('#spUndo').click();
  await expect(page.locator('.sp-gap.on')).toHaveCount(9);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
  expect(await overlapsAtEverySize(page)).toEqual([]);
  await page.locator('[data-trview="recordings"]').click();
  await expect(page.locator('#trPerek')).toBeVisible({ timeout: 30000 });
  await shot(page, 'teacher-3-recordings-as-before');
  await page.context().close();
});
