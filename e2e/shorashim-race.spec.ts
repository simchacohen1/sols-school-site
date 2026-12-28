import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { BASE } from './helpers/synthetic-site';
import { problems } from './helpers/shorashim-layout';
import { setUp } from './helpers/shorashim-local';

// Word race (owner 2026-12-27): it fills the screen, and it is ONE race over several words. Local and synthetic, a made-up boy.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this layout sweep');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-race-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const SIZES = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }, { width: 1093, height: 614 }, { width: 820, height: 1180 }, { width: 390, height: 844 }];
const WAY = { he: 'heb_to_meaning', en: 'meaning_to_heb' };

async function toRace(page: Page, way?: 'he' | 'en', n = 5) {
  await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 20_000 });
  await page.evaluate(([w, n]: any) => { const R = (window as any).ShorashimRounds; R.planRound = () => [{ game: 'race', n }]; if (w) { const f = R.raceItems; R.raceItems = (a: any, k: number, m: any) => f(a, k, m).map((x: any) => ({ ...x, activity: w })); } }, [way ? WAY[way] : '', n]);
  await page.locator('#startBtn').click();
  for (let i = 0; i < 40 && !(await page.locator('#v-q:not(.hidden) .racetrack').count()); i++) { if (await page.locator('#v-meet:not(.hidden)').count()) await page.locator('#meetGo').click(); await page.waitForTimeout(150); }
  await expect(page.locator('.racetrack')).toBeVisible();
}

for (const pics of [true, false]) for (const way of ['he', 'en'] as const) test(`screens: ${way === 'he' ? 'Hebrew to English' : 'English to Hebrew'} ${pics ? 'with' : 'without'} pictures`, async ({ context, page }) => {
  test.setTimeout(120_000);
  await setUp(page, context, 'race', { pics }); await page.setViewportSize(SIZES[0]); await toRace(page, way);
  for (const z of SIZES) { await page.setViewportSize(z); await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, `race-${way}-${pics ? 'pics' : 'plain'}-${z.width}x${z.height}.png`) }); if (!process.env.FTT_BEFORE) expect(await problems(page), `${z.width}x${z.height}`).toEqual([]); }
});

/* ---------- one race over all the words ---------- */
const BANK = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shorashim', 'revamp', 'bank.json'), 'utf8'));
const HE = new Map<string, string>(BANK.entries.map((e: any) => [e.he, e.id]));
const P = 'shorashimPath/b3-2026/tc/students/s1/';
const front = async (page: Page) => HE.get((await page.locator('.rcword .he').innerText()).trim())!;
const total = (page: Page) => page.evaluate(p => (window as any).__mem[p + 'points/total'] ?? (window as any).__mem[p + 'points'].total, P);
const saved = (page: Page) => page.evaluate(p => { const m = (window as any).__mem, o: any = {}; Object.keys(m).filter(k => k.startsWith(p + 'words/')).forEach(k => { const [id, f] = k.slice((p + 'words/').length).split('/'); if (f) (o[id] = o[id] || {})[f] = m[k]; else o[id] = Object.assign(o[id] || {}, m[k]); }); return o; }, P) as Promise<any>;
const sum = (o: any) => Object.values(o || {}).reduce((a: number, b: any) => a + Number(b), 0);
const car = (page: Page) => page.locator('#rcYou').evaluate(e => Number((e as HTMLElement).style.getPropertyValue('--p')));
const bot = (page: Page) => page.locator('#rcBot').evaluate(e => Number((e as HTMLElement).style.getPropertyValue('--p')));
const pace = (page: Page, ms: number) => page.addInitScript(v => { let g: any; Object.defineProperty(window, 'ShorashimGames', { configurable: true, get: () => g, set: x => { g = x; g.RACE.perWordMs = v; } }); }, ms);
const right = async (page: Page) => { const id = await front(page); await page.locator(`.rcanswers .choice[data-id="${id}"]`).click(); return id; };
const onQ = (page: Page, i: number) => expect(page.locator('#qCount')).toContainText(`Question ${i} of 5`, { timeout: 15_000 });

