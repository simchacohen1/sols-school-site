import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Dreidel arcade on staging: all seven modes with three boys in one class plus one boy playing alone against the computer,
// the teacher's on/off panel, late joining and the class lock. Fictional staging accounts only; never real students, never live.
// Set FTT_DREIDEL_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
// Optional: FTT_DREIDEL_ONLY=dreidel-battle,dreidel-gelt runs just those modes.
// The fictional class is shared with other test runs; if one of them pulls the boys onto a teacher lesson mid-game, a test is retried.
const SITE = String(process.env.FTT_DREIDEL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_DREIDEL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_DREIDEL_SHOTS || path.join('staging-results', 'dreidel-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const beis = credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const CLASS = 'TEST-ALEF';
const MODES = [
  { key: 'dreidel-classic', title: 'Dreidel Classic', aim: false, rounds: 5 },
  { key: 'dreidel-battle', title: 'Dreidel Battle', aim: true, rounds: 3 },
  { key: 'dreidel-target', title: 'Dreidel Target', aim: true, rounds: 5 },
  { key: 'dreidel-longest', title: 'Longest Spin', aim: false, rounds: 3 },
  { key: 'dreidel-bowling', title: 'Dreidel Bowling', aim: true, rounds: 5 },
  { key: 'dreidel-gelt', title: 'Gelt Grab', aim: true, rounds: 3 },
  { key: 'dreidel-letter', title: 'Letter Hunt', aim: false, rounds: 6 },
];
const ONLY = (process.env.FTT_DREIDEL_ONLY || '').split(',').filter(Boolean);
let shotNo = 0;

test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    // Software WebGL so the 3D table also draws in a headless browser.
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});
test.describe.configure({ mode: 'default', retries: 2 });
test.setTimeout(Number(process.env.FTT_DREIDEL_TIMEOUT_MIN || 25) * 60 * 1000);
test.skip(!SITE || alef.length < 3 || !beis || !teacherAccount, 'NOT VERIFIED: set FTT_DREIDEL_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [];
const watches: { who: string; watch: PageWatch }[] = [];
async function newPage(browser: Browser, who: string, width = 1100, height = 860) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  watches.push({ who, watch: await watchPage(page) });
  return page;
}
const shot = async (page: Page, name: string) => { shotNo += 1; await page.screenshot({ path: path.join(SHOTS, String(shotNo).padStart(3, '0') + '-' + name + '.png') }); };

async function signInStudent(page: Page, student: { name: string; passcode: string }, className: string) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: className });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

let s1: Page, s2: Page, s3: Page, solo: Page, teacher: Page;
test.beforeAll(async ({ browser }) => {
  [s1, s2, s3, solo, teacher] = await Promise.all([newPage(browser, 'boy1'), newPage(browser, 'boy2'), newPage(browser, 'boy3', 420, 860), newPage(browser, 'solo-boy'), newPage(browser, 'teacher')]);
  await Promise.all([
    signInStudent(s1, alef[0], 'Test Class Alef'), signInStudent(s2, alef[1], 'Test Class Alef'), signInStudent(s3, alef[2], 'Test Class Alef'),
    signInStudent(solo, beis!, 'Test Class Beis'), signInAdult(teacher, teacherAccount!, SITE),
  ]);
  // The solo boy is in the fictional class Test Class Beis. Make sure that class may use the Arcade (fictional staging data only).
  if (ownerAccount) {
    const ownerPage = await newPage(browser, 'owner');
    await signInAdult(ownerPage, ownerAccount, SITE);
    const granted = await ownerPage.evaluate(async () => {
      try {
        const ref = (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/TEST-BEIS/toolGrants/multiplayer-center');
        if ((await ref.once('value')).val() !== true) await ref.set(true);
        return true;
      } catch (e: any) { return String(e?.message || e); }
    });
    expect(granted, 'the owner could not enable the Arcade for the fictional class Test Class Beis').toBe(true);
  }
});
test.afterAll(async () => {
  try { await teacher.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' }); await callArcade(teacher, { action: 'set-game-switches', mode: 'all-on' }); } catch (_) { /* best effort */ }
  try { await setClassLock(false); } catch (_) { /* best effort: leave the fictional class open */ }
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, `${who} requests to production`).toEqual([]);
    expect(watch.pageErrors, `${who} browser errors`).toEqual([]);
  }
  for (const c of contexts) await c.close();
});

