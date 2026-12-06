import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// STABILITY CHECK (report only): 12 fictional boys in separate browser contexts + one teacher, under real class conditions.
//   Boys 1-8  are in the teacher's Class Pointer lesson (whiteboard open):
//     1,2 drop 6 s | 3,4 drop 30 s (slow network first) | 5 reloads | 6 opens a second tab | 7 laptop sleep (page frozen 25 s) | 8 control
//   Boys 9-12 sit on a tool page behind the class lock: LOCK / OPEN while 10 is offline (30 s), 11 is asleep, 9 and 12 are controls.
// Nothing is asserted as pass/fail on the site's behaviour: every number is written to a results file so the report can say what broke.
// Setup (own temporary class, deleted afterwards):
//   node scripts/staging-stability-boys.mjs create --count 12 --out <boys.json outside the repo>
//   FTT_STAB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAB_BOYS=<boys.json>
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>   (teacher.alef account only)
//   node scripts/staging-stability-boys.mjs delete TEST-STABILITY --count 12
const SITE = String(process.env.FTT_STAB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_STAB_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = String(process.env.FTT_STAB_BOYS || '');
const boysData: { classId: string; className: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;
const CLASS = boysData?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !boysData || boysData.boys.length < 12 || !teacherAccount, 'NOT RUN: needs FTT_STAB_PREVIEW, FTT_STAB_BOYS (12 boys) and the staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(30 * 60 * 1000);

const SHOTS = process.env.FTT_STAB_SHOTS || path.join('staging-results', 'stability-shots');
const RESULTS = process.env.FTT_STAB_RESULTS || path.join('staging-results', 'stability-results.json');
fs.mkdirSync(SHOTS, { recursive: true });
const results: Record<string, unknown> = {};
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(results, null, 1));
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }).catch(() => undefined); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { save(); for (const c of contexts) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, w = 1100, h = 800) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function cdp(page: Page) { return page.context().newCDPSession(page); }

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
// Time from "internet is back" until he is admitted again AND the teacher's page answered him after that moment.
async function timeBack(page: Page, since: number, limitMs = 180000, timeline: string[] = []) {
  let last = '';
  while (Date.now() - since < limitMs) {
    const s = await connState(page);
    const sig = s ? `${s.conn} admitted=${s.admitted} open=${s.open} failures=${s.failures} retryWaiting=${s.retryWaiting} delay=${s.delayMs} pongAge=${s.pongAgeMs == null ? '-' : Math.round(s.pongAgeMs / 1000) + 's'}` : 'no state';
    if (sig !== last) { timeline.push(`+${((Date.now() - since) / 1000).toFixed(1)}s ${sig}`); last = sig; }
    if (admitted(s) && s.lastPongAt > since) return Date.now() - since;
    await page.waitForTimeout(400);
  }
  const banner = await page.evaluate(() => (document.body.innerText.match(/(Can.t reach[^
]*|Still trying[^
]*|Waiting for[^
]*)/) || [''])[0]).catch(() => '');
  timeline.push(`GAVE UP after ${Math.round(limitMs / 1000)}s; banner on boy's screen: "${banner}"`);
  return Date.now() - since > 0 ? -1 : -1;
}
const consoleLogs: Record<string, string[]> = {};
function captureConsole(page: Page, who: string) {
  const t0 = Date.now(); consoleLogs[who] = [];
  page.on('console', m => { const t = m.text(); if (/peer|connect|lesson|reconnect|presence|webrtc|ice|socket|error|fail|unavailable/i.test(t)) consoleLogs[who].push(`+${((Date.now() - t0) / 1000).toFixed(1)}s [${m.type()}] ${t.slice(0, 220)}`); });
  page.on('pageerror', e => consoleLogs[who].push(`+${((Date.now() - t0) / 1000).toFixed(1)}s [pageerror] ${String(e.message).slice(0, 220)}`));
}
async function offline(page: Page, ms: number, slowFirst = false) {
  const c = await cdp(page);
  await c.send('Network.enable');
  if (slowFirst) {
    // Bad school Wi-Fi: 900 ms delay, ~200 kbit/s, for 15 s before the outage.
    await c.send('Network.emulateNetworkConditions', { offline: false, latency: 900, downloadThroughput: 25000, uploadThroughput: 25000 });
    await page.waitForTimeout(15000);
  }
  await page.context().setOffline(true);
  await page.evaluate(() => (window as any).ClassPointerConn?.simulateDrop?.()).catch(() => undefined);
  await page.waitForTimeout(ms);
  await c.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.context().setOffline(false);
  return Date.now();
}
// Laptop sleep: the page is frozen (timers and sockets stop) and the network is gone, then it wakes.
async function sleepLaptop(page: Page, ms: number) {
  const c = await cdp(page);
  await page.context().setOffline(true);
  await c.send('Page.enable');
  await c.send('Page.setWebLifecycleState', { state: 'frozen' }).catch(() => undefined);
  await new Promise(r => setTimeout(r, ms));
  await c.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
  await page.context().setOffline(false);
  return Date.now();
}

