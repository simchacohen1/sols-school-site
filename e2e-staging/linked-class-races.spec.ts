import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// With Alef + Beis linked, an Alef boy hosts each race game and a Beis boy joins it from the Arcade.
// Runs on a preview channel of fun-torah-tools-staging with the fictional accounts only.
// Set FTT_LOBBY_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_LOBBY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOBBY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOBBY_SHOTS || path.join('staging-results', 'race-lobby-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const beis = credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const WS = 'b3-2026';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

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

const contexts: BrowserContext[] = [];
let host: Page, guest: Page, teacher: Page, owner: Page, teacherArcade: Page;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  // A live Class Pointer lesson in the fictional class could cover the race in pictures; hide only that overlay.
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

async function assignTeacherToBeis(on: boolean) {
  await owner.goto(`${SITE}/?adminPage=1`, { waitUntil: 'domcontentloaded' });
  await teacher.goto(`${SITE}/?adminPage=1`, { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  const uid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  await owner.evaluate(async ({ uid, on, ws }) => {
    const db = (window as any).firebase.database();
    await db.ref(`b3Games/workspaces/${ws}/teachers/${uid}/classIds/TEST-BEIS`).set(on ? true : null);
    await db.ref(`b3Games/workspaces/${ws}/classes/TEST-BEIS/teacherIds/${uid}`).set(on ? true : null);
    await db.ref(`b3Games/workspaces/${ws}/classes/TEST-BEIS/toolGrants/multiplayer-center`).set(on ? true : null);
  }, { uid, on, ws: WS });
}
async function openTeacherArcade(page: Page) {
  await page.goto(`${SITE}/multiplayer/index.html?class=TEST-ALEF`, { waitUntil: 'domcontentloaded' });
  // Linked classes live in the Settings side panel (search + chips).
  await page.locator('#mcSettingsBtn').click({ timeout: 60000 });
  await expect(page.locator('#linkedClassesSettings')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('[data-add-class="TEST-BEIS"], [data-chip="TEST-BEIS"]').first()).toBeVisible({ timeout: 30000 });
}
async function saveLinks(page: Page, linkBeis: boolean) {
  const chip = page.locator('#linkedClassesList [data-chip="TEST-BEIS"]');
  const linked = (await chip.count()) > 0;
  if (linked !== linkBeis) {
    if (linkBeis) await page.locator('[data-add-class="TEST-BEIS"]').click(); else await chip.locator('.chip-x').click();
  }
  await page.locator('#linkedClassesForm button[type=submit]').click();
  await expect(page.locator('#linkedClassesStatus')).toContainText('Saved', { timeout: 30000 });
}
async function setClassLock(classId: string, locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${classId}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}
const lockScreen = (page: Page) => page.locator('#b3-gate-overlay:visible, #b3StudentLockCover:visible').filter({ hasText: /locked/i }).first();

type Race = { name: string; key: string; box: string; hostWait: string; configureWeeklyQuiz?: boolean };
const races: Race[] = [
  { name: 'Shorashim Race', key: 'shorashim', box: '#shFriendsBox', hostWait: 'Waiting for friends to join' },
  { name: 'Yiddish Race', key: 'yiddish', box: '#yiFriendsBox', hostWait: 'Waiting for friends to join' },
  { name: 'Gematria Race', key: 'gematria', box: '#raceBox', hostWait: 'Waiting for friends to join' },
  { name: 'Weekly Quiz Race', key: 'weekly-quiz', box: '#raceBox', hostWait: 'Waiting for friends to join', configureWeeklyQuiz: true },
  { name: 'Rashi Letters Match', key: 'rashi-letters', box: '#simArea', hostWait: 'Waiting for friends to join' },
];

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !alef || !beis || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_LOBBY_PREVIEW and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  host = await newPage(browser); guest = await newPage(browser); teacher = await newPage(browser); owner = await newPage(browser); teacherArcade = await newPage(browser);
  await signInStudent(host, alef!, 'Test Class Alef'); await signInStudent(guest, beis!, 'Test Class Beis');
  await signInAdult(teacher, teacherAccount!, SITE); await signInAdult(owner, ownerAccount!, SITE); await signInAdult(teacherArcade, teacherAccount!, SITE);
  await assignTeacherToBeis(true);
  await openTeacherArcade(teacherArcade);
  await saveLinks(teacherArcade, true);
});
test.afterAll(async () => {
  try { await openTeacherArcade(teacherArcade); await saveLinks(teacherArcade, false); } catch (_) { /* best effort: leave the classes unlinked */ }
  try { await setClassLock('TEST-BEIS', false); } catch (_) { /* best effort */ }
  try { await assignTeacherToBeis(false); } catch (_) { /* best effort */ }
  for (const c of contexts) await c.close();
});

