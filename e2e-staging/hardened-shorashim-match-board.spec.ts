import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Hardened rules (PR #1133), found after the 2026-12-10 live switch: the Shorashim Match class leaderboard rule was one level short,
// so a boy's new best time could not be saved to his class board. Real Shorashim page, the page's own save and board code:
//   boy A1 finishes a Match round with a new best (saveMatchBest) -> his row is on the class board;
//   boy A2 opens the Match board (startMatchLeaderboard) and sees A1's time; the class teacher reads the board too.
// Runs in the workflow's temporary class with the fictional TEST-ALEF boys only; the rows written are removed at the end.
const SITE = String(process.env.FTT_MATCHBOARD_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MATCHBOARD_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = process.env.FTT_MATCHBOARD_CLASS || '';
const SHOTS = process.env.FTT_MATCHBOARD_SHOTS || path.join('staging-results', 'hardened-match-board-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boys = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF').slice(0, 2) || [];
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || boys.length < 2 || !teacher, 'NOT VERIFIED: needs FTT_MATCHBOARD_PREVIEW, FTT_MATCHBOARD_CLASS and the fictional staging credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

const BOARD = `posukPractice/shorashimLearning/classes/${CLASS}/leaderboards/match/8`;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function boyOnShorashim(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  // The boy is in the fixture class AND the run's temporary class: pick the temporary class.
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentHome')).toBeVisible({ timeout: 60000 });
  await page.waitForFunction(() => { try { return !!cloudStudentId && cloudEnabled === true && !!student(); } catch (_) { return false; } }, null, { timeout: 60000 });
  const where = await page.evaluate(() => ({ id: cloudStudentId, root: matchBoardRoot() }));
  expect(where.root, 'the class board of the run class').toBe(`posukPractice/shorashimLearning/classes/${CLASS}`);
  return where.id as string;
}

let a1Id = '', a1Page: Page | null = null;
test.afterAll(async () => {
  if (a1Page && a1Id) await a1Page.evaluate(async ({ b, id }) => { try { await cloudDb.ref(b + '/' + id).remove(); } catch (_) { /* best effort */ } }, { b: BOARD, id: a1Id }).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('a boy\'s new best Match time is saved to his class board', async ({ browser }) => {
  a1Page = await newPage(browser);
  a1Id = await boyOnShorashim(a1Page, boys[0]);
  const time = 4321;
  const result = await a1Page.evaluate(async ({ time }) => {
    const errs: string[] = []; const warn = console.warn; console.warn = (...a: unknown[]) => { errs.push(a.map(String).join(' ')); warn(...a); };
    student().gameBests.match['8'] = undefined;          // so this time counts as a new best
    saveMatchBest(8, time);
    await new Promise(r => setTimeout(r, 4000));
    console.warn = warn;
    return { errs, row: (await cloudDb.ref(`${matchBoardRoot()}/leaderboards/match/8/${cloudStudentId}`).once('value')).val() };
  }, { time });
  expect(result.errs.filter(e => /leaderboard save failed/i.test(e)), 'no refused leaderboard save').toEqual([]);
  expect(result.row?.time).toBe(time);
  await shot(a1Page, 'boy-A1-best-time-saved');
});

test('a classmate sees it on the Match board, and the class teacher reads the board', async ({ browser }) => {
  const a2 = await newPage(browser);
  await boyOnShorashim(a2, boys[1]);
  const seen = await a2.evaluate(async id => {
    startMatchLeaderboard(8);
    for (let i = 0; i < 30; i++) { const row = classMatchLeaderboard['8']?.[id]; if (row) return row.time; await new Promise(r => setTimeout(r, 500)); }
    return null;
  }, a1Id);
  expect(seen).toBe(4321);
  await shot(a2, 'boy-A2-sees-A1-on-board');
  const t = await newPage(browser);
  await signInAdult(t, teacher!, SITE);
  await t.goto(`${SITE}/shorashim/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 60000 });
  const tv = await t.evaluate(async b => { try { return { ok: true, v: (await (window as any).firebase.database().ref(b).once('value')).val() }; } catch (e: any) { return { ok: false, code: String(e?.code || e) }; } }, BOARD);
  expect(tv.ok, JSON.stringify(tv)).toBe(true);
  expect((tv as any).v?.[a1Id]?.time).toBe(4321);
});
