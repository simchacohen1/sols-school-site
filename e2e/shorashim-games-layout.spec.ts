import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import Lists from '../shorashim/revamp/lists.js';
import { BASE, wire } from './helpers/synthetic-site';
import { problems } from './helpers/shorashim-layout';

// Shorashim revamp: EVERY game screen must fit and must not overlap, at 1366x768 and 1280x720.
// Local and synthetic (no Firebase, no network): the real student page runs against an in-memory database, one game at a time
// (the round plan is set to "this game, 3 questions"). Fails when, on any game screen (or the flashcard intro):
//   - two visible texts/buttons/boards sit on top of each other (the Word race Hebrew word on the track, for example),
//   - anything is cut off by the window or by a box that clips it (the race car, the top tabs, the card),
//   - the page, or the page body, needs scrolling.
// Screenshots (named game + size) go to $FTT_SHORASHIM_SHOTS (default staging-results/shorashim-games-shots).
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this layout sweep');

const SIZES = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }];
const GAMES = ['intro', 'mc', 'mc2', 'odd', 'match', 'drag', 'shoot', 'whack', 'race', 'findshoresh', 'spotwords', 'flash', 'trace', 'memory', 'catch', 'truefalse'];
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-games-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const ROOT = path.resolve(__dirname, '..');

/* words the boy is already learning, so every game has what it needs (odd one out needs look-alikes, a shoresh game needs a word with a shoresh, match needs a pool) */
/* the shoresh games are a mode of their own (owner 2026-12-22): he opens them with the Shoresh games button, after his levels are mastered */
const isShoresh = (game: string) => game === 'findshoresh' || game === 'spotwords';
const masteredLevels = (n: number) => { const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8')); return Object.fromEntries(bank.levels.slice(0, n).flatMap((l: any) => l.ids).map((id: string) => [id, { s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 2 }, wrong: {}, rightDays: ['2020-01-01'], recheck: 0, sp: 4, due: '2099-01-01', gap: 30, recent: [], first: '2020-01-01', last: '2020-01-01', lastAct: 'match', m: 1, src: 'new' }])); };
const hasRoot0 = (B: any) => (e: any) => !!B.rootOfItem({ front: e.he, english: e.en });
function seedWords(game: string): string[] {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8'));
  const B = require(path.join(ROOT, 'shorashim', 'shoresh-bank.js'));
  if (game === 'round') { const a: any[] = bank.entries; return Array.from(new Set([...bank.levels[0].ids.slice(0, 6), ...a.filter(hasRoot0(B)).slice(0, 4).map(e => e.id), ...a.filter(e => (e.look && e.look.length) || (e.same && e.same.length)).slice(0, 3).map(e => e.id)])) as string[]; }
  if (game === 'intro') return [];   // a brand-new word: the flashcard intro comes first
  const all: any[] = bank.entries;
  if (isShoresh(game)) return [];   // see setUp
  if (game === 'odd') return all.filter(e => (e.look && e.look.length) || (e.same && e.same.length)).slice(0, 6).map(e => e.id);
  return bank.levels[0].ids.slice(0, 8);
}

/* a picture for every word: the first suggestion of the owner's picture page, as if he had approved it */
function allPics() {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8')), sug = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'picture-suggestions.json'), 'utf8')).words, P = require(path.join(ROOT, 'shorashim', 'revamp', 'pics.js'));
  return Object.fromEntries(bank.entries.map((e: any) => [e.id, { url: P.emojiUrl((sug[e.id]?.p || [])[0]) || P.emojiUrl('⭐'), at: 1 }]));
}

async function setUp(page: Page, context: any, game = '', opts: { words?: Record<string, any>; rounds?: number; met?: string[]; pics?: boolean } = {}) {
  const seeds = seedWords(game);
  if (isShoresh(game)) opts = { ...opts, words: { ...masteredLevels(4), ...(opts.words || {}) } };
  await wire(context, 'student');
  // the two helper scripts the page loads are replaced by what a signed-in boy would have
  await page.route('**/student-class.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FunTorahStudentClass={resolve:async function(){return{classId:"tc",workspaceId:"b3-2026"}}};' }));
  await page.route('**/teacher-account.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.B3TeacherAccountReady=Promise.resolve(null);' }));
  // the teacher's open/close gate and the screen-share script need the real server: here the tool is simply open
  await page.route('**/game-gate.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/activity-share.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.addInitScript(({ ids, words, rounds, met, pics }: { ids: string[]; words: Record<string, any>; rounds: number; met: string[] | null; pics: Record<string, any> | null }) => {
    const w = window as any, mem: Record<string, any> = {};
    localStorage.setItem('shorashimRounds:s1', String(rounds || 0)); if (met) localStorage.setItem('shorashimMet:s1', JSON.stringify(met));
    mem['shorashimPath/b3-2026/tc/settings'] = { enabled: true, listKey: 'vocab1' };
    mem['shorashimPath/b3-2026/tc/students/s1/profile'] = { start: 1, startBy: 'test', placedAt: 1 };
    mem['shorashimPath/b3-2026/tc/students/s1/points'] = { total: 9999, unlocked: {} };
    if (pics) mem['shorashimPictures/approved'] = pics;
    ids.forEach(id => { mem['shorashimPath/b3-2026/tc/students/s1/words/' + id] = { s: 'learning', right: {}, wrong: {}, rightDays: [], recheck: 0, sp: 0, due: '2020-01-01', gap: 1, recent: [], first: '2020-01-01', last: '2020-01-01', lastAct: '', m: 0, src: 'new' }; });
    Object.keys(words || {}).forEach(id => { mem['shorashimPath/b3-2026/tc/students/s1/words/' + id] = words[id]; });   // after the plain seeds, so these win
    const get = (p: string) => p.split('/').filter(Boolean).reduce((o: any, k: string) => (o == null ? o : o[k]), (() => { const t: any = {}; Object.keys(mem).forEach(k => { let o = t; const ps = k.split('/'); ps.forEach((s, i) => { if (i === ps.length - 1) o[s] = mem[k]; else o = o[s] = o[s] || {}; }); }); return t; })());
    const snap = (v: any) => ({ val: () => (v === undefined ? null : v), exists: () => v != null, forEach() {}, numChildren: () => 0 });
    const ref = (p: string): any => ({ once: async () => snap(get(p)), set: async (v: any) => { mem[p] = JSON.parse(JSON.stringify(v)); }, update: async (v: any) => { Object.keys(v).forEach(k => { mem[p + '/' + k] = JSON.parse(JSON.stringify(v[k])); }); }, remove: async () => { delete mem[p]; }, transaction: async (fn: any) => { const v = fn(get(p) ?? null); if (v !== undefined) mem[p] = v; return { committed: v !== undefined, snapshot: snap(get(p)) }; }, child: (c: string) => ref(p + '/' + c), on() {}, off() {} });
    w.__mem = mem;   // the in-memory database, for tests that check what was saved
    const fb = w.firebase; const db: any = () => ({ ref: (p?: string) => ref(p || '') });
    db.ServerValue = { TIMESTAMP: 0 }; if (fb) fb.database = db;
    sessionStorage.setItem('b3Games_studentId', 's1'); sessionStorage.setItem('b3Games_studentName', 'Test Student'); sessionStorage.setItem('b3Games_studentClass', 'tc');
  }, { ids: seeds, words: opts.words || {}, rounds: opts.rounds || 0, met: opts.met || null, pics: opts.pics ? allPics() : null });
}


