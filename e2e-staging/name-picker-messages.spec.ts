import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Name Picker Display tab (Dec 8 report: "Open Display" / "Reset this round" did nothing for a teacher): an empty list and a list where
// everyone has been picked each say so in plain words, and Reset always answers. Runs on the 'Staging browser tests' workflow, which makes
// and deletes the temporary class (FTT_NAMEPICKER_CLASS, two fictional boys). Fictional staging teacher only.
//   FTT_NAMEPICKER_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_NAMEPICKER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NAMEPICKER_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_NAMEPICKER_CLASS || '');
const SHOTS = process.env.FTT_NAMEPICKER_SHOTS || path.join('staging-results', 'name-picker-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.email && a.email.startsWith('teacher.alef@')) as any;
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_NAMEPICKER_PREVIEW, FTT_NAMEPICKER_CLASS and the fictional staging credentials');
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test('Name Picker: empty list and everyone picked both say so, Reset answers', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const page = await ctx.newPage();
    page.on('framenavigated', f => { if (f === page.mainFrame()) console.log('NAV', f.url()); });
    await signInAdult(page, teacherAccount, SITE);
    await page.goto(SITE + '/name-picker/index.html?class=' + encodeURIComponent(CLASS), { waitUntil: 'domcontentloaded' });
    // The page asks "Which class?" (once per browser, and again if the page reloads). Pick the temporary class and continue.
    const gate = page.getByRole('button', { name: 'Open this class' });
    const passGate = async (wait: number) => {
      if (!(await gate.waitFor({ state: 'visible', timeout: wait }).then(() => true, () => false))) return;
      const sel = page.locator('select').first();
      await expect.poll(async () => (await sel.locator('option').allTextContents()).length, { timeout: 30000 }).toBeGreaterThan(1);
      await sel.selectOption({ value: CLASS });
      await gate.click();
    };
    await passGate(20000);
    await expect(page.locator('#openDisplayBtn')).toBeVisible({ timeout: 60000 });
    const note = page.locator('#displayFairnessNote');

    // Empty list: Quick list with no names.
    await page.locator('#rosterListButtons button[data-list="custom"]').click();
    await page.locator('#rosterEditor').fill('');
    await page.locator('#rosterEditor').blur();
    await page.locator('#openDisplayBtn').click();
    await expect(note).toContainText('no names in this list yet');
    await expect(page.locator('#spinBtn')).toBeDisabled();
    await shot(page, 'empty-list');

    // A list of two names (the teacher's class list is not offered for the temporary class, so a Quick list stands in): Reset with
    // nothing picked, spin until everyone has had a turn, Reset again.
    await passGate(3000);
    await expect(page.locator('#tabSetupBtn')).toBeVisible({ timeout: 30000 });
    await page.locator('#tabSetupBtn').click();
    await page.locator('#rosterEditor').fill(['Test Boy One', 'Test Boy Two'].join('\n'));
    await page.locator('#rosterEditor').blur();
    await page.locator('#openDisplayBtn').click();
    await expect(page.locator('#resetCycleBtn')).toBeVisible({ timeout: 15000 });
    await page.locator('#resetCycleBtn').click();
    await expect(note).toContainText('Nothing to reset yet');
    await shot(page, 'nothing-to-reset');
    for (let i = 0; i < 6 && !(await note.innerText({ timeout: 10000 })).includes('Everyone has had a turn'); i++) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await passGate(1500);
          await page.locator('#spinBtn').click({ timeout: 8000 });
          await page.locator('#winnerOverlay').waitFor({ state: 'visible', timeout: 40000 });
          await page.locator('#winnerOverlay').click({ timeout: 8000 });
          await expect(page.locator('#spinBtn')).toBeEnabled({ timeout: 10000 });
          break;
        } catch (e) {
          await shot(page, 'stalled-spin-' + i + '-try' + attempt);
          if (attempt === 2) throw e;
        }
      }
    }
    await expect(note).toContainText('Everyone has had a turn this round. The next spin starts a new round.');
    await shot(page, 'everyone-picked');
    await page.locator('#resetCycleBtn').click();
    await expect(note).toHaveText(/Round reset\. (\d+) of \1 still need a turn\./);
    await shot(page, 'round-reset');
  } finally {
    await ctx.close();
  }
});
