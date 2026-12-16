import { test, expect, type Page, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// My Island, end to end on a staging preview with fictional accounts only:
//  1. a class teacher gives a boy points (Student Rewards, as in a real class);
//  2. the boy trades points for island coins in the Prize Store (only while My Island is open; one way; server-side);
//  3. on My Island he follows the goal: land, a House, then the Beis Chabad (island level 2), upgrades the House,
//     paying in coins (points untouched); later a Bakery and a 2nd House let the Beis Chabad grow to level 2;
//  4. something he cannot afford is refused, in the page (disabled, "Need X more coins") AND by the server (402);
//  5. every coin trade shows in his Student Rewards point history ("Island coins (+1000 coins)" -100), boy and teacher;
//  6. the owner adds a new item on the Add item page; it shows in the boy's shop; then the owner hides it again.
// Run it with FRESH boys (workflow input students=5, which sets FTT_ISLAND_BOYS): a boy who is only in this run's class
// and starts at 0 points. The fixed boys (A1...) are in every session's class at once and other runs spend their points.
// The fresh class starts with every tool closed: the spec checks My Island is closed, then opens it for the class
// (the same itemAccess record the teacher's 🔒 panel writes), and removes the boy's island and history at the end.
const SITE = String(process.env.FTT_ISLAND_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ISLAND_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_ISLAND_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_ISLAND_BOYS, 'utf8')) as { classId: string; className: string; boys: { id: string; name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const CLASS_LABEL = FRESH?.className || '';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const TOKEN = process.env.ACCESS_TOKEN || '';
const SHOTS = process.env.FTT_ISLAND_SHOTS || path.join('staging-results', 'my-island-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const student = FRESH?.boys[0];
const visitor = FRESH?.boys[1]; // a classmate who sails to the first boy's island
const visitorIds: string[] = [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const HIDE = '#fttTeacherLessonOverlay,#fttActivityScreenShare{display:none!important}';
const NEED = 500; // traded for 5,000 coins + 500 free welcome coins (and a staging top-up of 600, see below): 3 land steps 1,000 + 5 Houses 2,000 + the small Beis Chabad 1,000 + House level 2 1,200 = 5,200, 900 left
const WELCOME = 500; // every boy's free starting coins, given once (no points used)

async function db(method: 'PUT' | 'DELETE' | 'GET', at: string, body?: unknown) {
  const r = await fetch(`${DB}/${at}.json`, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${at}: ${r.status} ${await r.text()}`);
  return r.json();
}
// Buildings need natural resources now (Bakery: wheat and stone, Beis Chabad: stone and wood...). Like the coins, the test
// gives him plenty directly (admin, staging only) so the old path stays about the goals; trading has its own test below.
const PLENTY = { wood: 10, stone: 10, fish: 10, wheat: 10, wool: 10 };
const fillRes = (id: string) => db('PUT', `myIsland/islands/${id}/res/have`, PLENTY);
let rewardId = '';
test.afterAll(async () => {
  if (!TOKEN || !rewardId) return;
  for (const id of [rewardId, ...visitorIds]) {
    for (const at of [`myIsland/islands/${id}`, `studentRewards/myIslandSpendsByStudent/${id}`]) await db('DELETE', at).catch(() => undefined);
  }
});

let n = 0;
// Every picture on the island has loaded before a screenshot (a picture still loading looks like a missing building).
const picturesLoaded = (page: Page) => expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#island img, #cards img, #detail img')]
  .every(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)), { timeout: 30000 }).toBe(true);
const shot = async (page: Page, name: string) => { n += 1; if (await page.locator('#island').count()) await picturesLoaded(page); await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.skip(!SITE || !CLASS || !student || !teacherAccount || !ownerAccount || !TOKEN, 'NOT VERIFIED: needs the workflow with students=5 (preview, fresh boys, fictional staging accounts)');
// Steps build on each other (points, then spends, then history): no retries, a retry would start from a changed island.
test.describe.configure({ mode: 'serial', retries: 0 });

async function signInBoy(page: Page, boy = student!) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL || 'no class picker', exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

async function teacherPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('dialog', d => { if (d.type() === 'prompt') d.accept(/Adjust/i.test(d.message()) ? String(NEED) : 'My Island test points').catch(() => undefined); else d.accept().catch(() => undefined); });
  await signInAdult(page, teacherAccount!, SITE);
  await page.goto(`${SITE}/student-rewards/teacher.html?class=${CLASS}&tab=Students`, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  await page.locator('.points-student-card', { hasText: student!.name }).first().click({ timeout: 90000 });
  await expect(page.locator('#adjustPoints')).toBeVisible({ timeout: 30000 });
  return { ctx, page };
}
const teacherBalance = async (page: Page) => Number((await page.locator('#adjustPoints b').innerText()).replace(/[^0-9-]/g, ''));
// The uploaded picture really shows: an <img> inside the box that has finished loading and has a size.
const pictureShown = (page: Page, box: string) => expect.poll(() => page.locator(box + ' img').first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width > 10).catch(() => false), { timeout: 30000 }).toBe(true);
const islandCoins = async (page: Page) => Number((await page.locator('#points').innerText()).replace(/[^0-9-]/g, ''));

async function openIsland(page: Page) {
  await page.goto(SITE + '/my-island/index.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#islandName')).not.toContainText(/preview/i);
}
async function buyFromDetail(page: Page, act: string, okText: RegExp) {
  const btn = page.locator(`#detail [data-act="${act}"]`);
  await expect(btn).toBeEnabled({ timeout: 30000 });
  await btn.click();
  await expect(page.locator('#confirm')).toBeVisible();
  await page.locator('#confirmYes').click();
  await expect(page.locator('#status')).toContainText(okText, { timeout: 45000 });
}

let startBalance = 0;
const TRADES = 5; // 5 x 100 points = 5,000 coins at the default rate (1 point = 10 coins)

async function openPrizeStore(page: Page) {
  await page.goto(SITE + '/student-rewards/student.html?tab=Rewards', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  await expect(page.locator('.prize-hero')).toBeVisible({ timeout: 60000 });
}
// The Prize Store redraws itself now and then (live balance, class goals): retry a scroll that lands on a redrawn card.
const scrollTo = (l: ReturnType<Page['locator']>) => expect(async () => { await l.scrollIntoViewIfNeeded({ timeout: 3000 }); }).toPass({ timeout: 30000 });
const storeCoins = async (page: Page) => Number((await page.locator('#islandCoinCount').innerText()).replace(/[^0-9-]/g, ''));
const storePoints = async (page: Page) => Number((await page.locator('.prize-points-pill b').innerText()).replace(/[^0-9-]/g, ''));

test('teacher gives points; the boy trades points for island coins in the Prize Store, then grows his island with coins', async ({ browser }) => {
  test.setTimeout(420000);
  const rate = await db('GET', 'myIsland/settings/coinsPerPoint');
  expect(rate === null || rate === 10, 'staging uses the default rate (1 point = 10 coins)').toBe(true);
  // 1. Teacher gives the boy points (a fresh temporary class starts at 0).
  const t = await teacherPage(browser);
  const before = await teacherBalance(t.page);
  await t.page.locator('#adjustPoints').click();
  await expect.poll(() => teacherBalance(t.page), { timeout: 60000 }).toBe(before + NEED);
  startBalance = before + NEED;
  await shot(t.page, 'teacher-gave-the-boy-points');
  await t.ctx.close();

  // 2. My Island starts closed for a new class (closed by default, like every tool): no coin card in the Prize Store either.
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  page.on('response', async r => { if (/\/studentRewardsLogin/.test(r.url()) && r.ok()) { const j = await r.json().catch(() => ({})); if (j.studentId) rewardId = String(j.studentId); } });
  await signInBoy(page);
  const base = `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/itemAccess/defaultOn`;
  expect(await db('GET', `${base}/my-island`), 'a new class starts with My Island closed').toBeNull();
  await page.goto(SITE + '/my-island/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toContainText(/Closed right now/i, { timeout: 60000 });
  await shot(page, 'my-island-closed-by-default');
  // Student Rewards is closed by default too: the teacher opens it (the same record the 🔒 panel writes).
  await db('PUT', `${base}/student-rewards`, true);
  await openPrizeStore(page);
  await expect.poll(() => storePoints(page), { timeout: 60000 }).toBe(startBalance);
  await page.waitForTimeout(4000); // the coin card asks the server; give it time to (not) appear
  await expect(page.locator('#islandCoins'), 'no coin card while My Island is closed').toHaveCount(0);

  // 3. The teacher opens My Island; the Prize Store now offers island coins. Trade 100 points at a time, with a Yes step.
  await db('PUT', `${base}/my-island`, true);
  await openPrizeStore(page);
  await expect(page.locator('#islandCoins')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#islandCoins')).toContainText('1 point = 10 coins');
  await expect(page.locator('#islandCoins')).toContainText('Coins you bought and have not used can go back into points on My Island; the free coins cannot.');
  // The 500 free welcome coins arrive the first time (here: the coin card, now that My Island is open). No points used.
  await expect.poll(() => storeCoins(page), { timeout: 60000 }).toBe(WELCOME);
  expect(await storePoints(page)).toBe(startBalance);
  await scrollTo(page.locator('#islandCoins'));
  await shot(page, 'prize-store-island-coins-card-with-500-free-coins');
  for (let i = 1; i <= TRADES; i++) {
    await page.locator('[data-coin-points="100"]').click();
    await expect(page.locator('#prizeAskBox')).toContainText('Trade 100 points for 1,000 island coins?');
    await page.locator('#prizeAskYes').click();
    await expect.poll(() => storeCoins(page), { timeout: 60000 }).toBe(WELCOME + 1000 * i);
    await expect.poll(() => storePoints(page), { timeout: 60000 }).toBe(startBalance - 100 * i);
  }
  await expect(page.locator('[data-coin-points="10"]'), 'no points left: no more trades').toBeDisabled();
  await scrollTo(page.locator('#islandCoins'));
  await shot(page, 'traded-500-points-for-5000-coins');

  // 4. My Island shows the coins; prices are in coins.
  await openIsland(page);
  await expect.poll(() => rewardId, { timeout: 30000 }).not.toBe('');
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(5000 + WELCOME);
  // Given once only: the marker is there, and a reload (below) gives nothing more.
  expect(await db('GET', `myIsland/islands/${rewardId}/welcomeCoins/coins`)).toBe(WELCOME);
  const scroll = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, vh: innerHeight, vw: innerWidth }));
  expect(scroll.h, 'no page scrolling at 1366x768').toBeLessThanOrEqual(scroll.vh + 1);
  expect(scroll.w).toBeLessThanOrEqual(scroll.vw + 1);
  // The page hides overflow, so also check nothing is cut off at the bottom (the staging banner sits above the page here).
  const bottoms = await page.evaluate(() => ['hint', 'detail', 'island'].map(id => Math.round(document.getElementById(id)!.getBoundingClientRect().bottom)));
  for (const b of bottoms) expect(b, 'the hint bar, the shop panel and the island fit on the screen').toBeLessThanOrEqual(scroll.vh + 1);
  await expect(page.locator('[data-pick-shop="house"]')).toContainText('400 🪙');
  let apiUrl = '';
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  // The goal: bring families first. Nobody lives here yet, and the Beis Chabad is nowhere (not in the shop, not in the goal).
  await expect(page.locator('#goal')).toContainText('Goal 1 of 5: Bring families to your island');
  await expect(page.locator('#goal')).toContainText('○ 2 Houses (a family in each) (0/2)');
  await expect(page.locator('#goal')).not.toContainText('Beis Chabad');
  await expect(page.locator('#people')).toContainText('No one lives here yet');
  await expect(page.locator('#cards [data-pick-shop="beis-chabad"]')).toHaveCount(0);
  // Locked items still show their price (so he knows what to save for), with the lock reason under it.
  await expect(page.locator('[data-pick-shop="bakery"]')).toContainText('🔒 Island level 2');
  await expect(page.locator('[data-pick-shop="bakery"]')).toContainText('1500 🪙');
  await page.locator('[data-pick-shop="bakery"]').click();
  await expect(page.locator('#detail')).toContainText('Costs 1500 🪙. Opens at island level 2. Keep growing your island!');
  await shot(page, 'boy-starter-island-goal-1-bring-families');
  const tilesBefore = await page.locator('#island .tile[data-c]').count();

  const buyLand = async (left: number) => {
    await page.locator('#tabs [data-tab="land"]').click();
    await page.locator('[data-pick-shop="land"]').click();
    await buyFromDetail(page, 'land', /grew/i);
    await expect.poll(() => islandCoins(page)).toBe(left);
  };
  // Each House: buy it, place it on the first free spot; a family of 4 moves in and walks around.
  const buyHouse = async (left: number, people: number) => {
    await page.locator('#tabs [data-tab="buildings"]').click();
    await page.locator('[data-pick-shop="house"]').click();
    await buyFromDetail(page, 'buy', /A family of 4 moved in/i);
    await expect(page.locator('#status')).toContainText(`${people} people live here`);
    await expect.poll(() => islandCoins(page)).toBe(left);
    await expect(page.locator('#hint')).toHaveClass(/placing/);
    await page.locator('#island .tile.free[data-c]').first().click();
    await expect(page.locator('#status')).toContainText(/placed/i, { timeout: 30000 });
    await expect(page.locator('#people')).toContainText(`${people} people live here`);
    await expect(page.locator('#island .resident')).toHaveCount(Math.min(people, 12));
  };
  await buyLand(4800 + WELCOME);
  await expect.poll(() => page.locator('#island .tile[data-c]').count()).toBeGreaterThan(tilesBefore);
  await buyHouse(4400 + WELCOME, 4);
  // Real art: the island is grass-tile pictures, and the House stands on it with its level-1 picture, fully loaded.
  expect(await page.locator('#island img.grass').count()).toBeGreaterThan(12);
  const houseImg = page.locator('#island .thing img[src*="/art/house-"]').first();
  await expect(houseImg).toHaveAttribute('src', /art\/house-1\.webp$/);
  await expect.poll(() => houseImg.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  // The residents are drawn with the avatar pictures, smaller than the boy.
  const [boyH, resH] = await page.evaluate(() => [document.getElementById('boy')!.getBoundingClientRect().height, document.querySelector('#island .resident')!.getBoundingClientRect().height]);
  expect(resH).toBeGreaterThan(5); expect(resH).toBeLessThan(boyH);
  await buyHouse(4000 + WELCOME, 8);
  await expect(page.locator('#goal')).toContainText('Goal 2 of 5: Grow to 20 people');
  await expect(page.locator('#goal')).toContainText('○ 20 people live here (8/20)');
  await expect(page.locator('#goal')).not.toContainText('Beis Chabad');
  await shot(page, 'two-houses-8-people-walking-goal-2');

  // Points-to-coins trading is tested above; for the rest of the path the test gives him coins directly (admin, staging only).
  await db('PUT', `myIsland/islands/${rewardId}/coins`, 4000 + WELCOME + 600);
  // His own resources were given on his first visit: 2 or 3 kinds.
  const kinds = await db('GET', `myIsland/islands/${rewardId}/res/kinds`) as string[];
  expect(kinds.length === 2 || kinds.length === 3, JSON.stringify(kinds)).toBe(true);
  await fillRes(rewardId);
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(5100);
  await expect(page.locator('#island .resident')).toHaveCount(8);
  await buyLand(4800);
  await buyLand(4300);
  await buyHouse(3900, 12);
  await buyHouse(3500, 16);
  // 16 people: the server still refuses the Beis Chabad, whatever the page sends.
  expect(apiUrl, 'the page talked to myIslandAction').toContain('fun-torah-tools-staging');
  const early = await callIsland(page, apiUrl, { action: 'buy', itemId: 'beis-chabad', purchaseId: 'pwearlybc' + Date.now() });
  expect(early.status, JSON.stringify(early.body)).toBe(409);
  expect(String(early.body.error)).toMatch(/needs 20 people/);
  await expect(page.locator('#cards [data-pick-shop="beis-chabad"]')).toHaveCount(0);
  await buyHouse(3100, 20);
  // 20 people: the celebration opens the Beis Chabad (once), and building it is the next goal, with its price.
  await expect(page.locator('#bcDlg')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#bcDlg')).toContainText('Your community needs a Beis Chabad!');
  await expect(page.locator('#bcDlg')).toContainText('Build them a Beis Chabad for 1,000 🪙');
  await shot(page, 'twenty-people-celebration-community-needs-a-beis-chabad');
  await page.locator('#bcShow').click();
  await expect(page.locator('#bcDlg')).toBeHidden();
  await expect(page.locator('#detail')).toContainText('Beis Chabad');
  await expect(page.locator('#goal')).toContainText('Goal 3 of 5: Build your Beis Chabad · 1,000 🪙');
  await expect(page.locator('#goal')).toContainText('✓ 20 people live here');
  await expect(page.locator('#cards [data-pick-shop="beis-chabad"]')).toContainText('1000 🪙');
  await shot(page, 'beis-chabad-unlocked-goal-3-with-price');
  await page.locator('#goal .goal-go').click();
  await buyFromDetail(page, 'buy', /Island level 2/i);
  await expect.poll(() => islandCoins(page)).toBe(2100);
  await page.locator('#island .tile.free[data-c]').first().click();
  await expect(page.locator('#status')).toContainText(/placed/i, { timeout: 30000 });
  await expect(page.locator('#goal')).toContainText('Goal 4 of 5: Grow your Beis Chabad to level 2');
  await expect(page.locator('#goal')).toContainText('24 people (20/24)');
  await page.locator('#tabs [data-tab="buildings"]').click();
  await expect(page.locator('[data-pick-shop="bakery"]')).toContainText('1500 🪙');
  await shot(page, 'beis-chabad-built-goal-4-bakery-open');

  // Upgrade a House to level 2 (open at island level 2): the picture swaps in place.
  await page.locator('#tabs [data-tab="mine"]').click();
  await page.locator('#cards [data-pick-thing]', { hasText: 'House' }).first().click();
  await buyFromDetail(page, 'upgrade', /level 2/i);
  await expect.poll(() => islandCoins(page)).toBe(400 + WELCOME);
  await expect(page.locator('#island .thing img[src*="art/house-2.webp"]')).toHaveCount(1);
  await shot(page, 'house-upgraded-to-level-2');

  // Reload: everything was saved by the server, and coin spends never touched his points.
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(400 + WELCOME);
  await expect(page.locator('#status'), 'the welcome coins are not given a second time').not.toContainText(/free island coins/);
  await expect(page.locator('#goal')).toContainText('Goal 4 of 5');
  await expect(page.locator('#bcDlg'), 'the celebration shows only once').toBeHidden();
  await expect(page.locator('#people')).toContainText('20 people live here');
  await page.locator('#tabs [data-tab="mine"]').click();
  await expect(page.locator('#cards')).toContainText(/Level 2 of 3/);
  expect(Number(await db('GET', `studentRewards/students/${rewardId}/rewardBalance`))).toBe(startBalance - 100 * TRADES);
  await ctx.close();
});

async function callIsland(page: Page, url: string, body: Record<string, unknown>) {
  return page.evaluate(async ({ url, body }) => {
    const fb = (window as any).firebase;
    const user = fb.app('MyIslandStudent').auth().currentUser;
    const token = await user.getIdToken();
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})) as any };
  }, { url, body });
}

test('what he cannot afford or has not unlocked is refused by the page and by the server; coins and points never go below zero', async ({ browser }) => {
  test.setTimeout(180000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  let apiUrl = '';
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  await signInBoy(page);
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(400 + WELCOME);
  await page.locator('#tabs [data-tab="buildings"]').click();
  await page.locator('[data-pick-shop="bakery"]').click();
  await expect(page.locator('#detail [data-act="buy"]')).toBeDisabled();
  await expect(page.locator('#detail')).toContainText(/Need 600 more coins/i);
  await shot(page, 'cannot-afford-bakery-need-more-coins');
  // Straight to the server, as if the page had let it through.
  expect(apiUrl, 'the page talked to myIslandAction').toContain('fun-torah-tools-staging');
  const buy = await callIsland(page, apiUrl, { action: 'buy', itemId: 'bakery', purchaseId: 'pwrefused' + Date.now() });
  expect(buy.status, JSON.stringify(buy.body)).toBe(402);
  expect(buy.body.need).toBe(600);
  // The Beis Chabad cannot grow before its goal is done, whatever the page sends.
  const island = await db('GET', `myIsland/islands/${rewardId}/items`) as Record<string, { itemId: string }>;
  const bc = Object.keys(island).find(k => island[k].itemId === 'beis-chabad')!;
  const grow = await callIsland(page, apiUrl, { action: 'upgrade', instanceId: bc, purchaseId: 'pwgoal' + Date.now() });
  expect(grow.status, JSON.stringify(grow.body)).toBe(409);
  expect(String(grow.body.error)).toMatch(/First you need a Bakery and 24 people/);
  // He has no points left: the server refuses a trade too, and nothing changes.
  const trade = await callIsland(page, apiUrl, { action: 'exchange', points: 10, purchaseId: 'pwnopoints' + Date.now() });
  expect(trade.status, JSON.stringify(trade.body)).toBe(402);
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(400 + WELCOME);
  expect(Number(await db('GET', `studentRewards/students/${rewardId}/rewardBalance`))).toBe(startBalance - 100 * TRADES);
  await ctx.close();
});

test('every coin trade shows in the Student Rewards point history, for the boy and for his teacher', async ({ browser }) => {
  test.setTimeout(240000);
  const line = /Island coins \(\+1000 coins\)/;
  // Boy
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await signInBoy(page);
  await page.goto(SITE + '/student-rewards/student.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  const panel = page.locator('.points-history-panel');
  await expect(page.getByText('Closed right now')).toHaveCount(0, { timeout: 30000 });
  await expect(panel).toBeVisible({ timeout: 60000 });
  await expect(panel).toContainText(line, { timeout: 60000 });
  await expect.poll(() => panel.getByText(line).count(), { timeout: 60000 }).toBe(TRADES);
  await expect(panel).toContainText('-100');
  await expect(panel).not.toContainText(/My Island: Bakery/, { timeout: 1000 });
  await scrollTo(panel.getByText(line).first());
  await shot(page, 'boy-point-history-shows-coin-trades');
  await ctx.close();

  // Teacher
  const t = await teacherPage(browser);
  await expect(t.page.locator('body')).toContainText(line, { timeout: 60000 });
  await scrollTo(t.page.getByText(line).first());
  await shot(t.page, 'teacher-sees-the-boys-coin-trades');
  await t.ctx.close();
});

test('goal 4: with a Bakery and 24 people the Beis Chabad grows to level 2, and island level 3 opens', async ({ browser }) => {
  test.setTimeout(300000);
  // Points-to-coins trading is tested above; here the test gives him coins directly (admin, staging only) to save time.
  await db('PUT', `myIsland/islands/${rewardId}/coins`, 400 + 9600);
  await fillRes(rewardId);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await signInBoy(page);
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(10000);
  // Land step 4 (still island level 1's) and step 5 (island level 2's).
  for (const left of [8200, 5800]) {
    await page.locator('#tabs [data-tab="land"]').click();
    await page.locator('[data-pick-shop="land"]').click();
    await buyFromDetail(page, 'land', /grew/i);
    await expect.poll(() => islandCoins(page)).toBe(left);
  }
  for (const [id, left, ok] of [['bakery', 4300, /bought bakery/i], ['house', 3900, /24 people live here/i]] as const) {
    await page.locator('#tabs [data-tab="buildings"]').click();
    await page.locator(`[data-pick-shop="${id}"]`).click();
    await buyFromDetail(page, 'buy', ok);
    await expect.poll(() => islandCoins(page)).toBe(left);
    await page.locator('#island .tile.free[data-c]').first().click();
    await expect(page.locator('#status')).toContainText(/placed/i, { timeout: 30000 });
  }
  await expect(page.locator('#goal')).toContainText('✓ a Bakery');
  await expect(page.locator('#goal')).toContainText('✓ 24 people');
  await expect(page.locator('#people')).toContainText('24 people live here');
  await expect(page.locator('#island .resident'), 'at most 12 walk around at once').toHaveCount(12);
  await shot(page, 'goal-4-ready-bakery-and-24-people');
  await page.locator('#goal .goal-go').click();
  await buyFromDetail(page, 'upgrade', /Island level 3/i);
  await expect.poll(() => islandCoins(page)).toBe(900);
  await expect(page.locator('#island .thing img[src*="/art/beis-chabad-"]').first()).toHaveAttribute('src', /art\/beis-chabad-2\.webp$/);
  await expect(page.locator('#goal')).toContainText('Goal 5 of 5: Grow your Beis Chabad into a big center');
  await shot(page, 'beis-chabad-level-2-goal-5');
  await ctx.close();
});

test('avatar: the picture avatar; curly hair is free, the navy polo is bought with coins (Buy step) and stays his; the server refuses tricks', async ({ browser }) => {
  test.setTimeout(180000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  let apiUrl = '';
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  await signInBoy(page);
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(900);
  // The boy on the island is the picture avatar: base, short hair, white shirt.
  const boyLayers = () => page.locator('#boy img').evaluateAll(l => l.map(i => (i as HTMLImageElement).src.split('/').pop()));
  await expect.poll(boyLayers).toEqual(['base.webp', 'shirt-white.webp', 'hair-short.webp']);
  // Straight to the server first: wearing the polo before buying it is refused, and free things are not for sale.
  expect(apiUrl).toContain('fun-torah-tools-staging');
  const wear = await callIsland(page, apiUrl, { action: 'avatar', look: { clothes: 'polo' } });
  expect(wear.status, JSON.stringify(wear.body)).toBe(409);
  const free = await callIsland(page, apiUrl, { action: 'avatar-buy', part: 'hair', optionId: 'curly', purchaseId: 'pwfree' + Date.now() });
  expect(free.status, JSON.stringify(free.body)).toBe(409);
  const opt = (part: string, id: string) => page.locator(`#avatarDlg [data-av-part="${part}"][data-av-opt="${id}"]`);
  await page.locator('#avatarBtn').click();
  await expect(page.locator('#avatarDlg')).toBeVisible();
  await opt('hair', 'curly').click();
  await expect(opt('clothes', 'polo')).toContainText('250');
  await opt('clothes', 'polo').click();
  await expect(page.locator('#avBig img').nth(1)).toHaveAttribute('src', /shirt-polo\.webp$/); // base, clothes, hair
  await expect(page.locator('#avSave')).toBeDisabled();
  await expect(page.locator('#avBuy')).toContainText('Buy Navy polo · 250');
  await shot(page, 'avatar-editor-polo-needs-buying');
  await page.locator('#avBuy').click();
  await expect(page.locator('#confirm')).toBeVisible();
  await page.locator('#confirmYes').click();
  await expect(opt('clothes', 'polo')).toContainText('yours', { timeout: 30000 });
  await expect(page.locator('#avCoins')).toHaveText('650');
  await expect(page.locator('#avSave')).toBeEnabled();
  await page.locator('#avSave').click();
  await expect(page.locator('#avatarDlg')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#status')).toContainText(/avatar is saved/i);
  await expect.poll(boyLayers).toEqual(['base.webp', 'shirt-polo.webp', 'hair-curly.webp']);
  await expect.poll(() => page.locator('#boy img').evaluateAll(l => l.every(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)), { timeout: 30000 }).toBe(true);
  await shot(page, 'avatar-saved-curly-hair-polo-on-island');
  // Saved on the server, and kept after a reload.
  const saved = await db('GET', `myIsland/islands/${rewardId}/avatar`) as { look: Record<string, string>; owned: Record<string, boolean> };
  expect(saved.look).toMatchObject({ hair: 'curly', clothes: 'polo' });
  expect(saved.owned).toEqual({ 'clothes:polo': true });
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(650);
  await expect.poll(boyLayers, { timeout: 30000 }).toEqual(['base.webp', 'shirt-polo.webp', 'hair-curly.webp']);
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/coins`))).toBe(650);
  await ctx.close();
});

test('visiting: a classmate sails to the first boy\'s island, walks around, cannot change anything, and cannot visit another class', async ({ browser }) => {
  test.setTimeout(240000);
  test.skip(!visitor, 'NOT VERIFIED: needs a second fresh boy (students=5)');
  const before = JSON.stringify(await db('GET', `myIsland/islands/${rewardId}`));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  let apiUrl = '', visitorId = '';
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  page.on('response', async r => { if (/\/studentRewardsLogin/.test(r.url()) && r.ok()) { const j = await r.json().catch(() => ({})); if (j.studentId) visitorId = String(j.studentId); } });
  await signInBoy(page, visitor!);
  await openIsland(page);
  await expect.poll(() => visitorId, { timeout: 30000 }).not.toBe('');
  visitorIds.push(visitorId);
  // The classmates list: his classmate is there, with his avatar face (curly hair, navy polo).
  await page.locator('#visitBtn').click();
  const pick = page.locator(`#visitList [data-visit="${rewardId}"]`);
  await expect(pick).toBeVisible({ timeout: 30000 });
  await expect(pick.locator('img').nth(2)).toHaveAttribute('src', /hair-curly\.webp$/);
  await expect(page.locator(`#visitList [data-visit="${visitorId}"]`)).toHaveCount(0);
  await shot(page, 'visit-choose-a-classmate');
  await pick.click();
  // On the classmate's island: his buildings, the classmate standing there with his name and look, the visit panel.
  await expect(page.locator('body')).toHaveClass(/visiting/, { timeout: 30000 });
  await expect(page.locator('#visitPanel')).toContainText('Visiting');
  await expect(page.locator('#islandName')).toContainText('Visiting');
  await expect(page.locator('#visitPanel')).toContainText('Beis Chabad');
  await expect(page.locator('#island .thing')).toHaveCount(8); // 6 Houses, the Beis Chabad, the Bakery
  await expect(page.locator('#island .resident'), 'his families walk around his island too').toHaveCount(12);
  await expect(page.locator('#host img').nth(1)).toHaveAttribute('src', /shirt-polo\.webp$/);
  await expect(page.locator('#goal')).toContainText('Beis Chabad level 2');
  await expect(page.locator('#cards')).toBeHidden();
  await expect(page.locator('#avatarBtn')).toBeHidden();
  // He walks around; tapping a building does nothing.
  const boy = page.locator('#boy');
  const start = await boy.boundingBox();
  await page.locator('#island .tile.free[data-c]').last().click({ force: true });
  await expect.poll(async () => JSON.stringify(await boy.boundingBox()), { timeout: 5000 }).not.toBe(JSON.stringify(start));
  await page.locator('#island .thing').first().click({ force: true });
  await expect(page.locator('#detail')).toBeHidden();
  await page.waitForTimeout(1500);
  await shot(page, 'visiting-classmate-island-walking');
  // Straight to the server: visiting a boy of another class, or a made-up boy, is refused.
  const other = Object.keys((await db('GET', 'studentRewards/enrollments/b3_TEST-ALEF')) || {})[0];
  expect(other, 'a boy in another class to try').toBeTruthy();
  const far = await callIsland(page, apiUrl, { action: 'visit', studentId: other });
  expect(far.status, JSON.stringify(far.body)).toBe(403);
  const fake = await callIsland(page, apiUrl, { action: 'visit', studentId: 'b3_nobody_like_this' });
  expect(fake.status, JSON.stringify(fake.body)).toBe(403);
  // A visit returns no coins, log or purchases.
  const seen = await callIsland(page, apiUrl, { action: 'visit', studentId: rewardId });
  expect(seen.status).toBe(200);
  for (const word of ['"coins"', '"log"', '"pending"', 'rewardBalance']) expect(JSON.stringify(seen.body)).not.toContain(word);
  // Sail home.
  await page.locator('#sailHome').click();
  await expect(page.locator('body')).not.toHaveClass(/visiting/);
  await expect(page.locator('#cards')).toBeVisible();
  await expect(page.locator('#status')).toContainText(/Welcome home/);
  await expect(page.locator('#islandName')).not.toContainText('Visiting');
  await shot(page, 'sailed-home');
  // The classmate's island did not change at all.
  expect(JSON.stringify(await db('GET', `myIsland/islands/${rewardId}`))).toBe(before);
  await ctx.close();
});

test('trading: the classmate buys the first boy\'s resources with island coins; the coins go to the first boy, who sees the sale', async ({ browser }) => {
  test.setTimeout(240000);
  test.skip(!visitor, 'NOT VERIFIED: needs a second fresh boy (students=5)');
  const sellerKinds = await db('GET', `myIsland/islands/${rewardId}/res/kinds`) as string[];
  const kind = sellerKinds[0];
  const NAMES: Record<string, [string, string, number]> = { wood: ['Wood', '🪵', 30], stone: ['Stone', '🪨', 40], fish: ['Fish', '🐟', 30], wheat: ['Wheat', '🌾', 30], wool: ['Wool', '🧶', 40] };
  const [name, icon, price] = NAMES[kind];
  await db('PUT', `myIsland/islands/${rewardId}/res/have/${kind}`, 6);
  const sellerCoins = Number(await db('GET', `myIsland/islands/${rewardId}/coins`));
  const sellerItems = JSON.stringify(await db('GET', `myIsland/islands/${rewardId}/items`));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  let apiUrl = '';
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  await signInBoy(page, visitor!);
  await openIsland(page);
  const visitorId = visitorIds[0];
  expect(visitorId, 'the visiting test ran first').toBeTruthy();
  // He has room for 2 more of it (whatever his own resources are), and coins.
  await db('PUT', `myIsland/islands/${visitorId}/res/have/${kind}`, 0);
  await db('PUT', `myIsland/islands/${visitorId}/coins`, 500);
  await openIsland(page);
  await expect(page.locator('#resBar')).toContainText('My resources');
  await expect(page.locator('#resBar')).toContainText('Earned from trading');
  await shot(page, 'trade-visitor-resource-bar');
  // The classmates list shows what each island has.
  await page.locator('#visitBtn').click();
  const pick = page.locator(`#visitList [data-visit="${rewardId}"]`);
  await expect(pick.locator('.visit-res')).toContainText(icon, { timeout: 30000 });
  await pick.click();
  const panel = page.locator('#visitPanel');
  await expect(panel.locator('.market')).toContainText(name, { timeout: 30000 });
  await expect(panel.locator('.market')).toContainText(`6 left · ${price} 🪙 each`);
  await panel.locator(`[data-qty="${kind}"][data-d="1"]`).click();
  await expect(panel.locator(`[data-trade="${kind}"]`)).toContainText(`Buy · ${2 * price} 🪙`);
  await shot(page, 'trade-classmate-market');
  await panel.locator(`[data-trade="${kind}"]`).click();
  await page.locator('#confirmYes').click();
  await expect(page.locator('#status')).toContainText(`You bought 2 ${icon} ${name}`, { timeout: 30000 });
  await expect(page.locator('#points')).toHaveText(String(500 - 2 * price));
  await expect(panel.locator('.market')).toContainText('4 left');
  await expect(page.locator('#resBar')).toContainText(`${icon} 2`);
  await shot(page, 'trade-bought-from-classmate');
  // The server: coins moved to the seller, nothing else on his island changed; selling something he lacks is refused.
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/coins`))).toBe(sellerCoins + 2 * price);
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/earned`))).toBe(2 * price);
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/res/have/${kind}`))).toBe(4);
  expect(JSON.stringify(await db('GET', `myIsland/islands/${rewardId}/items`))).toBe(sellerItems);
  const lacking = Object.keys(NAMES).find(k => !sellerKinds.includes(k))!;
  const no = await callIsland(page, apiUrl, { action: 'trade', studentId: rewardId, resource: lacking, qty: 1, purchaseId: 'pwnotsold' + Date.now() });
  expect(no.status, JSON.stringify(no.body)).toBe(409);
  const move = await callIsland(page, apiUrl, { action: 'place', instanceId: Object.keys(JSON.parse(sellerItems))[0], x: 0, y: 0 });
  expect(move.status, 'he still cannot change the classmate\'s island').toBeGreaterThanOrEqual(400);
  await ctx.close();
  // The seller opens his island: he is told who bought what, and sees his earnings.
  const sctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const spage = await sctx.newPage();
  await signInBoy(spage);
  await openIsland(spage);
  await expect(spage.locator('#status')).toContainText(`bought 2 ${icon} from you`, { timeout: 30000 });
  // The whole notice can be read: it wraps in the top bar, never cut off.
  expect(await spage.locator('#status').evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1), 'the sale notice is not cut off').toBe(true);
  await expect(spage.locator('#resBar')).toContainText(`Earned from trading: ${2 * price}`);
  await spage.locator('#earnBtn').click();
  await expect(spage.locator('#detail')).toContainText(`bought 2 ${icon} ${name}`);
  const scroll = await spage.evaluate(() => ({ h: document.documentElement.scrollHeight, vh: innerHeight }));
  expect(scroll.h, 'no page scrolling at 1366x768').toBeLessThanOrEqual(scroll.vh + 1);
  await shot(spage, 'trade-seller-sees-earnings');
  await sctx.close();
});

test('Market: with no classmate\'s help he buys a resource at double the price; the server sets the price and refuses tricks', async ({ browser }) => {
  test.setTimeout(150000);
  const coinsBefore = Number(await db('GET', `myIsland/islands/${rewardId}/coins`)) || 0;
  const kinds = await db('GET', `myIsland/islands/${rewardId}/res/kinds`) as string[];
  const PRICE: Record<string, number> = { wood: 60, stone: 80, fish: 60, wheat: 60, wool: 80 };
  const kind = Object.keys(PRICE).find(k => !kinds.includes(k))!; // one his island does not make
  await db('PUT', `myIsland/islands/${rewardId}/res/have/${kind}`, 0);
  await db('PUT', `myIsland/islands/${rewardId}/coins`, 250);
  const itemsBefore = await db('GET', `myIsland/islands/${rewardId}/items`);
  expect(Object.keys(itemsBefore || {}).length, 'he has buildings').toBeGreaterThan(5);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  let apiUrl = '';
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  await signInBoy(page);
  await openIsland(page);
  await page.locator('#resBar [data-market]').click();
  const market = page.locator('#marketDlg');
  await expect(market.locator('.mkt-row')).toHaveCount(5);
  await market.locator(`[data-qty="${kind}"][data-d="1"]`).click();
  await expect(market.locator(`[data-trade="${kind}"]`)).toContainText(`Buy · ${2 * PRICE[kind]} 🪙`);
  await shot(page, 'market-every-resource-double-price');
  await market.locator(`[data-trade="${kind}"]`).click();
  await page.locator('#confirmYes').click();
  await expect(market.locator('#marketMsg')).toContainText('You bought 2', { timeout: 30000 });
  const left = 250 - 2 * PRICE[kind];
  await expect(page.locator('#points')).toHaveText(String(left));
  await shot(page, 'market-bought');
  await market.locator('#marketClose').click();
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/res/have/${kind}`))).toBe(2);
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/coins`))).toBe(left);
  const cheap = await callIsland(page, apiUrl, { action: 'market-buy', resource: kind, qty: 5, cost: 1, price: 1, purchaseId: 'pwcheap' + Date.now() });
  expect(cheap.status, JSON.stringify(cheap.body)).toBe(402);
  const many = await callIsland(page, apiUrl, { action: 'market-buy', resource: kind, qty: 50, purchaseId: 'pwmany' + Date.now() });
  expect(many.status).toBe(409);
  expect(await db('GET', `myIsland/islands/${rewardId}/items`), 'nothing on his island was lost').toEqual(itemsBefore);
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/coins`))).toBe(left);
  await db('PUT', `myIsland/islands/${rewardId}/coins`, coinsBefore);
  await ctx.close();
});

