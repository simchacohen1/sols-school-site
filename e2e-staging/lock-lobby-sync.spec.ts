import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Three classroom bugs (Dec 3), in real browsers on a staging preview, fictional staging accounts and the session's OWN temporary class:
//  1. Lock: a locked class cannot play. The cover is put back when a boy removes it with the browser tools, the server refuses the
//     actions anyway, and when the teacher unlocks, every open tab (front and background) opens by itself without a reload.
//  2. Game lobby: a boy sees and can close his own game, a new game closes his old one, a closed game leaves the others' lobby,
//     and "Play again" restarts the same room for both boys.
//  3. Daily checklist "Sync to Mashpia": a slow Mashpia tab is not reloaded, a failure shows a clear red message.
// Set FTT_LOCKLOBBY_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_LOCKLOBBY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOCKLOBBY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOCKLOBBY_SHOTS || path.join('staging-results', 'lock-lobby-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ uid?: string; email: string; password: string; role: string; classId: string | null }) | undefined;
let CLASS = '';
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
let shotNo = 0;

test.describe.configure({ mode: 'serial' });
test.setTimeout(20 * 60 * 1000);
test.skip(!SITE || alef.length < 3 || !teacherAccount, 'NOT VERIFIED: set FTT_LOCKLOBBY_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [];
const watches: { who: string; watch: PageWatch }[] = [];
async function newPage(browser: Browser, who: string, ctx?: BrowserContext) {
  const context = ctx || await browser.newContext({ viewport: { width: 1100, height: 860 } });
  if (!ctx) contexts.push(context);
  const page = await context.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  watches.push({ who, watch: await watchPage(page) });
  if (process.env.FTT_DEBUG_GATE) {
    page.on('console', m => { if (/gate|access|lock/i.test(m.text())) console.log(`[${who}] ${m.text().slice(0, 300)}`); });
    page.on('requestfailed', r => console.log(`[${who}] FAILED ${r.failure()?.errorText} ${r.url().replace(/auth=[^&]+/, 'auth=X').slice(0, 160)}`));
    page.on('response', r => { if (r.status() >= 400) console.log(`[${who}] HTTP ${r.status()} ${r.url().replace(/auth=[^&]+/, 'auth=X').slice(0, 200)}`); });
  }
  return page;
}
const shot = async (page: Page, name: string) => { shotNo += 1; await page.screenshot({ path: path.join(SHOTS, String(shotNo).padStart(2, '0') + '-' + name + '.png') }); };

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

let s1: Page, s2: Page, s3: Page, teacher: Page, s1Background: Page;
test.beforeAll(async ({ browser }) => {
  try { tempClass('delete', 'TEST-LOCK-LOBBY'); } catch (_) { /* nothing left over from an earlier run */ }
  CLASS = tempClass('create', '--name', 'lock-lobby', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--student', 'test_student_alef3', '--teacher', teacherAccount!.uid!);
  s1 = await newPage(browser, 'boy1'); s2 = await newPage(browser, 'boy2'); s3 = await newPage(browser, 'boy3'); teacher = await newPage(browser, 'teacher');
  const name = 'Temp Test ' + CLASS.slice(5);
  await Promise.all([signInStudent(s1, alef[0], name), signInStudent(s2, alef[1], name), signInStudent(s3, alef[2], name), signInAdult(teacher, teacherAccount!, SITE)]);
});
test.afterAll(async () => {
  try { await setClassLock(false); } catch (_) { /* best effort: leave the fictional class open */ }
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, `${who} requests to production`).toEqual([]);
    expect(watch.pageErrors.filter(e => !/Failed to load resource|net::ERR|ResizeObserver/.test(e)), `${who} browser errors`).toEqual([]);
  }
  for (const c of contexts) await c.close();
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function callArcade(page: Page, data: Record<string, unknown>) {
  return page.evaluate(async d => {
    try {
      const r = await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')({ workspaceId: 'b3-2026', ...d });
      return { ok: true, message: '', data: r.data };
    } catch (e: any) { return { ok: false, message: String(e?.message || e), data: null }; }
  }, { classId: CLASS, ...data });
}
async function setClassLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}
const lobby = (page: Page) => page.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
async function openLobby(page: Page, boyName: string) {
  await lobby(page);
  await expect(page.locator('#accountStatus')).toContainText(boyName, { timeout: 45000 });
  await expect(page.locator('.game-launch').first()).toBeEnabled({ timeout: 30000 });
}
const gameUrl = (key: string, extra = '') => `${SITE}/multiplayer/game.html?game=${key}&classId=${CLASS}&class=${CLASS}${extra}`;
const coverVisible = (page: Page) => page.locator('#b3-gate-overlay, #b3StudentLockCover').first();
const removeCovers = (page: Page) => page.evaluate(() => { for (const id of ['b3-gate-overlay', 'b3StudentLockCover']) document.getElementById(id)?.remove(); });

// ── 1. The lock ────────────────────────────────────────────────────────────────────────────────────────────────────
test('1. a locked class: the cover shows by itself, cannot be removed, the server refuses, and an unlock reaches every tab without a reload', async ({ browser }) => {
  await openLobby(s1, alef[0].name); await openLobby(s2, alef[1].name);
  // a second, background tab of boy 1 (the foreground tab is boy 2's context; this one is not in front)
  // Own browser context: a real hidden tab closes its live streams (visibilitychange), but a headless background tab still counts as visible and two tabs of one profile share Chromium's 6 connections per host.
  s1Background = await newPage(browser, 'boy1-second-browser');
  await signInStudent(s1Background, alef[0], 'Temp Test ' + CLASS.slice(5)); // the student sign-in is per tab, so this tab signs in itself
  await openLobby(s1Background, alef[0].name);
  await s1.bringToFront();
  await shot(s1, '1a-open-before-the-lock');

  await setClassLock(true);
  for (const [who, page] of [['boy1', s1], ['boy2', s2], ['boy1 background tab', s1Background]] as const) {
    await expect(coverVisible(page), `${who} is covered without reloading`).toBeVisible({ timeout: 60000 });
  }
  await shot(s1, '1b-locked-cover-appeared-without-reload');

  // He removes the cover with the browser's tools: it comes straight back, and the page behind it does not work.
  await removeCovers(s1);
  await expect(coverVisible(s1)).toBeVisible({ timeout: 5000 });
  await shot(s1, '1c-cover-put-back-after-removing-it');
  await removeCovers(s1);
  const refused = await callArcade(s1, { action: 'create', gameKey: 'dreidel-battle' });
  expect(refused.ok, 'the server refuses to open Dreidel Battle for a locked class').toBe(false);
  expect(refused.message).toMatch(/locked/i);
  for (const data of [{ action: 'list-rooms' }, { action: 'online-list' }, { action: 'quick-play', gameKey: 'dreidel-battle' }]) {
    const r = await callArcade(s1, data);
    expect(r.ok, `${data.action} is refused while locked`).toBe(false);
  }
  await shot(s1, '1d-server-refused-while-locked');

  // The teacher unlocks. Nobody reloads.
  await setClassLock(false);
  for (const [who, page] of [['boy1', s1], ['boy2', s2], ['boy1 background tab', s1Background]] as const) {
    await expect(coverVisible(page), `${who} opens by itself after the unlock`).toBeHidden({ timeout: 60000 });
  }
  await expect(s1.locator('.game-launch').first()).toBeEnabled({ timeout: 30000 });
  await shot(s1, '1e-unlocked-without-reload');
  const created = await callArcade(s1, { action: 'create', gameKey: 'tic-tac-toe' });
  expect(created.ok, created.message).toBe(true);
  await callArcade(s1, { action: 'leave', gameKey: 'tic-tac-toe', roomCode: created.data.roomCode });
  await s1Background.close();
});

test('1b. the Arcade\'s own "Lock Games" button is enforced by the server, and Class Access OPEN clears it', async () => {
  await teacher.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#gameLockBtn')).toBeVisible({ timeout: 60000 });
  await teacher.locator('#gameLockBtn').click();
  await expect(teacher.locator('#gameLockStatus')).toContainText('locked', { timeout: 30000 });
  const refused = await callArcade(s2, { action: 'create', gameKey: 'tic-tac-toe' });
  expect(refused.ok, 'the server refuses while the teacher locked games').toBe(false);
  expect(refused.message).toMatch(/locked/i);
  await shot(s2, '1f-arcade-own-lock-refused-by-server');
  await setClassLock(true); await setClassLock(false);   // OPEN also clears the Arcade's own lock
  await expect.poll(async () => (await callArcade(s2, { action: 'list-rooms' })).ok, { timeout: 60000 }).toBe(true);
});

// ── 2. The game lobby ──────────────────────────────────────────────────────────────────────────────────────────────
test('2a. a boy sees his own open game in the lobby and can close it; the others stop seeing it', async () => {
  await s1.goto(gameUrl('tic-tac-toe'), { waitUntil: 'domcontentloaded' });
  await expect(s1.locator('#roomCode')).toContainText('Room code', { timeout: 60000 });
  const code = (await s1.locator('#roomCode').textContent())!.replace(/\D/g, '');
  await expect(s1.getByRole('button', { name: /Close room/ })).toBeVisible();   // a clear way out inside the game
  await shot(s1, '2a-host-has-close-room-button');
  await openLobby(s2, alef[1].name);
  await expect(s2.locator('#invitations .invite').first()).toBeVisible({ timeout: 30000 });
  await shot(s2, '2b-classmate-sees-the-waiting-game');
  // Boy 1 goes back to the lobby: his game is shown to him with a Close button (it used to be hidden from him).
  await openLobby(s1, alef[0].name);
  const own = s1.locator(`[data-own-room="${code}"]`);
  await expect(own).toBeVisible({ timeout: 30000 });
  await shot(s1, '2c-boy-sees-his-own-game-with-close');
  await own.locator('[data-close-own-game]').click();
  await expect(s1.locator('[data-own-room]')).toHaveCount(0, { timeout: 30000 });
  await expect.poll(async () => Object.keys((await callArcade(s2, { action: 'list-rooms' })).data?.rooms || {}).length, { timeout: 30000 }).toBe(0);
  await expect(s2.locator('#invitations .invite')).toHaveCount(0, { timeout: 30000 });
  await shot(s2, '2d-closed-game-left-the-classmates-lobby');
});

test('2b. one open game per boy: a new game closes his old one', async () => {
  const first = await callArcade(s1, { action: 'create', gameKey: 'tic-tac-toe' });
  expect(first.ok, first.message).toBe(true);
  const second = await callArcade(s1, { action: 'create', gameKey: 'dreidel-battle' });
  expect(second.ok, second.message).toBe(true);
  const rooms = (await callArcade(s2, { action: 'list-rooms' })).data.rooms as Record<string, any>;
  expect(Object.values(rooms).map(r => r.roomCode), 'only the newest game is listed').toEqual([second.data.roomCode]);
  await callArcade(s1, { action: 'leave', gameKey: 'dreidel-battle', roomCode: second.data.roomCode });
  await expect.poll(async () => Object.keys((await callArcade(s2, { action: 'list-rooms' })).data?.rooms || {}).length, { timeout: 30000 }).toBe(0);
});

test('2c. Play again restarts the same room for both boys', async () => {
  await s1.goto(gameUrl('tic-tac-toe'), { waitUntil: 'domcontentloaded' });
  await expect(s1.locator('#roomCode')).toContainText('Room code', { timeout: 60000 });
  const code = (await s1.locator('#roomCode').textContent())!.replace(/\D/g, '');
  await s2.goto(gameUrl('tic-tac-toe', `&b3Multiplayer=join&b3MultiplayerRoom=${code}`), { waitUntil: 'domcontentloaded' });
  await expect(s2.locator('#roomCode')).toContainText(code, { timeout: 60000 });
  await expect(s1.getByRole('button', { name: 'Start game' })).toBeEnabled({ timeout: 30000 });
  await s1.getByRole('button', { name: 'Start game' }).click();
  // Boy 1 (X) wins the top row.
  const moves: [Page, number][] = [[s1, 0], [s2, 3], [s1, 1], [s2, 4], [s1, 2]];
  for (const [page, index] of moves) {
    await expect.poll(async () => (await callArcade(page, { action: 'move', gameKey: 'tic-tac-toe', roomCode: code, move: { type: 'place', index } })).ok, { timeout: 20000 }).toBe(true);
  }
  await expect(s1.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 30000 });
  await expect(s2.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 30000 });
  await shot(s2, '2e-finished-game-has-play-again-and-leave');
  await expect(s2.getByRole('button', { name: /Leave game/ })).toBeVisible();
  await s2.getByRole('button', { name: 'Play again' }).click();
  // Both pages are back in the SAME room with a fresh board, with nobody making a new game.
  for (const page of [s1, s2]) {
    await expect(page.locator('#roomCode')).toContainText(code, { timeout: 30000 });
    await expect(page.getByRole('button', { name: 'Play again' })).toHaveCount(0, { timeout: 30000 });
  }
  await expect.poll(async () => (await s1.evaluate(() => (window as any).__dreidelRoom))?.round, { timeout: 30000 }).toBe(2);
  await shot(s1, '2f-same-room-new-round-boy1');
  await shot(s2, '2g-same-room-new-round-boy2');
  await openLobby(s3, alef[2].name); // boy 3 looks at the lobby from the Arcade page
  const listed = await callArcade(s3, { action: 'list-rooms' });
  expect(listed.ok, listed.message).toBe(true);
  const rooms = (listed.data?.rooms || {}) as Record<string, any>;
  expect(Object.values(rooms).filter(r => r.roomCode === code).length, 'the same room is still the only one').toBeLessThanOrEqual(1);
  await callArcade(s1, { action: 'leave', gameKey: 'tic-tac-toe', roomCode: code });
  await callArcade(s2, { action: 'leave', gameKey: 'tic-tac-toe', roomCode: code });
  await expect.poll(async () => Object.keys((await callArcade(s3, { action: 'list-rooms' })).data?.rooms || {}).length, { timeout: 30000 }).toBe(0);
});

