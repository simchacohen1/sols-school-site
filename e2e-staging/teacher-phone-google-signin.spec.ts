import { test, expect, devices, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Teacher Google sign-in on phones (2026-12-13).
// A teacher on an iPhone (Chrome) tapped Sign in with Google: the Google pop-up
// opened as a new tab, its hand-back page was blocked ("Pop-ups blocked on
// auth.sols.tools") and sols.tools stayed blank. Phones now sign in by
// redirect in the same tab, and a failed return says why on the sign-in card.
//
// Checks, at iPhone size (iPhone Chrome and iPhone Safari user agents):
//  1. Home page Teacher Sign In: tapping Sign in with Google opens NO pop-up;
//     the same tab goes to Google's sign-in page.
//  2. Teacher Home sign-in button: the same.
//  3. Coming back without a finished Google login: the card shows a plain
//     message and the button again, never a blank page.
//  4. A computer still gets the Google pop-up (unchanged).
// A real Google account cannot be signed in by a robot, so the full round trip
// with a real teacher account is NOT covered here (unit tests cover it with a
// fake Firebase: tests/teacher-phone-redirect-signin.test.cjs).
//
//   FTT_PHONESIGNIN_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app

const SITE = String(process.env.FTT_PHONESIGNIN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PHONESIGNIN_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PHONESIGNIN_SHOTS || path.join('staging-results', 'phone-signin-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE, 'Needs FTT_PHONESIGNIN_PREVIEW.');

const IPHONE_CHROME_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const phones: { name: string; userAgent?: string }[] = [
  { name: 'iphone-chrome', userAgent: IPHONE_CHROME_UA },
  { name: 'iphone-safari' },
];
const GOOGLE_PAGE = /^https:\/\/(accounts\.google\.com|[a-z0-9-]+\.firebaseapp\.com\/__\/auth\/handler)/;

const shot = async (page: Page, name: string, project: string) => {
  await page.screenshot({ path: path.join(SHOTS, `${project}-${name}.png`) });
};

async function phoneContext(browser: import('@playwright/test').Browser, browserName: string, userAgent?: string): Promise<BrowserContext> {
  const iphone = devices['iPhone 13'];
  // Firefox has no mobile mode; WebKit and Chromium do.
  const { isMobile, hasTouch, defaultBrowserType, ...rest } = iphone;
  return browser.newContext({ ...rest, ...(browserName === 'firefox' ? {} : { isMobile, hasTouch }), userAgent: userAgent || iphone.userAgent });
}

for (const phone of phones) {
  test(`${phone.name}: home page Teacher Sign In goes to Google in the same tab (no pop-up)`, async ({ browser, browserName }, info) => {
    const context = await phoneContext(browser, browserName, phone.userAgent);
    const page = await context.newPage();
    const popups: string[] = [];
    context.on('page', p => { if (p !== page) popups.push(p.url() || 'about:blank'); });
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const button = page.locator('#teacherGoogleSignInBtn');
    await expect(button).toBeVisible({ timeout: 20000 });
    await page.locator('#teacherSignInCard').scrollIntoViewIfNeeded();
    await page.locator('#teacherSignInCard').screenshot({ path: path.join(SHOTS, `${info.project.name}-${phone.name}-01-home-teacher-sign-in-card.png`) });
    await button.click();
    await page.waitForURL(GOOGLE_PAGE, { timeout: 30000, waitUntil: 'commit' });
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page.waitForTimeout(1500);
    await shot(page, '02-same-tab-went-to-google', `${info.project.name}-${phone.name}`);
    expect(popups, 'no pop-up window or tab was opened').toEqual([]);
    expect(page.url()).toMatch(GOOGLE_PAGE);
    await context.close();
  });

  test(`${phone.name}: Teacher Home sign-in button goes to Google in the same tab`, async ({ browser, browserName }, info) => {
    const context = await phoneContext(browser, browserName, phone.userAgent);
    const page = await context.newPage();
    const popups: string[] = [];
    context.on('page', p => { if (p !== page) popups.push(p.url() || 'about:blank'); });
    await page.goto(SITE + '/teacher-home.html?signin=1', { waitUntil: 'domcontentloaded' });
    const button = page.locator('#login');
    await expect(button).toBeVisible({ timeout: 25000 });
    await shot(page, '03-teacher-home-sign-in', `${info.project.name}-${phone.name}`);
    await button.click();
    await page.waitForURL(GOOGLE_PAGE, { timeout: 30000, waitUntil: 'commit' });
    expect(popups).toEqual([]);
    await context.close();
  });

  test(`${phone.name}: a return from Google without a login shows a message, not a blank page`, async ({ browser, browserName }, info) => {
    const context = await phoneContext(browser, browserName, phone.userAgent);
    const page = await context.newPage();
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#teacherGoogleSignInBtn')).toBeVisible({ timeout: 20000 });
    // The state the page is in when Google sends the tab back without a finished login
    // (the teacher pressed Back on Google's page, or the login was lost on the way).
    await page.evaluate(() => { sessionStorage.setItem('b3GoogleRedirectSignIn', String(Date.now())); sessionStorage.setItem('b3TeacherCardSignIn', '1'); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const msg = page.locator('#teacherSignInMsg');
    await expect(msg).toContainText(/Google sign-in did not finish/, { timeout: 30000 });
    await expect(page.locator('#teacherGoogleSignInBtn')).toBeVisible();
    await expect(page.locator('#teacherGoogleSignInBtn')).toBeEnabled();
    await page.locator('#teacherSignInCard').scrollIntoViewIfNeeded();
    await page.locator('#teacherSignInCard').screenshot({ path: path.join(SHOTS, `${info.project.name}-${phone.name}-04-failed-return-shows-message.png`) });
    expect(await page.evaluate(() => sessionStorage.getItem('b3GoogleRedirectSignIn'))).toBeNull();
    await context.close();
  });
}

test('computer: Sign in with Google still opens the Google pop-up', async ({ browser }, info) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  const button = page.locator('#teacherGoogleSignInBtn');
  await expect(button).toBeVisible({ timeout: 20000 });
  const [popup] = await Promise.all([context.waitForEvent('page', { timeout: 20000 }), button.click()]);
  await popup.waitForLoadState('domcontentloaded').catch(() => {});
  await popup.waitForURL(GOOGLE_PAGE, { timeout: 30000 }).catch(() => {});
  expect(popup.url()).toMatch(GOOGLE_PAGE);
  expect(page.url().startsWith(SITE)).toBe(true);
  await shot(page, '05-computer-keeps-popup', info.project.name);
  await context.close();
});