async function toGame(page: Page, game: string, size: { width: number; height: number }) {
  await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
  await page.evaluate(g => { const R = (window as any).ShorashimRounds, real = R.planShoresh; R.planRound = () => [{ game: g === 'intro' ? 'mc' : g, n: 3 }]; R.planShoresh = (w: any, o: any) => real(w, o).filter((x: any) => x.game === g); }, game);
  await page.locator(isShoresh(game) ? '#shoreshBtn' : '#startBtn').click();
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(250);
    if (await page.locator('#v-intro:not(.hidden)').count()) {
      if (!seen.includes('intro')) { seen.push('intro'); await page.waitForTimeout(300); const bad = await problems(page); expect(bad, `flashcard intro at ${size.width}x${size.height}`).toEqual([]); await page.screenshot({ path: path.join(SHOTS, `intro-${size.width}x${size.height}.png`) }); }
      await page.locator('#introBox [data-bi]').last().click(); continue;
    }
    if (await page.locator('#v-meet:not(.hidden)').count()) {   // every new word is met first (the whole batch of 5), and a new shoresh before its game
      if (game === 'intro' && !seen.includes('meet')) { seen.push('meet'); await page.waitForTimeout(300); const bad = await problems(page); expect(bad, `meet a new word at ${size.width}x${size.height}`).toEqual([]); await page.screenshot({ path: path.join(SHOTS, `intro-${size.width}x${size.height}.png`) }); }
      await page.locator('#meetGo').click(); continue;
    }
    if (!(await page.locator('#v-q:not(.hidden)').count())) continue;
    if ((await page.locator('#v-q').getAttribute('data-game')) === (game === 'intro' ? 'mc' : game)) return;
    // another game (the word could not play this one): answer quickly and go on
    await page.evaluate(() => { const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) { b.click(); return; } const c = document.querySelector('#choices .choice:not([disabled]), #gameBoard .choice:not([disabled]), #gameBoard .target:not([disabled])') as HTMLElement | null; if (c) c.click(); });
  }
  throw new Error('the game never came up: ' + game);
}

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}: every game fits and nothing overlaps`, () => {
    test('home screen', async ({ context, page }) => {
      await page.setViewportSize(size); await setUp(page, context, 'mc');
      await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
      await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 }); await page.waitForTimeout(500);
      const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `home-${size.width}x${size.height}.png`) });
      expect(bad, 'home at ' + size.width + 'x' + size.height + ': ' + bad.join(' | ')).toEqual([]);
    });
    for (const game of GAMES) {
      test(game, async ({ context, page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize(size);
        await setUp(page, context, game);
        await toGame(page, game, size);
        await page.waitForTimeout(game === 'trace' ? 2300 : 700);   // the script font and the first animation frame
        const bad = await problems(page);
        await page.screenshot({ path: path.join(SHOTS, `${game}-${size.width}x${size.height}.png`) });
        expect(bad, `${game} at ${size.width}x${size.height}:\n  ` + bad.join('\n  ')).toEqual([]);
        // after one answer (feedback line, Next button) it still fits
        await page.evaluate(() => { const c = document.querySelector('#choices .choice:not([disabled]), #gameBoard .choice:not([disabled]), #gameBoard .tfyes, #gameBoard [data-bi]') as HTMLElement | null; if (c) c.click(); });
        await page.waitForTimeout(400);
        const after = await problems(page);
        expect(after, `${game} after an answer at ${size.width}x${size.height}:\n  ` + after.join('\n  ')).toEqual([]);
      });
    }
  });
}

// Boys' report (16-17 Dec 2026): "Play a round" and the top tabs cut off or on top of each other. The home sized itself by the
// WINDOW height, so a zoomed-in Chromebook, a short window or the homework bar above the page made the left card spill its buttons
// below the screen or over the word tiles. It must fit the room the page really has, at every one of these.
const SHORT = [
  { width: 1093, height: 526, hw: false },   // 1366x768 Chromebook at 125% zoom
  { width: 910, height: 438, hw: false },    // the same at 150%
  { width: 1280, height: 600, hw: false },
  { width: 800, height: 600, hw: false },    // the two cards stay side by side, never on top of each other
  { width: 1366, height: 768, hw: true },
  { width: 1366, height: 600, hw: true },
  { width: 1093, height: 614, hw: true },
  { width: 960, height: 800, hw: true },     // a narrow card: its button words wrap, so it shrinks sooner
  { width: 1920, height: 1080, hw: true },
];
for (const s of SHORT) {
  test(`home fits a short page area: ${s.width}x${s.height}${s.hw ? ' under the homework bar' : ''}`, async ({ context, page }) => {
    await page.setViewportSize({ width: s.width, height: s.height }); await setUp(page, context, 'mc');
    await page.goto(BASE + '/shorashim/revamp/index.html' + (s.hw ? '?hw=a1&hwItem=i1' : ''), { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 }); await page.waitForTimeout(500);
    if (s.hw) await expect(page.locator('#b3-homework-bar')).toBeVisible();
    await page.evaluate(() => document.getElementById('retestBtn')!.classList.remove('hidden'));   // all six buttons
    const bad = await problems(page);
    await page.screenshot({ path: path.join(SHOTS, `home-short-${s.width}x${s.height}${s.hw ? '-hw' : ''}.png`) });
    expect(bad, `home at ${s.width}x${s.height}${s.hw ? ' + homework bar' : ''}: ` + bad.join(' | ')).toEqual([]);
    // the whole Play a round button is on screen, inside its card, below the tabs
    const r = await page.evaluate(() => { const q = (x: string) => document.querySelector(x)!.getBoundingClientRect(); return { b: q('#startBtn'), c: q('.home .start'), t: q('#tabs') }; });
    expect(r.b.top, 'Play a round below the tabs').toBeGreaterThanOrEqual(r.t.bottom);
    expect(r.b.left).toBeGreaterThanOrEqual(r.c.left); expect(r.b.right).toBeLessThanOrEqual(r.c.right); expect(r.b.bottom).toBeLessThanOrEqual(r.c.bottom);
  });
}

test('a real round: 2 game styles, each 5 questions in a row, then the finish screen', async ({ context, page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'round');
  await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
  // the real planner; only plans made of games this test can answer by clicking are used
  await page.evaluate(() => { (window as any).__plan = null; const R = (window as any).ShorashimRounds, f = R.planRound, ok = new Set(['mc', 'mc2', 'race', 'truefalse', 'shoot', 'whack', 'catch', 'flash', 'odd', 'findshoresh']); R.planRound = (o: any) => { let p = f(o); for (let i = 0; i < 200 && !p.every((b: any) => ok.has(b.game)); i++) p = f(o); return ((window as any).__plan = p); }; });
  await page.locator('#startBtn').click();
  const seq: string[] = [], counters: string[] = []; let shotGame2 = false;
  for (let i = 0; i < 1200 && !(await page.locator('#v-done:not(.hidden)').count()); i++) {
    await page.waitForTimeout(100);
    if (await page.locator('#v-intro:not(.hidden)').count()) { await page.locator('#introBox [data-bi]').last().click(); continue; }
    if (await page.locator('#v-meet:not(.hidden)').count()) { await page.locator('#meetGo').click(); continue; }   // the batch of new words is met first
    const now = await page.evaluate(() => {
      if (document.querySelector('#v-q.hidden')) return null;
      const n = Number((document.getElementById('qCount') as HTMLElement | null)?.dataset.n || 0), g = document.getElementById('v-q')!.getAttribute('data-game') || '';
      const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) { b.click(); return { n, g }; }
      const c = document.querySelector('#choices .choice:not([disabled]), #gameBoard .choice:not([disabled]), #gameBoard .target:not([disabled]), #gameBoard .tfyes, #gameBoard [data-bi], #gameBoard #spotCheck, #gameBoard .mc.down') as HTMLElement | null; if (c) c.click();
      return { n, g };
    });
    if (now && now.n && seq.length < now.n) seq[now.n - 1] = now.g;
    if (now && now.n) { const c = { q: (await page.locator('#qCount').textContent()) || '', r: (await page.locator('#roundNo').textContent()) || '' };   // counted per game, never past 5
      if (/^Question/.test(c.q)) { counters.push(c.r + ' | ' + c.q); if (now.n === 7 && !shotGame2) { shotGame2 = true; await page.screenshot({ path: path.join(SHOTS, 'round-game2-question2.png') }); } } }
  }
  const plan: { game: string; n: number }[] = await page.evaluate(() => (window as any).__plan);
  expect(plan.length, 'styles in the round').toBe(2);
  plan.forEach(b => { expect(b.n).toBe(5); });
  expect(counters.length, 'the counter was read').toBeGreaterThan(3);
  counters.forEach(c => expect(c, 'per-game counter').toMatch(/^Round \d+ · Game [12] of 2 \| Question [1-5] of 5$/));
  expect(counters.some(c => /Game 2 of 2 \| Question 1 of 5/.test(c)), 'the second game starts again at Question 1 of 5: ' + [...new Set(counters)].join(', ')).toBe(true);
  const want = plan.flatMap(b => Array(b.n).fill(b.game)), size = want.length;
  expect(seq.length, 'questions asked: ' + seq.join(',') + ' for plan ' + JSON.stringify(plan)).toBe(size);   // the highest question number reached (a quick auto-advance can slip between two polls)
  // a style runs for its whole block (a question bends to another game only when its word cannot play that style)
  const same = want.filter((g, i) => !seq[i] || seq[i] === g).length;
  expect(same, 'played ' + seq.join(',') + ' for plan ' + JSON.stringify(plan)).toBeGreaterThanOrEqual(size - 2);
  await page.screenshot({ path: path.join(SHOTS, 'round-finish.png') });
  // the finish card fits on one screen and the painted boy is not cut off (owner 2026-12-13)
  const fit = await page.evaluate(() => { const c = document.querySelector('#v-done .card')!.getBoundingClientRect(), b = document.querySelector('#v-done .mascot')!.getBoundingClientRect(), nav = Math.max(...Array.from(document.querySelectorAll('header.top, .tabhome')).map(e => e.getBoundingClientRect().bottom)); return { cardTop: c.top, cardBottom: c.bottom, boyTop: b.top, nav, h: innerHeight, lines: document.querySelectorAll('#doneEvents li').length, img: (document.querySelector('#v-done .mascot') as HTMLImageElement).currentSrc }; });
  expect(fit.lines).toBeLessThanOrEqual(4);
  expect(fit.boyTop).toBeGreaterThanOrEqual(fit.nav);
  expect(fit.cardBottom).toBeLessThanOrEqual(fit.h);
  expect(fit.img).toContain('img/avatar/boy.webp');
});

/* the page's own plan of the letters: every stroke (start to end, in board order) and every dot, in page pixels */
async function tracePlan(page: Page) {
  return page.evaluate(() => { const t = (window as any).__shorashimTrace, r = document.getElementById('trInk')!.getBoundingClientRect();
    return t.plan().map((letter: any[]) => letter.map((s: any[]) => s.map(q => ({ x: r.left + q.x * r.width / t.width, y: r.top + q.y * r.height / t.height })))); }) as Promise<{ x: number; y: number }[][][]>;
}
async function draw(page: Page, s: { x: number; y: number }[]) { await page.mouse.move(s[0].x, s[0].y); await page.mouse.down(); for (const q of s) await page.mouse.move(q.x, q.y, { steps: 3 }); await page.mouse.up(); }

test('tracing fits under the staging banner: the board shrinks, the buttons and the hint keep their own row', async ({ context, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'trace');
  // the staging site puts a banner above the page (about 45px): the board must leave room for Skip / I'm done
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const b = document.createElement('div'); b.style.cssText = 'height:46px;flex:none'; b.textContent = 'Staging test site'; document.body.prepend(b); }));
  await toGame(page, 'trace', SIZES[0]);
  await page.evaluate(() => { const w = window as any; w.__shorashimTrace = null; w.ShorashimGames.trace(document.getElementById('gameBoard')!, { he: 'עַל', en: 'on' }, { say: (t: string, c: string) => `<button type="button" class="say ${c}" data-say="x">🔊</button>`, onDone() {} }); });
  await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 10_000 });
  await page.waitForTimeout(800);
  const bad = await problems(page);
  await page.screenshot({ path: path.join(SHOTS, 'trace-under-banner-1366x768.png') });
  expect(bad, 'tracing under the banner:\n  ' + bad.join('\n  ')).toEqual([]);
  const r = await page.evaluate(() => { const q = (s: string) => document.querySelector(s)!.getBoundingClientRect(); return { board: q('.tracewrap'), clear: q('#trClear'), msg: q('#trMsg'), skip: q('#skipBtn'), win: innerHeight }; });
  expect(r.board.bottom, 'board above the Clear row').toBeLessThanOrEqual(r.clear.top);
  expect(r.clear.bottom, 'Clear row above the hint').toBeLessThanOrEqual(r.msg.top + 1);
  expect(r.msg.bottom, 'hint above Skip / I\'m done').toBeLessThanOrEqual(r.skip.top + 1);
  expect(r.skip.bottom, 'Skip on screen').toBeLessThanOrEqual(r.win);
  expect(r.board.height, 'the board is still big enough to trace').toBeGreaterThanOrEqual(150);
});

test('tracing: a letter counts only when every stroke follows its guide, from its number, in its direction', async ({ context, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'trace');
  await toGame(page, 'trace', SIZES[0]);
  await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 15_000 });
  // the word the boy reported: אֶל
  await page.evaluate(() => { const w = window as any; w.__shorashimTrace = null; w.ShorashimGames.trace(document.getElementById('gameBoard')!, { he: 'אֶל', en: 'to' }, { say: () => '', onDone() { w.__traceDone = true; } }); });
  await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 10_000 });
  await page.screenshot({ path: path.join(SHOTS, 'trace-start.png') });
  const plan = await tracePlan(page), box = await page.locator('#trInk').boundingBox();
  // 1) a scribble across the whole aleph does not count, and is wiped
  const b0 = await page.evaluate(() => (window as any).__shorashimTrace.boxes[0]);
  const sx = (x: number) => box!.x + x * box!.width / 900, sy = (y: number) => box!.y + y * box!.height / 300;
  for (let k = 0; k < 4; k++) await draw(page, [{ x: sx(b0.right), y: sy(b0.top + (b0.bottom - b0.top) * (k + 1) / 5) }, { x: sx(b0.left), y: sy(b0.top + (b0.bottom - b0.top) * (k + 1.5) / 5) }]);
  expect(await page.evaluate(() => (window as any).__shorashimTrace.strokeDone()[0]), 'scribbling over the aleph traces nothing').toEqual([false, false]);
  // 2) the right line drawn backwards (end to start) does not count either
  await draw(page, plan[0][0].slice().reverse());
  expect(await page.evaluate(() => (window as any).__shorashimTrace.strokeDone()[0][0]), 'stroke 1 drawn the wrong way').toBe(false);
  await expect(page.locator('#trMsg')).toHaveClass(/wrong/);
  // 3) stroke 2 before stroke 1 does not count
  await draw(page, plan[0][1]);
  expect(await page.evaluate(() => (window as any).__shorashimTrace.strokeDone()[0][1]), 'stroke 2 before stroke 1').toBe(false);
  // 4) following each stroke in order finishes the letter, then the word
  await draw(page, plan[0][0]);
  expect(await page.evaluate(() => (window as any).__shorashimTrace.isDone()[0]), 'one stroke of two is not the aleph').toBe(false);
  await draw(page, plan[0][1]);
  expect(await page.evaluate(() => (window as any).__shorashimTrace.isDone()), 'aleph done, lamed not yet').toEqual([true, false]);
  await page.screenshot({ path: path.join(SHOTS, 'trace-aleph-done.png') });
  for (const s of plan[1]) await draw(page, s);
  const doneAtFinish = await page.evaluate(() => { const t = (window as any).__shorashimTrace; return { fin: t.finished(), done: t.isDone() }; });
  expect(doneAtFinish).toEqual({ fin: true, done: [true, true] });
  const afterTrace = await problems(page); expect(afterTrace, 'tracing after the word is done:\n  ' + afterTrace.join('\n  ')).toEqual([]);
  await page.screenshot({ path: path.join(SHOTS, 'trace-done.png') });
});

test('whack-a-word: each word pops up and down in its own hole, a tap on a moving sign is ignored, a fair whack answers', async ({ context, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'whack');
  await toGame(page, 'whack', SIZES[0]);
  const map = () => page.evaluate(() => Array.from(document.querySelectorAll('#gameBoard .wkfield .hole')).map(h => { const b = h.querySelector('.sign') as HTMLElement | null; return { id: b ? b.dataset.id : '', up: h.classList.contains('up') }; }));
  const first = await map();
  expect(first.filter(h => h.id).length, 'signs in holes').toBeGreaterThanOrEqual(3);
  expect(first.filter(h => !h.id).length, 'some holes stay empty').toBeGreaterThanOrEqual(1);
  // signs show Hebrew only; the English to whack is on the banner with its speaker
  expect(await page.locator('#gameBoard .wkfield .sign').evaluateAll(els => els.every(e => /[א-ת]/.test(e.textContent || '') && !/[A-Za-z]/.test(e.textContent || '')))).toBe(true);
  await expect(page.locator('#gameBoard .wkbanner .en')).toHaveText(/^[A-Z' -]+$/);
  await expect(page.locator('#gameBoard .wkbanner [data-say]')).toHaveCount(1);
  await expect(page.locator('#gameBoard .wklives i')).toHaveCount(3);
  // for 7 seconds: the words never change holes, and the signs go down and come back up
  const seenDown = new Set<string>(), seenUpAgain = new Set<string>();
  for (let i = 0; i < 28; i++) {
    await page.waitForTimeout(250);
    const now = await map();
    expect(now.map(h => h.id), 'a word moved to another hole').toEqual(first.map(h => h.id));
    now.forEach(h => { if (!h.id) return; if (!h.up) seenDown.add(h.id); else if (seenDown.has(h.id)) seenUpAgain.add(h.id); });
    if (i === 5) await page.screenshot({ path: path.join(SHOTS, 'whack-playing-1366x768.png') });
  }
  expect(seenUpAgain.size, 'signs pop down and up again').toBeGreaterThanOrEqual(1);
  // a tap on a sign that is down (or still rising) is ignored: neither right nor wrong
  const ignored = await page.evaluate(() => {
    const h = Array.from(document.querySelectorAll('#gameBoard .wkfield .hole')).find(x => x.querySelector('.sign') && !x.classList.contains('up'));
    if (!h) return 'none down';
    (h.querySelector('.sign') as HTMLElement).click();
    return document.querySelectorAll('#gameBoard .sign.right, #gameBoard .sign.wrong').length;
  });
  if (ignored !== 'none down') expect(ignored, 'a tap on a sign that is not fully up counts for nothing').toBe(0);
  // whack the right sign once it has been up a moment
  const answer = await page.evaluate(() => {
    const en = (document.querySelector('#gameBoard .wkbanner .en')!.textContent || '').trim().toLowerCase();
    const bank = (window as any).__wkBank as Record<string, string> | undefined; void bank; return en;
  });
  const bankJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8'));
  const rightHe = new Set(bankJson.entries.filter((e: any) => String(e.en).toLowerCase() === answer).map((e: any) => e.he));
  let whacked = false;
  for (let i = 0; i < 40 && !whacked; i++) {
    whacked = await page.evaluate((he: string[]) => {
      const h = Array.from(document.querySelectorAll('#gameBoard .wkfield .hole.up')).find(x => he.includes((x.querySelector('.sign')!.textContent || '').trim()));
      if (!h) return false;
      (h.querySelector('.sign') as HTMLElement).click();
      return !!document.querySelector('#gameBoard .sign.right');
    }, Array.from(rightHe) as string[]);
    if (!whacked) await page.waitForTimeout(200);
  }
  expect(whacked, 'the right sign can be whacked once it is up').toBe(true);
  await expect(page.locator('#gameBoard .tfmsg')).toContainText('Whacked it');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, 'whack-after-right-1366x768.png') });
  const bad = await problems(page); expect(bad, 'after a whack:\n  ' + bad.join('\n  ')).toEqual([]);
});

test('tracing guides like the board: every letter in its own space, an arrow beside every stroke, numbers, dots last, the stroke he is on lights up', async ({ context, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'trace');
  await toGame(page, 'trace', SIZES[0]);
  await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 15_000 });
  const words = [['אֶל', 'to', 'el'], ['שַׁבָּת', 'Shabbos', 'shabbos'], ['עוֹלָם', 'world', 'olam'], ['כִּסֵּא', 'chair', 'kisei'], ['אֶרֶץ', 'land', 'eretz'], ['שָׂדֶה', 'field', 'sadeh'], ['מִשְׁפָּט', 'judgment', 'mishpat']];
  for (const [he, en, name] of words) {
    await page.evaluate(([h, e]) => { const w = window as any; w.__shorashimTrace = null; const box = document.getElementById('gameBoard')!; w.ShorashimGames.trace(box, { he: h, en: e }, { say: () => '', onDone() {} }); }, [he, en]);
    await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 10_000 });
    const g = await page.evaluate(() => { const t = (window as any).__shorashimTrace; return { strokes: t.guides.map((x: any) => x.strokes.length), dots: t.guides.map((x: any) => x.dots.length), cur: t.current(), boxes: t.boxes, u: t.u,
      marks: t.guides.map((x: any) => x.strokes.flatMap((s: any) => s.arrow.concat([s.badge]))) }; });
    expect(g.cur, name + ': starts on letter 1, stroke 1').toEqual({ i: 0, k: 0, dot: false });
    expect(g.strokes.every((n: number) => n >= 1), name + ' every letter has its strokes').toBe(true);
    // right to left, each letter in its own space with a clear gap; no letter's arrows or numbers sit on another letter
    for (let i = 0; i + 1 < g.boxes.length; i++) expect(g.boxes[i].left - g.boxes[i + 1].right, name + ': gap between letter ' + (i + 1) + ' and ' + (i + 2)).toBeGreaterThan(g.u * 3);
    g.marks.forEach((pts: any[], i: number) => g.boxes.forEach((b: any, j: number) => { if (i !== j) expect(pts.filter(p => p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom).length, `${name}: letter ${i + 1}'s guide on letter ${j + 1}`).toBe(0); }));
    expect(g.u * 10, name + ': letters are big (top line to base line, in page pixels of 900)').toBeGreaterThan(130);
    if (name === 'shabbos') expect(g.dots, 'shin dot, bet dagesh, plain tav').toEqual([1, 1, 0]);
    if (name === 'sadeh') expect(g.dots[0], 'sin dot').toBe(1);
    if (name === 'kisei') expect(g.dots[0], 'kaf dagesh').toBe(1);
    const bad = await problems(page); expect(bad, name + ':\n  ' + bad.join('\n  ')).toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, `trace-guide-${name}.png`) });
  }
  // every letter of the aleph-bet, the finals and the dot letters, as the game draws them (screenshots to check against the board)
  const sets = ['אבגד', 'הוזח', 'טיכך', 'למםנ', 'ןסעפ', 'ףצץק', 'רשׁשׂת', 'בּכּפּתּ'];
  for (const [n, he] of sets.entries()) {
    await page.evaluate(h => { const w = window as any; w.__shorashimTrace = null; w.ShorashimGames.trace(document.getElementById('gameBoard')!, { he: h, en: '' }, { say: () => '', onDone() {} }); }, he);
    await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 10_000 });
    const t = await page.evaluate(() => { const t = (window as any).__shorashimTrace; return { n: t.letters.length, s: t.guides.map((g: any) => g.strokes.length) }; });
    expect(t.n, he).toBe(Array.from(he).filter(c => /[א-ת]/.test(c)).length);
    await page.locator('.tracewrap').screenshot({ path: path.join(SHOTS, `trace-letters-${n + 1}.png`) });
  }
  // trace stroke 1 of the shin: the shin is done (its dot is shown, not traced) and the light moves on to the bet
  await page.evaluate(() => { const w = window as any; w.__shorashimTrace = null; w.ShorashimGames.trace(document.getElementById('gameBoard')!, { he: 'שַׁבָּת', en: 'Shabbos' }, { say: () => '', onDone() {} }); });
  await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 10_000 });
  const plan = await tracePlan(page);
  await draw(page, plan[0][0]);
  const after = await page.evaluate(() => { const t = (window as any).__shorashimTrace; return { cur: t.current(), done: t.strokeDone()[0] }; });
  expect(after.done[0], 'stroke 1 of shin is traced').toBe(true);
  expect(after.cur, 'the light moved on to the bet (the shin dot is not a stroke)').toEqual({ i: 1, k: 0, dot: false });
  expect(await page.evaluate(() => (window as any).__shorashimTrace.isDone()[0]), 'shin done after its one stroke').toBe(true);
  await page.screenshot({ path: path.join(SHOTS, 'trace-guide-after-stroke1.png') });
});

