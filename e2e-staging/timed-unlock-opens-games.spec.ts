import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Live bug, 17 Dec 2026: "Unlock class for 15 min" showed the boys the games, but each one still said "Games are closed right now".
// A fictional teacher locks his OWN temporary class and unlocks it for 15 minutes; a fictional boy must really get in.
const SITE = String(process.env.FTT_TIMED_UNLOCK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TIMED_UNLOCK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TIMED_UNLOCK_SHOTS || path.join('staging-results', 'timed-unlock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const freshBoy = process.env.FTT_TIMED_UNLOCK_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_TIMED_UNLOCK_BOYS!, 'utf8')).boys[2] as { id: string; name: string; passcode: string } : null;
const boyAccount = freshBoy || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const boyId = freshBoy ? freshBoy.id : 'test_student_alef';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
let CLASS = '', ownerToken = '';
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || !boyAccount || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_TIMED_UNLOCK_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [], watches: PageWatch[] = [];
let boy: Page, teacher: Page, n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const act = (action: string, fields: unknown) => teacher.evaluate(async ({ cls, action, fields }) => { await (window as any).B3SiteSettings.manageClassAccessAction(cls, action, fields); }, { cls: CLASS, action, fields });
const setItem = (leaf: string, value: unknown) => teacher.evaluate(async ({ cls, leaf, value }) => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess' + leaf).set(value); }, { cls: CLASS, leaf, value });
const go = (url: string) => boy.goto(`${SITE}${url}`, { waitUntil: 'domcontentloaded' });
const gematria = () => go(`/gematria/index.html?class=${CLASS}`);
const game = (id: string) => go(`/multiplayer/game.html?game=${id}&classId=${CLASS}&class=${CLASS}`);
const inTool = async () => { await expect(boy.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 90000 }); await boy.waitForTimeout(3000); await expect(boy.locator('#b3-gate-overlay')).toHaveCount(0); };
const closedOut = (text: RegExp) => expect(boy.locator('#b3-gate-overlay #b3GateTitle')).toHaveText(text, { timeout: 90000 });
const tile = (id: string) => boy.locator(`.game-card[data-game-id="${id}"]`).first();

test.beforeAll(async ({ browser }) => {
  const page = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' }); contexts.push(ctx);
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); watches.push(await watchPage(p)); return p;
  };
  const owner = await page(); await signInAdult(owner, ownerAccount, SITE);
  ownerToken = await owner.evaluate(() => (window as any).firebase.auth().currentUser.getIdToken());
  try { tempClass('delete', 'TEST-TIMED-UNLOCK'); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', 'timed-unlock', '--student', boyId, '--teacher', teacherAccount.uid);
  teacher = await page(); await signInAdult(teacher, teacherAccount, SITE);
  await teacher.waitForFunction(() => !!(window as any).B3SiteSettings?.manageClassAccessAction, null, { timeout: 60000 });
  await setItem('', null);   // nobody switched anything on: every item is closed by its own switch
  boy = await page();
  await go('/');
  await boy.locator('#studentNameInput').fill(boyAccount!.name); await boy.locator('#classPinInput').fill(boyAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const w of watches) expect(w.productionRequests, 'requests to production').toEqual([]);
});

test('1. the class is locked: the boy is out', async () => {
  await act('platform', { mode: 'locked' });
  await gematria(); await closedOut(/locked|closed/i); await shot(boy, 'locked-boy-is-out');
});
test('2. unlocked for 15 minutes: the open page lets him in by itself, and what he sees on the home page he can open', async () => {
  await act('platformTimedOpen', { minutes: 15 });
  await inTool(); await shot(boy, 'unlocked-15-min-gematria-opens');
  await go('/'); await expect(tile('multiplayer-center')).toBeVisible({ timeout: 45000 }); await shot(boy, 'unlocked-15-min-home-page');
  await go(`/halacha/index.html?class=${CLASS}`); await inTool(); await shot(boy, 'unlocked-15-min-learning-tool-opens');
  await go(`/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`); await inTool(); await shot(boy, 'unlocked-15-min-games-hub-opens');
});
test('3. a game the teacher closed himself stays closed', async () => {
  await setItem('/closedUntil/gematria', Date.now() + 3600000);
  await gematria(); await closedOut(/closed right now/i); await shot(boy, 'unlocked-but-teacher-closed-this-one');
  await setItem('/closedUntil/gematria', null); await inTool();
});
test('4. the unlock ends: the boy is out again by himself', async () => {
  await act('platformTimedOpen', { minutes: 0 });
  await closedOut(/locked|closed/i); await shot(boy, 'unlock-ended-boy-is-out');
});
// Needs the changed class-day.cjs in the staging game functions: the server makes the room.
test('5. the game server agrees: a room is really made during the timed unlock', async () => {
  await act('platformTimedOpen', { minutes: 15 });
  await game('connect-four'); await inTool();
  await expect(boy.getByText(/Room ready/).first()).toBeVisible({ timeout: 45000 }); await shot(boy, 'unlocked-15-min-game-room-made');
});
