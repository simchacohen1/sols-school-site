import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult } from './staging-common';

// Follow me (Locked) must survive a connection drop longer than the teacher's 90-second heartbeat, and the boy must be released
// once the teacher unlocks. Step 2 of the 12-boy stability fixes.
//   FTT_FOLLOWDROP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>
// Fictional accounts, the session's OWN temporary class (created and deleted here).
const SITE = String(process.env.FTT_FOLLOWDROP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_FOLLOWDROP_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_FOLLOWDROP_SHOTS || path.join('staging-results', 'follow-me-drop-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
test.skip(!SITE || !boy || !teacherAccount?.uid, 'NOT VERIFIED: set FTT_FOLLOWDROP_PREVIEW and the fictional staging credentials');
test.setTimeout(8 * 60 * 1000);

let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.beforeAll(() => { CLASS = helper('create', '--name', 'follow-me-drop', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!); });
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
const policy = (p: Page) => p.evaluate(() => !!(window as any).FTTFollowStudent?.activityPolicy?.('chazara')).catch(() => false);

test('a boy locked by Follow me stays locked through a 110-second drop and is released by Unlock', async ({ browser }) => {
  const { page: teacher } = await newPage(browser, 1100, 900);
  const { page: boyPage, ctx: boyCtx } = await newPage(browser);
  try {
    await boyPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(boyPage.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await boyPage.locator('#studentNameInput').fill(boy!.name);
    await boyPage.locator('#classPinInput').fill(boy!.passcode);
    await boyPage.locator('#studentSignInBtn').click();
    const pick = boyPage.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
    await pick.or(boyPage.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(boyPage.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await boyPage.goto(SITE + '/chazara/index.html', { waitUntil: 'domcontentloaded' });

    await signInAdult(teacher, teacherAccount!, SITE);
    await teacher.goto(`${SITE}/follow-teacher/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.locator('#app')).toBeVisible({ timeout: 60000 });
    await teacher.locator('#classSelect').selectOption(CLASS).catch(() => undefined);
    await teacher.locator('input[name="mode"][value="locked"]').check();
    await teacher.locator('#destination').selectOption('chazara');
    await teacher.locator('#apply').click();
    await expect.poll(() => policy(boyPage), { timeout: 60000, message: 'the boy is locked to Chazara' }).toBe(true);
    await shot(boyPage, 'boy-locked-to-chazara');
    await shot(teacher, 'teacher-follow-locked-sent');

    // 110 seconds with no internet: longer than the 90-second heartbeat. The teacher keeps heartbeating the whole time.
    await boyCtx.setOffline(true);
    await boyPage.waitForTimeout(110000);
    expect(await policy(boyPage), 'still locked at the end of the drop (the old code lifted it after 90 s)').toBe(true);
    await shot(boyPage, 'boy-still-locked-after-110s-offline');
    await boyCtx.setOffline(false);
    await boyPage.waitForTimeout(8000);
    expect(await policy(boyPage), 'still locked after the connection returned (the teacher is still following)').toBe(true);

    await teacher.locator('#unlock').click();
    await expect.poll(() => policy(boyPage), { timeout: 60000, message: 'Unlock releases him without a reload' }).toBe(false);
    await shot(boyPage, 'boy-released-after-unlock');
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
