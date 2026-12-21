import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Nigri Sync attendance page: after a refresh the page shows what was SAVED for the class + date (a boy saved absent
// stays Absent in every period, saved ratings come back), keeps UNSAVED changes, and never mixes two classes' drafts.
// Runs on a preview channel of fun-torah-tools-staging with the fictional owner account only. The Nigri service is
// stubbed in the browser (nothing reaches it). Daily Points are saved on an old test date and removed at the end
// (balances put back), also when the test fails.
//   FTT_NIGRI_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_NIGRI_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NIGRI_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_NIGRI_SHOTS || path.join('staging-results', 'nigri-attendance-restore-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'Needs FTT_NIGRI_PREVIEW and the fictional staging credentials file.');
test.setTimeout(300000);

// An old date no real class uses, different on each run.
const DATE = `2020-02-${String(10 + Math.floor(Math.random() * 18)).padStart(2, '0')}`;
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const row = (page: Page, i: number) => page.locator(`#studentList .student-row[data-row="${i}"]`);
const period = (page: Page, i: number, key: string) => row(page, i).locator(`select.period-select[data-period="${key}"]`);
const PERIODS = ['davening', 'class1', 'class2', 'class3'];

async function openAttendance(page: Page) {
  await page.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#attendanceChoice').waitFor({ state: 'visible', timeout: 60000 });
  await page.locator('#attendanceChoice').click();
  await page.locator('#studentList .student-row').first().waitFor({ timeout: 30000 });
  await page.locator('#dateInput').fill(DATE);
  await page.locator('#dateInput').dispatchEvent('change');
  // Student Rewards loaded for this date: the rating boxes are there.
  await page.locator('#studentList select.rating').first().waitFor({ timeout: 60000 });
}

test('Attendance page loads the saved day, keeps unsaved changes, and keeps classes apart', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  await ctx.route(/staging-disabled\.invalid/, route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: '{"status":"success","detail":["(stub)"]}' }));
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: owner!.email, password: owner!.password });
  await page.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.removeItem('syncToNigriDrafts'); } catch (e) {} });

  let saved: { classId: string; sids: string[] } | null = null;
  try {
    await openAttendance(page);
    const matched = await page.locator('#studentList .student-row').evaluateAll(els => els.filter(e => e.querySelector('select.rating')).map(e => Number((e as HTMLElement).dataset.row)));
    expect(matched.length, 'at least two boys matched to Student Rewards').toBeGreaterThanOrEqual(2);
    const [a, b] = matched;
    // Boy A absent all day; boy B Excellent in the first category.
    for (const key of PERIODS) await period(page, a, key).selectOption('absent');
    await row(page, b).locator('select.rating').first().selectOption('Excellent');
    await page.locator('#dpBtn').click();
    await expect(page.locator('#dpStatus')).toContainText('Daily Points saved', { timeout: 60000 });
    saved = await page.evaluate(() => { const w = window as any; return { classId: w.eval('dp.classId'), sids: w.eval('rows').map((r: any) => r.sid).filter(Boolean) }; });
    await expect(row(page, a)).toContainText('(absent)');
    await shot(page, '01-saved-boy-absent-and-excellent');

    // Refresh with NO draft in this browser (as after a Nigri sync, or on another computer): the saved day comes back.
    await page.evaluate(() => localStorage.removeItem('syncToNigriDrafts'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openAttendance(page);
    await expect(row(page, a)).toContainText('Saved: 0 pts (absent)');
    for (const key of PERIODS) await expect(period(page, a, key)).toHaveValue('absent');
    await expect(row(page, b).locator('select.rating').first()).toHaveValue('Excellent');
    await shot(page, '02-after-refresh-saved-absent-boy-still-absent');

    // Unsaved changes: boy B late in Class 2 and Fair in the first category, then refresh.
    await period(page, b, 'class2').selectOption('late');
    await row(page, b).locator('input.late-minutes-input[data-period="class2"]').fill('7');
    await row(page, b).locator('select.rating').first().selectOption('Fair');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openAttendance(page);
    await expect(period(page, b, 'class2')).toHaveValue('late');
    await expect(row(page, b).locator('input.late-minutes-input[data-period="class2"]')).toHaveValue('7');
    await expect(row(page, b).locator('select.rating').first()).toHaveValue('Fair');
    for (const key of PERIODS) await expect(period(page, a, key)).toHaveValue('absent');
    await expect(page.locator('#status')).toContainText('Restored your unsaved changes');
    await shot(page, '03-after-refresh-unsaved-late-and-fair-kept');

    // A second fictional class: its rows do not pick up the first class's changes, and switching back keeps them.
    await page.evaluate(() => {
      (window as any).eval('ROSTERS["Test Class Beis"] = ["Test Student B1", "Test Student B2"]');
      const o = document.createElement('option'); o.value = o.textContent = 'Test Class Beis';
      document.getElementById('classSelect')!.appendChild(o);
    });
    const first = await page.locator('#classSelect').inputValue();
    await page.locator('#classSelect').selectOption('Test Class Beis');
    await page.locator('#studentList .student-row').first().waitFor();
    const beisValues = await page.locator('#studentList select.period-select').evaluateAll(els => els.map((e: any) => e.value));
    expect(beisValues.every(v => v === 'present')).toBe(true);
    await shot(page, '04-other-class-not-mixed');
    await page.locator('#classSelect').selectOption(first);
    await page.locator('#studentList select.rating').first().waitFor({ timeout: 60000 });
    await expect(period(page, b, 'class2')).toHaveValue('late');
    for (const key of PERIODS) await expect(period(page, a, key)).toHaveValue('absent');
    await shot(page, '05-back-on-first-class-changes-kept');

    // "Reset to saved" drops the unsaved changes and shows the saved day again.
    await expect(page.locator('#resetBtn')).toHaveText('Reset to saved');
    await page.locator('#resetBtn').click();
    await page.locator('#studentList select.rating').first().waitFor({ timeout: 60000 });
    await expect(period(page, b, 'class2')).toHaveValue('present');
    await expect(row(page, b).locator('select.rating').first()).toHaveValue('Excellent');
    for (const key of PERIODS) await expect(period(page, a, key)).toHaveValue('absent');
    await shot(page, '06-reset-to-saved');
  } finally {
    // Remove the test date's Daily Points and put the balances back.
    if (saved) await page.evaluate(async ({ classId, sids, date }) => {
      const db = (window as any).firebase.database(), R = 'studentRewards';
      for (const sid of sids) {
        const day = `${sid}/${classId}/${date}`;
        const award = (await db.ref(`${R}/dailyAwards/${day}`).once('value')).val();
        const pts = Number((award && award.points) || 0);
        if (pts) await db.ref(`${R}/students/${sid}/rewardBalance`).transaction((cur: any) => Math.max(0, Number(cur || 0) - pts));
        await db.ref().update({ [`${R}/dailyAwards/${day}`]: null, [`${R}/dailyRatings/${day}`]: null, [`${R}/dailyAttendance/${day}`]: null });
      }
    }, { classId: saved.classId, sids: saved.sids, date: DATE }).catch(e => console.log('cleanup failed: ' + e));
    await page.evaluate(() => localStorage.removeItem('syncToNigriDrafts')).catch(() => {});
    await ctx.close();
  }
});
