import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult } from './staging-common';

// A boy whose connection to the database is bad while his tool page loads must still get the teacher's LOCK (and OPEN) once the
// connection works, with no reload. Step 1 of the 12-boy stability fixes.
//   FTT_LOCKRETRY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>
// Fictional accounts, the session's OWN temporary class (created and deleted here).
const SITE = String(process.env.FTT_LOCKRETRY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOCKRETRY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LOCKRETRY_SHOTS || path.join('staging-results', 'lock-check-retry-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
test.skip(!SITE || !boy || !teacherAccount?.uid, 'NOT VERIFIED: set FTT_LOCKRETRY_PREVIEW and the fictional staging credentials');
test.setTimeout(6 * 60 * 1000);

let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.beforeAll(() => { CLASS = helper('create', '--name', 'lock-check-retry', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!); });
test.afterAll(() => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }).catch(() => undefined); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, w = 1200, h = 800) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return { page, ctx };
}

test('a boy whose database connection is bad while the page loads still gets LOCK and OPEN with no reload', async ({ browser }) => {
  const { page: teacher } = await newPage(browser, 1100, 900);
  const { page: boyPage, ctx: boyCtx } = await newPage(browser);
  try {
    // Sign in normally first, so the page that is tested starts with a saved sign-in, like a boy moving between tools.
    await boyPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(boyPage.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await boyPage.locator('#studentNameInput').fill(boy!.name);
    await boyPage.locator('#classPinInput').fill(boy!.passcode);
    await boyPage.locator('#studentSignInBtn').click();
    const pick = boyPage.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
    await pick.or(boyPage.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(boyPage.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    // From now on the database is unreachable for 15 s (sockets closed, long-poll refused).
    let gateOpen = false;
    await boyCtx.routeWebSocket(/firebaseio\.com|firebasedatabase\.app/, ws => { if (gateOpen) ws.connectToServer(); else ws.close(); });
    await boyCtx.route(/firebaseio\.com|firebasedatabase\.app/, r => (gateOpen ? r.continue() : r.abort()));
    await boyPage.goto(SITE + '/daily-checklist/index.html', { waitUntil: 'domcontentloaded' });
    await shot(boyPage, 'boy-tool-page-loaded-while-database-unreachable');

    await signInAdult(teacher, teacherAccount!, SITE);
    await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const openBtn = teacher.locator('[data-cp-big="open"]'), lockBtn = teacher.locator('[data-cp-big="locked"]');
    await expect(openBtn).toBeVisible({ timeout: 60000 });
    await lockBtn.click();
    await expect(teacher.locator('.cp-status')).toContainText('is LOCKED', { timeout: 30000 });
    await shot(teacher, 'teacher-locked-while-boy-cannot-reach-database');

    await boyPage.waitForTimeout(8000);
    await shot(boyPage, 'boy-still-cut-off-notice-may-show');
    gateOpen = true;   // the connection is back; the boy's page is never reloaded
    const back = Date.now();
    await expect(boyPage.locator('#b3StudentLockCover')).toBeVisible({ timeout: 60000 });
    console.log('LOCK reached the boy ' + (Date.now() - back) + ' ms after his connection returned');
    await shot(boyPage, 'boy-locked-without-reload');
    await expect(boyPage.locator('#b3LockCheckNotice')).toBeHidden();

    await openBtn.click();
    await expect(teacher.locator('#cpMsg')).not.toHaveText('Saving…', { timeout: 60000 });
    await expect(boyPage.locator('#b3StudentLockCover')).toBeHidden({ timeout: 60000 });
    await shot(boyPage, 'boy-let-back-in-without-reload');
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
