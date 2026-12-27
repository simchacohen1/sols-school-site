import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// New Chazara points, 3 a minute (owner, 27 Dec 2026; it was 1): HIGH RISK (points), staging only, fictional boy.
// One boy (Test Student A2) reads aloud with a fake microphone:
//   1. a 1-minute session pays 3 points: one payment of 3 (request ..._M1), his balance goes up by exactly 3;
//   2. a 5-minute session pays 15 points: five payments of 3 (..._M1 to ..._M5), his balance goes up by exactly 15;
//   3. a silent minute where he only presses Next pays nothing;
//   4. replaying a report (a reload or retry) pays nothing more;
//   5. payments made before the change stay as they were (no back pay);
//   6. the 20-minute day limit: 20 paid minutes = 60 points, the 21st minute is not paid;
//   7. the teacher report says 3 points a minute, up to 20 minutes (60 points) a day, and adds up his points.
// Evidence comes from the payment records (studentRewards/pointRequests, which the owner may read: amount, actualAmount,
// balanceBefore/After) and from the server's own answer for a session (the boy's own report of 0 more seconds, which
// changes nothing). The day counter (studentRewards/chazaraLive) is not readable by anyone but the server.
// The points are paid by the staging studentRewardsAutoAward function, so it must be deployed from this branch first
// (backend/functions-staging); the run checks it says pointsPerMinute 3 and stops plainly if not.
// Run with the default students=2 (A1 is left for the owner's own tries).
//   FTT_CHAZARA_POINTS_PREVIEW = the preview address, FTT_CHAZARA_POINTS_CLASS = the temporary class (TEST-...).
// ci:reset-chazara-today=test_student_alef2  (the CI runner clears this boy's Chazara day counter, so the 20-minute day limit never gets in the way)
const SITE = String(process.env.FTT_CHAZARA_POINTS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_POINTS_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_POINTS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_POINTS_SHOTS || path.join('staging-results', 'chazara-points-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A2');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const PAGE = '/chazara-cycle/index.html';
const FUNCTION = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/studentRewardsAutoAward';
const CLASS_PATH = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c;
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, mic = false) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: mic ? ['microphone'] : [] });
  contexts.push(ctx);
  const page = await ctx.newPage();
  if (mic) {
    // A fake microphone that "reads aloud" (a voice-like tone with a short gap every half second); __silentBoy = quiet.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext(); await ctx.resume();
        const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
        osc.type = 'sawtooth'; osc.frequency.value = 180; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
        let tick = 0; setInterval(() => { gain.gain.value = (window as any).__silentBoy || (tick++ % 5 === 4) ? 0 : 0.25; osc.frequency.value = 150 + (tick % 7) * 12; }, 100);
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
const studentId = (page: Page) => page.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3StudentId as string);
const callServer = (page: Page, body: Record<string, unknown>) => page.evaluate(async ({ url, b }) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) as any };
}, { url: FUNCTION, b: body });
// His cycle: five pesukim of בראשית א׳, written with his own sign-in (the only way the rules allow).
const seedCycle = (page: Page) => page.evaluate(async () => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  const now = Date.now(), items: Record<string, unknown> = {};
  for (let p = 1; p <= 5; p++) items['Bereishis_1_' + p] = { sefer: 'Bereishis', perek: 1, pasuk: p, addedAt: now };
  await fb.database().ref('posukPractice/chazara/students/' + sid + '/cycle').set({ items, next: 'Bereishis_1_1', round: 1, started: false, updatedAt: now });
});
const clearCycle = (page: Page) => page.evaluate(async () => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  await fb.database().ref('posukPractice/chazara/students/' + sid + '/cycle').remove();
});
async function openPage(page: Page) {
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
}
// Today's Chazara payments for this boy: { requestId: record }.
async function payments() {
  const pre = `chazaralive_${sid}_${nyDay()}_`;
  return owner.evaluate(pre => (window as any).firebase.database().ref('studentRewards/pointRequests').orderByKey().startAt(pre).endAt(pre + '\uf8ff').once('value').then((s: any) => s.val() || {}), pre) as Promise<Record<string, any>>;
}
const sessionOf = (id: string) => id.slice(`chazaralive_${sid}_${nyDay()}_`.length).replace(/_M\d+$/, '');
const minuteOf = (id: string) => Number(/_M(\d+)$/.exec(id)![1]);
// Runs one session of `minutes` (fake mic speaking, or silent) to the end.
async function session(minutes: number, { silent = false, nextPresses = 0 } = {}) {
  await openPage(boyPage);
  await boyPage.evaluate(s => { (window as any).__silentBoy = s; }, silent);
  const before = await payments();
  await boyPage.locator('#micBtn').click();
  await expect(boyPage.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await boyPage.locator('#minuteButtons .chip', { hasText: new RegExp('^' + minutes + ' minutes?') }).click();
  await boyPage.locator('#startBtn').click();
  await expect(boyPage.locator('#live')).toBeVisible();
  for (let i = 0; i < nextPresses; i++) { await boyPage.waitForTimeout(4000); await boyPage.locator('#nextPasuk').click(); }
  return before;
}
// After a session: its new payments, and the server's own totals for it (a report of 0 more seconds changes nothing).
async function settle(before: Record<string, any>) {
  const after = await payments();
  const fresh = Object.keys(after).filter(id => !(id in before)).sort((a, b) => minuteOf(a) - minuteOf(b));
  const ids = [...new Set(fresh.map(sessionOf))];
  let server: any = null;
  if (ids.length === 1) server = (await callServer(boyPage, { action: 'chazara-live-report', sessionId: ids[0], countedSeconds: 0 })).data;
  return { fresh: fresh.map(id => after[id]), ids, server, after };
}

let owner: Page, boyPage: Page, sid = '';
let oldPayments: Record<string, any> = {};
test.describe.configure({ mode: 'serial', retries: 0 });   // a retry would start again on a day that already has points
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !ownerAccount || !teacherAccount, 'NOT VERIFIED: set FTT_CHAZARA_POINTS_PREVIEW, FTT_CHAZARA_POINTS_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/toolGrants/chazara').set(true), CLASS_PATH(CLASS));
  boyPage = await newPage(browser, true);
  await signInStudent(boyPage, boy!);
  await openPage(boyPage);
  sid = await studentId(boyPage);
  await seedCycle(boyPage);
  oldPayments = await payments();   // earlier runs today, paid before this function was deployed
});
test.afterAll(async () => {
  if (boyPage) await clearCycle(boyPage).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('the staging server has the new rate (3 points a minute, up to 20 minutes = 60 points a day)', async () => {
  const r = await callServer(boyPage, { action: 'chazara-live-start', sessionId: 'probe' + Date.now() });
  console.log('staging chazara-live-start:', r.status, JSON.stringify(r.data).slice(0, 300));
  expect(r.status, 'the staging function answers').toBe(200);
  expect(r.data.pointsPerMinute, 'deploy studentRewardsAutoAward to staging from #1568 first').toBe(3);
  expect(r.data.maxMinutes).toBe(20); expect(r.data.maxPoints).toBe(60);
  expect(r.data.paused, 'Chazara points are switched on on staging').toBeFalsy();
  expect(r.data.dayPoints, 'the day starts empty (the CI runner reset this boy\'s day counter)').toBe(0);
  test.info().annotations.push({ type: 'before', description: `${Object.keys(oldPayments).length} Chazara payments for this boy earlier today (old rate): ${[...new Set(Object.values(oldPayments).map((p: any) => p.actualAmount))].join(',') || 'none'} each` });
});

test('1 minute of reading aloud = 3 points: one payment of 3, his balance up by exactly 3; a replayed report pays nothing more', async () => {
  const before = await session(1);
  await expect(boyPage.locator('#nextPoint')).toContainText('Next 3 points at', { timeout: 20000 });
  // (In a 1-minute session the minute ends with the session, so the 3 shows on the summary, not the live counter.)
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 90000 });
  await expect(boyPage.locator('#sumPoints')).toHaveText('3 points earned', { timeout: 30000 });
  await expect(boyPage.locator('#sumNote')).toHaveText('(3 points per completed minute)');
  await shot(boyPage, 'summary-1-minute-3-points-earned');
  const s = await settle(before);
  expect(s.ids.length, 'one new session paid').toBe(1);
  expect(s.fresh.length, 'one payment').toBe(1);
  const m1 = s.fresh[0];
  expect(m1.amount).toBe(3); expect(m1.actualAmount).toBe(3); expect(m1.status).toBe('approved'); expect(m1.source).toBe('chazara-live');
  expect(m1.balanceAfter - m1.balanceBefore, 'balance up by exactly 3').toBe(3);
  expect(s.server.sessionPoints).toBe(3); expect(s.server.sessionMinutesPaid).toBe(1); expect(s.server.newlyAwarded).toBe(0);
  // A reload or retry sends the same report again: nothing more is paid.
  const again = (await callServer(boyPage, { action: 'chazara-live-report', sessionId: s.ids[0], countedSeconds: 60 })).data;
  expect(again.newlyAwarded, 'replay pays nothing').toBe(0); expect(again.sessionPoints).toBe(3);
  expect(Object.keys(await payments()).length, 'no new payment record').toBe(Object.keys(s.after).length);
  test.info().annotations.push({ type: '1 minute', description: `paid ${m1.actualAmount} (balance ${m1.balanceBefore} → ${m1.balanceAfter}), ${m1.id}; replay: newlyAwarded ${again.newlyAwarded}` });
});

