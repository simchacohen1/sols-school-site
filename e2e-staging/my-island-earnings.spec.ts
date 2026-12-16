import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// My Island: buildings earn coins (House 10 a day, Bakery 25 a day, at most 2 days' worth; the boy taps to collect), and
// the Beis Chabad brings people instead. Run with the workflow and FRESH boys (students=5), fictional accounts only.
// Days cannot pass in a test, so the test moves the building times back in the staging database (admin token); every
// coin is still worked out and paid by the real server (myIslandAction).
const SITE = String(process.env.FTT_ISLAND_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ISLAND_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_ISLAND_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_ISLAND_BOYS, 'utf8')) as { classId: string; className: string; boys: { id: string; name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const TOKEN = process.env.ACCESS_TOKEN || '';
const SHOTS = process.env.FTT_ISLAND_SHOTS || path.join('staging-results', 'my-island-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const ownerAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
// The last two boys, so this can run beside my-island.spec.ts (which uses the first two).
const boy = FRESH?.boys[FRESH.boys.length - 1], visitor = FRESH?.boys[FRESH.boys.length - 2];
const HIDE = '#fttTeacherLessonOverlay,#fttActivityScreenShare{display:none!important}';
const DAY = 24 * 60 * 60 * 1000;
const ids: string[] = [];

async function db(method: 'PUT' | 'DELETE' | 'GET', at: string, body?: unknown) {
  const r = await fetch(`${DB}/${at}.json`, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${at}: ${r.status} ${await r.text()}`);
  return r.json();
}
test.afterAll(async () => {
  if (!TOKEN) return;
  for (const id of ids) await db('DELETE', `myIsland/islands/${id}`).catch(() => undefined);
  // Closed again, as a new class starts. Run this file and my-island.spec.ts in SEPARATE runs: one run gives both the same
  // class at the same time, and that one checks that My Island starts closed.
  if (CLASS) await db('DELETE', `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/itemAccess/defaultOn/my-island`).catch(() => undefined);
});
test.skip(!SITE || !CLASS || !boy || !visitor || !ownerAccount || !TOKEN, 'NOT VERIFIED: needs the workflow with students=5 (preview, fresh boys, fictional staging accounts)');
test.describe.configure({ mode: 'serial', retries: 0 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, 'earn-' + String(n).padStart(2, '0') + '-' + name + '.png') }); };
const picturesLoaded = (page: Page) => expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#island img')].every(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)), { timeout: 30000 }).toBe(true);
const coins = async (page: Page) => Number((await page.locator('#points').innerText()).replace(/[^0-9-]/g, ''));
const tag = (page: Page, id: string) => page.locator(`#island .coin-tag[data-collect="${id}"]`);

async function openAs(page: Page, who: { name: string; passcode: string }) {
  let studentId = '', apiUrl = '';
  page.on('response', async r => { if (/\/studentRewardsLogin/.test(r.url()) && r.ok()) { const j = await r.json().catch(() => ({})); if (j.studentId) studentId = String(j.studentId); } });
  page.on('request', r => { if (/\/myIslandAction/.test(r.url())) apiUrl = r.url(); });
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(who.name);
  await page.locator('#classPinInput').fill(who.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: FRESH!.className || 'no class picker', exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await openIsland(page);
  await expect.poll(() => studentId, { timeout: 30000 }).not.toBe('');
  if (!ids.includes(studentId)) ids.push(studentId);
  await expect.poll(() => apiUrl, { message: 'the page talks to the staging server', timeout: 30000 }).toContain('fun-torah-tools-staging');
  return { studentId, apiUrl };
}
async function openIsland(page: Page) {
  await page.goto(SITE + '/my-island/index.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  // While the page checks the class locks everything is hidden, "Loading" too: wait for the coin total to show first (small screens hide the island's name).
  await expect(page.locator('#points')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#islandName')).not.toContainText(/preview/i);
}
const call = (page: Page, url: string, body: Record<string, unknown>) => page.evaluate(async ({ url, body }) => {
  const token = await (window as any).firebase.app('MyIslandStudent').auth().currentUser.getIdToken();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) as any };
}, { url, body });

// Five Houses (20 people), a Bakery, a Beis Chabad, a trampoline and a tree.
const items = () => {
  const now = Date.now(), b = (itemId: string, x: number, y: number, ago: number) => ({ itemId, level: 1, x, y, boughtAt: now - ago });
  return { h1: b('house', 2, 1, 9 * DAY), h2: b('house', 4, 1, DAY + 60000), h3: b('house', 6, 1, 0), h4: b('house', 2, 4, 0), h5: b('house', 8, 1, 0),
    bk: b('bakery', 4, 4, 9 * DAY), bc: b('beis-chabad', 6, 4, 3 * DAY + 60000), tr: b('trampoline', 8, 4, 9 * DAY), tt: b('tree', 8, 5, 9 * DAY) };
};

test('coins wait on the buildings, stop at 2 days, and a tap collects them once; the Beis Chabad brings people', async ({ browser }) => {
  test.setTimeout(240000);
  await db('PUT', `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/itemAccess/defaultOn/my-island`, true);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const { studentId, apiUrl } = await openAs(page, boy!);
  await db('PUT', `myIsland/islands/${studentId}/land`, 6);
  await db('PUT', `myIsland/islands/${studentId}/items`, items());
  await openIsland(page); await picturesLoaded(page);
  expect(await coins(page)).toBe(500);
  await expect(tag(page, 'h1')).toHaveText('🪙 20'); await expect(tag(page, 'h1')).toHaveClass(/full/);
  await expect(tag(page, 'h2')).toHaveText('🪙 10'); await expect(tag(page, 'h2')).not.toHaveClass(/full/);
  await expect(tag(page, 'bk')).toHaveText('🪙 50');
  await expect(page.locator('#island .coin-tag'), 'nothing on the new Houses, the Beis Chabad, the trampoline or the tree').toHaveCount(3);
  // 5 Houses = 20 people, and the Beis Chabad brought 3 more in 3 days.
  await expect(page.locator('#people')).toContainText('23 people live here');
  await expect(page.locator('#goal')).toContainText('24 people (23/24)');
  await shot(page, 'coins-waiting-on-the-buildings');
  const size = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, vh: innerHeight, bottoms: ['hint', 'detail', 'island'].map(id => Math.round(document.getElementById(id)!.getBoundingClientRect().bottom)) }));
  expect(size.h, 'no page scrolling').toBeLessThanOrEqual(size.vh + 1);
  for (const b of size.bottoms) expect(b).toBeLessThanOrEqual(size.vh + 1);

  // Tap a building: +coins flies up, the total goes up, its panel opens.
  await tag(page, 'bk').click();
  await expect(page.locator('#island .coin-fly')).toHaveText('+50 🪙', { timeout: 20000 });
  await page.waitForTimeout(250);
  await shot(page, 'bakery-tapped-plus-50-coins');
  await expect.poll(() => coins(page)).toBe(550);
  await expect(tag(page, 'bk')).toHaveCount(0);
  // Two Houses tapped quickly, one by its tag and one on the building itself.
  await tag(page, 'h1').click();
  await page.locator('#island [data-thing="h2"]').dispatchEvent('click');
  await expect.poll(() => coins(page), { timeout: 30000 }).toBe(580);
  await expect(page.locator('#island .coin-tag')).toHaveCount(0);
  await expect(page.locator('#status')).toContainText('+30 coins collected!');
  await expect(page.locator('#detail')).toContainText('Earns 10 🪙 a day');
  await shot(page, 'houses-collected-nothing-waiting');
  expect(Number(await db('GET', `myIsland/islands/${studentId}/coins`))).toBe(580);

  // Straight to the server, as a cheater would: nothing more, whatever is sent.
  const again = await call(page, apiUrl, { action: 'collect', instanceId: 'bk', coins: 5000, earnFrom: 1, nowMs: Date.now() + 99 * DAY });
  expect([again.status, again.body.collected, again.body.island.coins]).toEqual([200, 0, 580]);
  for (const id of ['bc', 'tr', 'tt']) expect((await call(page, apiUrl, { action: 'collect', instanceId: id })).body.collected, id).toBe(0);
  expect((await call(page, apiUrl, { action: 'collect', instanceId: 'nothere' })).status).toBe(409);
  // Ten taps at once on a full building pay once.
  await db('PUT', `myIsland/islands/${studentId}/items/h1/earnFrom`, Date.now() - 5 * DAY);
  const many = await Promise.all(Array.from({ length: 10 }, () => call(page, apiUrl, { action: 'collect', instanceId: 'h1' })));
  expect(many.reduce((a, r) => a + (r.body.collected || 0), 0)).toBe(20);
  expect(Number(await db('GET', `myIsland/islands/${studentId}/coins`))).toBe(600);
  // A browser cannot write the island (the coins or the times) itself.
  const direct = await page.evaluate(async id => { try { await (window as any).firebase.app('MyIslandStudent').database().ref(`myIsland/islands/${id}/items/h1/earnFrom`).set(1); return 'written'; } catch { return 'refused'; } }, studentId);
  expect(direct).toBe('refused');

  // Everything was saved. The Beis Chabad's panel says what it does.
  await openIsland(page); await picturesLoaded(page);
  await expect.poll(() => coins(page)).toBe(600);
  await page.locator('#tabs [data-tab="mine"]').click();
  await page.locator('#cards [data-pick-thing="bc"]').click();
  await expect(page.locator('#detail')).toContainText('Brings 1 new person a day (3 of 4 came)');
  await shot(page, 'beis-chabad-brings-people-no-coins');
  await page.locator('#tabs [data-tab="buildings"]').click();
  await page.locator('[data-pick-shop="bakery"]').click();
  await page.locator('[data-pick-shop="house"]').click();
  await expect(page.locator('#detail')).toContainText('Earns 10 🪙 a day');
  await shot(page, 'shop-says-what-a-house-earns');
  // Putting a building away pays what was waiting.
  await db('PUT', `myIsland/islands/${studentId}/items/h2/earnFrom`, Date.now() - DAY - 60000);
  await openIsland(page);
  await page.locator('#tabs [data-tab="mine"]').click();
  await page.locator('#cards [data-pick-thing="h2"]').click();
  await page.locator('#detail [data-act="away"]').click();
  await page.locator('#confirmYes').click(); // it asks "Are you sure?" first
  await expect(page.locator('#status')).toContainText('+10 coins collected!', { timeout: 30000 });
  await expect.poll(() => coins(page)).toBe(610);
  // Smaller screens: the tags stay on the island and the page still fits.
  await db('PUT', `myIsland/islands/${studentId}/items`, items());
  for (const [width, height] of [[1280, 720], [1024, 640]]) {
    await page.setViewportSize({ width, height });
    await openIsland(page); await picturesLoaded(page);
    await expect(page.locator('#island .coin-tag')).toHaveCount(3);
    const inside = await page.evaluate(() => { const a = document.getElementById('island')!.getBoundingClientRect(); return [...document.querySelectorAll('#island .coin-tag')].every(t => { const b = t.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom; }); });
    expect(inside).toBe(true);
    await shot(page, `coins-waiting-${width}x${height}`);
  }
  expect(errors).toEqual([]);
  await ctx.close();
});

test('a classmate who visits sees the people but no coins, and cannot collect them', async ({ browser }) => {
  test.setTimeout(150000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const { apiUrl } = await openAs(page, visitor!);
  await page.locator('#visitBtn').click();
  await page.locator(`#visitList [data-visit="${ids[0]}"]`).click({ timeout: 30000 });
  await expect(page.locator('#visitPanel')).toContainText('Visiting', { timeout: 30000 });
  await expect(page.locator('#island .thing')).toHaveCount(9);
  await expect(page.locator('#people')).toContainText('23 people live here');
  await expect(page.locator('#island .coin-tag')).toHaveCount(0);
  await picturesLoaded(page);
  await shot(page, 'visitor-sees-no-coins');
  const before = Number(await db('GET', `myIsland/islands/${ids[0]}/coins`));
  expect((await call(page, apiUrl, { action: 'collect', instanceId: 'bk', studentId: ids[0] })).status).toBe(409);
  expect(Number(await db('GET', `myIsland/islands/${ids[0]}/coins`))).toBe(before);
  await ctx.close();
});

test('the owner sees what each building earns on the Add item page', async ({ browser }) => {
  test.setTimeout(120000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await signInAdult(page, ownerAccount!, SITE);
  await page.goto(SITE + '/my-island/add-item.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#earn'), 'a new building starts at 15 a day').toHaveValue('15', { timeout: 60000 });
  await page.locator('#items [data-id="bakery"]').click();
  await expect(page.locator('#earn')).toHaveValue('25');
  await shot(page, 'owner-bakery-earns-25-a-day');
  await page.locator('#items [data-id="beis-chabad"]').click();
  await expect(page.locator('#earnWrap')).toBeHidden();
  await page.locator('#items [data-id="trampoline"]').click();
  await expect(page.locator('#earnWrap')).toBeHidden();
  await ctx.close();
});
