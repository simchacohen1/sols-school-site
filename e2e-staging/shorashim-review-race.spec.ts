import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials } from './staging-common';
// Shorashim: Continue Learning starts with the day's review cards, then new words (owner 2026-12-26, phase 2); and one word race over 5 words with a steady
// robot (owner 2026-12-27). What is really saved: his own report never, a check once for each word, a race word once, the winning bonus once.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-review-race-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boyA2 = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA2 || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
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

test('review cards first and one race over 5 words: what he sees and what is saved', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-REVIEW-RACE'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'review-race', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  /* everything the page asks to have read aloud, on a computer that also has a Hebrew voice */
  const heard: { t: string; l: string }[] = []; await ctx.exposeFunction('__heard', (t: string, l: string) => { heard.push({ t, l }); });
  await ctx.addInitScript(() => {
    const voices = [{ lang: 'en-US', name: 'English', localService: true, default: true }, { lang: 'he-IL', name: 'Hebrew', localService: true, default: false }];
    (window as any).SpeechSynthesisUtterance = class { text: string; lang = ''; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, speak(u: any) { (window as any).__heard(String(u.text), String(u.lang || (u.voice && u.voice.lang) || '')); setTimeout(() => { if (u.onstart) u.onstart(); if (u.onend) u.onend(); }, 20); }, cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {} } });
    let v: any; Object.defineProperty(window, 'SolsVoice', { configurable: true, get: () => v, set: x => { const f = x.speak; x.speak = function (t: string, ...r: any[]) { (window as any).__heard(String(t), 'asked'); return f.call(this, t, ...r); }; v = x; } });
  });
  const english = (what: string) => { expect(heard.length, what + ': something was read').toBeGreaterThan(0); for (const h of heard) { expect(h.t, what).not.toMatch(/[\u0590-\u05ff]/); expect(h.l, what).not.toMatch(/^he/i); } };
  const json = async (f: string) => (await fetch(SITE + '/shorashim/revamp/' + f + '?v=' + Date.now())).json();
  const bank = await json('bank.json');
  const s = await ctx.newPage(), errors: string[] = []; s.on('pageerror', e => errors.push(String(e)));
  const mine = (fn: string, arg: any = null) => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return null; }
    if (f === 'start') { await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
    if (f === 'points') { const p = (await store.load()).points; return Number((p && p.total) || 0); }
    if (f === 'learn') { const m: any = {}; a.forEach((x: string) => { m[x] = Object.assign(E.newWord('2026-12-01'), { due: '2020-01-01' }); }); await store.saveWords(m); return null; }
    if (f === 'words') return (await store.load()).words || {};
    if (f === 'master') { const m: any = {}; a.forEach((x: string) => { m[x] = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 2 }, due: '2099-01-01' }); }); await store.saveWords(m); return null; }
    return null;
  }, [fn, arg, CLASS, STUDENTS[0]]) as Promise<any>;
  const open = async () => { await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const by = new Map<string, any>(bank.entries.map((e: any) => [e.id, e])), ids: string[] = bank.levels.flatMap((l: any) => l.ids);
  const sizes = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }, { width: 1093, height: 614 }, { width: 820, height: 1180 }, { width: 390, height: 844 }];
  const hangs = (p: Page) => p.evaluate(() => { const c = document.querySelector('#v-cards .card, #v-cards > div')!.getBoundingClientRect(); return Array.from(document.querySelectorAll('#cdRow .btn, #cdFace, #cdBoard .choice')).filter(e => { const r = e.getBoundingClientRect(); return r.width > 2 && (r.bottom > c.bottom + 1 || r.right > c.right + 1 || r.left < c.left - 1 || (e.classList.contains('choice') && e.scrollHeight > e.clientHeight + 1)); }).map(e => e.id || e.className); });   // a button hanging over the edge of the card, or a tile with its picture or word cut off
  const sweep = async (name: string) => { for (const z of sizes) { await s.setViewportSize(z); await s.waitForTimeout(500); const w = `${name}-${z.width}x${z.height}`; await shot(s, w); await noScroll(s, w); expect(await overlaps(s), 'nothing overlaps: ' + w).toEqual([]); expect(await hangs(s), 'inside the card: ' + w).toEqual([]); } await s.setViewportSize(sizes[0]); };
  const card = async (got = true) => { await s.locator('#cdFace').click(); await s.locator(got ? '#cdGot' : '#cdAgain').click(); };
  const sum = (o: any) => Object.values(o || {}).reduce((a: number, b: any) => a + Number(b), 0);
  try {
    await signInBoy(s, boyA2!, CLASS); await open();
    // ---- the review cards
    await mine('clean'); await mine('start'); await mine('master', ids.slice(0, 60)); await s.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('shorashim')).forEach(k => localStorage.removeItem(k))); await open();
    await expect(s.locator('#planText')).toContainText('50 words to review first'); await shot(s, 'home');
    const w0 = JSON.stringify(await mine('words')), p0 = await mine('points');
    await s.locator('#startBtn').click(); await expect(s.locator('#cdCount')).toHaveText('🔁 Review 1 of 50'); await sweep('card'); expect(heard, 'nothing is read by itself').toEqual([]); await s.locator('#cdFace').click(); await expect(s.locator('#cdEn [data-say]')).toBeVisible(); await s.locator('#cdEn [data-say]').click(); await expect.poll(() => heard.length).toBeGreaterThan(1); english('review card'); await sweep('card-open'); await s.locator('#cdGot').click();
    await card(false); for (let i = 0; i < 6; i++) await card();
    await s.waitForTimeout(1500); expect(JSON.stringify(await mine('words')), 'Got it and Practice again save nothing to his words').toBe(w0); expect(await mine('points')).toBe(p0);
    const at = await s.locator('#cdCount').innerText(); await s.locator('#cdStop').click(); await expect(s.locator('#v-home')).toBeVisible(); await open(); await s.locator('#startBtn').click(); await expect(s.locator('#cdCount')).toHaveText(at);
    while (await s.locator('#cdMain').isVisible()) await card();
    await expect(s.locator('#cdBoard .choice')).toHaveCount(12); await sweep('pairs'); heard.length = 0; for (const b of await s.locator('#cdBoard [data-say]').all()) await b.click(); await expect.poll(() => heard.length).toBeGreaterThan(5); english('6 pairs');
    const six = await s.locator('#cdBoard .choice.he').evaluateAll(l => l.map(e => (e as HTMLElement).dataset.id!));
    await s.locator(`#cdBoard .choice.he[data-id="${six[0]}"]`).click(); await s.locator(`#cdBoard .cdtile[data-id="${six[1]}"]`).click(); await expect(s.locator('#cdMsg')).toContainText('Not a pair'); await shot(s, 'pairs-wrong'); await s.waitForTimeout(700);
    for (const id of six) { await s.locator(`#cdBoard .choice.he[data-id="${id}"]`).click(); await s.locator(`#cdBoard .cdtile[data-id="${id}"]`).click(); }
    await expect(s.locator('#cdMain')).toBeVisible({ timeout: 10000 });
    await expect.poll(async () => (await mine('points')) - p0, { timeout: 15000 }).toBe(5 * 3 + 1);
    const w1 = await mine('words'); expect(w1[six[0]].s, 'one miss: still mastered').toBe('mastered'); expect(w1[six[0]].wrong.match).toBe(1); for (const id of six.slice(1)) expect(w1[id].right.match, id + ' once').toBe(1);
    await expect(s.locator('#v-cards')).not.toContainText('New words'); await s.locator('#cdStop').click(); await expect(s.locator('#v-home')).toBeVisible();   // no way past the review (owner 2026-12-28)

    // ---- one race over 5 words
    await mine('clean'); await mine('start'); await mine('learn', ids.slice(0, 12)); await open();
    const race = async (ms: number) => { await s.evaluate(v => { (window as any).ShorashimGames.RACE.perWordMs = v; (window as any).ShorashimRounds.planRound = () => [{ game: 'race', n: 5 }]; }, ms); await s.locator('#startBtn').click();
      for (let i = 0; i < 30 && !(await s.locator('.racetrack').isVisible()); i++) { if (await s.locator('#v-meet').isVisible()) await s.locator('#meetGo').click(); await s.waitForTimeout(300); }   // new words are met first, never in the middle of a race
      await expect(s.locator('.racetrack')).toBeVisible(); };
    const answer = async () => { // from what is on screen: the Hebrew names the word, or the English does
      const heb = await s.locator('.rcword .he').count(), t = (await s.locator(heb ? '.rcword .he' : '.rcword .en').first().innerText()).trim(), on = await s.locator('.rcanswers .choice').evaluateAll(l => l.map(b => (b as HTMLElement).dataset.id!));
      return on.find(i => (heb ? by.get(i).he : by.get(i).en) === t) || ''; };
    const run = async (name: string, miss = 0) => { const got: string[] = []; for (let i = 1; i <= 5; i++) { await expect(s.locator('#qCount')).toContainText(`Question ${i} of 5`, { timeout: 15000 }); const id = await answer(); expect(id, 'the answer is on the board').not.toBe('');
        if (i === miss) { await s.locator(`.rcanswers .choice:not([data-id="${id}"])`).first().click(); await expect(s.locator('.rcpos')).toContainText('Try another'); await shot(s, name + '-wrong-answer'); }
        if (i === 3) await shot(s, name + '-middle'); await s.locator(`.rcanswers .choice[data-id="${id}"]`).click(); got.push(id); } await expect(s.locator('.rcgame')).toHaveAttribute('data-end', /won|lost/); await s.waitForTimeout(650); await shot(s, name + '-end'); return got; };
    await race(60000); await sweep('race'); heard.length = 0; for (const b of await s.locator('#gameBoard [data-say]').all()) await b.click(); await expect.poll(() => heard.length).toBeGreaterThan(0); english('Word race'); const r0 = await mine('points'); const a = await run('win');
    await expect(s.locator('.rcpos')).toHaveText('🏁 You won the race!'); expect(new Set(a).size).toBe(5); await expect(s.locator('#v-done')).toBeVisible({ timeout: 10000 }); await s.waitForTimeout(1500);
    const won = (await mine('points')) - r0, w2 = await mine('words'); for (const id of a) expect([sum(w2[id].right), sum(w2[id].wrong)], id + ' once').toEqual([1, 0]);
    await mine('clean'); await mine('start'); await mine('learn', ids.slice(0, 12)); await open(); await race(200); const l0 = await mine('points'); const b = await run('lose');
    await expect(s.locator('.rcgame')).toHaveAttribute('data-end', 'lost'); await expect(s.locator('#v-done')).toBeVisible({ timeout: 10000 }); await s.waitForTimeout(1500); const w3 = await mine('words'); for (const id of b) expect(sum(w3[id].right), id + ' still counts').toBe(1);
    expect(won - ((await mine('points')) - l0), 'the winning bonus comes once').toBe(5);
    await mine('clean'); await mine('start'); await mine('learn', ids.slice(0, 12)); await open(); await race(9000); const c = await run('mistake', 2);
    await expect(s.locator('#v-done')).toBeVisible({ timeout: 10000 }); await s.waitForTimeout(1500); const w4 = await mine('words'); c.forEach((id, i) => expect([sum(w4[id].right), sum(w4[id].wrong)], id).toEqual(i === 1 ? [0, 1] : [1, 0]));
    english('the whole visit'); expect(errors).toEqual([]);
  } finally {
    await mine('clean').catch(() => undefined); await ctx.close();
    if (ownClass) tempClass('delete', CLASS);
  }
});
