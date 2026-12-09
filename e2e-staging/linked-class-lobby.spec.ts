import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A teacher links two classes (Test Class Alef + Test Class Beis) and their boys share one game lobby.
// Runs on a preview channel of fun-torah-tools-staging with the fictional accounts only.
// Set FTT_LOBBY_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_LOBBY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOBBY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOBBY_SHOTS || path.join('staging-results', 'lobby-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const beis = credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const WS = 'b3-2026';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function signInStudent(page: Page, student: { name: string; passcode: string }, site: string, className: string) {
  await page.goto(site + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  // A fictional student can belong to several classes: choose the one for this test.
  const pick = page.getByRole('button', { name: className });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const contexts: BrowserContext[] = [];
let a1: Page, b1: Page, teacher: Page, owner: Page, teacherArcade: Page;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

async function callArcade(page: Page, data: Record<string, unknown>) {
  return page.evaluate(async d => {
    try {
      const r = await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')(d);
      return { ok: true, message: '', data: r.data };
    } catch (e: any) { return { ok: false, message: String(e?.message || e), data: null }; }
  }, data);
}

// The fictional Alef teacher has to be assigned to Beis too before she can link the two (set up and removed by the test).
async function assignTeacherToBeis(on: boolean) {
  await owner.goto(`${SITE}/?adminPage=1`, { waitUntil: 'domcontentloaded' });
  await teacher.goto(`${SITE}/?adminPage=1`, { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  const uid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  await owner.evaluate(async ({ uid, on, ws }) => {
    const db = (window as any).firebase.database();
    await db.ref(`b3Games/workspaces/${ws}/teachers/${uid}/classIds/TEST-BEIS`).set(on ? true : null);
    await db.ref(`b3Games/workspaces/${ws}/classes/TEST-BEIS/teacherIds/${uid}`).set(on ? true : null);
    // The fictional Beis class does not have the Arcade turned on; the test turns it on and removes it again.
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
async function playground(page: Page, game: 'tag' | 'manhunt') {
  await page.goto(`${SITE}/multiplayer/playground.html?game=${game}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
test.skip(!SITE || !alef || !beis || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_LOBBY_PREVIEW and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  a1 = await newPage(browser); b1 = await newPage(browser); teacher = await newPage(browser); owner = await newPage(browser); teacherArcade = await newPage(browser);
  await signInStudent(a1, alef!, SITE, 'Test Class Alef'); await signInStudent(b1, beis!, SITE, 'Test Class Beis');
  await signInAdult(teacher, teacherAccount!, SITE); await signInAdult(owner, ownerAccount!, SITE); await signInAdult(teacherArcade, teacherAccount!, SITE);
  await assignTeacherToBeis(true);
});
test.afterAll(async () => {
  try { await openTeacherArcade(teacherArcade); await saveLinks(teacherArcade, false); } catch (_) { /* best effort: leave the classes unlinked */ }
  try { await setClassLock('TEST-BEIS', false); } catch (_) { /* best effort */ }
  try { await assignTeacherToBeis(false); } catch (_) { /* best effort */ }
  for (const c of contexts) await c.close();
});

test('before linking, Alef and Beis boys cannot see each other\'s games', async () => {
  await openTeacherArcade(teacherArcade);
  await saveLinks(teacherArcade, false);
  await playground(a1, 'tag'); await playground(b1, 'tag');
  await a1.locator('#pgCreate').click();
  await expect(a1.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  await expect(b1.locator('#pgRooms .pg-room')).toHaveCount(0, { timeout: 15000 });
  await expect(b1.locator('#pgOnline')).not.toContainText(alef!.name);
  await shot(a1, 'before-link-alef-hosts-tag');
  await shot(b1, 'before-link-beis-sees-no-game');
  await a1.locator('#pgLeave').click();
});

test('the teacher links Alef + Beis', async () => {
  await openTeacherArcade(teacherArcade);
  await shot(teacherArcade, 'teacher-link-panel-before-save');
  await saveLinks(teacherArcade, true);
  await expect(teacherArcade.locator('#linkedClassesStatus')).toContainText('share one game lobby');
  await shot(teacherArcade, 'teacher-link-panel-saved');
  const identity = await callArcade(b1, { action: 'identity', workspaceId: WS, classId: 'TEST-BEIS' });
  expect(identity.ok, identity.message).toBe(true);
  expect(identity.data.lobbyId).toMatch(/^lobby-[0-9a-f]{10}$/);
});

test('Tag: an Alef boy and a Beis boy play together', async () => {
  await playground(a1, 'tag'); await playground(b1, 'tag');
  await expect(b1.locator('#notice, #pgMessage')).toContainText('shared lobby', { timeout: 15000 });
  await expect(a1.locator('#pgOnline')).toContainText(beis!.name, { timeout: 40000 });
  await expect(b1.locator('#pgOnline')).toContainText(alef!.name, { timeout: 40000 });
  await shot(a1, 'tag-alef-sees-beis-online');
  await a1.locator('#pgCreate').click();
  await expect(a1.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  const join = b1.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
  await expect(join).toBeVisible({ timeout: 40000 });
  await shot(b1, 'tag-beis-sees-alef-game-and-join-button');
  await join.click();
  await expect(b1.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  await expect(a1.locator('#pgStart')).toBeVisible({ timeout: 30000 });
  await a1.locator('#pgStart').click();
  await expect(a1.locator('#pgGame')).toBeVisible({ timeout: 30000 });
  await expect(b1.locator('#pgGame')).toBeVisible({ timeout: 30000 });
  await shot(a1, 'tag-alef-in-game'); await shot(b1, 'tag-beis-in-game');
  // The room really lives in the shared lobby, not in either class.
  const where = await a1.evaluate(async ws => {
    const db = (window as any).firebase.database();
    const lobbyId = (await db.ref(`multiplayerCenter/workspaces/${ws}/lobbyOf/TEST-ALEF`).once('value')).val();
    const rooms = (await db.ref(`multiplayerCenter/workspaces/${ws}/lobbies/${lobbyId}/games/tag/rooms`).once('value')).val() || {};
    const players = Object.values(rooms).flatMap((r: any) => Object.keys(r.players || {}));
    return { lobbyId, players };
  }, WS);
  expect(where.lobbyId).toBeTruthy();
  expect(where.players.length).toBeGreaterThanOrEqual(2);
});

test('locks still follow each boy\'s own class: locking Beis kicks only the Beis boy', async () => {
  await setClassLock('TEST-BEIS', true);
  await expect(b1.locator('#pgLocked')).toBeVisible({ timeout: 30000 });
  await expect(b1.locator('#pgGame')).toBeHidden();
  await shot(b1, 'beis-locked-kicked-from-shared-tag');
  await expect(a1.locator('#pgLocked')).toBeHidden();
  await expect(a1.locator('#pgGame')).toBeVisible();
  await shot(a1, 'alef-still-playing-while-beis-locked');
  await setClassLock('TEST-BEIS', false);
  await b1.reload({ waitUntil: 'domcontentloaded' });
  await expect(b1.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
  await shot(b1, 'beis-back-after-unlock');
});

test('strategy games: an Alef boy invites a game and a Beis boy joins it', async () => {
  await a1.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(a1.locator('#accountStatus')).toContainText('linked classes', { timeout: 30000 });
  const created = await callArcade(a1, { action: 'create', gameKey: 'tic-tac-toe', workspaceId: WS, classId: 'TEST-ALEF' });
  expect(created.ok, created.message).toBe(true);
  const code = created.data.roomCode;
  await b1.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(b1.locator('#accountStatus')).toContainText('linked classes', { timeout: 30000 });
  const invite = b1.locator('.invite').filter({ hasText: alef!.name }).filter({ hasText: 'Tic Tac Toe' }).last();
  await expect(invite).toBeVisible({ timeout: 40000 });
  await shot(b1, 'tictactoe-beis-sees-alef-room-in-list');
  await invite.getByRole('button', { name: 'Join Game' }).click();
  await expect(b1).toHaveURL(new RegExp(`[?&]b3MultiplayerRoom=${code}(?:&|$)`));
  await expect(b1.locator('#players')).toContainText(alef!.name, { timeout: 30000 });
  await shot(b1, 'tictactoe-beis-joined-alef-room');
  const after = await callArcade(a1, { action: 'get-private', gameKey: 'tic-tac-toe', roomCode: code, workspaceId: WS, classId: 'TEST-ALEF' });
  expect(after.ok, after.message).toBe(true);
});

test('unlinking puts the classes back in their own lobbies', async () => {
  await openTeacherArcade(teacherArcade);
  await saveLinks(teacherArcade, false);
  await shot(teacherArcade, 'teacher-link-panel-unlinked');
  const identity = await callArcade(b1, { action: 'identity', workspaceId: WS, classId: 'TEST-BEIS' });
  expect(identity.data.lobbyId).toBeNull();
  await playground(b1, 'tag');
  await expect(b1.locator('#pgOnline')).not.toContainText(alef!.name, { timeout: 20000 });
  await shot(b1, 'after-unlink-beis-alone-again');
});
