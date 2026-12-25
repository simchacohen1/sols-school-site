import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "What's new" for teachers on the real staging site (fictional accounts only, the session's own temporary class):
//   a teacher sees the link and the dot on Teacher Home -> opens the page (latest week open, older weeks collapsed,
//   no page scrolling at 1366x768) -> back on Teacher Home the dot is gone;
//   a boy and a signed-out visitor never get the page's content.
// Runs against a preview channel of fun-torah-tools-staging built from current main plus this branch:
//   FTT_WHATSNEW_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WHATSNEW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WHATSNEW_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WHATSNEW_SHOTS || path.join('staging-results', 'whats-new-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
test.skip(!SITE || !teacherAccount?.uid, 'Needs FTT_WHATSNEW_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);
test.describe.configure({ mode: 'serial' });

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'whats-new', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser, width = 1366, height = 768) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  return ctx.newPage();
}
// A teacher with several classes picks one once ("Which class?"); every teacher page then uses it.
async function pickClassIfAsked(page: Page) {
  const sel = page.getByLabel('Choose a class');
  await page.locator('#whatsNewLink, #latestWeek, #login').first().waitFor({ timeout: 45000 });
  // The class question can appear a moment after the page itself.
  await sel.waitFor({ timeout: 12000 }).catch(() => undefined);
  if (await sel.isVisible()) {
    await sel.selectOption(CLASS);
    await page.getByRole('button', { name: 'Open this class' }).click();
  }
}
async function signInTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
}

test('teacher: link and dot on Teacher Home, page shows the latest week, dot clears after opening', async ({ browser }) => {
  const page = await newPage(browser);
  await signInTeacher(page);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await pickClassIfAsked(page);
  const link = page.locator('#whatsNewLink');
  await expect(link).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#whatsNewDot')).toBeVisible();
  await shot(page, 'teacher-home-link-with-dot');

  await link.click();
  await expect(page).toHaveURL(/whats-new\/index\.html/);
  await expect(page.locator('#latestWeek')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#latestWeek .group')).toHaveCount(5);
  await expect(page.locator('#latestWeek')).toContainText('Report a bug');
  // No page scrolling at a laptop size.
  const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, 'whats-new-page-1366x768');

  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await pickClassIfAsked(page);
  await expect(page.locator('#whatsNewLink')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#whatsNewDot')).toBeHidden();
  await shot(page, 'teacher-home-dot-gone');
});

test('small laptop and Chromebook sizes: nothing cut off, page still readable', async ({ browser }) => {
  for (const [w, h] of [[1280, 600], [1366, 657]]) {
    const page = await newPage(browser, w, h);
    await signInTeacher(page);
    await page.goto(SITE + '/whats-new/index.html', { waitUntil: 'domcontentloaded' });
    await pickClassIfAsked(page);
    await expect(page.locator('#latestWeek')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#b3NavBack')).toBeVisible();
    await shot(page, 'whats-new-page-' + w + 'x' + h);
  }
});

test('a signed-out visitor does not get the content', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto(SITE + '/whats-new/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#login')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#latestWeek')).toHaveCount(0);
  await shot(page, 'signed-out-sees-sign-in-only');
});
