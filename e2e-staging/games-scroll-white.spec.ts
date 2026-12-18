import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, type PageWatch } from './staging-common';

// Live bug, 18 Dec 2026 (B3 ET, ~10:15 am): "on the games page, when we scroll down the list of games, the screen turns white."
// A fictional boy in this run's own temporary class opens each games page at the boys' window sizes and scrolls the list
// down step by step. At every step the screen must still show the page: no full-screen cover, no blank (all-white) screen,
// and the page must not freeze for long while it scrolls.
// staging-specs: games-scroll-white.spec.ts
const SITE = String(process.env.FTT_GAMESCROLL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_GAMESCROLL_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_GAMESCROLL_CLASS || '');
const SHOTS = process.env.FTT_GAMESCROLL_SHOTS || path.join('staging-results', 'gamescroll-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boyAccount = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');

test.describe.configure({ mode: 'serial' });
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || !CLASS || !boyAccount, 'NOT VERIFIED: set FTT_GAMESCROLL_PREVIEW, FTT_GAMESCROLL_CLASS and the fictional staging credentials to run this');

// The boys' own window sizes from their reports (B3 ET: 958x910 and 528x910) and the site's design size (1366x768).
const SIZES = [{ w: 1366, h: 768 }, { w: 958, h: 910 }, { w: 528, h: 910 }];
const PAGES = [
  { name: 'arcade', url: () => `/multiplayer/index.html?class=${CLASS}`, ready: '#gameCategories .category-group' },
  { name: 'playground', url: () => `/multiplayer/playground.html?classId=${CLASS}&class=${CLASS}`, ready: 'body' },
  { name: 'quiz-center', url: () => `/weekly-quiz/index.html?class=${CLASS}`, ready: 'body' },
  { name: 'home', url: () => `/`, ready: '#gamesArea:not(.hidden)' },
];

let context: BrowserContext, boy: Page, watch: PageWatch, n = 0;
const findings: string[] = [];

async function signIn(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(boyAccount!.name);
  await page.locator('#classPinInput').fill(boyAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// Share of near-white pixels in a screenshot, measured in a blank page of the same browser (no image library needed).
async function whiteShare(page: Page, png: Buffer): Promise<number> {
  const probe = await page.context().newPage();
  try {
    return await probe.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let white = 0, all = 0;
      for (let i = 0; i < d.length; i += 4 * 7) { all += 1; if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250) white += 1; }
      return white / all;   // pure white only: the pages' own pale backgrounds (#f0f5ff, #f4f7fb) do not count
    }, png.toString('base64'));
  } finally { await probe.close(); }
}

// What covers the middle of the screen right now (a full-screen cover, the loading cover, or the page itself).
async function screenState(page: Page) {
  return page.evaluate(() => {
    const html = document.documentElement, vw = innerWidth, vh = innerHeight;
    const covers = Array.from(document.querySelectorAll<HTMLElement>('body *, html > div')).filter(el => {
      const s = getComputedStyle(el); if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false;
      const r = el.getBoundingClientRect(); return r.width >= vw * 0.9 && r.height >= vh * 0.9;
    }).map(el => (el.tagName + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).join('.') : '')).slice(0, 80));
    const mid = document.elementsFromPoint(vw / 2, vh / 2).slice(0, 3).map(el => el.tagName + (el.id ? '#' + el.id : ''));
    return { loading: html.classList.contains('b3-loading'), covers, mid, scrollY: Math.round(scrollY), scrollH: html.scrollHeight, bodyH: document.body ? document.body.scrollHeight : 0 };
  });
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: SIZES[0].w, height: SIZES[0].h }, timezoneId: 'America/New_York' });
  boy = await context.newPage();
  boy.on('dialog', d => d.accept().catch(() => undefined));
  watch = await watchPage(boy);
  await signIn(boy);
});
test.afterAll(async () => {
  fs.writeFileSync(path.join(SHOTS, 'findings.txt'), findings.join('\n') + '\n');
  console.log('GAMESCROLL FINDINGS\n' + findings.join('\n'));
  await context?.close();
});

for (const size of SIZES) {
  for (const target of PAGES) {
    test(`${target.name} at ${size.w}x${size.h}: scrolling the games list never turns the screen white`, async () => {
      await boy.setViewportSize({ width: size.w, height: size.h });
      await boy.goto(SITE + target.url(), { waitUntil: 'domcontentloaded' });
      await boy.locator(target.ready).first().waitFor({ state: 'attached', timeout: 60000 }).catch(() => undefined);
      await boy.waitForTimeout(4000);
      // Long main-thread freezes while scrolling (the screen cannot be redrawn during them).
      await boy.evaluate(() => {
        (window as any).__longTasks = [];
        try { new PerformanceObserver(list => { for (const e of list.getEntries()) (window as any).__longTasks.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false } as any); } catch (_) { /* ignore */ }
      });
      const tag = `${target.name}-${size.w}x${size.h}`;
      if (target.name === 'arcade') {
        // The cause found on 18 Dec: a grid row stretched the box beside the 10 Dreidel games into an empty white panel
        // about 2,000 px tall. Every category box must end close below its own last game.
        const empty = await boy.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#gameCategories .category-group')).map(group => {
          const grid = group.querySelector('.category-game-grid')!.getBoundingClientRect(), box = group.getBoundingClientRect();
          return { category: group.className, emptyBelow: Math.round(box.bottom - grid.bottom), pageHeight: document.documentElement.scrollHeight };
        }));
        findings.push(`${tag} category boxes: ${JSON.stringify(empty)}`);
        expect(empty.length, `${tag}: the games list was drawn`).toBeGreaterThan(0);
        for (const row of empty) expect(row.emptyBelow, `${tag}: ${row.category} has ${row.emptyBelow}px of empty white under its games`).toBeLessThan(150);
      }
      const first = await screenState(boy);
      findings.push(`${tag} start: ${JSON.stringify(first)}`);
      await boy.mouse.move(size.w / 2, size.h / 2);
      let step = 0, lastY = -1, worst = 0;
      while (step < 14) {
        const png = await boy.screenshot();
        n += 1; fs.writeFileSync(path.join(SHOTS, `${String(n).padStart(3, '0')}-${tag}-step${step}.png`), png);
        const white = await whiteShare(boy, png);
        const state = await screenState(boy);
        worst = Math.max(worst, white);
        findings.push(`${tag} step ${step}: white ${(white * 100).toFixed(0)}% ${JSON.stringify(state)}`);
        expect.soft(state.loading, `${tag} step ${step}: the loading cover came back while scrolling`).toBe(false);
        expect.soft(state.covers, `${tag} step ${step}: a full-screen cover appeared while scrolling`).toEqual([]);
        expect.soft(white, `${tag} step ${step}: the screen is ${(white * 100).toFixed(0)}% white`).toBeLessThan(0.97);
        if (state.scrollY === lastY && step > 0) break;
        lastY = state.scrollY;
        await boy.mouse.wheel(0, Math.round(size.h * 0.6));
        await boy.waitForTimeout(120);   // a screenshot right after the wheel, like a boy's eye, not after everything settled
        step += 1;
      }
      const longTasks: number[] = await boy.evaluate(() => (window as any).__longTasks || []);
      findings.push(`${tag} long tasks while scrolling (ms): ${JSON.stringify(longTasks)}; worst white ${(worst * 100).toFixed(0)}%; page errors: ${JSON.stringify(watch.pageErrors.slice(-5))}`);
      expect.soft(longTasks.filter(ms => ms > 250), `${tag}: the page froze while scrolling`).toEqual([]);
    });
  }
}
