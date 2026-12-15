import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// School usage report, tab 1 · Class Pointer, on a staging preview (fictional accounts only, read only, writes nothing):
//  the report opens on Class Pointer; top numbers = teachers who used it (x / all), lessons, classes that had a lesson, classes
//  with none; cards coloured by lessons (green 2+, yellow 1, red none) with who taught them; teachers who did not use it under
//  the cards; a click on a class lists its lessons with no boy names; boys active and games are on tab 2; one screen with
//  nothing overlapping at 1366x768, 1280x720 and 1024x640, for the owner and the principal.
//   FTT_USAGE_PREVIEW=<preview url> FTT_STAGING_CREDENTIALS_FILE=<fictional creds> -> run this spec
const SITE = String(process.env.FTT_USAGE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_USAGE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_USAGE_SHOTS || path.join('staging-results', 'school-usage-report-class-pointer');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner');
const principal = creds?.adultAccounts.find(a => a.role === 'principal');
test.skip(!SITE || !owner || !principal, 'NOT VERIFIED: set FTT_USAGE_PREVIEW and the fictional credentials');
test.setTimeout(10 * 60 * 1000);

// The staging schools hold only test classes, which the report hides; ?showTestClasses=1 (staging addresses only) shows them.
async function openReport(page: Page) {
  await page.goto(`${SITE}/school-usage-report/index.html?showTestClasses=1`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#app')).toBeVisible({ timeout: 90000 });
  await expect(page.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
}
async function pickBusiestSchool(page: Page) {
  const values = await page.locator('#fSchool option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value));
  let best = '', most = -1;
  for (const v of values) {
    await page.locator('#fSchool').selectOption(v);
    await expect(page.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
    const n = await page.locator('#kpGrid .ccard').count();
    if (n > most) { most = n; best = v; }
  }
  if (best && values.length > 1) {
    await page.locator('#fSchool').selectOption(best);
    await expect(page.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
  }
  return most;
}
const overlaps = (page: Page) => page.evaluate(() => {
  const els = Array.from(document.querySelectorAll('#b3-report-bug-root, header h1, .bar > *, .tabs button, #status, .kpis > *, #kpGrid, #kpSide, #kpIdle, #kpIdle .tc, #kpGrid .ccard, #kpGrid .glabel, #kpGrid .ccard .cn, #kpGrid .ccard .ca > span:first-child, #kpGrid .ccard .cd, #kpGrid .ccard .tm, #kpGrid .ccard .nr, #kpGrid .ccard .tn, #kpSide .cphead, #kpSide .cpstat, #kpSide .trow, #kpSide .lsn, #kpChip, #kpGrid .legend > span')) as HTMLElement[];
  // The part of an element that is really on screen: cut by every box around it that hides or scrolls its overflow
  // (a card scrolled out of view inside the class box is not on screen, so it cannot cover the list below the box).
  const shown = (e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    let l = r.left, t = r.top, rt = r.right, bt = r.bottom;
    for (let p = e.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (o.overflowX === 'visible' && o.overflowY === 'visible') continue;
      const q = p.getBoundingClientRect();
      l = Math.max(l, q.left); t = Math.max(t, q.top); rt = Math.min(rt, q.right); bt = Math.min(bt, q.bottom);
    }
    return rt - l > 1 && bt - t > 1 ? { left: l, top: t, right: rt, bottom: bt } : null;
  };
  const vis = els.filter(e => e.offsetWidth && e.offsetHeight).map(e => ({ e, r: shown(e) })).filter(x => x.r) as { e: HTMLElement, r: { left: number, top: number, right: number, bottom: number } }[];
  const hits: string[] = [];
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    if (vis[i].e.contains(vis[j].e) || vis[j].e.contains(vis[i].e)) continue;
    const a = vis[i].r, b = vis[j].r;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((vis[i].e.id || vis[i].e.className) + ' x ' + (vis[j].e.id || vis[j].e.className));
  }
  return hits;
});
const pageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);

test('owner: the report opens on Class Pointer; numbers, cards, teachers who did not use it, class lessons', async ({ browser }) => {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(page, owner!, SITE);
    await openReport(page);
    const cards = await pickBusiestSchool(page);
    await expect(page.locator('.tabs button[data-t="cp"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.tabs button[data-t="cp"]')).toHaveText('1 · Class Pointer');
    await expect(page.locator('.tabs button[data-t="usage"]')).toHaveText('2 · Boys & games');
    await expect(page.locator('#kpTeachers')).toContainText(/Teachers who used Class Pointer this week\s*\d+ \/ \d+/);
    await expect(page.locator('#kpLessons')).toContainText(/Class Pointer lessons\s*\d+/);
    await expect(page.locator('#kpClasses')).toContainText(/Classes that had a lesson\s*\d+ \/ \d+/);
    await expect(page.locator('#kpNone')).toContainText(/No lesson\s*\d+ class/);
    // Tab 1 is about Class Pointer only: no boys-active or games numbers on it.
    await expect(page.locator('.kpis')).not.toContainText(/Boys active|Games/);
    expect(cards, 'the staging school shows at least one class card').toBeGreaterThan(0);

    // Card colour follows the lessons: green 2+, yellow 1, red none; every card says its lessons this week.
    const info = await page.locator('#kpGrid .ccard').evaluateAll(els => els.map(e => ({ cls: e.className, n: Number(/(\d+) lessons? this week/.exec(e.querySelector('.ca')?.textContent || '')?.[1] ?? -1), taught: e.querySelectorAll('.tm').length, nr: !!e.querySelector('.nr') })));
    for (const c of info) {
      expect(c.n, JSON.stringify(c)).toBeGreaterThanOrEqual(0);
      expect(c.cls, JSON.stringify(c)).toContain(c.n >= 2 ? 'green' : c.n === 1 ? 'yellow' : 'red');
      if (c.n > 0) expect(c.taught > 0 || c.nr, 'a class with lessons says who taught them').toBe(true);
    }
    const outside = await page.locator('#kpGrid .ccard .cd').evaluateAll(els => els.filter(e => e.getBoundingClientRect().right > e.closest('.ccard')!.getBoundingClientRect().right - 4).length);
    expect(outside, 'every ▲/▼ stays inside its card').toBe(0);
    // The numbers on top agree with the cards.
    const lessons = info.reduce((s, c) => s + c.n, 0), withLesson = info.filter(c => c.n > 0).length;
    await expect(page.locator('#kpLessons b')).toHaveText(String(lessons));
    await expect(page.locator('#kpClasses b')).toHaveText(`${withLesson} / ${info.length}`);
    // Teachers who did not use it, under the cards: used + not used = all teachers.
    const [used, all] = (await page.locator('#kpTeachers b').innerText()).split('/').map(x => Number(x.trim()));
    const idle = page.locator('#kpIdle');
    await expect(idle).toBeVisible();
    if (used < all) { await expect(idle).toContainText(`Teachers who did not use Class Pointer this week (${all - used}):`); await expect(idle.locator('.tc')).toHaveCount(all - used); }
    else await expect(idle).toContainText(all ? 'Every teacher used Class Pointer' : 'No teachers are listed');
    const below = await page.evaluate(() => document.getElementById('kpIdle')!.getBoundingClientRect().top >= document.getElementById('kpGrid')!.getBoundingClientRect().bottom - 1);
    expect(below, 'the not-used list sits under the cards').toBe(true);
    await expect(page.locator('#kpSide')).toContainText('Lessons by teacher this week');
    await expect(page.locator('#panel')).not.toContainText(/Test Student|Student A\d/);
    expect(await pageScroll(page), 'no page scroll at 1366x768').toBeLessThanOrEqual(1);
    expect(await overlaps(page), 'nothing overlaps at 1366x768').toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, '1-class-pointer-tab-1366x768.png') });

    // Filters from the top numbers.
    await page.locator('#kpNone').click();
    await expect(page.locator('#kpGrid .ccard.green, #kpGrid .ccard.yellow')).toHaveCount(0);
    await page.locator('#kpNone').click();
    await page.locator('#kpClasses').click();
    await expect(page.locator('#kpGrid .ccard.red')).toHaveCount(0);
    await page.locator('#kpClasses').click();
    await expect(page.locator('#kpGrid .ccard')).toHaveCount(info.length);

    // This month, so staging has lessons to open; a click on a class lists its lessons (no boy names).
    await page.locator('#periods button[data-p="month"]').click();
    await expect(page.locator('#kpTeachers')).toContainText('this month');
    const withL = page.locator('#kpGrid .ccard.green, #kpGrid .ccard.yellow').first();
    const target = (await withL.count()) ? withL : page.locator('#kpGrid .ccard').first();
    if (!(await withL.count())) console.log('NOT VERIFIED: no class had a Class Pointer lesson this month on staging, so the lesson list was opened on an empty class');
    const name = (await target.locator('.cn').innerText()).trim();
    await target.click();
    await expect(page.locator('#kpSide .cphead h3')).toHaveText(name);
    await expect(page.locator('#kpSide')).toContainText('Lessons');
    await expect(page.locator('#kpSide')).not.toContainText(/Test Student|Student A\d/);
    expect(await overlaps(page), 'nothing overlaps with a class open').toEqual([]);
    expect(await pageScroll(page)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(SHOTS, '2-class-lessons-month.png') });
    await page.locator('#kpClose').click();
    await expect(page.locator('#kpSide')).toContainText('Lessons by teacher');

    // CSV
    const dl = page.waitForEvent('download');
    await page.locator('#dl').click();
    const file = await dl;
    expect(file.suggestedFilename()).toMatch(/^school-usage-class-pointer-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(fs.readFileSync((await file.path())!, 'utf8')).toContain('Class Pointer lessons');

    // Boys active and games moved to tab 2.
    await page.locator('.tabs button[data-t="usage"]').click();
    await expect(page.locator('#kBoys')).toContainText('Boys active');
    await expect(page.locator('#uvSide')).toContainText('Games & rewards');
    await page.screenshot({ path: path.join(SHOTS, '3-boys-and-games-tab-2.png') });
    expect(errors, errors.join('\n')).toEqual([]);
  } finally { await ctx.close(); }
});

