import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult } from './staging-common';

// Lock bypass found Mon Dec 7 2026: with a class locked, boys still got into Manhunt, other multiplayer games and Shorashim, the
// browser Back button showed an old UNLOCKED page, and a lock took minutes to reach some. This checks, in real browsers:
//   1. Back / Forward onto a page that was open when it was left never shows it usable while the class is locked
//      (Shorashim, Manhunt, a game in the Arcade), and unlocking lets the same page open again.
//   2. A page restored from the back/forward cache (a persisted pageshow) is covered "Checking access…" at once, then locked.
//   3. A lock reaches an open tab within seconds, also when the live stream is dead (only the poll can reach it).
//   4. A tab that was in the background re-checks when it comes back (focus / tab switch).
//   FTT_BACKLOCK_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>
// Fictional accounts only, in the session's OWN temporary class (created and deleted here).
const SITE = String(process.env.FTT_BACKLOCK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BACKLOCK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_BACKLOCK_SHOTS || path.join('staging-results', 'lock-back-forward-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
test.skip(!SITE || !boy || !teacherAccount?.uid, 'NOT VERIFIED: set FTT_BACKLOCK_PREVIEW and the fictional staging credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);

let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.beforeAll(() => { CLASS = helper('create', '--name', 'back-lock', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!); });
test.afterAll(() => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }).catch(() => undefined); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return { page, ctx };
}
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

async function signInBoy(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// "Usable" = the page is showing with NO lock/checking cover over it. This must never be true while the class is locked.
const usable = (page: Page) => page.evaluate(() => {
  const covers = ['b3-gate-overlay', 'b3StudentLockCover'].map(id => document.getElementById(id)).filter(Boolean) as HTMLElement[];
  const covered = covers.some(c => !c.hidden && getComputedStyle(c).display !== 'none' && getComputedStyle(c).visibility !== 'hidden');
  return !covered && getComputedStyle(document.documentElement).visibility !== 'hidden';
}).catch(() => false);
const coverText = (page: Page) => page.evaluate(() => ['b3-gate-overlay', 'b3StudentLockCover'].map(id => document.getElementById(id)?.innerText || '').join(' ')).catch(() => '');

// Look every 50 ms for `ms` and report whether the page was EVER usable (a flash of the unlocked page counts).
async function everUsableFor(page: Page, ms: number) {
  const end = Date.now() + ms; let seen = false;
  while (Date.now() < end) { if (await usable(page)) { seen = true; break; } await page.waitForTimeout(50); }
  return seen;
}

let teacher: Page;
async function setLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}

const PAGES = [
  { name: 'shorashim', path: '/shorashim/index.html', ready: '#appRoot, body' },
  { name: 'manhunt', path: '/multiplayer/playground.html?game=manhunt', ready: '#pgLobby' },
  { name: 'arcade', path: '/multiplayer/index.html', ready: 'body' },
];

test('Back and Forward never show a usable page while the class is locked, for Shorashim, Manhunt and the Arcade', async ({ browser }) => {
  teacher = (await newPage(browser)).page;
  const { page: b } = await newPage(browser);
  await signInBoy(b);
  await signInAdult(teacher, teacherAccount!, SITE);
  await setLock(false);
  for (const p of PAGES) {
    // open, then walk away to the home page
    await b.goto(SITE + p.path, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => usable(b), { timeout: 60000 }).toBe(true);
    await shot(b, `${p.name}-1-open-before-lock`);
    await b.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await setLock(true);
    // Back: the page the boy left OPEN must not be usable for a single moment.
    await b.goBack({ waitUntil: 'commit' });
    const flash = await everUsableFor(b, 4000);
    expect(flash, `${p.name}: Back showed a usable page while the class is locked`).toBe(false);
    await expect.poll(() => coverText(b), { timeout: 30000 }).toMatch(/locked/i);
    await shot(b, `${p.name}-2-after-BACK-still-locked`);
    // Forward and Back again.
    await b.goForward({ waitUntil: 'commit' });
    await b.goBack({ waitUntil: 'commit' });
    expect(await everUsableFor(b, 3000), `${p.name}: Forward then Back showed a usable page`).toBe(false);
    await shot(b, `${p.name}-3-after-forward-and-back-still-locked`);
    // Unlock: the same page opens again by itself, no reload.
    await setLock(false);
    await expect.poll(() => usable(b), { timeout: 60000 }).toBe(true);
    await shot(b, `${p.name}-4-unlocked-opens-again`);
  }
});

test('a page restored from the back/forward cache is covered "Checking access…" at once, then locked (or open again)', async ({ browser }) => {
  const { page: b } = await newPage(browser);
  await signInBoy(b);
  await setLock(false);
  await b.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => usable(b), { timeout: 60000 }).toBe(true);
  // Headless Chrome does not keep a page in its back/forward cache, so the browser's restore is replayed: the page is left
  // exactly as it is (open) and the event the browser fires on a restore is delivered.
  await setLock(true);
  await b.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  expect(await usable(b), 'the stale open page must be covered the instant it is restored').toBe(false);
  expect(await coverText(b)).toMatch(/Checking access|locked/i);
  await shot(b, 'bfcache-1-covered-at-once');
  await expect.poll(() => coverText(b), { timeout: 30000 }).toMatch(/locked/i);
  await shot(b, 'bfcache-2-locked');
  await setLock(false);
  await b.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect.poll(() => usable(b), { timeout: 60000 }).toBe(true);
  await shot(b, 'bfcache-3-unlocked-open');
});

test('a lock reaches an open tab within seconds, even when the live stream is dead (the poll alone)', async ({ browser }) => {
  const { page: b, ctx } = await newPage(browser);
  await signInBoy(b);
  await setLock(false);
  // Kill every live stream (server-sent events); only polling can reach this page now.
  await ctx.route(r => /firebaseio\.com|firebasedatabase\.app/.test(r.hostname), r => (r.request().headers()['accept'] || '').includes('text/event-stream') ? r.abort() : r.continue());
  await b.goto(SITE + '/multiplayer/playground.html?game=manhunt', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => usable(b), { timeout: 60000 }).toBe(true);
  const t0 = Date.now();
  await setLock(true);
  const tLocked = Date.now();
  await expect.poll(() => usable(b), { timeout: 30000, intervals: [250] }).toBe(false);
  const seconds = (Date.now() - tLocked) / 1000;
  console.log('lock reached the open tab ' + seconds.toFixed(1) + ' s after the teacher pressed Lock (stream dead); total ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  expect(seconds, 'lock must reach an open tab within 15 s with no stream').toBeLessThan(15);
  await shot(b, 'poll-only-locked-within-seconds');
  await setLock(false);
});

test('a tab that was in the background re-checks when it comes back (focus)', async ({ browser }) => {
  const { page: b, ctx } = await newPage(browser);
  await signInBoy(b);
  await setLock(false);
  await b.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => usable(b), { timeout: 60000 }).toBe(true);
  // Cut the page off from the database entirely (like a sleeping laptop), lock, then bring the tab back.
  let blocked = true;
  await ctx.route(r => /firebaseio\.com|firebasedatabase\.app/.test(r.hostname), r => (blocked ? r.abort() : r.continue()));
  await setLock(true);
  await b.waitForTimeout(3000);
  blocked = false;
  await b.bringToFront();
  await b.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => usable(b), { timeout: 20000, intervals: [250] }).toBe(false);
  await shot(b, 'focus-1-locked-when-tab-returns');
  await setLock(false);
});
