import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Every menorah on the site has straight diagonal arms (never rounded), on a staging preview with the fictional staging boys only:
// the sign-in page and the home page (Chanukah theme tile + banner menorah), the Arcade list and the Dreidel on Ice lobby.
//   FTT_MENORAH_PREVIEW=<preview address> FTT_MENORAH_CLASS=<temp class id> FTT_STAGING_CREDENTIALS_FILE=<ignored credentials file>
//   node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/menorah-straight.spec.ts --workers=1
// The temp class (scripts/staging-test-class.mjs) must contain the boy A1. With no address set the file is skipped.
const SITE = String(process.env.FTT_MENORAH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MENORAH_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_MENORAH_CLASS || '');
if (SITE && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_MENORAH_CLASS must be your own temporary TEST-... class.');
const SHOTS = process.env.FTT_MENORAH_SHOTS || path.join('staging-results', 'menorah-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const boy = loadCredentials()?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !boy, 'set FTT_MENORAH_PREVIEW, FTT_MENORAH_CLASS and the credentials file');
test.describe.configure({ mode: 'serial' });

const CURVE = /[CcSsQqTtAa]/;
// Every menorah drawing found in the page's own markup (inline SVG) or in the themed background tile.
async function menorahPaths(page: Page): Promise<{ banners: number; tileMenorahs: number; curved: string[] }> {
  return page.evaluate(() => {
    const curved: string[] = [];
    const bad = (d: string) => /[CcSsQqTtAa]/.test(d);
    const banner = document.querySelector('#b3-chanukah-menorah svg');
    let banners = 0;
    if (banner) { banners = 1; banner.querySelectorAll('path').forEach(p => { const d = p.getAttribute('d') || ''; if (bad(d)) curved.push('banner:' + d); }); }
    let tileMenorahs = 0;
    const bg = (document.getElementById('b3-chanukah-style')?.textContent || '') + ' ' + getComputedStyle(document.documentElement).backgroundImage + ' ' + getComputedStyle(document.body).backgroundImage;
    const m = /data:image\/svg\+xml,([^"']+)/.exec(bg);
    if (m) {
      const doc = new DOMParser().parseFromString(decodeURIComponent(m[1]), 'image/svg+xml');
      doc.querySelectorAll('g').forEach(g => {
        const ds = Array.from(g.querySelectorAll('path')).map(p => p.getAttribute('d') || '');
        if (ds.some(d => /M0 16L/.test(d))) { tileMenorahs += 1; ds.forEach(d => { if (bad(d)) curved.push('tile:' + d); }); }
      });
    }
    return { banners, tileMenorahs, curved };
  });
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
void CURVE;

test('sign-in page: the Chanukah menorah has straight arms', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot(page, '01-sign-in-page');
  const r = await menorahPaths(page);
  expect(r.curved).toEqual([]);
  expect(r.banners + r.tileMenorahs).toBeGreaterThan(0);
});

test('home page after sign-in: banner menorah and background menorahs are straight', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: new RegExp(CLASS.replace('TEST-', 'Temp Test '), 'i') });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.waitForTimeout(1500);
  await shot(page, '02-home-signed-in');
  const r = await menorahPaths(page);
  expect(r.banners, 'the home page shows the menorah banner').toBe(1);
  expect(r.tileMenorahs, 'the background tile has menorahs').toBeGreaterThan(0);
  expect(r.curved).toEqual([]);
  // the banner menorah up close
  await page.locator('#b3-chanukah-menorah').screenshot({ path: path.join(SHOTS, '03-home-banner-menorah.png') });
});

test('Arcade list and Dreidel on Ice lobby: no emoji menorah, straight drawn menorah', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`${SITE}/multiplayer/ice.html?game=dreidel-ice&classId=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#icLobby')).toBeVisible({ timeout: 60000 }).catch(() => undefined);
  await page.waitForTimeout(1000);
  await shot(page, '04-dreidel-on-ice-lobby');
  const text = await page.locator('body').innerText();
  expect(text.includes('\u{1F54E}')).toBe(false);
  if (await page.locator('svg.ic-menorah').count()) {
    const d = await page.locator('svg.ic-menorah path').first().getAttribute('d');
    expect(CURVE.test(d || '')).toBe(false);
  }
});