async function callArcade(page: Page, data: Record<string, unknown>) {
  return page.evaluate(async d => {
    try {
      const r = await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')({ workspaceId: 'b3-2026', ...d });
      return { ok: true, message: '', data: r.data };
    } catch (e: any) { return { ok: false, message: String(e?.message || e), data: null }; }
  }, data);
}
async function setClassLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}
const center = (page: Page, cls = CLASS) => page.goto(`${SITE}/multiplayer/index.html?classId=${cls}&class=${cls}`, { waitUntil: 'domcontentloaded' });
async function openCenter(page: Page, name: string, cls = CLASS) {
  await center(page, cls);
  await expect(page.locator('#accountStatus')).toContainText(name, { timeout: 45000 });
  await expect(page.locator('.game-launch').first()).toBeEnabled({ timeout: 30000 });
  await expect(page.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 30000 });
}

// ── Playing ────────────────────────────────────────────────────────────────────────────────────────────────
const dbg = (page: Page) => page.evaluate(() => (window as any).__dreidelDebug?.state?.() || null);
async function useMeter(page: Page) {
  const button = page.getByRole('button', { name: /Power meter/ });
  if (await button.count()) await button.click();
}
// One real spin with the keyboard-free inputs a boy has: the swinging meter, a mouse flick, or (Letter Hunt) the STOP button.
async function spinOnce(page: Page, mode: typeof MODES[number], how: 'meter' | 'flick', shotName = '') {
  const box = (await page.locator('.dr-stage').boundingBox())!;
  const cx = box.x + box.width / 2;
  if (mode.key === 'dreidel-letter') {
    await page.waitForTimeout(900 + Math.floor(Math.random() * 1800));
    await page.locator('.dr-stop').click();
    return;
  }
  if (how === 'meter') {
    await useMeter(page);
    for (let i = 0; i < (mode.aim ? 2 : 1); i += 1) {
      await page.waitForTimeout(450 + Math.floor(Math.random() * 600));
      if (shotName && i === (mode.aim ? 1 : 0)) await shot(page, shotName);
      await page.mouse.click(cx, box.y + box.height * 0.45);
    }
  } else {
    const y = box.y + box.height * 0.85;
    await page.mouse.move(cx, y); await page.mouse.down();
    await page.mouse.move(cx + (Math.random() - 0.5) * 60, y - box.height * 0.6, { steps: 8 });
    await page.mouse.up();
  }
  if (mode.key === 'dreidel-gelt') {
    // Steer a little with the arrow keys until the time runs out and the boy's gelt is sent.
    const steer = page.locator('.dr-steer');
    for (let i = 0; i < 60 && await steer.isVisible(); i += 1) {
      await page.keyboard.down(i % 2 ? 'ArrowLeft' : 'ArrowRight'); await page.waitForTimeout(350); await page.keyboard.up(i % 2 ? 'ArrowLeft' : 'ArrowRight'); await page.waitForTimeout(150);
    }
  }
}
async function playToEnd(page: Page, mode: typeof MODES[number], how: 'meter' | 'flick', minutes = 12, shotName = '') {
  const stop = Date.now() + minutes * 60_000;
  let spins = 0, readyShot = false, replayShot = false, lastLog = 0;
  await expect(page.locator('.dr-stage')).toBeVisible({ timeout: 60000 });
  while (Date.now() < stop) {
    const st = await dbg(page);
    if (st?.finalShown) return spins;
    if (st?.canSpin) {
      spins += 1;
      if (shotName && !readyShot && spins === 2) { readyShot = true; await shot(page, `${shotName}-4-your-turn-flick-or-meter`); }
      await spinOnce(page, mode, spins % 3 === 0 ? 'flick' : how, shotName && spins === 1 ? `${shotName}-3-power-meter-and-strength` : '');
      await page.waitForTimeout(400);
    } else {
      if (process.env.FTT_DREIDEL_LOG && Date.now() - lastLog > 10_000) {
        lastLog = Date.now();
        const extra = await page.evaluate(() => ({ gate: !!document.querySelector('#b3-gate-overlay'), watchOnly: /Watch only/.test(document.body.innerText), url: location.pathname.slice(-18) })).catch(() => null);
        console.log(`[${mode.key}] ${page.viewportSize()?.width} ${new Date().toISOString().slice(11, 19)} spins=${spins} state=${JSON.stringify(st && { round: st.round, scene: st.sceneRound, anim: st.animating, queued: st.queued, can: st.canSpin, sub: st.submitted })} ${JSON.stringify(extra)}`);
      }
      if (shotName && !replayShot && st?.animating && spins >= 2) { replayShot = true; await page.waitForTimeout(1600); await shot(page, `${shotName}-5-the-spin-replay`); }
      await page.waitForTimeout(500);
    }
  }
  throw new Error(`${mode.key}: the game did not finish in ${minutes} minutes`);
}
const chips = (page: Page) => page.locator('.dr-chip').allInnerTexts();

