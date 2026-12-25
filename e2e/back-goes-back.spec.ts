import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { wire, BASE } from './helpers/synthetic-site';

// Owner, 24 Dec 2026: "← Back" really goes to the page before, on the real pages, one after another. Synthetic and local.
test.skip(({ browserName }) => browserName !== 'chromium', 'The history API used here is Chrome\'s; the fallback has its own unit test');
const PAIRS = [['word-bank/index.html', 'gematria/index.html'], ['gematria/index.html', 'word-bank/index.html'], ['whats-new/index.html', 'class-reports/index.html'], ['chazara-cycle/index.html', 'shorashim/revamp/index.html'], ['class-reports/index.html', 'class-activities/teacher.html']];
const open = async (page: Page, rel: string) => { await page.goto(`${BASE}/${rel}`, { waitUntil: 'domcontentloaded' }); await expect(page.locator('#b3NavBack')).toBeVisible({ timeout: 20_000 }); await page.waitForTimeout(3000); };
for (const [first, second] of PAIRS) test(`Back on ${second} goes to ${first}`, async ({ context }) => {
  test.setTimeout(90_000);
  await wire(context, 'teacher');
  const page = await context.newPage(), went: string[] = [];
  page.on('framenavigated', f => { if (f === page.mainFrame()) went.push(f.url().replace(BASE, '')); });
  await open(page, first); await open(page, second);
  const before = await page.evaluate(() => ({ list: (window as any).navigation.entries().map((e: any) => e.url), locked: sessionStorage.getItem('b3NavLocked') }));
  await page.locator('#b3NavBack').click(); await page.waitForTimeout(4000);
  expect(new URL(page.url()).pathname, JSON.stringify({ went, before })).toBe('/' + first);
});

for (const width of [375, 640, 900, 1024]) test(`teacher bar ${width}px wide: Back and Home are in the bar and on the screen`, async ({ context }) => {
  test.setTimeout(60_000);
  await wire(context, 'teacher');
  const page = await context.newPage(); await page.setViewportSize({ width, height: 800 });
  await open(page, 'class-activities/teacher.html');
  await expect(page.locator('#fttTeacherQuickStrip #b3BackNav')).toBeVisible();
  const at = await page.evaluate(() => { const n = document.getElementById('b3BackNav')!.getBoundingClientRect(), p = document.getElementById('fttTeacherQuickBar')!.getBoundingClientRect();
    return { scroll: scrollY, left: n.left, right: n.right, top: n.top, clash: !(n.right <= p.left || n.bottom <= p.top || p.bottom <= n.top) }; });
  expect(at.scroll).toBe(0); expect(at.top).toBeGreaterThanOrEqual(0); expect(at.left).toBeGreaterThanOrEqual(0); expect(at.right).toBeLessThanOrEqual(width); expect(at.clash).toBe(false);
  if (process.env.FTT_NAV_SHOTS) await page.screenshot({ path: `${process.env.FTT_NAV_SHOTS}/bar-${width}.png` });
});

// Class Pointer tidies its old header link away. On a slow load the shared pair is there first, and Home went with it (found on staging, 24 Dec 2026).
for (const [size, width, height] of [['laptop', 1366, 768], ['phone', 390, 844]] as const) test(`Class Pointer keeps Home when its own bar comes late, also in a live lesson (${size})`, async ({ context }) => {
  await wire(context, 'teacher');
  let let_go = () => {}; const held = new Promise<void>(r => { let_go = r; });
  await context.route(/teacher-dashboard\.js/, async route => {
    await held;   // the pair sits in the old header at the very moment this script starts
    const js = fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', 'teacher-dashboard.js'), 'utf8');
    await route.fulfill({ contentType: 'text/javascript', body: "document.querySelector('header').prepend(document.getElementById('b3BackNav'));window.__pairFirst=true;\n" + js });
  });
  const page = await context.newPage(); await page.setViewportSize({ width, height });
  await page.goto(BASE + '/class-pointer-prototype/classroom.html?class=et&dashboard=teacher', { waitUntil: 'commit' });
  // The real pair, in the old header before Class Pointer's own script runs.
  await page.waitForFunction(() => document.readyState !== 'loading');
  await page.addScriptTag({ url: BASE + '/back-nav.js' });
  await expect(page.locator('#b3NavHome')).toBeAttached();
  let_go();
  await expect(page.locator('.cp-topbar #b3NavBack')).toBeVisible({ timeout: 20_000 }); await expect(page.locator('.cp-topbar #b3NavHome')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__pairFirst)).toBe(true);
  await page.evaluate(() => document.body.classList.add('cp-is-live'));
  await expect(page.locator('.cp-topbar #b3NavHome')).toBeVisible(); await expect(page.locator('#b3BackNav')).toHaveCount(1);
});

test('a double tap on Back is one step back', async ({ context }) => {
  test.setTimeout(60_000);
  await wire(context, 'teacher');
  const page = await context.newPage();
  await open(page, 'whats-new/index.html'); await open(page, 'word-bank/index.html'); await open(page, 'gematria/index.html');
  await page.evaluate(() => { const b = document.getElementById('b3NavBack')!; b.click(); b.click(); });
  await page.waitForTimeout(4000);
  expect(new URL(page.url()).pathname).toBe('/word-bank/index.html');
  expect(await page.evaluate(() => (window as any).navigation.currentEntry.index), 'a real step back, not a new page').toBe(await page.evaluate(() => (window as any).navigation.entries().length - 2));
});

// A boy who is recording taps Back; the browser asks, he chooses to stay: asked once, nothing lost. Asked again and he leaves: the page before.
test('Back while recording: Stay stays, and asks only once', async ({ context }) => {
  test.setTimeout(60_000);
  await wire(context, 'teacher');
  const page = await context.newPage(); let asked = 0, stay = true;
  page.on('dialog', d => { asked++; return stay ? d.dismiss() : d.accept(); });
  await open(page, 'word-bank/index.html'); await open(page, 'gematria/index.html');
  await page.evaluate(() => window.addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = ''; }));
  await page.locator('#b3NavBack').click(); await page.waitForTimeout(2500);
  expect({ asked, at: new URL(page.url()).pathname }).toEqual({ asked: 1, at: '/gematria/index.html' });
  stay = false; await page.locator('#b3NavBack').click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe('/word-bank/index.html'); expect(asked).toBe(2);
});
