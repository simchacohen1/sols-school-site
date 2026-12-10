import { test, expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Posuk Practice teacher page, By Posuk tab: small pasuk tiles (about 60px, many per row, a whole perek without scrolling),
// tile colour by HOW MANY boys recorded the pasuk (all = full green, fewer = paler, none = white with dashes, "5/6" count kept),
// and tapping a tile opens a SIDE panel (pasuk text on top, one row per boy: name, grade, ▶ play; not-yet boys as grey chips).
// The top of the tab is never cut off and the page itself never scrolls at 1366x768. Nothing overlaps.
// Own temporary fictional class and fictional staging accounts only.
//   FTT_PBP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_PBP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PBP_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PBP_SHOTS || path.join('staging-results', 'posuk-by-posuk-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
test.skip(!SITE || !teacher?.uid, 'Needs FTT_PBP_PREVIEW and the fictional staging credentials file.');
test.setTimeout(300000);

const PROVIDED = String(process.env.FTT_PBP_CLASS || '');
let CLS = PROVIDED;
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!PROVIDED) CLS = helper('create', '--name', 'pbp', '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLS && !PROVIDED) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } } });

async function signedIn(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const problems: string[] = [];
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 300)));
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
  return { ctx, page, problems };
}
const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.body.scrollHeight <= innerHeight + 1 && (document.scrollingElement?.scrollTop || 0) === 0);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('By Posuk: small tiles coloured by how many boys recorded, side panel with grade and play', async ({ browser }) => {
  const { ctx, page, problems } = await signedIn(browser);
  await page.goto(`${SITE}/record_pesukim/teacher.html?class=${CLS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#summaryTabBtn')).toBeVisible({ timeout: 90000 });
  await expect(page.locator('#mainContent .loading')).toHaveCount(0, { timeout: 90000 });
  await page.locator('#summaryTabBtn').click();
  await expect(page.locator('#byPosuk .bp-head h2')).toHaveText('Class results by posuk', { timeout: 60000 });
  const tiles = page.locator('#byPosuk .posuk-tile');
  await expect(tiles.first()).toBeVisible({ timeout: 90000 });
  await page.waitForTimeout(500);

  // The top of the tab is not cut off: the heading sits fully inside the white box, and the page itself is not scrolled.
  const top = await page.evaluate(() => {
    const h = document.querySelector('#byPosuk .bp-head h2')!.getBoundingClientRect(), m = document.getElementById('mainContent')!.getBoundingClientRect();
    return { hTop: h.top, mTop: m.top, scrolled: document.getElementById('mainContent')!.scrollTop };
  });
  expect(top.hTop, 'the By Posuk heading is not cut off').toBeGreaterThanOrEqual(top.mTop);
  expect(top.scrolled).toBe(0);
  expect(await noPageScroll(page), 'By Posuk fits 1366x768 without page scrolling').toBe(true);

  // Small tiles, many per row; the open perek fits without scrolling inside its box.
  const size = await tiles.first().boundingBox();
  expect(size!.width).toBeGreaterThanOrEqual(48); expect(size!.width).toBeLessThanOrEqual(74);
  expect(size!.height).toBeGreaterThanOrEqual(48); expect(size!.height).toBeLessThanOrEqual(64);
  const fit = await page.evaluate(() => {
    const grid = document.querySelector('#byPosuk .perek-section.expanded .posuk-grid')!, box = document.querySelector('#byPosuk .bp-grid')!;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    return { cols, gridBottom: grid.getBoundingClientRect().bottom, boxBottom: box.getBoundingClientRect().bottom, gridTop: grid.getBoundingClientRect().top, boxTop: box.getBoundingClientRect().top };
  });
  expect(fit.cols, 'many tiles per row').toBeGreaterThanOrEqual(12);
  expect(fit.gridTop).toBeGreaterThanOrEqual(fit.boxTop - 1);
  expect(fit.gridBottom, 'the whole perek is visible without scrolling').toBeLessThanOrEqual(fit.boxBottom + 1);

  // Colour = how many boys recorded it: everyone full green, fewer paler, none white with dashes; the "n/total" count stays.
  const colours = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#byPosuk .posuk-tile')].map(t => {
    const [done, total] = (t.querySelector('.tile-score')!.textContent || '').split('/').map(Number);
    const cs = getComputedStyle(t);
    const m = /hsl\(\s*142[^,]*,\s*\d+%,\s*(\d+)%/.exec(t.style.background || '') || null;
    return { done, total, cls: t.className, dashed: cs.borderStyle.includes('dashed'), bg: cs.backgroundColor, light: m ? Number(m[1]) : null };
  }));
  expect(colours.length).toBeGreaterThan(0);
  for (const c of colours) {
    expect(Number.isFinite(c.done) && Number.isFinite(c.total), 'every tile shows a done/total count').toBe(true);
    if (c.done === 0) { expect(c.cls).toContain('tile-none'); expect(c.dashed).toBe(true); expect(c.bg).toBe('rgb(255, 255, 255)'); }
    else if (c.done >= c.total) expect(c.cls).toContain('tile-all');
    else expect(c.cls).toContain('tile-some');
  }
  // Fewer boys = paler (higher lightness) than more boys.
  const some = colours.filter(c => c.light !== null).sort((a, b) => a.done / a.total - b.done / b.total);
  for (let i = 1; i < some.length; i++) if (some[i].done / some[i].total > some[i - 1].done / some[i - 1].total) expect(some[i].light!).toBeLessThan(some[i - 1].light!);
  await expect(page.locator('#byPosuk .bp-legend')).toContainText('how many boys recorded');
  await expect(page.locator('#byPosuk .bp-legend')).toContainText('all boys');
  await expect(page.locator('#byPosuk .bp-legend')).toContainText('none yet');
  await shot(page, '01-by-posuk-small-tiles-1366x768');

  // Tap a recorded pasuk: the details open in the side panel to the right (not below the tiles).
  const recorded = page.locator('#byPosuk .posuk-tile:not(.tile-none)').first();
  await expect(recorded, 'the test class has at least one recorded pasuk').toBeVisible();
  await recorded.click();
  const panel = page.locator('#classPosukPanel');
  await expect(panel.locator('.bp-p-text')).not.toHaveText(/^\s*(…)?\s*$/, { timeout: 30000 });
  const side = await page.evaluate(() => ({ grid: document.querySelector('#byPosuk .bp-grid')!.getBoundingClientRect().right, panel: document.getElementById('classPosukPanel')!.getBoundingClientRect().left }));
  expect(side.panel, 'the panel sits beside the tiles').toBeGreaterThanOrEqual(side.grid);
  await expect(page.locator('.class-posuk-detail-inline')).toHaveCount(0);
  const fontSize = await panel.locator('.bp-p-text').evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  expect(fontSize, 'the pasuk text is large').toBeGreaterThanOrEqual(22);
  const rows = panel.locator('.bp-row');
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator('.bp-name')).not.toBeEmpty();
  await expect(rows.first().locator('.grade-pill')).toBeVisible();
  // The grade sits right next to the name.
  const gap = await rows.first().evaluate(r => r.querySelector('.grade-pill')!.getBoundingClientRect().left - r.querySelector('.bp-name')!.getBoundingClientRect().right);
  expect(gap).toBeLessThanOrEqual(16);
  const [doneN, totalN] = ((/(\d+) of (\d+) recorded/.exec(await panel.locator('.bp-p-ref').innerText()) || []).slice(1).map(Number));
  expect(await rows.count()).toBe(doneN);
  if (doneN < totalN) await expect(panel.locator('.bp-chips .bp-chip')).toHaveCount(totalN - doneN);
  expect(await noPageScroll(page), 'still no page scrolling with the panel open').toBe(true);
  await shot(page, '02-by-posuk-side-panel-open');

  // ▶ plays his recording (gets its sound and starts; tapping again stops).
  const play = panel.locator('.bp-play').first();
  await expect(play, 'a recorded boy has a ▶ button').toBeVisible();
  await play.click();
  await expect.poll(() => play.evaluate(b => { const a = b.closest('.bp-row')!.querySelector('audio'); return !!a && !!a.src; }), { timeout: 30000, message: 'the recording loads' }).toBe(true);
  await expect.poll(() => play.evaluate(b => b.textContent === '⏸' || !!(b.closest('.bp-row')!.querySelector('audio') as HTMLAudioElement)?.ended), { timeout: 20000, message: 'the recording plays' }).toBe(true);
  await shot(page, '03-by-posuk-playing');
  if ((await play.textContent()) === '⏸') { await play.click(); await expect(play).toHaveText('▶'); }

  // Nothing overlaps at laptop, small-laptop and Chromebook sizes.
  const overlaps = await overlapsAtEverySize(page);
  expect(overlaps, 'By Posuk overlaps:\n' + overlaps.join('\n')).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  expect(problems, problems.join('\n')).toEqual([]);
  await ctx.close();
});
