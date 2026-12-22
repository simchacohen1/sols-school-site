import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials } from './staging-common';
// Shorashim, Quick review (owner 2026-12-22): after every 3 rounds, 10 to 15 old words, one tap each, 5 seconds a word. One wrong tap on a mastered word
// keeps it mastered; missing it again in a later round sends it back to learning.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-quick-review-shots');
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

test('Quick review: comes by itself after 3 rounds, one miss keeps a mastered word, a second one later does not; My Path and Perakim', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-QUICK-REVIEW'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'quick-review', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const json = async (f: string) => (await fetch(SITE + '/shorashim/revamp/' + f + '?v=' + Date.now())).json();
  const bank = await json('bank.json'), perek: string[] = (await json('perakim.json')).perakim['23'];
  const s = await ctx.newPage(), errors: string[] = []; s.on('pageerror', e => errors.push(String(e)));
  const mine = (fn: string, arg: any = null) => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return null; }
    if (f === 'start') { await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
    if (f === 'master') { const m: any = {}; a.forEach((x: string) => { m[x] = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 2 }, due: '2099-01-01' }); }); await store.saveWords(m); return null; }
    return E.normalizeWord(((await store.load()).words || {})[a]);
  }, [fn, arg, CLASS, STUDENTS[0]]) as Promise<any>;
  const open = async () => { await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const rounds = (k: number) => s.evaluate(([k, id]: any) => localStorage.setItem('shorashimRounds:' + id, String(k)), [k, STUDENTS[0]]);
  const he = new Map<string, string>(bank.entries.map((e: any) => [e.id, e.he]));
  // the right answer's id, found from the Hebrew on screen, among the answers offered
  const rightId = async () => { const w = (await s.locator('#rvPrompt').innerText()).trim(), on = await s.locator('#rvChoices .choice').evaluateAll(l => l.map(b => (b as HTMLElement).dataset.id!)); return on.find(i => he.get(i) === w) || ''; };
  const at = (i: number, of: number) => expect(s.locator('#rvCount')).toHaveText(i + ' of ' + of, { timeout: 9000 });
  const tap = async (ok: boolean) => { const id = await rightId(); expect(id, 'the right meaning is one of the answers').not.toBe(''); await s.locator(ok ? `#rvChoices .choice[data-id="${id}"]` : `#rvChoices .choice:not([data-id="${id}"])`).first().click(); return id; };
  const sizes = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 650 }, { width: 1024, height: 768 }];
  try {
    await signInBoy(s, boyA2!, CLASS); await open();
    await mine('clean'); await mine('start'); await mine('master', bank.levels.slice(0, 3).flatMap((l: any) => l.ids)); await rounds(3); await open();

    // My Path: it comes by itself when he starts his next round
    await s.locator('#startBtn').click(); await at(1, 15); await shot(s, 'my-path-first-word');
    for (let i = 0; i < 4; i++) {   // one word at each window size
      await s.setViewportSize(sizes[i]); await s.waitForTimeout(500); const w = `quick-review-${sizes[i].width}x${sizes[i].height}`;
      await noScroll(s, w); expect(await overlaps(s), 'nothing overlaps: ' + w).toEqual([]); await shot(s, w); await tap(true); await at(i + 2, 15);
    }
    await s.setViewportSize(sizes[0]);
    const missed = await tap(false); await shot(s, 'one-wrong-tap'); await at(6, 15);
    await shot(s, 'time-bar'); await at(7, 15);   // he does not tap: the time runs out and it goes on by itself
    await s.locator('.tab[data-tab="perek"]').click(); await expect(s.locator('#status')).toContainText('Quick review'); expect(await s.locator('#status').evaluate(e => e.scrollWidth - e.clientWidth), 'the message is not cut off').toBeLessThanOrEqual(1);
    for (let i = 7; i <= 15; i++) { await at(i, 15); await tap(true); }
    await expect(s.locator('#rvTitle')).toHaveText(/^13 of 15 in \d+ seconds!$/); await expect(s.locator('#rvPts')).toHaveText('+40 ⭐');
    for (const z of sizes) { await s.setViewportSize(z); await s.waitForTimeout(500); const w = `end-${z.width}x${z.height}`; await noScroll(s, w); expect(await overlaps(s), 'nothing overlaps: ' + w).toEqual([]); await shot(s, w); }
    await s.setViewportSize(sizes[0]);
    const once = await mine('word', missed); expect(once.s, 'one wrong tap: still mastered').toBe('mastered'); expect(once.recent).toEqual([0]);
    await s.locator('#rvGo').click(); await expect(s.locator('#v-q, #v-intro, #v-meet').locator('visible=true').first()).toBeVisible(); await shot(s, 'back-to-new-words');

    // the next Quick review asks it again; missed again, it goes back to learning
    await rounds(6); await open(); await s.locator('#startBtn').click();
    let again = false;
    for (let i = 1; i <= 15; i++) { await at(i, 15); const id = await rightId(); if (id === missed) again = true; await tap(id !== missed); }
    expect(again, 'the missed word came back in the next Quick review').toBe(true);
    await expect(s.locator('#v-rvdone')).toBeVisible(); await expect.poll(async () => (await mine('word', missed)).s).toBe('learning');

    // Perakim: the words of his perek
    await mine('master', perek.slice(0, 20)); await rounds(9); await open();
    await s.locator('.tab[data-tab="perek"]').click(); await s.locator('#perakimBox [data-perek="23"]').click(); await expect(s.locator('#v-home')).toBeVisible();
    await s.locator('#startBtn').click(); await at(1, 15); await shot(s, 'perek-23');
    await s.locator('#rvSkip').click(); await expect(s.locator('#v-q, #v-intro, #v-meet').locator('visible=true').first()).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await mine('clean').catch(() => undefined); await ctx.close();
    if (ownClass) tempClass('delete', CLASS);
  }
});
