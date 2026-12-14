import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { problems } from '../e2e/helpers/shorashim-layout';
import { traceIt } from './shorashim-trace';

// Shorashim revamp on the REAL staging preview: every game screen fits and nothing overlaps, at 1366x768 and 1280x720.
// A fictional boy in the session's OWN temporary class; the round plan is set to "this game, 3 questions" in the page.
// (The same check runs offline in e2e/shorashim-games-layout.spec.ts; this one has the real fonts, the real database and real sign-in.)
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-games-staging-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || alef.length < 1 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');

const STUDENT = 'test_student_alef';
const SIZES = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }];
const GAMES = ['intro', 'mc', 'mc2', 'odd', 'match', 'shoot', 'whack', 'race', 'findshoresh', 'spotwords', 'flash', 'trace', 'memory', 'catch', 'truefalse'];
const ROOT = path.resolve(__dirname, '..');

function seedIds(game: string): string[] {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8'));
  const B = require(path.join(ROOT, 'shorashim', 'shoresh-bank.js'));
  const a: any[] = bank.entries;
  const hasRoot = (e: any) => !!B.rootOfItem({ front: e.he, english: e.en });
  if (game === 'intro') return [];   // a brand-new word: the flashcard intro comes first
  if (game === 'findshoresh' || game === 'spotwords') return a.filter(hasRoot).slice(0, 6).map(e => e.id);
  if (game === 'odd') return a.filter(e => (e.look && e.look.length) || (e.same && e.same.length)).slice(0, 6).map(e => e.id);
  return bank.levels[0].ids.slice(0, 8);
}

async function toGame(page: Page, game: string, size: { width: number; height: number }) {
  await page.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#startBtn').waitFor({ state: 'visible', timeout: 60_000 });
  await page.evaluate(g => { (window as any).ShorashimRounds.planRound = () => [{ game: g === 'intro' ? 'mc' : g, n: 3 }]; }, game);
  await page.locator('#startBtn').click();
  const seen: string[] = [];
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(250);
    if (await page.locator('#v-meet:not(.hidden)').count()) { await page.locator('#meetGo').click().catch(() => undefined); continue; }   // Meet the shoresh
    if (await page.locator('#v-review:not(.hidden)').count()) { await page.locator('#rvSkip').click().catch(() => undefined); continue; }   // quick review
    if (await page.locator('#v-intro:not(.hidden)').count()) {
      if (!seen.includes('intro')) { seen.push('intro'); await page.waitForTimeout(400); const bad = await problems(page); await page.screenshot({ path: path.join(SHOTS, `intro-${size.width}x${size.height}.png`) }); expect(bad, `flashcard intro at ${size.width}x${size.height}:\n  ` + bad.join('\n  ')).toEqual([]); }
      await page.locator('#introBox [data-bi]').last().click(); continue;
    }
    if (!(await page.locator('#v-q:not(.hidden)').count())) continue;
    if ((await page.locator('#v-q').getAttribute('data-game')) === (game === 'intro' ? 'mc' : game)) return;
    await page.evaluate(() => { const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) { b.click(); return; } const c = document.querySelector('#choices .choice:not([disabled]), #gameBoard .choice:not([disabled]), #gameBoard .target:not([disabled])') as HTMLElement | null; if (c) c.click(); });
  }
  throw new Error('the game never came up: ' + game);
}