test('whack-a-word: the whole sign and room around it is the hit area; a right whack bonks the sign down with stars', async ({ context, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'whack');
  await toGame(page, 'whack', SIZES[0]);
  const bankJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8'));
  const en = ((await page.locator('#gameBoard .wkbanner .en').textContent()) || '').trim().toLowerCase();
  const rightHe = bankJson.entries.filter((e: any) => String(e.en).toLowerCase() === en).map((e: any) => e.he);
  // a real mouse click on the grass just beside the right sign (not on its letters) still whacks it
  let hit = false;
  for (let i = 0; i < 60 && !hit; i++) {
    const spot = await page.evaluate((he: string[]) => {
      const h = Array.from(document.querySelectorAll('#gameBoard .wkfield .hole.up')).find(x => he.includes((x.querySelector('.sign')!.textContent || '').trim()));
      if (!h) return null; const b = h.querySelector('.pop')!.getBoundingClientRect();
      return { x: b.right + 8, y: b.top + b.height * 0.35, w: b.width };
    }, rightHe);
    if (spot) { await page.waitForTimeout(500); await page.mouse.click(spot.x, spot.y); hit = await page.locator('#gameBoard .sign.right').count() > 0; }
    if (!hit) await page.waitForTimeout(150);
  }
  expect(hit, 'a click just beside the sign counts').toBe(true);
  await expect(page.locator('#gameBoard .hole.bonk')).toHaveCount(1);
  await expect(page.locator('#gameBoard .wkstars i')).toHaveCount(8);
  await expect(page.locator('#gameBoard .mallet.hit')).toHaveCount(1);
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(SHOTS, 'whack-bonk-1366x768.png') });
});

