import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Weekly Quiz teacher dashboard: the tab counts under "My quizzes" must be right as soon as the page loads,
// without clicking any tab. Fictional staging accounts only, on a preview channel of fun-torah-tools-staging.
//   FTT_LIBRARY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_TAB_COUNTS_CLASS=<your own temporary test class id, from scripts/staging-test-class.mjs create --teacher <uid>>
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_LIBRARY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LIBRARY_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = process.env.FTT_TAB_COUNTS_CLASS || '';
const SHOTS = process.env.FTT_TAB_COUNTS_SHOTS || path.join('staging-results', 'quiz-tab-counts-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const alef = creds?.adultAccounts.find(a => a.classId === 'TEST-ALEF' && a.role === 'teacher');
test.skip(!SITE || !alef || !CLASS, 'Needs FTT_LIBRARY_PREVIEW, FTT_TAB_COUNTS_CLASS and the fictional staging credentials file.');
test.setTimeout(5 * 60 * 1000);

const KEYS = ['Current', 'Given', 'Past', 'Drafts', 'Library'] as const;
const counts = (page: Page) => page.evaluate(ks => Object.fromEntries(ks.map(k => [k, document.getElementById('quizCount' + k)?.textContent || ''])), [...KEYS]);

test('tab counts are correct on first load, before any tab is clicked', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 950 } });
  const page = await ctx.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, alef!);
  await page.goto(SITE + '/weekly-quiz/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#mainContent')).not.toHaveClass(/hidden/, { timeout: 60000 });
  await page.locator('#tabSetup').click();

  // Truth, read straight from the database.
  const truth = await page.evaluate(async () => {
    const db = (window as any).firebase.database();
    const lib = (await db.ref('b3Quiz/library').once('value')).val() || {};
    return { library: Object.keys(lib).length };
  });
  expect(truth.library).toBeGreaterThan(0);

  // Without clicking anything, the School Library count must reach the real number.
  await expect(page.locator('#quizCountLibrary')).toHaveText(String(truth.library), { timeout: 30000 });
  const first = await counts(page);
  await page.screenshot({ path: path.join(SHOTS, '01-counts-on-first-load-no-click.png') });

  // Clicking every tab must not change any count.
  for (const k of KEYS) { await page.locator('#quizTab' + k).click(); await page.waitForTimeout(1500); }
  await page.locator('#quizTabCurrent').click();
  await page.waitForTimeout(500);
  expect(await counts(page)).toEqual(first);
  await page.screenshot({ path: path.join(SHOTS, '02-counts-unchanged-after-visiting-every-tab.png') });
});
