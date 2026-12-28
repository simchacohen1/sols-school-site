import { test, expect, type Page } from '@playwright/test';
import Lists from '../shorashim/revamp/lists.js';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore, setSource } from './shorashim-nav';
// Owner 2026-12-23, from the class transcripts: tracing refused a boy who starts on the printed 1; the level test kept boys low and an unfinished one cost a try;
// a perek always began at Level 1; five match boards in a row; "75 mastered" was read as a level.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-level-fixes-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = (name: string) => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === name);
const boyA1 = boy('Test Student A1') || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF'), boyA2 = boy('Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA1 || !boyA2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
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
/* Answers the test: right on every word below level `below`, "Not sure" from there on. Returns the levels that were asked. */
async function takeTest(p: Page, bank: any, below: number, shotName?: string) {
  const byHe = new Map<string, any>(bank.entries.map((e: any) => [e.he, e])), levels: number[] = [];
  for (let i = 0; i < 130; i++) {
    await p.waitForFunction(() => !!document.querySelector('#v-pdone:not(.hidden)') || (!!document.querySelector('#v-q:not(.hidden)') && !!document.querySelector('#choices .choice:not([disabled])')), null, { timeout: 20000 });
    if (await p.locator('#v-pdone:not(.hidden)').count()) break;
    const he = await p.locator('#qPrompt .he').allTextContents(), en = await p.locator('#qPrompt .en').allTextContents(), labels = await p.locator('#choices .choice').allTextContents();
    const answer = he[0] ? byHe.get(he[0])?.en : labels.find(l => byHe.get(l)?.en === en[0]), word = he[0] ? byHe.get(he[0]) : byHe.get(answer as string);
    expect(word, 'the word on screen is one of the list').toBeTruthy();
    const level = bank.levels.findIndex((l: any) => l.ids.includes(word.id)) + 1; levels.push(level);
    if (i === 1 && shotName) { await noScroll(p, 'test question'); await shot(p, shotName); }
    if (level < below) await p.locator('#choices .choice').nth(labels.indexOf(answer as string)).click(); else await p.locator('#unsureBtn').click();
    await p.waitForTimeout(500);
  }
  await expect(p.locator('#v-pdone')).toBeVisible({ timeout: 20000 });
  return levels;
}