/* Every game type, played through question 5 of 5, must go on to the next game (bug: Spot the words stopped after
   question 5 of 5 and never went on to Game 2). Plan: this game x5, then multiple choice x5. */
const ROUND_GAMES = ['mc', 'mc2', 'odd', 'match', 'drag', 'shoot', 'whack', 'race', 'findshoresh', 'flash', 'trace', 'memory', 'catch', 'truefalse'];
for (const game of ROUND_GAMES) {
  test(`after question 5 of 5 of ${game}, it goes on to Game 2`, async ({ context, page }) => {
    test.setTimeout(240_000);
    const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
    await page.setViewportSize(SIZES[0]); await setUp(page, context, game === 'odd' || isShoresh(game) ? game : 'round');
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
    await page.evaluate(g => { const R = (window as any).ShorashimRounds; R.planRound = () => [{ game: g, n: 5 }, { game: 'mc', n: 5 }]; }, game);
    await page.locator(isShoresh(game) ? '#shoreshBtn' : '#startBtn').click();   // the Shoresh mode's own round: Find the shoresh x5, then Spot the words x5
    let last = '', reached = false, at5 = false;
    const t0 = Date.now(); let moved = Date.now();
    while (!reached && Date.now() - t0 < 200_000) {
      await page.waitForTimeout(150);
      if (await page.locator('#v-intro:not(.hidden)').count()) { await page.locator('#introBox [data-bi]').last().click().catch(() => {}); continue; }
      if (await page.locator('#v-levelup:not(.hidden)').count()) { await page.locator('#luGo').click().catch(() => {}); continue; }
      if (await page.locator('#v-meet:not(.hidden)').count()) { await page.locator('#meetGo').click().catch(() => {}); moved = Date.now(); continue; }
      if (await page.locator('#v-done:not(.hidden)').count()) { reached = true; break; }
      const where = ((await page.locator('#roundNo').textContent()) || '') + ' | ' + ((await page.locator('#qCount').textContent()) || '');
      if (where !== last) { last = where; moved = Date.now(); }
      if (/Game 1 of 2 \| Question 5 of 5/.test(where)) at5 = true;
      if (/Game 2 of 2/.test(where)) { reached = true; break; }
      expect(Date.now() - moved, `${game}: stuck at "${where}" ${errors.join(' ')}`).toBeLessThan(45_000);
      if ((await page.locator('#v-q').getAttribute('data-game')) === 'trace' && await page.locator('#trInk').count()) {
        const plan = await page.evaluate(() => { const t = (window as any).__shorashimTrace, ink = document.getElementById('trInk'); if (!t || !ink || t.finished()) return []; const r = ink.getBoundingClientRect(); return t.plan().flat().map((s: any[]) => s.map(q => ({ x: r.left + q.x * r.width / t.width, y: r.top + q.y * r.height / t.height }))); }).catch(() => []);
        for (const s of plan) await draw(page, s).catch(() => {});
        continue;
      }
      await page.evaluate(() => {   // answer anything (random taps finish every game, right or wrong), then Next
        const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) { b.click(); return; }
        const all = Array.from(document.querySelectorAll('#choices .choice:not([disabled]), #matchBoard .choice:not(.done):not([disabled]), #gameBoard .choice:not([disabled]), #gameBoard .target:not([disabled]), #gameBoard .tfyes, #gameBoard [data-bi], #gameBoard .mc.down, #gameBoard .ddword:not(.gone), #gameBoard .ddslot:not(.ok) .ddplace, #gameBoard #spotCheck:not([disabled])')) as HTMLElement[];
        if (all.length) all[Math.floor(Math.random() * all.length)].click();
      });
    }
    expect(at5, `${game}: reached question 5 of 5 of game 1`).toBe(true);
    expect(reached, `${game}: went on to Game 2 after question 5 (last seen "${last}")`).toBe(true);
    expect(errors, game + ': page errors').toEqual([]);
  });
}


