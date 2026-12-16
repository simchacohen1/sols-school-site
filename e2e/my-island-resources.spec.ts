import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { wire, BASE } from './helpers/synthetic-site';
import { findOverlaps } from './helpers/overlap-detector';

// My Island natural resources and trading, on the page's own preview (no boy signed in: sample coins, nothing saved).
// Synthetic and local: no Firebase, no network. The server side has its own tests (tests/my-island-core.test.cjs).
//  1. the resource bar shows his resources (own ones grow back, out of the cap) and his trading earnings, one screen;
//  2. a building that needs resources shows them, and is refused while one is missing;
//  3. on a classmate's island he sees the market, buys with coins, and the resources show in his bar;
//     the island's own Market sells every resource at double the price, so he is never stuck;
//  4. "Earned from trading" opens who bought what from him.
// Every step is checked at 1366 x 768 with no page scrolling and nothing on top of anything else.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this page');
test.describe.configure({ mode: 'serial' });

async function shot(page: Page, info: TestInfo, name: string) {
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}
async function oneScreen(page: Page) {
  const sizes = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, vh: innerHeight, w: document.documentElement.scrollWidth, vw: innerWidth }));
  expect(sizes.h, 'no page scrolling').toBeLessThanOrEqual(sizes.vh);
  expect(sizes.w, 'no side scrolling').toBeLessThanOrEqual(sizes.vw);
}
async function noOverlap(page: Page) {
  const found = (await findOverlaps(page)).filter(o => /resBar|res-|visitPanel|mkt-|market|needs|detail|cards/.test(o.a + ' ' + o.b));
  expect(found, JSON.stringify(found, null, 1)).toEqual([]);
}
async function buy(page: Page, shopId: string, tab: string) {
  await page.locator(`[data-tab="${tab}"]`).click();
  await page.locator(`#cards [data-pick-shop="${shopId}"]`).click();
  await page.locator('#detail [data-act]').first().click();
  await page.locator('#confirmYes').click();
  // Placing starts after a buy: put it in My things for now.
  if (await page.locator('#hintCancel').isVisible()) await page.locator('#hintCancel').click();
  const bc = page.locator('#bcDlg[open] button[value="later"]');
  if (await bc.isVisible().catch(() => false)) await bc.click();
}

test('resources, a building\'s needs, buying on a classmate\'s island, and the earnings', async ({ context }, info) => {
  test.setTimeout(120_000);
  await wire(context, 'student');
  await context.route(/\/game-gate\.js(\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: 'window.__b3GateStub=true;' }));
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE + '/my-island/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15_000 });

  // 1. the resource bar
  const bar = page.locator('#resBar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('Wood');
  await expect(bar).toContainText('Stone');
  await expect(bar).toContainText('/10');
  await expect(bar).toContainText('grow +2 a day');
  await expect(bar).toContainText('Earned from trading: 90');
  await oneScreen(page); await noOverlap(page);
  await shot(page, info, '01-resource-bar');

  // 2. grow to 20 people (4 land steps, 5 Houses: no resources needed), then the Beis Chabad needs Stone and Wood (he has them).
  for (let i = 0; i < 4; i++) { await page.locator('[data-tab="land"]').click(); await page.locator('#detail [data-act="land"]').click(); await page.locator('#confirmYes').click(); }
  for (let i = 0; i < 5; i++) await buy(page, 'house', 'buildings');
  await page.locator('[data-tab="buildings"]').click();
  await page.locator('#cards [data-pick-shop="beis-chabad"]').click();
  await expect(page.locator('#detail .needs-line')).toContainText('you have them');
  await shot(page, info, '02-beis-chabad-needs-stone-and-wood');
  await buy(page, 'beis-chabad', 'buildings');
  await expect(bar).toContainText('🪵 3');
  await expect(bar).toContainText('🪨 1');

  // The Bakery needs Wheat (not on his island) and more Stone: shown in red, the button refuses.
  await page.locator('[data-tab="buildings"]').click();
  await page.locator('#cards [data-pick-shop="bakery"]').click();
  const detail = page.locator('#detail');
  await expect(detail.locator('.res-need.short')).toHaveCount(2);
  await expect(detail).toContainText('buy on a classmate');
  await expect(detail.locator('[data-act="buy"]')).toBeDisabled();
  await expect(detail.locator('[data-act="buy"]')).toContainText('Need 3 more 🌾');
  await oneScreen(page); await noOverlap(page);
  await shot(page, info, '03-bakery-needs-wheat-he-does-not-have');

  // 3. sail to a classmate: the list shows what each island has; his market sells it at a fixed price.
  await page.locator('#visitBtn').click();
  await expect(page.locator('#visitList [data-visit]')).toContainText('🌾');
  await shot(page, info, '04-classmates-show-their-resources');
  await page.locator('#visitList [data-visit]').first().click();
  const panel = page.locator('#visitPanel');
  await expect(panel.locator('.market')).toContainText('Wheat');
  await expect(panel.locator('.market')).toContainText('30 🪙 each');
  await expect(panel).toContainText('The coins go to Sample');
  await oneScreen(page); await noOverlap(page);
  const coinsBefore = Number(await page.locator('#points').textContent());
  await panel.locator('[data-qty="wheat"][data-d="1"]').click();
  await panel.locator('[data-qty="wheat"][data-d="1"]').click();
  await expect(panel.locator('[data-trade="wheat"]')).toContainText('Buy · 90 🪙');
  await shot(page, info, '05-classmate-market');
  await panel.locator('[data-trade="wheat"]').click();
  await expect(page.locator('#confirmQ')).toContainText('Buy 3 🌾 Wheat from Sample for 90 🪙?');
  await page.locator('#confirmYes').click();
  await expect(page.locator('#points')).toHaveText(String(coinsBefore - 90));
  await expect(bar).toContainText('🌾 3 Wheat');
  await expect(panel.locator('.market')).toContainText('3 left');
  // Still visiting: nothing on his island can be changed (no shop, no Move buttons).
  await expect(page.locator('#tabs')).toBeHidden();
  await oneScreen(page); await noOverlap(page);
  await shot(page, info, '06-bought-wheat-from-classmate');

  // Home: the Bakery now lacks only Stone, his own resource, which grows back each day.
  await panel.locator('#sailHome').click();
  await page.locator('[data-tab="buildings"]').click();
  await page.locator('#cards [data-pick-shop="bakery"]').click();
  await expect(detail.locator('.res-need.short')).toHaveCount(1);
  await expect(detail).toContainText('grows back each day');
  await shot(page, info, '07-bakery-now-only-needs-stone');

  // His own Market (no classmate needed): every resource at double the classmate price; it opens on what he is short of.
  await detail.locator('[data-market]').click();
  const market = page.locator('#marketDlg');
  await expect(market).toBeVisible();
  await expect(market.locator('.mkt-row')).toHaveCount(5);
  await expect(market).toContainText('half the price');
  await expect(market.locator('.mkt-row', { hasText: 'Wheat' })).toContainText('you have 3 · 60 🪙 each');
  await expect(market.locator('[data-trade="stone"]')).toContainText('Buy · 80 🪙');
  const box = await market.boundingBox();
  expect(box!.y, 'the Market fits the screen').toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(768);
  await shot(page, info, '07b-island-market');
  const beforeMarket = Number(await page.locator('#points').textContent());
  await market.locator('[data-trade="stone"]').click();
  await expect(page.locator('#confirmQ')).toContainText('Buy 1 🪨 Stone for 80 🪙?');
  await page.locator('#confirmYes').click();
  await expect(market.locator('#marketMsg')).toContainText('You bought 1 🪨 Stone!');
  await expect(page.locator('#points')).toHaveText(String(beforeMarket - 80));
  await shot(page, info, '07c-bought-stone-in-the-market');
  await market.locator('#marketClose').click();
  await expect(detail.locator('.res-need.short')).toHaveCount(0);
  await expect(detail.locator('[data-act="buy"]')).toBeEnabled();
  await oneScreen(page); await noOverlap(page);

  // 4. his earnings: who bought what from him.
  await page.locator('#earnBtn').click();
  await expect(detail).toContainText('Sample bought 3 🪵 Wood');
  await expect(detail).toContainText('+90 🪙');
  await oneScreen(page); await noOverlap(page);
  await shot(page, info, '08-trading-earnings');
});

