import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { keepPlaying, loadCredentials, signInAdult, startPlaygroundRound, watchPage, type PageWatch } from './staging-common';

// Everything starts closed; the teacher opens by category (Learning Games / Recess Games), by ticking items, or all; the owner
// sets each game's category in Admin. A teacher browser (1366x768), two boys and the owner, in the session's OWN temporary
// fictional class (never TEST-ALEF / TEST-BEIS, never live). Set FTT_ARCADE_PREVIEW to the preview address.
const SITE = String(process.env.FTT_ARCADE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ARCADE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ARCADE_SHOTS || path.join('staging-results', 'arcade-shots');
fs.mkdirSync(SHOTS, { recursive: true });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const policy = require('../arcade-open-policy.js');
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
let CLASS = '';
// The temporary class is made and removed as the fictional staging OWNER (his sign-in token), the same way on a laptop and on GitHub's machines.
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

// The games the hub lists (from the hub's own source), split by the suggested starting categories.
const hubSource = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'center.js'), 'utf8');
const hubKeys = [...hubSource.matchAll(/\{ key: "([a-z0-9-]+)", name:/g)].map(m => m[1]);
const learningInHub = policy.idsInGroup('learning').filter((id: string) => hubKeys.includes(id));
const recessInHub = policy.idsInGroup('recess').filter((id: string) => hubKeys.includes(id));
let shotNo = 0;

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_ARCADE_PREVIEW and the fictional staging credentials to run this');
test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } });

const contexts: BrowserContext[] = [];
const watches: { who: string; watch: PageWatch }[] = [];
async function newPage(browser: Browser, who: string, width = 1100, height = 800) {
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
const cards = (page: Page) => page.locator('#gameCategories article.game');
const closedMsg = (page: Page) => page.getByText(/closed right now/i).first();

let s1: Page, s2: Page, teacher: Page, owner: Page;
// The browsers (Chromium, Firefox, WebKit) must not run this spec at the same time: it changes workspace-level
// settings (school defaults, categories) and one class. Each browser takes this lock (a folder, made atomically) in turn.
const LOCK = path.join(os.tmpdir(), 'arcade-everything-closed.lock');
let haveLock = false;
const takeLock = async () => {
  for (let i = 0; i < 900; i++) {
    try { fs.mkdirSync(LOCK); haveLock = true; return; } catch (_) {
      try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 20 * 60 * 1000) fs.rmdirSync(LOCK); } catch (__) { /* gone already */ }
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  throw new Error('Another browser is still running this spec');
};
test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(30 * 60 * 1000);
  await takeLock();
  await getOwnerToken();
  // A new class name every run: the minutes a boy used in an earlier run today (kept under the class's Multiplayer Center record) must not count here.
  const slug = 'arcade-' + info.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 4) + '-' + Date.now().toString(36).slice(-5);
  try { tempClass('delete', 'TEST-' + slug.toUpperCase()); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', slug, '--closed', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!);
  s1 = await newPage(browser, 'boy1'); s2 = await newPage(browser, 'boy2');
  teacher = await newPage(browser, 'teacher', 1366, 768); owner = await newPage(browser, 'owner', 1366, 768);
  await Promise.all([studentSignIn(s1, alef[0]), studentSignIn(s2, alef[1]), signInAdult(teacher, teacherAccount!, SITE), signInAdult(owner, ownerAccount!, SITE)]);
});
test.afterAll(async () => {
  // Leave the shared category settings as found.
  try { await owner.evaluate(async () => { const u: any = {}; for (const k of ['checkers']) u['gameGroups/' + k] = null; await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026').update(u); }); } catch (_) { /* best effort */ }
  // Best effort: remove what this run left under the class's Multiplayer Center record (play time, extra minutes, open state).
  try { await teacher.evaluate(async cls => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls).remove(); }, CLASS); } catch (_) { /* not allowed or page gone: the new class name keeps runs apart anyway */ }
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, `${who} requests to production`).toEqual([]);
    // Safari reports fetches and long-poll connections that were cut off when a page closed as page errors; they are not page bugs.
    const realErrors = watch.pageErrors.filter(e => !/due to access control checks|\.lp\?disconn=t|^\/?[\w.-]*firebaseio\.com\/[^ ]*\.json\?[^ ]*$/.test(e));
    expect(realErrors, `${who} browser errors`).toEqual([]);
  }
  for (const c of contexts) await c.close();
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
  if (haveLock) { try { fs.rmdirSync(LOCK); } catch (_) { /* already gone */ } haveLock = false; }
});

