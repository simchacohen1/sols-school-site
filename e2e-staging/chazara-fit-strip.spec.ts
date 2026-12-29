import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Chazara boy page under a bottom strip (29 Dec 2026; staging only, fictional boy Test Student A2, the run's own class).
// Some site lines take a strip along the bottom edge by giving <body> a fixed height that scrolls by itself:
//   - "Your teacher or principal can see your sols.tools screen" while a teacher watches him (live-mirror-student.js, 20px, on main),
//   - "You are showing the class" (student-present.js, 26px, on main),
//   - the planned permanent line of draft #1590 (26px, min-height 0; not on main, its exact CSS is copied below).
// Chazara's fitScreen() used to measure the room with document.body.offsetHeight / window.scrollY, which a fixed-height body breaks:
// its lists then stay at their smallest size on any screen. Checked, at 1366x768 and 1366x600, with no strip and with each strip, and
// again after the strip goes away, on: the live Many pesukim list, the live Hands-free text, the after-session "Where did you
// finish?" grid and the My pesukim list:
//   - the page itself never scrolls and nothing sits under the strip;
//   - a box whose content is longer than the room takes the room left (no needless inner scrolling, no big empty gap);
//   - the timer keeps running and the mic stays on while the strip comes and goes (the strip never touches the session).
// The strips are put on exactly as those files do it (their CSS is read from the files the preview serves), without a teacher
// watching, so this runs with one boy. The numbers of every case go into the report as annotations (before/after evidence).
// ci:reset-chazara-today=test_student_alef2
const SITE = String(process.env.FTT_CHAZARA_FITSTRIP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_FITSTRIP_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_FITSTRIP_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_FITSTRIP_SHOTS || path.join('staging-results', 'chazara-fitstrip-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A2');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const PAGE = '/chazara-cycle/index.html';
const CLASS_PATH = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c;
const SIZES = [{ width: 1366, height: 768 }, { width: 1366, height: 600 }];
// Draft #1590 (claude/student-screens-steady-notice at 0b240e58a), class-pointer-prototype/activity-share.js, NOTICE_H = 26.
const NOTICE_1590 = '@media screen{html{overflow:hidden!important;height:100%!important}body{height:calc(100% - 26px)!important;min-height:0!important;max-height:calc(100% - 26px)!important;overflow:auto!important;box-sizing:border-box!important}}';

type Strip = { name: string; h: number; css: string };
let STRIPS: Strip[] = [];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, mic = false) {
  const ctx = await browser.newContext({ viewport: SIZES[0], permissions: mic ? ['microphone'] : [] });
  contexts.push(ctx);
  const page = await ctx.newPage();
  if (mic) {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext(); await ctx.resume();
        const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
        osc.type = 'sawtooth'; osc.frequency.value = 180; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
        let tick = 0; setInterval(() => { gain.gain.value = (tick++ % 5 === 4) ? 0 : 0.25; osc.frequency.value = 150 + (tick % 7) * 12; }, 100);
        return dest.stream;
      };
    });
  }
  return page;
}
async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
// All 31 pesukim of בראשית א׳, so every list is longer than the screen.
const seedCycle = (page: Page) => page.evaluate(async () => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  const now = Date.now(), items: Record<string, unknown> = {};
  for (let p = 1; p <= 31; p++) items['Bereishis_1_' + p] = { sefer: 'Bereishis', perek: 1, pasuk: p, addedAt: now };
  await fb.database().ref('posukPractice/chazara/students/' + sid + '/cycle').set({ items, next: 'Bereishis_1_1', round: 1, started: false, updatedAt: now });
});

// Put a strip on (or take it off) the way those files do: one <style> and a fixed line at the bottom, child of <html>. No resize event.
const setStrip = (page: Page, s: Strip | null) => page.evaluate(s => {
  document.getElementById('testStripCss')?.remove(); document.getElementById('testStripLine')?.remove();
  if (!s) return;
  const st = document.createElement('style'); st.id = 'testStripCss'; st.textContent = s.css; document.head.appendChild(st);
  const line = document.createElement('div'); line.id = 'testStripLine'; line.dataset.h = String(s.h); line.textContent = 'Test strip: ' + s.name;
  line.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${s.h}px;background:#1e293b;color:#fff;font:12px/${s.h}px sans-serif;text-align:center;z-index:2147483000;pointer-events:none`;
  document.documentElement.appendChild(line);
}, s);

