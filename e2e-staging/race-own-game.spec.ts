import { test, expect, type Browser, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openUpload } from './class-activities-ui';

// A teacher's own game in a real race (owner 2026-12-23: in the Chayei Sarah race questions skipped by themselves and the boxes did not fit).
// Give it the game file: FTT_RACE_GAME=<path to the .html>. Without a file it is skipped (the game itself is not kept in this repository).
// It must have #position, #next, .answer and .choice, as that game has. Two fictional boys and a teacher, in this run's own temporary class.
const GAME = process.env.FTT_RACE_GAME || '';
const SITE = String(process.env.FTT_LIVECOMP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LIVECOMP_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_LIVECOMP_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_LIVECOMP_SHOTS || path.join('staging-results', 'race-own-game-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const names = ['Test Student A1', 'Test Student A2'];
const accounts = names.map(n => credentials?.studentAccounts.find(s => s.name === n)).filter(Boolean) as { name: string; passcode: string }[];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signIn(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
const game = (page: Page): FrameLocator => page.frameLocator('iframe[sandbox]');

let teacher: Page, boys: Page[] = [], id = '';
test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || !GAME || accounts.length < 2 || !teacherAccount, 'NOT VERIFIED: give FTT_RACE_GAME, a preview address and a temporary class');

const open = async (page: Page, asTeacher = false) => {
  await page.goto(`${SITE}/class-activities/view.html?id=${id}` + (asTeacher ? '&class=' + CLASS : ''), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('iframe[sandbox]')).toBeAttached({ timeout: 45000 });
};
test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  for (const a of accounts) { const p = await newPage(browser); await signIn(p, a); boys.push(p); }
});
test.afterAll(async () => {
  try {
    if (teacher && id) {
      await teacher.evaluate(async p => { const r = (window as any).firebase.database().ref(p); await r.update({ scores: null, names: null }).catch(() => undefined); }, `liveScores/b3-2026/${CLASS}/${id}`).catch(() => undefined);
      const mine = await call(teacher, { action: 'mine' });
      for (const a of mine.data.activities || []) if ((a.classIds || []).includes(CLASS)) await call(teacher, { action: 'delete', id: a.id });
    }
  } finally { for (const c of contexts) await c.close(); }
});

test('nothing skips by itself, everything fits beside the leaderboard, points only go up', async () => {
  await teacher.goto(`${SITE}/class-activities/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await openUpload(teacher); await teacher.locator('#title').fill('Race own game'); await teacher.locator('#file').setInputFiles(GAME); await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  const mine = await call(teacher, { action: 'mine' }); id = mine.data.activities.find((a: any) => a.name === 'Race own game' && a.classIds.includes(CLASS)).id;
  await open(teacher, true); await Promise.all(boys.map(b => open(b)));
  await expect(teacher.locator('#compete')).toBeVisible({ timeout: 30000 }); await teacher.locator('#compete').click();
  for (const b of boys) await expect(b.locator('#hold')).toContainText('Everyone begins at question 1 with 0 points.', { timeout: 15000 });
  await shot(boys[0], 'boy-waits-everyone-begins-at-0');
  await expect(teacher.locator('#live .ls-status')).toContainText('2 boys ready', { timeout: 20000 });
  await teacher.locator('#lsStart').click();
  for (const b of boys) await expect(b.locator('#hold')).toBeHidden({ timeout: 15000 });
  const show = teacher.locator('#live input[type=checkbox]').first(); if (await show.count()) await show.check().catch(() => undefined);
  let score = 0;
  for (const size of [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
    for (const b of boys) await b.setViewportSize(size); await boys[0].waitForTimeout(700);
    for (const b of boys) {
      await expect(game(b).locator('#position')).toHaveText(/\d/, { timeout: 20000 });   // the game has loaded
      const f = game(b), fit = await f.locator('body').evaluate(() => { const v = (q: string) => Array.from(document.querySelectorAll(q)).map(e => e.getBoundingClientRect()); const cut = v('.choice, #next, #word').filter(r => r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < 0).length; return { cut, down: document.documentElement.scrollHeight - innerHeight }; });
      expect(fit, `every answer and Next on screen at ${size.width}`).toEqual({ cut: 0, down: 0 });
      const at = await f.locator('#position').textContent();
      await f.locator('.answer').nth(b === boys[0] ? 0 : 1).click();
      await b.waitForTimeout(3000);
      await expect(f.locator('#position'), 'still on the question he answered').toHaveText(at!);
      if (b === boys[0]) await shot(b, 'boy-answered-waits-for-next-' + size.width);
      const now = Number(((await b.locator('#myScore').textContent()) || '').replace(/\D/g, '')); if (b === boys[0]) { expect(now).toBeGreaterThanOrEqual(score); score = now; }
      await f.locator('#next').click(); await expect(f.locator('#position')).not.toHaveText(at!);
    }
  }
  await shot(teacher, 'teacher-leaderboard');
});
