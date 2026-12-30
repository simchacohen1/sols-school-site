import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { problems } from '../e2e/helpers/shorashim-layout';
// Shorashim Print cards for one perek (owner 2026-12-30, issue 1608): chosen pesukim, words of earlier perakim skipped, roots and notes, and words without a card.
// The teacher's page only, fictional staging account, the run's OWN temporary class. Nothing is saved: the class's settings are the same before and after.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-print-perek-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !teacherAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
const NEW = ['Ruled', 'Thigh', 'Wanted', 'Camel', 'River', 'Happened/encountered', 'Stretched out/turned away', 'Pitcher', 'Unmarried girl'];
/* what the printer gets: the cards in order, and everything that is wrong with the pages */
const printed = (p: Page) => p.evaluate(() => {
  const sheets = Array.from(document.querySelectorAll('#printArea .psheet')), bad: string[] = [], ids: string[] = [], area = document.getElementById('printArea')!; area.style.cssText = 'display:block;position:absolute;left:0;top:0';
  for (let i = 0; i < sheets.length; i += 2) {
    const f = sheets[i], b = sheets[i + 1]; if (!f.classList.contains('side-front') || !b || !b.classList.contains('side-back')) { bad.push('sheet ' + i + ' is not front then back'); continue; }
    if (f.children.length !== 8 || b.children.length !== 8) bad.push('sheet ' + i + ' does not have 8 places');
    const at = (s: Element) => { const a = s.getBoundingClientRect(), m = new Map<string, number[]>(); s.querySelectorAll('.pc[data-id]').forEach(c => { const r = c.getBoundingClientRect(); m.set((c as HTMLElement).dataset.id!, [r.left - a.left, r.top - a.top, a.right - r.right]); }); return m; };
    const x = at(f), y = at(b); f.querySelectorAll('.pc[data-id]').forEach(c => ids.push((c as HTMLElement).dataset.id!));
    if (x.size !== y.size) bad.push('sheet ' + i + ' front and back have different words');
    x.forEach((r, id) => { const o = y.get(id); if (!o || Math.abs(r[0] - o[2]) > 1 || Math.abs(r[1] - o[1]) > 1) bad.push('not behind it: ' + id); });
  }
  sheets.forEach(s => s.querySelectorAll('.pc').forEach(c => { if (c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1) bad.push('cut off ' + (c as HTMLElement).dataset.id); }));
  area.style.cssText = ''; return { sheets: sheets.length / 2, ids, bad, times: (window as any).__prints };
});

test('print cards: Perek 24, pesukim 1 to 20, without the words of perakim 18 to 23', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  const C = tempClass('create', '--name', 'shorashim-perek-' + Date.now().toString(36), '--teacher', teacherAccount.uid), ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), t = await ctx.newPage(), errors: string[] = [];
  t.setDefaultTimeout(45000); t.on('pageerror', e => errors.push(String(e))); await ctx.addInitScript(() => { (window as any).__prints = 0; window.print = () => { (window as any).__prints++; }; });
  const count = (cards: number) => expect(t.locator('#prCount')).toHaveText(cards + ' cards, ' + Math.ceil(cards / 8) + ' sheets of paper');
  const range = async (a: number, b: number) => { await t.locator('#prA').selectOption(String(a)); await t.locator('#prB').selectOption(String(b)); await t.locator('#prAB').click(); };
  const look = async (name: string) => { for (const z of [{ width: 1093, height: 614 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }]) { await t.setViewportSize(z); await expect.poll(() => problems(t), { message: name + ' ' + z.width, timeout: 6000 }).toEqual([]); if (await t.locator('#prList').isVisible()) expect(await t.locator('#prList').evaluate(l => l.clientHeight), name + ' ' + z.width + ': room for the words').toBeGreaterThan(55); await t.screenshot({ path: path.join(SHOTS, name + '-' + z.width + '.png') }); } };
  const go = async () => { const was = await t.evaluate(() => (window as any).__prints); await t.locator('#prGo').click(); await expect.poll(() => t.evaluate(() => (window as any).__prints), { timeout: 60000 }).toBe(was + 1); const r = await printed(t); expect(r.bad).toEqual([]); return r; };
  const saved = () => t.evaluate(async cls => JSON.stringify(await (window as any).ShorashimStore.readSettings((window as any).firebase.database(), 'b3-2026', cls)), C);
  const words = t.locator('#prList .prword');
  try {
    await signInAdult(t, teacherAccount, SITE); await t.goto(SITE + '/shorashim/revamp/index.html?class=' + C + '&open=cards', { waitUntil: 'domcontentloaded' }); await expect(t.locator('#v-print')).toBeVisible({ timeout: 60000 });
    const before = await saved();
    await t.locator('#prWhat').selectOption('p24'); await expect(t.locator('#prPesukim')).toContainText('all 67'); await t.locator('#prAll').click(); await count(170); await expect(t.locator('#prSumText')).toHaveText('170 existing vocabulary cards'); await look('1-full-list');
    await t.locator('#prPesukim').click(); await range(1, 20); await count(100); await look('2-pesukim');
    await t.locator('#prSkip').click(); await range(18, 23); await count(9); await look('3-skipped-perakim'); await t.locator('#prRootsOn').uncheck(); await count(11); await t.locator('#prRootsOn').check(); await count(9); await t.locator('#prDone').click(); await expect(t.locator('#prSumText')).toHaveText('9 existing vocabulary cards, 91 left out'); await look('4-selected');
    const r = await go(); expect(r.ids).toHaveLength(9); expect(r.sheets).toBe(2); const en = Object.fromEntries(await t.locator('#printArea .side-back .pc[data-id]').evaluateAll(l => l.map(c => [(c as HTMLElement).dataset.id, c.textContent]))); expect(r.ids.map(id => en[id])).toEqual(NEW);
    // the two words left out for their root: why, one put back and printed, and taken off again
    await t.locator('#prSame').click(); await expect(words).toHaveCount(2); await expect(words.nth(1)).toContainText('ר־א־ה'); await expect(words.nth(1).locator('.prnote')).toContainText('Same root as'); await words.nth(1).click(); await count(10); await look('7-same-root'); expect((await go()).ids).toHaveLength(10); await words.nth(1).click(); await count(9); await t.locator('#prSame').click();
    await t.locator('#prNoCard').click(); await expect(t.locator('#prList .nocard')).toHaveCount(6); await look('5-no-card'); await t.locator('#prNoCard').click();
    await t.locator('#prLeft').click(); await expect(words).toHaveCount(91); await look('6-left-out'); await words.first().click(); await count(10);
    expect(await saved(), 'the class settings are not touched').toBe(before); expect(errors).toEqual([]);
  } finally {
    await ctx.close().catch(() => undefined);
    try { tempClass('delete', C); } catch (e) { console.warn('class delete failed', String(e).slice(0, 200)); }
  }
});
