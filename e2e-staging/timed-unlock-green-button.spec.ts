import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';
import { freshBoys, signInFreshBoy, stagingDb, stagingSite } from './fresh-boys';

// The real thing a teacher does (live bug, 17 Dec 2026): he presses the green "Unlock class for 15 min" button in 🔒 "What can the boys
// use?", and boys must really get in: a game they play alone, and a multiplayer game together (the game server has to agree).
// The green button is only there for B3 ET and WT, so this spec puts its own fresh made-up boys and the made-up teacher in staging's ET class
// (it has no boys) and puts every record back as it was at the end, also on failure. Run with students=5. Steps 4 and 5 need class-day.cjs in staging's multiplayerGameAction.
const SITE = stagingSite(process.env.FTT_GREEN_BUTTON_PREVIEW);
const FRESH = freshBoys(process.env.FTT_GREEN_BUTTON_BOYS);
const HAS_TOKEN = !!process.env.ACCESS_TOKEN;
const SHOTS = process.env.FTT_GREEN_BUTTON_SHOTS || path.join('staging-results', 'green-button-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;

test.describe.configure({ mode: 'serial', retries: 0 });
test.setTimeout(5 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || !FRESH || !HAS_TOKEN || !teacherAccount?.uid, 'NOT VERIFIED: needs a staging preview, students=5 and the fictional staging teacher');

const CLASS = 'et', WS = 'b3-2026', W = `b3Games/workspaces/${WS}`, ARCADE = `multiplayerCenter/workspaces/${WS}/classes/${CLASS}`;
const contexts: BrowserContext[] = [], watches: PageWatch[] = [], before: Record<string, unknown> = {};
const notes: string[] = [];
let teacher: Page, boy: Page, friend: Page, n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
// Remember what was there, then write; afterAll puts every remembered record back.
const put = async (at: string, value: unknown) => { if (!(at in before)) before[at] = await stagingDb('GET', at); await stagingDb('PUT', at, value); };
const boyOf = (i: number) => FRESH!.boys[i];
const gate = (p: Page) => p.locator('#b3-gate-overlay');
const closedOut = (p: Page, text: RegExp) => expect(gate(p).locator('#b3GateTitle')).toHaveText(text, { timeout: 90000 });
const inTool = async (p: Page) => { await expect(gate(p)).toHaveCount(0, { timeout: 90000 }); await p.waitForTimeout(3000); await expect(gate(p)).toHaveCount(0); };

test.beforeAll(async ({ browser }) => {
  // A class time that covers the whole day: the games are closed, and the 15 minutes are not cut short by the next class.
  const day = [{ start: '00:00', end: '23:59' }];
  await put(`b3Games/siteSettings/classAccess/${CLASS}`, { mode: 'auto', lockWindows: Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(d => [d, day])) });
  await put(`${ARCADE}/itemAccess`, null);      // nothing is switched on: every game is closed by its own switch
  await put(`${ARCADE}/gamesLocked`, null);
  // A class without the Multiplayer Center tool gives its teacher a "not enabled" cover under the panel, which swallows every click in it.
  for (const tool of ['multiplayer-center', 'gematria']) await put(`${W}/classes/${CLASS}/toolGrants/${tool}`, true);
  await put(`${W}/classes/${CLASS}/teacherIds/${teacherAccount.uid}`, true);
  await put(`${W}/teachers/${teacherAccount.uid}/classIds/${CLASS}`, true);
  for (const b of [boyOf(3), boyOf(4)]) {
    await put(`${W}/classes/${CLASS}/members/${b.id}`, { active: true, name: b.name, studentId: b.id });
    // ET is his only class (the whole boy is deleted after the run).
    await stagingDb('PUT', `b3Games/students/${b.id}/memberships`, { [`${WS}_${CLASS}`]: { active: true, classId: CLASS, workspaceId: WS } });
    await stagingDb('PUT', `b3Games/students/${b.id}/profile/classId`, CLASS);
  }
  const page = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' }); contexts.push(ctx);
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); watches.push(await watchPage(p)); return p;
  };
  teacher = await page();
  // What happened on the teacher's page, printed when a click does not do what it should.
  teacher.on('console', m => { if (['error', 'warning'].includes(m.type())) notes.push(m.type() + ': ' + m.text().slice(0, 300)); });
  teacher.on('pageerror', e => notes.push('page error: ' + String(e).slice(0, 300)));
  teacher.on('response', r => { if (/cloudfunctions/.test(r.url())) notes.push(r.status() + ' ' + new URL(r.url()).pathname); });
  teacher.on('requestfailed', r => notes.push('failed: ' + new URL(r.url()).host + new URL(r.url()).pathname));
  await signInAdult(teacher, teacherAccount, SITE);
  boy = await page(); await signInFreshBoy(boy, SITE, FRESH!, boyOf(3));
  friend = await page(); await signInFreshBoy(friend, SITE, FRESH!, boyOf(4));
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  const failed: string[] = [];
  for (const [at, value] of Object.entries(before)) { try { await stagingDb('PUT', at, value); } catch (_) { failed.push(at); } }
  expect(failed, 'records that could not be put back').toEqual([]);
  for (const w of watches) expect(w.productionRequests, 'requests to production').toEqual([]);
});