/* ---------- levels, Meet the shoresh, the round's new words, quick review (owner review 2026-12-13) ---------- */
const BANK = () => Lists.halves(JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8')));   // levels of 5, as the page uses it
const MASTERED = { s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 1, match: 1 }, wrong: {}, rightDays: ['2026-12-08'], recheck: 0, due: '2099-01-01', gap: 1, recent: [], first: '2026-12-08', last: '2026-12-08', lastAct: 'match', m: 0, src: 'new', masteredOn: '2026-12-08', sp: 4 };
const NEARLY = { s: 'learning', right: { heb_to_meaning: 2, meaning_to_heb: 1, match: 1 }, wrong: {}, rightDays: ['2026-12-08'], recheck: 0, due: '2020-01-01', gap: 1, recent: [], first: '2026-12-08', last: '2026-12-08', lastAct: 'match', m: 0, src: 'new', sp: 3 };
const hebOnly = (t: string) => !/[a-z]/i.test(t.replace(/New words this round/, ''));

for (const size of SIZES) {
  test(`levels at ${size.width}x${size.height}: one clear bar "Level N: m of 5 mastered, k more to finish", the same level everywhere, a short level map`, async ({ context, page }) => {
    const ids: string[] = BANK().levels[0].ids, ids2: string[] = BANK().levels[1].ids;
    // 3 of Level 1's words and 4 more from Level 2: 7 mastered in all, each number shown once
    await page.setViewportSize(size); await setUp(page, context, 'mc', { words: Object.fromEntries(ids.slice(0, 3).concat(ids2.slice(0, 4)).map(i => [i, MASTERED])) });
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 }); await page.waitForTimeout(400);
    await expect(page.locator('#levelTitle')).toHaveText('Level 1');
    await expect(page.locator('#levelCount')).toHaveText('3 of 5 mastered, 2 more to finish');
    await expect(page.locator('#lvlTag')).toHaveText('Level 1');
    // the level progress shows ONCE on home (owner 2026-12-13): no side panel repeating it, no My journey repeating the mastered count
    await expect(page.locator('#side')).toBeHidden();
    const seen = await page.evaluate(() => Array.from(document.querySelectorAll('body *')).filter((e: any) => e.offsetParent !== null && Array.from(e.childNodes).some((n: any) => n.nodeType === 3 && n.textContent.trim())).map((e: any) => e.textContent.trim()));
    expect(seen.filter(t => /of 5 mastered/.test(t)), 'the level progress once: ' + seen.filter(t => /of 5 mastered/.test(t)).join(' | ')).toHaveLength(1);
    expect(seen.filter(t => /\b7 words mastered/.test(t)), 'the 7 words mastered (all levels) once').toHaveLength(1);
    expect(seen.join(' '), 'no My journey or streak card on home').not.toMatch(/My journey|Start a streak/);
    await expect(page.locator('#mwTotal')).toHaveText('7 words mastered in all'); await expect(page.locator('#homeStars')).toBeVisible();
    expect(await page.locator('body').innerText(), 'no "8 of 10 opens the next level" rule any more').not.toMatch(/8 of 10|are open too/);
    await expect(page.locator('#lvMap .lv.now')).toContainText('1'); expect(await page.locator('#lvMap .lv').count(), 'a short map').toBeLessThanOrEqual(6);
    const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `levels-home-${size.width}x${size.height}.png`) });
    expect(bad, bad.join('\n')).toEqual([]);
  });

  test(`level finished at ${size.width}x${size.height}: a big celebration with "Start Level 2"`, async ({ context, page }) => {
    test.setTimeout(120_000);
    const ids: string[] = BANK().levels[0].ids, last = ids[4];
    await page.setViewportSize(size); await setUp(page, context, 'intro', { words: Object.fromEntries(ids.map(i => [i, i === last ? { ...NEARLY, sp: 2 } : MASTERED]).concat(BANK().levels[1].ids.map((i: string) => [i, { ...NEARLY, right: { heb_to_meaning: 3 } }]))) }   /* Level 2's words are met already, so the last word of Level 1 is asked first */);
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
    await expect(page.locator('#levelCount')).toHaveText('4 of 5 mastered, 1 more to finish');
    await page.evaluate(() => { (window as any).ShorashimRounds.planRound = () => [{ game: 'mc', n: 5 }]; });
    await page.locator('#startBtn').click();
    await page.locator(`#choices .choice[data-id="${last}"]`).click({ timeout: 20_000 });
    await page.locator('#v-levelup:not(.hidden)').waitFor({ timeout: 20_000 });
    await expect(page.locator('#luText')).toContainText('Level 1 complete!');
    await expect(page.locator('#luGo')).toHaveText('Start Level 2 →');
    await expect(page.locator('#luMap .lvdone')).toContainText('1 level done');
    const clip = await page.evaluate(() => { const c = document.querySelector('#v-levelup .card')!.getBoundingClientRect(); return Array.from(document.querySelectorAll('#luMap > *')).filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < c.left || r.right > c.right); }).map(e => (e as HTMLElement).innerText); });
    expect(clip, 'the level map fits inside the card').toEqual([]);
    await page.waitForTimeout(600);
    const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `level-complete-${size.width}x${size.height}.png`) });
    expect(bad, bad.join('\n')).toEqual([]);
    await page.locator('#luGo').click();
    await expect(page.locator('#lvlTag')).toHaveText('Level 2');
  });

  test(`Meet the shoresh at ${size.width}x${size.height}: before a new shoresh's game, once`, async ({ context, page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size); await setUp(page, context, 'spotwords');
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
    await page.locator('#shoreshBtn').click();
    await page.locator('#v-meet:not(.hidden)').waitFor({ timeout: 20_000 });
    expect(await page.locator('#meetHe').innerText(), 'the word with nekudos').toMatch(/[\u05B0-\u05BC]/);
    await expect(page.locator('#meetRoot')).toHaveText(/^[\u05D0-\u05EA](־[\u05D0-\u05EA])+$/);
    expect((await page.locator('#meetEn').innerText()).length, 'its meaning').toBeGreaterThan(1);
    await expect(page.locator('#meetSay button.say')).toHaveCount(1);
    const forms = await page.locator('#meetForms .meetform').count(); expect(forms, 'real words built from it').toBeGreaterThanOrEqual(2); expect(forms).toBeLessThanOrEqual(3);
    const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `meet-shoresh-${size.width}x${size.height}.png`) });
    expect(bad, bad.join('\n')).toEqual([]);
    const root = await page.locator('#meetRoot').innerText();
    await page.locator('#meetGo').click();
    await expect(page.locator('#v-q')).toBeVisible(); await expect(page.locator('#v-q')).toHaveAttribute('data-game', 'findshoresh');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('shorashimMet:s1') || '[]').length), 'remembered').toBe(1);
    void root;
  });

  test(`new words in a batch of 5 at ${size.width}x${size.height}: Meet all 5 one after another, then the games; a side panel, Hebrew only`, async ({ context, page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size); await setUp(page, context, 'intro');
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
    await page.evaluate(() => { (window as any).ShorashimRounds.planRound = () => [{ game: 'mc', n: 5 }]; });
    await page.locator('#startBtn').click();
    const met: string[] = [];
    for (let k = 1; k <= 5; k++) {
      await page.locator('#v-meet:not(.hidden)').waitFor({ timeout: 20_000 });
      await expect(page.locator('#meetHead')).toContainText('New word ' + k + ' of 5');
      await expect(page.locator('#meetGo')).toHaveText('I said it 3 times ✓');
      expect(await page.locator('#meetHe').innerText(), 'Hebrew with nekudos').toMatch(/[\u05B0-\u05BC]/);
      met.push((await page.locator('#meetHe').innerText()).trim());
      if (k === 2) { const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `meet-batch-2-of-5-${size.width}x${size.height}.png`) }); expect(bad, bad.join('\n')).toEqual([]); }
      await page.locator('#meetGo').click();
    }
    expect(new Set(met).size, 'five different new words').toBe(5);
    await page.locator('#v-q:not(.hidden)').waitFor({ timeout: 20_000 });
    await expect(page.locator('#sideNew')).toBeVisible();
    // in a game the side panel has My level (the only place the level shows then) and the new words: no streak or journey repeats
    await expect(page.locator('#side .sidecard:visible')).toHaveCount(2); await expect(page.locator('#sideLvlSub')).toContainText('of 5 mastered');
    const t = await page.locator('#sideNewWords').innerText(); expect(hebOnly(t), 'Hebrew only, never the meaning: ' + t).toBe(true);
    await expect(page.locator('#sideNewWords .he')).toHaveCount(5);
    const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `new-words-side-${size.width}x${size.height}.png`) });
    expect(bad, bad.join('\n')).toEqual([]);
    // the games use the five words: no sixth word is met in the first questions
    for (let q = 0; q < 4; q++) {
      expect(await page.locator('#v-meet:not(.hidden)').count(), 'no new word before the batch is learned').toBe(0);
      await page.evaluate(() => { const c = document.querySelector('#choices .choice:not([disabled])') as HTMLElement | null; c?.click(); });
      await page.waitForTimeout(250); await page.evaluate(() => (document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null)?.click()); await page.waitForTimeout(300);
    }
  });

  test(`quick review at ${size.width}x${size.height}: every 3 rounds, one tap each, a miss keeps the word mastered, the time runs out by itself, then his round`, async ({ context, page }) => {
    test.setTimeout(120_000);
    const ids: string[] = BANK().levels.slice(0, 3).flatMap((l: any) => l.ids).slice(0, 12), errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
    await page.setViewportSize(size); await setUp(page, context, 'intro', { rounds: 3, words: Object.fromEntries(ids.map(i => [i, MASTERED])) });
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
    const word = (id: string) => page.evaluate(i => (window as any).__mem['shorashimPath/b3-2026/tc/students/s1/words/' + i], id);
    const entries: any[] = BANK().entries, idOf = async () => { const he = await page.locator('#rvPrompt').innerText(); return ids.find(i => entries.find(e => e.id === i).he === he.trim())!; };
    await page.locator('#startBtn').click();
    await expect(page.locator('#rvCount')).toHaveText('1 of 12', { timeout: 20_000 });
    const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `quick-review-${size.width}x${size.height}.png`) });
    expect(bad, bad.join('\n')).toEqual([]);
    const space = (a: string, b: string) => page.evaluate(([x, y]) => document.querySelector(y)!.getBoundingClientRect().top - document.querySelector(x)!.getBoundingClientRect().bottom, [a, b]);
    expect(await space('#rvPrompt', '#rvChoices'), 'the word box does not touch the answers').toBeGreaterThanOrEqual(10);
    // the time runs out on the first word: nothing is saved for it, and it goes on by itself
    const late = await idOf(), was = JSON.stringify(await word(late));
    await expect(page.locator('#rvCount')).toHaveText('2 of 12', { timeout: 9_000 });
    expect(JSON.stringify(await word(late)), 'time running out changes nothing on the word').toBe(was);
    // one wrong tap: still mastered, due again now
    const missed = await idOf(); await page.locator(`#rvChoices .choice:not([data-id="${missed}"])`).first().click();
    await expect(page.locator('#rvCount')).toHaveText('3 of 12', { timeout: 5_000 });
    const m = await word(missed); expect(m.s).toBe('mastered'); expect(m.recent).toEqual([0]); expect(m.due < '2099').toBe(true);
    for (let i = 3; i <= 12; i++) { await expect(page.locator('#rvCount')).toHaveText(i + ' of 12', { timeout: 5_000 }); await page.locator(`#rvChoices .choice[data-id="${await idOf()}"]`).click(); }
    await expect(page.locator('#rvTitle')).toHaveText(/^10 of 12 in \d+ seconds!$/); await expect(page.locator('#rvPts')).toHaveText('+31 ⭐');   // 10 right x 3, 1 for the try
    await expect(page.locator('#rvMiss span')).toHaveCount(2);
    const end = await problems(page); await page.screenshot({ path: path.join(SHOTS, `quick-review-end-${size.width}x${size.height}.png`) });
    expect(end, end.join('\n')).toEqual([]); expect(await space('#rvMiss', '#rvGo'), 'the missed words do not touch the button').toBeGreaterThanOrEqual(8);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('shorashimQuick:s1')!).slow)).toEqual([late]);
    await page.locator('#rvGo').click();
    await page.locator('#v-q:not(.hidden), #v-intro:not(.hidden), #v-meet:not(.hidden)').first().waitFor({ timeout: 20_000 });
    expect(errors).toEqual([]);
  });
}


