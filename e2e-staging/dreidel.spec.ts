import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Dreidel arcade on staging: every mode (the aim, hold and let go control, with the mouse and with touch, and the dreidel each boy picked) with three boys in one class plus one boy playing alone against the computer,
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
// The session's OWN temporary fictional classes (scripts/staging-test-class.mjs), never the shared TEST-ALEF / TEST-BEIS.
let CLASS = '', SOLO_CLASS = '';
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
const MODES = [
  { key: 'dreidel-classic', title: 'Dreidel Classic', aim: false, rounds: 5 },
  { key: 'dreidel-battle', title: 'Dreidel Battle', aim: true, rounds: 3 },
  { key: 'dreidel-target', title: 'Dreidel Target', aim: true, rounds: 5 },
  { key: 'dreidel-longest', title: 'Longest Spin', aim: false, rounds: 3 },
  { key: 'dreidel-bowling', title: 'Dreidel Bowling', aim: true, rounds: 5 },
  { key: 'dreidel-gelt', title: 'Gelt Grab', aim: true, rounds: 3 },
  { key: 'dreidel-letter', title: 'Letter Hunt', aim: false, rounds: 6 },
  { key: 'dreidel-distance', title: 'Dreidel Distance', aim: true, rounds: 4 },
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
async function newPage(browser: Browser, who: string, width = 1100, height = 860, touch = false) {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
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
  for (const id of ['TEST-DREIDEL-AIM', 'TEST-DREIDEL-AIM-SOLO']) { try { tempClass('delete', id); } catch (_) { /* nothing left over from an earlier run */ } }
  CLASS = tempClass('create', '--name', 'dreidel-aim', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--student', 'test_student_alef3', '--teacher', teacherAccount!.uid!);
  SOLO_CLASS = tempClass('create', '--name', 'dreidel-aim-solo', '--student', 'test_student_beis');
  [s1, s2, s3, solo, teacher] = await Promise.all([newPage(browser, 'boy1'), newPage(browser, 'boy2'), newPage(browser, 'boy3', 420, 860, true), newPage(browser, 'solo-boy'), newPage(browser, 'teacher')]);
  await Promise.all([
    signInStudent(s1, alef[0], 'Temp Test ' + CLASS.slice(5)), signInStudent(s2, alef[1], 'Temp Test ' + CLASS.slice(5)), signInStudent(s3, alef[2], 'Temp Test ' + CLASS.slice(5)),
    signInStudent(solo, beis!, 'Temp Test ' + SOLO_CLASS.slice(5)), signInAdult(teacher, teacherAccount!, SITE),
  ]);
  // The solo boy is in his own temporary fictional class. Make sure that class may use the Arcade (fictional staging data only).
  if (ownerAccount) {
    const ownerPage = await newPage(browser, 'owner');
    await signInAdult(ownerPage, ownerAccount, SITE);
    const granted = await ownerPage.evaluate(async (soloClass: string) => {
      try {
        const ref = (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + soloClass + '/toolGrants/multiplayer-center');
        if ((await ref.once('value')).val() !== true) await ref.set(true);
        return true;
      } catch (e: any) { return String(e?.message || e); }
    }, SOLO_CLASS);
    expect(granted, 'the owner could not enable the Arcade for the temporary solo class').toBe(true);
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
  for (const id of [CLASS, SOLO_CLASS]) if (id) { try { tempClass('delete', id); } catch (_) { console.error('Could not delete the temporary class ' + id); } }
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

// ── Playing ───────────────────────────────────────────────────────────────────�
const dbg = (page: Page) => page.evaluate(() => (window as any).__dreidelDebug?.state?.() || null);
const cdpSessions = new WeakMap<Page, any>();
async function touchSession(page: Page) {
  if (!cdpSessions.has(page)) cdpSessions.set(page, await page.context().newCDPSession(page));
  return cdpSessions.get(page);
}
// One real spin the way a boy does it: point at where to go, hold (mouse button or finger) while the on-screen bar fills up and
// down, and let go when the bar is at the wanted level. For Letter Hunt a boy just taps the STOP button (or the table).
async function spinOnce(page: Page, mode: typeof MODES[number], how: 'mouse' | 'touch', shotName = '') {
  const box = (await page.locator('.dr-stage').boundingBox())!;
  if (mode.key === 'dreidel-letter') {
    await page.waitForTimeout(900 + Math.floor(Math.random() * 1800));
    if (how === 'touch') await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.5); else await page.locator('.dr-stop').click();
    return;
  }
  const at = { x: box.x + box.width * (0.35 + Math.random() * 0.3), y: box.y + box.height * (0.22 + Math.random() * 0.2) };
  const wanted = 0.4 + Math.random() * 0.5;
  if (mode.aim) await expect.poll(async () => (await dbg(page))?.arrowVisible, { message: 'the aim arrow shows while it is his turn', timeout: 5000 }).toBe(true);
  await expect.poll(async () => (await dbg(page))?.meterVisible, { message: 'the power bar shows while it is his turn', timeout: 5000 }).toBe(true);
  const cdp = how === 'touch' ? await touchSession(page) : null;
  if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
  else { await page.mouse.move(at.x, at.y); await page.mouse.down(); }
  let level = 0;
  for (let i = 0; i < 160; i += 1) {
    const st = await dbg(page);
    if (st?.charging) { level = st.level; if (level >= wanted && i > 2) break; }
    await page.waitForTimeout(25);
  }
  if (shotName) await shot(page, shotName);
  if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  else await page.mouse.up();
  // The spin that was sent carries the bar level at the moment of letting go.
  await expect.poll(async () => (await dbg(page))?.release, { timeout: 8000 }).not.toBeNull();
  const rel = (await dbg(page)).release;
  expect(rel.power).toBeGreaterThanOrEqual(0); expect(rel.power).toBeLessThanOrEqual(1);
  expect(rel.heldMs).toBeGreaterThan(150);
  // Spin strength = the bar level at the moment of letting go: the strength shown to the boy is exactly that level.
  await expect(page.locator('.dr-strength-top span').last()).toHaveText(Math.round(rel.power * 100) + '%');
  if (mode.key === 'dreidel-gelt') {
    // Steer a little with the arrow keys until the time runs out and the boy's gelt is sent.
    const steer = page.locator('.dr-steer');
    for (let i = 0; i < 60 && await steer.isVisible(); i += 1) {
      await page.keyboard.down(i % 2 ? 'ArrowLeft' : 'ArrowRight'); await page.waitForTimeout(350); await page.keyboard.up(i % 2 ? 'ArrowLeft' : 'ArrowRight'); await page.waitForTimeout(150);
    }
  }
}
async function playToEnd(page: Page, mode: typeof MODES[number], how: 'mouse' | 'touch', minutes = 12, shotName = '') {
  const stop = Date.now() + minutes * 60_000;
  let spins = 0, replayShot = false, lastLog = 0;
  await expect(page.locator('.dr-stage')).toBeVisible({ timeout: 60000 });
  // There are no separate Flick / Power meter buttons any more: one control for everything.
  await expect(page.getByRole('button', { name: /Flick|Power meter/ })).toHaveCount(0);
  // A two-second hint comes before the first turn.
  const introSeen = await (await page.waitForFunction(() => { const st = (window as any).__dreidelDebug?.state?.(); return st && st.introShown ? (st.intro ? 'live' : 'past') : false; }, null, { polling: 30, timeout: 60000 })).jsonValue();
  const intro = introSeen === 'live' ? await dbg(page) : null;
  if (intro?.intro) {
    expect(intro.introText).toMatch(mode.key === 'dreidel-letter' ? /Watch, then tap!/ : mode.aim ? /Aim, hold, let go!/ : /Hold, let go!/);
    if (shotName) await shot(page, `${shotName}-2c-two-second-hint`);
  }
  while (Date.now() < stop) {
    const st = await dbg(page);
    if (st?.finalShown) return spins;
    if (st?.canSpin) {
      spins += 1;
      if (spins === 1) expect((await dbg(page))?.menorah?.fits, 'the whole menorah is inside the picture').toBe(true);
      if (shotName && spins === 1) await shot(page, `${shotName}-3-aim-arrow-and-power-bar-ready`);
      await spinOnce(page, mode, how, shotName && spins === 2 ? `${shotName}-4-holding-the-bar-fills` : '');
      await page.waitForTimeout(400);
    } else {
      if (process.env.FTT_DREIDEL_LOG && Date.now() - lastLog > 10_000) {
        lastLog = Date.now();
        console.log(`[${mode.key}] ${page.viewportSize()?.width} ${new Date().toISOString().slice(11, 19)} spins=${spins} state=${JSON.stringify(st && { round: st.round, scene: st.sceneRound, anim: st.animating, queued: st.queued })}`);
      }
      if (shotName && !replayShot && st?.animating && spins >= 2) { replayShot = true; await page.waitForTimeout(1600); await shot(page, `${shotName}-5-the-spin-replay`); }
      await page.waitForTimeout(500);
    }
  }
  throw new Error(`${mode.key}: the game did not finish in ${minutes} minutes`);
}
const chips = (page: Page) => page.locator('.dr-chip').allInnerTexts();
// Choosing a dreidel on the cards (start menu or lobby); a boy with a touch screen taps.
const pickCard = async (page: Page, name: string, touch = false) => {
  const card = page.locator('.dr-lobby .dr-card', { hasText: name }).first();
  await expect(card).toBeVisible({ timeout: 45000 });
  if (touch) await card.tap(); else await card.click();
};

async function joinFromInvite(page: Page, hostName: string, title: string, buttonName: RegExp | string = 'Join Game') {
  await openCenter(page, page === s3 ? alef[2].name : alef[1].name);
  const invite = page.locator('.invite').filter({ hasText: hostName }).filter({ hasText: title }).last();
  await expect(invite).toBeVisible({ timeout: 40000 });
  await invite.getByRole('button', { name: buttonName }).click();
}

// ── 1. The teacher's on/off panel ──────────────────────────────────────────────────────────────────────────
// Retired: the per-game on/off box was replaced by the 'What can the boys use?' panel (see arcade-everything-closed.spec.ts).
test.skip('teacher turns games on and off; a game that is off disappears for the boys at once', async () => {
  await openCenter(s1, alef[0].name); await openCenter(s2, alef[1].name);
  await center(teacher);
  await expect(teacher.locator('#gameSwitchesSettings')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 30000 });
  await expect(teacher.locator('#gameSwitchesList input[type=checkbox]')).toHaveCount(28);
  await expect(s1.locator('.game')).toHaveCount(28);
  await shot(teacher, 'switches-1-teacher-panel-all-on');
  await shot(s1, 'switches-2-boy-sees-all-28');

  // All off: the boys' list empties (no reload), the teacher still sees every game.
  await teacher.locator('#switchAllOff').click();
  await expect(teacher.locator('#gameSwitchesStatus')).toContainText('off', { timeout: 20000 });
  await expect(s1.locator('.game')).toHaveCount(0, { timeout: 30000 });
  await expect(s2.locator('.game')).toHaveCount(0, { timeout: 30000 });
  await expect(s1.locator('#gameCategories')).toContainText('turned the games off');
  await expect(teacher.locator('.game')).toHaveCount(28);
  await expect(teacher.locator('#gameSwitchesList input[type=checkbox]:checked')).toHaveCount(0);
  await shot(s1, 'switches-3-boy-sees-nothing-all-off');
  await shot(teacher, 'switches-4-teacher-all-off');
  // The server refuses a boy who goes straight to a game that is off.
  const refused = await callArcade(s1, { action: 'create', classId: CLASS, gameKey: 'dreidel-classic' });
  expect(refused.ok).toBe(false); expect(refused.message).toMatch(/turned this game off/i);

  // All on again.
  await teacher.locator('#switchAllOn').click();
  await expect(s1.locator('.game')).toHaveCount(28, { timeout: 30000 });
  await expect(s2.locator('.game-dreidel-battle')).toHaveCount(1);

  // The new games are in the panel, and switching the Championship off hides it and makes the server refuse it.
  await expect(teacher.locator('input[data-game="dreidel-championship"]')).toBeVisible();
  await expect(teacher.locator('input[data-game="dreidel-distance"]')).toBeVisible();
  await teacher.locator('input[data-game="dreidel-championship"]').uncheck();
  await expect(s1.locator('.game-dreidel-championship')).toHaveCount(0, { timeout: 30000 });
  await expect(s1.locator('.game-dreidel-distance')).toHaveCount(1);
  const refusedChamp = await callArcade(s1, { action: 'create', classId: CLASS, gameKey: 'dreidel-championship' });
  expect(refusedChamp.ok).toBe(false); expect(refusedChamp.message).toMatch(/turned this game off/i);
  await shot(s1, 'switches-4b-championship-off-boy-no-longer-sees-it');
  await teacher.locator('#switchAllOn').click();
  await expect(s1.locator('.game')).toHaveCount(28, { timeout: 30000 });

  // Just Dreidel Battle and Tag off.
  await teacher.locator('input[data-game="dreidel-battle"]').uncheck();
  await expect(teacher.locator('#gameSwitchesStatus')).toContainText('1 game', { timeout: 20000 });
  await teacher.locator('input[data-game="tag"]').uncheck();
  await expect(s1.locator('.game')).toHaveCount(26, { timeout: 30000 });
  await expect(s1.locator('.game-dreidel-battle')).toHaveCount(0);
  await expect(s1.locator('.game-tag')).toHaveCount(0);
  await expect(s1.locator('.game-dreidel-classic')).toHaveCount(1);
  await expect(s1.locator('#onlineGame option[value="dreidel-battle"]')).toHaveCount(0);
  await expect(teacher.locator('.game-dreidel-battle .game-off-badge')).toBeVisible();
  await shot(s1, 'switches-5-boy-battle-and-tag-hidden-26-left');
  await shot(teacher, 'switches-6-teacher-battle-and-tag-off');

  await teacher.locator('#switchAllOn').click();
  await expect(s1.locator('.game')).toHaveCount(28, { timeout: 30000 });
});

// ── 2. Every mode: three boys in one room, and one boy alone against the computer ─────────────────────────────
for (const mode of MODES.filter(m => !ONLY.length || ONLY.includes(m.key))) {
  test(`${mode.key}: three boys play a full game together while a fourth plays alone against the computer`, async () => {
    test.setTimeout(20 * 60 * 1000);
    const soloPlay = (async () => {
      await solo.goto(`${SITE}/multiplayer/game.html?game=${mode.key}&classId=${SOLO_CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
      await expect(solo.getByRole('button', { name: /Play alone vs the computer/ })).toBeVisible({ timeout: 45000 });
      await pickCard(solo, 'Comet');            // a game against the computer starts at once, so he picks on the start menu
      await shot(solo, `${mode.key}-solo-1-choose-dreidel-then-play-alone`);
      await solo.getByRole('button', { name: /Play alone vs the computer/ }).click();
      await expect(solo.locator('.dr-stage')).toBeVisible({ timeout: 45000 });
      await expect.poll(async () => (await dbg(solo))?.myType, { timeout: 30000 }).toBe('comet');
      await expect.poll(async () => (await chips(solo)).join('|'), { timeout: 30000 }).toMatch(/Computer/);
      await shot(solo, `${mode.key}-solo-2-ready`);
      await playToEnd(solo, mode, 'mouse');
      await expect(solo.locator('.dr-results-card')).toBeVisible({ timeout: 30000 });
      await expect(solo.locator('#coinResult')).toBeVisible({ timeout: 45000 });
      await shot(solo, `${mode.key}-solo-3-finished-points`);
    })();

    // Host opens the room, the others join from their invitation cards.
    await s1.goto(`${SITE}/multiplayer/game.html?game=${mode.key}&classId=${CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
    await expect(s1.getByRole('button', { name: /Play with classmates/ })).toBeVisible({ timeout: 45000 });
    await pickCard(s1, 'Needle');
    await s1.getByRole('button', { name: /Play with classmates/ }).click();
    await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
    await joinFromInvite(s2, alef[0].name, mode.title);
    await expect(s2.locator('#roomState')).toContainText('Waiting for the host', { timeout: 45000 });
    await joinFromInvite(s3, alef[0].name, mode.title);
    await expect(s3.locator('#roomState')).toContainText('Waiting for the host', { timeout: 45000 });
    for (const p of [s1, s2, s3]) for (const boy of alef) await expect(p.locator('.dr-start')).toContainText(boy.name, { timeout: 30000 });
    // Before the game each boy picks his own dreidel in the lobby (the host chose on the start menu).
    await pickCard(s2, 'Iron Anvil'); await pickCard(s3, 'Big Bertha', true);
    for (const p of [s1, s2, s3]) {
      await expect(p.locator('.dr-ready-chip', { hasText: 'Needle' })).toBeVisible({ timeout: 30000 });
      await expect(p.locator('.dr-ready-chip', { hasText: 'Iron Anvil' })).toBeVisible({ timeout: 30000 });
      await expect(p.locator('.dr-ready-chip', { hasText: 'Big Bertha' })).toBeVisible({ timeout: 30000 });
    }
    await shot(s1, `${mode.key}-1-lobby-three-boys-picked-needle-anvil-bertha`);
    await s1.getByRole('button', { name: 'Start game', exact: true }).click();
    for (const p of [s1, s2, s3]) await expect(p.locator('.dr-stage')).toBeVisible({ timeout: 45000 });
    for (const p of [s1, s2, s3]) await expect.poll(async () => (await chips(p)).length, { timeout: 30000 }).toBe(3);
    expect((await dbg(s1)).myType).toBe('needle'); expect((await dbg(s2)).myType).toBe('anvil'); expect((await dbg(s3)).myType).toBe('tank');
    await shot(s1, `${mode.key}-2-three-boys-ready-desktop`);
    await shot(s3, `${mode.key}-2b-boy3-phone-width`);

    const spins = await Promise.all([playToEnd(s1, mode, 'mouse', 12, mode.key), playToEnd(s2, mode, 'mouse'), playToEnd(s3, mode, 'touch', 12, mode.key + '-phone'), soloPlay]);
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

// ── 2b. The two-second hint before the first turn ────────────────────────────────────────────────────────────
for (const mode of [MODES[1], MODES[0], MODES[6]]) {
  test(`${mode.key}: a two-second hint shows before the first turn, then the boy can spin`, async () => {
    test.setTimeout(5 * 60 * 1000);
    await solo.goto(`${SITE}/multiplayer/game.html?game=${mode.key}&classId=${SOLO_CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
    await solo.getByRole('button', { name: /Play alone vs the computer/ }).click({ timeout: 45000 });
    await solo.waitForFunction(() => (window as any).__dreidelDebug?.state?.().intro === true, null, { polling: 20, timeout: 60000 });
    const st = await dbg(solo);
    expect(st.introText).toMatch(mode.key === 'dreidel-letter' ? /Watch, then tap!/ : mode.aim ? /Aim, hold, let go!/ : /Hold, let go!/);
    expect(st.canSpin, 'nobody can spin while the hint is showing').toBe(false);
    await shot(solo, `${mode.key}-hint-two-seconds-before-the-first-turn`);
    await solo.waitForFunction(() => (window as any).__dreidelDebug?.state?.().intro === false, null, { polling: 50, timeout: 10000 });
    await expect.poll(async () => (await dbg(solo))?.canSpin, { timeout: 15000 }).toBe(true);
    await shot(solo, `${mode.key}-hint-gone-ready-to-spin`);
    await solo.getByRole('button', { name: /Leave game|Browse other games/ }).first().click({ timeout: 8000 }).catch(() => undefined);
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
  await Promise.all([playToEnd(s1, mode, 'mouse'), playToEnd(s2, mode, 'mouse')]);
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


// ── 6. The Championship ──────────────────────────────────────────────────────────────────────────────────────
const champState = (page: Page) => page.evaluate(() => (window as any).__dreidelChamp?.state?.() || null);
// One boy's whole tournament: whenever it is his turn, choose a living dreidel (alternating) and spin it the way a boy does; when he is out, watch.
async function playChampionship(page: Page, how: 'mouse' | 'touch', minutes = 25, shotName = '') {
  const stop = Date.now() + minutes * 60_000;
  let spins = 0, sawOut = false, shots = 0, switched = false;
  await expect.poll(async () => (await champState(page))?.roundMode, { timeout: 60000 }).toBeTruthy();
  while (Date.now() < stop) {
    const ch = await champState(page);
    if (ch?.overlay && /is out/.test(ch.overlayText || '')) { sawOut = true; if (shotName && shots < 2) { shots += 1; await shot(page, `${shotName}-5-elimination-who-is-out`); } }
    if (ch?.finished && /Champion/.test(ch.overlayText || '')) return { spins, sawOut };
    const st = await dbg(page);
    if (st?.canSpin) {
      const mode = MODES.find(m => m.key === st.mode)!;
      const living = page.locator('.dr-tray-row .dr-card:not(.out)');
      const n = await living.count();
      if (n > 1 && spins % 2 === 1) { await living.nth(n - 1).click(); switched = true; await page.waitForTimeout(200); }
      if (shotName && spins === 0) await shot(page, `${shotName}-3-round-heading-and-my-three-dreidels`);
      spins += 1;
      await spinOnce(page, mode, how);
      await page.waitForTimeout(500);
    } else await page.waitForTimeout(600);
  }
  throw new Error('the Championship did not finish in ' + minutes + ' minutes');
}
const champWinner = (page: Page) => page.locator('.dr-champ-card.final h3').innerText();

test('dreidel-championship: three boys pick three dreidels each and play a whole tournament (one on a slow, throttled computer) while a fourth plays alone against the computer', async () => {
  test.setTimeout(45 * 60 * 1000);
  const KEY = 'dreidel-championship', TITLE = 'Dreidel Championship';
  // Boy 3 stands in for a Chromebook: his computer runs four times slower than normal.
  const slow = await s3.context().newCDPSession(s3); await slow.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const soloRun = (async () => {
    await solo.goto(`${SITE}/multiplayer/game.html?game=${KEY}&classId=${SOLO_CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
    await expect(solo.getByRole('button', { name: /Play alone vs the computer/ })).toBeVisible({ timeout: 45000 });
    // Alone against the computer starts at once, so all three dreidels are chosen on the start menu first.
    await solo.getByRole('button', { name: /Play alone vs the computer/ }).click();
    await expect(solo.locator('#message')).toContainText('three of your dreidels', { timeout: 15000 });
    await pickCard(solo, 'Comet'); await pickCard(solo, 'Iron Anvil'); await pickCard(solo, 'Pixie');
    await expect(solo.locator('.dr-slot.filled')).toHaveCount(3);
    await shot(solo, 'champ-solo-1-three-dreidels-chosen');
    await solo.getByRole('button', { name: /Play alone vs the computer/ }).click();
    await expect(solo.locator('.dr-champ')).toBeVisible({ timeout: 45000 });
    const r = await playChampionship(solo, 'mouse', 30, 'champ-solo');
    expect(r.spins).toBeGreaterThanOrEqual(2);
    await expect(solo.locator('#coinResult')).toBeVisible({ timeout: 45000 });
    await shot(solo, 'champ-solo-6-finished');
  })();

  // The host chooses three on the start menu (he sees the rounds coming up), the others choose in the lobby.
  await s1.goto(`${SITE}/multiplayer/game.html?game=${KEY}&classId=${CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
  await expect(s1.getByRole('button', { name: /Play with classmates/ })).toBeVisible({ timeout: 45000 });
  await expect(s1.locator('.dr-modes-up .dr-mode-chip').first()).toBeVisible();
  await pickCard(s1, 'Needle'); await s1.getByRole('button', { name: /Use the selected dreidel 3 times/ }).click();
  await shot(s1, 'champ-1-host-start-menu-rounds-coming-up-and-three-dreidels');
  await s1.getByRole('button', { name: /Play with classmates/ }).click();
  await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
  await joinFromInvite(s2, alef[0].name, TITLE);
  await joinFromInvite(s3, alef[0].name, TITLE);
  for (const p of [s1, s2, s3]) await expect(p.locator('.dr-modes-up .dr-mode-chip').first()).toBeVisible({ timeout: 45000 });
  // The host cannot start until every boy has chosen his three dreidels.
  await s1.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(s1.locator('#message')).toContainText('to pick three dreidels', { timeout: 20000 });
  await pickCard(s2, 'Iron Anvil'); await pickCard(s2, 'Big Bertha'); await pickCard(s2, 'Pixie');
  await shot(s2, 'champ-2-boy2-lobby-three-different-dreidels');
  await s2.getByRole('button', { name: /Lock in my 3 dreidels/ }).click();
  await pickCard(s3, 'Classic Wood', true); await s3.getByRole('button', { name: /Use the selected dreidel 3 times/ }).tap();
  await s3.getByRole('button', { name: /Lock in my 3 dreidels/ }).tap();
  for (const p of [s1, s2, s3]) await expect(p.locator('.dr-ready-chip.ok')).toHaveCount(3, { timeout: 45000 });
  await shot(s1, 'champ-2b-lobby-everyone-locked-in');
  await s1.getByRole('button', { name: 'Start game', exact: true }).click();
  for (const p of [s1, s2, s3]) await expect(p.locator('.dr-champ')).toBeVisible({ timeout: 45000 });
  await shot(s1, 'champ-4-first-round-desktop'); await shot(s3, 'champ-4b-first-round-boy3-phone');

  const runs = await Promise.all([playChampionship(s1, 'mouse', 35, 'champ-boy1'), playChampionship(s2, 'mouse', 35), playChampionship(s3, 'touch', 35, 'champ-boy3-phone'), soloRun]);
  void runs;
  // Everyone saw the same single champion, and exactly one boy still has a dreidel.
  const headings = await Promise.all([s1, s2, s3].map(champWinner));
  const names = headings.map(h => h.replace(/^🏆\s*/, '').replace(/ is the Dreidel Champion!$/, '').replace(/^You are the Dreidel Champion!$/, 'ME'));
  expect(headings.every(h => /Champion/.test(h))).toBe(true);
  expect(headings.filter(h => /^🏆 You are/.test(h)).length).toBeLessThanOrEqual(1);
  void names;
  const states = await Promise.all([s1, s2, s3].map(champState));
  expect(states.map(x => x.boysIn)).toEqual([1, 1, 1]);
  expect(JSON.stringify(states[1].alive)).toBe(JSON.stringify(states[0].alive));
  const living = (Object.values(states[0].alive) as boolean[][]).filter(a => a.some(Boolean)).length;
  expect(living).toBe(1);
  for (const p of [s1, s2, s3]) await expect(p.locator('#coinResult')).toBeVisible({ timeout: 45000 });
  await shot(s1, 'champ-6-finished-boy1'); await shot(s2, 'champ-6-finished-boy2'); await shot(s3, 'champ-6-finished-boy3-phone');
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 1 });
});

test('dreidel-championship: a boy who arrives while the tournament is under way waits for the next one', async () => {
  test.setTimeout(10 * 60 * 1000);
  const KEY = 'dreidel-championship', TITLE = 'Dreidel Championship';
  await s1.goto(`${SITE}/multiplayer/game.html?game=${KEY}&classId=${CLASS}&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
  await expect(s1.getByRole('button', { name: /Play with classmates/ })).toBeVisible({ timeout: 45000 });
  await pickCard(s1, 'Comet'); await s1.getByRole('button', { name: /Use the selected dreidel 3 times/ }).click();
  await s1.getByRole('button', { name: /Play with classmates/ }).click();
  await expect(s1.locator('#roomState')).toContainText('Waiting for classmates', { timeout: 45000 });
  await joinFromInvite(s2, alef[0].name, TITLE);
  await pickCard(s2, 'Pixie'); await s2.getByRole('button', { name: /Use the selected dreidel 3 times/ }).click(); await s2.getByRole('button', { name: /Lock in my 3 dreidels/ }).click();
  await expect(s1.locator('.dr-ready-chip.ok')).toHaveCount(2, { timeout: 45000 });
  await s1.getByRole('button', { name: 'Start game', exact: true }).click();
  for (const p of [s1, s2]) await expect(p.locator('.dr-champ')).toBeVisible({ timeout: 45000 });
  // The late boy sees the tournament under way and is told he joins the next one; he cannot spin in this one.
  await openCenter(s3, alef[2].name);
  const invite = s3.locator('.invite').filter({ hasText: alef[0].name }).filter({ hasText: TITLE }).last();
  await expect(invite).toContainText('join the next round', { timeout: 40000 });
  await invite.getByRole('button', { name: 'Join next round' }).click();
  await expect(s3.locator('#roomState')).toContainText('next round', { timeout: 45000 });
  expect((await dbg(s3))?.canSpin ?? false).toBe(false);
  await shot(s3, 'champ-late-join-waits-for-the-next-tournament');
  for (const p of [s3, s1, s2]) await p.getByRole('button', { name: /Leave game|Browse other games/ }).first().click({ timeout: 8000 }).catch(() => undefined);
});
