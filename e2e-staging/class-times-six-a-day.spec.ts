import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// PR #1441: every class may have up to 6 class times a day (slots a to f; was a to c outside B3). A fictional teacher of this run's OWN
// temporary class adds 6 times on Monday on the Class times page, saves, reloads, and sees all 6 again; the database holds a to f.
// Needs the PR's rules on the staging database (slot a-f): with the old rules the save of the 4th to 6th time is refused.
const SITE = String(process.env.FTT_SIXTIMES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SIXTIMES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_SIXTIMES_CLASS || '');
const SHOTS = process.env.FTT_SIXTIMES_SHOTS || path.join('staging-results', 'sixtimes-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const TIMES = [['08:00', '08:40'], ['09:00', '09:40'], ['10:00', '10:40'], ['11:00', '11:40'], ['12:00', '12:40'], ['13:00', '13:40']];

test.setTimeout(5 * 60 * 1000);
test.use({ actionTimeout: 30000, viewport: { width: 1366, height: 768 } });
test.skip(!SITE || !/^TEST-/.test(CLASS) || !teacherAccount, 'NOT VERIFIED: set FTT_SIXTIMES_PREVIEW, FTT_SIXTIMES_CLASS (a temporary TEST- class) and the fictional staging credentials');

let ctx: BrowserContext, page: Page, watch: PageWatch;
const shot = (name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const monday = (i: number, end: 'starts' | 'ends') => page.getByLabel(`Monday meeting ${i} ${end}`, { exact: true });
const open = async () => {
  await page.goto(`${SITE}/class-schedule.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#title')).toContainText('Class times · ', { timeout: 60000 });
  await expect(page.locator(`#list button[data-class-id="${CLASS}"]`)).toHaveClass(/(none|times)/, { timeout: 60000 });
};

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext(); page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  watch = await watchPage(page);
  await signInAdult(page, teacherAccount, SITE);
});
test.afterAll(async () => { await ctx?.close(); });

test('a teacher saves 6 class times on Monday and all 6 are there after a reload', async () => {
  await open();
  await expect(page.locator('#explain')).toContainText('up to 6 times a day');
  for (let i = 0; i < TIMES.length; i++) {
    await page.getByRole('button', { name: 'Add a meeting on Monday' }).click();
    await monday(i + 1, 'starts').fill(TIMES[i][0]);
    await monday(i + 1, 'ends').fill(TIMES[i][1]);
  }
  await expect(page.getByRole('button', { name: 'Add a meeting on Monday' })).toHaveCount(0);   // 6 is the most
  await expect(page.locator('#now')).not.toHaveClass(/bad/);
  await shot('01-six-monday-times-typed');
  await page.locator('#save').click();
  await expect(page.locator('#status')).toContainText('Saved.', { timeout: 30000 });
  await shot('02-six-monday-times-saved');

  const saved = await page.evaluate(async p => (await (window as any).firebase.database().ref(p).once('value')).val(),
    `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/schedule/days/mon`);
  expect(Object.keys(saved || {}).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await open();
  for (let i = 0; i < TIMES.length; i++) {
    await expect(monday(i + 1, 'starts')).toHaveValue(TIMES[i][0], { timeout: 30000 });
    await expect(monday(i + 1, 'ends')).toHaveValue(TIMES[i][1]);
  }
  await expect(monday(7, 'starts')).toHaveCount(0);
  await shot('03-six-monday-times-after-reload');
  expect(watch.pageErrors).toEqual([]);
  expect(watch.productionRequests).toEqual([]);
});
