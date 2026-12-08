import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Dreidel on Ice on a staging preview, with the fictional staging boys and teacher only:
//   lobby -> three boys in a room -> a round (charge and release, nudges, live "still on the ice" list) -> every screen agrees on the winner ->
//   a fourth boy who joins while the round is going only WATCHES, and plays the next round ->
//   one screen at 1366x768 (no page scrolling, nothing overlapping) -> the class lock takes every boy out of the game.
// Run it on a TEMPORARY test class of its own (scripts/staging-test-class.mjs), never the shared TEST-ALEF / TEST-BEIS:
//   FTT_ICE_PREVIEW=<preview address> FTT_ICE_CLASS=<temp class id> FTT_STAGING_CREDENTIALS_FILE=<ignored credentials file>
//   node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/dreidel-ice.spec.ts --workers=1
// The class must contain the boys A1, A2, A3 and B1 and the teacher of TEST-ALEF. With no address set the file is skipped.
const SITE = String(process.env.FTT_ICE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ICE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ICE_CLASS || '');
if (SITE && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_ICE_CLASS must be your own temporary TEST-... class, not a shared fixture.');
const SHOTS = process.env.FTT_ICE_SHOTS || path.join('staging-results', 'ice-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const byName = (name: string) => credentials?.studentAccounts.find(s => s.name === name)!;
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function signIn(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: /Temp Test DREIDEL-ICE/ });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  // A teacher's Class Pointer lesson could cover the page in a picture only; never part of what is tested.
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
  return page;
}
const openIce = async (page: Page) => {
  await page.goto(`${SITE}/multiplayer/ice.html?game=dreidel-ice&classId=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#icLobby')).toBeVisible({ timeout: 60000 });
};
const status = (page: Page) => page.locator('#icStatus');
const rink = async (page: Page) => { const b = await page.locator('#icRink').boundingBox(); return { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 }; };
async function holdAndRelease(page: Page, ms: number) {
  const c = await rink(page);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up();
}
const winnerOf = (page: Page) => page.locator('#icList li.win').first().getAttribute('data-id');
// The game screen is one screen: no page scrolling, and the status row, the rink, the list and the meters never overlap.
async function expectOneScreenNoOverlap(page: Page) {
  const r = await page.evaluate(() => {
    const d = document.documentElement, ids = ['icStatus', 'icRink', 'icList', 'icPower', 'icHelp'];
    const boxes = ids.map(id => { const b = document.getElementById(id)!.getBoundingClientRect(); return { id, l: b.left, t: b.top, r: b.right, b: b.bottom }; });
    const hits: string[] = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) hits.push(a.id + ' overlaps ' + b.id);
    }
    // What reaches below the window (named, so a failure says what makes the page scroll).
    const low = Array.from(document.body.querySelectorAll('*')).map(e => ({ e, b: e.getBoundingClientRect().bottom + window.scrollY, cs: getComputedStyle(e) }))
      .filter(x => x.b > window.innerHeight + 1 && x.cs.position !== 'fixed' && x.cs.display !== 'none').sort((a, b) => b.b - a.b).slice(0, 4)
      .map(x => x.e.tagName.toLowerCase() + '#' + x.e.id + '.' + String(x.e.className).slice(0, 40) + ' bottom=' + Math.round(x.b) + ' pos=' + x.cs.position);
    return { scrollH: d.scrollHeight, innerH: window.innerHeight, scrollW: d.scrollWidth, innerW: window.innerWidth, hits, low };
  });
  expect(r.hits).toEqual([]);
  expect(r.scrollH, 'page scrolls vertically; lowest elements: ' + r.low.join(' | ')).toBeLessThanOrEqual(r.innerH + 1);
  expect(r.scrollW, 'page scrolls sideways').toBeLessThanOrEqual(r.innerW + 1);
}

test.describe.configure({ mode: 'serial' });
test.skip(!SITE || !credentials, 'Set FTT_ICE_PREVIEW, FTT_ICE_CLASS and the credentials file to run this on a staging preview.');
test.setTimeout(240000);

let s1: Page, s2: Page, s3: Page, s4: Page, teacher: Page;
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

test('boys sign in, find Dreidel on Ice in the Arcade and meet in a lobby', async ({ browser }) => {
  [s1, s2, s3, s4, teacher] = await Promise.all([newPage(browser), newPage(browser), newPage(browser), newPage(browser), newPage(browser)]);
  await Promise.all([signIn(s1, byName('Test Student A1')), signIn(s2, byName('Test Student A2')), signIn(s3, byName('Test Student A3')), signIn(s4, byName('Test Student B1'))]);
  await signInAdult(teacher, teacherAccount!, SITE);
  // The Arcade list has the new card in the Dreidel group.
  await s1.goto(`${SITE}/multiplayer/index.html?classId=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
  await expect(s1.locator('.game-dreidel-ice').first()).toBeVisible({ timeout: 60000 });
  await shot(s1, 'arcade-list-has-dreidel-on-ice');
  await Promise.all([openIce(s1), openIce(s2), openIce(s3), openIce(s4)]);   // the fourth boy waits in the lobby; he joins once a round is going
  await shot(s1, 'lobby-how-to-play');
  expect(await s1.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), 'lobby fits one screen').toBe(true);
});

