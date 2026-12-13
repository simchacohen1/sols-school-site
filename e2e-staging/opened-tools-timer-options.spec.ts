import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// "What can the boys use?" → "Opened tools stay open": Rest of today, 5, 10, 15, 20, 30 min and Custom (the teacher types
// any number of minutes). A teacher browser (1366x768) and one fictional boy, in the run's own temporary class. Run it through
// GitHub Actions ("Staging browser tests"):
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="opened-tools-timer-options.spec.ts"
// The run gives FTT_TIMER_PREVIEW, FTT_TIMER_CLASS and FTT_TIMER_SHOTS. Everything the spec opens lives under that class.
const SITE = String(process.env.FTT_TIMER_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_TIMER_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TIMER_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_TIMER_CLASS must be a temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_TIMER_SHOTS || path.join('staging-results', 'opened-tools-timer-options');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF')[0];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.use({ actionTimeout: 20000 });
test.skip(!SITE || !CLASS || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_TIMER_PREVIEW, FTT_TIMER_CLASS and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [];
let teacher: Page, student: Page;
const errors: string[] = [];
async function newPage(browser: Browser, label: string) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  page.on('pageerror', e => errors.push(label + ': ' + String(e).slice(0, 300)));
  return page;
}
async function signInStudent(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: new RegExp('Temp Test ' + CLASS.slice(5), 'i') });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const hub = (page: Page) => page.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
// Minutes from now until the item's openUntil, read from the class's own record (the teacher may read it).
const minutesLeft = (id: string) => teacher.evaluate(async ([cls, item]) => {
  const snap = await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/' + item).once('value');
  const v = Number(snap.val() || 0);
  return v ? (v - Date.now()) / 60000 : null;
}, [CLASS, id]);
// The end of today in New York, in minutes from now: an opening never goes past it.
const minutesToEndOfDay = () => teacher.evaluate(() => ((window as any).B3ArcadeOpen.endOfNewYorkDay(Date.now()) - Date.now()) / 60000);

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, 'teacher');
  student = await newPage(browser, 'boy');
  await Promise.all([signInAdult(teacher, teacherAccount!, SITE), signInStudent(student, boy!)]);
});
test.afterAll(async () => {
  // Close everything this spec opened (the temporary class is removed by the run anyway).
  try {
    await teacher.evaluate(async (cls) => {
      const base = 'multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/';
      await (window as any).firebase.database().ref().update({ [base + 'tic-tac-toe']: null, [base + 'halacha']: null });
    }, CLASS);
  } catch (_) { /* best effort */ }
  for (const c of contexts) await c.close();
  expect(errors, 'browser errors').toEqual([]);
});

test('1. the menu lists Rest of today, 5, 10, 15, 20, 30 min and Custom; the minutes box shows only for Custom', async () => {
  await hub(teacher);
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  await expect(dialog.locator('[data-switch="tic-tac-toe"]')).toBeVisible({ timeout: 45000 });
  // The run's temporary class may start with things open: close every section first, so each Open below really opens.
  for (const sid of ['tool', 'learning', 'recess']) {
    const close = dialog.locator('#chooserCloseGroup-' + sid);
    if (await close.count()) await close.click();
  }
  for (const id of ['tic-tac-toe', 'halacha']) await expect(dialog.locator(`[data-switch="${id}"]`)).toHaveAttribute('aria-checked', 'false', { timeout: 30000 });
  const timer = dialog.locator('#itemTimerDlg');
  await expect(timer.locator('option')).toHaveText(['Rest of today', '5 min', '10 min', '15 min', '20 min', '30 min', 'Custom…']);
  await expect(timer).toHaveValue('0');
  await expect(dialog.locator('#itemTimerDlgCustom')).toBeHidden();
  await shot(teacher, 'teacher-panel-default-rest-of-today');
  await timer.selectOption('custom');
  await expect(dialog.locator('#itemTimerDlgCustom')).toBeVisible();
  await expect(dialog.locator('#itemTimerDlgCustom')).toBeFocused();
});

test('2. Custom with no minutes typed asks for them and opens nothing', async () => {
  const dialog = teacher.locator('#itemChooser');
  await dialog.locator('[data-switch="tic-tac-toe"]').click();
  await expect(dialog.locator('#chooserNote')).toContainText('Type how many minutes');
  await teacher.waitForTimeout(1500);
  await expect(dialog.locator('[data-switch="tic-tac-toe"]')).toHaveAttribute('aria-checked', 'false');
  expect(await minutesLeft('tic-tac-toe')).toBeNull();
});

test('3. Custom 7 minutes opens Tic Tac Toe for 7 minutes, and the choice stays after the panel redraws', async () => {
  const dialog = teacher.locator('#itemChooser');
  await dialog.locator('#itemTimerDlgCustom').fill('7');
  await shot(teacher, 'teacher-panel-custom-7-minutes-typed');
  await dialog.locator('[data-switch="tic-tac-toe"]').click();
  await expect(dialog.locator('[data-switch="tic-tac-toe"]')).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  const left = await minutesLeft('tic-tac-toe');
  const cap = await minutesToEndOfDay();
  expect(left).not.toBeNull();
  expect(left!).toBeLessThanOrEqual(Math.min(7, cap) + 0.1);
  expect(left!).toBeGreaterThan(Math.min(7, cap) - 1.5);
  // The panel was redrawn by the change: Custom and 7 are still chosen (it used to fall back to Rest of today).
  await expect(dialog.locator('#itemTimerDlg')).toHaveValue('custom');
  await expect(dialog.locator('#itemTimerDlgCustom')).toHaveValue('7');
  await expect(dialog.locator('#chooserNote')).toHaveText('');
  await shot(teacher, 'teacher-panel-tic-tac-toe-open-custom-7-min');
});

test('4. 15 min opens Halacha for 15 minutes', async () => {
  const dialog = teacher.locator('#itemChooser');
  await dialog.locator('#itemTimerDlg').selectOption('15');
  await expect(dialog.locator('#itemTimerDlgCustom')).toBeHidden();
  await dialog.locator('[data-switch="halacha"]').click();
  await expect(dialog.locator('[data-switch="halacha"]')).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  const left = await minutesLeft('halacha');
  const cap = await minutesToEndOfDay();
  expect(left!).toBeLessThanOrEqual(Math.min(15, cap) + 0.1);
  expect(left!).toBeGreaterThan(Math.min(15, cap) - 1.5);
  await expect(dialog.locator('#itemTimerDlg')).toHaveValue('15');
  await shot(teacher, 'teacher-panel-halacha-open-15-min');
});

test('5. the boy sees Tic Tac Toe open on his games page', async () => {
  await hub(student);
  // A card he can actually see (not just text somewhere in the page), and Halacha is not a game card.
  await expect(student.locator('#gameCategories article.game', { hasText: 'Tic Tac Toe' }).first()).toBeVisible({ timeout: 45000 });
  await student.locator('#gameCategories article.game', { hasText: 'Tic Tac Toe' }).first().scrollIntoViewIfNeeded();
  await shot(student, 'boy-hub-tic-tac-toe-open');
});
