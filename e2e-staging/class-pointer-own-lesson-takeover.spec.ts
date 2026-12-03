import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// A teacher must never be locked out of the class by his OWN lesson left open in another tab, and a lesson whose page stopped
// responding must stop counting. Runs in the session's OWN temporary class (scripts/staging-test-class.mjs), fictional accounts only.
//   FTT_TAKEOVER_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_TAKEOVER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TAKEOVER_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TAKEOVER_SHOTS || path.join('staging-results', 'takeover-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const owner = credentials?.adultAccounts.find(a => a.role === 'owner') as Adult | undefined;
const principal = credentials?.adultAccounts.find(a => a.role === 'principal') as Adult | undefined;
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
test.skip(!SITE || !owner?.uid || !principal?.uid || !teacher?.uid, 'Needs FTT_TAKEOVER_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(240000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'takeover', '--student', 'test_student_alef', '--teacher', teacher!.uid!, '--teacher', principal!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

const ROOMS = 'b3Games/workspaces/b3-2026/classes';
const room = (c: string) => 'class-pointer-' + c.repeat(8) + '-1234-1234-1234-123456789abc';

async function signedIn(browser: Browser, account: Adult) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth && !!(window as any).firebase?.database, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: account.email, password: account.password });
  return page;
}
// Writes a lesson row for this class, as another tab / account / older page copy would have.
async function plant(page: Page, key: string, row: Record<string, unknown>) {
  await page.evaluate(async ({ base, cls, key, row }) => {
    const fb = (window as any).firebase;
    const data: Record<string, unknown> = { roomId: key, studentScreenSharing: false, ...row };
    for (const k of ['createdAt', 'lastSeenAt']) if (data[k] === 'now') data[k] = fb.database.ServerValue.TIMESTAMP;
    if (typeof data.lastSeenAt === 'number' && data.lastSeenAt < 0) data.lastSeenAt = Date.now() + (data.lastSeenAt as number);
    await fb.database().ref(`${base}/${cls}/classPointerSessions/${key}`).set(data);
  }, { base: ROOMS, cls: CLASS, key, row });
}
const rows = (page: Page) => page.evaluate(async ({ base, cls }) => (await (window as any).firebase.database().ref(`${base}/${cls}/classPointerSessions`).once('value')).val() || {}, { base: ROOMS, cls: CLASS });
async function clear(page: Page) { await page.evaluate(async ({ base, cls }) => { await (window as any).firebase.database().ref(`${base}/${cls}/classPointerSessions`).remove(); }, { base: ROOMS, cls: CLASS }); }
const openClass = (page: Page) => page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
const mineRows = (all: Record<string, any>, uid: string, except: string[]) => Object.entries(all).filter(([k, r]) => !except.includes(k) && r?.teacherUid === uid);

test('your own lesson left open in another tab: you are asked, "Continue here" opens it in this tab', async ({ browser }) => {
  const page = await signedIn(browser, owner!);
  await clear(page);
  await plant(page, room('a'), { teacherUid: owner!.uid, leadTeacher: true, createdAt: 'now', lastSeenAt: 'now', tabId: 'oldtab' });
  await openClass(page);
  const dialog = page.locator('#cpOwnLessonChoice');
  await expect(dialog).toBeVisible({ timeout: 60000 });
  await expect(dialog).toContainText('You already have this lesson open in another tab');
  await shot(page, 'own-lesson-prompt');
  await dialog.getByRole('button', { name: 'Continue here' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => mineRows(await rows(page), owner!.uid!, [room('a')]).length, { timeout: 60000 }).toBe(1);
  const [, mine] = mineRows(await rows(page), owner!.uid!, [room('a')])[0];
  expect(mine.leadTeacher, 'continues as the class lead lesson').toBe(true);
  expect(mine.tabId).toBeTruthy();
  expect(typeof mine.lastSeenAt).toBe('number');
  await expect(page.locator('#error')).toBeHidden();
  await shot(page, 'continued-here-lesson-open');
});

test('Cancel leaves the other lesson as it was and opens nothing', async ({ browser }) => {
  const page = await signedIn(browser, owner!);
  await clear(page);
  await plant(page, room('b'), { teacherUid: owner!.uid, leadTeacher: true, createdAt: 'now', lastSeenAt: 'now', tabId: 'oldtab' });
  await openClass(page);
  const dialog = page.locator('#cpOwnLessonChoice');
  await expect(dialog).toBeVisible({ timeout: 60000 });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText(/Not opened: this class already has a lesson open in another tab of yours/)).toBeVisible({ timeout: 30000 });
  const all = await rows(page);
  expect(Object.keys(all)).toEqual([room('b')]);
  await shot(page, 'cancelled-nothing-opened');
});

