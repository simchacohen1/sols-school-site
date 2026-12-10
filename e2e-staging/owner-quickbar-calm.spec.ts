import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The floating teacher quick bar (class dropdown, lock, footprints, pointer) must never redraw itself nonstop,
// and no page may reload or redirect in a loop (owner view, owner Teacher view, regular teacher).
// Teacher Home has no floating quick bar any more (it has its own top bar); the check there is that its class switcher and
// sidebar never redraw nonstop and the page never navigates in a loop.
//   FTT_QB_PREVIEW = staging preview address; FTT_QB_CLASS = temp class the owner teaches
const SITE = String(process.env.FTT_QB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_QB_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_QB_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_QB_SHOTS || path.join('staging-results', 'owner-quickbar-calm');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !owner || !teacher, 'NOT VERIFIED: set FTT_QB_PREVIEW, FTT_QB_CLASS and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

// Navigations and DOM churn (by element) after the page settles.
async function watch(page: Page, url: string) {
  let navs = 0; const log: string[] = [];
  const onNav = (f: any) => { if (f === page.mainFrame()) { navs++; log.push(f.url().replace(SITE, '')); } };
  page.on('framenavigated', onNav);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(9000);
  const churn = await page.evaluate(() => new Promise<Record<string, number>>(resolve => {
    const by: Record<string, number> = {};
    const mo = new MutationObserver(list => list.forEach(m => {
      const t = m.target as HTMLElement;
      // count only the teacher quick bar and class pickers
      const bar = t.closest?.('[id^="fttTeacher"], .ftt-quick, select');
      if (!bar) return;
      const key = (bar.id ? '#' + bar.id : bar.tagName + '.' + String((bar as HTMLElement).className || '').split(' ')[0]) + ':' + m.type;
      by[key] = (by[key] || 0) + 1;
    }));
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    setTimeout(() => { mo.disconnect(); resolve(by); }, 5000);
  }));
  page.off('framenavigated', onNav);
  return { navs, log, churn, total: Object.values(churn).reduce((a, b) => a + b, 0) };
}
const calm = (r: { navs: number; log: string[]; churn: Record<string, number>; total: number }, what: string) => {
  console.log('WATCH', what, 'navs', r.navs, r.log.join(' > '), 'quick-bar changes in 5s:', r.total, JSON.stringify(r.churn));
  expect(r.navs, what + ' navigated ' + r.log.join(' > ')).toBeLessThanOrEqual(3);
  expect(r.total, what + ' quick bar/pickers redrawn ' + JSON.stringify(r.churn)).toBeLessThan(15);
};

test('owner view: home page and quick bar stay still', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, owner!, SITE);
    for (const u of ['/index.html', '/']) {
      const r = await watch(page, SITE + u);
      await page.screenshot({ path: path.join(SHOTS, '1-owner-view-' + (u === '/' ? 'root' : 'index') + '.png') });
      calm(r, 'owner ' + u);
    }
    // The owner's Teacher Home (sidebar, under More) includes Sync to Nigri.
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-admin]', { timeout: 45000 });
    // The class part of the sidebar (and its More list) exists only when the owner teaches a class; the CI owner may have none.
    if (await page.locator('#homeClassPick option').count() === 0) return;
    await expect(page.locator('#thMoreBtn')).toBeVisible({ timeout: 30000 });
    await page.locator('#thMoreBtn').click();
    await expect(page.locator('#thSide a[data-side="nigri-sync"][href*="sync-to-nigri/"]')).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: path.join(SHOTS, '1b-owner-teacher-home-has-sync-to-nigri.png') });
  } finally { await ctx.close(); }
});

test('owner Teacher view: Teacher Home and quick bar stay still', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, owner!, SITE);
    await page.evaluate(() => { try { localStorage.setItem('b3OwnerViewMode', 'teacher'); } catch { /* none */ } });
    for (const u of ['/teacher-home.html', '/index.html']) {
      const r = await watch(page, SITE + u);
      await page.screenshot({ path: path.join(SHOTS, '2-owner-teacher-view-' + u.replace(/[^a-z]/g, '') + '.png') });
      calm(r, 'owner teacher view ' + u);
    }
    await page.evaluate(() => { try { localStorage.removeItem('b3OwnerViewMode'); } catch { /* none */ } });
  } finally { await ctx.close(); }
});

test('regular teacher: Teacher Home and quick bar stay still', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, teacher!, SITE);
    const r = await watch(page, SITE + '/teacher-home.html');
    await page.screenshot({ path: path.join(SHOTS, '3-teacher-home.png') });
    calm(r, 'teacher /teacher-home.html');
    // A teacher with several classes picks one once ("Which class?") before the sidebar is shown.
    const sel = page.getByLabel('Choose a class');
    if (await sel.isVisible().catch(() => false)) { await sel.selectOption(CLASS); await page.getByRole('button', { name: 'Open this class' }).click(); }
    // Other teachers never get the owner's Sync to Nigri card here.
    await expect(page.locator('#thMoreBtn')).toBeVisible({ timeout: 30000 });
    await page.locator('#thMoreBtn').click();
    await expect(page.locator('#thSide [data-side="vocab-progress"]')).toBeVisible();   // More is open, so the owner-only item really is missing
    await expect(page.locator('#thSide [data-side="nigri-sync"]')).toHaveCount(0);
  } finally { await ctx.close(); }
});
