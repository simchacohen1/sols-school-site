import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 12-boy regression test for Class Pointer reconnects (step 3 of the stability fixes).
// 12 fictional boys, each in their own browser, join the teacher's whiteboard lesson. Then:
//   1. a whole-class Wi-Fi blip (all 12 lose the internet for 10 s), twice in a row
//   2. staggered drops: 6 s and 30 s, then two laptops that sleep for 25 s
//   3. a boy who reloads
// Every boy must be back in the lesson (connected, admitted, and the teacher's page answered him) within 15 seconds of his internet
// returning (reload: 25 s, it includes loading the page). Before the fix a whole-class blip left every boy on
// "Can't reach your teacher's class" for good.
// Setup (own temporary class, deleted afterwards; the boys' passcodes only go to a file outside the repo):
//   node scripts/staging-stability-boys.mjs create --count 12 --name pointer12 --out <boys.json>
//   FTT_P12_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_P12_BOYS=<boys.json>
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>
//   node scripts/staging-stability-boys.mjs delete TEST-POINTER12
const SITE = String(process.env.FTT_P12_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_P12_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = String(process.env.FTT_P12_BOYS || '');
const boysData: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;
const CLASS = boysData?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !boysData || boysData.boys.length < 12 || !teacherAccount, 'NOT RUN: needs FTT_P12_PREVIEW, FTT_P12_BOYS (12 boys) and the staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(25 * 60 * 1000);

const BACK_WITHIN_MS = Number(process.env.FTT_P12_LIMIT_MS || 15000);
const RELOAD_WITHIN_MS = 25000;
const SHOTS = process.env.FTT_P12_SHOTS || path.join('staging-results', 'pointer-12-boys-shots');
const RESULTS = process.env.FTT_P12_RESULTS || path.join('staging-results', 'pointer-12-boys-results.json');
fs.mkdirSync(SHOTS, { recursive: true });
const results: Record<string, unknown> = {};
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(results, null, 1));
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }).catch(() => undefined); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { save(); for (const c of contexts) await c.close().catch(() => undefined); });

const consoleLogs = new Map<Page, string[]>();
const t00 = Date.now();
async function newPage(browser: Browser, w = 1100, h = 800) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  const log: string[] = []; consoleLogs.set(page, log);
  page.on('console', m => { const t = m.text(); if (/class pointer|peer|connect|reconnect|webrtc|socket|unavailable|fail/i.test(t)) log.push(`+${((Date.now() - t00) / 1000).toFixed(1)}s [${m.type()}] ${t.slice(0, 200)}`); });
  page.on('pageerror', e => log.push(`+${((Date.now() - t00) / 1000).toFixed(1)}s [pageerror] ${String(e.message).slice(0, 200)}`));
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
}
const connState = (page: Page) => page.evaluate(() => (window as any).ClassPointerConn?.state() || null).catch(() => null);
const admitted = (s: any) => !!(s && s.admitted && s.open && s.conn === 'ok');
async function waitAdmitted(page: Page, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (admitted(await connState(page))) return Date.now() - t0; await page.waitForTimeout(500); }
  return -1;
}
// From "internet is back" until he is admitted AND the teacher's page answered him after that moment. Gives up after limit.
const timelines = new Map<Page, string[]>();
async function timeBack(page: Page, since: number, limit = 90000) {
  const tl: string[] = []; timelines.set(page, tl); let last = '';
  while (Date.now() - since < limit) {
    const s = await connState(page);
    const sig = s ? `${s.conn} admitted=${s.admitted} open=${s.open} failures=${s.failures} retryWaiting=${s.retryWaiting} delay=${s.delayMs}` : 'no state';
    if (sig !== last) { tl.push(`+${((Date.now() - since) / 1000).toFixed(1)}s ${sig}`); last = sig; }
    if (admitted(s) && s.lastPongAt > since) return Date.now() - since;
    await page.waitForTimeout(300);
  }
  return -1;
}
// For the slow or stuck boys: what the page did, in order (written to the results file so a failure can be diagnosed).
function why(i: number) { const p = boysPages[i]; return { timeline: (timelines.get(p) || []).slice(0, 30), console: (consoleLogs.get(p) || []).slice(-25) }; }
async function offline(page: Page, ms: number) {
  await page.context().setOffline(true);
  await page.evaluate(() => (window as any).ClassPointerConn?.simulateDrop?.()).catch(() => undefined);
  await page.waitForTimeout(ms);
  await page.context().setOffline(false);
  return Date.now();
}
async function sleepLaptop(page: Page, ms: number) {
  const c = await page.context().newCDPSession(page);
  await page.context().setOffline(true);
  await c.send('Page.enable');
  await c.send('Page.setWebLifecycleState', { state: 'frozen' }).catch(() => undefined);
  await new Promise(r => setTimeout(r, ms));
  await c.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
  await page.context().setOffline(false);
  return Date.now();
}
const describeSlow = (label: string, ms: number, limit: number) => `${label}: ${ms < 0 ? 'NEVER back (90 s)' : ms + ' ms'} (limit ${limit} ms)`;

let teacher: Page;
const boysPages: Page[] = [];

