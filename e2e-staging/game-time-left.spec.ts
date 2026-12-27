import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { keepPlaying, loadCredentials, signInAdult, startPlaygroundRound, watchPage, type PageWatch } from './staging-common';

// Boys see their game time limits: "X min left today" on the game card, a small countdown in the corner of the game, a friendly
// "1 minute left of Regular Tag today" warning, and the number updates live when the teacher gives +5 minutes. One teacher (1366x768)
// and one boy, in this session's OWN temporary fictional class (never TEST-ALEF / TEST-BEIS, never live).
// Set FTT_TIMELEFT_PREVIEW to the preview address.
const SITE = String(process.env.FTT_TIMELEFT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TIMELEFT_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TIMELEFT_SHOTS || path.join('staging-results', 'timeleft-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
let CLASS = '';
let ownerToken = '';
async function getOwnerToken() {
  if (ownerToken) return ownerToken;
  const cfg = await (await fetch('https://fun-torah-tools-staging.web.app/staging/firebase-config.generated.js')).text();
  const key = JSON.parse(/Object\.freeze\((\{.*?\})\)/.exec(cfg)![1]).apiKey;
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: (ownerAccount as any).email, password: (ownerAccount as any).password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken; return ownerToken;
}
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_TIMELEFT_PREVIEW and the fictional staging credentials to run this');
test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } });

const contexts: BrowserContext[] = [];
const watches: { who: string; watch: PageWatch }[] = [];
let boy: Page, boy2: Page, teacher: Page, shotNo = 0;
async function newPage(browser: Browser, who: string, width: number, height: number) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  watches.push({ who, watch: await watchPage(page) });
  return page;
}
const shot = async (page: Page, name: string) => { shotNo += 1; await page.screenshot({ path: path.join(SHOTS, String(shotNo).padStart(2, '0') + '-' + name + '.png') }); };
async function studentSignIn(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const hub = (page: Page) => page.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
const tagUrl = () => `${SITE}/multiplayer/playground.html?game=tag&classId=${CLASS}&class=${CLASS}`;
const settingsUrl = () => `${SITE}/games-tools-settings.html?class=${CLASS}`;

test.beforeAll(async ({ browser }, info) => {
  await getOwnerToken();
  // A new class name every run: play time a boy used in an earlier run (kept under the class's Multiplayer Center record) must not count here.
  const slug = 'tl-' + info.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 4) + '-' + Date.now().toString(36).slice(-5);
  try { tempClass('delete', 'TEST-' + slug.toUpperCase()); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', slug, '--closed', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!);
  boy = await newPage(browser, 'boy', 1100, 800);
  boy2 = await newPage(browser, 'boy2', 1100, 800);
  teacher = await newPage(browser, 'teacher', 1366, 768);
  await Promise.all([studentSignIn(boy, alef[0]), studentSignIn(boy2, alef[1]), signInAdult(teacher, teacherAccount!, SITE)]);
});
test.afterAll(async () => {
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, `${who} requests to production`).toEqual([]);
    const realErrors = watch.pageErrors.filter(e => !/due to access control checks|\.lp\?disconn=t|^\/?[\w.-]*firebaseio\.com\/[^ ]*\.json\?[^ ]*$/.test(e));
    expect(realErrors, `${who} browser errors`).toEqual([]);
  }
  // Best effort: remove what this run left under the class's Multiplayer Center record (play time, extra minutes, open state).
  try { await teacher.evaluate(async cls => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls).remove(); }, CLASS); } catch (_) { /* not allowed or page gone: the unique class name keeps runs apart anyway */ }
  for (const c of contexts) await c.close();
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

test('1. the teacher gives Regular Tag a 2-minute daily limit and opens it; the boy sees "2 min left today" on the card', async () => {
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  const minutes = teacher.locator('[data-item-row="tag"] input[data-setting="dailyMinutes"]');
  await expect(minutes).toBeVisible({ timeout: 45000 });
  await minutes.fill('2'); await minutes.blur();
  await expect(teacher.locator('[data-item-row="tag"]')).toHaveClass(/mine/, { timeout: 20000 });
  await hub(teacher);
  await teacher.locator('#whatBoysBtn').click();
  await teacher.locator('[data-switch="tag"]').click();
  await expect(teacher.locator('[data-switch="tag"]')).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await teacher.locator('#chooserCloseBtn').click();
  await hub(boy);
  const card = boy.locator('#gameCategories article.game-tag');
  await expect(card).toBeVisible({ timeout: 30000 });
  await expect(card.locator('.game-time-left')).toHaveText('⏱ 2 min left today', { timeout: 30000 });
  await card.scrollIntoViewIfNeeded();
  await shot(boy, 'boy-card-2-min-left-today');
});

