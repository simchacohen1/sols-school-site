import { test, expect, type Page } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, recordPart, partTexts, shooter, bare, LAUNCH } from './posuk-smaller-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Marking > Earlier recordings: a recording sent in parts shows one column, one row per part with its own play button.
const SITE = (process.env.FTT_SMALLER_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_SMALLER_CLASS || '';
const shot = shooter(process.env.FTT_SMALLER_SHOTS || '');
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/studentRewardsAutoAward';
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_SMALLER_SITE, FTT_SMALLER_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(420000);
const POSUK = 2;   // Bereishis 23:2, 7 smaller parts

async function takeBackWaiting(page: Page) {
  await page.waitForTimeout(4000);
  const ids = await page.locator('[data-delete-sub]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.deleteSub));
  for (const id of ids) await page.evaluate(async ({ fn, id }) => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    await fetch(fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'posuk-student-delete', submissionId: id }) });
  }, { fn: FN, id });
  if (ids.length) await page.reload({ waitUntil: 'domcontentloaded' });
}

// Nothing (like the Report a bug button, which moves out of the way by itself) stays on a part's words or play button.
async function nothingOnTop(page: Page) {
  await page.waitForTimeout(900);
  expect(await page.locator('.gm-part').evaluateAll(els => els.flatMap(el => ['.gm-part-n', '.gm-part-he', '.gm-part-play'].map(q => {
    const box = el.closest('.gp-body')!.getBoundingClientRect(), r = el.querySelector(q)!.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    if (y < Math.max(0, box.top) || y > Math.min(innerHeight, box.bottom)) return '';   // scrolled out of the list
    const top = document.elementFromPoint(x, y);
    return top && el.contains(top) ? '' : `row ${el.getAttribute('data-partrow')} ${q} is under ${top ? top.tagName + '#' + top.id : 'nothing'}`;
  }).filter(Boolean)))).toEqual([]);
}
test('teacher: an earlier recording in parts has one row per part, top to bottom, and each plays by itself', async ({ browser }) => {
  const tp = await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  await openPosuk(page, SITE, 23, POSUK).catch(() => undefined);   // no recorder while an old one waits for a teacher
  await takeBackWaiting(page);
  await wholePosuk(page);
  await page.locator('#smallOnBtn').click();
  const words = await partTexts(page);
  expect(words.length).toBe(7);
  for (let i = 0; i < words.length; i++) await recordPart(page, i);
  page.once('dialog', d => d.accept());
  await page.locator('#combinedSubmitBtn').click();
  await expect(page.locator('#combinedStateBox')).toContainText(/sent this to your teacher/i, { timeout: 60000 });
  await page.context().close();

  // still waiting: the marking card is as it was
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  const card = tp.locator('#gradeWaiting .wt-card').filter({ hasText: 'Test Student A1' }).filter({ hasText: new RegExp(`Posuk ${POSUK}(?!\\d)`) });
  await expect(card).toHaveCount(1, { timeout: 60000 });
  await card.locator('.wt-grade').click();
  const waiting = tp.locator('.gm-open .grade-card').first();
  await expect(waiting.locator('.gm-player audio')).toHaveCount(7);
  await expect(waiting.locator('.gm-part')).toHaveCount(0);
  await waiting.locator('[data-pts="7"]').click();
  await expect(waiting.locator('[data-field="msg"]')).toContainText(/Saved 7\/10/, { timeout: 30000 });

  // now it is an earlier recording
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  const item = tp.locator('#gradeEarlier .gm-item').filter({ hasText: 'Test Student A1' }).filter({ has: tp.locator('.gm-ref', { hasText: new RegExp(`Posuk ${POSUK}$`) }) }).first();   // newest first
  await item.waitFor({ state: 'attached', timeout: 60000 });
  await item.evaluate(e => { const d = e.closest('details'); if (d) d.open = true; });
  await item.locator('[data-row]').click();
  const rows = item.locator('.gm-part');
  await expect(rows).toHaveCount(7);
  expect((await rows.locator('.gm-part-n').allTextContents())).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  expect((await rows.locator('.gm-part-he').allTextContents()).map(bare)).toEqual(words);
  for (const [name, width, height] of [['laptop', 1366, 768], ['chromebook', 1093, 614], ['narrow', 700, 900], ['phone', 390, 844]] as const) {
    await tp.setViewportSize({ width, height });
    const boxes = await rows.evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(), b = (q: string) => e.querySelector(q)!.getBoundingClientRect(); return { l: r.left, t: r.top, b: r.bottom, r: r.right, nr: b('.gm-part-len').right, hl: b('.gm-part-he').left, hr: b('.gm-part-he').right, pl: b('.gm-part-play').left, pr: b('.gm-part-play').right }; }));
    boxes.forEach((b, i) => {
      if (i) { expect(b.t).toBeGreaterThanOrEqual(boxes[i - 1].b); expect(Math.abs(b.l - boxes[0].l)).toBeLessThan(2); }
      expect(b.nr).toBeLessThanOrEqual(b.hl + 1); expect(b.hr).toBeLessThanOrEqual(b.pl + 1); expect(b.pr).toBeLessThanOrEqual(b.r + 1);
    });
    await item.locator('.gm-parts').evaluate(e => e.scrollIntoView({ block: 'center' }));
    await nothingOnTop(tp);
    await shot(tp, `earlier-1-${name}`);
  }
  await tp.setViewportSize({ width: 1366, height: 768 });
  expect(await overlapsAtEverySize(tp)).toEqual([]);
  await tp.setViewportSize({ width: 1366, height: 768 });

  await item.locator('.gm-parts').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await nothingOnTop(tp);
  // part 3 alone: only its row is marked, and it stops at its own end
  await expect.poll(() => item.locator('audio').evaluateAll(a => a.every((x: any) => x.readyState >= 1)), { timeout: 60000 }).toBe(true);
  await item.locator('audio').evaluateAll(as => { (window as any).__played = []; as.forEach((a: any, i) => { a.muted = true; a.addEventListener('play', () => (window as any).__played.push(i + 1)); }); });
  await rows.nth(2).locator('[data-partplay]').click();
  await expect(rows.nth(2)).toHaveClass(/is-playing/, { timeout: 15000 });
  await expect(item.locator('.gm-part.is-playing')).toHaveCount(1);
  await shot(tp, 'earlier-2-part-3-playing-by-itself');
  await expect(item.locator('.gm-part.is-playing')).toHaveCount(0, { timeout: 20000 });
  await tp.waitForTimeout(1500);
  expect(await tp.evaluate(() => (window as any).__played)).toEqual([3]);
  // starting another part stops the first
  await rows.nth(4).locator('[data-partplay]').click();
  await expect(rows.nth(4)).toHaveClass(/is-playing/, { timeout: 15000 });
  await rows.nth(1).locator('[data-partplay]').click();
  await expect(rows.nth(1)).toHaveClass(/is-playing/, { timeout: 15000 });
  await expect(item.locator('.gm-part.is-playing')).toHaveCount(1);
  await expect(item.locator('.gm-part.is-playing')).toHaveCount(0, { timeout: 20000 });
  // the big play button still goes through all of them, from part 1
  await tp.evaluate(() => { (window as any).__played = []; });
  await item.locator('[data-play]').click();
  await expect(rows.nth(1)).toHaveClass(/is-playing/, { timeout: 20000 });
  expect(await tp.evaluate(() => (window as any).__played)).toEqual([1, 2]);
  await item.locator('[data-play]').click();
  await expect(item.locator('.gm-part.is-playing')).toHaveCount(0);
  await tp.context().close();
});
