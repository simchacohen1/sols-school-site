import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Download fix (18 Dec 2026): the Arcade function now reads only the small parts of the class record. A game the teacher
// closes must still disappear for the boys as fast as before, and the server must refuse it at once. A teacher browser and
// two boys, in the session's OWN temporary fictional class (never TEST-ALEF / TEST-BEIS, never live).
// Prints "CLOSE-SPEED ms=..." so runs before and after the change can be compared. Set FTT_ARCADE_SPEED_PREVIEW.
const SITE = String(process.env.FTT_ARCADE_SPEED_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ARCADE_SPEED_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ARCADE_SPEED_SHOTS || path.join('staging-results', 'arcade-close-speed-shots');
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
  const account = ownerAccount as any;
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: account.email, password: account.password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken; return ownerToken;
}
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;

test.describe.configure({ mode: 'serial' });
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_ARCADE_SPEED_PREVIEW and the fictional staging credentials to run this');
test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } });

const contexts: BrowserContext[] = [];
const watches: { who: string; watch: PageWatch }[] = [];
let shotNo = 0;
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
const ticTacToeCard = (page: Page) => page.locator('#gameCategories article.game', { hasText: /Tic Tac Toe/ });
async function setTicTacToe(teacher: Page, open: boolean) {
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  await expect(dialog).toBeVisible();
  if (open) await dialog.locator('#itemTimerDlg').selectOption('20');
  const sw = dialog.locator('[data-switch="tic-tac-toe"]');
  if ((await sw.getAttribute('aria-checked')) !== String(open)) await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', String(open), { timeout: 30000 });
  await dialog.locator('#chooserCloseBtn').click();
  await expect(dialog).toBeHidden({ timeout: 30000 });
}
// Ask the Arcade function directly, as the boy's page does.
const callArcade = (page: Page, body: Record<string, unknown>) => page.evaluate(async ({ body, cls }) => {
  try {
    const r = await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')({ workspaceId: 'b3-2026', classId: cls, ...body });
    return { ok: true, data: r.data };
  } catch (e: any) { return { ok: false, message: String(e?.message || e) }; }
}, { body, cls: CLASS });

let s1: Page, s2: Page, teacher: Page;
test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(15 * 60 * 1000);
  await getOwnerToken();
  const slug = 'close-speed-' + info.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  try { tempClass('delete', 'TEST-' + slug.toUpperCase()); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', slug, '--closed', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!);
  s1 = await newPage(browser, 'boy1'); s2 = await newPage(browser, 'boy2');
  teacher = await newPage(browser, 'teacher', 1366, 768);
  await Promise.all([studentSignIn(s1, alef[0]), studentSignIn(s2, alef[1]), signInAdult(teacher, teacherAccount!, SITE)]);
});
test.afterAll(async () => {
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, `${who} requests to production`).toEqual([]);
    const realErrors = watch.pageErrors.filter(e => !/due to access control checks|\.lp\?disconn=t|^\/?[\w.-]*firebaseio\.com\/[^ ]*\.json\?[^ ]*$/.test(e));
    expect(realErrors, `${who} browser errors`).toEqual([]);
  }
  for (const c of contexts) await c.close();
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

test('1. the teacher opens Tic Tac Toe; a boy hosts a game and the other boy sees it in the room list', async () => {
  await hub(teacher);
  await expect(teacher.locator('#gameLockStatus')).toBeVisible({ timeout: 30000 });
  await setTicTacToe(teacher, true);
  await Promise.all([hub(s1), hub(s2)]);
  await expect(ticTacToeCard(s1)).toHaveCount(1, { timeout: 30000 });
  await expect(ticTacToeCard(s2)).toHaveCount(1, { timeout: 30000 });
  const created = await callArcade(s1, { action: 'create', gameKey: 'tic-tac-toe' });
  expect(created.ok, 'the open game can be created: ' + (created as any).message).toBe(true);
  const listed = await callArcade(s2, { action: 'list-rooms' });
  expect(listed.ok, 'the room list works: ' + (listed as any).message).toBe(true);
  await shot(s1, 'boy1-hub-tic-tac-toe-open');
  await shot(teacher, 'teacher-tic-tac-toe-open');
});

test('2. the teacher closes it: it disappears for both boys within seconds and the server refuses it at once', async () => {
  const t0 = Date.now();
  await setTicTacToe(teacher, false);
  const saved = Date.now();
  await Promise.all([
    expect(ticTacToeCard(s1)).toHaveCount(0, { timeout: 30000 }),
    expect(ticTacToeCard(s2)).toHaveCount(0, { timeout: 30000 }),
  ]);
  const gone = Date.now();
  console.log(`CLOSE-SPEED ms=${gone - saved} (from the teacher's switch saved to gone on both boys' screens; switch took ${saved - t0} ms)`);
  expect(gone - saved, 'a closed game must disappear for the boys within 15 seconds').toBeLessThan(15000);
  await shot(s1, 'boy1-hub-after-teacher-closed-tic-tac-toe');
  const refused = await callArcade(s2, { action: 'create', gameKey: 'tic-tac-toe' });
  expect(refused.ok, 'the server refuses the closed game on the very next call').toBe(false);
  expect((refused as any).message).toMatch(/not opened|locked|closed/i);
  console.log(`CLOSE-SPEED server refused ${Date.now() - saved} ms after the switch: ${(refused as any).message}`);
  await s2.goto(`${SITE}/multiplayer/game.html?game=tic-tac-toe&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(s2.getByText(/closed right now/i).first()).toBeVisible({ timeout: 30000 });
  await shot(s2, 'boy2-game-page-closed');
});