async function startRace(race: Race) {
  await host.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(host.locator('#accountStatus')).toContainText('linked classes', { timeout: 60000 });
  await host.locator('.category-group.category-torah .category-heading').click();
  await host.getByRole('button', { name: `Start Game: ${race.name}`, exact: true }).click();
  if (race.configureWeeklyQuiz) {
    await expect(host.locator('#posukGrid button').first()).toBeVisible({ timeout: 45000 });
    await host.getByRole('button', { name: 'Select All' }).click();
    await host.getByRole('button', { name: /Race My Friends/ }).click();
  }
  await expect(host.locator(race.box)).toContainText(race.hostWait, { timeout: 60000 });
  await guest.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(guest.locator('#accountStatus')).toContainText('linked classes', { timeout: 60000 });
  const invite = guest.locator('.invite').filter({ hasText: alef!.name }).filter({ hasText: race.name }).last();
  await expect(invite).toBeVisible({ timeout: 45000 });
  await invite.getByRole('button', { name: 'Join Game' }).click();
  await expect(guest.locator(race.box)).toContainText('Waiting for', { timeout: 45000 });
}

for (const race of races) {
  test(`${race.name}: an Alef boy hosts and a Beis boy joins`, async () => {
    await startRace(race);
    await expect(host.locator(race.box)).toContainText('2 players here', { timeout: 30000 }).catch(() => undefined);
    await shot(host, `${race.key}-alef-host-with-beis-joined`); await shot(guest, `${race.key}-beis-joined-alef-race`);
    const code = new URL(host.url()).searchParams.get('b3Multiplayer' + 'Room') || '';
    expect(code).not.toBe('');
    // Not just visible: both boys are really in the same room, stored under the shared lobby.
    const members = await guest.evaluate(async ({ key, code, ws }) => {
      const db = (window as any).firebase.database();
      const lobbyId = (await db.ref(`multiplayerCenter/workspaces/${ws}/lobbyOf/TEST-BEIS`).once('value')).val();
      const sub = key === 'rashi-letters' ? `rashiRooms/${code}` : `games/${key}/rooms/${code}`;
      const room = (await db.ref(`multiplayerCenter/workspaces/${ws}/lobbies/${lobbyId}/${sub}`).once('value')).val() || {};
      return { lobbyId, players: Object.keys(room.players || {}) };
    }, { key: race.key, code, ws: WS });
    expect(members.lobbyId).toBeTruthy();
    expect(members.players.length, `${race.name}: players in the shared room`).toBeGreaterThanOrEqual(2);
    await guest.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
    await host.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  });
}

test('locking Beis takes only the Beis boy out of a shared Gematria race', async () => {
  const race = races[2];
  await startRace(race);
  await setClassLock('TEST-BEIS', true);
  await expect(lockScreen(guest)).toBeVisible({ timeout: 30000 });
  await shot(guest, 'gematria-beis-locked-kicked');
  await expect(lockScreen(host)).toHaveCount(0);
  await expect(host.locator(race.box)).toBeVisible();
  await shot(host, 'gematria-alef-not-kicked');
  await setClassLock('TEST-BEIS', false);
});
