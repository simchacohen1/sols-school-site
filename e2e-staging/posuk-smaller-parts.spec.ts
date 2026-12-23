import { test, expect, type Page } from '@playwright/test';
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

// One column, 1 at the top: two side by side made boys record in the wrong order. Laptop, Chromebook, tablet and phones.
const rows = (page: Page) => page.locator('#splitList .split-row').evaluateAll(els => els.map(el => {
  const box = (q: string) => { const r = el.querySelector(q)!.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
  const r = el.getBoundingClientRect();
  return { num: el.querySelector('.split-num')!.textContent, l: r.left, r: r.right, t: r.top, b: r.bottom, n: box('.split-num'), he: box('.split-he'), mic: box('.seal-btn') };
}));
async function oneColumn(page: Page, total: number) {
  const all = await rows(page);
  expect(all.map(r => r.num)).toEqual(Array.from({ length: total }, (_, i) => String(i + 1)));
  all.forEach((r, i) => {
    if (i) { expect(r.t).toBeGreaterThanOrEqual(all[i - 1].b); expect(Math.abs(r.l - all[0].l)).toBeLessThan(2); }
    // number, words, mic: side by side in this row, inside it, never on top of each other
    expect(r.n.r).toBeLessThanOrEqual(r.he.l + 1); expect(r.he.r).toBeLessThanOrEqual(r.mic.l + 1); expect(r.mic.r).toBeLessThanOrEqual(r.r + 1);
    expect(r.mic.t).toBeLessThan(r.he.b); expect(r.he.t).toBeLessThan(r.mic.b);
    expect(r.mic.r - r.mic.l).toBeGreaterThanOrEqual(44);
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
// Nothing (posuk box, Prev / Next, Report a bug) sits on a part that is on the screen.
async function nothingOnTop(page: Page) {
  await page.waitForTimeout(900);   // the Report a bug button moves out of the way by itself
  expect(await page.locator('#splitList .split-row').evaluateAll(els => els.flatMap(el => ['.split-num', '.split-he', '.seal-btn'].map(q => {
    const r = el.querySelector(q)!.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    if (y < 0 || y > innerHeight) return '';
    const top = document.elementFromPoint(x, y);
    return top && el.contains(top) ? '' : `part ${Number((el as HTMLElement).dataset.part) + 1} ${q} is under ${top ? top.tagName + '#' + top.id : 'nothing'}`;
  }).filter(Boolean)))).toEqual([]);
}
test('boy: smaller parts go down in one column on every screen; the current part is highlighted, finished ones checked off', async ({ browser }) => {
  const tp = await teacherPage(browser, SITE, CLASS);
  await tp.context().close();
  const page = await studentPage(browser, SITE, CLASS);
  const current = page.locator('.split-row.current'), done = page.locator('.split-check:visible');
  await openPosuk(page, SITE, 23, 9);
  await wholePosuk(page);
  await page.locator('#smallOnBtn').click();
  const sizes = [['laptop', 1366, 768], ['chromebook', 1093, 614], ['tablet', 768, 1024], ['phone', 390, 844], ['small-phone', 320, 568]] as const;
  const everySize = async (step: string) => {
    for (const [name, width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await oneColumn(page, SMALL_9.length);
      await page.locator('#splitPanel').evaluate(e => e.scrollIntoView({ block: 'start' }));
      await nothingOnTop(page);
      await shot(page, `column-${step}-${name}`);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
  };
  await expect(current).toHaveAttribute('data-part', '0');
  await expect(current).toContainText('Now');
  await expect(done).toHaveCount(0);
  await everySize('1-start');
  for (const i of [0, 1, 2]) {
    await recordPart(page, i);
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('data-part', String(i + 1));
    await expect(done).toHaveCount(i + 1);
    await expect(current).toBeInViewport({ ratio: 0.95 });
    await nothingOnTop(page);
  }
  await everySize('2-three-done');
  expect(await overlapsAtEverySize(page)).toEqual([]);
  // while part 4 is being recorded it is the marked one, on a phone too
  const four = page.locator('.split-row[data-part="3"]');
  await page.setViewportSize({ width: 390, height: 844 });
  await four.locator('.seal-btn').click();
  await expect(four).toHaveClass(/is-recording/, { timeout: 15000 });
  await expect(current).toHaveAttribute('data-part', '3');
  await oneColumn(page, SMALL_9.length);
  await four.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await nothingOnTop(page);
  await shot(page, 'column-3-recording-part-4-phone');
  await page.waitForTimeout(1600);
  await four.locator('.seal-btn').click();
  await expect(four.locator('.status-tag')).toContainText('and saved', { timeout: 40000 });
  await page.waitForTimeout(800);
  await expect(page.locator('.split-row[data-part="4"]')).toBeInViewport({ ratio: 0.95 });   // the next part came into view by itself, on a phone
  await nothingOnTop(page);
  await shot(page, 'column-4-next-part-in-view-phone');
  // a part thrown away is the current one again
  page.once('dialog', d => d.accept());
  await page.locator('.split-row[data-part="1"] .ghost-delete').click();
  await expect(current).toHaveAttribute('data-part', '1');
  await expect(done).toHaveCount(3);
  await page.setViewportSize({ width: 1366, height: 768 });
  await wholePosuk(page);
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
