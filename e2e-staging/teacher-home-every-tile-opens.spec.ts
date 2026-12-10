import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Every tile and sidebar link on Teacher Home opens a real page for the current class, and the Davening Player tile
// opens the Davening page (ET or WT by the class). Fictional staging accounts and the session's own temporary class.
//   FTT_THOME_PREVIEW, FTT_THOME_CLASS, FTT_THOME_SHOTS, FTT_STAGING_CREDENTIALS_FILE.
// ci:owner-teaches
const SITE = String(process.env.FTT_THOME_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_THOME_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_THOME_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_THOME_SHOTS || path.join('staging-results', 'teacher-home-tiles');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const account = ownerAccount || teacherAccount;
test.skip(!SITE || !CLASS || !account, 'NOT VERIFIED: set FTT_THOME_PREVIEW, FTT_THOME_CLASS and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

const openHome = async (page: Page) => {
  await signInAdult(page, account!, SITE);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  const sel = page.getByLabel('Choose a class');
  const ready = page.locator('.th-sec').first();
  await sel.or(ready).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) {
    await sel.selectOption(CLASS);
    await page.getByRole('button', { name: 'Open this class' }).click();
  }
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
};

test('every tile and sidebar link opens a real page, and Davening Player opens the Davening page', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page);
    const links = await page.$$eval('.th-sec a[data-tool], .th-side a[data-side]', els => els.map(e => ({ id: (e as HTMLElement).dataset.tool || (e as HTMLElement).dataset.side || '', href: (e as HTMLAnchorElement).href })));
    expect(links.length).toBeGreaterThan(3);
    for (const l of links) {
      const res = await page.request.get(l.href);
      expect(res.status(), l.id + ' -> ' + l.href).toBe(200);
      const body = await res.text();
      expect(/http-equiv="refresh"/i.test(body.slice(0, 3000)), l.id + ' must not just redirect away').toBeFalsy();
    }
    const davening = page.locator('.th-sec a[data-tool="davening"]');
    test.skip(await davening.count() === 0, 'NOT VERIFIED: this class has no Davening tile');
    expect(await davening.getAttribute('href')).toMatch(/^davening_student_app_(et|wt)\/index\.html\?class=/);
    await davening.click();
    await page.waitForURL(/davening_student_app_(et|wt)\//, { timeout: 30000 });
    await expect(page.locator('body')).toContainText(/Davening (ET|WT)/, { timeout: 30000 });
    // The teacher must get the page itself, not the "Please sign in again" / "not enabled" gate.
    await page.waitForTimeout(6000);
    const gate = await page.locator('#b3-gate-overlay').count() ? await page.locator('#b3-gate-overlay').innerText() : '';
    expect(gate, 'no gate over the Davening page').toBe('');
    await page.screenshot({ path: path.join(SHOTS, '01-davening-player-opened.png') });
  } finally { await ctx.close(); }
});