/* "correct" and "not this one" are wholly inside their answer (they were cut off at the bottom) */
const notCut = async (page: Page) => expect(await page.locator('.rcanswers .choice').evaluateAll(l => l.filter(e => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map(e => e.className)), 'nothing cut off in an answer').toEqual([]);

/* plays 5 words; wrongAt = the questions where he taps a wrong answer first */
async function play(page: Page, wrongAt: number[] = [], before = async (_i: number) => {}) {
  const ids: string[] = [];
  for (let i = 1; i <= 5; i++) {
    await onQ(page, i); await before(i); const id = await front(page);
    if (wrongAt.includes(i)) { const c = await car(page); await page.locator(`.rcanswers .choice:not([data-id="${id}"])`).first().click(); await expect(page.locator('.rcpos')).toContainText('Try another'); await notCut(page); expect(await car(page), 'a wrong answer does not move the car').toBe(c); }
    await right(page); await notCut(page); ids.push(id); expect(await car(page), `after word ${i}`).toBeCloseTo(i / 5, 5);
    if (i < 5) await expect(page.locator('.rcgame[data-end]'), 'no finish before the last word').toHaveCount(0);
  }
  return ids;
}

test('a fast boy wins: one track, the robot never starts over, every word once, the finish only at the last word', async ({ context, page }) => {
  await setUp(page, context, 'race'); await pace(page, 60_000); await page.setViewportSize(SIZES[0]); await toRace(page, 'he'); const t0 = await total(page);
  await page.evaluate(() => { (document.querySelector('.rcgame') as any).__same = true; }); let b = 0;
  const ids = await play(page, [], async () => { expect(await page.evaluate(() => (document.querySelector('.rcgame') as any).__same), 'the same track').toBe(true); const x = await bot(page); expect(x, 'the robot only goes forward').toBeGreaterThanOrEqual(b); b = x; });
  await expect(page.locator('.rcgame')).toHaveAttribute('data-end', 'won'); await expect(page.locator('.rcpos')).toHaveText('🏁 You won the race!'); await page.screenshot({ path: path.join(SHOTS, 'race-won.png') });
  expect(new Set(ids).size, 'five different words').toBe(5);
  await expect(page.locator('#v-done')).toBeVisible({ timeout: 10_000 });
  const w = await saved(page); for (const id of ids) expect(sum(w[id].right), id + ' counted once').toBe(1);
  const won = await total(page) - t0;

  // the same five right answers against a robot that is already there: he still finishes, every word counts, and only the one winning bonus is missing
  const slow = await context.newPage(); await setUp(slow, context, 'race'); await pace(slow, 200); await slow.setViewportSize(SIZES[0]); await toRace(slow, 'he'); const s0 = await total(slow);
  await expect(slow.locator('.rcpos')).toContainText('The robot is at the finish', { timeout: 10_000 });
  const late = await play(slow); await expect(slow.locator('.rcgame')).toHaveAttribute('data-end', 'lost'); await slow.screenshot({ path: path.join(SHOTS, 'race-lost.png') });
  await expect(slow.locator('#v-done')).toBeVisible({ timeout: 10_000 });
  const sw = await saved(slow); for (const id of late) expect(sum(sw[id].right), id + ' counted once').toBe(1);
  expect(won - (await total(slow) - s0), 'winning gives 5 points once, not for each word').toBe(5);
});

test('a wrong answer: the car waits, he corrects it, and the word is saved once as missed', async ({ context, page }) => {
  await setUp(page, context, 'race'); await pace(page, 60_000); await page.setViewportSize(SIZES[0]); await toRace(page, 'he');
  const ids = await play(page, [2, 4]); await expect(page.locator('#v-done')).toBeVisible({ timeout: 10_000 });
  const w = await saved(page);
  ids.forEach((id, i) => { const miss = i === 1 || i === 3; expect([sum(w[id].right), sum(w[id].wrong)], id).toEqual(miss ? [0, 1] : [1, 0]); });
});

test('leaving in the middle: the answered words stay saved, the race stops, and coming back gives nothing twice', async ({ context, page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
  await setUp(page, context, 'race'); await pace(page, 1500); await page.setViewportSize(SIZES[0]); await toRace(page, 'he');
  await onQ(page, 1); const a = await right(page); await onQ(page, 2); const b = await right(page); await onQ(page, 3);
  const t = await total(page); await page.locator('a.back').first().click(); await expect(page.locator('#v-home')).toBeVisible(); await page.waitForTimeout(2500);
  expect(await page.locator('.rcgame').evaluateAll(l => l.filter(e => (e as HTMLElement).offsetParent).length), 'no race on screen').toBe(0); expect(await total(page), 'nothing added after he left').toBe(t);
  let w = await saved(page); expect([sum(w[a].right), sum(w[b].right)]).toEqual([1, 1]); expect(Object.keys(w).filter(id => sum(w[id].right) + sum(w[id].wrong) > 0).sort()).toEqual([a, b].sort());
  await page.locator('#startBtn').click(); await expect(page.locator('.racetrack')).toBeVisible({ timeout: 15_000 }); await onQ(page, 1); expect(await car(page), 'a new race starts at the start').toBe(0); expect(await total(page)).toBe(t);
  expect(errors).toEqual([]);
});

test('the longest meanings of the whole word bank fit in an answer, also when it is marked', async ({ context, page }) => {
  const long = BANK.entries.map((e: any) => e.en).sort((a: string, b: string) => b.length - a.length).slice(0, 60);
  for (const pics of [true, false]) {
    const p = pics ? page : await context.newPage(); await setUp(p, context, 'race', { pics }); await p.setViewportSize(SIZES[0]); await toRace(p, 'he');
    for (const z of SIZES) { await p.setViewportSize(z); await p.waitForTimeout(300);
      const bad = await p.evaluate(list => { const b = document.querySelector('.rcanswers .choice')!, t = Array.from(b.childNodes).find(x => x.nodeType === 3) || b.querySelector('.ctext')!, out: string[] = [];
        for (const mark of ['', 'right', 'wrong']) for (const en of list) { t.textContent = en; b.classList.remove('right', 'wrong'); if (mark) b.classList.add(mark); b.classList.toggle('long', en.length > 8); if (b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) out.push(en + ' ' + mark); } return out; }, long);
      expect(bad, `${pics ? 'with' : 'without'} pictures ${z.width}x${z.height}`).toEqual([]); }
  }
});

test('on a phone under the taller header of the real site (Back and Home on top) nothing covers the answers', async ({ context, page }) => {
  await setUp(page, context, 'race', { pics: true }); await page.setViewportSize({ width: 390, height: 844 }); await toRace(page, 'he');
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'height:98px;flex:none'; document.body.prepend(d); });
  for (const z of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) { await page.setViewportSize(z); await page.waitForTimeout(400);
    const r = await page.evaluate(() => { const b = (q: string) => document.querySelector(q)!.getBoundingClientRect(), a = Math.max(...Array.from(document.querySelectorAll('.rcanswers .choice')).map(e => e.getBoundingClientRect().bottom)); return { answers: a, skip: b('#skipBtn').top, stop: b('#stopBtn').top, end: Math.max(b('#skipBtn').bottom, b('#stopBtn').bottom), h: innerHeight }; });
    expect(r.answers, `${z.width}x${z.height}`).toBeLessThanOrEqual(Math.min(r.skip, r.stop)); expect(r.end, `${z.width}x${z.height}: all on the screen`).toBeLessThanOrEqual(r.h); }
});