// ── 3. Daily checklist: Sync to Mashpia ─────────────────────────────────────────────────────────────────────────────
// Mashpia itself cannot be driven from a test (real logins), so the Mashpia tab is a stand-in that answers the way the real agent does.
async function openChecklist() {
  await teacher.goto(`${SITE}/daily-checklist/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#mashpiaSync')).toBeVisible({ timeout: 60000 });
  await expect(teacher.locator('#mashpiaSync')).toBeEnabled({ timeout: 30000 });
}
async function fakeMashpia(page: Page, mode: 'slow-ok' | 'fail') {
  await page.evaluate((m) => {
    (window as any).__mashpiaReloaded = false;
    const reply = (data: any) => window.dispatchEvent(new MessageEvent('message', { origin: 'https://mashpia.com', data }));
    const fake: any = {
      postMessage(msg: any) {
        if (msg.b3 === 'mashpia-ping') { if (m === 'slow-ok' && Date.now() - (window as any).__mashpiaStart < 3000) return; setTimeout(() => reply({ b3: 'mashpia-pong' }), 50); }
        if (msg.b3 === 'mashpia-sync') setTimeout(() => reply(m === 'fail'
          ? { b3: 'mashpia-result', id: msg.id, ok: false, message: 'Mashpia is not answering (503). Wait a minute, then press Sync again.' }
          : { b3: 'mashpia-result', id: msg.id, ok: true, result: { synced: 0, items: null, pulls: [], unmatched: [] } }), 50);
      },
      location: { set href(_v: string) { (window as any).__mashpiaReloaded = true; } },
    };
    (window as any).__mashpiaStart = Date.now();
    window.open = () => fake;
  }, mode);
}
test('3a. Sync to Mashpia: a slow Mashpia tab is not reloaded, the first press works and says so', async () => {
  await openChecklist();
  await fakeMashpia(teacher, 'slow-ok');
  await teacher.locator('#mashpiaSync').click();
  await expect(teacher.locator('#mashpiaMsg')).not.toHaveClass(/err/, { timeout: 20000 });
  await expect(teacher.locator('#mashpiaSync')).toBeEnabled({ timeout: 30000 });
  expect(await teacher.evaluate(() => (window as any).__mashpiaReloaded), 'the slow tab was not reloaded (that wiped the bookmark and needed more presses)').toBe(false);
  await expect(teacher.locator('#mashpiaMsg')).not.toContainText(/Sync failed|did not finish|Opening Mashpia|Syncing/, { timeout: 30000 });
  await shot(teacher, '3a-sync-worked-on-the-first-press');
});
test('3b. Sync to Mashpia: a failure shows a clear red message with the reason', async () => {
  await openChecklist();
  await fakeMashpia(teacher, 'fail');
  await teacher.locator('#mashpiaSync').click();
  await expect(teacher.locator('#mashpiaMsg')).toContainText('Sync failed: Mashpia is not answering', { timeout: 30000 });
  await expect(teacher.locator('#mashpiaMsg')).toHaveClass(/err/);
  await expect(teacher.locator('#mashpiaSync')).toBeEnabled();
  await shot(teacher, '3b-clear-red-error-when-sync-fails');
});