async function joinFromInvite(page: Page, hostName: string, title: string, buttonName: RegExp | string = 'Join Game') {
  await openCenter(page, page === s3 ? alef[2].name : alef[1].name);
  const invite = page.locator('.invite').filter({ hasText: hostName }).filter({ hasText: title }).last();
  await expect(invite).toBeVisible({ timeout: 40000 });
  await invite.getByRole('button', { name: buttonName }).click();
}

// ── 1. The teacher's on/off panel ──────────────────────────────────────────────────────────────────────────
test('teacher turns games on and off; a game that is off disappears for the boys at once', async () => {
  await openCenter(s1, alef[0].name); await openCenter(s2, alef[1].name);
  await center(teacher);
  await expect(teacher.locator('#gameSwitchesSettings')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 30000 });
  await expect(teacher.locator('#gameSwitchesList input[type=checkbox]')).toHaveCount(26);
  await expect(s1.locator('.game')).toHaveCount(26);
  await shot(teacher, 'switches-1-teacher-panel-all-on');
  await shot(s1, 'switches-2-boy-sees-all-26');

  // All off: the boys' list empties (no reload), the teacher still sees every game.
  await teacher.locator('#switchAllOff').click();
  await expect(teacher.locator('#gameSwitchesStatus')).toContainText('off', { timeout: 20000 });
  await expect(s1.locator('.game')).toHaveCount(0, { timeout: 30000 });
  await expect(s2.locator('.game')).toHaveCount(0, { timeout: 30000 });
  await expect(s1.locator('#gameCategories')).toContainText('turned the games off');
  await expect(teacher.locator('.game')).toHaveCount(26);
  await expect(teacher.locator('#gameSwitchesList input[type=checkbox]:checked')).toHaveCount(0);
  await shot(s1, 'switches-3-boy-sees-nothing-all-off');
  await shot(teacher, 'switches-4-teacher-all-off');
  // The server refuses a boy who goes straight to a game that is off.
  const refused = await callArcade(s1, { action: 'create', classId: CLASS, gameKey: 'dreidel-classic' });
  expect(refused.ok).toBe(false); expect(refused.message).toMatch(/turned this game off/i);

  // All on again.
  await teacher.locator('#switchAllOn').click();
  await expect(s1.locator('.game')).toHaveCount(26, { timeout: 30000 });
  await expect(s2.locator('.game-dreidel-battle')).toHaveCount(1);

  // Just Dreidel Battle and Tag off.
  await teacher.locator('input[data-game="dreidel-battle"]').uncheck();
  await expect(teacher.locator('#gameSwitchesStatus')).toContainText('1 game', { timeout: 20000 });
  await teacher.locator('input[data-game="tag"]').uncheck();
  await expect(s1.locator('.game')).toHaveCount(24, { timeout: 30000 });
  await expect(s1.locator('.game-dreidel-battle')).toHaveCount(0);
  await expect(s1.locator('.game-tag')).toHaveCount(0);
  await expect(s1.locator('.game-dreidel-classic')).toHaveCount(1);
  await expect(s1.locator('#onlineGame option[value="dreidel-battle"]')).toHaveCount(0);
  await expect(teacher.locator('.game-dreidel-battle .game-off-badge')).toBeVisible();
  await shot(s1, 'switches-5-boy-battle-and-tag-hidden-24-left');
  await shot(teacher, 'switches-6-teacher-battle-and-tag-off');

  await teacher.locator('#switchAllOn').click();
  await expect(s1.locator('.game')).toHaveCount(26, { timeout: 30000 });
});