test('tracing, matching, finishing a test later, a perek check, and the words-mastered line', async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-FIXES'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-fixes', '--student', A1, '--teacher', teacherAccount.uid);
  const [sCtx, ownerCtx] = await Promise.all([1, 2].map(() => browser.newContext({ viewport: { width: 1366, height: 768 } })));
  const bank = Lists.halves(await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json());
  const o = await ownerCtx.newPage(); await signInAdult(o, ownerAccount, SITE); await o.goto(SITE + '/', { waitUntil: 'load' });
  await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 }); await o.waitForTimeout(1000);
  const root = `shorashimPath/b3-2026/${CLASS}/students/${A1}`;
  const db = (f: 'set' | 'get' | 'remove', data?: any) => o.evaluate(async ([fn, p, d]: any) => { const r = (window as any).firebase.database().ref(p); if (fn === 'set') return void await r.set(d); if (fn === 'remove') return void await r.remove(); return (await r.once('value')).val(); }, [f, root, data] as any);
  const later = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10), words: any = {};
  const word = (s: string, more: any = {}) => ({ s, right: {}, wrong: {}, rightDays: ['2026-12-01'], sp: 0, recheck: 0, due: '2026-12-02', gap: 1, first: '2026-12-01', last: '2026-12-01', recent: [], ...more });
  bank.levels.slice(0, 20).flatMap((l: any) => l.ids).forEach((id: string) => { words[id] = word('mastered', { sp: 4, gap: 30, due: later, m: 3, masteredOn: '2026-12-01' }); });
  bank.levels[20].ids.forEach((id: string) => { words[id] = word('learning', { due: '2026-12-01' }); });
  const s = await sCtx.newPage(), errors: string[] = []; s.on('pageerror', e => errors.push(String(e)));
  const play = async (game: string) => {   // the next round is only this game
    await openShorashim(s); await s.evaluate(g => { (window as any).ShorashimRounds.planRound = () => [{ game: g, n: 1 }]; }, game);
    await s.locator('#startBtn').click(); const skip = s.locator('#rvSkip');
    await expect.poll(async () => { if (await skip.isVisible()) await skip.click().catch(() => undefined); return s.locator('#v-q:not(.hidden)').getAttribute('data-game', { timeout: 500 }).catch(() => ''); }, { timeout: 30000 }).toBe(game);
  };
  try {
    setSource(CLASS, 'vocab1'); await db('set', { profile: { start: 1, startBy: "test", placedAt: 1790000000000, level: 11, openLevels: [11], completed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, points: { total: 500 }, words });
    await signInBoy(s, boyA1!, CLASS); await openShorashim(s);

    // ---- the total is said in words, and his level is something else
    const total = Object.values(words).filter((x: any) => x.s === 'mastered').length;
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '21'); await expect(s.locator('#mwTotal')).toHaveText(`${total} words mastered in all`);
    await openMore(s);
    for (const size of SIZES) { await s.setViewportSize(size); await s.waitForTimeout(400); await noScroll(s, `home ${size.width}`); expect(await overlaps(s), `home ${size.width}`).toEqual([]); await expect(s.locator('#mwTotal')).toBeVisible(); }
    await s.setViewportSize({ width: 1366, height: 768 }); await shot(s, 'home-words-mastered-in-all');

    // ---- tracing: every stroke is begun right on its printed number
    await play('trace'); await s.waitForFunction(() => !!(window as any).__shorashimTrace); await shot(s, 'tracing-numbers-on-the-line');
    const strokes: { x: number; y: number }[][] = await s.evaluate(() => {
      const t = (window as any).__shorashimTrace, r = document.getElementById('trInk')!.getBoundingClientRect(), at = (q: any) => ({ x: r.left + q.x * r.width / t.width, y: r.top + q.y * r.height / t.height });
      return t.guides.flatMap((g: any) => g.strokes.map((k: any) => { const i = k.path.findIndex((p: any) => Math.hypot(p.x - k.badge.x, p.y - k.badge.y) < 1); return [k.badge, ...k.path.slice(Math.max(0, i)).filter((_: any, j: number, a: any[]) => j % 3 === 0 || j === a.length - 1)].map(at); }));
    });
    for (const k of strokes) { await s.mouse.move(k[0].x, k[0].y); await s.mouse.down(); for (const q of k) await s.mouse.move(q.x, q.y, { steps: 2 }); await s.mouse.up(); await expect(s.locator('#trMsg')).not.toHaveClass(/wrong/); }
    await expect(s.locator('#trMsg')).toContainText('Traced every letter'); await shot(s, 'tracing-accepted');

    // ---- matching: one board is the whole game, and every pair he has met is credited
    await play('match'); await expect(s.locator('#qCount')).toHaveText('One board'); const was: any = await db('get');
    const met = await s.locator('#matchHe .choice').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.k!)); await shot(s, 'match-one-board');
    for (const id of met) { await s.locator(`#matchHe .choice[data-k="${id}"]`).click(); await s.locator(`#matchEn .choice[data-k="${id}"]`).click(); }
    await expect(s.locator('#v-done')).toBeVisible({ timeout: 20000 }); await shot(s, 'match-round-is-over-after-one-board');
    const sum = (r: any) => Object.values(r || {}).reduce((t: number, x: any) => t + Number(x), 0) as number;
    await expect.poll(async () => { const now: any = await db('get'); return met.filter(id => was.words[id]).every(id => sum(now.words[id].right) === sum(was.words[id].right) + 1); }, { timeout: 15000 }).toBe(true);
    expect(met.filter(id => was.words[id]).length, 'more than the one word was credited').toBeGreaterThan(1);

    // ---- he starts a test, the page closes, he goes on from the same word and it is still the same try
    await openShorashim(s); await openMore(s); await s.locator('#retestBtn').click(); await expect(s.locator('#rintroRule')).toContainText('You can do this 3 more times today.'); await s.locator('#rstartBtn').click();
    for (let i = 0; i < 3; i++) { await s.waitForFunction(k => document.querySelector('#qCount')!.textContent === 'Word check: word ' + (k + 1) && !(document.querySelector('#unsureBtn') as HTMLButtonElement).disabled, i); await s.locator('#unsureBtn').click(); await s.waitForTimeout(450); }
    await openShorashim(s); await expect(s.locator('#retestTxt')).toHaveText('Finish my check'); await shot(s, 'unfinished-test-can-be-finished');
    await openMore(s); await s.locator('#retestBtn').click(); await expect(s.locator('#rintroRule')).toContainText('You already answered 3 words.'); await noScroll(s, 'go on'); await shot(s, 'go-on-with-the-same-test');
    await s.locator('#rstartBtn').click(); await expect(s.locator('#qCount')).toHaveText('Word check: word 4');
    // he missed his own level (3 not sure), and still goes up: he knows everything below level 45
    const asked = await takeTest(s, bank, 45); expect(asked).toContain(23);
    await expect(s.locator('#pdoneText')).toContainText('You skipped ahead!'); await shot(s, 'second-chance-moved-up'); await s.locator('#pgoBtn').click(); await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '45');
    await openMore(s); await s.locator('#retestBtn').click(); await expect(s.locator('#rintroRule'), 'one try used, not two').toContainText('You can do this 2 more times today.'); await s.locator('#rbackBtn').click();

    // ---- a perek: he checks what he knows and does not begin at Level 1; My Path stays as it was
    const openPerek = async () => { setSource(CLASS, 'c-perek23'); await openShorashim(s); await expect(s.locator('#lvlTag')).toHaveText('Perek 23'); };
    await openPerek(); const first = Number(await s.locator('#lvlTag').getAttribute('data-level')); expect(first, 'only the words he already mastered count').toBeLessThan(4); await expect(s.locator('#retestTxt')).toHaveText('Check what I know'); await noScroll(s, 'perek'); expect(await overlaps(s), 'perek').toEqual([]); await shot(s, 'perek-check-what-i-know');
    await openMore(s); await s.locator('#retestBtn').click(); await expect(s.locator('#rintroTitle')).toHaveText('Check what I know in Perek 23'); await s.locator('#rstartBtn').click();
    const data = await (await fetch(SITE + '/shorashim/revamp/perakim.json?v=' + Date.now())).json(), pbank = Lists.perekBank(data, '23', bank.entries);
    await takeTest(s, pbank, 9); await expect(s.locator('#pdoneText')).toContainText('You skipped ahead!'); await shot(s, 'perek-moved-up'); await s.locator('#pgoBtn').click();
    const lv = (await s.locator('#lvlTag').getAttribute('data-level'))!; expect(Number(lv)).toBeGreaterThanOrEqual(9); await expect(s.locator('#retestTxt')).toHaveText('Checked today');
    setSource(CLASS, 'vocab1'); await openShorashim(s); await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '45'); await openPerek(); await expect(s.locator('#lvlTag'), 'kept after he comes back').toHaveAttribute('data-level', lv); await shot(s, 'perek-level-is-remembered');
    expect(errors).toEqual([]);
  } finally {
    await db('remove').catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([sCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