test('1. class time: the games are closed for the boy, and the teacher sees the green button', async () => {
  await boy.goto(`${SITE}/gematria/index.html`, { waitUntil: 'domcontentloaded' });
  await closedOut(boy, /class time|closed right now/i); await shot(boy, 'boy-before-game-closed');
  await teacher.goto(`${SITE}/multiplayer/index.html?class=${CLASS}&embed=boys-panel`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#classLockState')).toContainText('It’s class time', { timeout: 60000 });
  await expect(teacher.locator('#classLockUnlock')).toBeVisible(); await expect(teacher.locator('#classLockMinutes')).toHaveValue('15');
  await expect(teacher.locator('[data-switch="gematria"]')).toHaveAttribute('aria-checked', 'false');
  await expect(gate(teacher)).toHaveCount(0);   // no hidden cover on the teacher's page
  await shot(teacher, 'teacher-panel-green-button');
});
test('2. the teacher clicks "Unlock class for 15 min": his panel says open and shows the games open', async () => {
  const seen = () => teacher.evaluate(() => ({ role: (window as any).B3SiteSettings?.getCurrentAccess?.().role, said: document.getElementById('classLockMsg')?.textContent, off: (document.getElementById('classLockUnlock') as HTMLButtonElement)?.disabled }));
  notes.push('before the click: ' + JSON.stringify(await seen()));
  await teacher.locator('#classLockUnlock > span').click();
  for (const ms of [200, 3000]) { await teacher.waitForTimeout(ms); notes.push('after the click: ' + JSON.stringify(await seen())); }
  await expect(teacher.locator('#classLockState'), notes.join('\n')).toContainText('Class is open until', { timeout: 45000 });
  await expect(teacher.locator('#classLockSub')).toHaveText('Everything is open for the boys, except what you close below.');
  const left = Number((await stagingDb('GET', `b3Games/siteSettings/classAccess/${CLASS}/openUntil`))) - Date.now();
  expect(left).toBeGreaterThan(13 * 60000); expect(left).toBeLessThan(16 * 60000);
  for (const id of ['gematria', 'connect-four']) await expect(teacher.locator(`[data-switch="${id}"]`)).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await shot(teacher, 'teacher-panel-after-click-open');
});
test('3. the boy gets into the game he was waiting at, by himself', async () => {
  await inTool(boy); await shot(boy, 'boy-in-gematria');
  await boy.goto(`${SITE}/`, { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('.game-card[data-game-id="multiplayer-center"]').first()).toBeVisible({ timeout: 45000 }); await shot(boy, 'boy-home-page');
});
test('4. multiplayer: the boy opens Connect 4 and the game server makes his room', async () => {
  await boy.goto(`${SITE}/multiplayer/game.html?game=connect-four&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await inTool(boy);
  await expect(boy.getByText(/Room ready/).first()).toBeVisible({ timeout: 45000 }); await shot(boy, 'boy-connect-4-room-ready');
});
test('5. multiplayer: a classmate joins from his invitation and they play', async () => {
  await friend.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await inTool(friend);
  const invite = friend.locator('.invite').filter({ hasText: boyOf(3).name }).filter({ hasText: 'Connect 4' }).last();
  await expect(invite).toBeVisible({ timeout: 60000 }); await shot(friend, 'classmate-sees-invitation');
  await invite.getByRole('button', { name: 'Join Game' }).click();
  await inTool(friend);
  await boy.getByRole('button', { name: /^Start game/i }).click({ timeout: 60000 });
  await expect(boy.getByText(/Your turn!|is taking a turn/).first()).toBeVisible({ timeout: 45000 }); await expect(friend.getByText(/Your turn!|is taking a turn/).first()).toBeVisible({ timeout: 45000 });
  await shot(boy, 'boy-playing-connect-4'); await shot(friend, 'classmate-playing-connect-4');
});
test('6. the teacher clicks "Lock class now": the boy is out', async () => {
  await boy.goto(`${SITE}/gematria/index.html`, { waitUntil: 'domcontentloaded' }); await inTool(boy);
  await teacher.locator('#classLockNow').click();
  await expect(teacher.locator('#classLockState')).toContainText('Class is locked', { timeout: 45000 }); await shot(teacher, 'teacher-panel-locked');
  await closedOut(boy, /locked|closed/i); await shot(boy, 'boy-out-after-lock');
});
