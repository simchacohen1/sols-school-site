import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A boy whose class has the Arcade locked gets no game invitation pop-up and is in nobody's invite list, across linked
// classes (Test Class Alef open, Test Class Beis locked). When the lock ends, invitations work again.
// Runs on a preview channel of fun-torah-tools-staging with the fictional accounts only.
// Set FTT_LOCKED_INVITES_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_LOCKED_INVITES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOCKED_INVITES_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOCKED_INVITES_SHOTS || path.join('staging-results', 'locked-invites-shots');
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
const names = (rows: any[]) => (rows || []).map(r => r.name);
const popup = (page: Page) => page.locator('#fttArcadeInvite');
const onlineOf = async () => (await callArcade(a1, { action: 'online-list', workspaceId: WS, classId: 'TEST-ALEF' })).data?.online || [];

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
test.skip(!SITE || !alef || !beis || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_LOCKED_INVITES_PREVIEW and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  a1 = await newPage(browser); b1 = await newPage(browser); teacher = await newPage(browser); owner = await newPage(browser); teacherArcade = await newPage(browser);
  await signInStudent(a1, alef!, 'Test Class Alef'); await signInStudent(b1, beis!, 'Test Class Beis');
  await signInAdult(teacher, teacherAccount!, SITE); await signInAdult(owner, ownerAccount!, SITE); await signInAdult(teacherArcade, teacherAccount!, SITE);
  await assignTeacherToBeis(true);
  await openTeacherArcade(teacherArcade); await saveLinks(teacherArcade, true);
});
test.afterAll(async () => {
  try { await setClassLock('TEST-BEIS', false); } catch (_) { /* best effort */ }
  try { await openTeacherArcade(teacherArcade); await saveLinks(teacherArcade, false); } catch (_) { /* best effort */ }
  try { await assignTeacherToBeis(false); } catch (_) { /* best effort */ }
  for (const c of contexts) await c.close();
});

test('control: with both classes open, the Beis boy is online for Alef and an invitation pop-up reaches him', async () => {
  await setClassLock('TEST-BEIS', false);
  await b1.goto(`${SITE}/`, { waitUntil: 'domcontentloaded' });
  await a1.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(a1.locator('#onlineSection')).toBeVisible({ timeout: 60000 });
  await expect.poll(async () => names(await onlineOf()), { timeout: 60000 }).toContain(beis!.name);
  await expect(a1.locator('#onlineRows')).toContainText(beis!.name, { timeout: 60000 });
  await shot(a1, 'control-alef-sees-open-beis-boy-online');
  const beisId = (await onlineOf()).find((o: any) => o.name === beis!.name).studentId;
  const sent = await callArcade(a1, { action: 'send-invite', gameKey: 'tic-tac-toe', toStudentId: beisId, workspaceId: WS, classId: 'TEST-ALEF' });
  expect(sent.ok, sent.message).toBe(true);
  await expect(popup(b1)).toBeVisible({ timeout: 30000 });
  await shot(b1, 'control-open-beis-boy-sees-invite-popup');
});

test('Beis locked: the pending pop-up disappears, and Alef cannot list or invite him', async () => {
  await setClassLock('TEST-BEIS', true);
  await expect(popup(b1)).toHaveCount(0, { timeout: 30000 });
  await b1.waitForTimeout(5000);   // it must stay hidden, not flicker back
  await expect(popup(b1)).toHaveCount(0);
  await shot(b1, 'beis-locked-popup-gone');
  const online = await callArcade(a1, { action: 'online-list', workspaceId: WS, classId: 'TEST-ALEF' });
  expect(online.ok, online.message).toBe(true);
  expect(names(online.data.online)).not.toContain(beis!.name);
  const mates = await callArcade(a1, { action: 'classmates', workspaceId: WS, classId: 'TEST-ALEF' });
  expect(names(mates.data.classmates)).not.toContain(beis!.name);
  const beisId = await b1.evaluate(() => sessionStorage.getItem('b3Games_studentId'));
  const refused = await callArcade(a1, { action: 'send-invite', gameKey: 'tic-tac-toe', toStudentId: beisId, workspaceId: WS, classId: 'TEST-ALEF' });
  expect(refused.ok).toBe(false);
  expect(refused.message).toMatch(/not available for games/i);
  await a1.reload({ waitUntil: 'domcontentloaded' });
  await expect(a1.locator('#onlineSection')).toBeVisible({ timeout: 60000 });
  await expect(a1.locator('#onlineStatus')).not.toContainText('Looking for classmates', { timeout: 30000 });
  await a1.waitForTimeout(3000);
  await expect(a1.locator('#onlineRows')).not.toContainText(beis!.name);
  await shot(a1, 'beis-locked-alef-no-longer-lists-him');
});

test('a locked boy who opens a page still gets no pop-up for the invitation sent before the lock', async () => {
  await b1.reload({ waitUntil: 'domcontentloaded' });
  await b1.waitForTimeout(6000);
  await expect(popup(b1)).toHaveCount(0);
  await shot(b1, 'beis-locked-fresh-page-no-popup');
});

test('lock ends: he is back in the list and invitations reach him again', async () => {
  await setClassLock('TEST-BEIS', false);
  await b1.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(async () => names(await onlineOf()), { timeout: 60000 }).toContain(beis!.name);
  await a1.waitForTimeout(9000);   // the 8-second invitation cooldown
  const beisId = await b1.evaluate(() => sessionStorage.getItem('b3Games_studentId'));
  const sent = await callArcade(a1, { action: 'send-invite', gameKey: 'tic-tac-toe', toStudentId: beisId, workspaceId: WS, classId: 'TEST-ALEF' });
  expect(sent.ok, sent.message).toBe(true);
  await expect(popup(b1)).toBeVisible({ timeout: 30000 });
  await shot(b1, 'lock-ended-beis-boy-sees-invite-again');
});