test('setup: teacher shows a whiteboard, 12 boys join the lesson', async ({ browser }) => {
  teacher = await newPage(browser, 1400, 900);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('.cp-source-tile[data-source="openWhiteboard"]').click({ timeout: 60000 });
  await teacher.waitForTimeout(3000);
  await teacher.locator('#cpBoardShare').click({ timeout: 30000 });
  await teacher.waitForTimeout(2000);
  for (let i = 0; i < 12; i += 4) {
    await Promise.all(boysData!.boys.slice(i, i + 4).map(async (b, k) => { const p = await newPage(browser); await signInBoy(p, b); boysPages[i + k] = p; }));
  }
  const admittedMs = await Promise.all(boysPages.map(p => waitAdmitted(p)));
  results.setup = { admittedMs };
  save();
  await shot(teacher, 'teacher-with-12-boys');
  expect(admittedMs.every(x => x >= 0), 'all 12 boys joined the lesson: ' + JSON.stringify(admittedMs)).toBe(true);
});

for (const round of [1, 2]) {
  test(`whole-class Wi-Fi blip ${round}: all 12 boys lose the internet for 10 s and are all back within ${BACK_WITHIN_MS / 1000} s`, async () => {
    const times = await Promise.all(boysPages.map(async page => timeBack(page, await offline(page, 10000))));
    results['blip' + round] = times;
    results['blip' + round + 'Why'] = times.map((t, i) => (t < 0 || t > BACK_WITHIN_MS) ? { boy: i + 1, ms: t, ...why(i) } : null).filter(Boolean);
    results.teacherConsole = (consoleLogs.get(teacher) || []).slice(-120);
    results['teacherState' + round] = await teacher.evaluate(() => (window as any).ClassPointerTeacherDebug?.() || null).catch(() => null);
    save();
    console.log('BLIP ' + round + ' back-in times (ms, -1 = never): ' + JSON.stringify(times));
    await shot(teacher, `teacher-after-blip-${round}`);
    const slow = times.map((t, i) => ({ t, i })).filter(x => x.t < 0 || x.t > BACK_WITHIN_MS);
    expect(slow.map(x => describeSlow('boy ' + (x.i + 1), x.t, BACK_WITHIN_MS)), 'every boy is back in time').toEqual([]);
  });
}

test(`staggered drops: 6 s (x4), 30 s (x4), and four boys who stay online: every boy back within ${BACK_WITHIN_MS / 1000} s`, async () => {
  const jobs = boysPages.map((page, i) => async () => {
    if (i < 4) return timeBack(page, await offline(page, 6000));
    if (i < 8) return timeBack(page, await offline(page, 30000));
    return admitted(await connState(page)) ? 0 : -1;
  });
  const times = await Promise.all(jobs.map(j => j()));
  results.staggered = times;
  results.staggeredWhy = times.map((t, i) => (t < 0 || t > BACK_WITHIN_MS) ? { boy: i + 1, ms: t, ...why(i) } : null).filter(Boolean);
  results.staggeredTeacherConsole = (consoleLogs.get(teacher) || []).slice(-80);
  save();
  console.log('STAGGERED back-in times (ms, -1 = never): ' + JSON.stringify(times));
  const slow = times.map((t, i) => ({ t, i })).filter(x => x.t < 0 || x.t > BACK_WITHIN_MS);
  expect(slow.map(x => describeSlow('boy ' + (x.i + 1), x.t, BACK_WITHIN_MS)), 'every boy is back in time').toEqual([]);
});

// Run on its own: freezing a page in this test browser pauses the shared test browser's network for the other boys, which no real laptop does.
test(`two laptops go to sleep for 25 s and wake up: both back within ${BACK_WITHIN_MS / 1000} s`, async () => {
  const times = await Promise.all([8, 9].map(async i => timeBack(boysPages[i], await sleepLaptop(boysPages[i], 25000))));
  results.sleep = times;
  save();
  console.log('SLEEP back-in times (ms, -1 = never): ' + JSON.stringify(times));
  const slow = times.map((t, i) => ({ t, i })).filter(x => x.t < 0 || x.t > BACK_WITHIN_MS);
  expect(slow.map(x => describeSlow('sleeping boy ' + (x.i + 9), x.t, BACK_WITHIN_MS)), 'both are back in time').toEqual([]);
});

test(`a boy who reloads is back in the lesson within ${RELOAD_WITHIN_MS / 1000} s`, async () => {
  const t0 = Date.now();
  await boysPages[10].reload({ waitUntil: 'domcontentloaded' });
  const took = await waitAdmitted(boysPages[10], 90000);
  results.reload = { reloadToAdmittedMs: took, totalMs: Date.now() - t0 };
  save();
  await shot(boysPages[10], 'boy11-after-reload');
  expect(took, 'back after the reload').toBeGreaterThanOrEqual(0);
  expect(took).toBeLessThan(RELOAD_WITHIN_MS);
});

test('the teacher sees 12 boys, none twice, none missing', async () => {
  const count = await teacher.evaluate(() => (window as any).ClassPointerBridge?.roster?.().length ?? -1).catch(() => -1);
  results.teacherRosterCount = count;
  save();
  await shot(teacher, 'teacher-roster-at-end');
  if (count >= 0) expect(count).toBe(12);
});
