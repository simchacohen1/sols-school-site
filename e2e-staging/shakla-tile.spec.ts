import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Shakla v'Tarya (Rabbi Litvin's separate site): only B5 ET Morning has the tile, the teacher's 🔒 switch opens and closes it, and
// nothing about the boy goes along to the other site. Two temporary fictional classes (TEST-B5-ET-MORNING-… counts as B5 ET Morning,
// TEST-B5-ET-AFTERNOON-… does not). The separate site is a stand-in page here: no request ever leaves for the real one.
const SITE = String(process.env.FTT_SHAKLA_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHAKLA_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHAKLA_SHOTS || path.join('staging-results', 'shakla-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const ID = 'lab-shaklavtarya';
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
let MORNING = '', AFTERNOON = '';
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
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHAKLA_PREVIEW and the fictional staging credentials to run this');
test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } });

const contexts: BrowserContext[] = [];
const watches: { who: string; watch: PageWatch }[] = [];
const visits: { url: string; referer: string; cookie: string }[] = [];
async function newPage(browser: Browser, who: string) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  watches.push({ who, watch: await watchPage(page) });
  await page.route('https://b5etm.sols.tools/**', async route => {
    const h = await route.request().allHeaders();
    visits.push({ url: route.request().url(), referer: h.referer || '', cookie: h.cookie || '' });
    await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>stand-in</title><h1>TEST STAND-IN for b5etm.sols.tools</h1>' });
  });
  return page;
}
let shotNo = 0;
const shot = async (page: Page, name: string) => { shotNo += 1; await page.screenshot({ path: path.join(SHOTS, String(shotNo).padStart(2, '0') + '-' + name + '.png') }); };
const tile = (page: Page) => page.locator('.game-card[data-game-id="' + ID + '"]');
const closedMsg = (page: Page) => page.getByText(/closed right now/i).first();
async function studentSignIn(page: Page, s: { name: string; passcode: string }, classId: string) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + classId.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('.game-card:visible').first()).toBeVisible({ timeout: 45000 });
}
// Opens a teacher page; if the "Which class?" screen shows first, picks this test's own temporary class.
async function go(page: Page, classId: string, url: string, readySelector = '#fttTeacherQuickLock, #fttHomeBoysBtn') {
  await page.goto(`${SITE}${url}${url.includes('?') ? '&' : '?'}class=${classId}`, { waitUntil: 'domcontentloaded' });
  const sel = page.getByLabel('Choose a class');
  const ready = page.locator(readySelector).first();
  await sel.or(ready).first().waitFor({ timeout: 60000 });
  // The "Which class?" screen can appear a moment AFTER the lock button shows (it waits for the teacher's class list),
  // so keep watching for a few seconds and answer it if it comes.
  for (let i = 0; i < 25; i++) {
    if (await sel.isVisible().catch(() => false)) {
      await sel.selectOption(classId);
      await page.getByRole('button', { name: 'Open this class' }).click();
      await page.locator('#b3ClassGate').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
      await ready.waitFor({ timeout: 60000 });
      return;
    }
    if (i >= 10 && !(await page.locator('#b3ClassGate').count())) return;
    await page.waitForTimeout(200);
  }
}

// Teacher Home keeps its own class (the picker at the top), whatever the address says.
async function homeOf(page: Page, classId: string) {
  await go(page, classId, '/teacher-home.html');
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
  await page.locator('#homeClassPick').selectOption(classId);
  await expect(page.locator('#homeClassPick')).toHaveValue(classId);
  await expect(page.locator('a.th-tile[data-tool="class-activities"]')).toBeVisible({ timeout: 30000 });
}
const panel = (page: Page, classId: string) => go(page, classId, '/multiplayer/index.html', '#whatBoysBtn').then(() => page.locator('#whatBoysBtn').click());

let boy: Page, other: Page, teacher: Page;
test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(10 * 60 * 1000);
  await getOwnerToken();
  const tag = 'shakla-' + info.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  const make = (name: string, student: string) => {
    try { tempClass('delete', 'TEST-' + name.toUpperCase()); } catch (_) { /* nothing left over */ }
    return tempClass('create', '--name', name, '--closed', '--student', student, '--teacher', teacherAccount!.uid!);
  };
  MORNING = make('b5-et-morning-' + tag, 'test_student_alef');
  AFTERNOON = make('b5-et-afternoon-' + tag, 'test_student_alef2');
  boy = await newPage(browser, 'B5 ET Morning boy'); other = await newPage(browser, 'boy in another class'); teacher = await newPage(browser, 'teacher');
  await Promise.all([studentSignIn(boy, alef[0], MORNING), studentSignIn(other, alef[1], AFTERNOON), signInAdult(teacher, teacherAccount!, SITE)]);
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
  for (const c of [MORNING, AFTERNOON]) if (c) { try { tempClass('delete', c); } catch (_) { console.error('Could not delete the temporary class ' + c); } }
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, who + ' requests to production').toEqual([]);
    expect(watch.pageErrors, who + ' browser errors').toEqual([]);
  }
});