let teacher: Page;
let lessonBoys: Page[] = [];
let toolBoys: Page[] = [];

test('setup: teacher opens a whiteboard lesson, 12 boys sign in', async ({ browser }) => {
  teacher = await newPage(browser, 1400, 900);
  captureConsole(teacher, 'teacher');
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('.cp-source-tile[data-source="openWhiteboard"]').click({ timeout: 60000 });
  await teacher.waitForTimeout(3000);
  await teacher.locator('#cpBoardShare').click({ timeout: 30000 });
  await teacher.waitForTimeout(2000);
  const boys = boysData!.boys;
  const signInTimes: number[] = [];
  for (let i = 0; i < 12; i += 4) {
    await Promise.all(boys.slice(i, i + 4).map(async (b, k) => {
      const page = await newPage(browser);
      captureConsole(page, 'boy' + (i + k + 1));
      const t0 = Date.now();
      await signInBoy(page, b);
      signInTimes[i + k] = Date.now() - t0;
      if (i + k < 8) lessonBoys[i + k] = page; else { toolBoys[i + k - 8] = page; await page.goto(SITE + '/daily-checklist/index.html', { waitUntil: 'domcontentloaded' }); }
    }));
  }
  const admittedMs = await Promise.all(lessonBoys.map(p => waitAdmitted(p)));
  results.setup = { signInMs: signInTimes, lessonAdmittedMs: admittedMs, lessonAdmittedCount: admittedMs.filter(x => x >= 0).length };
  save();
  await shot(teacher, 'teacher-with-8-boys-in-lesson');
  await shot(lessonBoys[0], 'boy1-in-lesson');
});

test('whiteboard: teacher draws, boys see it, then again after drops', async () => {
  const stroke = async (k: number) => {
    const box = (await teacher.locator('#stage').boundingBox())!;
    await teacher.locator('#fttAnnotate button[data-tool="pen"]').click().catch(() => undefined);
    await teacher.mouse.move(box.x + box.width * 0.3, box.y + box.height * (0.3 + k * 0.05));
    await teacher.mouse.down();
    for (let i = 1; i <= 10; i++) await teacher.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * (0.3 + k * 0.05) + (i % 3) * 6);
    await teacher.mouse.up();
  };
  const probe = (p: Page) => p.evaluate(() => { const b = (window as any).ClassPointerBridge; return b && b.highlights ? b.highlights().length : -1; }).catch(() => -2);
  await stroke(0);
  await teacher.waitForTimeout(4000);
  results.whiteboardBeforeDrops = { teacherStrokes: await probe(teacher), boyStrokeCounts: await Promise.all(lessonBoys.map(probe)), note: '-1 = boy page has no ClassPointerBridge.highlights (cannot read), -2 = page error' };
  save();
  await shot(lessonBoys[7], 'boy8-sees-teacher-stroke');
});

test('network: drops of 6 s and 30 s, reload, second tab, laptop sleep (Class Pointer lesson)', async () => {
  const out: Record<string, unknown> = {};
  const run = async (label: string, page: Page, fn: () => Promise<number>) => {
    const back = await fn();
    const timeline: string[] = [];
    const took = await timeBack(page, back, 180000, timeline);
    out[label] = { backInLessonMsAfterInternetReturned: took, timeline };
    await shot(page, label.replace(/\W+/g, '-'));
  };
  await Promise.all([
    run('boy1 drop 6s', lessonBoys[0], () => offline(lessonBoys[0], 6000)),
    run('boy2 drop 6s', lessonBoys[1], () => offline(lessonBoys[1], 6000)),
    run('boy3 slow wifi then drop 30s', lessonBoys[2], () => offline(lessonBoys[2], 30000, true)),
    run('boy4 slow wifi then drop 30s', lessonBoys[3], () => offline(lessonBoys[3], 30000, true)),
    run('boy7 laptop sleep 25s', lessonBoys[6], () => sleepLaptop(lessonBoys[6], 25000)),
    (async () => {
      const t = Date.now();
      await lessonBoys[4].reload({ waitUntil: 'domcontentloaded' });
      const took = await waitAdmitted(lessonBoys[4]);
      out['boy5 reload'] = { reloadToAdmittedMs: took, totalMs: Date.now() - t };
    })(),
    (async () => {
      const second = await lessonBoys[5].context().newPage();
      await second.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
      await second.waitForTimeout(25000);
      const a = await connState(lessonBoys[5]);
      const b = await connState(second);
      out['boy6 second tab'] = { firstTabAdmittedAfter: admitted(a), secondTabState: b ? `${b.conn} admitted=${b.admitted}` : 'no lesson state on the second tab (home page)' };
      await shot(lessonBoys[5], 'boy6-first-tab-after-second-opened');
      await second.close();
      await lessonBoys[5].waitForTimeout(8000);
      out['boy6 first tab after second closed'] = { admitted: admitted(await connState(lessonBoys[5])) };
    })(),
  ]);
  const control = await connState(lessonBoys[7]);
  out['boy8 control stayed in lesson'] = { admitted: admitted(control) };
  results.lessonNetwork = out;
  results.consoleLogs = consoleLogs;
  save();
  await shot(teacher, 'teacher-after-all-drops');
  console.log(JSON.stringify(out, null, 1));
});