test('the resource bar and the market fit a small laptop and a Chromebook without scrolling', async ({ context }) => {
  await wire(context, 'student');
  await context.route(/\/game-gate\.js(\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: 'window.__b3GateStub=true;' }));
  const page = await context.newPage();
  for (const [w, h] of [[1280, 720], [1366, 768], [1536, 864]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + '/my-island/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#loading')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('#earnBtn')).toBeVisible();
    const box = await page.locator('#earnBtn').boundingBox();
    expect(box!.x + box!.width, 'earnings fully on screen').toBeLessThanOrEqual(w);
    await oneScreen(page); await noOverlap(page);
    await page.locator('#visitBtn').click();
    await page.locator('#visitList [data-visit]').first().click();
    await expect(page.locator('#visitPanel .market')).toBeVisible();
    const sail = await page.locator('#sailHome').boundingBox();
    expect(sail!.y + sail!.height, 'Sail home on screen').toBeLessThanOrEqual(h);
    await oneScreen(page); await noOverlap(page);
  }
});

test('a long sale notice in a full top bar is never cut off', async ({ context }, info) => {
  await wire(context, 'student');
  await context.route(/\/game-gate\.js(\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: 'window.__b3GateStub=true;' }));
  const page = await context.newPage();
  await page.goto(BASE + '/my-island/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15_000 });
  for (const [w, h] of [[1280, 720], [1366, 768], [1536, 864]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.evaluate(() => {
      const $ = (id: string) => document.getElementById(id)!;
      $('returnBtn').hidden = false; $('returnCount').textContent = '4650'; $('points').textContent = '4730';
      $('people').innerHTML = '👥 <b>124</b> people live here';
      const el = $('status'); el.className = 'status good'; el.textContent = '🪙 Menachem bought 5 🧶 from you: +200 coins!';
      const bar = document.querySelector('header.top')!.getBoundingClientRect();
      const kids = [...document.querySelectorAll('header.top > *')].map(e => e.getBoundingClientRect()).filter(b => b.width > 0);
      const s = el.getBoundingClientRect();
      return { whole: el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1, inside: s.top >= bar.top && s.bottom <= bar.bottom,
        fits: kids.every(b => b.right <= innerWidth + 1), apart: kids.every((b, i) => !i || b.left >= kids[i - 1].right - 1), w: s.width, h: s.height };
    });
    await shot(page, info, 'notice-' + w);
    expect(r, w + ' ' + JSON.stringify(r)).toMatchObject({ whole: true, inside: true, fits: true, apart: true });
  }
});
