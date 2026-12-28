import { test, expect, type Page } from '@playwright/test';
import Lists from '../shorashim/revamp/lists.js';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore } from './shorashim-nav';
// Owner 2026-12-24: timed matching, an extra game. 6, 9 or 12 pairs of his own words against the clock; his best time is really saved (live rules), a slower one
// never replaces it (also from a second computer), and no word, point or level changes. A teacher demo saves nothing.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-timed-matching-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = (name: string) => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === name);
const boyA1 = boy('Test Student A1') || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF'), boyA2 = boy('Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA1 || !boyA2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
const A1 = 'test_student_alef', A2 = 'test_student_alef2';
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const SIZES = [{ width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1366, height: 768 }];
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: no scrolling down`).toBeLessThanOrEqual(r.ih + 1); expect(r.w, `${what}: no scrolling sideways`).toBeLessThanOrEqual(r.iw + 1);
};
const overlaps = (p: Page) => p.evaluate(() => {
  const els = (Array.from(document.querySelectorAll('main button, main select, main h2, main p, main .tile, main .lvmap, main td, main th, .tab, header h1')) as HTMLElement[]).filter(e => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !e.closest('.hidden') && getComputedStyle(e).visibility !== 'hidden'; });
  const bad: string[] = [];
  // a table row scrolled out of its own box is not on screen, and the sticky header sits over the rows by design: only its visible part counts
  const seen = (e: HTMLElement) => { const r = e.getBoundingClientRect(), g = e.closest('.scrollbox')?.getBoundingClientRect(); return { left: r.left, right: r.right, top: g ? Math.max(r.top, g.top) : r.top, bottom: g ? Math.min(r.bottom, g.bottom) : r.bottom }; };
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    const x = seen(a), y = seen(b), w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 2 && h > 2) bad.push((a.id || a.className || a.tagName) + ' / ' + (b.id || b.className || b.tagName));
  }
  return bad;
});
async function signInBoy(p: Page, acct: { name: string; passcode: string }, cls: string, site = SITE) {
  await p.goto(site + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(acct.name);
  await p.locator('#classPinInput').fill(acct.passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + cls.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const openShorashim = async (p: Page) => { await p.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home')).toBeVisible({ timeout: 45000 }); };
/* Matches the whole board the way a boy does: a Hebrew word, then its meaning. */
async function matchAll(p: Page, bank: any) {
  const meaning = new Map<string, string>(bank.entries.map((e: any) => [e.he, String(e.en).trim().toLowerCase()]));
  for (let i = 0; i < 13; i++) {
    const he = p.locator('#pairBoard .paircard.he:not(.gone)').first(); if (!await he.count()) return;
    const want = meaning.get((await he.textContent())!), en = await p.locator('#pairBoard .paircard.en').evaluateAll(els => els.map(e => e.classList.contains('gone') ? '' : e.textContent!.trim().toLowerCase()));
    await he.click(); await p.locator('#pairBoard .paircard.en').nth(en.indexOf(want!)).click();
  }
}
/* Everything a page sends to the database that writes under shorashimPath (Firebase's "p" = set and "m" = update; a transaction is a "p" too). */
const pathWrites = (p: Page) => { const sent: string[] = []; p.on('websocket', ws => { let part = ''; ws.on('framesent', f => { const x = String(f.payload); part = x.startsWith('{') ? x : part + x; if (/"a":"[pm]"/.test(part) && part.includes('shorashimPath')) { sent.push(part.slice(0, 200)); part = ''; } }); }); return sent; };
const openSizes = async (p: Page) => { await openMore(p); await p.locator('#extraBtn').click(); await p.locator('#pairsBtn').click(); await expect(p.locator('#v-matchpick')).toBeVisible(); };

test('timed matching: his own words, the clock, a best time that is really saved, and nothing else changes', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-MATCHING'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-matching', '--student', A1, '--student', A2, '--teacher', teacherAccount.uid);
  const [sCtx, s2Ctx, bCtx, tCtx, ownerCtx] = await Promise.all([1, 2, 3, 4, 5].map(() => browser.newContext({ viewport: { width: 1366, height: 768 } })));
  const bank = Lists.halves(await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json());
  const o = await ownerCtx.newPage(); await signInAdult(o, ownerAccount, SITE); await o.goto(SITE + '/', { waitUntil: 'load' });
  await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 }); await o.waitForTimeout(1000);
  const root = (id: string) => `shorashimPath/b3-2026/${CLASS}/students/${id}`;
  const db = (f: 'set' | 'get' | 'remove', p: string, data?: any): Promise<any> => o.evaluate(async ([fn, at, d]: any) => { const r = (window as any).firebase.database().ref(at); if (fn === 'set') return void await r.set(d); if (fn === 'remove') return void await r.remove(); return (await r.once('value')).val(); }, [f, p, data]);
  const later = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  const word = (s: string, more: any = {}) => ({ s, right: { heb_to_meaning: 2 }, wrong: {}, rightDays: ['2026-12-01'], sp: 0, recheck: 0, due: '2026-12-02', gap: 1, first: '2026-12-01', last: '2026-12-01', recent: [], ...more });
  const seed = (n: number) => ({ profile: { start: 1, startBy: 'test', placedAt: 1790000000000, level: 1 }, points: { total: 500 }, words: Object.fromEntries(bank.levels.slice(0, 8).flatMap((l: any) => l.ids).slice(0, n).map((id: string, i: number) => [id, i % 2 ? word('learning') : word('mastered', { sp: 4, gap: 30, due: later, m: 3, masteredOn: '2026-12-01' })])) });
  const NOT = bank.entries.filter((e: any) => String(e.en).trim().toLowerCase() === 'not').slice(0, 3).map((e: any) => e.id); expect(NOT.length, 'three words that all mean "not"').toBe(3);
  const seven = [...NOT, ...bank.levels.slice(0, 8).flatMap((l: any) => l.ids).filter((id: string) => !NOT.includes(id)).slice(0, 4)];   // 6 of these 7 always hold two words with the same meaning
  const s = await sCtx.newPage(), errors: string[] = []; s.on('pageerror', e => errors.push(String(e))); const boyWrites = pathWrites(s);
  try {
    await db('set', root(A1), seed(30)); await db('set', root(A2), { ...seed(1), words: Object.fromEntries(seven.map((id: string) => [id, word('learning')])) });
    await signInBoy(s, boyA1!, CLASS); await openShorashim(s);
    const same = async () => { const x: any = await db('get', root(A1)); return JSON.stringify([x.words, x.points.total, x.profile.level, x.profile.completed]); }, before = await same();
    const best = () => db('get', root(A1) + '/points/unlocked/best:match-12');

    // ---- the menu, the sizes, and 24 cards on every screen
    await openMore(s); await s.locator('#extraBtn').click(); await expect(s.locator('#pairsBtn')).toBeVisible(); await noScroll(s, 'extra games'); await shot(s, 'extra-games-menu'); await s.locator('#pairsBtn').click();
    for (const n of [6, 9, 12]) await expect(s.locator(`.pairn[data-n="${n}"]`)).toBeEnabled();
    await noScroll(s, 'sizes'); expect(await overlaps(s), 'sizes').toEqual([]); await shot(s, 'choose-6-9-or-12-pairs');
    await s.locator('.pairn[data-n="12"]').click(); await expect(s.locator('#pairBoard .paircard')).toHaveCount(24);
    const own = new Set(Object.keys(seed(30).words).map(id => bank.entries.find((e: any) => e.id === id).he)), shown = await s.locator('#pairBoard .paircard.he').allTextContents();
    expect(shown.filter(h => !own.has(h)), 'only words he already met').toEqual([]);
    for (const size of SIZES) { await s.setViewportSize(size); await s.waitForTimeout(400); await noScroll(s, `12 pairs ${size.width}`); expect(await overlaps(s), `12 pairs ${size.width}`).toEqual([]); }
    await s.locator('#pairBoard .paircard.he').first().click(); await shot(s, 'twelve-pairs-one-word-tapped');
    await s.locator('#pairBoard .paircard.he').first().click(); await s.waitForTimeout(6000);   // a slow first game, so the next one is surely faster
    await matchAll(s, bank); await expect(s.locator('#pairTitle')).toHaveText('🏆 New record!'); await noScroll(s, 'finished'); expect(await overlaps(s), 'finished').toEqual([]); await shot(s, 'first-time-new-record');
    await expect.poll(best, { timeout: 15000 }).toBeGreaterThan(0); const first = await best();

    // ---- a faster game is a new record, a slower one is not
    await s.locator('#pairAgain').click(); await matchAll(s, bank); await expect(s.locator('#pairTitle')).toHaveText('🏆 New record!'); await expect(s.locator('#pairBest')).toContainText('Your old best time was');
    await expect.poll(best, { timeout: 15000 }).toBeLessThan(first); const second = await best(); await shot(s, 'faster-new-record');
    await s.locator('#pairAgain').click(); await s.waitForTimeout(second * 100 + 1500); await matchAll(s, bank); await expect(s.locator('#pairTitle')).toHaveText('Nice work!'); await expect(s.locator('#pairBest')).toContainText('Your best time:'); await s.waitForTimeout(1500); expect(await best()).toBe(second); await shot(s, 'slower-keeps-the-best-time');

    // ---- 6 and 9 pairs are played and saved too, each with its own best time; after a refresh all three are still there
    for (const n of [6, 9]) {
      await s.locator('#pairOther').click(); await s.locator(`.pairn[data-n="${n}"]`).click(); await expect(s.locator('#pairBoard .paircard')).toHaveCount(n * 2); await noScroll(s, `${n} pairs`); expect(await overlaps(s), `${n} pairs`).toEqual([]); await shot(s, `${n}-pairs`);
      await matchAll(s, bank); await expect(s.locator('#pairTitle')).toHaveText('🏆 New record!'); await expect.poll(() => db('get', root(A1) + '/points/unlocked/best:match-' + n), { timeout: 15000 }).toBeGreaterThan(0);
    }
    expect(await best(), 'the 12 pairs time is its own').toBe(second); expect(boyWrites.length, 'a boy\'s saves are seen by the same watch the teacher demo gets').toBeGreaterThan(0);
    await openShorashim(s); await openSizes(s); for (const n of [6, 9, 12]) await expect(s.locator(`.pairn[data-n="${n}"]`)).toContainText('🏆'); await shot(s, 'after-a-refresh-all-best-times-are-there');

    // ---- the best time is there after he opens the page again, and a better one from another computer is not lost
    await db('set', root(A1) + '/points/unlocked/best:match-12', 6000);   // the second computer opens with an old, slow time (10 minutes); the fast one below comes after it
    const s2 = await s2Ctx.newPage(); await signInBoy(s2, boyA1!, CLASS); await openShorashim(s2); await openSizes(s2); await expect(s2.locator('.pairn[data-n="12"]')).toContainText('🏆'); await shot(s2, 'best-time-on-the-second-computer');
    await db('set', root(A1) + '/points/unlocked/best:match-12', 1);
    await s2.locator('.pairn[data-n="12"]').click(); await matchAll(s2, bank); await expect(s2.locator('#pairTitle')).toHaveText('Nice work!', { timeout: 15000 }); await expect(s2.locator('#pairBest')).toHaveText('Your best time: 0:00.1'); expect(await best()).toBe(1);
    expect(await same(), 'no word, point or level changed').toBe(before);

    // ---- a boy with only 7 words: 6 pairs is open, and the others say how many more words he needs
    const b = await bCtx.newPage(); await signInBoy(b, boyA2!, CLASS); await openShorashim(b); await openSizes(b);
    await expect(b.locator('.pairn[data-n="6"]')).toBeEnabled(); await expect(b.locator('.pairn[data-n="9"]')).toBeDisabled(); await expect(b.locator('.pairn[data-n="9"]')).toContainText('2 more words'); await expect(b.locator('.pairn[data-n="12"]')).toContainText('5 more words'); await shot(b, 'a-boy-with-seven-words');
    // two different words with the same meaning: the first one is matched to the OTHER one's card, and both are accepted
    const words2 = JSON.stringify((await db('get', root(A2))).words);
    await b.evaluate(() => { const M = (window as any).ShorashimMatch, make = M.cards; M.cards = (...a: any[]) => ((window as any).__cards = make(...a)); });
    await b.locator('.pairn[data-n="6"]').click(); await expect(b.locator('#pairBoard .paircard')).toHaveCount(12);
    const cards: any[] = await b.evaluate(() => (window as any).__cards), twin = cards.filter(c => c.lang === 'he' && c.en === 'not'), card = (key: string) => b.locator('#pairBoard .paircard').nth(cards.findIndex(c => c.key === key)); expect(twin.length).toBeGreaterThan(1);
    await card('h' + twin[0].id).click(); await card('e' + twin[1].id).click(); await expect(b.locator('#pairCount')).toHaveText('1 of 6 matched'); await expect(b.locator('#pairBoard .no')).toHaveCount(0);
    await matchAll(b, bank); await expect(b.locator('#pairTitle')).toHaveText('🏆 New record!'); expect(JSON.stringify((await db('get', root(A2))).words), 'his words did not change').toBe(words2);

    // ---- the teacher's demo opens the menu and saves nothing
    const t = await tCtx.newPage(); t.setDefaultTimeout(45000); await signInAdult(t, teacherAccount, SITE);
    await t.goto(`${SITE}/shorashim/revamp/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const mine = t.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true }); await mine.or(t.locator('#v-home')).first().waitFor({ state: 'visible' }); if (await mine.isVisible()) await mine.click();   // he teaches several classes
    await expect(t.locator('#v-home')).toBeVisible({ timeout: 45000 }); await openMore(t); await t.locator('#extraBtn').click(); await expect(t.locator('#v-extra')).toBeVisible(); await noScroll(t, 'teacher demo');
    await expect(t.locator('#pairsBtn'), 'the demo has no words of its own yet').toBeDisabled(); await shot(t, 'teacher-demo-menu');
    // the same demo, given words as if a round was played: a whole game, and nothing at all is written
    const d = await tCtx.newPage(); d.setDefaultTimeout(45000); d.on('pageerror', e => errors.push(String(e))); const demoWrites = pathWrites(d);
    await d.addInitScript((words: any) => { let v: any; Object.defineProperty(window, 'ShorashimStore', { configurable: true, get: () => v, set: x => { v = { ...x, forDemo: () => { const o = x.forDemo(); return { ...o, load: async () => ({ ...(await o.load()), words }) }; } }; } }); }, seed(30).words);
    const beforeDemo = JSON.stringify([await db('get', root(A1)), await db('get', root(A2))]);
    await d.goto(`${SITE}/shorashim/revamp/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const mine2 = d.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true }); await mine2.or(d.locator('#v-home')).first().waitFor({ state: 'visible' }); if (await mine2.isVisible()) await mine2.click();
    await expect(d.locator('#v-home')).toBeVisible(); await expect(d.locator('#who')).toHaveText('Teacher demo'); await openSizes(d); await d.locator('.pairn[data-n="6"]').click(); await matchAll(d, bank);
    await expect(d.locator('#v-matchdone')).toBeVisible(); await expect(d.locator('#pairBest')).toHaveText('This is a demo: no time is saved.'); await d.waitForTimeout(2500); await shot(d, 'teacher-demo-no-time-is-saved');
    expect(demoWrites, 'a teacher demo writes nothing').toEqual([]); expect(JSON.stringify([await db('get', root(A1)), await db('get', root(A2))]), 'no boy changed').toBe(beforeDemo);
    expect(errors).toEqual([]);
  } finally {
    for (const id of [A1, A2]) await db('remove', root(id)).catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([sCtx, s2Ctx, bCtx, tCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