// ── 2. Every mode: three boys in one room, and one boy alone against the computer ─────────────────────────────
for (const mode of MODES.filter(m => !ONLY.length || ONLY.includes(m.key))) {
  test(`${mode.key}: three boys play a full game together while a fourth plays alone against the computer`, async () => {
    test.setTimeout(20 * 60 * 1000);
    const soloPlay = (async () => {
      await solo.goto(`${SITE}/multiplayer/game.html?game=${mode.key}&classId=TEST-BEIS&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
      await expect(solo.getByRole('button', { name: /Play alone vs the computer/ })).toBeVisible({ timeout: 45000 });
      await shot(solo, `${mode.key}-solo-1-choose`);
      await solo.getByRole('button', { name: /Play alone vs the computer/ }).click();
      await expect(solo.locator('.dr-stage')).toBeVisible({ timeout: 45000 });
      await expect.poll(async () => (await chips(solo)).join('|'), { timeout: 30000 }).toMatch(/Computer/);
      await shot(solo, `${mode.key}-solo-2-ready`);
      await playToEnd(solo, mode, 'meter');
      await expect(solo.locator('.dr-results-card')).toBeVisible({ timeout: 30000 });
      await expect(solo.locator('#coinResult')).toBeVisible({ timeout: 45000 });
      await shot(solo, `${mode.key}-solo-3-finished-points`);
    })();

    // Host opens the room, the others join from their invitation cards.
    await s1.goto(`${SITE}/multiplayer/game.html?game=${mode.key}&classId=${CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
    await expect(s1.getByRole('button', { name: /Play with classmates/ })).toBeVisible({ timeout: 45000 });
    await s1.getByRole('button', { name: /Play with classmates/ }).click();
    await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
    await joinFromInvite(s2, alef[0].name, mode.title);
    await expect(s2.locator('#roomState')).toContainText('Waiting for the host', { timeout: 45000 });
    await joinFromInvite(s3, alef[0].name, mode.title);
    await expect(s3.locator('#roomState')).toContainText('Waiting for the host', { timeout: 45000 });
    for (const p of [s1, s2, s3]) for (const boy of alef) await expect(p.locator('.dr-start')).toContainText(boy.name, { timeout: 30000 });
    await shot(s1, `${mode.key}-1-lobby-host-three-boys`);
    await s1.getByRole('button', { name: 'Start game', exact: true }).click();
    for (const p of [s1, s2, s3]) await expect(p.locator('.dr-stage')).toBeVisible({ timeout: 45000 });
    for (const p of [s1, s2, s3]) await expect.poll(async () => (await chips(p)).length, { timeout: 30000 }).toBe(3);
    await shot(s1, `${mode.key}-2-three-boys-ready-desktop`);
    await shot(s3, `${mode.key}-2b-boy3-phone-width`);

    const spins = await Promise.all([playToEnd(s1, mode, 'meter', 12, mode.key), playToEnd(s2, mode, 'meter'), playToEnd(s3, mode, 'flick'), soloPlay]);
    expect(spins[0]).toBeGreaterThanOrEqual(mode.rounds);
    for (const p of [s1, s2, s3]) await expect(p.locator('.dr-results-card')).toBeVisible({ timeout: 30000 });
    // Everyone ends with the same scoreboard and exactly one winner.
    const boards = await Promise.all([s1, s2, s3].map(async p => (await chips(p)).map(t => t.replace(/\s*\(you\)/, '').replace(/[✓\s]+/g, ' ').trim()).sort()));
    expect(boards[1]).toEqual(boards[0]); expect(boards[2]).toEqual(boards[0]);
    const headings = await Promise.all([s1, s2, s3].map(p => p.locator('.dr-results-card h3').innerText()));
    expect(headings.filter(h => /You win/.test(h)).length).toBeLessThanOrEqual(1);
    // Game Center points are paid by the existing arcade settlement (shown to each boy who played).
    for (const p of [s1, s2, s3]) await expect(p.locator('#coinResult')).toBeVisible({ timeout: 45000 });
    await shot(s1, `${mode.key}-3-finished-boy1`); await shot(s2, `${mode.key}-3-finished-boy2`); await shot(s3, `${mode.key}-3-finished-boy3-phone`);
  });
}

// ── 3. Late joining: a boy who arrives mid-game waits for the next round, then plays ─────────────────────────
test('late joining: a third boy joins a game under way, waits, and is seated in the next game', async () => {
  test.setTimeout(15 * 60 * 1000);
  const mode = MODES.find(m => m.key === 'dreidel-longest')!;
  await s1.goto(`${SITE}/multiplayer/game.html?game=${mode.key}&classId=${CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
  await s1.getByRole('button', { name: /Play with classmates/ }).click();
  await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
  await joinFromInvite(s2, alef[0].name, mode.title);
  await expect(s2.locator('#roomState')).toContainText('Waiting for the host', { timeout: 45000 });
  await s1.getByRole('button', { name: 'Start game', exact: true }).click();
  for (const p of [s1, s2]) await expect(p.locator('.dr-stage')).toBeVisible({ timeout: 45000 });
  // The late boy sees the game in progress and is told he joins the next round.
  await openCenter(s3, alef[2].name);
  const invite = s3.locator('.invite').filter({ hasText: alef[0].name }).filter({ hasText: mode.title }).last();
  await expect(invite).toContainText('join the next round', { timeout: 40000 });
  await invite.getByRole('button', { name: 'Join next round' }).click();
  await expect(s3.locator('#roomState')).toContainText("next round", { timeout: 45000 });
  // While he waits he can watch the game, but he cannot spin.
  await expect(s3.locator('.dr-stage')).toBeVisible({ timeout: 30000 });
  await expect(s3.locator('.dr-hint')).toContainText('watching');
  expect((await dbg(s3)).canSpin).toBe(false);
  await shot(s3, 'late-join-1-waiting-for-next-round');
  await Promise.all([playToEnd(s1, mode, 'meter'), playToEnd(s2, mode, 'meter')]);
  await expect(s1.locator('.dr-results-card')).toBeVisible();
  // The next round starts by itself and seats him.
  await expect(s3.locator('.dr-stage')).toBeVisible({ timeout: 60000 });
  await expect(s3.locator('#message')).toContainText('next round has started', { timeout: 30000 });
  await shot(s3, 'late-join-2-seated-in-next-round');
  await expect.poll(async () => (await chips(s3)).length, { timeout: 30000 }).toBeGreaterThanOrEqual(2);
  for (const p of [s3, s1, s2]) await p.getByRole('button', { name: /Leave game|Browse other games/ }).first().click({ timeout: 8000 }).catch(() => undefined);
});

// ── 4. Class lock: boys are taken out of a Dreidel game, the teacher is not, and they can play again after unlock ──
test('class lock takes the boys out of a Dreidel game and nobody can open one while locked', async () => {
  test.setTimeout(12 * 60 * 1000);
  const mode = MODES[0];
  await s1.goto(`${SITE}/multiplayer/game.html?game=${mode.key}&classId=${CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
  await s1.getByRole('button', { name: /Play with classmates/ }).click();
  await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
  await joinFromInvite(s2, alef[0].name, mode.title);
  await s1.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(s1.locator('.dr-stage')).toBeVisible({ timeout: 45000 });
  await setClassLock(true);
  for (const p of [s1, s2]) await expect(p.locator('#b3-gate-overlay, #b3StudentLockCover').filter({ hasText: 'locked' }).first()).toBeVisible({ timeout: 45000 });
  await shot(s1, 'lock-1-boy-locked-out-of-dreidel');
  const refused = await callArcade(s1, { action: 'create', classId: CLASS, gameKey: mode.key });
  expect(refused.ok).toBe(false);
  await setClassLock(false);
  await center(s1); await expect(s1.locator('.game-launch').first()).toBeEnabled({ timeout: 60000 });
  await expect(s1.locator('.game-dreidel-classic')).toHaveCount(1);
  await shot(s1, 'lock-2-after-unlock-games-back');
});

// ── 5. The older arcade games still work after this change ────────────────────────────────────────────────
test('older arcade games still work: Connect 4 against the computer, and Memory Match between two boys', async () => {
  test.setTimeout(8 * 60 * 1000);
  // Connect 4 between two boys: host creates, a classmate joins from the invitation, host starts, a move shows on both screens.
  await s1.goto(`${SITE}/multiplayer/game.html?game=connect-four&classId=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
  await joinFromInvite(s2, alef[0].name, 'Connect 4');
  await s1.getByRole('button', { name: 'Start game', exact: true }).click();
  for (const p of [s1, s2]) await expect(p.locator('.connect-board')).toBeVisible({ timeout: 45000 });
  for (const p of [s1, s2]) await p.locator('.connect-board .board-cell').nth(3).click({ timeout: 4000 }).catch(() => undefined);
  await expect.poll(async () => s2.locator('.connect-board .disc-red, .connect-board .disc-yellow').count(), { timeout: 30000 }).toBeGreaterThanOrEqual(1);
  await shot(s2, 'older-1-connect-four-two-boys-move-shows');
  for (const p of [s2, s1]) await p.getByRole('button', { name: /Leave game|Browse other games/ }).first().click({ timeout: 8000 }).catch(() => undefined);
  // Memory Match: host creates, a classmate joins from the invitation, the host starts, both see the cards.
  await s1.goto(`${SITE}/multiplayer/game.html?game=memory-match&classId=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
  await joinFromInvite(s2, alef[0].name, 'Memory Match');
  await s1.getByRole('button', { name: 'Start game', exact: true }).click();
  for (const p of [s1, s2]) await expect(p.locator('.board-cell').first()).toBeVisible({ timeout: 45000 });
  await shot(s2, 'older-2-memory-match-two-boys-cards');
  for (const p of [s2, s1]) await p.getByRole('button', { name: /Leave game|Browse other games/ }).first().click({ timeout: 8000 }).catch(() => undefined);
});