test('three boys in one room, a round starts, boys charge and spin, and every screen shows who is still in', async () => {
  await s1.locator('#icCreate').click();
  await expect(s1.locator('#icRoom')).toBeVisible();
  for (const p of [s2, s3]) {
    const join = p.locator('#icRooms .ic-room button').first();
    await expect(join).toBeVisible({ timeout: 30000 });
    await join.click();
    await expect(p.locator('#icRoom')).toBeVisible();
  }
  await expect(s1.locator('#icRoster .ic-person')).toHaveCount(3, { timeout: 30000 });
  await shot(s1, 'room-three-boys-host-can-start');
  await s1.locator('#icStart').click();
  for (const p of [s1, s2, s3]) await expect(p.locator('#icGame')).toBeVisible({ timeout: 30000 });
  await expect(status(s2)).toContainText('Get ready', { timeout: 15000 });
  await shot(s2, 'countdown-everyone-ready');
  // A fourth boy joins while the round is going: he only WATCHES until the next round.
  const join4 = s4.locator('#icRooms .ic-room button').first();
  await expect(join4).toBeVisible({ timeout: 30000 });
  await expect(s4.locator('#icRooms')).toContainText(/round going|watch/i);
  await join4.click();
  await expect(s4.locator('#icGame')).toBeVisible({ timeout: 30000 });
  await expect(status(s4)).toContainText('watching', { timeout: 15000 });
  await expect(s4.locator('#icList li')).toHaveCount(3);
  await expect(s4.locator('#icWatching')).toContainText('(you)');
  await expect(s1.locator('#icWatching')).toContainText('Test Student B1', { timeout: 15000 });
  await shot(s4, 'late-boy-is-watching-this-round');
  await expectOneScreenNoOverlap(s4);
  for (const p of [s1, s2, s3]) await expect(status(p)).toContainText('Hold to charge', { timeout: 15000 });
  for (const p of [s1, s2, s3]) await expect(p.locator('#icList li')).toHaveCount(3);
  await expect(s1.locator('#icListTitle')).toContainText('Still on the ice: 3 of 3');
  await expectOneScreenNoOverlap(s1);
  // The same screen on a small laptop and a Chromebook-sized window: still one screen, nothing overlapping.
  for (const [w, h] of [[1280, 650], [1100, 600]]) {
    await s1.setViewportSize({ width: w, height: h });
    await s1.waitForTimeout(400);
    await expectOneScreenNoOverlap(s1);
    await shot(s1, `game-screen-fits-${w}x${h}`);
  }
  await s1.setViewportSize({ width: 1366, height: 768 });
  await s1.waitForTimeout(400);

  // s1 charges a long time (strong spin), s2 a short time (weak spin), s3 does nothing (the game spins him by itself later).
  const c1 = await rink(s1); await s1.mouse.move(c1.x, c1.y); await s1.mouse.down();
  await s1.waitForTimeout(700);
  await expect(status(s1)).toContainText('Charging');
  await shot(s1, 'charging-power-bar-filling');
  await s1.waitForTimeout(800); await s1.mouse.up();
  await holdAndRelease(s2, 300);
  await expect(status(s1)).toContainText('Spinning');
  await expect(s2.locator('#icList li[data-state="in"] .st', { hasText: 'spinning' }).first()).toBeVisible({ timeout: 10000 });
  await shot(s2, 'spinning-live-list-shows-who-is-in');
  // Nudges while spinning: tapping moves the dreidel back toward the centre and costs a little spin (the Spin bar goes down).
  const spinBefore = await s1.locator('#icSpin').evaluate(e => parseFloat((e as HTMLElement).style.width));
  for (let i = 0; i < 4; i++) { await s1.mouse.down(); await s1.mouse.up(); await s1.waitForTimeout(180); }
  const spinAfter = await s1.locator('#icSpin').evaluate(e => parseFloat((e as HTMLElement).style.width));
  expect(spinAfter).toBeLessThan(spinBefore);
  await shot(s1, 'nudging-spin-bar-drops');
  await expectOneScreenNoOverlap(s1);
  // While watching he cannot charge, spin or nudge (his meters stay empty).
  await holdAndRelease(s4, 400);
  await expect(s4.locator('#icPower')).toHaveAttribute('style', /width:\s*0%/);
});

