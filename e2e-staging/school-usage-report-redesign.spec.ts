import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// School usage report, redesigned Usage tab, on a staging preview (fictional accounts only, read only, writes nothing):
//  four top numbers, class cards by grade (green / yellow / red), the tools list, a click on a class opens the side panel
//  (teacher, active boys, tools, day-by-day chart) with no boy names, the other tabs and CSV still work,
//  and the Usage tab fits one screen with nothing overlapping at 1366x768, 1280x720 and 1024x640.
//   FTT_USAGE_PREVIEW=<preview url> FTT_STAGING_CREDENTIALS_FILE=<fictional creds> -> run this spec
const SITE = String(process.env.FTT_USAGE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_USAGE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_USAGE_SHOTS || path.join('staging-results', 'school-usage-report-redesign');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT VERIFIED: set FTT_USAGE_PREVIEW and the fictional credentials');
test.setTimeout(10 * 60 * 1000);

async function openReport(page: Page) {
  await page.goto(`${SITE}/school-usage-report/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#app')).toBeVisible({ timeout: 90000 });
  await expect(page.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
  // The report opens on 1 · Class Pointer; boys active, tools and games are on 2 · Boys & games.
  await expect(page.locator('.tabs button[data-t="cp"]')).toHaveAttribute('aria-selected', 'true');
  await page.locator('.tabs button[data-t="usage"]').click();
  await expect(page.locator('#uvGrid')).toBeVisible();
}
/* Owner: pick the school that has the most class cards, so the test always has classes to click. */
async function pickBusiestSchool(page: Page) {
  const values = await page.locator('#fSchool option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value));
  let best = '', most = -1;
  for (const v of values) {
    await page.locator('#fSchool').selectOption(v);
    await expect(page.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
    const n = await page.locator('#uvGrid .ccard').count();
    if (n > most) { most = n; best = v; }
  }
  if (best) {
    await page.locator('#fSchool').selectOption(best);
    await expect(page.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
  }
  return most;
}
const overlaps = (page: Page) => page.evaluate(() => {
  const els = Array.from(document.querySelectorAll('header h1, .bar > *, .tabs button, #status, .kpis > *, #uvGrid, #uvSide, #uvGrid .ccard, #uvGrid .glabel, #uvSide .cphead, #uvSide .cpstat, #uvSide .dchart, #uvGrid .ccard .tn, #uvGrid .ccard .tm, #uvGrid .ccard .ca > span:first-child, #uvGrid .ccard .cd, #uvSide .tgh, #uvSide button.trow, #toolClasses, #fChip, #uvGrid .legend > span')) as HTMLElement[];
  const vis = els.filter(e => e.offsetWidth && e.offsetHeight);
  const hits: string[] = [];
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    if (vis[i].contains(vis[j]) || vis[j].contains(vis[i])) continue;
    const a = vis[i].getBoundingClientRect(), b = vis[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((vis[i].id || vis[i].className) + ' x ' + (vis[j].id || vis[j].className));
  }
  return hits;
});
const pageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);

test('owner: new Usage tab, class side panel, other tabs and CSV', async ({ browser }) => {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(page, owner!, SITE);
    await openReport(page);
    const cards = await pickBusiestSchool(page);
    for (const id of ['#kBoys', '#kClasses', '#kTeachers', '#kMost', '#kAttention', '#dl']) await expect(page.locator(id)).toBeVisible();
    await expect(page.locator('#kBoys')).toContainText(/Boys active this week\s*\d+ \/ \d+/);
    await expect(page.locator('#kClasses')).toContainText(/\d+ \/ \d+/);
    await expect(page.locator('#uvSide')).toContainText('Tools used this week');
    await expect(page.locator('#kTeachers')).toContainText(/Teachers active\s*\d+ \/ \d+/);
    await expect(page.locator('#uvSide .tgh')).toHaveText([/^Teaching/, /^Learning/, /^Games & rewards/]);
    await expect(page.locator('#uvGrid')).toContainText('👨‍🏫 = that teacher used it');
    // Only the teacher who did something is marked, and he is one of that class's own teachers.
    const marks = await page.locator('#uvGrid .ccard').evaluateAll(els => els.map(e => ({ tip: e.getAttribute('title') || '', marked: Array.from(e.querySelectorAll('.tm')).map(m => (m.textContent || '').replace('👨‍🏫', '').trim()) })));
    for (const m of marks) for (const n of m.marked) expect(m.tip.split(' · ')[1] || '', JSON.stringify(m)).toContain(n);
    expect(cards, 'the staging school shows at least one class card').toBeGreaterThan(0);
    const first = page.locator('#uvGrid .ccard').first();
    await expect(first).toContainText(/\d+ \/ \d+ boys active/);
    await expect(first).toHaveClass(/\b(green|yellow|red)\b/);
    // Colours follow the boys only: a card with 0 boys active is red (even when the teacher used it), any boys = not red.
    const colours = await page.locator('#uvGrid .ccard').evaluateAll(els => els.map(e => ({ cls: e.className, boys: Number(/(\d+) \/ \d+ boys active/.exec(e.textContent || '')?.[1] ?? -1), teacher: !!e.querySelector('.tm'), trend: !!e.querySelector('.cd') })));
    for (const c of colours) expect(c.cls.includes('red'), JSON.stringify(c)).toBe(c.boys === 0);
    expect(colours.every(c => c.trend), 'every card has its ▲/▼ vs last week').toBe(true);
    const gap = await first.evaluate(e => { const a = e.querySelector('.ca > span:first-child')!.getBoundingClientRect(), b = e.querySelector('.cd')!.getBoundingClientRect(); return b.left - a.right; });
    expect(gap, 'the ▲/▼ sits apart from "boys active"').toBeGreaterThanOrEqual(4);
    expect(await pageScroll(page), 'no page scroll at 1366x768').toBeLessThanOrEqual(1);
    expect(await overlaps(page), 'nothing overlaps at 1366x768').toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, '1-usage-tab-1366x768.png') });

    // Clicking a top number filters the grid; clicking it again (or ✕) shows every class.
    const total = await page.locator('#uvGrid .ccard').count();
    await page.locator('#kAttention').click();
    await expect(page.locator('#kAttention')).toHaveAttribute('aria-pressed', 'true');
    const redCount = colours.filter(c => c.boys === 0).length;
    if (redCount) { await expect(page.locator('#fChip')).toContainText('Need attention'); await expect(page.locator('#uvGrid .ccard')).toHaveCount(redCount); await expect(page.locator('#uvGrid .ccard.green, #uvGrid .ccard.yellow')).toHaveCount(0); }
    expect(await overlaps(page), 'nothing overlaps with a filter on').toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, '1b-need-attention-filter.png') });
    await page.locator('#fClear').click();
    await expect(page.locator('#uvGrid .ccard')).toHaveCount(total);
    await page.locator('#kClasses').click();
    await expect(page.locator('#uvGrid .ccard.red')).toHaveCount(0);
    await page.locator('#kClasses').click();
    await expect(page.locator('#uvGrid .ccard')).toHaveCount(total);
    await page.locator('#kTeachers').click();
    await expect(page.locator('#uvGrid .ccard:not(:has(.tm))')).toHaveCount(0);
    await page.locator('#kTeachers').click();
    // Clicking a tool lists the classes that used it and shows only them in the grid (this month, so staging has some use).
    await page.locator('#periods button[data-p="month"]').click();
    const tool = page.locator('#uvSide button.trow').first();
    if (!(await tool.count())) console.log('NOT VERIFIED: no tool was used this month on staging, so the tool click was not tried');
    if (await tool.count()) {
      await tool.click();
      await expect(page.locator('#toolClasses')).toContainText(/Used by \d+ class/);
      await expect(page.locator('#fChip')).toContainText('Used ');
      expect(await overlaps(page), 'nothing overlaps with a tool picked').toEqual([]);
      expect(await pageScroll(page)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: path.join(SHOTS, '1c-tool-picked-shows-classes.png') });
      await page.locator('#uvSide button.trow[aria-pressed="true"]').click();
      await expect(page.locator('#uvGrid .ccard')).toHaveCount(total);
    }

    // Month, so the side panel has more days to draw.
    await page.locator('#periods button[data-p="month"]').click();
    await expect(page.locator('#kBoys')).toContainText('this month');
    const name = (await first.locator('.cn').innerText()).trim();
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    const side = page.locator('#uvSide');
    await expect(side.locator('.cphead h3')).toHaveText(name);
    await expect(side).toContainText('Teacher');
    await expect(side).toContainText(/Active boys\s*\d+ \/ \d+ active/);
    await expect(side).toContainText('Tools used this month');
    await expect(side.locator('.dchart .dcol').first()).toBeVisible();
    // No boy names in the side panel (fictional staging boys are all called "Test Student ..." or "Boy ...").
    await expect(side).not.toContainText(/Test Student|Student A\d/);
    expect(await overlaps(page), 'nothing overlaps with the side panel open').toEqual([]);
    expect(await pageScroll(page)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(SHOTS, '2-class-side-panel-month.png') });
    await page.locator('#cpClose').click();
    await expect(side).toContainText('Tools used this month');
    await expect(first).toHaveAttribute('aria-pressed', 'false');

    // Custom dates still work.
    await page.locator('#fFrom').fill('2026-11-01');
    await page.locator('#fFrom').dispatchEvent('change');
    await expect(page.locator('#periods button[data-p="custom"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#kBoys')).toContainText('in these dates');

    // CSV from the Usage tab.
    let dl = page.waitForEvent('download');
    await page.locator('#dl').click();
    let file = await dl;
    expect(file.suggestedFilename()).toMatch(/^school-usage-usage-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(fs.readFileSync((await file.path())!, 'utf8')).toContain('Active students');

    // The other tabs are unchanged and still work, each with its CSV.
    for (const [t, text, csv] of [['cp', 'Teachers who used Class Pointer', 'class-pointer'], ['progress', 'side by side', 'progress'], ['students', 'Last active', 'students'], ['pointer', 'Class Pointer lessons', 'class-pointer-and-games']] as const) {
      await page.locator(`.tabs button[data-t="${t}"]`).click();
      await expect(page.locator('#panel')).toContainText(text);
      dl = page.waitForEvent('download');
      await page.locator('#dl').click();
      file = await dl;
      expect(file.suggestedFilename()).toContain(csv);
    }
    await page.screenshot({ path: path.join(SHOTS, '3-other-tabs-still-work.png') });
    expect(errors, errors.join('\n')).toEqual([]);
  } finally { await ctx.close(); }
});

test('Usage tab fits one screen with nothing overlapping: small laptop and Chromebook', async ({ browser }) => {
  for (const [w, h] of [[1280, 720], [1024, 640]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    try {
      await signInAdult(page, owner!, SITE);
      await openReport(page);
      await pickBusiestSchool(page);
      expect(await pageScroll(page), `no page scroll at ${w}x${h}`).toBeLessThanOrEqual(1);
      expect(await overlaps(page), `nothing overlaps at ${w}x${h}`).toEqual([]);
      const card = page.locator('#uvGrid .ccard').first();
      if (await card.count()) {
        await card.click();
        await expect(page.locator('#uvSide .cphead')).toBeVisible();
        expect(await overlaps(page), `nothing overlaps with the side panel at ${w}x${h}`).toEqual([]);
        expect(await pageScroll(page)).toBeLessThanOrEqual(1);
      }
      await page.screenshot({ path: path.join(SHOTS, `4-usage-${w}x${h}.png`) });
    } finally { await ctx.close(); }
  }
});