test('fun items: he buys a jumping block, trampoline and swings, and walking onto each makes his avatar jump, bounce or swing', async ({ browser }) => {
  test.setTimeout(300000);
  const startCoins = Number(await db('GET', `myIsland/islands/${rewardId}/coins`)) || 0;
  // Coins straight from the test (trading is tested above): 300 + 900 + 1,200 = 2,400.
  await db('PUT', `myIsland/islands/${rewardId}/coins`, startCoins + 2400);
  await fillRes(rewardId);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await signInBoy(page);
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(startCoins + 2400);
  await page.locator('#tabs [data-tab="fun"]').click();
  await expect(page.locator('#cards .card')).toHaveCount(3);
  await shot(page, 'fun-shop-tab');
  const ids: Record<string, string> = {};
  for (const [id, left] of [['jump-block', startCoins + 2100], ['trampoline', startCoins + 1200], ['swings', startCoins]] as const) {
    await page.locator('#tabs [data-tab="fun"]').click();
    await page.locator(`[data-pick-shop="${id}"]`).click();
    await buyFromDetail(page, 'buy', /bought/i);
    await expect.poll(() => islandCoins(page)).toBe(left);
    // The jumping block and trampoline go on the front-most free spots so no building hides them; the tall swings at the back.
    const spot = await page.evaluate((front) => {
      const t = [...document.querySelectorAll<SVGElement>('#island .tile.free[data-c]')];
      const d = (e: SVGElement) => Number(e.dataset.c) + Number(e.dataset.r);
      let best = 0;
      if (front) t.forEach((e, i) => { if (d(e) > d(t[best])) best = i; });
      return best;
    }, id !== 'swings');
    await page.locator('#island .tile.free[data-c]').nth(spot).click({ force: true });
    await expect(page.locator('#status')).toContainText(/placed/i, { timeout: 30000 });
    const items = await db('GET', `myIsland/islands/${rewardId}/items`) as Record<string, { itemId: string; x?: number; y?: number }>;
    ids[id] = Object.keys(items).find(k => items[k].itemId === id && Number.isInteger(items[k].x) && !Object.values(ids).includes(k))!;
    expect(ids[id], id + ' is placed').toBeTruthy();
  }
  // Walking onto each one plays its action; the picture is the owner's (WebP).
  for (const [id, action] of [['trampoline', 'bounce'], ['jump-block', 'hop'], ['swings', 'swing']] as const) {
    const thing = page.locator(`#island .thing[data-thing="${ids[id]}"]`);
    await expect(thing.locator('img')).toHaveAttribute('src', new RegExp(`/art/fun/${id}\\.webp$`));
    expect(await thing.locator('img').evaluate(i => (i as HTMLImageElement).naturalWidth), id + ' picture loaded').toBe(512);
    await thing.dispatchEvent('click'); // tap this item itself (a bigger picture in front may cover its middle)
    await expect(page.locator('#boy')).toHaveClass(new RegExp(`act-${action}`), { timeout: 5000 });
    await expect(page.locator('#detail')).toContainText(id === 'jump-block' ? 'Jumping block' : id === 'swings' ? 'Swings' : 'Trampoline');
    await page.waitForTimeout(id === 'swings' ? 300 : 250);
    await shot(page, `fun-${id}-${action}`);
  }
  // Behind a building he is not lost: the building in front of him turns see-through, and solid again when he walks away.
  const all = await db('GET', `myIsland/islands/${rewardId}/items`) as Record<string, { itemId: string; x?: number; y?: number }>;
  const spots = await page.evaluate((list) => {
    const free = new Set([...document.querySelectorAll<SVGElement>('#island .tile.free[data-c]')].map(e => e.dataset.c + ',' + e.dataset.r));
    const out: { id: string; c: number; r: number }[] = [];
    for (const b of list) for (const [c, r] of [[b.x, b.y - 1], [b.x + 1, b.y - 1], [b.x - 1, b.y], [b.x - 1, b.y + 1], [b.x - 1, b.y - 1]]) {
      if (free.has(c + ',' + r)) out.push({ id: b.id, c, r });
    }
    return out;
  }, Object.entries(all).filter(([, v]) => ['house', 'bakery', 'beis-chabad'].includes(v.itemId) && Number.isInteger(v.x)).map(([id, v]) => ({ id, x: v.x!, y: v.y! })));
  expect(spots.length, 'free spots right behind a building').toBeGreaterThan(0);
  // Only a building that really hides him fades (one that covers just his feet does not), and only one drawn in front of him.
  let behind: { id: string; c: number; r: number } | null = null;
  for (const sp of spots) {
    await page.locator(`#island .tile.free[data-c="${sp.c}"][data-r="${sp.r}"]`).dispatchEvent('click');
    await page.waitForTimeout(1200);
    const bz = Number(await page.locator('#boy').evaluate(e => (e as HTMLElement).style.zIndex));
    for (const z of await page.locator('#island .thing.thru').evaluateAll(es => es.map(e => Number((e as HTMLElement).style.zIndex)))) expect(z).toBeGreaterThan(bz);
    if (await page.locator(`#island .thing.thru[data-thing="${sp.id}"]`).count()) { behind = sp; break; }
  }
  expect(behind, 'behind some building he is hidden enough that it turns see-through').toBeTruthy();
  await page.waitForTimeout(500);
  await shot(page, 'boy-behind-a-building-it-turns-see-through');
  // He is big enough to see his look: at least 1.1 grass tiles tall.
  const tall = await page.evaluate(() => {
    const b = document.getElementById('boy')!, t = document.querySelector<SVGPolygonElement>('#island polygon.tile')!.getBBox();
    return parseFloat(b.style.height) / t.width;
  });
  expect(tall).toBeGreaterThanOrEqual(1.1);
  // Still walkable: he can walk off and back on (off = a free spot with no fun item on it).
  const placed = await db('GET', `myIsland/islands/${rewardId}/items`) as Record<string, { x?: number; y?: number }>;
  const funSpots = Object.values(ids).map(k => placed[k].x + ',' + placed[k].y);
  const off = await page.evaluate((taken) => [...document.querySelectorAll<SVGElement>('#island .tile.free[data-c]')]
    .findIndex(e => !taken.includes(e.dataset.c + ',' + e.dataset.r)), funSpots);
  expect(off, 'a free spot with no fun item').toBeGreaterThanOrEqual(0);
  await page.locator('#island .tile.free[data-c]').nth(off).dispatchEvent('click'); // tap the grass itself (a picture in front may cover it)
  await expect(page.locator('#boy')).not.toHaveClass(/on-/, { timeout: 5000 });
  if (Number(await page.locator('#boy').evaluate(e => (e as HTMLElement).style.zIndex)) > Number(await page.locator(`#island .thing[data-thing="${behind!.id}"]`).evaluate(e => (e as HTMLElement).style.zIndex))) {
    await expect(page.locator(`#island .thing[data-thing="${behind!.id}"]`)).not.toHaveClass(/thru/);
  }
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/coins`))).toBe(startCoins);
  await ctx.close();
});

test('avatar builder: he mixes hair, beard, kippah and clothes from the new pictures; the gold-rim kippah is bought first', async ({ browser }) => {
  test.setTimeout(240000);
  const startCoins = Number(await db('GET', `myIsland/islands/${rewardId}/coins`)) || 0;
  await db('PUT', `myIsland/islands/${rewardId}/coins`, startCoins + 600); // the gold rim (trading is tested above)
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await signInBoy(page);
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(startCoins + 600);
  const opt = (part: string, id: string) => page.locator(`#avatarDlg [data-av-part="${part}"][data-av-opt="${id}"]`);
  const big = () => page.locator('#avBig img').evaluateAll(l => l.map(i => (i as HTMLImageElement).src.split('/').pop()));
  await page.locator('#avatarBtn').click();
  await expect(page.locator('#avatarDlg')).toBeVisible();
  // Every choice of the 4 parts is there.
  for (const [part, n] of [['hair', 4], ['beard', 3], ['kippah', 3], ['clothes', 5]] as const)
    await expect(page.locator(`#avatarDlg [data-av-part="${part}"]`)).toHaveCount(n);
  // Free mixes show at once: buzz cut, full beard, black velvet kippah, then wavy hair with a short beard.
  await opt('hair', 'buzz').click(); await opt('beard', 'full').click(); await opt('kippah', 'velvet').click();
  await expect.poll(big).toEqual(['base.webp', 'shirt-polo.webp', 'hair-buzz.webp', 'beard-full.webp', 'kippah-velvet.webp']);
  await opt('hair', 'wavy').click(); await opt('beard', 'short').click();
  await opt('kippah', 'gold-rim').click();
  await expect(page.locator('#avBuy')).toContainText('600');
  await page.locator('#avBuy').click();
  await page.locator('#confirmYes').click();
  await expect(opt('kippah', 'gold-rim')).toContainText('yours', { timeout: 30000 });
  // The dearer clothes still need buying: he keeps the polo he owns.
  await opt('clothes', 'jacket').click();
  await expect(page.locator('#avSave')).toBeDisabled();
  await opt('clothes', 'polo').click();
  await expect.poll(big).toEqual(['base.webp', 'shirt-polo.webp', 'hair-wavy.webp', 'beard-short.webp', 'kippah-gold.webp']);
  await expect.poll(() => page.locator('#avBig img').evaluateAll(l => l.every(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)), { timeout: 30000 }).toBe(true);
  await shot(page, 'avatar-builder-wavy-short-beard-gold-rim');
  await page.locator('#avSave').click();
  await expect(page.locator('#avatarDlg')).toBeHidden({ timeout: 30000 });
  const saved = await db('GET', `myIsland/islands/${rewardId}/avatar`) as { look: Record<string, string>; owned: Record<string, boolean> };
  expect(saved.look).toEqual({ hair: 'wavy', beard: 'short', kippah: 'gold-rim', clothes: 'polo' });
  expect(saved.owned).toEqual({ 'clothes:polo': true, 'kippah:gold-rim': true });
  expect(Number(await db('GET', `myIsland/islands/${rewardId}/coins`))).toBe(startCoins);
  await expect.poll(() => page.locator('#boy img').evaluateAll(l => l.map(i => (i as HTMLImageElement).src.split('/').pop())))
    .toEqual(['base.webp', 'shirt-polo.webp', 'hair-wavy.webp', 'beard-short.webp', 'kippah-gold.webp']);
  await shot(page, 'avatar-builder-saved-on-island');
  await ctx.close();
});

