import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer poll: answers stay on the right boy's name after he reloads, a script that fails once is retried by itself,
// and a boy whose poll script can never load is named to the teacher. Fictional staging accounts and YOUR OWN temp class only.
//   FTT_POLL_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_POLL_CLASS=TEST-<BRANCH>   (node scripts/staging-test-class.mjs create --student ... --teacher ...)
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_POLL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_POLL_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_POLL_CLASS || '');
if (/^(TEST-ALEF|TEST-BEIS)$/.test(CLASS)) throw new Error('Use your own temporary test class, not the shared one.');
const SHOTS = process.env.FTT_POLL_SHOTS || path.join('staging-results', 'class-poll-script-failure-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const boys = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
test.skip(!SITE || !CLASS || !teacherAccount || boys.length < 2, 'Needs FTT_POLL_PREVIEW, FTT_POLL_CLASS and the fictional staging credentials file.');
test.setTimeout(420000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
async function newPage(browser: Browser, contexts: BrowserContext[], viewport = { width: 1200, height: 800 }) {
  const ctx = await browser.newContext({ viewport }); contexts.push(ctx); return ctx.newPage();
}
async function signIn(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  // These boys are in several classes: pick my own temporary class.
  const mine = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await mine.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ state: 'visible', timeout: 45000 });
  if (await mine.isVisible()) await mine.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const connected = (page: Page) => page.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });
const pollDialog = (page: Page) => page.locator('dialog.cp-poll');

test('reload keeps the answer on his name; a failed poll script is retried; a boy who cannot load it is named to the teacher', async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    const teacher = await newPage(browser, contexts, { width: 1400, height: 900 });
    await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

    const [b1, b2] = boys;
    const s1 = await newPage(browser, contexts), s2 = await newPage(browser, contexts);
    // Boy 1: the poll script fails on its FIRST request only (a flaky network): the retry must still deliver the poll.
    let failedOnce = 0;
    await s1.route(/\/class-pointer-prototype\/poll\.js/, route => { if (failedOnce++ === 0) return route.abort('connectionreset'); return route.continue(); });
    // Boy 2: the poll script NEVER loads.
    await s2.route(/\/class-pointer-prototype\/poll(-core)?\.js/, route => route.abort('connectionreset'));
    await signIn(s1, b1); await connected(s1);
    await signIn(s2, b2); await connected(s2);
    expect(failedOnce).toBeGreaterThanOrEqual(2); // first request failed, a retry went out

    // Teacher: the dashboard names boy 2 right away.
    await expect.poll(() => teacher.evaluate(() => [...(window as any).ClassPointerBridge.members().values(), ...(window as any).ClassPointerBridge.presence().values()].map((m: any) => (m.name + ':' + (m.scriptsFailed || []).join('+') + ':' + (m.presence ? 'p' : 'm')))), { timeout: 20000 }).toEqual(expect.arrayContaining([expect.stringContaining(b2.name + ':poll')]));
    await expect(teacher.locator('.cp-script-fail')).toHaveCount(1, { timeout: 30000 });
    await expect(teacher.locator('.cp-student-name', { hasText: b2.name }).locator('.cp-script-fail')).toContainText('can’t get polls');
    await shot(teacher, 'teacher-dashboard-names-the-boy-who-cannot-get-polls');

    await teacher.getByRole('button', { name: /Poll/ }).click();
    await teacher.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(s1.getByRole('button', { name: '👍 Yes', exact: true })).toBeVisible({ timeout: 30000 });
    await shot(s1, 'boy-1-got-the-poll-after-a-retry');
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b2.name })).toContainText('can’t get polls');
    await shot(teacher, 'teacher-poll-list-says-boy-2-cannot-get-polls');

    // Boy 1 answers, then reloads his page (new connection): his answer stays on his name and the count matches the list.
    await s1.getByRole('button', { name: '👎 No', exact: true }).click();
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b1.name })).toContainText('No', { timeout: 20000 });
    await s1.reload({ waitUntil: 'domcontentloaded' }); await connected(s1);
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b1.name })).toContainText('No');
    await expect(pollDialog(teacher).locator('.cp-poll-roster h3')).toContainText('1 of');
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b1.name })).toHaveCount(1);
    await shot(teacher, 'teacher-poll-list-answer-stays-on-name-after-reload');
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
});
