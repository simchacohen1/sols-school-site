import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials } from './staging-common';
import { openMore, setSource } from './shorashim-nav';
// Shorashim, the Shoresh games (owner 2026-12-22): normal practice asks only about the meaning; the shoresh games are a mode of their own that opens after he
// mastered the words, and never changes a word.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-shoresh-mode-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boyA2 = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA2 || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const STUDENTS = ['test_student_alef2'];   // A2: the other Shorashim specs use A1 (a run may share one class)
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: the page must not scroll down (${r.h} > ${r.ih})`).toBeLessThanOrEqual(r.ih + 1);
  expect(r.w, `${what}: the page must not scroll sideways`).toBeLessThanOrEqual(r.iw + 1);
};
const overlaps = (p: Page) => p.evaluate(() => {
  const els = Array.from(document.querySelectorAll('button, a, select, input, h1, h2, .knowhelp, .status')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden');
  }) as HTMLElement[];
  const bad: string[] = [];
  // only the visible part counts
  const seen = (e: HTMLElement) => { const r = e.getBoundingClientRect(), g = e.closest('.p2grid')?.getBoundingClientRect(); return { left: r.left, right: r.right, top: g ? Math.max(r.top, g.top) : r.top, bottom: g ? Math.min(r.bottom, g.bottom) : r.bottom }; };
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    const x = seen(a), y = seen(b);
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 1 && h > 1) bad.push((a.className || a.tagName) + ' / ' + (b.className || b.tagName));
  }
  return bad;
});
async function signInBoy(p: Page, acct: { name: string; passcode: string }, cls: string) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(acct.name);
  await p.locator('#classPinInput').fill(acct.passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + cls.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const SHORESH = ['findshoresh', 'spotwords'];
/* plays until `questions` were seen or the round is over; taps anything, so some answers are right and some wrong. Returns the games that came up. */
async function play(p: Page, questions: number, onGame?: (g: string) => Promise<void>) {
  const games: string[] = []; let last = '';
  for (let i = 0; i < 1500 && games.length < questions; i++) {
    await p.waitForTimeout(120);
    if (await p.locator('#v-done:not(.hidden)').count()) return { games, over: true };
    for (const id of ['#v-meet:not(.hidden) #meetGo', '#v-review:not(.hidden) #rvSkip', '#v-levelup:not(.hidden) #luGo', '#nextBtn:not(.hidden)']) if (await p.locator(id).count()) { await p.locator(id).click({ timeout: 2000 }).catch(() => undefined); break; }
    if (!(await p.locator('#v-q:not(.hidden)').count())) continue;
    const g = (await p.locator('#v-q').getAttribute('data-game')) || '', at = (await p.locator('#roundNo').innerText()) + (await p.locator('#qCount').innerText()) + g;
    if (at !== last) { last = at; games.push(g); if (onGame) await onGame(g); }
    if (g === 'trace') { await p.locator('#skipBtn').click({ timeout: 2000 }).catch(() => undefined); continue; }
    if (g === 'drag') {   // tap a word, then its own meaning
      await p.evaluate(() => { const w = document.querySelector('#gameBoard .ddword:not(.gone)') as HTMLElement | null; if (w) { w.click(); (document.querySelector('#gameBoard .ddslot[data-id="' + w.dataset.id + '"] .ddplace') as HTMLElement).click(); } });
      continue;
    }
    await p.evaluate(() => { const all = Array.from(document.querySelectorAll('#choices .choice:not([disabled]), #matchBoard .choice:not(.done):not([disabled]), #gameBoard .choice:not([disabled]), #gameBoard .target:not([disabled]), #gameBoard .tfyes, #gameBoard [data-bi], #gameBoard .mc.down, #gameBoard #spotCheck:not([disabled])')) as HTMLElement[]; if (all.length) all[Math.floor(Math.random() * all.length)].click(); });
  }
  return { games, over: false };
}

test('normal practice is only about the meaning; the Shoresh games open after mastery and never change a word', async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORESH-MODE'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shoresh-mode', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const json = async (f: string) => (await fetch(SITE + '/shorashim/revamp/' + f + '?v=' + Date.now())).json();
  const perek: string[] = (await json('perakim.json')).perakim['23'], bank = await json('bank.json');
  const s = await ctx.newPage(), errors: string[] = []; s.on('pageerror', e => errors.push(String(e)));
  // his own saved words, written and read by his own sign-in, the way the page does it
  const mine = (fn: string, arg: any = null) => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return 'ok'; }
    if (f === 'start') { await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return 'ok'; }
    if (f === 'master') { const m: any = {}; a.forEach((x: string) => { m[x] = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 2 }, due: '2099-01-01' }); }); await store.saveWords(m); return 'ok'; }
    if (f === 'learn') { const m: any = {}; a.forEach((x: string) => { m[x] = E.newWord('2026-12-01'); }); await store.saveWords(m); return 'ok'; }
    const d = await store.load(); return JSON.stringify(f === 'points' ? (d.points && d.points.total) || 0 : d.words || {}, null, 0);
  }, [fn, arg, CLASS, STUDENTS[0]]);
  const open = async () => { await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const toPerek = async () => { setSource(CLASS, 'c-perek23'); await open(); await expect(s.locator('#lvlTag')).toHaveText('Perek 23'); };
  const toPath = async () => { setSource(CLASS, 'vocab1'); await open(); };
  const btn = s.locator('#shoreshBtn'), sizes = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 650 }, { width: 1024, height: 768 }];
  const fits = async (what: string) => {
    for (const z of sizes) { await s.setViewportSize(z); await s.waitForTimeout(600); const w = `${what}-${z.width}x${z.height}`; await noScroll(s, w); await expect.poll(() => overlaps(s), { message: 'nothing overlaps: ' + w, timeout: 6000 }).toEqual([]); await shot(s, w); }
    await s.setViewportSize(sizes[0]);
  };
  try {
    await signInBoy(s, boyA2!, CLASS);
    await toPath(); await mine('clean'); await mine('start'); await open();

    // ---- My Path, still learning: the button is closed and says how many words are left
    await expect(btn).toHaveText('🔒 Shoresh games 20 words to go');   // Level 1 has no shoresh words, so it opens after Level 2
    await openMore(s); await fits('my-path-closed');
    await openMore(s); await btn.click(); await expect(s.locator('#status')).toHaveText('🔒 Master 20 more words to open it.'); expect(await s.locator('#status').evaluate(e => e.scrollWidth - e.clientWidth), 'the message is not cut off').toBeLessThanOrEqual(1); await expect(s.locator('#v-more')).toBeVisible();

    // ---- normal practice on My Path and on a perek: words that HAVE a shoresh, and still never a shoresh game
    const normal: string[] = [];
    for (const [where, ids, go] of [['my-path', bank.levels[2].ids, toPath], ['perek', perek.slice(0, 12), toPerek]] as [string, string[], () => Promise<void>][]) {
      await mine('clean'); await mine('learn', ids); await go();
      await s.locator('#startBtn').click();
      for (let r = 0; r < 4; r++) {
        const { games } = await play(s, 12, async g => { if (r === 0 && normal.length < 1) await shot(s, 'normal-practice-' + where + '-' + g); });
        normal.push(...games); expect(games.filter(g => SHORESH.includes(g)), where + ': no shoresh game in normal practice').toEqual([]);
        if (await s.locator('#v-done:not(.hidden)').count()) await s.locator('#moreBtn').click();
      }
      const kinds = Object.values(JSON.parse(await mine('words'))).flatMap((w: any) => [...Object.keys(w.right || {}), ...Object.keys(w.wrong || {})]);
      expect(kinds.length, where + ': answers were saved').toBeGreaterThan(5);
      expect(kinds.filter(k => !['heb_to_meaning', 'meaning_to_heb', 'match', 'odd_one_out', 'trace', 'flash'].includes(k)), where + ': only the meaning types are saved').toEqual([]);
    }
    expect(normal.length, 'enough questions were seen').toBeGreaterThan(50);
    console.log('normal practice: ' + normal.length + ' questions, games: ' + [...new Set(normal)].sort().join(', '));

    // ---- a perek: one word left keeps it closed; the last word opens it
    await open(); await mine('clean'); await mine('master', perek.slice(1)); await toPerek();
    await expect(btn).toHaveText('🔒 Shoresh games 1 word to go');
    await openMore(s); await fits('perek-23-closed-one-word-left');
    await openMore(s); await btn.click(); await expect(s.locator('#status')).toHaveText('🔒 Master 1 more word to open it.'); expect(await s.locator('#status').evaluate(e => e.scrollWidth - e.clientWidth), 'the message is not cut off').toBeLessThanOrEqual(1); await shot(s, 'perek-23-closed-tapped');
    await mine('master', perek.slice(0, 1)); await toPerek();
    await expect(btn).toHaveText('🔍 Shoresh games'); await openMore(s); await fits('perek-23-open-every-word-mastered');

    // ---- the Shoresh games: Find the shoresh, then Spot the words; points only, his words stay exactly as they were
    const before = await mine('words'), pts = Number(await mine('points')), shown = new Set<string>();
    await openMore(s); await btn.click(); await expect(s.locator('#v-meet')).toBeVisible({ timeout: 20000 }); await shot(s, 'shoresh-games-meet-the-shoresh');
    const { games, over } = await play(s, 99, async g => { if (!shown.has(g)) { shown.add(g); await s.waitForTimeout(500); expect(await overlaps(s), g).toEqual([]); await shot(s, 'shoresh-games-' + g); } });
    expect(over, 'the round ends by itself').toBe(true);
    expect(games).toEqual([...Array(5).fill('findshoresh'), ...Array(5).fill('spotwords')]);
    await shot(s, 'shoresh-games-finished');
    expect(await mine('words'), 'right or wrong, no word changed').toBe(before);
    expect(Number(await mine('points')), 'he earned points').toBeGreaterThan(pts);
    await s.locator('#finishBtn').click(); await expect(btn).toHaveText('🔍 Shoresh games');

    // ---- My Path: opens after his first finished level that has shoresh words
    await mine('clean'); await mine('master', bank.levels[0].ids); await toPath(); await expect(btn).toHaveText('🔒 Shoresh games 10 words to go');
    await mine('master', bank.levels[1].ids); await open(); await expect(btn).toHaveText('🔍 Shoresh games'); await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '5');
    await openMore(s); await fits('my-path-open-after-level-2');
    await openMore(s); await btn.click(); const path2 = await play(s, 99); expect(path2.over).toBe(true); expect(path2.games).toEqual(['findshoresh', 'findshoresh', 'spotwords', 'spotwords']);   // Level 2 has 2 shoresh words
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    await mine('clean').catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await ctx.close().catch(() => undefined);
  }
});