// What the boy sees: the box sizes, the empty room under the screen's last thing, page scrolling and anything under the strip.
const measure = (page: Page, sel: string) => page.evaluate(sel => {
  const b = document.body, line = document.getElementById('testStripLine');
  const strip = line ? Number(line.dataset.h) : 0;
  const bodyScrolls = getComputedStyle(document.documentElement).overflowY === 'hidden' && /(auto|scroll)/.test(getComputedStyle(b).overflowY);
  const scroller = bodyScrolls ? b : document.scrollingElement!;
  const usable = window.innerHeight - strip;
  const screen = document.querySelector('main.screen:not([hidden])')!;
  let low = 0;
  // The screen's own cards (things inside a box that scrolls are clipped by it and do not count).
  Array.from(screen.children).forEach(e => {
    const r = (e as HTMLElement).getBoundingClientRect();
    if ((e as HTMLElement).offsetParent !== null && r.height > 0) low = Math.max(low, r.bottom);
  });
  const box = document.querySelector(sel) as HTMLElement;
  return {
    strip, bodyScrolls, bodyH: Math.round(b.getBoundingClientRect().height), bodyBottom: Math.round(b.getBoundingClientRect().bottom), usable,
    pageScroll: Math.max(0, scroller.scrollHeight - scroller.clientHeight),
    boxH: box.clientHeight, boxContent: box.scrollHeight,
    under: Math.max(0, Math.round(low - usable)), free: Math.round(usable - low),
  };
}, sel);

// One case, judged against the same screen with no strip ('base'): the strip may only take its own height. With it the page must
// not scroll more than without it, nothing may sit under it (the body ends above it), and a box longer than the room keeps
// filling the room. A screen that does not fit this window even without a strip is only recorded (an older limit, not the strip).
type M = Awaited<ReturnType<typeof measure>>;
async function check(page: Page, what: string, sel: string, s: Strip | null, base: M | null, mustFill = false) {
  await page.waitForTimeout(900);
  const m = await measure(page, sel);
  const size = page.viewportSize()!;
  const label = `${what} @${size.width}x${size.height} strip=${s ? s.name : 'none'}`;
  const fitsWithout = (base || m).pageScroll <= 2;
  test.info().annotations.push({ type: 'fit', description: `${label}: box ${m.boxH}px (content ${m.boxContent}px), empty room below ${m.free}px, page scroll ${m.pageScroll}px, under strip ${m.under}px, body ${m.bodyH}px ending at ${m.bodyBottom}px of ${size.height}${m.bodyScrolls ? ' (body scrolls)' : ''}${fitsWithout ? '' : ' [does not fit this window even without a strip: recorded only]'}` });
  if (s) expect.soft(m.bodyBottom, label + ': the page ends above the strip (nothing hidden under it)').toBeLessThanOrEqual(m.usable + 1);
  if (!fitsWithout) return m;
  expect.soft(m.pageScroll, label + ': the page itself does not scroll').toBeLessThanOrEqual(2);
  expect.soft(m.under, label + ': nothing sits under the strip').toBeLessThanOrEqual(1);
  if (mustFill || m.boxContent > m.boxH + 2) expect.soft(m.free, label + ': the box takes the room left (no big empty gap below it)').toBeLessThanOrEqual(48);
  return m;
}
// Every size, no strip, each strip, then the strip taken away again (the box must grow back to the no-strip size).
async function allCases(page: Page, what: string, sel: string, shotName: string, mustFill = false) {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await setStrip(page, null);
    const base = await check(page, what, sel, null, null, mustFill);
    for (const s of STRIPS) {
      await setStrip(page, s);
      await check(page, what, sel, s, base, mustFill);
      if (s.name === 'notice-1590') await shot(page, `${shotName}-${size.width}x${size.height}-with-26px-notice`);
    }
    await setStrip(page, null);
    const back = await check(page, what + ' (strip gone again)', sel, null, base, mustFill);
    expect.soft(Math.abs(back.boxH - base.boxH), `${what} @${size.width}x${size.height}: back to its no-strip size after the strip goes`).toBeLessThanOrEqual(2);
  }
  await page.setViewportSize(SIZES[0]);
}
const timerSecs = async (page: Page) => { const [m, s] = String(await page.locator('#timer').textContent()).split(':').map(Number); return m * 60 + s; };