test('1. the B5 ET Morning boy has the tile; a boy in another class and a signed-out visitor do not', async ({ browser }) => {
  await expect(tile(boy)).toBeVisible({ timeout: 30000 });
  await tile(boy).scrollIntoViewIfNeeded();
  await shot(boy, 'b5-et-morning-boy-has-the-tile');
  await expect(tile(other)).toBeHidden();
  await other.waitForTimeout(3000);
  await expect(tile(other)).toBeHidden();
  await other.locator('.game-card[data-game-id="halacha"]').scrollIntoViewIfNeeded();
  await other.mouse.wheel(0, 250);
  await other.waitForTimeout(500);
  await shot(other, 'boy-in-another-class-no-tile');
  const visitor = await newPage(browser, 'visitor');
  await visitor.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(visitor.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await expect(tile(visitor)).toBeHidden();
});

test('2. it starts closed: the tile shows "closed right now" and never goes on to the site', async () => {
  await tile(boy).click();
  await expect(closedMsg(boy)).toBeVisible({ timeout: 30000 });
  await boy.waitForTimeout(3000);
  expect(new URL(boy.url()).pathname).toContain('/shakla/');
  expect(visits).toEqual([]);
  await shot(boy, 'boy-tile-closed-right-now');
});

test('3. the teacher has the tile and the 🔒 switch for B5 ET Morning only', async () => {
  const home = teacher.locator('a.th-tile[data-tool="shakla-vtarya"]');
  await homeOf(teacher, AFTERNOON);
  await expect(home).toHaveCount(0);
  await panel(teacher, AFTERNOON);
  await expect(teacher.locator('#itemChooser [data-switch="halacha"]')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#itemChooser [data-switch="' + ID + '"]')).toHaveCount(0);
  await homeOf(teacher, MORNING);
  await expect(home).toBeVisible({ timeout: 30000 });
  await home.scrollIntoViewIfNeeded();
  await shot(teacher, 'teacher-home-b5-et-morning-tile');
  await teacher.goto(SITE + '/games-tools-settings.html?class=' + MORNING, { waitUntil: 'domcontentloaded' });
  await expect(teacher.getByText("Shakla v'Tarya").first()).toBeVisible({ timeout: 45000 });
});

test('4. the teacher opens it: the boy\'s tile goes on to the separate site, with nothing about him', async () => {
  await panel(teacher, MORNING);
  const sw = teacher.locator('#itemChooser [data-switch="' + ID + '"]');
  await expect(sw).toHaveAttribute('aria-checked', 'false', { timeout: 30000 });
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await sw.scrollIntoViewIfNeeded();
  await shot(teacher, 'teacher-panel-shakla-open');
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(tile(boy)).toBeVisible({ timeout: 45000 });
  await tile(boy).click();
  await boy.waitForURL('https://b5etm.sols.tools/', { timeout: 45000 });
  await shot(boy, 'boy-sent-to-b5etm-stand-in-page');
  expect(visits[0]).toEqual({ url: 'https://b5etm.sols.tools/', referer: '', cookie: '' });
});

test('5. a boy in another class who types the page address does not get through, even while it is open', async () => {
  const before = visits.length;
  await other.goto(SITE + '/shakla/index.html', { waitUntil: 'domcontentloaded' });
  await other.waitForTimeout(8000);
  expect(new URL(other.url()).pathname).toContain('/shakla/');
  expect(visits.length).toBe(before);
  await shot(other, 'other-class-typed-address-stopped');
});

test('6. the teacher closes it again: the tile is closed right away', async () => {
  const before = visits.length;
  const sw = teacher.locator('#itemChooser [data-switch="' + ID + '"]');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false', { timeout: 30000 });
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(tile(boy)).toBeVisible({ timeout: 45000 });
  await tile(boy).click();
  await expect(closedMsg(boy)).toBeVisible({ timeout: 30000 });
  expect(visits.length).toBe(before);
});

test('7. the teacher\'s own tile opens the site too', async () => {
  await homeOf(teacher, MORNING);
  await teacher.locator('a.th-tile[data-tool="shakla-vtarya"]').click();
  await teacher.waitForURL('https://b5etm.sols.tools/', { timeout: 60000 });
});
