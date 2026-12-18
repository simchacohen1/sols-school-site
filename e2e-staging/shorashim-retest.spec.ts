import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
// Shorashim "Test my level again" (owner 2026-12-16): a boy on level 10 asks for a new test, knows everything up to level 29 and moves to level 30.
// He keeps what he mastered, can do it once a day, and the teacher sees when and how many levels. A boy who misses never moves down.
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

test('Test my level again: level 10 to level 30, once a day, nothing lost, never down; the teacher sees it', async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-RETEST'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-retest', '--student', A1, '--student', A2, '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const ctxs = await Promise.all([1, 2, 3, 4].map(() => browser.newContext({ viewport: view }))), [s1, s2, ownerCtx, tCtx] = ctxs;
  const bank = await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json();
  const mastered = bank.levels.slice(0, 9).flatMap((l: any) => l.ids) as string[];   // levels 1 to 9 are mastered: he is on level 10
  const o = await ownerCtx.newPage(); await signInAdult(o, ownerAccount, SITE); await o.goto(SITE + '/', { waitUntil: 'load' });
  await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 }); await o.waitForTimeout(1000);
  const dbDo = (f: string, id: string, data?: any) => o.evaluate(async ([fn, p, d]: any) => { const r = (window as any).firebase.database().ref(p); if (fn === 'set') return void await r.set(d); if (fn === 'remove') return void await r.remove(); return JSON.parse(JSON.stringify((await r.once('value')).val())); }, [f, `shorashimPath/b3-2026/${CLASS}/students/${id}`, data] as any);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const seed = () => {
    const words: any = {}, later = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
    mastered.forEach(id => { words[id] = { s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 1, match: 1 }, rightDays: ['2026-12-01'], sp: 4, recheck: 0, due: later, gap: 30, m: 3, first: '2026-12-01', last: '2026-12-01', lastAct: 'match', masteredOn: '2026-12-01', src: 'new' }; });
    return { profile: { start: 1, startBy: 'test', placedAt: 1790000000000, level: 10, openLevels: [10], completed: [1, 2, 3, 4, 5, 6, 7, 8, 9] }, points: { total: 120 }, words };
  };
  try {
    await dbDo('set', A1, seed()); await dbDo('set', A2, seed());
    // ---- the boy on level 10
    const s = await s1.newPage(); await signInBoy(s, boyA1!, CLASS); await openShorashim(s);
    await expect(s.locator('#lvlTag')).toHaveText('Level 10');
    await expect(s.locator('#retestBtn')).toHaveText(/Test my level again/); await expect(s.locator('#retestBtn')).toBeEnabled();
    for (const size of SIZES) { await s.setViewportSize(size); await s.waitForTimeout(400); await noScroll(s, `home ${size.width}x${size.height}`); expect(await overlaps(s), `home ${size.width}x${size.height}`).toEqual([]); }
    await shot(s, 'boy-level-10-with-the-button');
    await s.locator('.tab[data-tab="booklet"]').click(); await expect(s.locator('.tab.on')).toContainText('Booklet'); await expect(s.locator('#retestBtn')).toBeHidden();
    await s.locator('.tab[data-tab="vocab1"]').click(); await expect(s.locator('#lvlTag')).toHaveText('Level 10');
    await s.locator('#retestBtn').click(); await expect(s.locator('#v-rintro')).toBeVisible(); await expect(s.locator('#rintroLvl')).toHaveText('Level 10');
    await noScroll(s, 'retest intro'); expect(await s.evaluate(() => document.querySelector('#rstartBtn')!.getBoundingClientRect().top - document.querySelector('#v-rintro .rule')!.getBoundingClientRect().bottom), 'room between the note and the button').toBeGreaterThanOrEqual(10); expect(await overlaps(s), 'retest intro').toEqual([]); await shot(s, 'boy-before-the-test');
    await s.locator('#rbackBtn').click(); await expect(s.locator('#retestBtn')).toBeEnabled();   // looking at it does not use up the day
    await s.locator('#retestBtn').click(); await s.locator('#rstartBtn').click();
    const asked = await takeTest(s, bank, 30, 'boy-test-question');
    expect(asked[0], 'the test starts at his level').toBe(10); expect(Math.min(...asked)).toBe(10); expect(Math.max(...asked)).toBeGreaterThanOrEqual(30);
    for (const L of new Set(asked)) expect(asked.filter(x => x === L).length, `level ${L} is decided on 5 to 8 words, never 2`).toBeGreaterThanOrEqual(5);
    await expect(s.locator('#pdoneText')).toContainText('You moved up 20 levels!'); await expect(s.locator('#pdoneSub')).toContainText('From Level 10 to Level 30');
    await noScroll(s, 'result'); await shot(s, 'boy-moved-up-20-levels');
    await s.locator('#pgoBtn').click();
    await expect(s.locator('#lvlTag')).toHaveText('Level 30'); await expect(s.locator('#retestBtn')).toHaveText(/You can test again tomorrow/); await expect(s.locator('#retestBtn')).toBeDisabled();
    for (const size of SIZES) { await s.setViewportSize(size); await s.waitForTimeout(400); await noScroll(s, `after ${size.width}x${size.height}`); expect(await overlaps(s), `after ${size.width}x${size.height}`).toEqual([]); }
    await shot(s, 'boy-level-30-test-again-tomorrow');
    // it is still so after he opens the page again, and everything he mastered is exactly as it was
    await openShorashim(s); await expect(s.locator('#lvlTag')).toHaveText('Level 30'); await expect(s.locator('#retestBtn')).toBeDisabled();
    const after: any = await dbDo('get', A1), before: any = seed();
    for (const id of mastered) expect(after.words[id].s + after.words[id].sp + after.words[id].due, id).toBe(before.words[id].s + before.words[id].sp + before.words[id].due);
    expect(after.profile.start, 'the saved start is not touched').toBe(1); expect(after.profile.level).toBe(30); expect(after.points.total).toBeGreaterThanOrEqual(120);
    expect(Object.keys(after.points.unlocked)).toContain(`retest:${day}-10-30`);
    // he plays on: the new words are from level 30
    await s.locator('#startBtn').click(); await expect(s.locator('#v-meet')).toBeVisible({ timeout: 30000 });
    const he = ((await s.locator('#meetHe').textContent()) || '').trim(); expect(bank.levels[29].ids).toContain(bank.entries.find((e: any) => e.he === he && bank.levels[29].ids.includes(e.id))?.id);
    await shot(s, 'boy-first-new-word-from-level-30');

    // ---- a boy who misses everything stays on level 10 (never down), and quitting in the middle uses up the day too
    const b = await s2.newPage(); await signInBoy(b, boyA2!, CLASS); await openShorashim(b);
    await b.locator('#retestBtn').click(); await b.locator('#rstartBtn').click(); const missed = await takeTest(b, bank, 1);
    expect(missed, 'even a boy who misses everything gets 5 words on his level').toEqual([10, 10, 10, 10, 10]);
    await expect(b.locator('#pdoneText')).toHaveText('You stay on Level 10.'); await shot(b, 'second-boy-stays-on-level-10');
    await b.locator('#pgoBtn').click(); await expect(b.locator('#lvlTag')).toHaveText('Level 10'); await expect(b.locator('#retestBtn')).toBeDisabled();

    // ---- the teacher page
    const t = await tCtx.newPage(); await signInAdult(t, teacherAccount, SITE);
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    const r1 = t.locator(`tr[data-sid="${A1}"]`), r2 = t.locator(`tr[data-sid="${A2}"]`);
    await expect(r1.locator('.retested')).toContainText('Up 20 levels'); await expect(r1.locator('.retested')).toContainText('today: 10 → 30');
    await expect(r2.locator('.retested')).toContainText('No change'); await expect(r2.locator('.retested')).toContainText('today');
    await expect(r2.locator('.startcell'), 'a test that did not move him up leaves his start as it was').toContainText('from the test'); await expect(r2.locator('.startsel')).toHaveValue('1');
    for (const size of SIZES) {
      await t.setViewportSize(size); await t.waitForTimeout(400); await noScroll(t, `teacher ${size.width}x${size.height}`); expect(await overlaps(t), `teacher ${size.width}x${size.height}`).toEqual([]);
      if (size.width > 1200) expect(await t.evaluate(() => { const g = document.querySelector('.tstudents .scrollbox')!; return g.scrollWidth - g.clientWidth; }), `the boys table fits without side-scrolling at ${size.width}`).toBeLessThanOrEqual(1);
    }
    await shot(t, 'teacher-sees-who-tested-again');
    // the teacher's own level still counts over the boy's test
    await r1.locator('.startsel').selectOption('12'); await expect(t.locator('#status')).toContainText('Saved');
    await openShorashim(s); await expect(s.locator('#lvlTag')).toHaveText('Level 12');
  } finally {
    for (const id of [A1, A2]) await dbDo('remove', id).catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all(ctxs.map(c => c.close().catch(() => undefined)));
  }
});
