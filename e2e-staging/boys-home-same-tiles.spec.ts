import { test, expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stageSource } from '../staging/prepare-site.cjs';
import { loadCredentials, signInAdult, signInStudent } from './staging-common';

// The boys' home page has the icons, names, order and groups of Teacher Home. The same fictional boy signs in with
// the home page of current main (before) and with this branch's (after): he must see exactly the same tools, so locks behave as
// before. "Before" is this same preview with main's own home page files put in its place. The shared staging site is not used: it
// can be older than main, and then a tool that main just added looks like a difference.
const SITE = String(process.env.FTT_BOYSHOME_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BOYSHOME_PREVIEW must be a fun-torah-tools-staging address.');
const mainFile = (file: string) => execFileSync('git', ['show', 'origin/main:' + file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
// Main's files go through the same staging build as the preview (staging/prepare-site.cjs): it points them at the staging project
// and refuses to finish if anything of the live project is left in them. Never serve main's raw files here.
async function mainsStagedFiles(page: Page) {
  const text = await (await page.request.get(SITE + '/staging/firebase-config.generated.js')).text();
  const cfg = JSON.parse(/Object\.freeze\((\{.*?\})\)/.exec(text)![1]);
  if (cfg.projectId !== 'fun-torah-tools-staging') throw new Error('The preview does not use the staging project.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mains-home-'));
  try {
    const files = ['index.html', 'shared/home-tool-registry.js'];
    fs.mkdirSync(path.join(dir, 'shared'));
    for (const f of [...files, 'firebase-config.js']) fs.writeFileSync(path.join(dir, f), mainFile(f));
    stageSource(dir, { B3_STAGING_FIREBASE_API_KEY: cfg.apiKey, B3_STAGING_FIREBASE_AUTH_DOMAIN: cfg.authDomain, B3_STAGING_FIREBASE_DATABASE_URL: cfg.databaseURL,
      B3_STAGING_FIREBASE_PROJECT_ID: cfg.projectId, B3_STAGING_FIREBASE_STORAGE_BUCKET: cfg.storageBucket, B3_STAGING_FIREBASE_MESSAGING_SENDER_ID: cfg.messagingSenderId, B3_STAGING_FIREBASE_APP_ID: cfg.appId });
    return Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')])) as Record<string, string>;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
async function useMainsHomePage(page: Page) {
  const staged = await mainsStagedFiles(page);
  const served = new Set<string>();
  const swap = (match: (path: string) => boolean, file: string, contentType: string) => {
    const body = staged[file];
    return page.route(u => u.origin === SITE && match(u.pathname), route => { served.add(file); return route.fulfill({ body, contentType }); });
  };
  await swap(p => p === '/' || p === '/index' || p === '/index.html', 'index.html', 'text/html; charset=utf-8');
  await swap(p => p === '/shared/home-tool-registry.js', 'shared/home-tool-registry.js', 'text/javascript; charset=utf-8');
  return served;
}
const SHOTS = process.env.FTT_BOYSHOME_SHOTS || path.join('staging-results', 'boys-home-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
test.skip(!SITE || !credentials, 'Needs a staging preview address and the fictional staging credentials.');
test.setTimeout(240000);
const shot = (page: Page, name: string, fullPage = false) => page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage });
const open = async (browser: Browser, width = 1366, height = 768) => (await browser.newContext({ viewport: { width, height } })).newPage();
const tiles = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#islandMap .game-card')).filter(c => c.offsetWidth > 0)
  .map(c => ({ key: c.dataset.tileKey || c.dataset.gameId || '', name: (c.querySelector('.card-title')?.textContent || '').trim(), closed: c.classList.contains('activity-closed'), art: !!c.querySelector('svg') || (c.querySelector('img')?.naturalWidth || 0) > 0, src: c.querySelector('img')?.getAttribute('src') || '', width: c.offsetWidth })));
const boy = () => credentials!.studentAccounts.find(s => s.classId === 'TEST-ALEF')!;

test('the same boy sees the same tools before and after, now with the Teacher Home look', async ({ browser }) => {
  const old = await open(browser), now = await open(browser);
  try {
    const served = await useMainsHomePage(old);
    await signInStudent(old, boy(), SITE);
    expect([...served].sort(), "the before page really is main's").toEqual(['index.html', 'shared/home-tool-registry.js']);
    await signInStudent(now, boy(), SITE);
    for (const p of [old, now]) { await expect(p.locator('#islandMap .game-card:visible').first()).toBeVisible({ timeout: 45000 }); await p.waitForTimeout(6000); }
    const a = await tiles(old), b = await tiles(now);
    await shot(old, 'before-1366x768'); await shot(old, 'before-full-page', true);
    await shot(now, 'after-1366x768'); await shot(now, 'after-full-page', true);
    fs.writeFileSync(path.join(SHOTS, 'tiles.json'), JSON.stringify({ before: a, after: b }, null, 1));
    const key = (t: typeof a) => t.map(x => x.key + (x.closed ? ' closed' : '')).sort();
    expect(key(b), 'open, closed and hidden tools are unchanged').toEqual(key(a));
    expect(b.filter(t => !t.art).map(t => t.name), 'every tile has its drawn icon').toEqual([]);
    expect(Math.min(...b.map(t => t.width)), 'tiles are big').toBeGreaterThanOrEqual(130);
    expect(await now.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no side-scrolling').toBe(true);
    const gaps = await now.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#islandMap .student-card-shell')).filter(s => s.offsetWidth > 0 && !(s.firstElementChild as HTMLElement).offsetWidth).length);
    expect(gaps, 'a hidden tool leaves no empty gap').toBe(0);
    expect(await now.locator('#teacherToolsSection').isVisible()).toBe(false);
    const first = now.locator('#islandMap .game-card:visible').first(), href = await first.getAttribute('href');
    await first.click();
    await now.waitForURL(u => u.pathname.startsWith('/' + href!.split('/')[0]), { timeout: 45000 });
  } finally { await old.context().close(); await now.context().close(); }
});

for (const [w, h] of [[1093, 614], [390, 800]]) {
  test(`a smaller window ${w}x${h}: nothing is cut off`, async ({ browser }) => {
    const page = await open(browser, w, h);
    try {
      await signInStudent(page, boy(), SITE);
      await expect(page.locator('#islandMap .game-card:visible').first()).toBeVisible({ timeout: 45000 });
      await page.waitForTimeout(4000);
      await shot(page, `after-${w}x${h}`, true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      const cut = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#islandMap .game-card')).filter(c => c.offsetWidth && c.scrollWidth > c.clientWidth + 1).map(c => c.innerText));
      expect(cut).toEqual([]);
    } finally { await page.context().close(); }
  });
}

test('the names match the tiles on Teacher Home', async ({ browser }) => {
  const teacher = credentials!.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF')!;
  const page = await open(browser), kid = await open(browser);
  try {
    await signInAdult(page, teacher, SITE);
    await page.goto(SITE + '/teacher-home.html?class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(5000);
    const go = page.getByRole('button', { name: 'Open this class' });
    if (await go.isVisible()) { await page.getByLabel('Choose a class').selectOption('TEST-ALEF'); await go.click(); await expect(go).toBeHidden({ timeout: 30000 }); }
    await expect(page.locator('.th-tile').first()).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(3000);
    const pictures: Record<string, string> = Object.fromEntries(await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.th-tile[data-tool]')).map(t => [t.dataset.tool!, t.querySelector('img')?.getAttribute('src') || ''])));
    await shot(page, 'teacher-home-for-comparison');
    const names: Record<string, string> = Object.fromEntries(await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.th-tile[data-tool]')).map(t => [t.dataset.tool!, (t.querySelector('.th-name')?.textContent || '').trim()])));
    await signInStudent(kid, boy(), SITE);
    await expect(kid.locator('#islandMap .game-card:visible').first()).toBeVisible({ timeout: 45000 });
    await kid.waitForTimeout(4000);
    const both = (await tiles(kid)).filter(t => names[t.key]);
    expect(both.length).toBeGreaterThan(3);
    for (const t of both) { expect(t.name, t.key).toBe(names[t.key]); expect(t.src, t.key + ' picture').toBe(pictures[t.key]); }
  } finally { await page.context().close(); await kid.context().close(); }
});