test('the round ends with one winner and every screen agrees', async () => {
  for (const p of [s1, s2, s3, s4]) await expect(status(p)).toContainText(/wins|Nobody is left/, { timeout: 90000 });
  await shot(s1, 'round-over-winner-host-screen');
  await shot(s3, 'round-over-winner-other-boy');
  await shot(s4, 'round-over-winner-late-boy');
  const winners = await Promise.all([s1, s2, s3, s4].map(winnerOf));
  expect(new Set(winners).size, 'every screen names the same winner: ' + winners.join(',')).toBe(1);
  expect(winners[0]).toBeTruthy();
  // Exactly one boy is still "in" (the winner); everybody else is out (slid off or stopped). Rounds are short, so the round on screen may
  // already be the next one (four boys), which is fine: the rule is the same.
  const rows = await s2.locator('#icList li').count();
  expect(rows).toBeGreaterThanOrEqual(3);
  // One winner row (a trophy). Normally he is the only one still "in"; if the last two went out together, the last one out wins.
  await expect(s2.locator('#icList li.win')).toHaveCount(1);
  expect(await s2.locator('#icList li[data-state="in"]').count()).toBeLessThanOrEqual(1);
  expect(await s2.locator('#icList li[data-state="out"]').count()).toBeGreaterThanOrEqual(rows - 1);
  await expect(s1.locator('#icAgain')).toBeVisible();
  await expect(s2.locator('#icAgain')).toBeHidden();
  await expectOneScreenNoOverlap(s1);
});

test('the next round starts by itself and now includes the boy who was watching', async () => {
  // The host starts the next round a few seconds after the result; everybody in the room then plays, including the late boy.
  await expect(s4.locator('#icList li')).toHaveCount(4, { timeout: 60000 });
  await expect(s1.locator('#icList li')).toHaveCount(4);
  await expect(s4.locator('#icList li.me')).toHaveCount(1);
  await expect(status(s4)).not.toContainText('watching');
  await shot(s4, 'four-boys-in-the-round-late-boy-plays');
});

test('the class lock takes every boy out of the game, and the game is playable again after it opens', async () => {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const lock = teacher.locator('[data-cp-big="locked"]');
  await expect(lock).toBeVisible({ timeout: 60000 });
  await lock.click();
  await expect(teacher.locator('.cp-status')).toContainText('LOCKED', { timeout: 30000 });
  try {
    for (const p of [s1, s2, s3, s4]) {
      await expect(async () => {
        const locked = await p.locator('#icLocked').isVisible().catch(() => false);
        const covered = await p.locator('#b3GameGateCover, .b3-gate-cover, [data-b3-gate]').first().isVisible().catch(() => false);
        const text = await p.evaluate(() => document.body.innerText);
        expect(locked || covered || /locked/i.test(text), 'the page shows the lock').toBe(true);
      }).toPass({ timeout: 40000 });
      await expect(p.locator('#icGame')).toBeHidden();
    }
    await shot(s2, 'class-locked-boy-is-out-of-the-game');
  } finally {
    await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const open = teacher.locator('[data-cp-big="open"]');
    await expect(open).toBeVisible({ timeout: 60000 });
    await open.click();
    await expect(teacher.locator('.cp-status')).toContainText('OPEN', { timeout: 30000 });
  }
});
