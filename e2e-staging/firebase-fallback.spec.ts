import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Staging preview check (7 Dec 2026): with gstatic.com (Firebase's CDN) unreachable, the real built pages on the
// staging preview still get Firebase from our own copy, do not crash, and a Multiplayer page does not show the
// "Staging Firebase configuration was not generated" error. No sign-in, no data written.
//   FTT_FALLBACK_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_FALLBACK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_FALLBACK_PREVIEW must be a fun-torah-tools-staging address.');
test.skip(!SITE, 'Needs FTT_FALLBACK_PREVIEW.');
const SHOTS = process.env.FTT_FALLBACK_SHOTS || path.join('staging-results', 'firebase-fallback-shots');
fs.mkdirSync(SHOTS, { recursive: true });

async function blockGstatic(page: Page) {
  await page.route(/https:\/\/www\.gstatic\.com\/firebasejs\/.*/, route => route.abort());
}
const PAGES = [
  { name: 'multiplayer', url: '/multiplayer/index.html', parts: ['auth', 'database', 'functions'] },
  { name: 'shorashim', url: '/shorashim/index.html', parts: ['auth', 'database'] },
  { name: 'game-show-player', url: '/game-show/player.html', parts: ['auth', 'database'] },
  { name: 'class-gallery', url: '/class-gallery/index.html', parts: ['auth', 'database'] },
  { name: 'my-files', url: '/class-pointer-prototype/my-files.html', parts: ['auth', 'database'] },
];
for (const p of PAGES) {
  test(`${p.name}: gstatic blocked, our own copy of Firebase takes over`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e.message)));
    await blockGstatic(page);
    await page.goto(SITE + p.url, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    for (const part of p.parts) expect(await page.evaluate(x => !!(window as any).firebase && !!(window as any).firebase[x], part), `firebase.${part}`).toBe(true);
    expect(errors.filter(e => /Cannot access 'db'|Staging Firebase configuration|firebase is not defined/.test(e))).toEqual([]);
    expect(await page.locator('#b3-firebase-recover').count()).toBe(0);
    await page.screenshot({ path: path.join(SHOTS, `${p.name}-gstatic-blocked-page-loads.png`) });
  });
}
