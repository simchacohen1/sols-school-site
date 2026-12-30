import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { setSource } from './shorashim-nav';
import { problems } from '../e2e/helpers/shorashim-layout';
// Shorashim Print cards (owner 2026-12-28, issue 1608): no 80-card limit. A whole list, a range with both ends, single picks, a search and a class list all print every
// chosen card once, in the order of the list, with each English exactly behind its Hebrew. The screen shows two sheets at a time; the pages are made only on Print.
// The teacher's page only, fictional staging account, the run's OWN temporary class. Nothing is saved except that class's own fictional list.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-print-all-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !teacherAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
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

test('print cards: the whole list, ranges, picks, a search, a perek and a class list, with nothing left out', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  const C = tempClass('create', '--name', 'shorashim-print-' + Date.now().toString(36), '--teacher', teacherAccount.uid), ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), t = await ctx.newPage(), errors: string[] = [];
  t.setDefaultTimeout(45000); t.on('pageerror', e => errors.push(String(e)));
  const sugg = JSON.parse(fs.readFileSync('shorashim/revamp/picture-suggestions.json', 'utf8')).words, pics: Record<string, string> = {}; Object.keys(sugg).forEach(id => { if (sugg[id]?.p?.[0]) pics[id] = sugg[id].p[0]; });   // pictures for this browser only
  await ctx.addInitScript((given: any) => { let real: any; Object.defineProperty(window, 'ShorashimStore', { configurable: true, get: () => real, set: v => { real = Object.assign({}, v, { readPictures: async () => { const P = (window as any).ShorashimPics, out: any = {}; for (const id of Object.keys(given)) out[id] = { url: P.emojiUrl(given[id]) }; return out; } }); } }); (window as any).__prints = 0; window.print = () => { (window as any).__prints++; }; }, pics);
  const LIST = 'c-printlist', bank = JSON.parse(fs.readFileSync('shorashim/revamp/bank.json', 'utf8'));
  const count = (cards: number) => expect(t.locator('#prCount')).toHaveText(cards + (cards === 1 ? ' card, ' : ' cards, ') + Math.ceil(cards / 8) + (cards <= 8 ? ' sheet' : ' sheets') + ' of paper');
  const range = async (a: number | string, b: number | string) => { await t.locator('#prFrom').fill(String(a)); await t.locator('#prTo').fill(String(b)); await t.locator('#prRange').click(); };
  const go = async () => { const was = await t.evaluate(() => (window as any).__prints); await t.locator('#prGo').click(); await expect.poll(() => t.evaluate(() => (window as any).__prints), { timeout: 60000 }).toBe(was + 1); const r = await printed(t); expect(r.bad).toEqual([]); return r; };
  const listIds = async (cards: number) => { while (await t.locator('#prMore').count()) await t.locator('#prMore').click(); const ids = await t.locator('#prList .prword').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.id!)); expect(ids.length).toBe(cards); return ids; };
  try {
    await signInAdult(t, teacherAccount, SITE); await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + C, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await t.evaluate(async ([cls, id, es]: any) => { const w = window as any; await w.ShorashimStore.writeList(w.firebase.database(), 'b3-2026', cls, id, { name: 'My list', updatedAt: Date.now(), words: Object.fromEntries(es.map((e: any, i: number) => [e.id, { he: e.he, en: e.en, o: i }])) }); }, [C, LIST, bank.entries.slice(300, 395).reverse()]);
    await t.locator('#cardsLink').click(); await expect(t.locator('#v-print')).toBeVisible();

    // ---- the whole Vocab list: far more than 80
    await t.locator('#prWhat').selectOption('vocab1'); const total = Number(await t.locator('#prTo').inputValue()); expect(total).toBeGreaterThan(600); await t.locator('#prAll').click(); await count(total);
    await expect(t.locator('#prSheets .psheet'), 'only two sheets are on the screen').toHaveCount(4); await expect(t.locator('#printArea .psheet'), 'no pages before Print').toHaveCount(0);
    for (const z of [{ width: 1093, height: 614 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }]) { await t.setViewportSize(z); await expect.poll(() => problems(t), { message: 'print page ' + z.width, timeout: 6000 }).toEqual([]); await shot(t, 'whole-list-' + z.width); }
    await t.locator('#prNext').click(); await expect(t.locator('#prAt')).toHaveText('Sheets 3 to 4 of ' + Math.ceil(total / 8));
    const all = await listIds(total), started = Date.now(), whole = await go(); console.log('whole list: ' + total + ' cards, ' + whole.sheets + ' sheets, ready in ' + (Date.now() - started) + ' ms');
    expect(whole.ids, 'every card once, in the order of the list').toEqual(all); expect(whole.sheets).toBe(Math.ceil(total / 8));

    // ---- the real pages of the printer: two for each sheet, no blank ones
    const pages = async () => { await t.emulateMedia({ media: 'print' }); const pdf = await t.pdf({ preferCSSPageSize: true, printBackground: true }); await t.emulateMedia({ media: null }); return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length; };
    await range(1, 80); await count(80); expect((await go()).ids).toEqual(all.slice(0, 80)); expect(await pages(), '10 sheets are 20 pages').toBe(20);
    await range(81, 160); await count(80); expect((await go()).ids).toEqual(all.slice(80, 160)); await shot(t, 'range-81-to-160');
    await range(77, 97); await count(21); const r = await go(); expect(r.ids).toEqual(all.slice(76, 97)); expect(r.sheets).toBe(3); expect(await pages(), 'the last sheet is not full, and keeps its places').toBe(6);
    await range(5, 5); await count(1); expect((await go()).ids).toEqual([all[4]]);
    for (const [a, b] of [[9, 3], [0, 4], [1, total + 1], ['', 4]]) { await range(a, b); await expect(t.locator('#status')).toContainText('Type two numbers from 1 to ' + total); await count(1); }

    // ---- one short sheet for a real printer: the three cards that used to be cut off, and five more, saved as a file of two pages to try front and back on paper
    const PAPER = ['cv-l2-054', 'cv-l2-173', 'cv-l3-087', 'cv-l1-127', 'cv-l1-200', 'cv-l3-093', 'cv-l3-063', 'cv-l3-062']; await t.locator('#prNone').click(); await listIds(total); for (const id of PAPER) await t.locator(`#prList .prword[data-id="${id}"]`).click(); await count(8); const paper = await go(); expect(paper.ids.slice().sort()).toEqual(PAPER.slice().sort()); expect(paper.sheets).toBe(1); expect(await pages()).toBe(2);
    await t.emulateMedia({ media: 'print' }); await t.pdf({ path: path.join(SHOTS, 'duplex-test-sheet.pdf'), preferCSSPageSize: true, printBackground: true }); await t.emulateMedia({ media: null });

    // ---- parts: each prints its own sheets, the next part is ready by itself, and together they are everything
    await range(1, 170); await expect(t.locator('#prPart')).toBeVisible(); await t.locator('#prPart').selectOption('1'); const got: string[] = [];
    for (const part of [1, 2, 3]) { await expect(t.locator('#prGo')).toHaveText('Print part ' + part); if (part === 2) await shot(t, 'part-2-of-3'); got.push(...(await go()).ids); } expect(got).toEqual(all.slice(0, 170));

    // ---- single words that are not next to each other, and a search
    await t.locator('#prNone').click(); await expect(t.locator('#prGo')).toBeDisabled(); await listIds(total); for (const i of [130, 2, 57]) await t.locator('#prList .prword').nth(i).click(); await count(3); expect((await go()).ids, 'in the order of the list').toEqual([all[2], all[57], all[130]]);
    await t.locator('#prNone').click(); await t.locator('#prFind').fill('to'); const found = Number(await t.locator('#prTo').inputValue()); expect(found).toBeGreaterThan(3); await t.locator('#prAll').click(); await count(found); expect((await go()).ids.length).toBe(found); await range(2, 3); await count(2);

    // ---- a perek in its own order, and the class's own list
    await t.locator('#prWhat').selectOption('p24'); const perek = Number(await t.locator('#prTo').inputValue()); expect(perek).toBeGreaterThan(80); await t.locator('#prNone').click(); await t.locator('#prAll').click(); await count(perek); const order = await listIds(perek); expect((await go()).ids).toEqual(order);
    setSource(C, LIST); await t.goto(SITE + '/shorashim/revamp/index.html?class=' + C + '&open=cards', { waitUntil: 'domcontentloaded' }); await expect(t.locator('#v-print')).toBeVisible();
    await t.locator('#prWhat').selectOption('own'); await t.locator('#prNone').click(); await t.locator('#prAll').click(); const own = await listIds(95); await count(95); expect(new Set(own)).toEqual(new Set(bank.entries.slice(300, 395).map((e: any) => e.id))); expect((await go()).ids, 'the order of the list').toEqual(own); await shot(t, 'class-list-95-cards');
    expect(errors).toEqual([]);
  } finally {
    await ctx.close().catch(() => undefined);
    try { tempClass('delete', C); } catch (e) { console.warn('class delete failed', String(e).slice(0, 200)); }
  }
});
