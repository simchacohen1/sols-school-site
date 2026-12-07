import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// The "A new version of this page is ready" bar (fresh-page.js) on a staging preview of the branch. No sign-in, no class, no
// student data: it only loads the public davening page.
//   FTT_UPDATEBAR_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_UPDATEBAR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_UPDATEBAR_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_UPDATEBAR_SHOTS || path.join('staging-results', 'update-bar-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE, 'Needs FTT_UPDATEBAR_PREVIEW.');
const PAGES = ['/davening_student_app_et/index.html', '/davening_student_app_wt/index.html', '/chayus-meter/index.html'];
const SIZES = [{ width: 1366, height: 768 }, { width: 1024, height: 640 }];

async function open(page: Page, p: string) { await page.goto(SITE + p, { waitUntil: 'load' }); }

for (const p of PAGES) {
  test(`${p}: with Report a bug and the other added scripts loaded, no update bar and no reload loop`, async ({ page }) => {
    let reloads = 0;
    page.on('framenavigated', f => { if (f === page.mainFrame()) reloads += 1; });
    await open(page, p);
    await expect.poll(() => page.evaluate(() => !!document.querySelector('script[src*="report-bug.js"]')), { timeout: 15000 }).toBe(true);
    await page.waitForTimeout(8000); // the page checks for a new version about 1.5 s after loading
    expect(await page.locator('#freshPageBanner').count()).toBe(0);
    expect(await page.evaluate(() => sessionStorage.getItem('freshPageReloadedFor'))).toBeNull();
    expect(reloads).toBe(1);
    await page.screenshot({ path: path.join(SHOTS, `no-bar-${p.split('/')[1]}.png`) });
  });
}

for (const size of SIZES) {
  test(`a really new version still shows the bar once, and Report a bug stays clear of it (${size.width}x${size.height})`, async ({ page }) => {
    await page.setViewportSize(size);
    const p = PAGES[0];
    // Pretend the server now publishes a newer fresh-page.js version.
    await page.route(/\?fresh=\d+/, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('fresh-page.js?v=20261207-fresh2', 'fresh-page.js?v=99999999-newer');
      await route.fulfill({ response, body });
    });
    await open(page, p);
    const bar = page.locator('#freshPageBanner');
    await expect(bar).toBeVisible({ timeout: 30000 }); // reloads once, then shows the bar instead of looping
    await page.waitForTimeout(1500);
    await expect(page.locator('#freshPageBanner')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.querySelector('script[src*="report-bug.js"]')), { timeout: 15000 }).toBe(true);
    await page.waitForTimeout(1500); // let the button find its spot
    const rects = await page.evaluate(() => {
      const r = (el: Element | null) => { if (!el) return null; const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return s.display === 'none' || s.visibility === 'hidden' ? null : { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      return { bar: r(document.getElementById('freshPageBanner')), bug: r(document.getElementById('b3-report-bug-root')) };
    });
    expect(rects.bar).not.toBeNull();
    if (rects.bug) {
      const a = rects.bar!, b = rects.bug;
      expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b, `bar ${JSON.stringify(a)} overlaps Report a bug ${JSON.stringify(b)}`).toBe(false);
    }
    await page.screenshot({ path: path.join(SHOTS, `bar-and-report-bug-${size.width}x${size.height}.png`) });
  });
}
