import { test, expect, type Page } from '@playwright/test';
import Lists from '../shorashim/revamp/lists.js';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials } from './staging-common';
import { openMore, setSource } from './shorashim-nav';
// Shorashim, going up faster (owner 2026-12-22): levels of 5 words; a new word right the first 2 times in 2 types is mastered at once; My Path and Perakim.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-faster-levels-shots');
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
  const els = Array.from(document.querySelectorAll('button, a, select, input, h1, h2, .knowhelp, .status, .tile')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden');
  }) as HTMLElement[];
  const bad: string[] = [];
  // only the visible part counts
  const seen = (e: HTMLElement) => { const r = e.getBoundingClientRect(), g = e.closest('.p2grid, .knowbox, .wallbox')?.getBoundingClientRect(); return { left: r.left, right: r.right, top: g ? Math.max(r.top, g.top) : r.top, bottom: g ? Math.min(r.bottom, g.bottom) : r.bottom }; };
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

test('levels of 5: right the first 2 times masters a word, 5 words finish a level, on My Path and in a perek', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-FASTER-LEVELS'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'faster-levels', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const bank: any = Lists.halves(await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json());
  const s = await ctx.newPage(), errors: string[] = []; s.on('pageerror', e => errors.push(String(e)));
  // his own saved words, written and read by his own sign-in, the way the page does it
  const mine = (fn: string, arg: any = null) => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return null; }
    if (f === 'start') { await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
    if (f === 'master') { const m: any = {}; a.forEach((x: string) => { m[x] = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 2 }, due: '2099-01-01' }); }); await store.saveWords(m); return null; }
    return JSON.parse(JSON.stringify(await store.load()));
  }, [fn, arg, CLASS, STUDENTS[0]]) as Promise<any>;
  const open = async () => { await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const sizes = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 650 }, { width: 1024, height: 768 }];
  const fits = async (what: string) => {
    for (const z of sizes) { await s.setViewportSize(z); await s.waitForTimeout(500); const w = `${what}-${z.width}x${z.height}`; await noScroll(s, w); await expect.poll(() => overlaps(s), { message: 'nothing overlaps: ' + w, timeout: 6000 }).toEqual([]); await shot(s, w); }
    await s.setViewportSize(sizes[0]);
  };
  // always the right answer, first Hebrew to meaning, then meaning to Hebrew; stops at the first finished level
  const playRight = async () => {
    await s.evaluate(() => { (window as any).ShorashimRounds.planRound = () => [{ game: 'mc', n: 5 }, { game: 'mc2', n: 5 }, { game: 'mc', n: 5 }, { game: 'mc2', n: 5 }, { game: 'mc', n: 5 }, { game: 'mc2', n: 5 }]; });
    await s.locator('#startBtn').click(); let answered = 0, last = '';
    for (let i = 0; i < 700; i++) {
      await s.waitForTimeout(150);
      if (await s.locator('#v-levelup:not(.hidden)').count()) return answered;
      expect(await s.locator('#v-done:not(.hidden)').count(), 'a level is finished inside the round').toBe(0);
      for (const id of ['#v-meet:not(.hidden) #meetGo', '#nextBtn:not(.hidden)']) if (await s.locator(id).count()) { await s.locator(id).click({ timeout: 2000 }).catch(() => undefined); break; }
      const right = await s.evaluate(entries => {
        const he = document.querySelector('#v-q:not(.hidden) #qPrompt .he')?.textContent, en = document.querySelector('#v-q:not(.hidden) #qPrompt .en')?.textContent;
        const on = Array.from(document.querySelectorAll('#v-q:not(.hidden) #choices .choice:not([disabled])')).map(b => (b as HTMLElement).dataset.id);
        return (entries as any[]).find(e => on.includes(e.id) && (he ? e.he === he : e.en === en))?.id || '';
      }, bank.entries.map((e: any) => ({ id: e.id, he: e.he, en: e.en })));
      const at = right + (await s.locator('#qCount').innerText().catch(() => ''));
      if (right && at !== last) { last = at; answered++; await s.locator(`#choices .choice[data-id="${right}"]`).click({ timeout: 2000 }).catch(() => undefined); }
    }
    throw new Error('no level was finished');
  };
  try {
    await signInBoy(s, boyA2!, CLASS); setSource(CLASS, 'vocab1'); await open(); await mine('clean'); await mine('start'); await open();
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '1'); await expect(s.locator('#levelTitle')).toHaveText('My words now'); await expect(s.locator('#levelCount')).toHaveText('0 of 5 mastered, 5 more to finish'); await expect(s.locator('#tiles .tile')).toHaveCount(5);
    await fits('my-path-a-level-of-5');

    // ---- fast-track: right the first 2 times
    const answers = await playRight(); console.log('Level 1 finished after ' + answers + ' right answers');
    await expect(s.locator('#luText')).toContainText('You finished a set of words!'); await s.waitForTimeout(700); await shot(s, 'level-1-complete');
    const d = await mine('all'), today = await s.evaluate(() => (window as any).ShorashimStore.schoolDay()), next = await s.evaluate(t => (window as any).ShorashimEngine.addDays(t, 1), today);
    let onTwo = 0;
    for (const id of bank.levels[0].ids) {
      const w = d.words[id], rights = Object.entries(w.right).filter(([k]) => !['trace', 'flash'].includes(k));
      expect(w.s, id).toBe('mastered'); expect(rights.length, 'right in 2 question types').toBe(2); const n = rights.reduce((t, [, k]) => t + Number(k), 0); expect(n, 'never more than 3 right answers needed').toBeLessThanOrEqual(3); if (n === 2) onTwo++;
      expect(w.due, 'back for review tomorrow').toBe(next);
    }
    console.log(onTwo + ' of 5 words mastered on the first 2 answers'); expect(onTwo, 'the fast-track').toBeGreaterThanOrEqual(3);
    expect(Object.values(d.profile.completed)).toEqual([1.5]); expect(d.profile.start, 'the saved start is not touched').toBe(1);
    await open(); await expect(s.locator('#levelTitle')).toHaveText('My words now'); await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '2'); await expect(s.locator('#v-levelup')).toBeHidden(); await shot(s, 'opened-again-on-level-2');

    // ---- Words I know: every word on one screen, no levels (owner 2026-12-26); My Words Wall keeps its level picker
    await s.locator('#knowBtn').click(); await expect(s.locator('#knowLv button')).toHaveCount(3); await expect(s.locator('#knowBox .ktile')).toHaveCount(bank.entries.length); await fits('words-i-know');
    await s.locator('#knowBack').click();
    await mine('master', bank.levels.slice(0, 24).flatMap((l: any) => l.ids)); await open();
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '25'); await fits('my-path-level-25');
    await openMore(s); await s.locator('#wallBtn').click(); await expect(s.locator('#wallFilter button')).toHaveCount(0); await fits('my-words-level-picker'); await s.locator('#wallBack').click();

    // ---- a perek
    setSource(CLASS, 'c-perek19'); await open(); await expect(s.locator('#lvlTag')).toHaveText('Perek 19');
    await expect(s.locator('#levelCount')).toHaveText(/^\d of [4-7] mastered/); expect(await s.locator('#tiles .tile').count()).toBeLessThanOrEqual(7); await fits('perek-19');
    await playRight(); await expect(s.locator('#luText')).toContainText('You finished a set of words!'); await shot(s, 'perek-19-level-complete');
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    await mine('clean').catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await ctx.close().catch(() => undefined);
  }
});