// This page already has the Back and Home row, so 64 more pixels make the header as tall as on staging (measured on a 390x844 staging screenshot: 217).
for (const way of ['he', 'en'] as const) test(`under the site header every answer keeps its picture and word inside (${way === 'en' ? 'Hebrew answers' : 'English answers'})`, async ({ context, page }) => {
  await setUp(page, context, 'race', { pics: true }); await page.setViewportSize(SIZES[0]); await toRace(page, way);
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'tall'; d.style.cssText = 'flex:none'; document.body.prepend(d); });
  for (const z of [...SIZES, { width: 375, height: 667 }]) { await page.setViewportSize(z); await page.evaluate(h => { document.getElementById('tall')!.style.height = h + 'px'; }, z.width < 700 ? 64 : 44); await page.waitForTimeout(400);
    expect(await page.evaluate(() => Array.from(document.querySelectorAll('.rcanswers .choice')).filter(b => { const r = b.getBoundingClientRect(); return b.scrollHeight > b.clientHeight + 1 || Array.from(b.querySelectorAll('.cpic')).some(p => { const q = p.getBoundingClientRect(); return q.top < r.top - 1 || q.bottom > r.bottom + 1; }); }).map(b => b.textContent)), `${z.width}x${z.height}`).toEqual([]); expect(await page.evaluate(() => document.querySelector('#v-q .question')!.getBoundingClientRect().bottom - Math.max(...['skipBtn', 'stopBtn'].map(i => document.getElementById(i)!.getBoundingClientRect().bottom))), `${z.width}x${z.height}: buttons inside the card`).toBeGreaterThanOrEqual(0); }
});

