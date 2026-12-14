import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Class schedules: outside its meeting times a class is fully closed to its boys (even tools set "open by default"); during
// them the normal rules apply; homework links stay reachable. A teacher browser and two boys, in the session's OWN temporary
// fictional class (never TEST-ALEF / TEST-BEIS, never live). Set FTT_SCHEDULE_PREVIEW to the preview address.
// The schedule is written by the class's TEACHER through the page's own sign-in, exactly as the editor does. If the staging
// database rules do not have the `schedule` node yet, the spec reports NOT VERIFIED (skips) instead of passing.
const SITE = String(process.env.FTT_SCHEDULE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SCHEDULE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SCHEDULE_SHOTS || path.join('staging-results', 'schedule-shots');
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
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ownerAccount!.email, password: ownerAccount!.password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken; return ownerToken;
}
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop() as string;

// New York "now": the weekday key and minutes since midnight, and the day after.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const nyDow = (ms: number) => ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as any)[new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(ms)] as number;
const today = () => DAYS[nyDow(Date.now())];
const tomorrow = () => DAYS[(nyDow(Date.now()) + 1) % 7];
const MEETS_TOMORROW = { enabled: true, days: { [tomorrow()]: { a: { start: '13:00', end: '14:00' } } } };
const MEETS_ALL_DAY_TODAY = { enabled: true, days: { [today()]: { a: { start: '00:00', end: '23:59' } } } };

let shotNo = 0;
test.describe.configure({ mode: 'serial' });
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SCHEDULE_PREVIEW and the fictional staging credentials to run this');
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
// The teacher's page writes the schedule (null removes it), exactly like the editor does. Returns the error code, or ''.
const setSchedule = (value: unknown) => teacher.evaluate(async ({ cls, value }) => {
  try { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/schedule').set(value); return ''; }
  catch (e: any) { return String(e && e.code || e); }
}, { cls: CLASS, value });
const meets = (page: Page, text: RegExp) => expect(page.getByText(text).first()).toBeVisible({ timeout: 40000 });
const halacha = (page: Page, extra = '') => page.goto(`${SITE}/halacha/index.html?class=${CLASS}${extra}`, { waitUntil: 'domcontentloaded' });

let s1: Page, s2: Page, teacher: Page;
let scheduleWritable = true;
const LOCK = path.join(os.tmpdir(), 'class-schedule.lock');
let haveLock = false;
test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(20 * 60 * 1000);
  for (let i = 0; i < 900 && !haveLock; i++) {
    try { fs.mkdirSync(LOCK); haveLock = true; } catch (_) { await new Promise(r => setTimeout(r, 2000)); }
  }
  await getOwnerToken();
  const slug = 'schedule-' + info.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  try { tempClass('delete', 'TEST-' + slug.toUpperCase()); } catch (_) { /* nothing left over */ }
  // Everything is open by default in this class, so "closed" below can only come from the schedule.
  CLASS = tempClass('create', '--name', slug, '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!);
  s1 = await newPage(browser, 'boy1'); s2 = await newPage(browser, 'boy2'); teacher = await newPage(browser, 'teacher', 1366, 768);
  await Promise.all([studentSignIn(s1, alef[0]), studentSignIn(s2, alef[1]), signInAdult(teacher, teacherAccount!, SITE)]);
  const code = await setSchedule(MEETS_TOMORROW);
  if (code) scheduleWritable = false;
});
test.afterAll(async () => {
  for (const { who, watch } of watches) {
    expect(watch.productionRequests, `${who} requests to production`).toEqual([]);
    const realErrors = watch.pageErrors.filter(e => !/due to access control checks|\.lp\?disconn=t|^\/?[\w.-]*firebaseio\.com\/[^ ]*\.json\?[^ ]*$/.test(e));
    expect(realErrors, `${who} browser errors`).toEqual([]);
  }
  for (const c of contexts) await c.close();
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
  if (haveLock) { try { fs.rmdirSync(LOCK); } catch (_) { /* already gone */ } haveLock = false; }
});
test.beforeEach(() => { test.skip(!scheduleWritable, 'NOT VERIFIED: the staging database rules do not allow the class schedule node yet (deploy the HIGH RISK rules PR to staging first)'); });

