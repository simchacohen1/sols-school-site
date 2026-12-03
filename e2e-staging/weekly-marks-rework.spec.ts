import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly marks -> Nigri page: week buttons with a clear week label, editable "what will be created" fields with the right
// defaults that are remembered, and (when a boy has a score) a click-through breakdown. Sending is off on staging.
//   FTT_WM_PREVIEW = staging preview address
const SITE = String(process.env.FTT_WM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WM_SHOTS || path.join('staging-results', 'weekly-marks-rework');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT VERIFIED: set FTT_WM_PREVIEW and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

const TITLE = /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \u2013 [A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}$/;

test('weekly marks page: week buttons, editable Nigri fields with defaults, remembered choices, breakdown', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => undefined));
  try {
    await page.addInitScript(() => { (window as any).__WEEKLY_NIGRI_TEST__ = {}; }); // lets the test load a sample week
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/sync-to-nigri/weekly-marks.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#wpnBox button[data-week]', { timeout: 60000 });

    // Week buttons and a clear week label
    for (const label of ['This week', 'Last week', 'Week before']) await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    await expect(page.locator('#wpnDate')).toBeVisible();
    const titles: string[] = [];
    for (const key of ['last', 'before', 'last']) {
      await page.locator('#wpnBox button[data-week="' + key + '"]').click();
      await expect(page.locator('#wpnBox button[data-week="' + key + '"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#wpnWeekTitle')).toHaveText(TITLE);
      titles.push((await page.locator('#wpnWeekTitle').textContent()) || '');
      await page.waitForSelector('.wpn-form', { timeout: 30000 });
    }
    expect(titles[0], 'Last week and Week before are different weeks').not.toBe(titles[1]);
    expect(titles[0]).toBe(titles[2]);
    await page.screenshot({ path: path.join(SHOTS, '1-week-buttons-and-title.png') });

    // What will be created on Nigri: all fields, with the agreed defaults
    const form = (kind: string) => page.locator('.wpn-form[data-kind="' + kind + '"]');
    for (const [kind, topic] of [['posuk', 'Chumash Translation'], ['chidon', 'Chumash Comprehension'], ['rashi', 'Chumash-Rashi']]) {
      const f = form(kind);
      await expect(f.locator('[data-f="topic"]')).toHaveValue(topic);
      await expect(f.locator('[data-f="type"]')).toHaveValue('classwork');
      await expect(f.locator('[data-f="class_section"]')).not.toHaveValue('');
      await expect(f.locator('[data-f="subject"]')).toBeVisible();
      await expect(f.locator('[data-f="test_name"]')).toHaveValue(/week of \d{4}-\d{2}-\d{2}$/);
      await expect(f.locator('[data-f="date"]')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
      expect(await f.locator('[data-f="type"] option').allTextContents()).toEqual(['Quiz', 'Test / Project', 'Classwork', 'Homework']);
    }
    await form('posuk').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, '2-what-will-be-created.png') });

    // Remembered per class and tool: change Posuk Practice, come back to the page, it is still changed; the other tools are not
    await form('posuk').locator('[data-f="topic"]').fill('Chumash');
    await form('posuk').locator('[data-f="type"]').selectOption('quiz');
    await form('posuk').locator('[data-f="subject"]').fill('Chumash');
    await form('posuk').locator('[data-f="topic"]').dispatchEvent('change');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.wpn-form', { timeout: 60000 });
    await expect(form('posuk').locator('[data-f="topic"]')).toHaveValue('Chumash');
    await expect(form('posuk').locator('[data-f="type"]')).toHaveValue('quiz');
    await expect(form('posuk').locator('[data-f="subject"]')).toHaveValue('Chumash');
    await expect(form('chidon').locator('[data-f="topic"]')).toHaveValue('Chumash Comprehension');
    await expect(form('chidon').locator('[data-f="type"]')).toHaveValue('classwork');
    await page.screenshot({ path: path.join(SHOTS, '3-choices-remembered.png') });
    // put the defaults back so later runs start clean
    await form('posuk').locator('[data-f="topic"]').fill('Chumash Translation');
    await form('posuk').locator('[data-f="type"]').selectOption('classwork');
    await form('posuk').locator('[data-f="subject"]').fill('');
    await form('posuk').locator('[data-f="subject"]').dispatchEvent('change');

    // Score breakdown: load a sample week with real-shaped results (staging has no graded work), then click a score.
    await page.evaluate(() => {
      const C = (window as any).WeeklyPracticeMarks, t = (window as any).__WEEKLY_NIGRI_TEST__;
      const range = C.weekRange('2026-11-18'), at = range.from + 3600000;
      const result = C.collectStudent({
        submissions: { a: { status: 'scored', score: 8, gradedAt: at, title: 'Bereishis 1:1' }, b: { status: 'scored', score: 10, gradedAt: at + 86400000, title: 'Bereishis 1:5' } },
        attempts: {}, rashi: [{ grade: 70, weight: 10, gradedAt: at }, { grade: 90, weight: 30, gradedAt: at + 1 }]
      }, range);
      const fields: any = {}; C.KIND_ORDER.forEach((k: string) => { fields[k] = C.defaultFields(k, range, 'Staging test class'); });
      t.loadState({ cls: 'test', range, rows: [{ sid: 'x', id: 'x', name: 'Sample Boy', result }], nigriNames: { x: 'Sample Boy' }, pending: [], unmatched: [], sent: {}, rashiError: '', fields });
    });
    const score = page.locator('button.wpn-score').first();
    await expect(score).toBeVisible();
    await score.click();
    await expect(page.locator('#wpnBreakdown')).toBeVisible();
    await expect(page.locator('#wpnBreakdown')).toContainText('2 results counted');
    await expect(page.locator('#wpnBreakdown')).toContainText('Bereishis 1:1');
    await expect(page.locator('#wpnBreakdown')).toContainText('Sun Nov 15');
    await page.screenshot({ path: path.join(SHOTS, '4-score-breakdown.png') });
    await page.locator('button.wpn-score').nth(1).click();
    await expect(page.locator('#wpnBreakdown')).toContainText('letters');
    await page.locator('#wpnBdClose').click();
    await expect(page.locator('#wpnBreakdown')).toBeHidden();
  } finally {
    await ctx.close();
  }
});
