import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { classAccess, freshBoys, openItem, signInFreshBoy, stagingDb, stagingSite, type Boy } from './fresh-boys';

// Monday 14 Dec 2026 (ET). 1) Tools stayed "Closed right now" for boys after the teacher opened them: opening used the clock of
// the boy's own computer. 2) Playground time was counted against Manhunt's minutes.
// Run with the workflow input students=5 (fresh fictional boys in a temporary class of their own).
const SITE = stagingSite(process.env.FTT_CLOCK_PREVIEW);
const FRESH = freshBoys(process.env.FTT_CLOCK_BOYS);
const SHOTS = process.env.FTT_CLOCK_SHOTS || path.join('staging-results', 'clock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE || !FRESH || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs the workflow with students=5');
test.setTimeout(420000);

const contexts: BrowserContext[] = [];
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

// A boy at a computer in another time zone whose clock is `wrongBy` ms wrong.
async function boyAt(browser: Browser, boy: Boy, wrongBy = 0, timezoneId = 'America/New_York') {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId });
  contexts.push(ctx);
  if (wrongBy) await ctx.addInitScript(ms => {
    const Real = Date;
    class Wrong extends Real { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(Real.now() + ms); } static now() { return Real.now() + ms; } }
    (window as any).Date = Wrong;
  }, wrongBy);
  await ctx.addInitScript(() => { try { localStorage.setItem('pgViewPrefV1', '2d'); } catch { /* 2D is quick */ } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await signInFreshBoy(page, SITE, FRESH!, boy);
  return page;
}

test('a tool the teacher opened for 20 minutes opens for a boy whose computer clock and time zone are wrong', async ({ browser }) => {
  const tool = 'chayus-meter', url = SITE + '/chayus-meter/index.html';
  await stagingDb('PUT', `${classAccess(FRESH!.classId)}/closedUntil/${tool}`, null);
  await openItem(FRESH!.classId, tool, 20 * 60000);
  const fast = await boyAt(browser, FRESH!.boys[0], 50 * 60000, 'Asia/Tokyo');
  expect(await fast.evaluate(() => Date.now()) - Date.now()).toBeGreaterThan(45 * 60000); // his clock really is wrong
  await fast.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(fast.getByRole('button', { name: /Turn on My Chayus Meter/ })).toBeVisible({ timeout: 45000 });
  await expect(fast.getByText('Closed right now')).toHaveCount(0);
  await shot(fast, '1-opened-tool-is-open-although-his-clock-is-50-minutes-fast');

  // His teacher's time ran out 5 minutes ago: a clock that is 50 minutes slow does not keep it open.
  await openItem(FRESH!.classId, tool, -5 * 60000);
  const slow = await boyAt(browser, FRESH!.boys[1], -50 * 60000, 'America/Los_Angeles');
  await slow.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(slow.getByText('Closed right now').first()).toBeVisible({ timeout: 45000 });
  await shot(slow, '2-ended-tool-is-closed-although-his-clock-is-50-minutes-slow');

  // The teacher opens it while the boy is looking at "Closed right now": it opens by itself.
  await openItem(FRESH!.classId, tool, 20 * 60000);
  await expect(slow.getByRole('button', { name: /Turn on My Chayus Meter/ })).toBeVisible({ timeout: 45000 });
  await shot(slow, '3-it-opens-by-itself-when-the-teacher-opens-it');
});

test('Playground: the lobby and Regular Tag do not use up Manhunt minutes, and Manhunt stops at its own limit', async ({ browser }) => {
  const c = FRESH!.classId, [a, b] = [FRESH!.boys[2], FRESH!.boys[3]];
  const timeOf = async (boy: Boy) => (await stagingDb('GET', `multiplayerCenter/workspaces/b3-2026/classes/${c}/gameTime/${nyDay()}/${boy.id}`)) || {};
  await openItem(c, 'tag'); await openItem(c, 'manhunt');
  await stagingDb('PUT', `${classAccess(c)}/dailyMinutes/manhunt`, 1);
  await stagingDb('PUT', `${classAccess(c)}/dailyMinutes/tag`, 30); // only a game with a limit is counted
  const pages = [await boyAt(browser, a), await boyAt(browser, b)];
  const move = async (ms: number, done?: () => Promise<boolean>) => {
    const until = Date.now() + ms; let i = 0;
    while (Date.now() < until && !(done && await done())) {
      const key = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'][i++ % 4];
      for (const p of pages) { await p.keyboard.down(key); }
      await pages[0].waitForTimeout(700);
      for (const p of pages) { await p.keyboard.up(key); }
    }
  };
  const start = async (mode: string) => {
    await pages[0].locator(`.pg-mode[data-mode="${mode}"]`).click();
    await pages[0].locator('#pgCreate').click();
    await expect(pages[0].locator('#pgRoom')).toBeVisible({ timeout: 30000 });
    await pages[1].locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' }).click({ timeout: 40000 });
    await expect(pages[0].locator('#pgStart')).toContainText('2 players', { timeout: 30000 });
    await pages[0].locator('#pgStart').click();
    for (const p of pages) await expect(p.locator('#pgGame')).toBeVisible({ timeout: 30000 });
  };
  // The page of the Manhunt card: he waits in the lobby, then plays Regular Tag there.
  for (const p of pages) { await p.goto(`${SITE}/multiplayer/playground.html?game=manhunt`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#pgLobby')).toBeVisible({ timeout: 60000 }); }
  await pages[0].waitForTimeout(25000);
  await start('tag'); await move(40000);
  await shot(pages[0], '4-playing-regular-tag-on-the-manhunt-page');
  for (const p of pages) await p.goto('about:blank');
  await pages[0].waitForTimeout(3000);
  const first = await timeOf(a);
  console.log('AFTER LOBBY + TAG', JSON.stringify(first));
  expect(first.manhunt || 0).toBe(0);
  expect(first.tag || 0).toBeGreaterThanOrEqual(20);

  // Manhunt with a 1 minute limit: it stops after its own minute, he is told why, and Regular Tag still starts.
  for (const p of pages) { await p.goto(`${SITE}/multiplayer/playground.html?game=tag`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#pgLobby')).toBeVisible({ timeout: 60000 }); }
  await start('manhunt');
  const told = pages[0].locator('#pgMessage', { hasText: /used your 1 minute of Manhunt today/ });
  await move(110000, () => told.isVisible());
  await expect(told).toBeVisible();
  await expect(pages[0].locator('#pgLobby')).toBeVisible();
  await shot(pages[0], '5-manhunt-minute-is-used-up-and-he-is-told');
  await pages[0].locator('.pg-mode[data-mode="manhunt"]').click(); await pages[0].locator('#pgCreate').click();
  await expect(told).toBeVisible(); await expect(pages[0].locator('#pgRoom')).toBeHidden();
  await pages[0].locator('.pg-mode[data-mode="tag"]').click(); await pages[0].locator('#pgCreate').click();
  await expect(pages[0].locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  await shot(pages[0], '6-regular-tag-still-opens');
  const then = await timeOf(a);
  console.log('AFTER MANHUNT', JSON.stringify(then));
  expect(then.manhunt).toBeGreaterThanOrEqual(45); expect(then.manhunt).toBeLessThanOrEqual(75);
});
