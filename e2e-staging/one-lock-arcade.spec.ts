import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// One lock, step 5: with the switch on, the Arcade and every multiplayer game follow the one lock, invites and joining included
// (owner, 20 Dec 2026: with the whole site locked boys could still play, and a boy got into Dreidel Battle, maybe through an invite).
// The switch is turned on ONLY for this run's own fictional class (oneLockSwitch/testClasses/<TEST-...>), never for the staging school.
// Run on GitHub (Staging browser tests). Fictional staging accounts only.
const SITE = String(process.env.FTT_ONELOCKARCADE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ONELOCKARCADE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ONELOCKARCADE_SHOTS || path.join('staging-results', 'one-lock-arcade-shots');
const CLASS = String(process.env.FTT_ONELOCKARCADE_CLASS || '');
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const WS = 'b3-2026';
const SWITCH = `b3Games/workspaces/${WS}/oneLockSwitch/testClasses/${CLASS}`;
const RECORD = `b3Games/workspaces/${WS}/oneLock/${CLASS}`;
const ARCADE = `multiplayerCenter/workspaces/${WS}/classes/${CLASS}`;
const OLD_LOCK = `b3Games/workspaces/${WS}/classes/${CLASS}/access`;
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS.startsWith('TEST-') || !TOKEN || !boy, 'NOT VERIFIED: run on GitHub (Staging browser tests) with the preview address.');
test.setTimeout(8 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const rest = (p: string, init?: RequestInit) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, init);
const put = async (p: string, v: unknown) => expect((await rest(p, { method: 'PUT', body: JSON.stringify(v) })).ok).toBe(true);
const del = (p: string) => rest(p, { method: 'DELETE' });
const clear = async () => {
  if (!TOKEN || !CLASS.startsWith('TEST-')) return;
  for (const p of [SWITCH, RECORD, OLD_LOCK, `${ARCADE}/disabledGames`, `${ARCADE}/invites`]) await del(p);
};
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  return ctx.newPage();
}
test.beforeAll(clear);
test.afterAll(async () => { await clear(); for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// The boy signs in and picks THIS run's class (he is also in Test Class Alef).
async function signInToRunClass(page: Page) {
  const name = String(await (await rest(`b3Games/workspaces/${WS}/classes/${CLASS}/name`)).json() || '');
  expect(name).toBeTruthy();
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name, exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
async function call(page: Page, data: Record<string, unknown>) {
  return page.evaluate(async d => {
    const w = window as any;
    if (!w.firebase.functions) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://www.gstatic.com/firebasejs/12.15.0/firebase-functions-compat.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    try {
      const r = await w.firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')(d);
      return { ok: true, message: '', data: r.data };
    } catch (e: any) { return { ok: false, message: String(e?.message || e), data: null }; }
  }, Object.assign({ workspaceId: WS, classId: CLASS }, data));
}
const CLOSED = /locked|closed right now|not opened/i;

test('switch on for this class: the Arcade, every game, invites and joining follow the one lock; the per-game lock stays', async ({ browser }) => {
  const page = await newPage(browser);
  await signInToRunClass(page);
  const me = await page.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims);
  expect(me.b3ClassId).toBe(CLASS);
  const boyId = String(me.b3StudentId);

  // The old system says "locked" (the teacher's whole-class lock), and old-system games are open by default: neither counts now.
  await put(OLD_LOCK, { mode: 'locked' });
  await put(SWITCH, true);

  await test.step('Nothing opened: every Arcade action is refused, invites and joining included', async () => {
    await put(`${ARCADE}/invites/${boyId}/zz_friend`, { status: 'pending', gameKey: 'dreidel-battle', roomCode: 'ROOM1', expiresAt: Date.now() + 10 * 60000, fromName: 'A friend' });
    for (const action of ['classmates', 'list-rooms', 'online-list', 'quick-play', 'create', 'join', 'spectate', 'send-invite']) {
      const r = await call(page, { action, gameKey: 'dreidel-battle', roomCode: 'ROOM1', toStudentId: 'zz_friend' });
      expect(r.ok, action).toBe(false);
      expect(r.message, action).toMatch(CLOSED);
    }
    const accept = await call(page, { action: 'respond-invite', fromStudentId: 'zz_friend', accept: true });
    expect(accept.ok).toBe(false);
    expect(accept.message).toMatch(CLOSED);
    await page.goto(`${SITE}/multiplayer/index.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);
    await shot(page, 'arcade-nothing-opened-refused');
  });

  await test.step('The teacher opens Checkers now (old lock still on): Checkers works, Dreidel Battle and its invite stay closed', async () => {
    await put(RECORD, { now: { n1: { who: 'class', items: { checkers: true }, at: Date.now(), until: Date.now() + 15 * 60000, by: 'Rabbi Test' } } });
    const list = await call(page, { action: 'classmates' });
    expect(list.ok, list.message).toBe(true);
    const made = await call(page, { action: 'create', gameKey: 'checkers' });
    expect(made.message).not.toMatch(CLOSED);
    if (made.ok && made.data?.roomCode) await call(page, { action: 'leave', gameKey: 'checkers', roomCode: made.data.roomCode });
    for (const action of ['create', 'quick-play', 'join', 'send-invite']) {
      const r = await call(page, { action, gameKey: 'dreidel-battle', roomCode: 'ROOM1', toStudentId: 'zz_friend' });
      expect(r.message, action).toMatch(/Dreidel Battle is closed right now/);
    }
    const accept = await call(page, { action: 'respond-invite', fromStudentId: 'zz_friend', accept: true });
    expect(accept.message).toMatch(/Dreidel Battle is closed right now/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);
    await shot(page, 'arcade-checkers-open-now');
  });

  await test.step('The per-game "Lock game for students" still closes Checkers', async () => {
    await put(`${ARCADE}/disabledGames/checkers`, true);
    const r = await call(page, { action: 'create', gameKey: 'checkers' });
    expect(r.message).toMatch(/turned this game off/);
    await del(`${ARCADE}/disabledGames`);
  });

  await test.step('Switch off again (the way back): the old system decides at once, and its lock is on', async () => {
    await del(SWITCH);
    const r = await call(page, { action: 'classmates' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/locked/i);
  });
});
