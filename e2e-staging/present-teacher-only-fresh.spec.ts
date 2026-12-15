import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Show to class, teacher only (owner, 2026-12-15): boys have NO "I want to show" button, the teacher has no
// "wants to show the class – Approve / Not now" bar and no Approve badge on tiles. Only the teacher picks a boy with 📺 Show.
// Teacher + two FRESH boys (only in this run's class):
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="present-teacher-only-fresh.spec.ts" -f students=5
// The workflow sets FTT_PRESENTNOASK_PREVIEW / FTT_PRESENTNOASK_SHOTS / FTT_PRESENTNOASK_BOYS.
const SITE = String(process.env.FTT_PRESENTNOASK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PRESENTNOASK_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_PRESENTNOASK_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_PRESENTNOASK_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_PRESENTNOASK_SHOTS || path.join('staging-results', 'present-noask-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = (credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') || credentials?.adultAccounts.find(a => a.role === 'owner')) as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_PRESENTNOASK_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
test.setTimeout(900000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

test('boys cannot ask to be shown; only the teacher shows and stops a boy (Student Screens and Student Whiteboards)', async ({ browser }) => {
  const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);
  // The teacher's page has no request API at all.
  expect(await t.evaluate(() => { const P = (window as any).ClassPointerPresent; return !!P && ['approve', 'decline', 'requestOf', 'pending'].every(k => P[k] === undefined); })).toBe(true);

  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  };
  const [A, B] = [await mk(), await mk()];
  await signIn(A, boys[0]); await signIn(B, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000, message: 'both boys connect to the lesson' }).toBeGreaterThanOrEqual(2);
  // The boy-side Show to class script is loaded (so "no button" below means removed, not "not loaded yet").
  for (const p of [A, B]) await expect.poll(() => p.evaluate(() => !!(window as any).ClassPointerPresentStudent), { timeout: 90000 }).toBe(true);

  // ---- Student Screens ----
  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);
  await expect(t.locator('.board-show:visible')).toHaveCount(2);
  for (const b of await t.locator('.board-show:visible').all()) await expect(b).toHaveText(/📺 Show/);
  for (const p of [A, B]) {
    await expect(p.locator('#fttPresentAsk')).toHaveCount(0);
    await expect(p.locator('#fttPresentSelf')).toHaveCount(0);
    await expect(p.getByText(/I want to show/)).toHaveCount(0);
  }
  await shot(A, 'boy-A-page-has-no-I-want-to-show-button');
  await shot(B, 'boy-B-page-has-no-I-want-to-show-button');
  await expect(t.locator('.present-row.ask')).toHaveCount(0);
  await expect(t.getByText(/wants to show the class/)).toHaveCount(0);
  await expect(t.locator('.board-show', { hasText: /Approve/ })).toHaveCount(0);
  await shot(t, 'teacher-Student-Screens-tiles-only-Show-no-Approve');

  const tile = (boy: { name: string }) => t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: new RegExp(boy.name, 'i') }) }).first();
  await tile(boys[0]).locator('.board-show').click();
  await expect(t.locator('.present-row.on')).toContainText(new RegExp(boys[0].name + '.* is showing the class', 'i'), { timeout: 30000 });
  await expect(tile(boys[0]).locator('.board-show')).toHaveText(/Stop/);
  await expect(B.locator('#fttPresentOverlay')).toBeVisible({ timeout: 60000 });
  await expect(B.locator('#fttPresentOverlay')).toContainText(new RegExp(boys[0].name + '.* is showing the class', 'i'));
  await expect(A.locator('#fttPresentOverlay')).toHaveCount(0);
  const tagA = A.locator('#fttPresentSelf');
  await expect(tagA).toHaveText(/You are showing the class/, { timeout: 30000 });
  expect(await tagA.evaluate(e => e.tagName), 'a tag, not a button').toBe('SPAN');
  await expect(B.locator('#fttPresentSelf')).toHaveCount(0);
  // Nothing may overlap: the tag never sits on the 🐞 Report a bug button (it steps out of the tag's way).
  const clash = () => A.evaluate(() => {
    const a = document.querySelector('#fttPresentSelf')?.getBoundingClientRect(), r = document.querySelector('#b3-report-bug-root') as HTMLElement | null;
    if (!a || !r || getComputedStyle(r).display === 'none' || getComputedStyle(r).visibility === 'hidden') return false;
    const b = r.getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  });
  await expect.poll(clash, { timeout: 15000, message: 'the tag does not overlap Report a bug' }).toBe(false);
  await A.waitForTimeout(2000); expect(await clash()).toBe(false);
  await shot(B, 'boy-B-sees-boy-A-shown-by-teacher');
  await shot(A, 'boy-A-sees-You-are-showing-the-class-tag');
  await shot(t, 'teacher-bar-A-showing-with-Stop-only');
  await expect(t.locator('.present-row.ask')).toHaveCount(0);

  await tile(boys[0]).locator('.board-show').click();   // Stop
  await expect(t.locator('.present-row.on')).toHaveCount(0);
  for (const p of [A, B]) {
    await expect(p.locator('#fttPresentOverlay')).toHaveCount(0, { timeout: 60000 });
    await expect(p.locator('#fttPresentSelf')).toHaveCount(0, { timeout: 30000 });
    await expect(p.locator('#fttPresentAsk')).toHaveCount(0);
  }
  await shot(A, 'after-Stop-boy-A-nothing-to-press');

  // ---- Student Whiteboards: the whiteboard's top bar has no ask button either ----
  await t.getByRole('button', { name: /^Student Whiteboards/ }).click();
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  for (const p of [A, B]) { await expect(p.locator('#myBoard .boards-bar #fttPresentAsk')).toHaveCount(0); await expect(p.locator('#myBoard .boards-bar')).not.toContainText(/I want to show/); }
  await shot(A, 'boy-A-whiteboard-bar-no-I-want-to-show');
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);
  for (const b of await t.locator('.board-show:visible').all()) await expect(b).toHaveText(/📺 Show/);
  await shot(t, 'teacher-Student-Whiteboards-tiles-only-Show');
  await tile(boys[1]).locator('.board-show').click();
  await expect(A.locator('#fttPresentOverlay')).toContainText(new RegExp(boys[1].name + '.* is showing the class', 'i'), { timeout: 60000 });
  await expect(B.locator('#myBoard .boards-bar #fttPresentSelf')).toHaveText(/You are showing the class/, { timeout: 30000 });
  await shot(B, 'boy-B-whiteboard-bar-shows-You-are-showing-the-class');
  await shot(A, 'boy-A-sees-boy-B-whiteboard');
  await t.locator('.present-row.on').locator('button', { hasText: /Stop showing/ }).click();
  for (const p of [A, B]) { await expect(p.locator('#fttPresentOverlay')).toHaveCount(0, { timeout: 60000 }); await expect(p.locator('#fttPresentSelf')).toHaveCount(0, { timeout: 30000 }); }
  await shot(t, 'teacher-after-Stop');
});