/* ---------- Words I know (owner 2026-12-13): a level picker, that level's words as cards, pick and unpick, saved; picked words are not mastered ---------- */
for (const size of SIZES) {
  test(`Words I know at ${size.width}x${size.height}: level picker, cards with 🔊, pick and unpick, saved, then mixed into his games`, async ({ context, page }) => {
    test.setTimeout(120_000);
    const L3: string[] = BANK().levels[2].ids;
    await page.setViewportSize(size); await setUp(page, context, 'mc');
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
    await page.locator('#knowBtn').click();
    await expect(page.locator('#v-know')).toBeVisible();
    expect(await page.locator('#knowLv [data-lv]').count(), '20 levels at a time, and an arrow to the later ones').toBe(21);
    await page.locator('#knowLv [aria-label="Later levels"]').click(); await expect(page.locator('#knowLv button.on')).toHaveText('21'); await expect(page.locator('#knowLv [data-lv]')).toHaveCount(22);
    await page.locator('#knowLv [aria-label="Earlier levels"]').click();
    await page.locator('#knowLv [data-lv="3"]').click();
    await expect(page.locator('#knowBox .kcard')).toHaveCount(L3.length);
    expect(await page.locator('#knowBox .kpick .he').first().innerText(), 'Hebrew with nekudos').toMatch(/[\u05B0-\u05BC]/);
    await expect(page.locator('#knowBox .kcard .say')).toHaveCount(L3.length);
    // pick two words from Level 3
    await page.locator('#knowBox .kpick').nth(0).click(); await page.locator('#knowBox .kpick').nth(1).click();
    await expect(page.locator('#knowBox .kcard.picked')).toHaveCount(2); await expect(page.locator('#knowBox .ktag.p')).toHaveCount(2);
    await expect(page.locator('#knowCount')).toHaveText('2 words picked');
    const saved = await page.evaluate(id => (window as any).__mem['shorashimPath/b3-2026/tc/students/s1/words/' + id], L3[0]);
    expect(saved && saved.src, 'saved to his account as picked').toBe('picked'); expect(saved.s, 'NOT mastered').toBe('learning');
    const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `words-i-know-${size.width}x${size.height}.png`) });
    expect(bad, bad.join('\n')).toEqual([]);
    // unpick one: it goes away again
    await page.locator('#knowBox .kpick').nth(1).click();
    await expect(page.locator('#knowBox .kcard.picked')).toHaveCount(1);
    expect(await page.evaluate(id => (window as any).__mem['shorashimPath/b3-2026/tc/students/s1/words/' + id], L3[1]), 'unpicked: taken off his account').toBeUndefined();
    // another level keeps its own cards; the picked mark stays on Level 3
    await page.locator('#knowLv [data-lv="1"]').click(); await expect(page.locator('#knowBox .kcard.picked')).toHaveCount(0);
    await page.locator('#knowLv [data-lv="3"]').click(); await expect(page.locator('#knowBox .kcard.picked')).toHaveCount(1);
    // back home: the picked word is learning, not mastered
    await page.locator('#knowBack').click(); await expect(page.locator('#v-home')).toBeVisible();
    await expect(page.locator('#mwTotal')).not.toContainText(/[1-9]\d* words? mastered/);
  });
}

/* the staging site puts a 45px banner over every page: home must still fit inside its cards (GitHub run 49147410943: the bottom buttons spilled out) */
test('home fits under a top banner at 1366x768: every button stays inside its card', async ({ context, page }) => {
  await page.setViewportSize({ width: 1366, height: 768 }); await setUp(page, context, 'mc');
  await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const b = document.createElement('div'); b.style.cssText = 'height:45px'; b.textContent = 'banner'; document.body.prepend(b); }); });
  await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 }); await page.waitForTimeout(400);
  const out = await page.evaluate(() => { const c = document.querySelector('#v-home .start')!.getBoundingClientRect(); return Array.from(document.querySelectorAll('#v-home .start button')).filter(b => b.getBoundingClientRect().bottom > c.bottom - 2).map(b => b.id); });
  expect(out, 'buttons below the bottom of the left card').toEqual([]);
  await page.screenshot({ path: path.join(SHOTS, 'home-under-banner-1366x768.png') });
});

// owner 2026-12-22: on a short page the hint line under the field landed behind "Skip this activity" / "I'm done for now"
test('whack-a-word: on a short page the hint line keeps its own space above the buttons', async ({ context, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'whack');
  await toGame(page, 'whack', SIZES[0]);
  const check = async (what: string) => {
    await page.waitForTimeout(400);
    const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `whack-short-${what}.png`) });
    expect(bad, `${what}:\n  ` + bad.join('\n  ')).toEqual([]);
    const r = await page.evaluate(() => { const b = (s: string) => document.querySelector(s)!.getBoundingClientRect(); return { field: b('#gameBoard .wkfield'), msg: b('#gameBoard .tfmsg'), skip: b('#skipBtn') }; });
    expect(r.msg.top, what + ': the line is under the field').toBeGreaterThanOrEqual(r.field.bottom - 1);
    expect(r.msg.bottom, what + ': the line ends above the buttons').toBeLessThanOrEqual(r.skip.top + 1);
    expect(r.field.height, what + ': the field stays big enough to play').toBeGreaterThanOrEqual(190);
  };
  // the longest hint the game shows
  await page.evaluate(() => { document.querySelector('#gameBoard .tfmsg')!.textContent = '✗ Not that one. Try another.'; });
  for (const z of [...SIZES, { width: 1366, height: 650 }, { width: 1280, height: 600 }]) { await page.setViewportSize(z); await check(`${z.width}x${z.height}`); }
  // a notice bar above the page (like the one on staging) makes the page shorter without the window getting shorter
  await page.evaluate(() => { const n = document.createElement('div'); n.style.cssText = 'flex:none;height:45px'; document.body.prepend(n); });
  for (const z of SIZES) { await page.setViewportSize(z); await check(`notice-${z.width}x${z.height}`); }
});

