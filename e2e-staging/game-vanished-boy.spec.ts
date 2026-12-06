import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// A card/board game must not freeze on a boy who vanished: after ~30 s of silence the others see "Continue without him?" and the game goes on.
// On a staging PREVIEW channel (the preview must be built from this branch and the staging multiplayerGameAction deployed from it) with three
// fictional boys in YOUR OWN temporary class:
//   node scripts/staging-stability-boys.mjs create --count 3 --name vanish --out <file.json>     (kept outside the repo)
//   FTT_VB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_VB_BOYS=<file.json> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/game-vanished-boy.spec.ts --workers=1
//   node scripts/staging-stability-boys.mjs delete <classId> --count 3
const SITE = String(process.env.FTT_VB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_VB_PREVIEW must be a fun-torah-tools-staging address.');
const boysFile = process.env.FTT_VB_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_VB_BOYS, 'utf8')) : null;
const CLASS: string = boysFile?.classId || '';
const boys: { name: string; passcode: string }[] = (boysFile?.boys || []).slice(0, 3);
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('The class must be your own temporary TEST-… class.');
const SHOTS = process.env.FTT_VB_SHOTS || path.join('staging-results', 'game-vanished-boy');
fs.mkdirSync(SHOTS, { recursive: true });
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || boys.length < 3, 'NOT VERIFIED: set FTT_VB_PREVIEW and FTT_VB_BOYS to run this');

const contexts: BrowserContext[] = [];
async function newBoy(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { d.accept().catch(() => undefined); });
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  return { ctx, page };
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
const game = (extra: string) => `${SITE}/multiplayer/game.html?game=uno-style&classId=${encodeURIComponent(CLASS)}${extra}`;
const continueButton = (page: Page) => page.getByRole('button', { name: /Continue without/ });

test('three boys play; one vanishes with no goodbye; the others are offered "Continue without him?" and the game goes on', async ({ browser }) => {
  const b = [] as { ctx: BrowserContext; page: Page }[];
  for (let i = 0; i < 3; i++) { const x = await newBoy(browser); await signIn(x.page, boys[i]); b.push(x); }
  const [p1, p2, p3] = b.map(x => x.page);

  await p1.goto(game(''), { waitUntil: 'domcontentloaded' });
  await expect(p1.locator('#roomCode')).toContainText('Room code', { timeout: 45000 });
  const code = ((await p1.locator('#roomCode').textContent()) || '').replace(/\D/g, '');
  expect(code).toMatch(/^\d{4,8}$/);
  for (const p of [p2, p3]) await p.goto(game(`&b3Multiplayer=join&b3MultiplayerRoom=${code}`), { waitUntil: 'domcontentloaded' });
  for (const p of [p1, p2, p3]) await expect(p.locator('#players')).toContainText(boys[2].name, { timeout: 45000 });
  await p1.getByRole('button', { name: 'Start game', exact: true }).click();
  for (const p of [p1, p2, p3]) await expect(p.locator('#roomState')).toContainText(/playing|turn/i, { timeout: 45000 });
  await shot(p1, 'three-boys-playing');

  // Control: while every page is reporting in, nobody is offered "Continue without" even after 35 s of nobody moving.
  await p1.waitForTimeout(35000);
  await expect(continueButton(p1)).toHaveCount(0);
  await expect(continueButton(p2)).toHaveCount(0);
  await shot(p1, 'nobody-moved-35s-but-everyone-here-no-prompt');

  // Boy 3 vanishes: his page just closes (no "leave" is sent).
  await b[2].ctx.close();
  await expect(continueButton(p1)).toBeVisible({ timeout: 70000 });
  await expect(continueButton(p2)).toBeVisible({ timeout: 20000 });
  await expect(p1.locator('#actions')).toContainText(boys[2].name);
  await expect(p1.locator('#actions')).toContainText("hasn't answered for 30 seconds");
  await shot(p1, 'boy3-vanished-continue-without-him-offered');
  await shot(p2, 'boy3-vanished-boy2-sees-it-too');

  await continueButton(p1).click();
  await expect(continueButton(p1)).toHaveCount(0, { timeout: 20000 });
  await expect(continueButton(p2)).toHaveCount(0, { timeout: 20000 });
  await expect(p1.locator('#players')).not.toContainText(boys[2].name);
  await expect(p2.locator('#players')).not.toContainText(boys[2].name);
  await expect(p1.locator('#roomState')).toContainText(/playing|turn/i);
  await shot(p1, 'after-continue-game-goes-on-with-two-boys');
});

test('a boy whose game tab sits in the background (Zoom) with throttled timers still counts as present', async ({ browser }) => {
  const b = [] as { ctx: BrowserContext; page: Page }[];
  for (let i = 0; i < 3; i++) { const x = await newBoy(browser); await signIn(x.page, boys[i]); b.push(x); }
  const [p1, p2, p3] = b.map(x => x.page);
  // Boy 3's tab is hidden and the browser has throttled its timers hard: a 10 s report-in only fires every 2 minutes.
  await p3.addInitScript(() => {
    const real = window.setInterval.bind(window);
    (window as any).setInterval = (f: any, ms: number, ...a: any[]) => real(f, ms >= 10000 ? 120000 : ms, ...a);
    Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
  });
  await p1.goto(game(''), { waitUntil: 'domcontentloaded' });
  await expect(p1.locator('#roomCode')).toContainText('Room code', { timeout: 45000 });
  const code = ((await p1.locator('#roomCode').textContent()) || '').replace(/\D/g, '');
  for (const p of [p2, p3]) await p.goto(game(`&b3Multiplayer=join&b3MultiplayerRoom=${code}`), { waitUntil: 'domcontentloaded' });
  for (const p of [p1, p2, p3]) await expect(p.locator('#players')).toContainText(boys[2].name, { timeout: 45000 });
  await p1.getByRole('button', { name: 'Start game', exact: true }).click();
  for (const p of [p1, p2, p3]) await expect(p.locator('#roomState')).toContainText(/playing|turn/i, { timeout: 45000 });
  // 80 s with nobody moving: a visible boy this quiet would be offered "Continue without him" after 30 s. The hidden boy is not.
  await p1.waitForTimeout(80000);
  await expect(continueButton(p1)).toHaveCount(0);
  await expect(continueButton(p2)).toHaveCount(0);
  await expect(p1.locator('#players')).toContainText(boys[2].name);
  await shot(p1, 'hidden-tab-boy3-80s-throttled-still-present-no-prompt');
});

test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