test('the owner adds a new item on the Add item page and it shows in the boy\'s shop (then hides it again)', async ({ browser }) => {
  test.setTimeout(240000);
  const stamp = Date.now().toString(36);
  const name = 'Swing ' + stamp;
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const octx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const opage = await octx.newPage();
  await signInAdult(opage, ownerAccount!, SITE);
  await opage.goto(SITE + '/my-island/add-item.html', { waitUntil: 'domcontentloaded' });
  await expect(opage.locator('#app')).toBeVisible({ timeout: 60000 });
  await shot(opage, 'owner-add-item-page');
  // A small generated picture (a green square), uploaded like a real one.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGNg2HqVJMQwqmFUw6iGoasBAEUeOgFj0QJnAAAAAElFTkSuQmCC', 'base64');
  await opage.locator('#picFile').setInputFiles({ name: 'swing.png', mimeType: 'image/png', buffer: png });
  await opage.locator('#name').fill(name);
  await opage.locator('#category').selectOption('details');
  await opage.locator('#levels [data-price]').first().fill('15');
  await opage.locator('#save').click();
  await expect(opage.locator('#status')).toContainText('Saved: ' + name, { timeout: 60000 });
  await expect(opage.locator('#items')).toContainText(name);
  await pictureShown(opage, '#bigPic');
  await pictureShown(opage, '#items .it.on .pic');
  await shot(opage, 'owner-saved-new-item');

  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await signInBoy(page);
  await openIsland(page);
  await page.locator('#tabs [data-tab="details"]').click();
  await expect(page.locator(`[data-pick-shop="${id}"]`)).toBeVisible({ timeout: 30000 });
  await page.locator(`[data-pick-shop="${id}"]`).click();
  await expect(page.locator('#detail')).toContainText(name);
  await pictureShown(page, `[data-pick-shop="${id}"] .pic`);
  await pictureShown(page, '#detail .big');
  await shot(page, 'new-item-shows-in-the-boys-shop');

  // Clean up: hide it, so staging's shop is not filled with test items.
  await opage.locator('#hidden').check();
  await opage.locator('#save').click();
  await expect(opage.locator('#status')).toContainText('Saved: ' + name, { timeout: 60000 });
  await openIsland(page);
  await page.locator('#tabs [data-tab="details"]').click();
  await expect(page.locator(`[data-pick-shop="${id}"]`)).toHaveCount(0);
  await ctx.close(); await octx.close();
});

