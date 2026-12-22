import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Switch-over: the boys' Chazara tile on the home page opens the NEW Chazara (chazara-cycle/index.html), not the old chart.
// The teacher's Chazara tile on Teacher Home opens the new Chazara class report (chazara-cycle/teacher.html, owner 22 Dec 2026),
// which keeps a small "Old Chazara Chart" link to the old dashboard (chazara/teacher.html) for the same class.
// Follow the Teacher's "send boys to Chazara" also lands on the new Chazara.
// Staging preview, fictional accounts, the run's OWN temporary class (the workflow makes and deletes it).
//   FTT_CHAZARA_SWITCH_PREVIEW = the preview address, FTT_CHAZARA_SWITCH_CLASS = the temporary class (TEST-...).
// Boy: Test Student A2 (A1 is left for the owner's own tries). Run with the default students=2.
const SITE = String(process.env.FTT_CHAZARA_SWITCH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_SWITCH_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_SWITCH_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_SWITCH_SHOTS || path.join('staging-results', 'chazara-switch-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A2');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const GRANT = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/chazara';

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  return ctx.newPage();
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !ownerAccount, 'NOT VERIFIED: set FTT_CHAZARA_SWITCH_PREVIEW, FTT_CHAZARA_SWITCH_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.evaluate(p => (window as any).firebase.database().ref(p).set(true), GRANT(CLASS));
});
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => {}); });

test('boy: the Chazara tile on his home page opens the new Chazara', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });

  const tile = page.locator('#gamesArea .game-card[data-game-id="chazara"]').first();
  await expect(tile).toBeVisible({ timeout: 45000 });
  await expect(tile).toHaveAttribute('href', /(^|\/)chazara-cycle\/index\.html/);
  await tile.scrollIntoViewIfNeeded();
  await shot(page, 'boy-home-chazara-tile');

  await tile.click();
  await expect(page).toHaveURL(/\/chazara-cycle\/index\.html/, { timeout: 30000 });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#start h1.title')).toContainText('Start Chazara');
  expect(page.url(), 'not the old chart').not.toMatch(/\/chazara\/index\.html/);
  await shot(page, 'boy-tile-opened-new-chazara');
});

test('teacher: the Chazara tile on Teacher Home opens the new class report, with a small link to the old Chazara Chart', async ({ browser }) => {
  test.skip(!teacherAccount, 'NOT VERIFIED: no fictional teacher account');
  const page = await newPage(browser);
  await signInAdult(page, teacherAccount!, SITE);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  // First visit asks "Which class?" once; pick the run's own class there.
  const sel = page.getByLabel('Choose a class');
  await sel.or(page.locator('.th-sec').first()).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) {
    test.skip(!(await sel.locator('option[value="' + CLASS + '"]').count()), 'NOT VERIFIED: the teacher account has no access to the temporary class');
    await sel.selectOption(CLASS);
    await page.getByRole('button', { name: 'Open this class' }).click();
  }
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
  if (await page.locator('#homeClassPick option[value="' + CLASS + '"]').count()) await page.locator('#homeClassPick').selectOption(CLASS);
  const tile = page.locator('a.th-tile[data-tool="chazara"]').first();
  await expect(tile).toBeVisible({ timeout: 45000 });
  const href = String(await tile.getAttribute('href'));
  expect(href).toMatch(/(^|\/)chazara-cycle\/teacher\.html\?class=/);
  await tile.scrollIntoViewIfNeeded();
  await shot(page, 'teacher-home-chazara-tile');
  for (const [w, h] of [[1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(SITE + '/' + href.replace(/^\//, ''), { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/chazara-cycle\/teacher\.html/);
    // The class report for the run's class: the boys table and "Choose perakim".
    await expect(page.locator('#classTabs button.on')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#choiceBtn')).toBeVisible({ timeout: 45000 });
    const old = page.locator('#oldChart');
    await expect(old).toBeVisible();
    await expect(old).toHaveText('Old Chazara Chart ›');
    await expect(old).toHaveAttribute('href', '../chazara/teacher.html?class=' + encodeURIComponent(CLASS));
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight), 'no page scrolling').toBeLessThanOrEqual(2);
    await shot(page, `teacher-tile-opened-class-report-${w}x${h}`);
  }
  // The old Chazara Chart is one tap away, for the same class.
  await page.locator('#oldChart').click();
  await expect(page).toHaveURL(/\/chazara\/teacher\.html\?class=/, { timeout: 30000 });
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);
  await shot(page, 'old-chazara-chart-from-the-link');
});

test('Follow the Teacher: sending the boys to Chazara takes them to the new Chazara', async ({ browser }) => {
  test.skip(!teacherAccount, 'NOT VERIFIED: no fictional teacher account');
  const boyPage = await newPage(browser);
  await boyPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boyPage.locator('#studentSignInBtn').or(boyPage.locator('#studentBar:not(.hidden)')).first()).toBeVisible({ timeout: 45000 });
  if (await boyPage.locator('#studentSignInBtn').isVisible()) {
    await boyPage.locator('#studentNameInput').fill(boy!.name);
    await boyPage.locator('#classPinInput').fill(boy!.passcode);
    await boyPage.locator('#studentSignInBtn').click();
    const pick = boyPage.getByRole('button', { name: CLASS_LABEL });
    await pick.or(boyPage.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
  }
  await expect(boyPage.locator('#studentBar')).toBeVisible({ timeout: 45000 });

  const teacher = await newPage(browser);
  teacher.on('dialog', d => d.accept().catch(() => undefined));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/follow-teacher/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 60000 });
  await teacher.locator('#classSelect').selectOption(CLASS).catch(() => undefined);
  await teacher.locator('input[name="mode"][value="locked"]').check();
  await teacher.locator('#destination').selectOption('chazara');
  await shot(teacher, 'teacher-follow-send-to-chazara');
  await teacher.locator('#apply').click();
  try {
    await expect(boyPage).toHaveURL(/\/chazara-cycle\//, { timeout: 60000 });
    await expect(boyPage.locator('#start')).toBeVisible({ timeout: 45000 });
    expect(boyPage.url(), 'not the old chart').not.toMatch(/\/chazara\/(index\.html)?$/);
    await shot(boyPage, 'boy-followed-teacher-into-new-chazara');
  } finally {
    await teacher.locator('#unlock').click().catch(() => undefined);
  }
});
