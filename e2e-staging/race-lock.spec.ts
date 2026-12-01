import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A site / class lock must take students out of a "race" game (Shorashim, Yiddish, Gematria, Weekly Quiz, Rashi Letters) while
// the teacher stays. Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
// Set FTT_LOCK_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_LOCK_PREVIEW || '').replace(/\/$/, '');
// Never run against anything but a staging address. With no address set (for example the routine CI smoke run) the file is skipped.
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOCK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOCK_SHOTS || path.join('staging-results', 'race-lock-shots');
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
let host: Page, guest: Page, teacher: Page, teacherTool: Page;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  // A teacher's Class Pointer lesson can be live in the fictional class and would cover the race in the screenshots.
  // This only hides that overlay for the picture; the locks and the race behave exactly as for a real boy.
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));   // a "leave this page?" prompt must never freeze a navigation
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

// Whichever lock screen the page shows (the page gate or the lock cover) must say it is locked.
const lockScreen = (page: Page) => page.locator('#b3-gate-overlay:visible, #b3StudentLockCover:visible').filter({ hasText: /locked/i }).first();

type Race = { name: string; key: string; tool: string; box: string; hostWait: string; configureWeeklyQuiz?: boolean };
const races: Race[] = [
  { name: 'Shorashim Race', key: 'shorashim', tool: 'shorashim/index.html', box: '#shFriendsBox', hostWait: 'Waiting for friends to join' },
  { name: 'Yiddish Race', key: 'yiddish', tool: 'yiddish/index.html', box: '#yiFriendsBox', hostWait: 'Waiting for friends to join' },
  { name: 'Gematria Race', key: 'gematria', tool: 'gematria/index.html', box: '#raceBox', hostWait: 'Waiting for friends to join' },
  { name: 'Weekly Quiz Race', key: 'weekly-quiz', tool: 'weekly-quiz/practice.html', box: '#raceBox', hostWait: 'Waiting for friends to join', configureWeeklyQuiz: true },
  { name: 'Rashi Letters Match', key: 'rashi-letters', tool: 'rashi-letters/student.html', box: '#simArea', hostWait: 'Waiting for friends to join' },
];

test.describe.configure({ mode: 'serial' });
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_LOCK_PREVIEW and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  host = await newPage(browser); guest = await newPage(browser); teacher = await newPage(browser); teacherTool = await newPage(browser);
  await signInStudent(host, students[0], SITE); await signInStudent(guest, students[1], SITE);
  await signInAdult(teacher, teacherAccount!, SITE);
  await signInAdult(teacherTool, teacherAccount!, SITE);
  await setClassLock(false);
});
test.afterAll(async () => {
  try { await setClassLock(false); } catch (_) { /* best effort: leave the fictional class open */ }
  for (const c of contexts) await c.close();
});

// Both students in one waiting race room, started the way the boys do it: from the Arcade.
async function startRace(race: Race) {
  await host.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(host.locator('#accountStatus')).toContainText('Signed in', { timeout: 60000 });
  await host.locator('.category-group.category-torah .category-heading').click();
  await host.getByRole('button', { name: `Start Game: ${race.name}`, exact: true }).click();
  if (race.configureWeeklyQuiz) {
    await expect(host.locator('#posukGrid button').first()).toBeVisible({ timeout: 45000 });
    await host.getByRole('button', { name: 'Select All' }).click();
    await host.getByRole('button', { name: /Race My Friends/ }).click();
  }
  await expect(host.locator(race.box)).toContainText(race.hostWait, { timeout: 60000 });
  await guest.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  const invite = guest.locator('.invite').filter({ hasText: students[0].name }).filter({ hasText: race.name }).last();
  await expect(invite).toBeVisible({ timeout: 45000 });
  await invite.getByRole('button', { name: 'Join Game' }).click();
  await expect(guest.locator(race.box)).toContainText('Waiting for', { timeout: 45000 });
}

for (const race of races) {
  test(`${race.name}: lock kicks both students, teacher stays, no new race, unlock lets them race again`, async () => {
    await startRace(race);
    await expect(host.locator(race.box)).toContainText('2 players here', { timeout: 30000 }).catch(() => undefined);
    await shot(host, `${race.key}-1-host-in-race`); await shot(guest, `${race.key}-1-guest-in-race`);
    const roomCode = new URL(host.url()).searchParams.get('b3MultiplayerRoom') || '';
    expect(roomCode, 'the host is in a room').not.toBe('');

    // The teacher is on the same tool page when the lock comes.
    await teacherTool.goto(`${SITE}/${race.tool}?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await teacherTool.waitForTimeout(4000);

    await setClassLock(true);

    for (const [who, page] of [['host', host], ['guest', guest]] as const) {
      await expect(lockScreen(page)).toBeVisible({ timeout: 30000 });
      await shot(page, `${race.key}-2-${who}-kicked-locked`);
    }
    // Both really left: the room is gone, or nobody in it is still active.
    // (The leave is written a moment after the screen changes, so allow a few seconds.)
    const activeInRoom = () => guest.evaluate(async ({ key, code }) => {
      const db = (window as any).firebase.database();
      const snap = await db.ref(`multiplayerCenter/workspaces/b3-2026/classes/TEST-ALEF/games/${key}/rooms/${code}`).once('value');
      const room = snap.val();
      return room ? Object.entries(room.players || {}).filter(([, p]: any) => p && !p.left).map(([id]) => id) : [];
    }, { key: race.key, code: roomCode });
    await expect.poll(activeInRoom, { message: 'students still active in the race room after the lock', timeout: 15000 }).toEqual([]);

    // The teacher is not kicked.
    await expect(teacherTool.locator('#b3-gate-overlay:visible, #b3StudentLockCover:visible')).toHaveCount(0);
    await shot(teacherTool, `${race.key}-3-teacher-not-kicked`);

    // While locked a student cannot start a new race, even by reloading the "start" link.
    await host.goto(`${SITE}/${race.tool}?b3Multiplayer=start`, { waitUntil: 'domcontentloaded' });
    await expect(lockScreen(host)).toBeVisible({ timeout: 45000 });
    await expect(host.locator(race.box)).not.toContainText(race.hostWait);
    await shot(host, `${race.key}-4-host-cannot-start-while-locked`);

    await setClassLock(false);
    await startRace(race);
    await shot(host, `${race.key}-5-host-racing-again`); await shot(guest, `${race.key}-5-guest-racing-again`);
  });
}