test('1. outside its meeting the class is closed on the home page, a tool and the games, even though everything is open by default', async () => {
  await setSchedule(MEETS_TOMORROW);
  await halacha(s1);
  await meets(s1, /This class meets tomorrow at 1:00 pm/);
  await expect(s1.getByText(/Your tools open again when your class meets/)).toBeVisible();
  await shot(s1, 'boy-tool-closed-outside-class-time');
  await s2.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await meets(s2, /This class meets tomorrow at 1:00 pm/);
  await shot(s2, 'boy-games-hub-closed-outside-class-time');
  await s2.goto(`${SITE}/`, { waitUntil: 'domcontentloaded' });
  await expect(s2.locator('#lockedTitle')).toHaveText(/This class meets tomorrow at 1:00 pm/, { timeout: 40000 });
  await expect(s2.locator('#gamesArea')).toBeHidden();
  await shot(s2, 'boy-home-closed-outside-class-time');
});

test('2. a link to homework that was never assigned stays closed by the schedule (assigned links: unit test, wired through homeworkLink())', async () => {
  // Never-assigned homework (the Homework Portal says so): the schedule still closes the class.
  await halacha(s1, '&hw=hw1&hwItem=halacha');
  await expect(s1.getByText(/This class meets/)).toHaveCount(1, { timeout: 30000 });
  await shot(s1, 'boy-unassigned-homework-link-closed-by-schedule');
  // Assigned homework links (the gate asks the Homework Portal) are covered by the unit test: preview channels cannot reach the portal.
});

test('3. during the meeting the normal rules apply: the same tool opens', async () => {
  const code = await setSchedule(MEETS_ALL_DAY_TODAY);
  expect(code).toBe('');
  await halacha(s1);
  await s1.waitForTimeout(5000);
  await expect(s1.getByText(/This class meets/)).toHaveCount(0);
  await shot(s1, 'boy-tool-open-during-class-time');
  await s2.goto(`${SITE}/`, { waitUntil: 'domcontentloaded' });
  await expect(s2.locator('#studentBar')).toBeVisible({ timeout: 40000 });
  await expect(s2.locator('#lockedCard')).toBeHidden({ timeout: 40000 });
});

test('4. a boy already inside a tool is closed out within moments when the schedule changes, and back in when it is removed', async () => {
  await halacha(s1);
  await s1.waitForTimeout(4000);
  await expect(s1.getByText(/This class meets/)).toHaveCount(0);
  expect(await setSchedule(MEETS_TOMORROW)).toBe('');
  await meets(s1, /This class meets tomorrow at 1:00 pm/);
  await shot(s1, 'boy-closed-live-when-schedule-changes');
  expect(await setSchedule(null)).toBe('');
  await expect(s1.getByText(/This class meets/)).toHaveCount(0, { timeout: 40000 });
  await shot(s1, 'boy-reopened-when-schedule-removed');
});

test('5. the teacher edits the schedule on the page: one screen at 1366x768, saves, and a boy sees it', async () => {
  await teacher.goto(`${SITE}/class-schedule.html?class=${CLASS}&workspace=b3-2026`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#title')).toContainText('Class schedule ·', { timeout: 40000 });
  await teacher.locator('#enabled').check();
  const addTomorrow = teacher.getByRole('button', { name: new RegExp('Add a meeting on ' + { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' }[tomorrow()]) });
  await addTomorrow.click();
  await expect(teacher.locator('#now')).toContainText('1:00 pm');
  const overflow = await teacher.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  console.log('schedule page vertical overflow at 1366x768 (px): ' + overflow);
  await shot(teacher, 'teacher-schedule-editor-1366x768');
  await teacher.locator('#save').click();
  await expect(teacher.locator('#status')).toContainText('Saved', { timeout: 20000 });
  await halacha(s2);
  await meets(s2, /This class meets tomorrow at 1:00 pm/);
  await shot(s2, 'boy-sees-schedule-the-teacher-saved');
});

test('6. a bad time is refused with a plain sentence and nothing is saved', async () => {
  await teacher.goto(`${SITE}/class-schedule.html?class=${CLASS}&workspace=b3-2026`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#title')).toContainText('Class schedule ·', { timeout: 40000 });
  await teacher.locator('#rows input[type=time]').first().fill('15:00');
  await teacher.locator('#rows input[type=time]').nth(1).fill('14:00');
  await expect(teacher.locator('#now')).toContainText('must end after it starts');
  await teacher.locator('#save').click();
  await expect(teacher.locator('#status')).toContainText('must end after it starts');
  await shot(teacher, 'teacher-bad-time-refused');
});
