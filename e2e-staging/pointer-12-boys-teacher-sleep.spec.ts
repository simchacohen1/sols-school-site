import { test, expect, chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 12-boy regression test: the TEACHER's laptop goes to sleep and wakes up.
// The teacher runs in a browser of his own (freezing his page must not pause the boys' network, which no real laptop does).
//   1. a short sleep (25 s): the teacher's page wakes, reconnects at once, every boy is back within 15 s
//      (FTT_P12_LIMIT_MS), and the teacher's page did not drop any boy.
//   2. a longer sleep (75 s, longer than the teacher's 60 s "silent boy" sweep): same result. Before the fix the sweep ran
//      first on waking and dropped every boy.
// Setup (own temporary class, deleted afterwards; the boys' passcodes only go to a file outside the repo):
//   node scripts/staging-stability-boys.mjs create --count 12 --name wake12 --out <boys.json>
//   FTT_P12_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_P12_BOYS=<boys.json>
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>
//   node scripts/staging-stability-boys.mjs delete <classId>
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
test.setTimeout(20 * 60 * 1000);

const BACK_WITHIN_MS = Number(process.env.FTT_P12_LIMIT_MS || 15000);
const SHOTS = process.env.FTT_P12_SHOTS || path.join('staging-results', 'pointer-12-teacher-sleep-shots');
const RESULTS = process.env.FTT_P12_RESULTS || path.join('staging-results', 'pointer-12-teacher-sleep-results.json');
fs.mkdirSync(SHOTS, { recursive: true });
const results: Record<string, unknown> = {};
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(results, null, 1));
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }).catch(() => undefined); };
const contexts: BrowserContext[] = [];
let teacherBrowser: Browser | null = null;
test.afterAll(async () => { save(); for (const c of contexts) await c.close().catch(() => undefined); await teacherBrowser?.close().catch(() => undefined); });

async function newPage(browser: Browser, w = 1100, h = 800) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  contexts.push(ctx);
  const page = await ctx.newPage();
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
async function timeBack(page: Page, since: number, limit = 90000) {
  while (Date.now() - since < limit) {
    const s = await connState(page);
    if (admitted(s) && s.lastPongAt > since) return Date.now() - since;
    await page.waitForTimeout(300);
  }
  return -1;
}
const debug = (page: Page) => page.evaluate(() => (window as any).ClassPointerTeacherDebug?.() || null).catch(() => null);
// The teacher's laptop sleeps for ms: nothing in his page runs (no timers, no heartbeat to the connection service, no answers to
// the boys' pings), exactly like a closed lid. A browser's own "freeze" switch does not stop timers in this test browser, so the page's
// main thread is blocked instead. Resolves when he wakes (timestamp).
async function sleepTeacher(ms: number) {
  await teacher.evaluate(ms => { const end = Date.now() + ms; while (Date.now() < end) { /* asleep */ } }, ms);
  return Date.now();
}

let teacher: Page;
const boysPages: Page[] = [];
let boysBrowser: Browser;

test('setup: teacher (own browser) shows a whiteboard, 12 boys join the lesson', async ({ browser }) => {
  boysBrowser = browser;
  teacherBrowser = await chromium.launch();
  teacher = await newPage(teacherBrowser, 1400, 900);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('.cp-source-tile[data-source="openWhiteboard"]').click({ timeout: 60000 });
  await teacher.waitForTimeout(3000);
  await teacher.locator('#cpBoardShare').click({ timeout: 30000 });
  await teacher.waitForTimeout(2000);
  for (let i = 0; i < 12; i += 4) {
    await Promise.all(boysData!.boys.slice(i, i + 4).map(async (b, k) => { const p = await newPage(boysBrowser); await signInBoy(p, b); boysPages[i + k] = p; }));
  }
  const admittedMs = await Promise.all(boysPages.map(p => waitAdmitted(p)));
  results.setup = { admittedMs };
  save();
  await shot(teacher, 'teacher-with-12-boys');
  expect(admittedMs.every(x => x >= 0), 'all 12 boys joined: ' + JSON.stringify(admittedMs)).toBe(true);
});

for (const seconds of [25, 75]) {
  test(`teacher's laptop sleeps ${seconds} s and wakes: reconnects at once, no boy dropped, all 12 back within ${BACK_WITHIN_MS / 1000} s`, async () => {
    const before = await debug(teacher);
    const wokeAt = await sleepTeacher(seconds * 1000);
    // How fast the teacher's own page is back on the connection service.
    let teacherBackMs = -1;
    for (let t0 = Date.now(); Date.now() - t0 < 60000; await teacher.waitForTimeout(250)) {
      const d = await debug(teacher);
      if (d?.peerOpen) { teacherBackMs = Date.now() - wokeAt; break; }
    }
    const times = await Promise.all(boysPages.map(p => timeBack(p, wokeAt)));
    const after = await debug(teacher);
    const roster = await teacher.evaluate(() => (window as any).ClassPointerBridge?.roster?.().length ?? -1).catch(() => -1);
    results['sleep' + seconds] = { teacherBackMs, times, before, after, roster };
    save();
    await shot(teacher, `teacher-after-${seconds}s-sleep`);
    await shot(boysPages[0], `boy1-after-${seconds}s-teacher-sleep`);
    expect(teacherBackMs, 'teacher reconnected to the connection service within 5 s of waking').toBeGreaterThanOrEqual(0);
    expect(teacherBackMs).toBeLessThan(5000);
    expect(after?.teacherWakes, 'the teacher page noticed it had slept').toBeGreaterThan(before?.teacherWakes ?? 0);
    expect(after?.sweepDrops, 'the teacher page dropped no boy for silence during the sleep').toBe(before?.sweepDrops ?? 0);
    const slow = times.map((t, i) => ({ t, i })).filter(x => x.t < 0 || x.t > BACK_WITHIN_MS);
    expect(slow.map(x => `boy ${x.i + 1}: ${x.t} ms`), 'every boy back in time').toEqual([]);
    if (roster >= 0) expect(roster).toBe(12);
  });
}