test('meeting a new word on a phone: nothing covers "I said it 3 times", and every word fits in the card', async ({ context, page }) => {
  const BANK = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shorashim', 'revamp', 'bank.json'), 'utf8'));
  await setUp(page, context, 'intro', { pics: true }); await page.setViewportSize({ width: 390, height: 844 }); await page.goto(BASE + '/shorashim/revamp/index.html'); await page.locator('#startBtn').click(); await expect(page.locator('#v-meet')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'height:98px;flex:none'; document.body.prepend(d); });   // the taller header of the real site
  for (const z of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) { await page.setViewportSize(z); await page.waitForTimeout(400);
    expect(await page.evaluate(() => { const g = document.getElementById('meetGo')!, b = g.getBoundingClientRect(); return b.bottom <= innerHeight && g.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), `${z.width}x${z.height}: the button can be tapped`).toBe(true);
    expect(await page.evaluate(list => { const e = document.getElementById('meetEn')!, h = document.getElementById('meetHe')!, c = document.querySelector('.card.meet')!, a = e.innerHTML, k = h.textContent, out: string[] = [];
      for (const [he, en] of list) { h.textContent = he; e.innerHTML = en.replace(/\//g, '/<wbr>'); if (c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > innerWidth) out.push(en); } e.innerHTML = a; h.textContent = k; return out; }, BANK.entries.map((x: any) => [x.he, x.en])), `${z.width}x${z.height}`).toEqual([]); }
  await page.locator('#meetGo').click();
});

/* ---------- only English is read, also on a computer with a Hebrew voice ---------- */
for (const hebrew of [true, false]) test(`only English is read aloud (${hebrew ? 'with' : 'without'} a Hebrew voice)`, async ({ context, page }) => {
  const voice = async (p: Page) => p.addInitScript(heb => {
    const said: any[] = (window as any).__said = [], voices = [{ lang: 'en-US', name: 'English', localService: true, default: true }].concat(heb ? [{ lang: 'he-IL', name: 'Hebrew', localService: true, default: false }] : []);
    (window as any).SpeechSynthesisUtterance = class { text: string; lang = ''; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, speak(u: any) { said.push({ t: u.text, l: u.lang || (u.voice && u.voice.lang) || '' }); setTimeout(() => { if (u.onstart) u.onstart(); if (u.onend) u.onend(); }, 20); }, cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {} } });
    let v: any; Object.defineProperty(window, 'SolsVoice', { configurable: true, get: () => v, set: x => { const f = x.speak; x.speak = function (t: string, ...r: any[]) { said.push({ t, l: 'asked' }); return f.call(this, t, ...r); }; v = x; } });
  }, hebrew);
  const none = async (p: Page, what: string) => { const s = await p.evaluate(() => (window as any).__said); expect(s.length, what + ': something was read').toBeGreaterThan(0); for (const x of s) { expect(x.t, what).not.toMatch(/[֐-׿]/); expect(x.l, what).not.toMatch(/^he/); } };
  // meeting a new word
  await setUp(page, context, 'intro'); await voice(page); await page.goto(BASE + '/shorashim/revamp/index.html'); await page.locator('#startBtn').click(); await expect(page.locator('#v-meet')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => (window as any).__said.length), 'nothing is read by itself').toBe(0); await page.locator('#v-meet [data-say]').first().click(); await none(page, 'new word');
  // a word put in its place, and every 🔊 of the match board
  const p2 = await context.newPage(); await setUp(p2, context, 'drag'); await voice(p2); await p2.goto(BASE + '/shorashim/revamp/index.html'); await p2.locator('#startBtn').waitFor(); await p2.evaluate(() => { (window as any).ShorashimRounds.planRound = () => [{ game: 'drag', n: 5 }]; }); await p2.locator('#startBtn').click();
  for (let i = 0; i < 12 && !(await p2.locator('.ddword').count()); i++) { if (await p2.locator('#v-meet:not(.hidden)').count()) await p2.locator('#meetGo').click(); await p2.waitForTimeout(300); }
  const id = await p2.locator('.ddword').first().getAttribute('data-id'); await p2.locator('.ddword').first().click(); await p2.locator(`.ddslot[data-id="${id}"] .ddplace`).click(); await p2.waitForTimeout(500); await none(p2, 'drag and drop');
  // the review card he turns over
  const p3 = await context.newPage(); const m = { s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 1 }, wrong: {}, rightDays: ['2020-01-01'], recheck: 0, sp: 4, due: '2020-01-01', gap: 1, recent: [], first: '2020-01-01', last: '2020-01-01', lastAct: '', m: 0, src: 'new' };
  await setUp(p3, context, '', { cards: true, words: Object.fromEntries(BANK.levels[0].ids.map((x: string) => [x, m])) }); await voice(p3); await p3.goto(BASE + '/shorashim/revamp/index.html'); await p3.locator('#startBtn').click(); await expect(p3.locator('#v-cards')).toBeVisible();
  expect(await p3.evaluate(() => (window as any).__said.length), 'nothing is read before he taps').toBe(0); await p3.locator('#cdFace').click(); await none(p3, 'review card');
});
