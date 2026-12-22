import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner Admin > Tools ON / OFF: the owner hides My Island from every boy. Teachers and the owner can still open it to show the class.
// Run with the workflow and FRESH boys (students=5), fictional accounts only. The switch is one value for the whole staging
// site, so it is OFF only while this test runs and is always put back the way it was.
const SITE = String(process.env.FTT_ISLANDSWITCH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ISLANDSWITCH_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_ISLANDSWITCH_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_ISLANDSWITCH_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const TOKEN = process.env.ACCESS_TOKEN || '';
const SHOTS = process.env.FTT_ISLANDSWITCH_SHOTS || path.join('staging-results', 'my-island-owner-switch-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const adults = loadCredentials()?.adultAccounts;
const ownerAccount = adults?.find(a => a.role === 'owner'), teacherAccount = adults?.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const boy = FRESH?.boys[0];
const REWARDS = `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/itemAccess/defaultOn/student-rewards`;
const FLAG = 'b3Games/siteSettings/games/my-island', OPEN = `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/itemAccess/defaultOn/my-island`, GRANT = `b3Games/workspaces/b3-2026/classes/${CLASS}/toolGrants/my-island`;
test.skip(!SITE || !CLASS || !boy || !ownerAccount || !teacherAccount || !TOKEN, 'NOT VERIFIED: needs the workflow with students=5 (preview, fresh boys, fictional staging accounts)');
test.describe.configure({ mode: 'serial', retries: 0 });

async function db(method: 'PUT' | 'DELETE' | 'GET', at: string, body?: unknown) {
  const r = await fetch(`${DB}/${at}.json`, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${at}: ${r.status} ${await r.text()}`);
  return r.json();
}
let before: unknown = true, touched = false, islandId = '';
const contexts: BrowserContext[] = [];
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
  if (!TOKEN || !touched) return;
  if (before === null) await db('DELETE', FLAG); else await db('PUT', FLAG, before === false ? false : true);
  if (islandId) await db('DELETE', `myIsland/islands/${islandId}`).catch(() => undefined);
  await db('DELETE', OPEN).catch(() => undefined);
  await db('DELETE', REWARDS).catch(() => undefined);
  await db('DELETE', GRANT).catch(() => undefined);
});

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { d.accept().catch(() => undefined); });
  return page;
}
// Teacher pages can ask "Which class?" once: answer it with the test class.
async function answerClassQuestion(page: Page) {
  const gate = page.locator('#b3ClassGate');
  for (let i = 0; i < 16; i++) {
    if (await gate.isVisible().catch(() => false)) {
      await gate.locator('select').selectOption(CLASS);
      await gate.getByRole('button', { name: 'Open this class' }).click();
      await gate.waitFor({ state: 'detached', timeout: 30000 });
      await page.waitForLoadState('domcontentloaded');
    }
    await page.waitForTimeout(500);
  }
  await expect(gate).toHaveCount(0);
}
async function teacherHome(page: Page) {
  await page.goto(`${SITE}/teacher-home.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
  await answerClassQuestion(page);
  const pick = page.locator('#homeClassPick');
  if (await pick.count() && await pick.inputValue() !== CLASS) await pick.selectOption(CLASS);
  await expect(page.locator('#thShell')).toBeVisible({ timeout: 60000 });
  await expect(page.getByText('Student Rewards').first()).toBeVisible({ timeout: 60000 });   // the tiles are drawn
  await page.waitForTimeout(1500);
}
const openIslandPage = (page: Page) => page.goto(`${SITE}/my-island/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
async function seesComingSoon(page: Page) {
  await openIslandPage(page);
  await expect(page.locator('#b3GateTitle')).toHaveText('Coming soon', { timeout: 60000 });
  await page.waitForTimeout(3000);   // and it stays
  await expect(page.locator('#b3GateTitle')).toBeVisible();
  // The cover really is on top: whatever is in the middle and the corners of the screen belongs to it.
  const covered = await page.evaluate(() => { const o = document.getElementById('b3-gate-overlay'); return [[.5, .5], [.1, .3], [.9, .3], [.2, .9], [.8, .9]].every(([x, y]) => { const e = document.elementFromPoint(innerWidth * x, innerHeight * y); return !!(o && e && o.contains(e)); }); });
  expect(covered, 'nothing of My Island can be used behind "Coming soon"').toBe(true);
}
const boyHome = async (page: Page) => {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  await page.waitForTimeout(4000);
};
async function openPrizeStore(page: Page) {
  await page.goto(`${SITE}/student-rewards/student.html?class=${CLASS}&tab=Rewards`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.reward-store-section.class-store')).toBeVisible({ timeout: 60000 });
}
const islandTile = (page: Page) => page.locator('a[href*="my-island/index.html"]:visible');

test('owner turns My Island OFF: boys lose it, teachers and the owner keep it (marked hidden), nothing saved changes; ON brings it back', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  before = await db('GET', FLAG); touched = true;
  await db('PUT', FLAG, true);
  await db('PUT', OPEN, true);
  await db('PUT', GRANT, true);
  await db('PUT', REWARDS, true);   // the Prize Store itself is open the whole time

  // ON: the boy has the tile, his island and his coins.
  const boyPage = await newPage(browser);
  boyPage.on('response', async r => { if (/\/studentRewardsLogin/.test(r.url()) && r.ok()) { const j = await r.json().catch(() => ({})); if (j.studentId) islandId = String(j.studentId); } });
  let islandCalls = 0;
  boyPage.on('request', r => { if (r.method() === 'POST' && /\/myIslandAction/.test(r.url())) islandCalls++; });
  await boyPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boyPage.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await boyPage.locator('#studentNameInput').fill(boy!.name);
  await boyPage.locator('#classPinInput').fill(boy!.passcode);
  await boyPage.locator('#studentSignInBtn').click();
  const pick = boyPage.getByRole('button', { name: FRESH!.className || 'no class picker', exact: true });
  await pick.or(boyPage.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boyPage.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(islandTile(boyPage).first(), 'the tile is there while it is ON').toBeVisible({ timeout: 45000 });
  const loaded = boyPage.waitForResponse(r => r.request().method() === 'POST' && /\/myIslandAction/.test(r.url()), { timeout: 60000 });
  await openIslandPage(boyPage);
  await loaded;   // the first visit may write (welcome coins), so the saved copy is taken after it
  await expect(boyPage.locator('#points')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => islandId, { timeout: 30000 }).not.toBe('');
  await db('PUT', `myIsland/islands/${islandId}/items`, { h1: { itemId: 'house', level: 1, x: 2, y: 1, boughtAt: Date.now() - 86400000 } });
  await db('PUT', `myIsland/islands/${islandId}/coins`, 430);   // a new boy's coins are only written once he buys something
  const saved = await db('GET', `myIsland/islands/${islandId}`);
  expect(saved?.coins).toBe(430);

  await openPrizeStore(boyPage);
  await expect(boyPage.locator('#islandCoins'), 'the Prize Store sells Island coins while it is ON').toBeVisible({ timeout: 45000 });

  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacherHome(teacher);
  await expect(islandTile(teacher).first(), 'the teacher has the tile while it is ON').toBeVisible({ timeout: 45000 });

  // The owner's switch, in Owner Admin.
  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.goto(`${SITE}/teacher-home.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
  await answerClassQuestion(owner);
  await expect(owner.locator('#thSide')).toBeVisible({ timeout: 60000 });
  await owner.locator('#thSide [data-admin="owner-admin"]').click();
  const admin = owner.frameLocator('#thPaneFrame');
  await admin.getByRole('button', { name: /Tools ON \/ OFF/ }).click({ timeout: 60000 });
  const sw = admin.locator('[data-school-tool="my-island"]');
  await expect(sw).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await shot(owner, 'owner-switch-ON');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false', { timeout: 30000 });
  await expect(sw).toContainText('My Island: OFF');
  expect(await db('GET', FLAG)).toBe(false);
  await shot(owner, 'owner-switch-OFF');
  const fits = await admin.locator('#toolSwitchCard').evaluate(card => { const r = card.getBoundingClientRect(), b = card.querySelector('[data-school-tool]')!.getBoundingClientRect(), a = card.querySelector('a')!.getBoundingClientRect(); return { inside: r.bottom <= innerHeight && r.right <= innerWidth, overlap: b.left < a.right && a.left < b.right && b.top < a.bottom && a.top < b.bottom }; });
  expect(fits).toEqual({ inside: true, overlap: false });

  // Boy: no tile, "Coming soon", no Island coins in the Prize Store.
  islandCalls = 0;
  await boyHome(boyPage);
  await expect(islandTile(boyPage)).toHaveCount(0);
  await shot(boyPage, 'boy-home-no-my-island');
  await seesComingSoon(boyPage);
  await expect(boyPage.locator('#b3-gate-overlay')).not.toContainText('Closed for class');
  await shot(boyPage, 'boy-opens-page-coming-soon');
  await openPrizeStore(boyPage);
  await boyPage.waitForTimeout(6000);
  await expect(boyPage.locator('#b3-gate-overlay'), 'the Prize Store is open, not covered').toHaveCount(0);
  await expect(boyPage.locator('#islandCoins')).toHaveCount(0);
  await shot(boyPage, 'boy-prize-store-no-island-coins');

  // Teacher: the tile says "(hidden)" and still opens; not in the boys panel or the settings.
  await teacherHome(teacher);
  await expect(islandTile(teacher).first()).toContainText('(hidden)', { timeout: 45000 });
  await shot(teacher, 'teacher-home-my-island-hidden');
  await teacher.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}&view=panel`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('[data-switch="word-bank"]')).toBeVisible({ timeout: 60000 });
  await expect(teacher.locator('[data-switch="my-island"]')).toHaveCount(0);
  await shot(teacher, 'teacher-what-can-boys-use-no-my-island');
  await teacher.goto(`${SITE}/games-tools-settings.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('[data-item-row="word-bank"]')).toBeVisible({ timeout: 60000 });
  await teacher.waitForTimeout(2000);
  await expect(teacher.locator('[data-item-row="my-island"]')).toHaveCount(0);
  await openIslandPage(teacher);
  await expect(teacher.locator('#b3TeacherDemoTag')).toBeVisible({ timeout: 60000 });
  await expect(teacher.locator('#b3GateTitle')).toHaveCount(0);
  await shot(teacher, 'teacher-opens-hidden-my-island');

  // Owner: the page still opens.
  const island = await owner.context().newPage();
  await openIslandPage(island);
  await expect(island.locator('#points')).toBeVisible({ timeout: 60000 });
  await island.waitForTimeout(4000);
  await expect(island.locator('#b3-gate-overlay')).toHaveCount(0);
  await shot(island, 'owner-still-opens-my-island');
  await island.close();

  // Nothing saved has changed, and the boy's pages never called the island server while it was OFF.
  expect(islandCalls).toBe(0);
  expect(await db('GET', `myIsland/islands/${islandId}`)).toEqual(saved);

  // ON again: everything is back.
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  expect(await db('GET', FLAG)).toBe(true);
  await boyHome(boyPage);
  await expect(islandTile(boyPage).first()).toBeVisible({ timeout: 45000 });
  await openIslandPage(boyPage);
  await expect(boyPage.locator('#points')).toContainText('430', { timeout: 60000 });
  await shot(boyPage, 'boy-island-back-with-his-430-coins');
  await teacherHome(teacher);
  await expect(islandTile(teacher).first()).toBeVisible({ timeout: 45000 });
});
