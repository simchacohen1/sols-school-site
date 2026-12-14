import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Shorashim boy page: "Speed run" (10, 25 or 50 of his own words, tap the English, next word at once, one finish screen, answers saved and counted)
// and "My Words Wall" (every mastered word as a colourful tile, big count, newest first, level filter, tap flips, a word that slipped back leaves the wall).
// One screen at 1366x768, nothing overlapping, the wall scrolls inside its own box. Fictional staging accounts and the run's OWN temporary class.
// Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-speed-wall-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || alef.length < 1 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
const STUDENTS = ['test_student_alef'];
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: the page must not scroll down (${r.h} > ${r.ih})`).toBeLessThanOrEqual(r.ih + 1);
  expect(r.w, `${what}: the page must not scroll sideways`).toBeLessThanOrEqual(r.iw + 1);
};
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
// no visible control or text box may sit on top of another one
const overlaps = (p: Page) => p.evaluate(() => {
  const els = Array.from(document.querySelectorAll('button, .choice, .say, .tab, .tile, .wtile, .sidecard, .feedback, .progress, .hud, .prompt, .status, .wallcount, .speedtop, .speedmiss')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden') && !e.closest('[data-overlap-ok]');
  }) as HTMLElement[];
  const bad: string[] = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 3 && h > 3) bad.push((a.className || a.tagName) + ' / ' + (b.className || b.tagName));
  }
  return bad;
});
// every visible button must be reachable: the thing under its centre is itself (or part of it). The wall scrolls inside its own box, so only what shows in the box is checked.
const unreachable = (p: Page) => p.evaluate(() => {
  const bad: string[] = [];
  Array.from(document.querySelectorAll('button, a[href], .tab, .tile[data-id], .wtile, [data-hint], .say, .choice')).forEach((e: any) => {
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || e.closest('.hidden') || e.disabled) return;
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(x, y);
    if (!top || !(top === e || e.contains(top) || top.contains(e))) bad.push((e.id ? '#' + e.id : '') + '.' + String(e.className).replace(/\s+/g, '.') + ' "' + (e.textContent || '').trim().slice(0, 20) + '"');
  });
  return bad;
});

test('Speed run and My Words Wall: every button works, answers are saved and counted, the wall is newest first and drops slipped words', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-SPEEDWALL'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-speedwall', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const tCtx = await browser.newContext({ viewport: view }), sCtx = await browser.newContext({ viewport: view }), ownerCtx = await browser.newContext({ viewport: view });
  const ownerDb = async (fn: string, args: any) => {
    const o = await ownerCtx.newPage();
    try {
      await signInAdult(o, ownerAccount, SITE);
      await o.goto(SITE + '/', { waitUntil: 'load' });
      await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
      await o.waitForTimeout(1500);
      return await o.evaluate(async ([f, a]: any) => {
        const db = (window as any).firebase.database();
        const P = (x: string) => db.ref(x);
        const base = `shorashimPath/b3-2026/${a.cls}/students/${a.id}`;
        if (f === 'clean') { for (const id of a.ids) await P(`shorashimPath/b3-2026/${a.cls}/students/${id}`).remove().catch(() => undefined); await P(`shorashimPath/b3-2026/${a.cls}/settings`).remove().catch(() => undefined); }
        if (f === 'seed') { await P(base + '/words').update(a.words); await P(base + '/profile').update(a.profile); }
        if (f === 'read') { return JSON.stringify((await P(base + '/' + a.node).once('value')).val() || {}); }
        return 'ok';
      }, [fn, args]);
    } finally { await o.close(); }
  };
  const clean = () => ownerDb('clean', { cls: CLASS, ids: STUDENTS }).catch(e => console.warn('cleanup failed', e));
  await clean();
  try {
    const t = await tCtx.newPage(), s = await sCtx.newPage();
    for (const p of [t, s]) p.on('dialog', d => d.accept().catch(() => undefined));
    await s.addInitScript(() => {
      (window as any).__spoken = [];
      try { window.speechSynthesis.speak = (u: any) => { (window as any).__spoken.push(u.text); }; } catch (_) { /* no speech */ }
    });
    await signInAdult(t, teacherAccount, SITE);
    await signInBoy(s, alef[0], CLASS);
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await t.locator('.slider').click();
    await expect(t.locator('#status')).toHaveText('Saved');

    // his own word bank: level 1 has 6 mastered (each on a different day), 3 learning and 1 needing practice; level 2 has 4 mastered
    const vocab = JSON.parse(await (await s.request.get(SITE + '/shorashim/revamp/bank.json')).text());
    const L1: string[] = vocab.levels[0].ids, L2: string[] = vocab.levels[1].ids;
    const heOf: Record<string, string> = {}; const enOf: Record<string, string> = {};
    vocab.entries.forEach((e: any) => { heOf[e.id] = e.he; enOf[e.id] = e.en; });
    const rec = (state: string, on?: string) => ({ s: state, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, wrong: state === 'needs' ? { heb_to_meaning: 1 } : {}, rightDays: ['2026-12-01'], recheck: 0, due: state === 'mastered' ? '2099-01-01' : '2026-12-08', gap: 1, recent: [], first: '2026-12-01', last: '2026-12-08', lastAct: 'match', m: 0, src: 'new', ...(on ? { masteredOn: on } : {}) });
    const seeded: Record<string, any> = {};
    L1.slice(0, 6).forEach((id, i) => { seeded[id] = rec('mastered', '2026-12-0' + (i + 1)); });
    L1.slice(6, 9).forEach(id => { seeded[id] = rec('learning'); }); seeded[L1[9]] = rec('needs');
    L2.slice(0, 4).forEach(id => { seeded[id] = rec('mastered', '2026-12-07'); });
    await ownerDb('seed', { cls: CLASS, id: STUDENTS[0], words: seeded, profile: { start: 1, startBy: 'test', placedAt: 1, level: 1, openLevels: [1], completed: [] } });
    const order = new Map<string, number>(vocab.entries.map((e: any, i: number) => [e.id, i]));
    const masteredIds = Object.keys(seeded).filter(id => seeded[id].s === 'mastered');
    const expectedWall = masteredIds.slice().sort((a, b) => (seeded[a].masteredOn < seeded[b].masteredOn ? 1 : seeded[a].masteredOn > seeded[b].masteredOn ? -1 : (order.get(b) as number) - (order.get(a) as number)));
    const sumCounts = (words: any) => Object.values(words).reduce((tot: number, w: any) => tot + Object.values(w.right || {}).concat(Object.values(w.wrong || {})).reduce((a: number, b: any) => a + Number(b), 0), 0);
    const countsBefore = sumCounts(seeded);
    const spokenN = () => s.evaluate(() => (window as any).__spoken.length as number);

    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await expect(s.locator('#speedBtn')).toBeVisible(); await expect(s.locator('#wallBtn')).toBeVisible();
    await noScroll(s, 'home'); expect(await overlaps(s), 'home overlaps').toEqual([]);
    expect(await unreachable(s), 'home: every button reachable').toEqual([]);
    await shot(s, 'home-with-speed-run-and-words-wall-buttons');

    // ================= My Words Wall =================
    await s.locator('#wallBtn').click();
    await expect(s.locator('#v-wall')).toBeVisible();
    await expect(s.locator('#wallCount')).toHaveText('10 words mastered!');
    const tilesWall = s.locator('#wallBox .wtile');
    await expect(tilesWall).toHaveCount(10);
    expect(await tilesWall.evaluateAll(els => els.map((e: any) => e.dataset.id)), 'newest mastered first').toEqual(expectedWall);
    // Hebrew with nekudos, a picture spot, no English until it flips
    const first = tilesWall.first();
    await expect(first.locator('.wfront .he')).toHaveText(heOf[expectedWall[0]]);
    await expect(first.locator('.wfront .wpic')).toBeVisible();
    await expect(first.locator('.wback')).toBeHidden();
    await noScroll(s, 'words wall'); expect(await overlaps(s), 'words wall overlaps').toEqual([]);
    expect(await unreachable(s), 'words wall: every button and tile reachable').toEqual([]);
    await expect(s.locator('#wallBox'), 'the wall box is on screen').toBeInViewport({ ratio: 1 });
    expect(await s.locator('#wallBox').evaluate(e => getComputedStyle(e).overflowY), 'the wall scrolls inside its own box').toMatch(/auto|scroll/);
    await shot(s, 'words-wall-newest-first');
    // tapping a tile flips it to the English with a 🔊; the 🔊 reads it and does not flip it back; tapping again flips it back
    await first.click({ position: { x: 14, y: 14 } });
    await expect(first).toHaveClass(/flip/); await expect(first.locator('.wback .en')).toHaveText(enOf[expectedWall[0]]); await expect(first.locator('.wfront')).toBeHidden();
    const sp0 = await spokenN(); await first.locator('.say').click();
    await expect.poll(spokenN).toBeGreaterThan(sp0); await expect(first).toHaveClass(/flip/);
    await shot(s, 'words-wall-tile-flipped');
    await first.click({ position: { x: 14, y: 14 } }); await expect(first).not.toHaveClass(/flip/);
    // every tile flips (each one is a working button)
    for (let i = 0; i < 10; i++) { await tilesWall.nth(i).click({ position: { x: 14, y: 14 } }); await expect(tilesWall.nth(i)).toHaveClass(/flip/); }
    // the level filter: Level 1 has 6, Level 2 has 4, All has 10
    const filters = s.locator('#wallFilter button');
    await expect(filters).toHaveText(['All', 'Level 1', 'Level 2']);
    await filters.nth(1).click(); await expect(s.locator('#wallBox .wtile')).toHaveCount(6);
    await expect(s.locator('#wallFilter button.on')).toHaveText('Level 1');
    await filters.nth(2).click(); await expect(s.locator('#wallBox .wtile')).toHaveCount(4);
    await shot(s, 'words-wall-level-2-only');
    await filters.nth(0).click(); await expect(s.locator('#wallBox .wtile')).toHaveCount(10);
    await s.locator('#wallBack').click(); await expect(s.locator('#v-home')).toBeVisible();

    // ================= Speed run =================
    await s.locator('#speedBtn').click();
    await expect(s.locator('#v-speedpick')).toBeVisible();
    await expect(s.locator('#speedNote')).toContainText('14 words');
    await expect(s.locator('.speedn')).toHaveText(['10', '25', '50']);
    await noScroll(s, 'speed run picker'); expect(await overlaps(s), 'picker overlaps').toEqual([]);
    expect(await unreachable(s), 'picker: every button reachable').toEqual([]);
    await shot(s, 'speed-run-pick-10-25-50');
    await s.locator('#speedPickBack').click(); await expect(s.locator('#v-home')).toBeVisible();
    await s.locator('#speedBtn').click();

    // a speed run of 10: needs practice and learning words come first, then the rest from his mastered words
    await s.locator('.speedn[data-n="10"]').click();
    await expect(s.locator('#v-speed')).toBeVisible();
    await expect(s.locator('#speedCount')).toHaveText('Word 1 of 10');
    const seen: string[] = []; let slippedId = '';
    const answerOne = async (i: number, total: number) => {
      await expect(s.locator('#speedCount')).toHaveText(`Word ${i + 1} of ${total}`, { timeout: 8000 });
      const he = (await s.locator('#speedPrompt .he').textContent()) || '';
      const ids = Object.keys(heOf).filter(id => heOf[id] === he);
      const buttons = s.locator('#speedChoices .choice');
      await expect(buttons).toHaveCount(4);
      const dataIds: string[] = await buttons.evaluateAll(els => els.map((e: any) => e.dataset.id));
      const rightId = dataIds.find(d => ids.includes(d)) as string;
      expect(rightId, 'the right English is among the four choices for ' + he).toBeTruthy();
      seen.push(rightId);
      let pickId = rightId;
      if (!slippedId && seeded[rightId]?.s === 'mastered') { slippedId = rightId; pickId = dataIds.find(d => d !== rightId) as string; }   // the first mastered word he gets wrong
      if (i === 1) { await noScroll(s, 'speed run question'); expect(await overlaps(s), 'speed run question overlaps').toEqual([]); expect(await unreachable(s), 'speed run question: every button reachable').toEqual([]); await shot(s, 'speed-run-question'); }
      await s.locator(`#speedChoices .choice[data-id="${pickId}"]`).click();
    };
    // while it runs, a tab click says he is on a speed run (the tab does not leave it)
    await answerOne(0, 10);
    await s.locator('#tabs .tab').first().click();
    await expect(s.locator('#status')).toContainText(/speed run/i); await expect(s.locator('#v-speed')).toBeVisible();
    for (let i = 1; i < 10; i++) await answerOne(i, 10);
    // the order he was asked in: needs practice, then the learning words, then mastered ones
    const stateOf = (id: string) => seeded[id].s;
    expect(seen.slice(0, 1).map(stateOf), 'needs practice first').toEqual(['needs']);
    expect(seen.slice(1, 4).map(stateOf), 'then the words he is still learning').toEqual(['learning', 'learning', 'learning']);
    expect(seen.slice(4).every(id => stateOf(id) === 'mastered'), 'then mastered words').toBe(true);
    expect(new Set(seen).size, 'each word once').toBe(10);
    // one finish screen, no round break in between
    await expect(s.locator('#v-speeddone')).toBeVisible({ timeout: 8000 });
    await expect(s.locator('#speedTitle')).toHaveText('You knew 9 of 10!');
    await expect(s.locator('#spK')).toHaveText('9/10');
    await expect(s.locator('#speedMiss')).toContainText(enOf[slippedId]);
    await noScroll(s, 'speed run finish'); expect(await overlaps(s), 'finish overlaps').toEqual([]);
    expect(await unreachable(s), 'finish: every button reachable').toEqual([]);
    await shot(s, 'speed-run-finish-screen');
    const newlyMastered = Number(await s.locator('#spM').textContent());

    // saved per word and counted: ten more answers in his counts, the slipped word is no longer mastered
    const saved = JSON.parse(await ownerDb('read', { cls: CLASS, id: STUDENTS[0], node: 'words' }) as string);
    expect(sumCounts(saved) - countsBefore, 'the ten answers are saved and counted').toBe(10);
    expect(saved[slippedId].s, 'a mastered word he got wrong goes back to learning').not.toBe('mastered');

    // ...and it leaves the Words Wall; words he newly mastered join it
    await s.locator('#speedHome').click(); await expect(s.locator('#v-home')).toBeVisible();
    await s.locator('#wallBtn').click();
    await expect(s.locator('#wallCount')).toHaveText(`${10 - 1 + newlyMastered} words mastered!`);
    expect(await s.locator('#wallBox .wtile').evaluateAll(els => els.map((e: any) => e.dataset.id))).not.toContain(slippedId);
    await shot(s, 'words-wall-after-speed-run');
    await s.locator('#wallBack').click();

    // Speed run again, then Stop part way: the finish screen counts only what he answered
    await s.locator('#speedBtn').click(); await s.locator('.speedn[data-n="25"]').click();
    await expect(s.locator('#v-speed')).toBeVisible();
    const total25 = Number((((await s.locator('#speedCount').textContent()) || '').match(/of (\d+)/) || [])[1]);
    expect(total25, 'a 25 run is capped at the words he has').toBeGreaterThan(0); expect(total25).toBeLessThanOrEqual(25);
    for (let i = 0; i < 2; i++) await answerOne(i, total25);
    await expect(s.locator('#speedCount')).toHaveText(`Word 3 of ${total25}`, { timeout: 8000 });
    await s.locator('#speedStop').click();
    await expect(s.locator('#v-speeddone')).toBeVisible();
    await expect(s.locator('#speedTitle')).toContainText('of 2!');
    await s.locator('#speedAgain').click(); await expect(s.locator('#v-speedpick')).toBeVisible();
    await s.locator('.speedn[data-n="50"]').click(); await expect(s.locator('#v-speed')).toBeVisible();
    await s.locator('#speedStop').click();   // nothing answered: straight back home, no empty finish screen
    await expect(s.locator('#v-home')).toBeVisible();
  } finally {
    await clean();
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([tCtx, sCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
