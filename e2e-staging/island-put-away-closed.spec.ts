import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { classAccess, freshBoys, openItem, signInFreshBoy, stagingDb, stagingSite } from './fresh-boys';

// Monday 14 Dec 2026 (ET). 1) A boy "deleted" his House by mistake: Put away now asks first, and nothing sits on top of that button.
// 2) My Island flashed on the screen while it was closed. Every frame of a closed page is checked, in both ways it can be closed.
// Run with the workflow input students=5 (fresh fictional boys in a temporary class of their own).
const SITE = stagingSite(process.env.FTT_PUTAWAY_PREVIEW);
const FRESH = freshBoys(process.env.FTT_PUTAWAY_BOYS);
const SHOTS = process.env.FTT_PUTAWAY_SHOTS || path.join('staging-results', 'putaway-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE || !FRESH || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs the workflow with students=5');
test.setTimeout(300000);
// Run this in its OWN run, not together with my-island-earnings.spec.ts: both use the same class, and that one opens My Island while this one
// checks that it stays closed.
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const locks = () => `b3Games/workspaces/b3-2026/classes/${FRESH!.classId}/locks/features/my-island`;
const URL_ = () => SITE + '/my-island/index.html';

// Counts the frames in which the island itself (not a cover, not the loading screen) can be seen.
async function watchFrames(page: Page) {
  await page.addInitScript(() => {
    const w = window as any; w.__seen = 0; w.__frames = 0; w.__first = 0;
    const look = () => {
      w.__frames++;
      const island = document.getElementById('island');
      if (island && island.childElementCount) {
        const r = island.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const hidden = getComputedStyle(document.documentElement).visibility === 'hidden';
        const cover = document.getElementById('b3-gate-overlay'), lock = document.getElementById('b3StudentLockCover'), loading = document.getElementById('loading');
        const covered = hidden || !!cover || (lock && !lock.hidden) || (loading && !loading.hidden && !!top && loading.contains(top)); // really on top, not only there
        if (!covered && top) { w.__seen++; w.__why = w.__why || { top: (top as HTMLElement).id || String((top as any).className?.baseVal ?? top.className) || top.tagName, loadingHidden: !loading || loading.hidden, lock: w.B3StudentLock ? w.B3StudentLock.ready : 'none', failed: w.B3StudentLock?.readFailed, core: !!w.B3StudentLockCore, name: document.getElementById('islandName')?.textContent }; w.__first = w.__first || Math.round(performance.now()); }
      }
      if (document.querySelector('dialog[open]') && (document.getElementById('b3-gate-overlay') || (document.getElementById('b3StudentLockCover') && !document.getElementById('b3StudentLockCover')!.hidden))) w.__dialogOnClosed = true;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

test('My Island never flashes on the screen while it is closed', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signInFreshBoy(page, SITE, FRESH!, FRESH!.boys[0]);
  await watchFrames(page);
  const result: Record<string, unknown> = {};
  // Closed in "What can the boys use?".
  await stagingDb('PUT', `${classAccess(FRESH!.classId)}/openUntil/my-island`, null);
  await page.goto(URL_(), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3-gate-overlay')).toBeVisible({ timeout: 45000 });
  await page.waitForTimeout(20000); // the gate looks again several times in this time
  result.closedList = await page.evaluate(() => [(window as any).__seen, (window as any).__first, (window as any).__frames]);
  await shot(page, '1-closed-stays-covered');
  // Open in the list, but locked by the teacher in the Locks panel.
  await openItem(FRESH!.classId, 'my-island');
  await stagingDb('PUT', locks(), { locked: true, by: 'staging-test', at: Date.now() });
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => sessionStorage.removeItem('b3StudentLockCache'));
    await page.goto(URL_(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#b3StudentLockCover')).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(5000);
    result['locked' + i] = await page.evaluate(() => [(window as any).__seen, (window as any).__first, (window as any).__frames]);
  }
  await shot(page, '2-locked-stays-covered');
  // A slow connection: the teacher's locks are known 5 seconds late. The page waits behind "Loading your island…".
  await page.route(/student-lock-core\.js/, async route => { await new Promise(done => setTimeout(done, 5000)); await route.continue(); });
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => sessionStorage.removeItem('b3StudentLockCache'));
    await page.goto(URL_(), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000); await shot(page, `2b-slow-connection-${i + 1}-still-loading-not-the-island`);
    await expect(page.locator('#b3StudentLockCover')).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(2000);
    result['slow' + i] = await page.evaluate(() => [(window as any).__seen, (window as any).__first, (window as any).__frames, (window as any).__why || null]);
  }
  // The teacher unlocks: it opens by itself.
  await stagingDb('PUT', locks(), null);
  await expect(page.locator('#b3StudentLockCover')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#island .tile').first()).toBeVisible();
  console.log('FRAMES WITH THE ISLAND SHOWING WHILE CLOSED [count, first ms, frames]', JSON.stringify(result));
  for (const [k, v] of Object.entries(result)) expect.soft((v as number[])[0], k).toBe(0);
  expect(await page.evaluate(() => !!(window as any).__dialogOnClosed)).toBe(false);
});

test('Put away asks first, and nothing sits on top of the button', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signInFreshBoy(page, SITE, FRESH!, FRESH!.boys[1]);
  await openItem(FRESH!.classId, 'my-island'); await stagingDb('PUT', locks(), null);
  await page.goto(URL_(), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60000 });
  // A House with the free starting coins.
  await page.locator('[data-pick-shop="house"]').click();
  await page.locator('[data-act="buy"]').click(); await page.locator('#confirmYes').click();
  await expect(page.locator('#hintText')).toContainText('Tap a green spot for your House', { timeout: 30000 });
  await page.locator('#island .tile.free').first().click({ force: true });
  const away = page.locator('[data-act="away"]');
  await expect(away).toBeVisible({ timeout: 30000 });
  for (const [width, height] of [[1366, 768], [1280, 640], [1100, 600]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(500);
    const onTop = await away.evaluate(b => { const r = b.getBoundingClientRect(); return [[.1, .2], [.5, .5], [.9, .8]].map(([x, y]) => { const e = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y); return e === b || b.contains(e) ? 'ok' : (e?.id || e?.className || 'nothing'); }); });
    expect(onTop, `${width}x${height}`).toEqual(['ok', 'ok', 'ok']);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  // Not now: nothing happens. Yes: it goes to My things and can be placed again.
  await away.click();
  await expect(page.locator('#confirm')).toContainText('Are you sure'); await shot(page, '3-Put-away-asks-first');
  await page.locator('#confirmNo').click();
  await page.waitForTimeout(1500); await expect(away).toBeVisible();
  await away.click(); await page.locator('#confirmYes').click();
  await expect(page.locator('#status')).toContainText('It is in My things', { timeout: 30000 });
  await expect(page.locator('[data-act="move"]')).toHaveText('Place');
  await shot(page, '4-after-Yes-the-House-is-in-My-things');
});