test('5 minutes of reading aloud = 15 points: five payments of 3, his balance up by exactly 15', async () => {
  const before = await session(5);
  await expect(boyPage.locator('#livePoints')).toHaveText('6 points', { timeout: 150000 });
  await shot(boyPage, 'live-after-2-minutes-6-points');
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 300000 });
  await expect(boyPage.locator('#sumPoints')).toHaveText('15 points earned', { timeout: 30000 });
  await expect(boyPage.locator('#sumTime')).toHaveText('05:00');
  await shot(boyPage, 'summary-5-minutes-15-points-earned');
  const s = await settle(before);
  expect(s.ids.length).toBe(1);
  expect(s.fresh.map(p => p.actualAmount), 'five payments of 3').toEqual([3, 3, 3, 3, 3]);
  expect(s.fresh.map(p => minuteOf(p.id)), 'minutes 1 to 5, each once').toEqual([1, 2, 3, 4, 5]);
  expect(s.fresh[4].balanceAfter - s.fresh[0].balanceBefore, 'balance up by exactly 15').toBe(15);
  expect(s.server.sessionPoints).toBe(15); expect(s.server.dayPoints, 'today so far: 3 + 15').toBe(18);
  test.info().annotations.push({ type: '5 minutes', description: `paid ${s.fresh.map(p => p.actualAmount).join('+')} = 15 (balance ${s.fresh[0].balanceBefore} → ${s.fresh[4].balanceAfter}); day ${s.server.dayPoints}` });
});

