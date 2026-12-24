import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
// Shorashim Booklet by week (owner 2026-12-23): the teacher sets the week, the boys do that week's words first and then all the earlier ones; it moves up on Sunday.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-booklet-weeks-shots');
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
  const els = Array.from(document.querySelectorAll('button, a, select, input, h1, h2, .knowhelp, .status, .tile, .count, #weekNote, #weekWords, .lvlabel')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden');
  }) as HTMLElement[];
  const bad: string[] = [];
  // only the visible part counts
  const seen = (e: HTMLElement) => { const r = e.getBoundingClientRect(), g = e.closest('.p2grid, .knowbox, .wallbox, .scrollbox, .tmissed')?.getBoundingClientRect(); return { left: r.left, right: r.right, top: g ? Math.max(r.top, g.top) : r.top, bottom: g ? Math.min(r.bottom, g.bottom) : r.bottom }; };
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

test('the Booklet goes by week: the teacher sets it, the boy does this week first and then the earlier weeks', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-BOOKLET-WEEKS'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'booklet-weeks', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const sizes = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 650 }, { width: 1024, height: 768 }];
  const ctx = await browser.newContext({ viewport: sizes[0] }), tctx = await browser.newContext({ viewport: sizes[0] });
  const booklet: any[] = JSON.parse(fs.readFileSync('shorashim/revamp/lists.json', 'utf8')).lists.find((l: any) => l.key === 'booklet').entries;
  const weekOf = (id: string) => Number(/^bk-w(\d\d)/.exec(id)?.[1] || 0), idsOf = (w: number) => booklet.filter(e => weekOf(e.id) === w).map(e => e.id);
  const s = await ctx.newPage(), t = await tctx.newPage(), errors: string[] = []; for (const p of [s, t]) { p.on('pageerror', e => errors.push(String(e))); p.on('dialog', d => d.accept().catch(() => undefined)); }
  const mine = (fn: string, arg: any = null) => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return null; }
    if (f === 'start') { await store.saveProfile({ level: 1, start: 1.5, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
    if (f === 'master') { const m: any = {}; a.forEach((x: string) => { m[x] = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, due: '2099-01-01' }); }); await store.saveWords(m); return null; }
    return JSON.parse(JSON.stringify(await store.load()));
  }, [fn, arg, CLASS, STUDENTS[0]]) as Promise<any>;
  const week = (n: number | null, auto = true, daysAgo = 0) => t.evaluate(async ([cls, w, a, ago]: any) => {
    const g = window as any, db = g.firebase.database(), S = g.ShorashimStore, L = g.ShorashimLists, ws = (g.B3SiteSettings && g.B3SiteSettings.workspaceId) || 'b3-2026';
    if (w === null) return S.deleteList(db, ws, cls, L.WEEK_ID);
    return S.writeList(db, ws, cls, L.WEEK_ID, L.weekStored(w, a, g.ShorashimEngine.addDays(S.schoolDay(), -ago)));
  }, [CLASS, n, auto, daysAgo]);
  const fits = async (p: Page, what: string) => {
    for (const z of sizes) { await p.setViewportSize(z); await p.waitForTimeout(500); const w = what + '-' + z.width + 'x' + z.height; await shot(p, w); await noScroll(p, w); await expect.poll(() => overlaps(p), { message: 'nothing overlaps: ' + w, timeout: 6000 }).toEqual([]);
      const cut = await p.evaluate(() => Array.from(document.querySelectorAll('#lvMap .weekbtn')).filter(b => { const r = b.getBoundingClientRect(), c = b.closest('.card')!.getBoundingClientRect(); return r.width > 0 && (r.bottom > c.bottom || r.right > c.right || b.scrollWidth > b.clientWidth + 1); }).length); expect(cut, 'every week button is whole: ' + w).toBe(0); }
    await p.setViewportSize(sizes[0]);
  };
  const open = async () => { await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const bookletTab = async () => { await open(); await s.locator('.tab[data-tab="booklet"]').click(); await expect(s.locator('.tab.on')).toContainText('Booklet'); await expect(s.locator('#levelTitle')).toHaveText(/^Week/); };
  // the week of each question asked, always answered right; stops at a finished week or after max questions
  const play = async (max: number) => {
    const weeks: number[] = []; let last = '';
    for (let i = 0; i < 900 && weeks.length < max; i++) {
      await s.waitForTimeout(150);
      if (await s.locator('#v-levelup:not(.hidden)').count()) return weeks;
      if (await s.locator('#v-done:not(.hidden) #moreBtn').count()) { await s.locator('#moreBtn').click(); continue; }
      for (const id of ['#v-review:not(.hidden) #rvSkip', '#v-meet:not(.hidden) #meetGo', '#nextBtn:not(.hidden)']) if (await s.locator(id).count()) { await s.locator(id).click({ timeout: 2000 }).catch(() => undefined); break; }
      const right = await s.evaluate(entries => {
        const he = document.querySelector('#v-q:not(.hidden) #qPrompt .he')?.textContent, en = document.querySelector('#v-q:not(.hidden) #qPrompt .en')?.textContent;
        const on = Array.from(document.querySelectorAll('#v-q:not(.hidden) #choices .choice:not([disabled])')).map(b => (b as HTMLElement).dataset.id);
        return (entries as any[]).find(e => on.includes(e.id) && (he ? e.he === he : e.en === en))?.id || '';
      }, booklet);
      const at = right + (await s.locator('#qCount').innerText().catch(() => ''));
      if (right && at !== last) { last = at; weeks.push(weekOf(right)); await s.locator('#choices .choice[data-id="' + right + '"]').click({ timeout: 2000 }).catch(() => undefined); }
    }
    return weeks;
  };
  const plainRounds = () => s.evaluate(() => { (window as any).ShorashimRounds.planRound = () => [{ game: 'mc', n: 5 }, { game: 'mc2', n: 5 }, { game: 'mc', n: 5 }, { game: 'mc2', n: 5 }, { game: 'mc', n: 5 }, { game: 'mc2', n: 5 }]; });
  const teacherPage = async () => { await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 }); };
  try {
    await signInAdult(t, teacherAccount, SITE); await teacherPage(); await week(null).catch(() => undefined); await teacherPage();
    await signInBoy(s, boyA2!, CLASS); await open(); await mine('clean'); await mine('start');

    // ---- not set yet
    await expect(t.locator('#weekNote')).toHaveText('Not set yet, so the boys see Week 1.'); await expect(t.locator('#weekSel')).toHaveValue(''); await shot(t, 'teacher-week-not-set-yet');
    await bookletTab(); await expect(s.locator('#levelTitle')).toHaveText('Week 1'); await expect(s.locator('#planText')).toContainText('not set the week yet'); await expect(s.locator('#tiles .tile')).toHaveCount(6);

    // ---- the teacher sets Week 12
    await t.locator('#weekSel').selectOption('12'); await expect(t.locator('#status')).toContainText('Saved: Week 12', { timeout: 15000 });
    await expect(t.locator('#weekNote')).toHaveText(/^Week 13 starts Sunday, /); await expect(t.locator('#weekWords > span')).toHaveCount(6);
    await teacherPage(); await expect(t.locator('#weekSel')).toHaveValue('12'); await expect(t.locator('#weekAuto')).toBeChecked(); await fits(t, 'teacher-sets-week-12');
    await t.locator('#changeList').click(); await expect(t.locator('#mineRows')).toContainText('no lists of your own'); await t.locator('#pickCancel').click();

    // ---- the boy: Week 12, six words, and how many he mastered of each week
    await mine('master', [1, 2, 3].flatMap(idsOf).concat(idsOf(4).slice(0, 4), idsOf(7).slice(0, 2))); await bookletTab();
    await expect(s.locator('#lvlTag')).toHaveText('Week 12'); await expect(s.locator('#levelTitle')).toHaveText('Week 12'); await expect(s.locator('#levelCount')).toHaveText('0 of 6 mastered, 6 more to finish');
    expect(await s.locator('#tiles .tile').evaluateAll(x => x.map(e => (e as HTMLElement).dataset.id))).toEqual(idsOf(12));
    await expect(s.locator('#lvMap .weekbtn')).toHaveCount(12); await expect(s.locator('#lvMap .weekbtn').nth(0)).toContainText('6/6'); await expect(s.locator('#lvMap .weekbtn').nth(3)).toContainText('4/6'); await expect(s.locator('#lvMap .weekbtn').nth(11)).toHaveClass(/now/);
    await expect(s.locator('#planText')).toContainText("This week's words first"); await expect(s.locator('#retestBtn')).toBeHidden(); expect(await s.locator('#v-home').innerText()).not.toMatch(/level/i);
    await fits(s, 'boy-week-12');
    await s.locator('#lvMap [aria-label^="Week 4,"]').click(); await expect(s.locator('#levelTitle')).toHaveText('Week 4'); await expect(s.locator('#lvlTag')).toHaveText('Week 12'); await expect(s.locator('#tiles .tile.m')).toHaveCount(4); await shot(s, 'boy-taps-week-4');
    await s.locator('#knowBtn').click(); await expect(s.locator('#knowLv button.on')).toHaveText('12'); await expect(s.locator('#knowLv .lvlabel')).toHaveText('Week'); await expect(s.locator('header .back')).toHaveText('← Back to my weeks'); await shot(s, 'boy-words-i-know-by-week'); await s.locator('#knowBack').click();
    await s.locator('#wallBtn').click(); await expect(s.locator('#wallFilter button').nth(1)).toHaveText('Week 1'); await shot(s, 'boy-words-wall-by-week'); await s.locator('#wallBack').click();

    // ---- he plays: this week's words first (mastered earlier ones only in between, as reviews), then the earlier weeks, never a later one
    await plainRounds(); await s.locator('#startBtn').click(); const first = await play(80); console.log('until Week 12 was done, questions from weeks: ' + first.join(' '));
    await expect(s.locator('#luText')).toContainText('Week 12 complete!'); await expect(s.locator('#luGo')).toHaveText('On to Week 4 →'); await s.waitForTimeout(700); await shot(s, 'boy-week-12-complete');
    expect(first.slice(0, 3)).toEqual([12, 12, 12]); expect(first.filter(w => ![12, 1, 2, 3, 4, 7].includes(w))).toEqual([]); expect(first.filter(w => w === 12).length).toBeGreaterThan(first.length / 2);
    await s.locator('#luGo').click(); const then = await play(14); console.log('after it, questions from weeks: ' + then.join(' '));
    expect(then.includes(4), 'the earlier weeks come next').toBe(true); expect(then.every(w => w >= 1 && w <= 12)).toBe(true);
    const saved = await mine('all'); expect(saved.profile.start, 'My Path start is not touched').toBe(1.5); expect(saved.words[idsOf(12)[0]].s).toBe('mastered');
    await bookletTab(); await expect(s.locator('#planText')).toContainText('This week is done!'); await shot(s, 'boy-week-12-done-now-earlier-weeks');
    await s.locator('.tab[data-tab="vocab1"]').click(); await expect(s.locator('#levelTitle')).toHaveText('Level 1'); await expect(s.locator('#tiles .tile')).toHaveCount(5); await shot(s, 'my-path-still-by-level');
    await s.locator('.tab[data-tab="perek"]').click(); await s.locator('#perakimBox [data-perek="19"]').click(); await expect(s.locator('#levelTitle')).toHaveText(/^Level/);

    // ---- two Sundays later it is Week 14 by itself; with the box off it stays
    await week(12, true, 14); await bookletTab(); await expect(s.locator('#levelTitle')).toHaveText('Week 14'); await shot(s, 'two-weeks-later-week-14-by-itself');
    await teacherPage(); await expect(t.locator('#weekSel')).toHaveValue('14'); await t.locator('#weekAuto').uncheck(); await expect(t.locator('#weekNote')).toHaveText('Stays on Week 14 until you change it.'); await shot(t, 'teacher-week-stays');
    await week(12, false, 14); await bookletTab(); await expect(s.locator('#levelTitle')).toHaveText('Week 12');

    // ---- the last week: 30 weeks at a glance
    await week(30); await bookletTab(); await expect(s.locator('#lvMap .weekbtn')).toHaveCount(30); await fits(s, 'boy-week-30');

    // ---- a class whose own list is the Booklet: weeks too, no word check
    await teacherPage(); await t.locator('#changeList').click(); await t.locator('#builtinRows .rowitem', { hasText: '3rd grade booklet' }).click(); await t.locator('#pickUse').click();
    await expect(t.locator('#listName')).toHaveText(/3rd grade booklet/, { timeout: 30000 }); await t.waitForTimeout(1500); await teacherPage(); await expect(t.locator('#boysBody')).toContainText('Week 30'); await shot(t, 'teacher-class-on-the-booklet');
    await open(); await expect(s.locator('#v-home')).toBeVisible(); await expect(s.locator('#levelTitle')).toHaveText('Week 30'); await plainRounds(); await s.locator('#startBtn').click(); expect((await play(4)).slice(0, 3)).toEqual([30, 30, 30]);
    expect((await mine('all')).profile.start).toBe(1.5);
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    await mine('clean').catch(e => console.warn('cleanup failed', e));
    await week(null).catch(e => console.warn('week cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await ctx.close().catch(() => undefined); await tctx.close().catch(() => undefined);
  }
});
