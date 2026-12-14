import { test, expect, type Page } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

// Firebase's scripts must never leave a page dead when gstatic.com cannot be reached (7 Dec 2026: Multiplayer, Shorashim,
// Game Show, Class Gallery and My Files got stuck for boys). Real Chromium, the real pages served from this checkout,
// gstatic.com and every other outside address blocked (so no live Firebase is ever touched):
//   1. every page ends with Firebase's parts present (our own copy took over), with no crash and no staging-config error;
//   2. when even our own copy is blocked, the page reloads by itself twice and then shows a "Try again" bar in its own row.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');

const ROOT = path.resolve(__dirname, '..');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
let server: http.Server; let BASE = '';
test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  BASE = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});
test.afterAll(async () => { if (server) await new Promise(resolve => server.close(resolve)); });

async function blockOutside(page: Page, alsoOurCopy = false) {
  await page.route(url => !url.hostname.match(/^(127\.0\.0\.1|localhost)$/), route => route.abort());
  if (alsoOurCopy) await page.route('**/vendor/firebase/**', route => route.abort());
}

const PAGES: { name: string; url: string; parts: string[] }[] = [
  { name: 'Multiplayer', url: '/multiplayer/index.html', parts: ['auth', 'database', 'functions'] },
  // boys' Shorashim page since 2026-12-14 (the old page is for teachers and sends anyone else here)
  { name: 'Shorashim', url: '/shorashim/revamp/index.html', parts: ['auth', 'database'] },
  { name: 'Game Show (player)', url: '/game-show/player.html', parts: ['auth', 'database'] },
  { name: 'Class Gallery', url: '/class-gallery/index.html', parts: ['auth', 'database', 'storage'] },
  { name: 'My Files (Class Pointer)', url: '/class-pointer-prototype/my-files.html', parts: ['auth', 'database', 'storage'] },
];

for (const p of PAGES) {
  test(`${p.name}: with gstatic.com blocked, our own copy of Firebase takes over (no dead page)`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e.message)));
    await blockOutside(page);
    await page.goto(BASE + p.url, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    for (const part of p.parts) {
      expect(await page.evaluate((part) => !!(window as any).firebase && !!(window as any).firebase[part], part), `${p.name}: firebase.${part} is there`).toBe(true);
    }
    expect(errors.filter(e => /Cannot access 'db'|Staging Firebase configuration|firebase is not defined/.test(e)), 'no crash from missing Firebase').toEqual([]);
    expect(await page.locator('#b3-firebase-recover').count(), 'no recovery bar was needed').toBe(0);
  });
}

test('Multiplayer on live carries no staging-only bootstrap, so no "Staging Firebase configuration was not generated" error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  await blockOutside(page);
  await page.goto(BASE + '/multiplayer/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  expect(errors.filter(e => /Staging/.test(e))).toEqual([]);
  expect(await page.evaluate(() => (window as any).__B3_STAGING_BLOCKED__ === true)).toBe(false);
});

test('when even our own copy cannot load, the page tries again by itself twice, then shows a Try again bar in its own row', async ({ page }) => {
  test.setTimeout(60000);
  await blockOutside(page, true);
  await page.goto(BASE + '/multiplayer/index.html', { waitUntil: 'load' });
  const bar = page.locator('#b3-firebase-recover');
  await expect(bar).toContainText('Try again', { timeout: 40000 });
  await expect(bar.getByRole('button', { name: 'Try again' })).toBeVisible();
  // It is the first thing in the page's own flow, so it covers nothing.
  const pos = await bar.evaluate(el => ({ position: getComputedStyle(el).position, first: el.parentElement?.firstElementChild === el }));
  expect(pos).toEqual({ position: 'static', first: true });
  const tries = await page.evaluate(() => JSON.parse(sessionStorage.getItem('b3FirebaseRecoverTries') || '{}').n);
  expect(tries).toBe(2);
});