test('return unused coins: a fresh boy gets back only the coins he bought and did not use, at his rate; the free coins stay', async ({ browser }) => {
  test.setTimeout(300000);
  const boy = FRESH!.boys[2];
  test.skip(!boy, 'needs a third fresh boy (students=5)');
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  let id = '';
  page.on('response', async r => { if (/\/studentRewardsLogin/.test(r.url()) && r.ok()) { const j = await r.json().catch(() => ({})); if (j.studentId) id = String(j.studentId); } });
  await signInBoy(page, boy);
  // His Student Rewards id arrives when a Student Rewards page signs him in.
  await openPrizeStore(page);
  await expect.poll(() => id, { timeout: 60000 }).not.toBe('');
  visitorIds.push(id);
  // 30 points for this fictional test boy (staging only), the same as a teacher giving them.
  await db('PUT', `studentRewards/students/${id}/rewardBalance`, 30);

  // 1. Prize Store: 500 free coins arrive; he trades 20 points for 200 coins.
  await openPrizeStore(page);
  await expect(page.locator('#islandCoins')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => storeCoins(page), { timeout: 60000 }).toBe(WELCOME);
  await expect.poll(() => storePoints(page), { timeout: 60000 }).toBe(30);
  await page.locator('[data-coin-points="20"]').click();
  await expect(page.locator('#prizeAskBox')).toContainText("If you don't use them, you can return them for your points; the free coins cannot.");
  await page.locator('#prizeAskYes').click();
  await expect.poll(() => storeCoins(page), { timeout: 60000 }).toBe(WELCOME + 200);
  await expect.poll(() => storePoints(page), { timeout: 60000 }).toBe(10);

  // 2. My Island: the button next to his coins shows the 200 bought coins (never the 500 free ones).
  await openIsland(page);
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(700);
  await expect(page.locator('#returnBtn')).toBeVisible();
  await expect(page.locator('#returnBtn')).toHaveText('↩ Return unused coins (200)');
  const scroll = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, vw: innerWidth }));
  expect(scroll.w, 'the top bar still fits at 1366x768').toBeLessThanOrEqual(scroll.vw + 1);
  await shot(page, 'return-button-shows-200-bought-coins');

  // 3. A House (400) is paid with the free coins first: all 200 bought coins can still be returned.
  await page.locator('[data-pick-shop="house"]').click();
  await buyFromDetail(page, 'buy', /family of 4 moved in/);
  if (await page.locator('#hintCancel').isVisible()) await page.locator('#hintCancel').click();
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(300);
  await expect(page.locator('#returnBtn')).toHaveText('↩ Return unused coins (200)');

  // 4. Return them: a Yes step, then 200 coins off and 20 points back. The 100 free coins left stay coins.
  await page.locator('#returnBtn').click();
  await expect(page.locator('#returnDlg')).toBeVisible();
  await expect(page.locator('#returnTitle')).toHaveText('Return 200 🪙 for 20 points?');
  await expect(page.locator('#returnText')).toContainText('Free coins stay on your island.');
  await shot(page, 'return-unused-coins-asks-first');
  await page.locator('#returnYes').click();
  await expect(page.locator('#status')).toContainText('You got 20 points back!', { timeout: 45000 });
  await expect.poll(() => islandCoins(page), { timeout: 30000 }).toBe(100);
  await expect(page.locator('#returnBtn')).toBeHidden();
  expect(await db('GET', `studentRewards/students/${id}/rewardBalance`)).toBe(30);
  await shot(page, 'returned-200-coins-for-20-points');

  // 5. The server refuses more: the 100 coins left are free coins.
  let apiUrl = '';
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => apiUrl, { timeout: 30000 }).not.toBe('');
  const more = await callIsland(page, apiUrl, { action: 'return-coins', points: 10, purchaseId: 'spec-return-free-' + Date.now() });
  expect(more.status).toBe(409);
  expect(more.body.error).toMatch(/no bought coins/);
  expect(await db('GET', `studentRewards/students/${id}/rewardBalance`)).toBe(30);
  expect(await db('GET', `myIsland/islands/${id}/coins`)).toBe(100);

  // 6. His point history shows the trade and the return.
  await page.goto(SITE + '/student-rewards/student.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  const panel = page.locator('.points-history-panel');
  await expect(panel).toContainText('Island coins returned (−200 coins)', { timeout: 60000 });
  await expect(panel).toContainText('Island coins (+200 coins)');
  await expect(panel).toContainText('+20');
  await scrollTo(panel.getByText('Island coins returned (−200 coins)'));
  await shot(page, 'point-history-shows-the-return');
  await ctx.close();
});
