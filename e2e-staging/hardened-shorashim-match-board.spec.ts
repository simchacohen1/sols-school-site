import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import Lists from '../shorashim/revamp/lists.js';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore } from './shorashim-nav';

// A boy's matching times under the hardened rules (PR #1133), on the pages people use now.
//   The old page's Match game is RETIRED for boys on purpose (owner, 2026-12-14, commit 0940af2ff): shorashim/index.html sends every boy to the
//   new page. This spec used to play that old page as a boy, so it could not run any more, on main either. The old page had one shared class
//   board; the new page's Timed matching (owner, 2026-12-24) keeps each boy's best time in his own record, with no class board.
//   What is checked now:
//   1. an old link opens the new page, and nothing is written on the way;
//   2. the old class board is kept: his own row can still be saved under the rules, a classmate and the class teacher read it; a classmate, a boy of
//      another class and the teacher cannot write it, and a boy of another class cannot read it;
//   3. today's path: he plays Timed matching for real, the time is saved in his own record; a classmate, a boy of another class and the teacher cannot
//      write it, only his teacher (and he) can read it, and the old row, his words and his points stay as they were.
// The workflow's temporary class and the fictional staging boys only; every row written is removed at the end.
const SITE = String(process.env.FTT_MATCHBOARD_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MATCHBOARD_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = process.env.FTT_MATCHBOARD_CLASS || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_MATCHBOARD_SHOTS || path.join('staging-results', 'hardened-match-board-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boys = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF').slice(0, 2) || [];
const stranger = credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || boys.length < 2 || !stranger || !teacher || !owner, 'NOT VERIFIED: needs FTT_MATCHBOARD_PREVIEW, FTT_MATCHBOARD_CLASS and the fictional staging credentials');
test.setTimeout(360000);

const OLD = 'posukPractice/shorashimLearning', BOARD = `${OLD}/classes/${CLASS}/leaderboards/match/8`;
const mine = (id: string) => `shorashimPath/b3-2026/${CLASS}/students/${id}`;
const TIME = 4321;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

/* One database call as the person signed in on this page: { ok, v } or { ok: false, code }. */
type Answer = { ok: boolean; v?: any; code?: string };
const db = (p: Page, fn: 'get' | 'set' | 'remove', at: string, data?: any): Promise<Answer> => p.evaluate(async ([f, a, d]: any) => {
  const r = (window as any).firebase.database().ref(a);
  try { if (f === 'get') return { ok: true, v: (await r.once('value')).val() }; await (f === 'set' ? r.set(d) : r.remove()); return { ok: true }; }
  catch (e: any) { return { ok: false, code: String(e?.code || e?.message || e) }; }
}, [fn, at, data]);
const denied = async (what: string, call: Promise<Answer>) => { const a = await call; expect(a.ok, `${what}: must be refused`).toBe(false); expect(a.code, what).toMatch(/permission.?denied/i); };
const allowed = async (what: string, call: Promise<Answer>) => { const a = await call; expect(a.ok, `${what}: ${a.code || ''}`).toBe(true); return a.v; };

