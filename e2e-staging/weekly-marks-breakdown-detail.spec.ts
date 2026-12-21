import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly marks -> Nigri: click a score and every line says exactly what it was (perek and posuk, which Chidon, which Rashi) and
// opens that recording or result. A sample week with made-up boys and results is loaded into the page (staging has no graded work).
//   FTT_WD_PREVIEW = staging preview address

const SITE = String(process.env.FTT_WD_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WD_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WD_SHOTS || path.join('staging-results', 'weekly-marks-breakdown-detail');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT VERIFIED: set FTT_WD_PREVIEW and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

test('breakdown lines name the perek/posuk, the Chidon and the Rashi, and open the recording or result', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => undefined));
  try {
    await page.addInitScript(() => { (window as any).__WEEKLY_NIGRI_TEST__ = {}; });
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/sync-to-nigri/weekly-marks.html?class=TEST-DETAIL', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#wpnBox button[data-week]', { timeout: 60000 });
    // The page opens last week by itself; wait for that first preview to finish so it cannot replace the sample below.
    await page.waitForSelector('#wpnOut table', { timeout: 90000 });
    await page.evaluate(() => {
      const C = (window as any).WeeklyPracticeMarks, t = (window as any).__WEEKLY_NIGRI_TEST__;
      const range = C.weekRange('2026-11-18'), at = range.from + 3600000;
      const result = C.collectStudent({
        submissions: {
          a: { id: 'subAAA', status: 'scored', score: 8, gradedAt: at, sefer: 'Bereishis', perek: 24, startPosuk: 3, endPosuk: 5 },
          b: { id: 'subBBB', status: 'scored', score: 10, gradedAt: at + 86400000, sefer: 'Bereishis', perek: 25, startPosuk: 1, endPosuk: 1 } },
        attempts: { ChayeiSarah_24_10: { x: { comprehensionScore: 90, timestamp: at } }, Toldos_25_20: { y: { comprehensionScore: 70, timestamp: at + 5 } } },
        rashi: [{ grade: 90, weight: 30, gradedAt: at, sectionLabel: 'Vayeira · Section 2', requestId: 'reqRASHI1' }]
      }, range);
      const fields: any = {}; C.KIND_ORDER.forEach((k: string) => { fields[k] = C.defaultFields(k, range, 'Staging test class'); });
      t.loadState({ cls: 'test', range, rows: [{ sid: 'x', id: 'studentX', name: 'Sample Boy', result }], nigriNames: { x: 'Sample Boy' }, pending: [], unmatched: [], sent: {}, rashiError: '', fields });
    });

    // Posuk Practice: each line is a perek and posuk, never just "recording"
    await page.locator('button.wpn-score[data-bd="0:posuk"]').click();
    const bd = page.locator('#wpnBreakdown');
    await expect(bd).toBeVisible();
    await expect(bd).toContainText('Bereishis · Perek 24 · Pasuk 3–5');
    await expect(bd).toContainText('Bereishis · Perek 25 · Pasuk 1');
    await expect(bd).not.toContainText('Posuk Practice recording');
    const posukLinks = bd.locator('a.wpn-open');
    await expect(posukLinks).toHaveCount(2);
    expect(await posukLinks.first().getAttribute('href')).toBe('../record_pesukim/teacher.html?view=marking&open=studentX%7CsubAAA');
    await page.screenshot({ path: path.join(SHOTS, '1-posuk-lines-say-which-posuk.png') });

    // Chidon: which Chidon
    await page.locator('button.wpn-score[data-bd="0:chidon"]').click();
    await expect(bd).toContainText('Chidon · Chayei Sarah · Perek 24 · Pasuk 10');
    await expect(bd).toContainText('Chidon · Toldos · Perek 25 · Pasuk 20');
    expect(await bd.locator('a.wpn-open').first().getAttribute('href')).toMatch(/^\.\.\/record_pesukim\/teacher\.html\?class=TEST-DETAIL&student=studentX&posuk=[A-Za-z]+_\d+_\d+&tab=comprehension$/);
    await page.screenshot({ path: path.join(SHOTS, '2-chidon-lines-say-which-chidon.png') });

    // Rashi: which Rashi
    await page.locator('button.wpn-score[data-bd="0:rashi"]').click();
    await expect(bd).toContainText('Rashi reading · Vayeira · Section 2 (30 letters)');
    expect(await bd.locator('a.wpn-open').first().getAttribute('href')).toBe('../rashi-letters/teacher.html?class=TEST-DETAIL&open=reqRASHI1');
    await page.screenshot({ path: path.join(SHOTS, '3-rashi-line-says-which-rashi.png') });

    // Clicking a Posuk line opens the marking page on that recording (the page reads the link and holds the recording to open)
    await page.locator('button.wpn-score[data-bd="0:posuk"]').click();
    const [popup] = await Promise.all([ctx.waitForEvent('page'), bd.locator('a.wpn-open').first().click()]);
    await popup.waitForLoadState('domcontentloaded');
    expect(popup.url()).toContain('/record_pesukim/teacher.html?view=marking&open=studentX%7CsubAAA');
    expect(await popup.evaluate(() => (window as any).eval('gradeView.openKey'))).toBe('studentX|subAAA');
    await popup.close();
  } finally {
    await ctx.close();
  }
});