/* ---------- the Shoresh games: a mode of their own (owner 2026-12-22) ---------- */
const done23 = (skip = 0) => { const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'perakim.json'), 'utf8')), w: any = Object.values(masteredLevels(1))[0]; return Object.fromEntries(d.perakim['23'].slice(skip).map((id: string) => [id, w])); };
const HOME_SIZES = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1093, height: 526 }, { width: 910, height: 438 }, { width: 800, height: 600 }];
const headFits = (page: Page) => page.locator('.levelcard').evaluate(card => { const c = card.getBoundingClientRect(); return Array.from(card.querySelectorAll('.levelhead > *, .headbtns > *, .tile, .lvmap > *')).filter(e => { const r = e.getBoundingClientRect(), m = e.parentElement!.classList.contains('lvmap') && e.parentElement!.getBoundingClientRect(); if (m && r.top >= m.bottom) return false; /* the levels that do not fit are left out whole */ return r.width && (r.right > c.right + 1 || r.left < c.left - 1 || r.bottom > c.bottom + 1 || (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 2); }).map(e => (e.id || e.className) + ''); });
for (const [name, words, my, perek] of [
  ['closed', done23(1), '🔒 Shoresh games', '🔒 Shoresh games 1 word to go'],
  ['open', { ...done23(), ...masteredLevels(2) }, '🔍 Shoresh games', '🔍 Shoresh games'],
] as [string, Record<string, any>, string, string][]) {
  test(`the Shoresh games button, ${name}: fits at every size on My Path and in Perakim`, async ({ context, page }) => {
    test.setTimeout(120_000);
    await setUp(page, context, 'intro', { words });
    await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
    const btn = page.locator('#shoreshBtn'), bad: string[] = [];
    const sweep = async (where: string) => { for (const s of HOME_SIZES) { await page.setViewportSize(s); await page.waitForTimeout(250); const at = `${where} ${s.width}x${s.height}: `; bad.push(...(await problems(page)).map(x => at + x), ...(await headFits(page)).map(x => at + 'does not fit ' + x)); await page.screenshot({ path: path.join(SHOTS, `shoresh-button-${name}-${where}-${s.width}x${s.height}.png`) }); } };
    await expect(btn).toContainText(my); await sweep('my-path');
    await page.setViewportSize(SIZES[0]);
    await page.locator('.tab[data-tab="perek"]').click(); await page.locator('#perakimBox [data-perek="23"]').click();
    await expect(btn).toHaveText(perek); await sweep('perek');
    expect(bad, bad.join('\n')).toEqual([]);
    await page.setViewportSize(SIZES[0]); await btn.click();
    if (name === 'closed') { await expect(page.locator('#status')).toHaveText('🔒 Master 1 more word to open it.'); expect(await page.locator('#status').evaluate(e => e.scrollWidth - e.clientWidth), 'the message is not cut off').toBeLessThanOrEqual(1); await expect(page.locator('#v-home')).toBeVisible(); }
    else await expect(page.locator('#v-home')).toBeHidden();
  });
}

test('a Shoresh round only gives points: right or wrong, his words stay exactly as they were', async ({ context, page }) => {
  test.setTimeout(120_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
  await page.setViewportSize(SIZES[0]); await setUp(page, context, 'findshoresh');
  await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#shoreshBtn').click();
  const saved = () => page.evaluate(() => { const m = (window as any).__mem; return JSON.stringify(Object.keys(m).filter(k => k.includes('/words/')).sort().map(k => [k, m[k]])); });
  const points = () => page.evaluate(() => { const m = (window as any).__mem; return m['shorashimPath/b3-2026/tc/students/s1/points/total'] ?? m['shorashimPath/b3-2026/tc/students/s1/points'].total; });
  const before = await saved(), pts = await points(), games = new Set<string>(); let wrong = 0;
  for (let i = 0; i < 400 && !(await page.locator('#v-done:not(.hidden)').count()); i++) {
    await page.waitForTimeout(100);
    if (await page.locator('#v-meet:not(.hidden)').count()) { await page.locator('#meetGo').click().catch(() => {}); continue; }
    if (!(await page.locator('#v-q:not(.hidden)').count())) continue;
    games.add((await page.locator('#v-q').getAttribute('data-game')) || '');
    if (await page.locator('#nextBtn:not(.hidden)').count()) { wrong++; await page.locator('#nextBtn').click().catch(() => {}); continue; }
    await page.evaluate(() => { const all = Array.from(document.querySelectorAll('#gameBoard .choice:not([disabled]), #gameBoard #spotCheck:not([disabled])')) as HTMLElement[]; if (all.length) all[Math.floor(Math.random() * all.length)].click(); });
  }
  await expect(page.locator('#v-done')).toBeVisible();
  expect([...games].sort()).toEqual(['findshoresh', 'spotwords']); expect(wrong, 'some answers were wrong').toBeGreaterThan(0);
  expect(await saved(), 'no word changed').toBe(before); expect(await points()).toBeGreaterThan(pts);
  await page.locator('#moreBtn').click();   // Play another round stays in the Shoresh games
  await expect(page.locator('#v-meet').or(page.locator('#v-q')).locator('visible=true').first()).toBeVisible();
  if (await page.locator('#v-meet').isVisible()) await page.locator('#meetGo').click();
  await expect(page.locator('#v-q')).toHaveAttribute('data-game', 'findshoresh');
  expect(errors).toEqual([]);
});

/* ---------- owner 2026-12-23: drag and drop, the picture help, say it 3 times, extra games ---------- */
const FIT = [{ width: 1366, height: 768 }, { width: 1366, height: 650 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1093, height: 526 }];
const place = async (page: Page, id: string, slotId: string) => {
  const a = (await page.locator(`.ddword[data-id="${id}"]`).boundingBox())!, b = (await page.locator(`.ddslot[data-id="${slotId}"]`).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down(); await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 20, { steps: 3 }); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
};
for (const pics of [true, false]) test('drag and drop ' + (pics ? 'with' : 'without') + ' pictures: fits every window, a wrong drop goes back and is a miss for that word, 5 right ones finish it', async ({ context, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FIT[0]); await setUp(page, context, 'drag', { pics }); await toGame(page, 'drag', FIT[0]);
  for (const size of FIT) { await page.setViewportSize(size); await page.waitForTimeout(400); const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `drag-${pics ? 'pics' : 'plain'}-${size.width}x${size.height}.png`) }); expect.soft(bad, `drag ${size.width}x${size.height}: ` + bad.join(' | ')).toEqual([]); expect.soft(await page.locator('.ddword').evaluateAll(els => Math.min(...els.map(e => Math.min(e.getBoundingClientRect().height, e.getBoundingClientRect().width)))), 'big enough to grab').toBeGreaterThanOrEqual(56); }
  await page.setViewportSize(FIT[0]); await page.waitForTimeout(300);
  expect(await page.locator('.ddword .hpic').count()).toBe(pics ? 5 : 0);
  const ids = await page.locator('.ddword').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.id!)); expect(ids.length).toBe(5);
  await place(page, ids[0], ids[1]); await expect(page.locator('.tfmsg')).toContainText('Not that one'); await page.waitForTimeout(700);
  await expect(page.locator(`.ddword[data-id="${ids[0]}"]`)).toBeVisible(); await expect(page.locator('.ddslot.ok')).toHaveCount(0);
  await place(page, ids[1], ids[1]); await expect(page.locator(`.ddslot[data-id="${ids[1]}"].ok .ddcheck`)).toBeVisible(); await page.screenshot({ path: path.join(SHOTS, `drag-${pics ? 'pics' : 'plain'}-one-right.png`) });
  for (const id of ids.filter(x => x !== ids[1])) await place(page, id, id);
  await expect(page.locator('.ddslot.ok')).toHaveCount(5); await page.waitForTimeout(1200);
  const saved: Record<string, any> = await page.evaluate(() => { const o: any = {}, m = (window as any).__mem; Object.keys(m).forEach(k => { const x = /students\/s1\/words\/([^/]+)$/.exec(k); if (x) o[x[1]] = m[k]; }); return o; });
  expect(saved[ids[0]]?.wrong?.match, 'the miss is counted for the word he put in the wrong place').toBe(1); expect(saved[ids[1]]?.right?.match).toBe(1); expect(saved[ids[1]]?.wrong?.match).toBeUndefined();
});
test('drag and drop with a finger', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1024, height: 768 } }), page = await context.newPage();
  await setUp(page, context, 'drag', { pics: true }); await toGame(page, 'drag', { width: 1024, height: 768 });
  const id = (await page.locator('.ddword').first().getAttribute('data-id'))!, a = (await page.locator(`.ddword[data-id="${id}"]`).boundingBox())!, b = (await page.locator(`.ddslot[data-id="${id}"]`).boundingBox())!, cdp = await context.newCDPSession(page);
  const from = { x: a.x + a.width / 2, y: a.y + a.height / 2 }, to = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * i / 10, y: from.y + (to.y - from.y) * i / 10 }] });
  await page.screenshot({ path: path.join(SHOTS, 'drag-finger-on-the-way.png') });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator(`.ddslot[data-id="${id}"].ok`)).toBeVisible(); await context.close();
});
const learning = (sp: number, right: Record<string, number>) => ({ s: 'learning', right, wrong: {}, rightDays: ['2026-12-01'], recheck: 0, sp, due: '2020-01-01', gap: 1, recent: [1], first: '2020-01-01', last: '2020-01-01', lastAct: '', m: 0, src: 'new' });
for (const game of ['mc', 'mc2', 'match', 'race', 'shoot', 'whack', 'catch', 'truefalse', 'flash', 'trace', 'memory']) test('the picture on a new word in ' + game + ', and none in its last round', async ({ context, page }) => {
  test.setTimeout(90_000);
  const ids = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8')).levels.slice(0, game === 'match' ? 999 : 2).flatMap((l: any) => l.ids);
  for (const last of [false, true]) {
    const p = last ? await context.newPage() : page; await p.setViewportSize(FIT[1]);
    // last round: a right answer now would master the word (2 steps done, 2 kinds of question)
    await setUp(p, context, game, { pics: true, words: Object.fromEntries(ids.map((id: string) => [id, last ? learning(2, { heb_to_meaning: 1, meaning_to_heb: 1 }) : learning(0, {})])) });
    await toGame(p, game, FIT[1]); await p.waitForTimeout(game === 'trace' ? 2300 : 900);
    // memory flip: count at the moment a Hebrew card is face up (two cards that do not match turn back by themselves)
    const up = game !== 'memory' ? -1 : await p.evaluate(async () => { for (let i = 0; i < 40; i++) { const h = document.querySelector('.mc.up.he'); if (h) return h.querySelectorAll('.hpic').length; const d = Array.from(document.querySelectorAll('.mc.down')) as HTMLElement[]; d[i % d.length]?.click(); await new Promise(r => setTimeout(r, 250)); } return -2; });
    expect(up, 'a Hebrew card was turned over').not.toBe(-2);
    await p.screenshot({ path: path.join(SHOTS, `picture-${game}-${last ? 'last-round-none' : 'new'}.png`) });
    const n = up >= 0 ? up : await p.locator('#v-q .hpic, #fcPic:not(.hidden)').count();
    if (last) expect(n, game + ': no picture in the last round').toBe(0); else expect(n, game + ': picture while new').toBeGreaterThan(0);
    const bad = await problems(p); expect.soft(bad, game + ' ' + last + ': ' + bad.join(' | ')).toEqual([]);
  }
});
test('say it 3 times, and the extra games menu', async ({ context, page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FIT[0]); await setUp(page, context, 'intro', { pics: true });
  await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await page.locator('#startBtn').click();
  await expect(page.locator('#meet3')).toHaveText('Say the word and its translation out loud 3 times.'); await expect(page.locator('#meetGo')).toHaveText('I said it 3 times ✓'); await expect(page.locator('#meetPic')).toBeVisible(); await expect(page.locator('#meetSay button')).toHaveCount(1); await expect(page.locator('#meetForms')).toBeHidden();
  for (const size of FIT) { await page.setViewportSize(size); await page.waitForTimeout(300); const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `say-it-${size.width}x${size.height}.png`) }); expect.soft(bad, 'say it ' + size.width + ': ' + bad.join(' | ')).toEqual([]); }
  const p = await context.newPage(); await setUp(p, context, 'mc', { pics: true }); await p.setViewportSize(FIT[0]); await p.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await expect(p.locator('#extraBtn')).toBeVisible(); for (const size of FIT) { await p.setViewportSize(size); await p.waitForTimeout(300); const bad = await problems(p); expect.soft(bad, 'home ' + size.width + ': ' + bad.join(' | ')).toEqual([]); }
  await p.setViewportSize(FIT[0]); await p.screenshot({ path: path.join(SHOTS, 'home-extra-games.png') });
  for (const g of ['trace', 'memory']) { await p.locator('#extraBtn').click(); await expect(p.locator('#v-extra')).toBeVisible(); if (g === 'trace') await p.screenshot({ path: path.join(SHOTS, 'extra-games.png') });
    await p.locator(`.extrag[data-g="${g}"]`).click(); await expect(p.locator('#v-q')).toHaveAttribute('data-game', g); const n = await p.locator('#qCount').textContent(); await p.locator('#skipBtn').click(); await expect(p.locator('#v-q')).toHaveAttribute('data-game', g); void n; await p.locator('#stopBtn').click(); if (await p.locator('#v-done:not(.hidden)').count()) await p.locator('#finishBtn').click(); await expect(p.locator('#v-home')).toBeVisible(); }
});

