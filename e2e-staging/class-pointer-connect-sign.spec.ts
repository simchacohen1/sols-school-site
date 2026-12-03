import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The student's connection sign (bottom left) must never sit on a red "Reconnecting…" with no reason:
//  - while it is still trying it is amber and says "Connecting to your teacher…"
//  - when the classroom service cannot be reached it turns red and says what is wrong and what to do
//  - when the boy's internet is off it says so
//  - when it works the sign goes away
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
//   FTT_CONNSIGN_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_CONNSIGN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CONNSIGN_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CONNSIGN_SHOTS || path.join('staging-results', 'connect-sign-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccounts = credentials?.studentAccounts.filter(a => a.classId === CLASS && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount || studentAccounts.length < 2, 'Needs FTT_CONNSIGN_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// Makes the classroom connection service unreachable, like a school network that blocks it.
const BLOCK_PEER = () => {
  const Real = window.WebSocket;
  (window as any).WebSocket = function (url: string, protocols?: string | string[]) {
    return new Real(/peerjs\.com/.test(String(url)) ? 'wss://127.0.0.1:1/' : url, protocols as any);
  } as any;
  Object.assign((window as any).WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3, prototype: Real.prototype });
};

async function newPage(browser: Browser, blockPeer = false) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 850 } });
  contexts.push(ctx);
  if (blockPeer) {
    await ctx.addInitScript(BLOCK_PEER);
    await ctx.route(/peerjs\.com/, route => route.abort());
  }
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const whiteboard = page.locator('.cp-source-tile[data-source="openWhiteboard"]');
  await expect(whiteboard).toBeVisible({ timeout: 60000 });
  // Start a lesson, so there is something for the boys to join.
  await whiteboard.click();
  await page.waitForTimeout(3000);
}

async function signInStudent(page: Page, account: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(account.name);
  await page.locator('#classPinInput').fill(account.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const sign = (page: Page) => page.locator('#fttConnectionSign');

test('a connected boy sees no red sign', async ({ browser }) => {
  const teacher = await newPage(browser);
  const boy = await newPage(browser);
  await openTeacherClassroom(teacher);
  await signInStudent(boy, studentAccounts[0]);
  await expect(boy.getByText('Your teacher’s lesson')).toBeVisible({ timeout: 120000 }); // he joined and sees the lesson
  await expect.poll(async () => (await sign(boy).count()) === 0 || !(await sign(boy).isVisible()), { timeout: 60000 }).toBe(true);
  await shot(boy, 'boy-connected-no-sign');
  await shot(teacher, 'teacher-sees-boy-joined');
});

test('classroom service blocked: amber "Connecting…" first, then red with a reason and what to do', async ({ browser }) => {
  const teacher = await newPage(browser);
  const boy = await newPage(browser, true);
  await openTeacherClassroom(teacher);
  await signInStudent(boy, studentAccounts[1]);
  await expect(sign(boy)).toBeVisible({ timeout: 60000 });
  await expect(sign(boy)).toContainText('Connecting to your teacher');
  await shot(boy, 'boy-blocked-amber-connecting');
  // Never a bare "Reconnecting…": after about 20 seconds it says what is wrong.
  await expect(sign(boy)).toContainText('Can’t reach your teacher’s class', { timeout: 90000 });
  const text = (await sign(boy).innerText()).trim();
  expect(text).not.toBe('Reconnecting…');
  // Plain words only: no technical terms anywhere on the boy's screen.
  expect(text).not.toMatch(/peerjs|port|443|server|service|network|error/i);
  // Only ONE banner exists (never a second one stacked above it).
  expect(await boy.locator('#fttClassLinkStatus').count()).toBe(0);
  expect(await boy.locator('#fttConnectionSign').count()).toBe(1);
  await shot(boy, 'boy-blocked-red-with-reason');
  // The failure log: closing the page sends the record of this problem (reason + how long). Checked afterwards in the staging database.
  // A problem that lasts 90 seconds is reported while the page is still open ("still-trying"); closing the page reports the rest.
  const isLog = (r: any) => r.method() === 'POST' && /classPointerShareAuth/.test(r.url()) && /"action":"linkLog"/.test(r.postData() || '');
  const first = await boy.waitForRequest(isLog, { timeout: 120000 }).catch(() => null);
  console.log('LINKLOG POST (still-trying) SEEN:', !!first, first ? first.postData() : '');
  expect(first).not.toBeNull();
  await boy.close({ runBeforeUnload: true }).catch(() => undefined);
  console.log('RED SIGN TEXT:', text);
});

test('boy goes offline: the sign says no internet and that it reconnects by itself', async ({ browser }) => {
  const teacher = await newPage(browser);
  const boy = await newPage(browser);
  await openTeacherClassroom(teacher);
  await signInStudent(boy, studentAccounts[0]);
  await expect(boy.getByText('Your teacher’s lesson')).toBeVisible({ timeout: 120000 });
  await boy.context().setOffline(true);
  await expect(sign(boy)).toContainText('No internet', { timeout: 30000 });
  await shot(boy, 'boy-offline-says-no-internet');
  await boy.context().setOffline(false);
  await expect.poll(async () => (await sign(boy).count()) === 0 || !(await sign(boy).isVisible()), { timeout: 120000 }).toBe(true);
  await shot(boy, 'boy-back-online-sign-gone');
});