test('2. inside the game: a small countdown in the corner, then a friendly warning at 1 minute left', async () => {
  await boy.goto(tagUrl(), { waitUntil: 'domcontentloaded' });
  const tag = boy.locator('#b3-time-left');
  await expect(tag).toBeVisible({ timeout: 45000 });
  await expect(tag).toHaveText(/⏱ (2 min|2:00|1:\d\d) left today/);
  await shot(boy, 'boy-in-game-corner-countdown');
  // really playing: the clock runs only in a round, and a round needs two boys. Both play until the warning shows.
  const warning = boy.locator('#b3-time-warning');
  await boy2.goto(tagUrl(), { waitUntil: 'domcontentloaded' });
  await startPlaygroundRound(boy, boy2, 'tag');
  await keepPlaying([boy, boy2], 100000, () => warning.isVisible());
  await expect(warning).toHaveText(/1 minute left of Regular Tag today/);
  await expect(tag).toHaveText(/⏱ (1:\d\d|0:\d\d) left today/);
  await shot(boy, 'boy-in-game-1-minute-warning');
  // the corner box does not sit on top of the page's own controls (it has its own reserved corner)
  const box = (await boy.locator('#b3-time-corner').boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1100 + 1); expect(box.y + box.height).toBeLessThanOrEqual(800 + 1);
  const corner = (await boy.locator('#b3-time-corner').boundingBox())!;
  for (const sel of ['#fttActivityScreenShare', '#fttTeacherQuickLock']) {
    const other = boy.locator(sel);
    if (await other.count() && await other.first().isVisible()) {
      const o = (await other.first().boundingBox())!;
      const overlap = !(corner.x + corner.width <= o.x || o.x + o.width <= corner.x || corner.y + corner.height <= o.y || o.y + o.height <= corner.y);
      expect(overlap, sel + ' does not overlap the time tag').toBe(false);
    }
  }
  // the warning closes by itself
  await expect(warning).toBeHidden({ timeout: 20000 });
});

test('3. the teacher gives +5 minutes: the boy\'s countdown goes up by itself (no reload) and the card follows', async () => {
  const before = await boy.locator('#b3-time-left').innerText();
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  await teacher.locator('[data-boys="tag"]').click();
  const row = teacher.locator('#boys .boy', { hasText: alef[0].name }).first();
  await expect(row).toBeVisible({ timeout: 30000 });
  await row.getByRole('button', { name: '+5 min' }).click();
  await expect(row).toContainText('(+5)', { timeout: 20000 });
  await expect(boy.locator('#b3-time-left')).toHaveText(/⏱ [5-6] min left today/, { timeout: 30000 });
  expect(before).toMatch(/left today/);
  await shot(boy, 'boy-in-game-after-extra-5-minutes');
  await hub(boy);
  await expect(boy.locator('#gameCategories article.game-tag .game-time-left')).toHaveText(/⏱ [5-6] min left today/, { timeout: 30000 });
  await boy.locator('#gameCategories article.game-tag').scrollIntoViewIfNeeded();
  await shot(boy, 'boy-card-after-extra-5-minutes');
});

test('4. a game without a daily limit shows nothing extra', async () => {
  await hub(teacher);
  await teacher.locator('#whatBoysBtn').click();
  await teacher.locator('[data-switch="checkers"]').click();
  await expect(teacher.locator('[data-switch="checkers"]')).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await teacher.locator('#chooserCloseBtn').click();
  await hub(boy);
  await expect(boy.locator('#gameCategories article.game-checkers')).toBeVisible({ timeout: 30000 });
  await expect(boy.locator('#gameCategories article.game-checkers .game-time-left')).toHaveCount(0);
  await boy.goto(`${SITE}/multiplayer/game.html?game=checkers&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await boy.waitForTimeout(6000);
  await expect(boy.locator('#b3-time-left')).toHaveCount(0);
  await shot(boy, 'boy-game-without-limit-no-countdown');
});