let owner: Page, boyPage: Page;
test.describe.configure({ retries: 0 });   // not serial: each test sets itself up, so a failure in one does not hide the others' numbers
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !ownerAccount, 'NOT VERIFIED: set FTT_CHAZARA_FITSTRIP_PREVIEW, FTT_CHAZARA_FITSTRIP_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/toolGrants/chazara').set(true), CLASS_PATH(CLASS));
  boyPage = await newPage(browser, true);
  await signInStudent(boyPage, boy!);
  await boyPage.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(boyPage.locator('#start')).toBeVisible({ timeout: 45000 });
  await seedCycle(boyPage);
  // The strips exactly as the served files write them.
  const src = async (f: string) => (await boyPage.request.get(SITE + '/class-pointer-prototype/' + f)).text();
  const mirror = (await src('live-mirror-student.js')).match(/reserve\.textContent='([^']+)'/);
  const present = await src('student-present.js');
  const presentCss = present.match(/reserve\.textContent='([^']+)'\+RESERVE_H\+'([^']+)'/);
  const presentH = Number((present.match(/RESERVE_H=(\d+)/) || [])[1]);
  expect(mirror && presentCss && presentH, 'the strip CSS is found in the served files').toBeTruthy();
  STRIPS = [
    { name: 'watched-20px', h: 20, css: mirror![1] },
    { name: 'showing-class-26px', h: presentH, css: presentCss![1] + presentH + presentCss![2] },
    { name: 'notice-1590', h: 26, css: NOTICE_1590 },
  ];
});
test.afterAll(async () => {
  if (boyPage) await boyPage.evaluate(async () => {
    const fb = (window as any).firebase; const id = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
    await fb.database().ref('posukPractice/chazara/students/' + id + '/cycle').remove();
  }).catch(() => {});
  for (const c of contexts) await c.close().catch(() => {});
});

async function startFresh(page: Page) {
  await setStrip(page, null).catch(() => {});
  await page.setViewportSize(SIZES[0]);
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
  await page.locator('#micBtn').click();
  await expect(page.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await page.locator('#minuteButtons .chip', { hasText: /^5 minutes/ }).click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#live')).toBeVisible();
}

test('live session: Many pesukim list and Hands-free text fill the room under every strip; timer and mic go on', async () => {
  await startFresh(boyPage);
  const t0 = await timerSecs(boyPage);
  await boyPage.locator('#viewMany').click();
  await expect(boyPage.locator('#liveMany')).toBeVisible();
  await allCases(boyPage, 'live Many pesukim', '#liveMany', 'live-many');
  await boyPage.locator('#viewRead').click();
  await expect(boyPage.locator('#liveRead')).toBeVisible();
  await allCases(boyPage, 'live Hands-free text', '#liveRead', 'live-hands-free');
  // The session was never touched by the strips: still running, timer went on, the mic still hears him.
  await setStrip(boyPage, STRIPS[2]);
  const t1 = await timerSecs(boyPage);
  expect(t1 - t0, 'the timer kept running while strips came and went').toBeGreaterThan(10);
  await boyPage.waitForTimeout(3000);
  expect(await timerSecs(boyPage), 'the timer still runs with the strip on').toBeGreaterThan(t1);
  await expect(boyPage.locator('#pauseBtn')).toHaveText('⏸ Pause');
  await expect(boyPage.locator('#listen')).toHaveAttribute('data-heard', /^[1-9]/, { timeout: 10000 });
  await setStrip(boyPage, null);
  // End the session cleanly (nothing saved as his finish place).
  await boyPage.locator('#finishBtn').click();
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 30000 });
  await boyPage.locator('#finishSkip').click();
  await boyPage.locator('#finishDone').click();
  await expect(boyPage.locator('#start')).toBeVisible();
});

test('after the session: the "Where did you finish?" grid fills the room under every strip', async () => {
  await startFresh(boyPage);
  await boyPage.locator('#viewRead').click();
  await expect(boyPage.locator('#liveRead')).toBeVisible();
  await boyPage.waitForTimeout(3000);
  await boyPage.locator('#finishBtn').click();
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 30000 });
  await expect(boyPage.locator('#finishGrid')).toBeVisible();
  await allCases(boyPage, 'after: Where did you finish grid', '#finishGrid', 'finish-grid');
  await boyPage.locator('#finishSkip').click();
  await boyPage.locator('#finishDone').click();
  await expect(boyPage.locator('#start')).toBeVisible();
});

test('My pesukim: the list fills the room under every strip', async () => {
  await setStrip(boyPage, null).catch(() => {});
  await boyPage.setViewportSize(SIZES[0]);
  await boyPage.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(boyPage.locator('#start')).toBeVisible({ timeout: 45000 });
  await boyPage.locator('#myPesukimBtn').click();
  await expect(boyPage.locator('#pesukimList')).toBeVisible();
  await boyPage.waitForTimeout(2000);
  // The tall card always takes the whole room (its list scrolls inside it), with or without pesukim in it.
  await allCases(boyPage, 'My pesukim card', '#pesukim .card.tall', 'my-pesukim', true);
});
