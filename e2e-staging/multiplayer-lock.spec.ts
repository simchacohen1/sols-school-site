import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A site / class lock must take students out of Arcade games (Tag, Manhunt, Connect Four) while the teacher stays.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
// Set FTT_LOCK_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_LOCK_PREVIEW || '').replace(/\/$/, '');
// Never run against anything but a staging address. With no address set (for example the routine CI smoke run) the file is skipped.
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOCK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOCK_SHOTS || path.join('staging-results', 'lock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const CLASS = 'TEST-ALEF';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// A student can belong to more than one fictional class; choose Test Class Alef when asked.
async function signInStudent(page: Page, student: { name: string; passcode: string }, site: string) {
  await page.goto(site + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const contexts: BrowserContext[] = [];
let s1: Page, s2: Page, teacher: Page, teacherArcade: Page;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  // A page that asks "leave this page?" must never freeze a navigation.
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

async function setClassLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
  await shot(teacher, locked ? 'teacher-class-access-LOCKED' : 'teacher-class-access-OPEN');
}

async function callArcade(page: Page, data: Record<string, unknown>) {
  return page.evaluate(async d => {
    try {
      const r = await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')(d);
      return { ok: true, message: '', data: r.data };
    } catch (e: any) { return { ok: false, message: String(e?.message || e), data: null }; }
  }, data);
}

const lockedTitle = (page: Page) => page.locator('#b3-gate-overlay, #b3StudentLockCover').filter({ hasText: 'Games are locked right now' }).first();

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
test.skip(!SITE || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_LOCK_PREVIEW and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  s1 = await newPage(browser); s2 = await newPage(browser); teacher = await newPage(browser); teacherArcade = await newPage(browser);
  await signInStudent(s1, students[0], SITE); await signInStudent(s2, students[1], SITE);
  await signInAdult(teacher, teacherAccount!, SITE);
  await signInAdult(teacherArcade, teacherAccount!, SITE);
  await setClassLock(false);
});
test.afterAll(async () => {
  try { await setClassLock(false); } catch (_) { /* best effort: leave the fictional class open */ }
  for (const c of contexts) await c.close();
});

async function playground(page: Page, game: 'tag' | 'manhunt') {
  await page.goto(`${SITE}/multiplayer/playground.html?game=${game}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
}
async function startPlayground(game: 'tag' | 'manhunt') {
  await playground(s1, game); await playground(s2, game);
  await s1.locator('#pgCreate').click();
  await expect(s1.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  const join = s2.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
  await expect(join).toBeVisible({ timeout: 40000 });
  await join.click();
  await expect(s2.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  await expect(s1.locator('#pgStart')).toBeVisible({ timeout: 30000 });
  await s1.locator('#pgStart').click();
  await expect(s1.locator('#pgGame')).toBeVisible({ timeout: 30000 });
  await expect(s2.locator('#pgGame')).toBeVisible({ timeout: 30000 });
}

for (const game of ['tag', 'manhunt'] as const) {
  test(`${game}: lock kicks both students, teacher stays, no new game, unlock lets them play again`, async () => {
    await startPlayground(game);
    await shot(s1, `${game}-1-student1-in-game`); await shot(s2, `${game}-1-student2-in-game`);
    // The teacher is on the same Arcade page when the lock comes.
    await teacherArcade.goto(`${SITE}/multiplayer/playground.html?game=${game}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacherArcade.locator('#pgLobby')).toBeVisible({ timeout: 60000 });

    await setClassLock(true);

    for (const [who, page] of [['student1', s1], ['student2', s2]] as const) {
      await expect(page.locator('#pgLocked')).toBeVisible({ timeout: 30000 });
      await expect(page.locator('#pgGame')).toBeHidden();
      await expect(page.locator('#pgRoom')).toBeHidden();
      await expect(page.locator('#pgLobby')).toBeHidden();
      await expect(lockedTitle(page)).toBeVisible();
      await shot(page, `${game}-2-${who}-kicked-locked`);
    }
    // Both really left: nobody from the class is still on the online list.
    const roster = await s2.evaluate(async cls => {
      const db = (window as any).firebase.database();
      const snap = await db.ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/games/playground/rooms/hub/players').once('value');
      return Object.keys(snap.val() || {});
    }, CLASS);
    expect(roster.filter(id => !String(id).startsWith('teacher_')), 'students still on the online list').toEqual([]);
    // The teacher is not kicked.
    await expect(teacherArcade.locator('#pgLocked')).toBeHidden();
    await expect(teacherArcade.locator('#pgLobby')).toBeVisible();
    await expect(teacherArcade.locator('#b3-gate-overlay')).toHaveCount(0);
    await shot(teacherArcade, `${game}-3-teacher-not-kicked`);

    // While locked a student cannot start a new game, even after a reload.
    await s1.reload({ waitUntil: 'domcontentloaded' });
    await expect(lockedTitle(s1)).toBeVisible({ timeout: 45000 });
    await expect(s1.locator('#pgCreate')).toBeHidden();
    await expect(s1.locator('#pgLobby')).toBeHidden();
    await shot(s1, `${game}-4-student1-cannot-start-while-locked`);

    await setClassLock(false);
    for (const page of [s1, s2]) await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(s1.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
    await expect(s2.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
    await expect(s1.locator('#b3-gate-overlay, #b3StudentLockCover').locator('visible=true')).toHaveCount(0);
    await s1.locator('#pgCreate').click();
    await expect(s1.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
    const join = s2.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
    await expect(join).toBeVisible({ timeout: 40000 });
    await join.click();
    await expect(s1.locator('#pgStart')).toBeVisible({ timeout: 30000 });
    await s1.locator('#pgStart').click();
    await expect(s1.locator('#pgGame')).toBeVisible({ timeout: 30000 });
    await expect(s2.locator('#pgGame')).toBeVisible({ timeout: 30000 });
    await shot(s1, `${game}-5-student1-playing-again`); await shot(s2, `${game}-5-student2-playing-again`);
    // (Nothing to clean up: the next test reloads both students, and leaving the page leaves the room.)
  });
}

test('connect four: lock kicks both students, teacher stays, no new game, unlock lets them play again', async () => {
  const play = async () => {
    for (const page of [s1, s2]) {
      await page.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#accountStatus')).toContainText('Signed in', { timeout: 60000 });
      await page.locator('.category-group.category-strategy .category-heading').click();
    }
    await s1.getByRole('button', { name: 'Start Game: Connect 4', exact: true }).click();
    await expect(s1).toHaveURL(/game\.html/, { timeout: 30000 });
    await s2.getByRole('button', { name: 'Start Game: Connect 4', exact: true }).click();
    await expect(s1).toHaveURL(/b3MultiplayerRoom=/, { timeout: 60000 });
    await expect(s2).toHaveURL(/b3MultiplayerRoom=/, { timeout: 60000 });
    for (const page of [s1, s2]) await expect(page.locator('#board button').first()).toBeVisible({ timeout: 45000 });
  };
  await play();
  await shot(s1, 'c4-1-student1-in-game'); await shot(s2, 'c4-1-student2-in-game');
  await teacherArcade.goto(`${SITE}/multiplayer/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacherArcade.locator('.game-launch').first()).toBeVisible({ timeout: 60000 });

  await setClassLock(true);
  for (const [who, page] of [['student1', s1], ['student2', s2]] as const) {
    await expect(page).toHaveURL(/multiplayer\/index\.html/, { timeout: 30000 });
    await expect(lockedTitle(page)).toBeVisible({ timeout: 30000 });
    await shot(page, `c4-2-${who}-kicked-locked`);
  }
  await expect(teacherArcade.locator('#b3-gate-overlay')).toHaveCount(0);
  await expect(teacherArcade.locator('.game-launch').first()).toBeVisible();
  await shot(teacherArcade, 'c4-3-teacher-not-kicked');

  // While locked the server refuses to start or join anything.
  const attempt = await callArcade(s1, { action: 'quick-play', gameKey: 'connect-four', workspaceId: 'b3-2026', classId: CLASS });
  expect(attempt.ok).toBe(false);
  expect(attempt.message).toMatch(/locked/i);
  await s1.goto(`${SITE}/multiplayer/game.html?game=connect-four&b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
  await expect(lockedTitle(s1)).toBeVisible({ timeout: 45000 });
  await expect(s1.locator('#board button')).toHaveCount(0);
  await shot(s1, 'c4-4-student1-cannot-start-while-locked');

  await setClassLock(false);
  await play();
  await shot(s1, 'c4-5-student1-playing-again'); await shot(s2, 'c4-5-student2-playing-again');
});