test('teacher roster after the storm: no boy twice, nobody missing', async () => {
  const text = await teacher.locator('body').innerText();
  const counts = boysData!.boys.slice(0, 8).map(b => ({ name: b.name, times: text.split(b.name).length - 1 }));
  results.teacherRosterMentions = counts;
  save();
  await shot(teacher, 'teacher-roster-after-drops');
});

test('class-wide Wi-Fi blip: all 8 lesson boys lose the internet together for 10 s', async () => {
  const out: Record<string, unknown> = {};
  await Promise.all(lessonBoys.map(async (page, i) => {
    const back = await offline(page, 10000);
    const timeline: string[] = [];
    const took = await timeBack(page, back, 120000, timeline);
    out['boy' + (i + 1)] = { backInLessonMsAfterInternetReturned: took, timeline: took < 0 ? timeline : timeline.slice(-3) };
  }));
  results.wholeClassBlip = out;
  save();
  const times = Object.values(out).map((v: any) => v.backInLessonMsAfterInternetReturned);
  console.log('WHOLE-CLASS BLIP back-in times (ms, -1 = never): ' + JSON.stringify(times));
  await shot(teacher, 'teacher-after-whole-class-blip');
});

test('lock and open reach every tab without reload, including after a drop or sleep', async ({ browser }) => {
  const admin = await teacher.context().newPage();
  await admin.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const lockBtn = admin.locator('[data-cp-big="locked"]'), openBtn = admin.locator('[data-cp-big="open"]');
  await expect(openBtn).toBeVisible({ timeout: 60000 });
  const covered = (p: Page) => p.locator('#b3StudentLockCover').isVisible().catch(() => false);
  const waitFor = async (p: Page, want: boolean, since: number, ms = 120000) => {
    while (Date.now() - since < ms) { if ((await covered(p)) === want) return Date.now() - since; await p.waitForTimeout(500); }
    return -1;
  };
  for (const p of toolBoys) await expect.poll(() => covered(p), { timeout: 60000 }).toBe(false).catch(() => undefined);
  const out: Record<string, unknown> = {};
  for (const [phase, btn, want] of [['LOCK', lockBtn, true], ['OPEN', openBtn, false]] as const) {
    // boy 10 loses his internet and boy 11 sleeps BEFORE the teacher clicks; they come back 20 s after the click.
    const c10 = await cdp(toolBoys[1]);
    await toolBoys[1].context().setOffline(true);
    const c11 = await cdp(toolBoys[2]);
    await c11.send('Page.enable'); await toolBoys[2].context().setOffline(true);
    await c11.send('Page.setWebLifecycleState', { state: 'frozen' }).catch(() => undefined);
    const click = Date.now();
    await btn.click();
    await admin.waitForTimeout(20000);
    await c11.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
    await toolBoys[2].context().setOffline(false);
    await toolBoys[1].context().setOffline(false);
    const back = Date.now();
    const [t9, t12] = await Promise.all([waitFor(toolBoys[0], want, click), waitFor(toolBoys[3], want, click)]);
    const [t10, t11] = await Promise.all([waitFor(toolBoys[1], want, back), waitFor(toolBoys[2], want, back)]);
    out[phase] = { boy9_control_ms_after_click: t9, boy12_control_ms_after_click: t12, boy10_offline_ms_after_return: t10, boy11_asleep_ms_after_wake: t11 };
    await shot(toolBoys[1], `boy10-after-${phase}-return`);
    void c10;
  }
  results.lockOpen = out;
  save();
  console.log(JSON.stringify(out, null, 1));
  await admin.close();
});