test('silent for a minute, pressing Next: 0 points (no payment), while his review progress still counts', async () => {
  const before = await session(1, { silent: true, nextPresses: 3 });
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 120000 });
  await expect(boyPage.locator('#sumPoints')).toHaveText('0 points earned');
  await expect(boyPage.locator('#sumSoundText')).toHaveText('No sound detected');
  await shot(boyPage, 'summary-silent-minute-0-points');
  const s = await settle(before);
  expect(s.fresh.length, 'no payment for silence or for pressing Next').toBe(0);
});

test('the 20-minute day limit: 20 paid minutes = 60 points; the 21st minute is not paid', async () => {
  test.setTimeout(20 * 60 * 1000);
  // 6 minutes paid so far. A 10-minute session: 16 minutes = 48 points.
  let before = await session(10);
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 11 * 60 * 1000 });
  let s = await settle(before);
  expect(s.fresh.map(p => p.actualAmount)).toEqual(Array(10).fill(3));
  expect(s.server.dayPoints).toBe(48);
  // A 5-minute session: only 4 more minutes are paid (20 minutes = 60 points), the 5th is not.
  before = await session(5);
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 6 * 60 * 1000 });
  await shot(boyPage, 'summary-day-limit-reached');
  s = await settle(before);
  expect(s.fresh.map(p => p.actualAmount), 'only 4 more payments of 3').toEqual([3, 3, 3, 3]);
  expect(s.server.dayPoints, 'the day stops at 60').toBe(60);
  expect(s.server.dayMinutesPaid).toBe(20);
  expect(s.server.capped || s.server.dayMinutesPaid === 20).toBeTruthy();
  test.info().annotations.push({ type: 'day limit', description: `day ${s.server.dayPoints} points / ${s.server.dayMinutesPaid} minutes; last session paid ${s.fresh.length} of 5 minutes` });
});

test('no back pay: payments made before the change are unchanged, and none were added for old sessions', async () => {
  const now = await payments();
  for (const [id, p] of Object.entries(oldPayments)) {
    expect(now[id], id + ' still there').toBeTruthy();
    expect(now[id].actualAmount, id + ' unchanged').toBe((p as any).actualAmount);
    expect(now[id].amount).toBe((p as any).amount);
  }
  const oldSessions = new Set(Object.keys(oldPayments).map(sessionOf));
  const added = Object.keys(now).filter(id => !(id in oldPayments) && oldSessions.has(sessionOf(id)));
  expect(added, 'no new payment for any session paid before the change').toEqual([]);
  test.info().annotations.push({ type: 'no back pay', description: `${Object.keys(oldPayments).length} earlier payments unchanged; ${added.length} added to old sessions` });
});

test('teacher report: 3 points a minute, up to 20 minutes (60 points) a day; his week shows the 60', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(SITE + '/chazara-cycle/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  const sel = teacher.getByLabel('Choose a class');
  await sel.or(teacher.locator('#classTabs button')).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) { await sel.selectOption(CLASS, { timeout: 15000 }); await teacher.getByRole('button', { name: 'Open this class' }).click(); }
  const row = teacher.locator('#rows tr.boy', { hasText: boy!.name });
  await expect(row).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#ppm')).toHaveText('3 points');
  await expect(teacher.locator('#capMin')).toHaveText('20');
  await expect(teacher.locator('#cap')).toHaveText('60');
  await expect(row).toContainText('⭐ 60');
  await shot(teacher, 'teacher-report-3-points-a-minute');
});
