import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Teacher Tools (admin.html): the menu is a narrow sidebar and the chosen section gets the wide area.
// Regression: the teacher quick-controls strip is inserted as the first child of <body>; when <body> was the grid it took the
// narrow menu column and squeezed the Students panel into a ~150px strip.
// Run with FTT_LAYOUT_PREVIEW=<your staging preview address> and the fictional credentials. Uses no class data.
const SITE = String(process.env.FTT_LAYOUT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LAYOUT_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LAYOUT_SHOTS || path.join('staging-results', 'teacher-tools-layout');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const accounts = (credentials?.adultAccounts || []).filter(a => a.role === 'teacher' || a.role === 'admin' || a.role === 'owner').slice(0, 2);
const SIZES = [{ name: 'laptop', width: 1366, height: 768 }, { name: 'small-laptop', width: 1100, height: 700 }, { name: 'chromebook', width: 1280, height: 720 }];

test.skip(!SITE || !accounts.length, 'NOT VERIFIED: set FTT_LAYOUT_PREVIEW and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

async function measure(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => { const r = el?.getBoundingClientRect(); return r ? { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right } : null; };
    const frame = document.getElementById('adminFrame') as HTMLIFrameElement | null;
    const d = frame?.contentDocument;
    const visibleSection = d ? [...d.querySelectorAll('.admin-dashboard-section')].find(s => (s as HTMLElement).style.display === 'block') : null;
    const sel = d?.getElementById('manageClassSelect');
    const sectionBox = box(visibleSection || null);
    const frameBox = box(frame);
    // Section rectangle is inside the iframe document; shift it by the iframe's own position.
    const shifted = sectionBox && frameBox ? { x: sectionBox.x + frameBox.x, w: sectionBox.w, r: sectionBox.r + frameBox.x } : null;
    return {
      vw: window.innerWidth,
      aside: box(document.querySelector('aside')),
      main: box(document.querySelector('main')),
      workspace: box(document.getElementById('workspace')),
      strip: box(document.getElementById('fttTeacherQuickStrip')),
      section: shifted,
      select: sel && visibleSection && (visibleSection as HTMLElement).contains(sel) ? box(sel) : null,
      selectParent: sel?.parentElement ? box(sel.parentElement) : null,
      sideScroll: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

for (const account of accounts) {
  for (const size of SIZES) {
    test(`${account.role}: every Teacher Tools section gets the wide area at ${size.name}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
      const page = await ctx.newPage();
      try {
        await signInAdult(page, account, SITE);
        await page.goto(SITE + '/admin.html', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('aside .nav-btn[data-tab="students"]')).toBeVisible({ timeout: 45000 });
        // Give the embedded admin page and the quick-controls strip time to settle.
        await page.waitForFunction(() => !!(document.getElementById('adminFrame') as HTMLIFrameElement)?.contentDocument?.getElementById('admin-section-students'), null, { timeout: 45000 });
        await page.waitForTimeout(2500);
        const tabs = await page.$$eval('aside .nav-btn[data-tab]', bs => bs.filter(b => (b as HTMLElement).offsetParent !== null).map(b => (b as HTMLElement).dataset.tab!));
        expect(tabs).toContain('students');
        for (const tab of tabs) {
          await page.locator(`aside .nav-btn[data-tab="${tab}"]`).click();
          await page.waitForTimeout(1500);
          const m = await measure(page);
          const what = `${tab} at ${size.name}`;
          // Menu is the narrow left sidebar, level with the content.
          expect(m.aside!.w, what + ': menu is a narrow sidebar').toBeLessThanOrEqual(260);
          expect(m.aside!.x, what + ': menu on the left').toBeLessThanOrEqual(1);
          expect(m.main!.x, what + ': content starts beside the menu').toBeGreaterThanOrEqual(m.aside!.r - 1);
          expect(m.main!.w, what + ': content gets the wide area').toBeGreaterThan(m.vw - 270);
          expect(Math.abs(m.main!.y - m.aside!.y) <= 1 || (m.strip && m.aside!.y >= m.strip.h - 1), what + ': menu and content share one row').toBeTruthy();
          if (m.strip) expect(m.strip.y + m.strip.h, what + ': quick-controls strip sits above the layout').toBeLessThanOrEqual(m.aside!.y + 1);
          expect(m.sideScroll, what + ': no sideways scroll').toBeLessThanOrEqual(1);
          if (tab === 'students') {
            expect(m.section, 'students section is visible').toBeTruthy();
            expect(m.section!.w, what + ': students panel is wide, not a strip').toBeGreaterThan(Math.min(700, m.vw - 330));
            if (m.select && m.selectParent) {
              expect(m.select.r, what + ': class dropdown stays inside its box').toBeLessThanOrEqual(m.selectParent.r + 1);
              expect(m.select.w, what + ': class dropdown is usable width').toBeGreaterThan(150);
            }
          }
          await page.screenshot({ path: path.join(SHOTS, `${account.role}-${size.name}-${tab}.png`) });
        }
      } finally { await ctx.close(); }
    });
  }
}