test('Class Pointer tab fits one screen with nothing overlapping: small laptop, Chromebook, and the principal', async ({ browser }) => {
  for (const [w, h] of [[1280, 720], [1024, 640]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    try {
      await signInAdult(page, owner!, SITE);
      await openReport(page);
      await pickBusiestSchool(page);
      expect(await pageScroll(page), `no page scroll at ${w}x${h}`).toBeLessThanOrEqual(1);
      expect(await overlaps(page), `nothing overlaps at ${w}x${h}`).toEqual([]);
      const card = page.locator('#kpGrid .ccard').first();
      if (await card.count()) {
        await card.click();
        await expect(page.locator('#kpSide .cphead')).toBeVisible();
        expect(await overlaps(page), `nothing overlaps with a class open at ${w}x${h}`).toEqual([]);
        expect(await pageScroll(page)).toBeLessThanOrEqual(1);
      }
      await page.screenshot({ path: path.join(SHOTS, `4-class-pointer-${w}x${h}.png`) });
    } finally { await ctx.close(); }
  }
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, principal!, SITE);
    await openReport(page);
    await expect(page.locator('.tabs button[data-t="cp"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#kpTeachers')).toContainText(/\d+ \/ \d+/);
    if ((await page.locator('#kpTeachers b').innerText()).trim().endsWith('/ 0')) await expect(page.locator('#kpIdle')).toContainText('No teachers are listed');
    await expect(page.locator('#panel')).not.toContainText(/Test Student|Student A\d/);
    expect(await pageScroll(page), 'principal: no page scroll at 1366x768').toBeLessThanOrEqual(1);
    expect(await overlaps(page), 'principal: nothing overlaps').toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, '5-principal-class-pointer-1366x768.png') });
  } finally { await ctx.close(); }
});
