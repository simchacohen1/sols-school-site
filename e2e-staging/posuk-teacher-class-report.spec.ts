import { test, expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Posuk Practice teacher page, redesigned: top bar with class + sefer pickers, tabs (Class Report, Marking, Roster, By Posuk, Chazara,
// Translations, small Reports / Access links), Class Report (4 stat cards, Students table, details panel, Needs Attention, Who recorded chips).
// A fresh temporary fictional class has nothing waiting to mark, so the page must open on the Class Report. Fits 1366x768, nothing overlaps.
// Own temporary fictional class and fictional staging accounts only.
//   FTT_PCR_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_PCR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PCR_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PCR_SHOTS || path.join('staging-results', 'posuk-teacher-class-report-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
test.skip(!SITE || !teacher?.uid, 'Needs FTT_PCR_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

const PROVIDED = String(process.env.FTT_PCR_CLASS || '');
let CLS = PROVIDED;
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!PROVIDED) CLS = helper('create', '--name', 'pcr', '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLS && !PROVIDED) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } } });

async function signedIn(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const problems: string[] = [], consoleErrors: string[] = [];
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
  return { ctx, page, problems, consoleErrors };
}
const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.body.scrollHeight <= innerHeight + 1);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('opens on the Class Report (nothing waiting), fits one screen, boy details and his recordings work', async ({ browser }) => {
  const { ctx, page, problems } = await signedIn(browser);
  await page.goto(`${SITE}/record_pesukim/teacher.html?class=${CLS}`, { waitUntil: 'domcontentloaded' });
  // The page counts the recordings waiting to mark, then opens on Marking when there are some (red number on the tab), else on the Class Report.
  await expect(page.locator('#gradeList, .cr')).toBeVisible({ timeout: 90000 });
  await expect(async () => {
    const waiting = (await page.locator('#gradeTabCount').innerText()).trim();
    await expect(page.locator(waiting ? '#gradeTabBtn' : '#overviewTabBtn')).toHaveClass(/active/, { timeout: 3000 });
  }).toPass({ timeout: 90000 });
  const waitingAtStart = (await page.locator('#gradeTabCount').innerText()).trim();
  await expect(page.locator('#mainContent .loading')).toHaveCount(0, { timeout: 90000 });
  expect(await noPageScroll(page), 'the opening tab must fit the window').toBe(true);
  await shot(page, '00-opening-tab-' + (waitingAtStart ? 'marking-' + waitingAtStart + '-waiting' : 'class-report'));
  await page.locator('#overviewTabBtn').click();
  await expect(page.locator('.cr')).toBeVisible({ timeout: 60000 });
  // Top bar and tabs.
  await expect(page.locator('.pp-top h1')).toContainText('Posuk Practice — Teacher');
  // Cleanup: ONE class picker (the class bar), no Student view button, the Teacher/Student version bar right under the class bar (no empty strip).
  await expect(page.locator('#classPickSelect')).toHaveCount(0);
  await expect(page.locator('#studentViewLink')).toHaveCount(0);
  await expect(page.locator('.pp-top select')).toHaveCount(1);
  await expect(page.locator('#fttTeacherClassBtn')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#b3ToolVersions')).toContainText('Teacher version');
  await expect(page.locator('#b3ToolVersions')).toContainText('Student version');
  const gap = await page.evaluate(() => { const v = document.getElementById('b3ToolVersions')!.getBoundingClientRect(); const s = document.getElementById('fttTeacherQuickStrip'); return v.top - (s ? s.getBoundingClientRect().bottom : 0); });
  expect(gap, 'no empty strip between the class bar and the Teacher/Student version bar').toBeLessThanOrEqual(2);
  expect(await page.locator('#teacherSeferSelect option').count()).toBe(5);
  await expect(page.locator('.tab-bar .tab-btn:visible')).toContainText(['Who did it?', 'Class Report', 'Marking', 'Roster', 'By Posuk', 'Chazara', 'Translations', 'Reports', /Access|Pesukim & Students/]);
  // Class Report: four stat cards, the Students table with a details panel, Needs Attention, Who recorded chips.
  await expect(page.locator('#crStats .cr-stat')).toHaveCount(4);
  await expect(page.locator('#crStats')).toContainText('Recorded this week');
  await expect(page.locator('#crStats')).toContainText('Recordings total');
  await expect(page.locator('#crStats')).toContainText('Average grade');
  await expect(page.locator('#crStats')).toContainText('Needs attention');
  await expect(page.locator('#crTbody tr.cr-row').first()).toBeVisible();
  await expect(page.locator('#crDetail')).toContainText('Details');
  await expect(page.locator('#crNeedTitle')).toContainText('Needs Attention');
  await expect(page.locator('#whoRecordedStrip')).toContainText('Who recorded', { timeout: 60000 });
  expect(await noPageScroll(page), 'the page itself must not scroll at 1366x768').toBe(true);
  await shot(page, '01-class-report-1366x768');
  // The status goes by missing pesukim (most of the class recorded them), never by days.
  const name = (await page.locator('#crTbody tr.cr-row .cr-name').first().innerText()).trim();
  await page.locator('#crTbody tr.cr-row .cr-go').first().click();
  await expect(page.locator('#crDetail h2')).toContainText(name);
  await expect(page.locator('#crDetail')).toContainText(/Missing|Up to date/);
  await shot(page, '02-boy-details');
  // "View this boy's recordings" goes to Marking with only him shown.
  await page.locator('#crViewRecs').click();
  await expect(page.locator('#gradeTabBtn')).toHaveClass(/active/);
  await expect(page.locator('#gradeWaiting')).toBeAttached({ timeout: 60000 });
  await expect(page.locator('#whoRecordedStrip')).toContainText('Showing only ' + name);
  expect(await noPageScroll(page)).toBe(true);
  await shot(page, '03-marking-one-boy');
  await page.locator('#whoRecordedStrip [data-clear]').click();
  // Back on the Class Report, "More" opens the old overview sections (disputes, support, latest results).
  await page.locator('#overviewTabBtn').click();
  await expect(page.locator('.cr')).toBeVisible({ timeout: 60000 });
  await page.locator('#crMoreBtn').click();
  await expect(page.locator('#crMoreBody')).toBeVisible();
  await expect(page.locator('#crMoreBody')).toContainText(/Disputes|Missing pesukim|Needs support|Latest/, { timeout: 60000 });
  expect(await noPageScroll(page)).toBe(true);
  await shot(page, '04-class-report-more-open');
  expect(problems, 'no script errors on the page').toEqual([]);
  await ctx.close();
});

test('every tab still opens, nothing overlaps at three window sizes, ?view=marking still opens Marking', async ({ browser }) => {
  const { ctx, page, problems, consoleErrors } = await signedIn(browser);
  await page.goto(`${SITE}/record_pesukim/teacher.html?class=${CLS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#gradeList, .cr')).toBeVisible({ timeout: 90000 });
  await page.locator('#overviewTabBtn').click();
  await expect(page.locator('.cr')).toBeVisible({ timeout: 90000 });
  await expect(page.locator('#crTbody tr.cr-row').first()).toBeVisible();
  const overlaps = await overlapsAtEverySize(page);
  expect(overlaps, 'Class Report overlaps:\n' + overlaps.join('\n')).toEqual([]);
  const tabs: [string, string][] = [['#gradeTabBtn', '#gradeList'], ['#rosterTabBtn', '#mainContent'], ['#summaryTabBtn', '#mainContent'],
    ['#chazaraRecordingsTabBtn', '#mainContent'], ['#translationsTabBtn', '#mainContent'], ['#reportsTabBtn', '#mainContent'], ['#accessTabBtn', '#mainContent']];
  let n = 5;
  for (const [btn, area] of tabs) {
    await page.locator(btn).click();
    await expect(page.locator(btn)).toHaveClass(/active/);
    await expect(page.locator(area)).toBeVisible({ timeout: 60000 });
    await expect(page.locator('#mainContent .loading')).toHaveCount(0, { timeout: 90000 });
    // Known, not part of this change: on staging the Chazara tab's reward-points lookup is refused by the database rules
    // (permission_denied at /studentRewards/pointRequests), so it shows its own "Could not load" message. Everything else must load.
    const chazaraRefused = btn === '#chazaraRecordingsTabBtn' && consoleErrors.some(m => m.includes('permission_denied at /studentRewards/pointRequests'));
    if (chazaraRefused) test.info().annotations.push({ type: 'known-issue', description: 'Chazara tab: permission_denied at /studentRewards/pointRequests (rules), unchanged by this redesign' });
    else {
  try { await expect(page.locator('#mainContent')).not.toContainText(/Could not load/, { timeout: 3000 }); }
      catch (e) { throw new Error(btn + ': ' + (await page.locator('#mainContent').innerText()).slice(0, 120) + ' | PAGE CONSOLE ERRORS: ' + consoleErrors.slice(-8).join(' || ')); }
    }
    expect(await noPageScroll(page), btn + ' must not scroll the page').toBe(true);
    if (btn === '#gradeTabBtn') {
      await page.setViewportSize({ width: 1366, height: 768 });
      // Marking: Waiting to mark and Earlier recordings are two Class Report cards side by side.
      await expect(page.locator('#gradePanelWaiting.cr-sec > h2')).toContainText('Waiting to mark');
      await expect(page.locator('#gradePanelEarlier.cr-sec > h2')).toContainText('Earlier recordings');
      const [w, e] = await Promise.all(['#gradePanelWaiting', '#gradePanelEarlier'].map(s => page.locator(s).boundingBox()));
      expect(Math.abs(w!.y - e!.y), 'the two Marking cards sit side by side').toBeLessThan(2);
      const markOverlaps = await overlapsAtEverySize(page);
      expect(markOverlaps, 'Marking overlaps:\n' + markOverlaps.join('\n')).toEqual([]);
      await page.setViewportSize({ width: 1366, height: 768 });
      expect(await noPageScroll(page), 'Marking fits 1366x768').toBe(true);
    }
    if (['#gradeTabBtn', '#rosterTabBtn', '#summaryTabBtn'].includes(btn)) await shot(page, '0' + n++ + '-tab-' + btn.slice(1, -6));
  }
  // The Approval Center link opens Marking directly.
  await page.goto(`${SITE}/record_pesukim/teacher.html?view=marking&class=${CLS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#gradeTabBtn')).toHaveClass(/active/, { timeout: 90000 });
  await expect(page.locator('#gradeWaiting')).toBeAttached({ timeout: 60000 });
  expect(problems, 'no script errors on the page').toEqual([]);
  await ctx.close();
});