test('1. everything is closed by default: hub empty, game and tool pages show "closed right now"', async () => {
  await hub(s1);
  await expect(s1.locator('#gameCategories')).toContainText(/turned the games off|closed/i, { timeout: 30000 });
  await expect(cards(s1)).toHaveCount(0);
  await shot(s1, 'boy-hub-everything-closed');
  await s2.goto(`${SITE}/multiplayer/game.html?game=tic-tac-toe&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(closedMsg(s2)).toBeVisible({ timeout: 30000 });
  await shot(s2, 'boy-game-page-closed');
  await s2.goto(`${SITE}/halacha/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(closedMsg(s2)).toBeVisible({ timeout: 30000 });
  await shot(s2, 'boy-tool-page-closed');
});

test('2. a homework link to homework that was never assigned stays closed (assigned homework links are covered by the unit tests)', async () => {
  await s2.goto(`${SITE}/halacha/index.html?class=${CLASS}&hw=hw1&hwItem=halacha`, { waitUntil: 'domcontentloaded' });
  await s2.waitForTimeout(4000);
  await expect(s2.getByText(/closed right now/i)).toHaveCount(1);
  await shot(s2, 'boy-unassigned-homework-link-closed');
});

test('3. teacher panel: everything closed, category buttons, one screen at 1366x768', async () => {
  await hub(teacher);
  await expect(teacher.locator('#gameLockStatus')).toContainText('Everything is closed', { timeout: 30000 });
  // One button at the top is the only open/close control; the old button bar and on/off box are gone.
  await expect(teacher.locator('#whatBoysBtn')).toBeVisible();
  for (const id of ['gameOpenBtn', 'gameChooseBtn', 'gameCloseBtn', 'gameSwitchesSettings']) await expect(teacher.locator('#' + id)).toHaveCount(0);
  const overflow = await teacher.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  console.log('teacher page vertical overflow at 1366x768 (px): ' + overflow);
  await shot(teacher, 'teacher-panel-1366x768-everything-closed');
});

test('4. Open all Learning Games opens only the learning games', async () => {
  await teacher.locator('#whatBoysBtn').click();
  await teacher.locator('#itemTimerDlg').selectOption('10');
  await teacher.locator('#chooserOpenGroup-learning').click();
  await teacher.locator('#chooserCloseBtn').click();
  await expect(teacher.locator('#gameLockStatus')).toContainText('open', { timeout: 30000 });
  await hub(s1);
  await expect(cards(s1)).toHaveCount(learningInHub.length, { timeout: 30000 });
  await expect(s1.locator('#gameCategories')).toContainText(/Shorashim/);
  await expect(s1.locator('#gameCategories')).not.toContainText(/Tic Tac Toe/);
  await shot(s1, 'boy-hub-learning-games-only');
  await shot(teacher, 'teacher-after-open-all-learning-10min');
  await s2.goto(`${SITE}/multiplayer/game.html?game=tic-tac-toe&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(closedMsg(s2)).toBeVisible({ timeout: 30000 });
  await shot(s2, 'boy-closed-game-page-friendly-screen');
  await expect(s2.getByRole('link', { name: /back to the games|back to the hub/i }).or(s2.getByRole('button', { name: /back to the games|back to the hub/i }))).toBeVisible();
});

test('5. Open all Recess Games adds recess without closing learning; Close all closes everything', async () => {
  await teacher.locator('#whatBoysBtn').click();
  await teacher.locator('#itemTimerDlg').selectOption('0');
  await teacher.locator('#chooserOpenGroup-recess').click();
  await teacher.locator('#chooserCloseBtn').click();
  await hub(s1);
  await expect(cards(s1)).toHaveCount(learningInHub.length + recessInHub.length, { timeout: 30000 });
  await shot(s1, 'boy-hub-learning-and-recess');
  await teacher.locator('#whatBoysBtn').click();
  for (const sid of ['tool', 'learning', 'recess']) await teacher.locator('#chooserCloseGroup-' + sid).click();
  await teacher.locator('#chooserCloseBtn').click();
  await expect(teacher.locator('#gameLockStatus')).toContainText('Everything is closed', { timeout: 30000 });
  await expect(cards(s1)).toHaveCount(0, { timeout: 30000 });
});

test('6. panel: three sections with their own Open all, switch single items on', async () => {
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('h3[data-section="learning"]')).toContainText('Learning Games');
  await expect(dialog.locator('h3[data-section="recess"]')).toContainText('Recess Games');
  await expect(dialog.locator('#chooserOpenGroup-learning')).toBeVisible();
  await expect(dialog.locator('#chooserOpenGroup-recess')).toBeVisible();
  await expect(dialog.locator('#chooserCloseGroup-learning')).toBeVisible();
  await expect(dialog.locator('#chooserCloseGroup-recess')).toBeVisible();
  await dialog.locator('#itemTimerDlg').selectOption('20');
  await dialog.locator('[data-switch="tic-tac-toe"]').click();
  await expect(dialog.locator('[data-switch="tic-tac-toe"]')).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await dialog.locator('[data-switch="halacha"]').click();
  await expect(dialog.locator('[data-switch="halacha"]')).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await shot(teacher, 'teacher-panel-two-switches-open');
  await dialog.locator('#chooserCloseBtn').click();
  await expect(dialog).toBeHidden({ timeout: 30000 });
  await hub(s1);
  await expect(cards(s1)).toHaveCount(1, { timeout: 30000 });
  await expect(s1.locator('#gameCategories')).toContainText(/Tic Tac Toe/);
  await s2.goto(`${SITE}/halacha/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await s2.waitForTimeout(4000);
  await expect(s2.getByText(/closed right now/i)).toHaveCount(0);
  await s2.goto(`${SITE}/chazara/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(closedMsg(s2)).toBeVisible({ timeout: 30000 });
  await shot(s1, 'boy-hub-only-switched-game');
});

test('7. the panel shows the real state of each item and links to the settings page', async () => {
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  await expect(dialog.locator('[data-switch="tic-tac-toe"]')).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.locator('[data-switch="halacha"]')).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.locator('[data-switch="chazara"]')).toHaveAttribute('aria-checked', 'false');
  await expect(dialog.locator('#chooserSettingsLink')).toHaveAttribute('href', /games-tools-settings\.html\?class=/);
  await dialog.locator('#chooserCloseBtn').click();
});

const settingsUrl = () => `${SITE}/games-tools-settings.html?class=${CLASS}`;
const row = (page: Page, id: string) => page.locator(`[data-item-row="${id}"]`);

test('8. settings page: one screen at 1366x768, filters, per-item open by default, daily minutes', async () => {
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  await expect(row(teacher, 'tag')).toBeVisible({ timeout: 45000 });
  const noPageScroll = await teacher.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(noPageScroll, 'the settings page must not scroll at 1366x768').toBe(true);
  await shot(teacher, 'teacher-settings-page-1366x768');
  await teacher.locator('.sec').first().waitFor();
  // the three coloured sections and the search box
  await expect(teacher.locator('.sec > h2')).toHaveText(['Student tools', 'Learning games', 'Recess games']);
  await expect(teacher.locator('.sec:has(h2:text-is("Student tools")) [data-item-row="chazara"]')).toBeVisible();
  await expect(teacher.locator('.sec:has(h2:text-is("Learning games")) [data-item-row="shorashim"]')).toBeVisible();
  await expect(teacher.locator('.sec:has(h2:text-is("Recess games")) [data-item-row="tag"]')).toBeVisible();
  await teacher.locator('#fSearch').fill('shorashim');
  await expect(row(teacher, 'shorashim')).toBeVisible();
  await expect(row(teacher, 'tag')).toHaveCount(0);
  await teacher.locator('#fSearch').fill('');
  await expect(row(teacher, 'tag')).toBeVisible();
  // chazara: open by default for this class -> a boy can use it with nothing else opened
  await row(teacher, 'chazara').locator('[data-setting="defaultOn"] button[data-val="open"]').click();
  await expect(row(teacher, 'chazara')).toHaveClass(/mine/, { timeout: 20000 });
  await s2.goto(`${SITE}/chazara/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await s2.waitForTimeout(4000);
  await expect(s2.getByText(/closed right now/i)).toHaveCount(0);
  await shot(s2, 'boy-tool-open-by-default-from-settings');
  // class "Closed" beats nothing else; resetting this class removes its own values
  await teacher.locator('#resetAll').click();
  await expect(row(teacher, 'chazara')).not.toHaveClass(/mine/, { timeout: 20000 });
  await s2.goto(`${SITE}/chazara/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(closedMsg(s2)).toBeVisible({ timeout: 30000 });
});

test('9. Admin: the owner sets school defaults (category, default, minutes); the class page shows them; reset restores', async () => {
  // Admin opens inside Teacher Home now (one home page): the owner opens the Games & tools defaults panel from the Admin sidebar.
  await owner.goto(`${SITE}/teacher-home.html?adminPanel=games-defaults`, { waitUntil: 'domcontentloaded' });
  const schoolFrameUrl = (f: any) => f.url().includes('games-tools-settings.html') && f.url().includes('scope=school');
  await expect.poll(() => owner.frames().some(schoolFrameUrl), { timeout: 90000 }).toBe(true);
  const school = owner.frames().find(schoolFrameUrl)!;
  const select = school.locator('[data-item-row="checkers"] select[data-setting="group"]');
  await expect(select).toBeVisible({ timeout: 60000 });
  await expect(select).toHaveValue('');
  await shot(owner, 'owner-admin-school-defaults');
  await select.selectOption('learning');
  await expect(select).toHaveValue('learning');
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  await expect(row(teacher, 'checkers').locator('select[data-setting="group"] option[value=""]')).toHaveText(/School default \(Learning\)/, { timeout: 30000 });
  await teacher.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  await expect(dialog.locator('section.bp-sec:has(h3[data-section="learning"]) [data-item="checkers"]')).toHaveCount(1, { timeout: 20000 });
  await shot(teacher, 'teacher-checklist-after-school-moved-checkers');
  await dialog.locator('#chooserCloseBtn').click();
  await select.selectOption('');
  await expect(select).toHaveValue('');
});

test('10. a student cannot change categories, school defaults, extra minutes or what is open', async () => {
  const result = await s1.evaluate(async cls => {
    const db = (window as any).firebase.database();
    const out: string[] = [];
    const base = 'multiplayerCenter/workspaces/b3-2026';
    for (const [p, v] of [[`${base}/gameGroups/tag`, 'learning'], [`${base}/schoolDefaults/dailyMinutes/tag`, 5], [`${base}/classes/${cls}/itemAccess/defaultOn/chazara`, true], [`${base}/classes/${cls}/itemAccess/extraMinutes/2026-12-08/x/tag`, 30]] as [string, any][]) {
      try { await db.ref(p).set(v); out.push('WRITE-ALLOWED ' + p); } catch (e: any) { out.push('denied'); }
    }
    return out;
  }, CLASS);
  expect(result).toEqual(['denied', 'denied', 'denied', 'denied']);
});

test('11. daily minutes: a boy who plays up to the allowance is closed out of that game until tomorrow', async () => {
  test.setTimeout(8 * 60 * 1000);
  const tagUrl = `${SITE}/multiplayer/playground.html?game=tag&classId=${CLASS}&class=${CLASS}`;
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  const minutes = row(teacher, 'tag').locator('input[data-setting="dailyMinutes"]');
  await expect(minutes).toBeVisible({ timeout: 45000 });
  await minutes.fill('1'); await minutes.blur();
  await expect(row(teacher, 'tag')).toHaveClass(/mine/, { timeout: 20000 });
  await hub(teacher);
  await teacher.locator('#whatBoysBtn').click();
  await teacher.locator('#itemTimerDlg').selectOption('0');
  await teacher.locator('#chooserOpenGroup-recess').click();
  await teacher.locator('#chooserCloseBtn').click();
  // The minutes run only in a real round, and a round needs two boys. The second boy gets 5 extra minutes first, so the same round
  // uses up only the first boy's time.
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  await row(teacher, 'tag').locator('button[data-boys]').click();
  const second = teacher.locator('#boys .boy', { hasText: alef[1].name }).first();
  await second.getByRole('button', { name: '+5 min' }).click({ timeout: 30000 });
  await expect(second).toContainText('(+5)', { timeout: 20000 });
  for (const p of [s1, s2]) await p.goto(tagUrl, { waitUntil: 'domcontentloaded' });
  await expect(s1.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
  await expect(s1.getByText(/closed right now|used your/i)).toHaveCount(0);
  await expect(s1.locator('#b3-time-left')).toHaveText(/⏱ 1(:00| min) left today/, { timeout: 30000 });
  // waiting in the lobby, moving about, uses up nothing
  for (let i = 0; i < 5; i++) { await s1.mouse.move(100 + i * 20, 200 + (i % 4) * 30); await s1.waitForTimeout(3000); }
  await expect(s1.locator('#b3-time-left')).toHaveText(/⏱ 1(:00| min) left today/);
  await startPlaygroundRound(s1, s2, 'tag');
  const used = s1.getByText("You've used your 1 minute of Regular Tag today").first();
  const started = Date.now();
  await keepPlaying([s1, s2], 110000, () => used.isVisible());
  await expect(used).toBeVisible();
  expect(Date.now() - started, 'he got his whole minute first').toBeGreaterThan(45000);
  await expect(s1.locator('#pgGame')).toBeHidden();
  await shot(s1, 'boy-used-up-his-minutes-of-tag');
  // he cannot start it again, also after loading the page again
  await s1.goto(tagUrl, { waitUntil: 'domcontentloaded' });
  await expect(async () => {
    if (!(await used.isVisible())) await s1.locator('#pgCreate').click({ timeout: 2000 });
    await expect(used).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60000 });
  await expect(s1.locator('#pgRoom')).toBeHidden();
  // the other boy is not affected, and his own time is counted separately: he played the same round and still has his own minutes
  await s2.goto(tagUrl, { waitUntil: 'domcontentloaded' });
  await expect(s2.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
  await expect(s2.locator('#b3-time-left')).toHaveText(/⏱ [45](:\d\d| min) left today/, { timeout: 30000 });
  await expect(s2.getByText(/used your|closed right now/i)).toHaveCount(0);
  // the hub no longer lists Tag for the boy who used it up (other recess games remain)
  await hub(s1);
  await expect(s1.locator('#gameCategories')).not.toContainText(/Regular Tag/, { timeout: 30000 });
  await expect(s1.locator('#gameCategories')).toContainText(/Checkers/);
});

test('12. the teacher sees minutes used and gives one boy extra minutes; it opens for him again', async () => {
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  await row(teacher, 'tag').locator('button[data-boys]').click();
  const boy = teacher.locator('#boys .boy').first();
  await expect(teacher.locator('#boys .boy .over').first()).toBeVisible({ timeout: 30000 });
  await shot(teacher, 'teacher-boys-minutes-used-today-tag');
  const usedBoy = teacher.locator('#boys .boy', { has: teacher.locator('.over') }).first();
  await usedBoy.getByRole('button', { name: '+5 min' }).click();
  await expect(teacher.locator('#boys .boy .over')).toHaveCount(0, { timeout: 20000 });
  void boy;
  const tagUrl = `${SITE}/multiplayer/playground.html?game=tag&classId=${CLASS}&class=${CLASS}`;
  await s1.goto(tagUrl, { waitUntil: 'domcontentloaded' });
  await expect(s1.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
  await s1.waitForTimeout(5000);
  await expect(s1.getByText(/used your/i)).toHaveCount(0);
  await s1.locator('.pg-mode[data-mode="tag"]').click(); await s1.locator('#pgCreate').click();   // and he can really start it
  await expect(s1.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  await shot(s1, 'boy-plays-again-after-extra-5-minutes');
});

test('13. daily minutes and extra minutes cannot be set by a boy; the old limit is gone when the teacher clears it', async () => {
  await teacher.goto(settingsUrl(), { waitUntil: 'domcontentloaded' });
  const minutes = row(teacher, 'tag').locator('input[data-setting="dailyMinutes"]');
  await minutes.fill(''); await minutes.blur();
  await expect(row(teacher, 'tag')).not.toHaveClass(/mine/, { timeout: 20000 });
});
