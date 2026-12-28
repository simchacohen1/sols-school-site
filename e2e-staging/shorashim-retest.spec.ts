import { test, expect, type Page } from '@playwright/test';
import Lists from '../shorashim/revamp/lists.js';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore } from './shorashim-nav';
// Shorashim "Test my level again" (owner 2026-12-16): a boy saved on Level 11 of the old levels of 10 is on Level 21 of the levels of 5
// (owner 2026-12-22), asks for a new test, knows everything up to level 56 and moves to level 57.
// He keeps what he mastered, can do it 3 times a day, and the teacher sees when and how many levels. A boy who misses never moves down.
// Run it alone: the other Shorashim specs use the same two boys and clear their data.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-retest-shots');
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

test('Test my level again: old Level 11 is Level 21, then up to 57; 3 a day; nothing lost, never down; the teacher sees it', async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-RETEST'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-retest', '--student', A1, '--student', A2, '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const ctxs = await Promise.all([1, 2, 3, 4].map(() => browser.newContext({ viewport: view }))), [s1, s2, ownerCtx, tCtx] = ctxs;
  const bank = Lists.halves(await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json());
  const mastered = bank.levels.slice(0, 20).flatMap((l: any) => l.ids) as string[];   // old levels 1 to 10 are mastered: he was on level 11
  const o = await ownerCtx.newPage(); await signInAdult(o, ownerAccount, SITE); await o.goto(SITE + '/', { waitUntil: 'load' });
  await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 }); await o.waitForTimeout(1000);
  const dbDo = (f: string, id: string, data?: any) => o.evaluate(async ([fn, p, d]: any) => { const r = (window as any).firebase.database().ref(p); if (fn === 'set') return void await r.set(d); if (fn === 'remove') return void await r.remove(); return JSON.parse(JSON.stringify((await r.once('value')).val())); }, [f, `shorashimPath/b3-2026/${CLASS}/students/${id}`, data] as any);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const seed = () => {
    const words: any = {}, later = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
    mastered.forEach(id => { words[id] = { s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 1, match: 1 }, rightDays: ['2026-12-01'], sp: 4, recheck: 0, due: later, gap: 30, m: 3, first: '2026-12-01', last: '2026-12-01', lastAct: 'match', masteredOn: '2026-12-01', src: 'new' }; });
    return { profile: { start: 1, startBy: 'test', placedAt: 1790000000000, level: 11, openLevels: [11], completed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, points: { total: 120 }, words };
  };
  try {
    await dbDo('set', A1, seed()); await dbDo('set', A2, seed());
    // ---- the teacher sees the new number at once, before the boy has opened the page
    { const t0 = await tCtx.newPage(); await signInAdult(t0, teacherAccount, SITE); await t0.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' }); await expect(t0.locator(`tr[data-sid="${A1}"] td`).nth(5)).toHaveText('21', { timeout: 60000 }); await t0.close(); }
    // ---- before: the same boy on staging's main copy, if that still has the levels of 10
    try { const old = await s1.newPage(), base = 'https://fun-torah-tools-staging.web.app'; await signInBoy(old, boyA1!, CLASS, base); await old.goto(base + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(old.locator('#lvlTag')).toHaveText('Level 11', { timeout: 45000 }); await old.waitForTimeout(500); await shot(old, 'before-the-change-level-11'); await old.close(); } catch (e) { console.warn('no before picture: ' + String(e).slice(0, 200)); }
    // ---- after: Level 21
    const s = await s1.newPage(); await signInBoy(s, boyA1!, CLASS); await openShorashim(s);
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '21'); await expect(s.locator('#levelCount')).toHaveText('0 of 5 mastered, 5 more to finish'); await expect(s.locator('#tiles .tile')).toHaveCount(5); await expect(s.locator('#lvMap')).toBeHidden(); expect(await s.locator('main').innerText(), 'no level is shown to a boy').not.toMatch(/level/i);
    await expect(s.locator('#retestBtn')).toHaveText(/Check what I know/); await expect(s.locator('#retestBtn')).toBeEnabled();
    for (const size of SIZES) { await s.setViewportSize(size); await s.waitForTimeout(400); await noScroll(s, `home ${size.width}x${size.height}`); expect(await overlaps(s), `home ${size.width}x${size.height}`).toEqual([]); }
    await shot(s, 'after-the-change-the-same-boy-is-on-level-21');
    await expect(s.locator('.tab[data-tab="booklet"]')).toHaveCount(0); await expect(s.locator('#solsLink')).toHaveAttribute('href', /sols-shoroshim\/index\.html$/);
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '21');
    await openMore(s); await s.locator('#retestBtn').click(); await expect(s.locator('#v-rintro')).toBeVisible(); await expect(s.locator('#v-rintro')).not.toContainText(/level/i); await expect(s.locator('#rintroRule')).toHaveText('You can do this 3 more times today. Once you start, finish it.'); await shot(s, 'three-tests-a-day');
    await noScroll(s, 'retest intro'); expect(await s.evaluate(() => document.querySelector('#rstartBtn')!.getBoundingClientRect().top - document.querySelector('#v-rintro .rule')!.getBoundingClientRect().bottom), 'room between the note and the button').toBeGreaterThanOrEqual(10); expect(await overlaps(s), 'retest intro').toEqual([]); await shot(s, 'boy-before-the-test');
    await s.locator('#rbackBtn').click(); await expect(s.locator('#retestBtn')).toBeEnabled();   // looking at it does not use up a test
    await openMore(s); await s.locator('#retestBtn').click(); await s.locator('#rstartBtn').click();
    const asked = await takeTest(s, bank, 57, 'boy-test-question');
    expect(asked[0], 'the test starts at his level').toBe(21); expect(Math.min(...asked)).toBe(21); expect(Math.max(...asked)).toBeGreaterThanOrEqual(57);
    for (const L of new Set(asked)) expect(asked.filter(x => x === L).length, `level ${L} is decided on 5 to 8 words, never 2`).toBeGreaterThanOrEqual(5);
    await expect(s.locator('#pdoneText')).toContainText('You skipped ahead!'); await expect(s.locator('#pdoneSub')).toContainText('You keep every word you mastered');
    await noScroll(s, 'result'); await shot(s, 'boy-moved-up-36-levels');
    await s.locator('#pgoBtn').click();
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '57'); await expect(s.locator('#retestBtn')).toHaveText(/Check what I know/); await expect(s.locator('#retestBtn')).toBeEnabled();
    for (const size of SIZES) { await s.setViewportSize(size); await s.waitForTimeout(400); await noScroll(s, `after ${size.width}x${size.height}`); expect(await overlaps(s), `after ${size.width}x${size.height}`).toEqual([]); }
    await shot(s, 'boy-level-57-two-tests-left-today');
    // it is still so after he opens the page again, and everything he mastered is exactly as it was
    await openShorashim(s); await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '57'); await expect(s.locator('#retestBtn')).toBeEnabled();
    const after: any = await dbDo('get', A1), before: any = seed();
    for (const id of mastered) expect(after.words[id].s + after.words[id].sp + after.words[id].due, id).toBe(before.words[id].s + before.words[id].sp + before.words[id].due);
    expect(after.profile.start, 'the saved start is not touched').toBe(1); expect(after.profile.level).toBe(57); expect(after.points.total).toBeGreaterThanOrEqual(120);
    expect(Object.keys(after.points.unlocked)).toContain(`retestb:${day}-n1-21-57`);
    // he plays on: the new words are from level 57
    await s.locator('#startBtn').click(); await expect(s.locator('#v-meet')).toBeVisible({ timeout: 30000 });
    const he = ((await s.locator('#meetHe').textContent()) || '').trim(); expect(bank.levels[56].ids).toContain(bank.entries.find((e: any) => e.he === he && bank.levels[56].ids.includes(e.id))?.id);
    await shot(s, 'boy-first-new-word-from-level-57');

    // ---- a boy who misses everything stays on level 21 (never down); after his third test today the button waits for tomorrow
    const b = await s2.newPage(); await signInBoy(b, boyA2!, CLASS); await openShorashim(b);
    for (let k = 1; k <= 3; k++) {
      await expect(b.locator('#retestBtn'), 'test ' + k).toBeEnabled(); await openMore(b); await b.locator('#retestBtn').click();
      await expect(b.locator('#rintroRule')).toContainText(k === 3 ? 'This is your last check for today.' : `You can do this ${4 - k} more times today.`);
      await b.locator('#rstartBtn').click(); const missed = await takeTest(b, bank, 1);
      expect(missed, 'a boy who misses his own level gets one more chance a little further on, then the test ends').toEqual([21, 21, 21, 21, 21, 23, 23, 23, 23, 23]);
      await expect(b.locator('#pdoneText')).toHaveText('You go on from the same place.'); await expect(b.locator('#pdoneSub')).toContainText(k === 3 ? 'check again tomorrow' : 'check again today'); if (k === 3) await shot(b, 'second-boy-stays-on-level-21');
      await b.locator('#pgoBtn').click(); await expect(b.locator('#lvlTag')).toHaveAttribute('data-level', '21');
    }
    await expect(b.locator('#retestBtn')).toBeDisabled(); await expect(b.locator('#retestBtn')).toHaveText(/You can check again tomorrow/); await noScroll(b, 'no test left'); await shot(b, 'three-tests-used-again-tomorrow');

    // ---- the teacher page
    const t = await tCtx.newPage(); await signInAdult(t, teacherAccount, SITE);
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    const r1 = t.locator(`tr[data-sid="${A1}"]`), r2 = t.locator(`tr[data-sid="${A2}"]`);
    await expect(r1.locator('.retested')).toContainText('Up 36 levels'); await expect(r1.locator('.retested')).toContainText('today: 21 → 57');
    await expect(r2.locator('.retested')).toContainText('No change'); await expect(r2.locator('.retested')).toContainText('today');
    await expect(r2.locator('.startcell'), 'a test that did not move him up leaves his start as it was').toContainText('from the test'); await expect(r2.locator('.startsel')).toHaveValue('1');
    for (const size of SIZES) {
      await t.setViewportSize(size); await t.waitForTimeout(400); await noScroll(t, `teacher ${size.width}x${size.height}`); expect(await overlaps(t), `teacher ${size.width}x${size.height}`).toEqual([]);
      if (size.width > 1200) expect(await t.evaluate(() => { const g = document.querySelector('.tstudents .scrollbox')!; return g.scrollWidth - g.clientWidth; }), `the boys table fits without side-scrolling at ${size.width}`).toBeLessThanOrEqual(1);
    }
    await shot(t, 'teacher-sees-who-tested-again');
    // the teacher's own level still counts over the boy's test
    await r1.locator('.startsel').selectOption('60'); await expect(t.locator('#status')).toContainText('Saved');
    await openShorashim(s); await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '60');
    expect((await dbDo('get', A1) as any).teacher.startLevel, 'saved as a level of the new kind').toBe(60.5);
  } finally {
    for (const id of [A1, A2]) await dbDo('remove', id).catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all(ctxs.map(c => c.close().catch(() => undefined)));
  }
});
