import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, signInStudent } from './staging-common';

// sols.tools opens Teacher Home for a signed-in teacher, principal or the owner; a boy keeps his home page.
// Staging preview and fictional accounts only; nothing is written.
const SITE = String(process.env.FTT_LANDING_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LANDING_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LANDING_SHOTS || path.join('staging-results', 'landing-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
test.skip(!SITE || !credentials, 'Needs a staging preview address and the fictional staging credentials.');
test.setTimeout(180000);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
// A teacher who has not picked a class yet is asked once, on Teacher Home, exactly as before.
async function pickClassIfAsked(page: Page) {
  const go = page.getByRole('button', { name: 'Open this class' });
  if (!(await go.isVisible())) return;
  await page.getByLabel('Choose a class').selectOption('TEST-ALEF');
  await go.click();
  await expect(go).toBeHidden({ timeout: 30000 });
}
const open = async (browser: Browser) => (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();

for (const role of ['teacher', 'principal', 'owner']) {
  test(`${role}: the home page goes straight to Teacher Home, and the link still shows the boys' page`, async ({ browser }) => {
    const account = credentials!.adultAccounts.find(a => a.role === role);
    expect(account, 'staging account for ' + role).toBeTruthy();
    const page = await open(browser);
    try {
      await signInAdult(page, account!, SITE);
      await page.waitForTimeout(2000);
      let homeOpened = 0;
      page.on('framenavigated', f => { if (f === page.mainFrame() && /^\/(index(\.html)?)?$/.test(new URL(f.url()).pathname)) homeOpened += 1; });
      for (const address of ['/', '/index.html']) {
        homeOpened = 0;
        await page.goto(SITE + address, { waitUntil: 'commit' });
        await page.waitForURL(/teacher-home/, { timeout: 45000 });
        await expect(page.locator('#thShell')).toBeVisible({ timeout: 45000 });
        await page.waitForTimeout(4000);
        await pickClassIfAsked(page);
        expect(page.url(), 'it stays on Teacher Home').toMatch(/teacher-home/);
        expect(homeOpened, 'no bouncing between the two pages').toBeLessThanOrEqual(2);
      }
      const link = page.locator(role === 'principal' ? '#phBoysHome' : '#thBoysHome');
      await expect(link).toBeVisible();
      await expect(link).toHaveText('See the boys’ home page');
      // The staging owner has no class of his own here; owner-home-sidebar.spec.ts covers his full page.
      if (role === 'teacher') await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
      const fit = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, ih: innerHeight }));
      if (role !== 'principal') expect(fit.h, 'no page scrolling').toBeLessThanOrEqual(fit.ih + 1);
      await shot(page, role + '-1-opening-the-site-shows-teacher-home');
      await link.click();
      await page.waitForURL(/boys=1/);
      await expect(page.locator('#gamesArea')).toBeVisible({ timeout: 45000 });
      await page.waitForTimeout(4000);
      expect(page.url(), 'the boys\' page stays open').toMatch(/boys=1/);
      expect(await page.locator('body').innerText()).not.toMatch(/locks do not apply/i);
      await shot(page, role + '-2-boys-home-page-from-the-link');
      await page.locator('#teacherHomeLink').click();
      await page.waitForURL(/teacher-home/, { timeout: 45000 });
      await expect(page.locator('#thShell')).toBeVisible({ timeout: 45000 });
    } finally { await page.context().close(); }
  });
}

test('a boy signs in and stays on his own home page', async ({ browser }) => {
  const page = await open(browser);
  try {
    await signInStudent(page, credentials!.studentAccounts[0], SITE);
    await page.waitForTimeout(3000);
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(5000);
    expect(new URL(page.url()).pathname).toMatch(/^\/(index(\.html)?)?$/);
    await expect(page.locator('#teacherSignInCard')).toBeHidden();
    await shot(page, 'boy-stays-on-his-home-page');
  } finally { await page.context().close(); }
});

test('signed out: the sign-in page is unchanged', async ({ browser }) => {
  const page = await open(browser);
  try {
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('#teacherGoogleSignInBtn')).toBeVisible();
    await shot(page, 'signed-out-sign-in-page');
  } finally { await page.context().close(); }
});