/* ---------- owner 2026-12-24: timed matching, an extra game (6, 9 or 12 pairs against the clock) ---------- */
const PHONE = { width: 390, height: 844 };
/* the 14 longest meanings of the list (the hardest to fit), all words he already met */
const longWords = () => Object.fromEntries((BANK().entries as any[]).filter(e => e.en).sort((a, b) => b.en.length - a.en.length).slice(0, 14).map((e, i) => [e.id, i % 3 ? NEARLY : MASTERED]));
const cutOff = (p: Page) => p.evaluate(() => Array.from(document.querySelectorAll('#pairBoard .paircard')).filter(b => { const r = b.getBoundingClientRect(), s = b.firstElementChild!.getBoundingClientRect(); return s.width > r.width || s.height > r.height || (b.firstElementChild as HTMLElement).scrollWidth > b.clientWidth + 1; }).map(b => b.textContent + ' ' + getComputedStyle(b).fontSize));
async function matchAll(p: Page) {
  const meaning: Record<string, string> = Object.fromEntries((BANK().entries as any[]).map(e => [e.he, String(e.en).trim().toLowerCase()]));
  for (;;) {
    const he = p.locator('#pairBoard .paircard.he:not(.gone)').first(); if (!await he.count()) return;
    const want = await he.textContent(), texts = await p.locator('#pairBoard .paircard.en').evaluateAll(els => els.map(e => e.classList.contains('gone') ? '' : e.textContent!.trim().toLowerCase()));
    await he.click(); await p.locator('#pairBoard .paircard.en').nth(texts.indexOf(meaning[want!])).click();
  }
}
test('timed matching: every size fits every screen, a wrong pair costs nothing, and only a faster time is a record', async ({ context, page: p }) => {
  test.setTimeout(120_000);
  await p.setViewportSize(FIT[0]); await setUp(p, context, 'intro', { words: longWords() });
  await p.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home')).toBeVisible({ timeout: 20_000 });
  const saved = () => p.evaluate(() => { const m = (window as any).__mem, base = 'shorashimPath/b3-2026/tc/students/s1/'; return { best: m[base + 'points/unlocked/best:match-12'] || 0, rest: JSON.stringify(Object.keys(m).filter(k => k.startsWith(base) && !/best:|\/daily/.test(k)).sort().map(k => [k, m[k]])).replace(/"best:match-\d+":\d+/g, '') }; });
  const before = await saved();
  await p.locator('#extraBtn').click(); await expect(p.locator('#pairsBtn')).toBeVisible(); await p.screenshot({ path: path.join(SHOTS, 'matching-1-extra-games.png') });
  for (const size of [...FIT, PHONE]) { await p.setViewportSize(size); await p.waitForTimeout(300); const bad = await problems(p); expect.soft(bad, 'extra games ' + size.width + ': ' + bad.join(' | ')).toEqual([]); }
  await p.locator('#pairsBtn').click();
  for (const size of [...FIT, PHONE]) { await p.setViewportSize(size); await p.waitForTimeout(300); const bad = await problems(p); expect.soft(bad, 'sizes ' + size.width + ': ' + bad.join(' | ')).toEqual([]); }
  for (const n of [6, 9, 12]) {
    await p.locator(`.pairn[data-n="${n}"]`).click(); await expect(p.locator('#pairBoard .paircard')).toHaveCount(n * 2);
    for (const size of [...FIT, PHONE]) {
      await p.setViewportSize(size); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `matching-${n}-pairs-${size.width}x${size.height}.png`) });
      const bad = await problems(p); expect.soft(bad, `${n} pairs ${size.width}x${size.height}: ` + bad.join(' | ')).toEqual([]); expect.soft(await cutOff(p), `${n} pairs ${size.width}x${size.height}: words cut off`).toEqual([]);
    }
    await p.setViewportSize(FIT[0]); if (n < 12) await p.locator('#pairStop').click();
  }
  // a wrong pair turns red, and the board stays as it was
  const meaning = (BANK().entries as any[]), he = p.locator('#pairBoard .paircard.he').first();
  const heText = await he.textContent(), en = await p.locator('#pairBoard .paircard.en').evaluateAll(els => els.map(x => x.textContent!)), right = meaning.filter(x => x.he === heText).map(x => x.en);
  await he.click(); await expect(he).toHaveClass(/on/); await p.locator('#pairBoard .paircard.en').nth(en.findIndex(t => !right.includes(t))).click(); await expect(p.locator('#pairBoard .no')).toHaveCount(2); await expect(p.locator('#pairCount')).toHaveText('0 of 12 matched');
  await matchAll(p); await expect(p.locator('#pairTitle')).toHaveText('🏆 New record!'); await expect(p.locator('#pairBest')).toContainText('first time for 12 pairs');
  for (const size of [...FIT, PHONE]) { await p.setViewportSize(size); await p.waitForTimeout(300); const bad = await problems(p); expect.soft(bad, 'finished ' + size.width + ': ' + bad.join(' | ')).toEqual([]); }
  await p.setViewportSize(FIT[0]); await p.screenshot({ path: path.join(SHOTS, 'matching-new-record.png') });
  const after = await saved(); expect(after.best).toBeGreaterThan(0); expect(after.rest, 'no word, point, level or reward changed').toBe(before.rest);
  // a faster time was saved on another computer meanwhile: it wins, and stays
  await p.evaluate(() => { (window as any).__mem['shorashimPath/b3-2026/tc/students/s1/points/unlocked/best:match-12'] = 1; });
  await p.locator('#pairAgain').click(); await matchAll(p); await expect(p.locator('#v-matchdone')).toBeVisible();
  expect((await saved()).best).toBe(1); await p.locator('#pairOther').click(); await expect(p.locator('#v-matchpick')).toBeVisible(); await p.screenshot({ path: path.join(SHOTS, 'matching-2-how-many-pairs.png') });
  // the arrow at the top goes back to his levels in the middle of a game
  await p.locator('.pairn[data-n="6"]').click(); await p.locator('header .back').click(); await expect(p.locator('#v-home')).toBeVisible();
});
test('timed matching: only the sizes he has enough words for are open', async ({ context, page: p }) => {
  await p.setViewportSize(FIT[0]); await setUp(p, context, 'mc');   // 8 words
  await p.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await p.locator('#extraBtn').click(); await p.locator('#pairsBtn').click();
  await expect(p.locator('.pairn[data-n="6"]')).toBeEnabled(); await expect(p.locator('.pairn[data-n="9"]')).toBeDisabled(); await expect(p.locator('.pairn[data-n="9"]')).toContainText('1 more word'); await expect(p.locator('.pairn[data-n="12"]')).toContainText('4 more words');
  await p.screenshot({ path: path.join(SHOTS, 'matching-some-sizes-locked.png') });
});
