import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Playground games: cleanup re-armed after a reconnect, the boy keeps his name after a drop, one tab per boy.
// On a staging PREVIEW channel with two fictional boys in YOUR OWN temporary class:
//   node scripts/staging-stability-boys.mjs create --count 2 --name pgtabs --out <file.json>     (kept outside the repo)
//   FTT_PG_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_PG_BOYS=<file.json> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/playground-reconnect.spec.ts --workers=1
//   node scripts/staging-stability-boys.mjs delete <classId> --count 2
const SITE = String(process.env.FTT_PG_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PG_PREVIEW must be a fun-torah-tools-staging address.');
const boysFile = process.env.FTT_PG_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_PG_BOYS, 'utf8')) : null;
const CLASS: string = boysFile?.classId || '';
const boys: { name: string; passcode: string }[] = (boysFile?.boys || []).slice(0, 2);
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('The class must be your own temporary TEST-… class.');
const SHOTS = process.env.FTT_PG_SHOTS || path.join('staging-results', 'playground-reconnect');
fs.mkdirSync(SHOTS, { recursive: true });
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || !CLASS || boys.length < 2, 'NOT VERIFIED: set FTT_PG_PREVIEW and FTT_PG_BOYS to run this');

const contexts: BrowserContext[] = [];
const pages: Page[] = [];
async function newBoy(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { d.accept().catch(() => undefined); });
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  return page;
}
async function signIn(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: new RegExp('Temp Test ' + CLASS.slice(5), 'i') });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const url = () => `${SITE}/multiplayer/playground.html?classId=${encodeURIComponent(CLASS)}&game=tag`;
const chip = (page: Page, name: string) => page.locator('#pgRoster .pg-person', { hasText: name });
const online = (page: Page, name: string) => page.locator('#pgOnline .pg-person', { hasText: name });
const offline = (page: Page) => page.evaluate(`firebase.database().goOffline()`);
const onlineAgain = (page: Page) => page.evaluate(`firebase.database().goOnline()`);

test.beforeAll(async ({ browser }) => {
  for (let i = 0; i < 2; i++) { const p = await newBoy(browser); await signIn(p, boys[i]); pages.push(p); }
  for (const p of pages) await p.goto(url(), { waitUntil: 'domcontentloaded' });
});
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

test('1. both boys see each other online, then boy 1 starts a room and boy 2 joins', async () => {
  await expect(online(pages[1], boys[0].name)).toBeVisible({ timeout: 45000 });
  await expect(online(pages[0], boys[1].name)).toBeVisible({ timeout: 45000 });
  await pages[0].locator('#pgCreate').click();
  await expect(pages[0].locator('#pgRoom')).toBeVisible({ timeout: 20000 });
  const join = pages[1].locator('#pgRooms button', { hasText: 'Join' }).first();
  await expect(join).toBeVisible({ timeout: 30000 });
  await join.click();
  await expect(chip(pages[1], boys[0].name)).toBeVisible({ timeout: 20000 });
  await expect(chip(pages[0], boys[1].name)).toBeVisible({ timeout: 20000 });
  await shot(pages[1], 'boy2-in-room-sees-boy1');
});

test('2. a drop and reconnect: boy 1 keeps his name, and his "left" cleanup works again on a second drop', async () => {
  for (let round = 1; round <= 2; round++) {
    await offline(pages[0]);
    // The server removes him when his connection closes: boy 2 sees him leave the room.
    await expect(chip(pages[1], boys[0].name)).toBeHidden({ timeout: 30000 });
    if (round === 1) await shot(pages[1], 'boy2-sees-boy1-gone-after-first-drop');
    await onlineAgain(pages[0]);
    // He is back, with his own name (not "Player").
    await expect(chip(pages[1], boys[0].name)).toBeVisible({ timeout: 30000 });
    await expect(pages[1].locator('#pgRoster .pg-person', { hasText: /^\s*Player\b/ })).toHaveCount(0);
    if (round === 1) await shot(pages[1], 'boy2-sees-boy1-back-with-his-name');
  }
  // After two drops he can still leave normally and is back in the lobby.
  await pages[0].locator('#pgLeave').click();
  await expect(pages[0].locator('#pgLobby')).toBeVisible({ timeout: 20000 });
  await expect(chip(pages[1], boys[0].name)).toBeHidden({ timeout: 20000 });
});

test('3. a second tab of the same boy stays out, and closing it does not remove the first', async () => {
  const second = await pages[1].context().newPage();
  await signIn(second, boys[1]);   // the site keeps a sign-in per tab, so the second tab signs in as the same boy
  await second.goto(url(), { waitUntil: 'domcontentloaded' });
  await expect(second.locator('#pgMessage')).toContainText('already open in another tab', { timeout: 45000 });
  await expect(second.locator('#pgLobby')).toBeHidden();
  await shot(second, 'second-tab-stays-out');
  await second.close();
  // Boy 2's first tab is still online for boy 1 (a shared node would have been removed by the second tab).
  await pages[0].waitForTimeout(3000);
  await expect(online(pages[0], boys[1].name)).toBeVisible({ timeout: 20000 });
  await shot(pages[0], 'boy1-still-sees-boy2-after-second-tab-closed');
});
