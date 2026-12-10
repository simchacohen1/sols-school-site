import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Teacher Home "🎨 Look" picker: 4 colour looks x 2 icon sets. The layout must be identical in every combination, the page must
// still fit 1366x768 with nothing overlapping, text must stay readable, and the choice must survive a reload.
// Staging preview + fictional teacher + the session's OWN temporary class only:
//   FTT_LOOK_PREVIEW, FTT_LOOK_CLASS, FTT_LOOK_SHOTS, FTT_STAGING_CREDENTIALS_FILE.
const SITE = String(process.env.FTT_LOOK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOOK_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_LOOK_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_LOOK_SHOTS || path.join('staging-results', 'teacher-home-look');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_LOOK_PREVIEW, FTT_LOOK_CLASS and the fictional credentials');
test.setTimeout(12 * 60 * 1000);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

const COLORS = ['bright', 'soft', 'calm', 'dark'] as const;
const ICONS = ['playful', 'clean', 'bold'] as const;
const label = (s: string) => s[0].toUpperCase() + s.slice(1);

const pickLook = async (page: Page, colors: string, icons: string) => {
  await page.click('#thLook');
  await expect(page.locator('#thLookPop')).toBeVisible();
  await page.click(`#thLookPop [data-look-colors="${colors}"]`);
  await page.click(`#thLookPop [data-look-icons="${icons}"]`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#thLookPop')).toBeHidden();
  await page.mouse.move(2, 2);   // park the pointer: a hovered tile lifts 2px and would look like a layout change
  await page.waitForTimeout(300);
};
const geometry = (page: Page) => page.evaluate(() => {
  const r = (e: Element) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
  return {
    secs: Array.from(document.querySelectorAll('.th-sec')).map(r),
    tiles: Array.from(document.querySelectorAll('.th-sec .th-tile')).map(r),
    side: r(document.querySelector('.th-side')!), top: r(document.querySelector('.th-top')!)
  };
});
const readability = (page: Page) => page.evaluate(() => {
  const parse = (s: string): [number, number, number, number] | null => {
    s = s.trim(); let m;
    if ((m = /^#([0-9a-f]{6})$/i.exec(s))) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255, 1]; }
    if ((m = /^rgba?\(([^)]+)\)/.exec(s))) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    return null;
  };
  const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const solid = (el: Element, fallback: number[]) => { const c = parse(getComputedStyle(el).backgroundColor); return c && c[3] > 0.5 ? c : fallback; };
  const worst: { what: string; ratio: number }[] = [];
  document.querySelectorAll('.th-sec').forEach(sec => {
    const cs = getComputedStyle(sec);
    const bg = solid(sec, parse(cs.getPropertyValue('--bg2')) || [255, 255, 255, 1]);
    const title = sec.querySelector('.th-sec-title, .th-sec-title-in');
    if (title) worst.push({ what: 'section title "' + (title.textContent || (title as HTMLInputElement).value || '').trim().slice(0, 24) + '"', ratio: ratio(parse(getComputedStyle(title).color)!, bg) });
    sec.querySelectorAll('.th-tile').forEach(t => {
      const tbg = solid(t, [255, 255, 255, 1]); const nm = t.querySelector('.th-name');
      if (nm) worst.push({ what: 'tile name "' + (nm.textContent || '').trim().slice(0, 24) + '"', ratio: ratio(parse(getComputedStyle(nm).color)!, tbg) });
    });
  });
  const top = document.querySelector('.th-top .th-btn');
  if (top) { const topBg = [20, 28, 50, 1]; worst.push({ what: 'top bar button', ratio: ratio(parse(getComputedStyle(top).color)!, topBg) }); }
  worst.sort((a, b) => a.ratio - b.ratio);
  return worst.slice(0, 40);
});

test('Look picker: every colour x icon combination keeps the layout, fits 1366x768, stays readable and persists', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, teacherAccount!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    const sel = page.getByLabel('Choose a class');
    const ready = page.locator('.th-sec').first();
    await sel.or(ready).first().waitFor({ timeout: 45000 });
    if (await sel.isVisible()) { await sel.selectOption(CLASS); await page.getByRole('button', { name: 'Open this class' }).click(); }
    await expect(ready).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#thLook')).toBeVisible();
    // The default look is Bright + Playful
    await expect(page.locator('html')).toHaveAttribute('data-th-colors', 'bright');
    await expect(page.locator('html')).toHaveAttribute('data-th-icons', 'playful');
    await page.waitForTimeout(2500);   // tiles refit once fonts and icons settle; measure only after that
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.th-sec img[data-th-icon]')).every(i => (i as HTMLImageElement).complete));
    await page.waitForTimeout(800);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(300);
    const base = await geometry(page);
    expect(base.tiles.length).toBeGreaterThan(3);
    expect(await page.locator('#thLook').evaluate(e => { const b = e.getBoundingClientRect(); return b.right <= innerWidth && b.left >= 0; }), 'Look button is inside the top bar').toBe(true);
    await shot(page, 'bright-playful');

    for (const icons of ICONS) for (const colors of COLORS) {
      await pickLook(page, colors, icons);
      await expect(page.locator('html')).toHaveAttribute('data-th-colors', colors);
      await expect(page.locator('html')).toHaveAttribute('data-th-icons', icons);
      const name = `${colors}-${icons}`;
      // icons really switch set (every tile icon, including Class Gallery)
      const srcs = await page.$$eval('.th-sec img[data-th-icon]', els => els.map(e => (e as HTMLImageElement).getAttribute('src')));
      expect(srcs.length).toBeGreaterThan(3);
      srcs.forEach(s => expect(s, name).toContain(icons === 'clean' ? 'assets/teacher-icons-clean/' : icons === 'bold' ? 'assets/teacher-icons-bold/' : 'assets/teacher-icons/'));
      await page.waitForFunction(() => Array.from(document.querySelectorAll('.th-sec img[data-th-icon]')).every(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0));
      await page.waitForTimeout(800);
      // layout identical to Bright + Playful
      expect(await geometry(page), `layout unchanged in ${name}`).toEqual(base);
      const noScroll = await page.evaluate(() => { const box = document.getElementById('thHomeBox'); return document.documentElement.scrollHeight <= innerHeight + 1 && (!box || box.scrollHeight <= box.clientHeight + 1); });
      expect(noScroll, `fits one screen in ${name}`).toBe(true);
      const overlaps = await overlapsAtEverySize(page);
      expect(overlaps, `${name}: ` + overlaps.join(' | ')).toEqual([]);
      await page.setViewportSize({ width: 1366, height: 768 });   // the overlap check resizes the window: back to 1366x768 for the next look
      await page.waitForTimeout(800);
      const worst = await readability(page);
      // WCAG AA: 4.5 for normal text, 3 for large text (the 25px+ bold section titles)
      for (const w of worst) expect(w.ratio, `${name}: ${w.what} contrast ${w.ratio.toFixed(2)}`).toBeGreaterThanOrEqual(w.what.startsWith('section title') ? 3 : 4.5);
      if (name === 'calm-clean' || name === 'dark-clean' || name === 'bright-bold' || name === 'dark-bold') await shot(page, name);
      if (name === 'soft-playful' || name === 'dark-playful') await shot(page, name);
    }

    // The choice is saved in this browser: reload keeps Dark + Bold with no flash of the default
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-th-colors', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-th-icons', 'bold');
    await expect(ready).toBeVisible({ timeout: 45000 });
    await page.click('#thLook');
    await expect(page.locator('#thLookPop [data-look-colors="dark"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#thLookPop [data-look-icons="bold"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#thLookPop [data-look-colors="bright"]')).toHaveAttribute('aria-checked', 'false');
    await shot(page, 'picker-open-dark-bold');
    await page.keyboard.press('Escape');

    // The 🔒 panel follows the same look
    await page.goto(SITE + '/admin.html?tab=access', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-th-colors', 'dark');
    await expect(page.locator('.ta-panel:visible .cp-status, .ta-panel:visible .ta-card').first()).toBeVisible({ timeout: 45000 });
    await expect(page.getByText('Loading class settings…')).toBeHidden({ timeout: 60000 });   // let the panel finish before looking at it
    await page.waitForTimeout(2500);
    const lockBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lockBg, 'lock panel page is dark').toBe('rgb(14, 20, 34)');
    const cardOk = await page.evaluate(() => {
      const c = Array.from(document.querySelectorAll('.ta-panel .cp-status, .ta-panel .ta-card')).find(e => (e as HTMLElement).offsetParent !== null) as HTMLElement; const cs = getComputedStyle(c);
      const p = (s: string) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const l = (a: number[]) => { const f = (v: number) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(a[0]) + .7152 * f(a[1]) + .0722 * f(a[2]); };
      const x = l(p(cs.color)), y = l(p(cs.backgroundColor)); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
    });
    expect(cardOk, 'lock panel card text is readable in Dark').toBeGreaterThanOrEqual(4.5);
    await shot(page, 'lock-panel-dark');
    // back to the default so the test leaves nothing behind
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await expect(ready).toBeVisible({ timeout: 45000 });
    await pickLook(page, 'bright', 'playful');
    await expect(page.locator('html')).toHaveAttribute('data-th-colors', 'bright');
  } finally { await ctx.close(); }
});