async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  // A boy of the run is in the fixture class AND the temporary class: pick the temporary one. The boy of the other class has only his own.
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
}
const who = (p: Page) => p.evaluate(async () => { const c = (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims; return { id: String(c.b3StudentId || ''), cls: String(c.b3ClassId || '') }; });
/* a Hebrew word, then its meaning, until the board is empty */
async function matchAll(p: Page, bank: any) {
  const meaning = new Map<string, string>(bank.entries.map((e: any) => [e.he, String(e.en).trim().toLowerCase()]));
  for (let i = 0; i < 13; i++) {
    const he = p.locator('#pairBoard .paircard.he:not(.gone)').first(); if (!await he.count()) return;
    const want = meaning.get((await he.textContent())!), en = await p.locator('#pairBoard .paircard.en').evaluateAll(els => els.map(e => e.classList.contains('gone') ? '' : e.textContent!.trim().toLowerCase()));
    await he.click(); await p.locator('#pairBoard .paircard.en').nth(en.indexOf(want!)).click();
  }
}

test('matching times: the retired Match board is kept and guarded, and today\'s Timed matching saves only in his own record', async ({ browser }) => {
  const contexts: BrowserContext[] = [], open = async (b: Browser) => { const c = await b.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); const p = await c.newPage(); p.setDefaultTimeout(45000); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const [a1, a2, b1, t, o] = [await open(browser), await open(browser), await open(browser), await open(browser), await open(browser)];
  const bank = Lists.halves(await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json());
  await signInAdult(o, owner!, SITE); await signInAdult(t, teacher!, SITE);
  await signInBoy(a1, boys[0]); await signInBoy(a2, boys[1]); await signInBoy(b1, stranger!);
  const A1 = await who(a1), A2 = await who(a2), B1 = await who(b1);
  expect([A1.cls, A2.cls], 'both boys are in the run\'s own class').toEqual([CLASS, CLASS]); expect(B1.cls, 'the third boy is in another class').not.toBe(CLASS); expect(new Set([A1.id, A2.id, B1.id]).size).toBe(3);
  try {
    const word = (s: string) => ({ s, right: { heb_to_meaning: 2 }, wrong: {}, rightDays: ['2026-12-01'], sp: 0, recheck: 0, due: '2027-06-01', gap: 1, first: '2026-12-01', last: '2026-12-01', recent: [] });
    const words = Object.fromEntries(bank.levels.slice(0, 4).flatMap((l: any) => l.ids).slice(0, 12).map((id: string, i: number) => [id, word(i % 2 ? 'learning' : 'mastered')]));
    for (const id of [A1.id, A2.id]) await allowed('the owner sets up a made-up boy', db(o, 'set', mine(id), { profile: { start: 1, startBy: 'test', placedAt: 1790000000000, level: 1 }, points: { total: 500 }, words }));

    // ---- 2. the old class board: his own row, as the old page saved it
    const row = { name: 'Test Student A1', time: TIME };
    await allowed('A1 saves his own old Match row', db(a1, 'set', `${BOARD}/${A1.id}`, row));
    expect((await allowed('a classmate reads the board', db(a2, 'get', BOARD)))?.[A1.id]?.time).toBe(TIME);
    expect((await allowed('the class teacher reads the board', db(t, 'get', BOARD)))?.[A1.id]?.time).toBe(TIME);
    await denied('a classmate changes A1\'s row', db(a2, 'set', `${BOARD}/${A1.id}`, { ...row, time: 1 }));
    await denied('a classmate removes A1\'s row', db(a2, 'remove', `${BOARD}/${A1.id}`));
    await denied('the teacher changes A1\'s row', db(t, 'set', `${BOARD}/${A1.id}`, { ...row, time: 1 }));
    await denied('a boy of another class reads the board', db(b1, 'get', BOARD));
    await denied('a boy of another class adds himself', db(b1, 'set', `${BOARD}/${B1.id}`, { name: 'x', time: 1 }));
    await denied('A1 writes on another class\'s board', db(a1, 'set', `${OLD}/classes/${B1.cls}/leaderboards/match/8/${A1.id}`, row));
    await denied('A1 reads the whole old shared board', db(a1, 'get', `${OLD}/leaderboards/match/8`));

    // ---- 1. an old link opens the new page, in his class, and saves nothing on the way
    await a1.goto(`${SITE}/shorashim/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(a1).toHaveURL(new RegExp(`/shorashim/revamp/index\\.html\\?class=${CLASS}$`)); await expect(a1.locator('#v-home')).toBeVisible(); await expect(a1.locator('#studentHome')).toHaveCount(0);
    await shot(a1, 'old-link-opens-the-new-page');
    const state = async () => { const x = await allowed('the owner reads his record', db(o, 'get', mine(A1.id))); return JSON.stringify([x.words, x.points.total, x.profile.level]); }, before = await state();

    // ---- 3. today's game, played for real
    await openMore(a1); await a1.locator('#extraBtn').click(); await a1.locator('#pairsBtn').click(); await a1.locator('.pairn[data-n="6"]').click(); await expect(a1.locator('#pairBoard .paircard')).toHaveCount(12);
    await matchAll(a1, bank); await expect(a1.locator('#pairTitle')).toHaveText('🏆 New record!'); await shot(a1, 'timed-matching-new-record');
    const BEST = `${mine(A1.id)}/points/unlocked/best:match-6`;
    await expect.poll(async () => (await db(o, 'get', BEST)).v, { timeout: 15000 }).toBeGreaterThan(0); const best = (await db(o, 'get', BEST)).v;
    expect(await allowed('he reads his own best time', db(a1, 'get', BEST))).toBe(best);
    expect(await allowed('his teacher reads it', db(t, 'get', BEST))).toBe(best);
    for (const [name, p] of [['a classmate', a2], ['a boy of another class', b1]] as const) {
      await denied(`${name} reads his best time`, db(p, 'get', BEST)); await denied(`${name} changes his best time`, db(p, 'set', BEST, 1)); await denied(`${name} removes it`, db(p, 'remove', BEST));
      await denied(`${name} reads the whole class`, db(p, 'get', `shorashimPath/b3-2026/${CLASS}/students`));
    }
    await denied('the teacher changes his best time', db(t, 'set', BEST, 1)); await denied('the teacher changes his points', db(t, 'set', `${mine(A1.id)}/points/total`, 1));
    await denied('A1 saves a time in another class', db(a1, 'set', `shorashimPath/b3-2026/${B1.cls}/students/${A1.id}/points/unlocked/best:match-6`, 1));
    expect((await db(o, 'get', BEST)).v, 'still his own time').toBe(best);
    expect(await state(), 'no word, point or level changed').toBe(before);
    expect((await db(o, 'get', BOARD)).v, 'the old board is exactly as it was: one row, his').toEqual({ [A1.id]: row });
  } finally {
    await db(a1, 'remove', `${BOARD}/${A1.id}`).catch(e => console.warn('cleanup failed', e));
    for (const id of [A1.id, A2.id]) await db(o, 'remove', mine(id)).catch(e => console.warn('cleanup failed', e));
    await Promise.all(contexts.map(c => c.close().catch(() => undefined)));
  }
});