test('a lesson whose page stopped responding (no sign of life for over 3 minutes) never blocks and is cleared', async ({ browser }) => {
  const admin = await signedIn(browser, owner!);      // plants and reads the lesson rows (the principal has no database write access here)
  const page = await signedIn(browser, principal!);
  await clear(admin);
  await plant(admin, room('c'), { teacherUid: teacher!.uid, leadTeacher: true, createdAt: 'now', lastSeenAt: -400000, tabId: 'frozen' });
  await openClass(page);
  // The principal's own lesson opens (not blocked) and the frozen one is swept away: exactly one lesson is left, and it is not the frozen one.
  await expect.poll(async () => { const a = await rows(admin); return !a[room('c')] && Object.keys(a).length === 1; }, { timeout: 60000 }).toBe(true);
  const all = await rows(admin);
  expect(all[room('c')], 'the frozen lesson was cleared').toBeUndefined();
  expect((Object.values(all)[0] as any).teacherUid, 'the principal’s own lesson is the one left').toBe(principal!.uid);
  await expect(page.getByText(/own teacher is already teaching it/)).toHaveCount(0);
  await shot(page, 'frozen-lesson-cleared-lesson-opened');
});

test('another teacher live right now still blocks a principal, with the clear message and no dialog', async ({ browser }) => {
  const admin = await signedIn(browser, owner!);
  const page = await signedIn(browser, principal!);
  await clear(admin);
  await plant(admin, room('d'), { teacherUid: teacher!.uid, leadTeacher: true, createdAt: 'now', lastSeenAt: 'now', tabId: 'realteacher' });
  await openClass(page);
  await expect(page.getByText(/own teacher is already teaching it/)).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#cpOwnLessonChoice')).toHaveCount(0);
  expect(Object.keys(await rows(admin))).toEqual([room('d')]);
  await shot(page, 'principal-blocked-by-live-teacher');
});

test('the owner is asked before taking over another account’s live lesson', async ({ browser }) => {
  const page = await signedIn(browser, owner!);
  await clear(page);
  await plant(page, room('e'), { teacherUid: teacher!.uid, leadTeacher: true, createdAt: 'now', lastSeenAt: 'now', tabId: 'realteacher' });
  await openClass(page);
  const dialog = page.locator('#cpOwnLessonChoice');
  await expect(dialog).toBeVisible({ timeout: 60000 });
  await expect(dialog).toContainText('Another account has this lesson open');
  await shot(page, 'owner-prompt-other-account');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText(/Not opened/)).toBeVisible({ timeout: 30000 });
  expect(Object.keys(await rows(page))).toEqual([room('e')]);
});

test('an open lesson keeps stamping that it is alive (heartbeat)', async ({ browser }) => {
  const page = await signedIn(browser, teacher!);
  await clear(page);
  await openClass(page);
  await expect.poll(async () => Object.keys(await rows(page)).length, { timeout: 60000 }).toBe(1);
  const first = Object.values(await rows(page))[0] as any;
  expect(typeof first.lastSeenAt).toBe('number');
  await page.waitForTimeout(45000);
  const later = Object.values(await rows(page))[0] as any;
  expect(later.lastSeenAt, 'the stamp moved forward').toBeGreaterThan(first.lastSeenAt);
  await shot(page, 'heartbeat-open-lesson');
});