test('every game fits and nothing overlaps on the staging preview, at 1366x768 and 1280x720', async ({ browser }) => {
  test.setTimeout(40 * 60 * 1000);
  let CLASS = '';
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;   // on GitHub the run makes (and deletes) the class and names it here; locally the spec makes its own
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-GL'); } catch (_) { /* nothing left over */ } }
  CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-gl', '--student', STUDENT, '--teacher', teacherAccount.uid);
  const tCtx = await browser.newContext({ viewport: SIZES[0] }), sCtx = await browser.newContext({ viewport: SIZES[0] }), oCtx = await browser.newContext({ viewport: SIZES[0] });
  const ownerDb = async (fn: string, args: any) => {
    const o = await oCtx.newPage();
    try {
      await signInAdult(o, ownerAccount, SITE);
      await o.goto(SITE + '/', { waitUntil: 'load' });
      await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
      await o.waitForTimeout(1500);
      return await o.evaluate(async ([f, a]: any) => {
        const db = (window as any).firebase.database(), P = (x: string) => db.ref(x);
        if (f === 'clean') { await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}`).remove().catch(() => undefined); await P(`shorashimPath/b3-2026/${a.cls}/settings`).remove().catch(() => undefined); }
        if (f === 'seed') { if (a.replace) await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}/words`).remove().catch(() => undefined); await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}/words`).update(a.words); await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}/profile`).update(a.profile); await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}/points`).set({ total: 9999, unlocked: {} }).catch(() => undefined); }
        return 'ok';
      }, [fn, args]);
    } finally { await o.close(); }
  };
  const failures: string[] = [];
  try {
    await ownerDb('clean', { cls: CLASS, id: STUDENT });
    const t = await tCtx.newPage(), s = await sCtx.newPage();
    for (const p of [t, s]) p.on('dialog', d => d.accept().catch(() => undefined));
    await signInAdult(t, teacherAccount, SITE);
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await t.locator('.slider').click();
    await expect(t.locator('#status')).toHaveText('Saved');
    const learning = (_id: string) => ({ s: 'learning', right: {}, wrong: {}, rightDays: [], recheck: 0, sp: 0, due: '2020-01-01', gap: 1, recent: [], first: '2020-01-01', last: '2020-01-01', lastAct: '', m: 0, src: 'new' });
    const reseed = (game = 'mc') => ownerDb('seed', { cls: CLASS, id: STUDENT, replace: true, words: Object.fromEntries(seedIds(game).map(i => [i, learning(i)])), profile: { start: 1, startBy: 'test', placedAt: 1 } });   // answers change the words, so every game starts from fresh learning words
    await reseed();

    // sign in the boy
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await s.locator('#studentNameInput').fill(alef[0].name);
    await s.locator('#classPinInput').fill(alef[0].passcode);
    await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    for (const size of SIZES) {
      await s.setViewportSize(size);
      await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
      await s.locator('#startBtn').waitFor({ state: 'visible', timeout: 60_000 }); await s.waitForTimeout(800);
      const home = await problems(s); await s.screenshot({ path: path.join(SHOTS, `home-${size.width}x${size.height}.png`) });
      if (home.length) failures.push(`home at ${size.width}x${size.height}: ` + home.join(' | '));
      for (const game of GAMES) {
        try {
          await reseed(game);
          await toGame(s, game, size);
          await s.waitForTimeout(game === 'trace' ? 2300 : 800);
          const bad = await problems(s);
          await s.screenshot({ path: path.join(SHOTS, `${game}-${size.width}x${size.height}.png`) });
          if (bad.length) failures.push(`${game} at ${size.width}x${size.height}: ` + bad.join(' | '));
          if (game === 'trace') await traceIt(s);
          else await s.evaluate(() => { const c = document.querySelector('#choices .choice:not([disabled]), #gameBoard .choice:not([disabled]), #gameBoard .tfyes, #gameBoard [data-bi]') as HTMLElement | null; if (c) c.click(); });
          await s.waitForTimeout(500);
          const after = await problems(s);
          if (after.length) failures.push(`${game} after an answer at ${size.width}x${size.height}: ` + after.join(' | '));
        } catch (e: any) { failures.push(`${game} at ${size.width}x${size.height}: ${String(e.message || e).split('\n')[0]}`); }
      }
    }
    expect(failures, 'problems found:\n  ' + failures.join('\n  ')).toEqual([]);
  } finally {
    await ownerDb('clean', { cls: CLASS, id: STUDENT }).catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([tCtx, sCtx, oCtx].map(c => c.close().catch(() => undefined)));
  }
});
