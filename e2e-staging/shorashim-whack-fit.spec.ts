import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials } from './staging-common';
import { problems } from '../e2e/helpers/shorashim-layout';
// Whack-a-word (owner 2026-12-22): the hint line under the field never lands behind "Skip this activity" / "I'm done for now", also on a short page.
// A fictional boy in the run's OWN temporary class; his words are written by his own sign-in. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-whack-fit-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const STUDENT = 'test_student_alef2';
const SIZES = [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 650 }, { width: 1280, height: 600 }];

test('whack-a-word: the hint line keeps its own space above the buttons, at every window size, before and after an answer', async ({ browser }) => {
  test.setTimeout(6 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-WHACK-FIT'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'whack-fit', '--student', STUDENT, '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: SIZES[0] }), s = await ctx.newPage();
  const url = SITE + '/shorashim/revamp/index.html';
  const own = (fn: string, ids: string[] = []) => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x);
    if (f === 'clean') return;
    await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 });
    const m: any = {}; a.forEach((x: string) => { m[x] = E.newWord('2026-12-01'); }); await store.saveWords(m);
  }, [fn, ids, CLASS, STUDENT]);
  const failures: string[] = [];
  const check = async (what: string) => {
    for (const z of SIZES) {
      await s.setViewportSize(z); await s.waitForTimeout(500);
      const at = `${what}-${z.width}x${z.height}`, bad = await problems(s);
      await s.screenshot({ path: path.join(SHOTS, at + '.png') });
      if (bad.length) failures.push(at + ': ' + bad.join(' | '));
      const h = await s.locator('#gameBoard .wkfield').evaluate(e => e.getBoundingClientRect().height);
      if (h < 189) failures.push(`${at}: the field is only ${Math.round(h)}px high`);
    }
    await s.setViewportSize(SIZES[0]); await s.waitForTimeout(300);
  };
  try {
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await s.locator('#studentNameInput').fill(boy!.name);
    await s.locator('#classPinInput').fill(boy!.passcode);
    await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    const bank = await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json();
    const ready = () => expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 });
    await s.goto(url, { waitUntil: 'domcontentloaded' }); await ready(); await own('learn', bank.levels[0].ids.slice(0, 8));
    await s.goto(url, { waitUntil: 'domcontentloaded' }); await ready();
    await s.evaluate(() => { (window as any).ShorashimRounds.planRound = () => [{ game: 'whack', n: 3 }]; });
    await s.locator('#startBtn').click({ timeout: 15000 });
    for (let i = 0; i < 60 && !(await s.locator('#v-q[data-game="whack"]:not(.hidden)').count()); i++) {
      await s.waitForTimeout(250);
      for (const id of ['#v-meet:not(.hidden) #meetGo', '#v-review:not(.hidden) #rvSkip', '#v-intro:not(.hidden) #introBox [data-bi] >> nth=-1', '#nextBtn:not(.hidden)']) if (await s.locator(id).count()) { await s.locator(id).click({ timeout: 2000 }).catch(() => undefined); break; }
    }
    await expect(s.locator('#v-q[data-game="whack"]')).toBeVisible();

    // a REAL wrong whack brings up the game's own hint line
    const en = ((await s.locator('#gameBoard .wkbanner .en').textContent()) || '').trim().toLowerCase();
    const right = bank.entries.filter((e: any) => String(e.en).toLowerCase() === en).map((e: any) => e.he);
    const whack = async (wantRight: boolean) => {
      for (let i = 0; i < 60; i++) {
        const hit = await s.evaluate(([he, want]: any) => {
          const h = Array.from(document.querySelectorAll('#gameBoard .wkfield .hole.up')).find(x => { const b = x.querySelector('.sign') as HTMLButtonElement; return !b.disabled && he.includes((b.textContent || '').trim()) === want; });
          if (!h) return false; (h.querySelector('.sign') as HTMLElement).click(); return !!document.querySelector('#gameBoard .sign.' + (want ? 'right' : 'wrong'));
        }, [right, wantRight]);
        if (hit) return true; await s.waitForTimeout(200);
      }
      return false;
    };
    expect(await whack(false), 'a wrong sign can be whacked').toBe(true);
    await expect(s.locator('#gameBoard .tfmsg')).toHaveText('✗ Not that one. Try another.');
    await check('hint');
    expect(await whack(true), 'the right sign can be whacked').toBe(true);
    await expect(s.locator('#feedback')).not.toBeEmpty({ timeout: 8000 });
    await check('answered');
    expect(failures, 'problems found:\n  ' + failures.join('\n  ')).toEqual([]);
  } finally {
    await s.goto(url).then(() => own('clean')).catch(e => console.warn('cleanup failed', String(e)));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await ctx.close().catch(() => undefined);
  }
});
