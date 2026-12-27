import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The new Chazara (cycle) page, chazara-cycle/index.html, on a staging preview with fictional accounts and the run's OWN temporary class.
// Owner, 27 Dec 2026: the teacher chooses the perakim and pesukim the class learned; every boy's list fills itself (no "I know
// this"). In a live session, Next saves his place right away (no mic check: review progress is not points) (a reload resumes there); there is nothing to tick
// afterwards. The teacher report shows the list size, each boy's place, minutes, points and his sessions. A class with
// nothing chosen says so. The tool is closed when the class has no grant. Key screens at 1366x768 and 1920x1080.
// Run the workflow with -f students=3: boy 1 is Test Student A3, so the run's class needs three boys (A1, A2, A3).
//   FTT_CHAZARA_CYCLE_PREVIEW = the preview address, FTT_CHAZARA_CYCLE_CLASS = the temporary class (TEST-...).
// Points and the teacher report need the staging studentRewardsAutoAward function with the chazara-live actions; until it has
// them those parts are reported NOT VERIFIED (annotation) instead of failing or passing.
// ci:reset-chazara-today=test_student_alef3,test_student_alef2  (the CI runner clears the test boys' Chazara daily-points counter, so the 2-point check never meets the daily limit)
const SITE = String(process.env.FTT_CHAZARA_CYCLE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_CYCLE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_CYCLE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_CYCLE_SHOTS || path.join('staging-results', 'chazara-cycle-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
// Test Student A1 is left for the owner's own tries (the test clears its boys' cycles).
const boys = ['Test Student A3', 'Test Student A2'].map(name => credentials?.studentAccounts.find(s => s.name === name)).filter(Boolean) as { name: string; passcode: string }[];
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const PAGE = '/chazara-cycle/index.html';
const FUNCTION = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/studentRewardsAutoAward';
const GRANT = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/chazara';
const CHOICE = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c + '/access/chazaraPerakim';

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, mic = false) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: mic ? ['microphone'] : [] });
  contexts.push(ctx);
  const page = await ctx.newPage();
  if (mic) {
    // A fake microphone: a voice-like tone with a short gap every half second (like reading aloud with small pauses).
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

// His own cycle, read and cleared with his own sign-in (the only way the rules allow).
const cycleRef = 'posukPractice/chazara/students/';
const readCycle = (page: Page) => page.evaluate(async base => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  return (await fb.database().ref(base + sid + '/cycle').once('value')).val();
}, cycleRef);
const clearCycle = (page: Page) => page.evaluate(async base => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  await fb.database().ref(base + sid + '/cycle').remove();
}, cycleRef);
const callServer = (page: Page, body: Record<string, unknown>) => page.evaluate(async ({ url, b }) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) as any };
}, { url: FUNCTION, b: body });

// How many Chazara payments (pointRequests chazaralive_<boy>_<today>_...) this boy has today. The owner may read these.
async function chazaraPayments(page: Page) {
  const sid = await page.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3StudentId);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const pre = 'chazaralive_' + sid + '_' + day + '_';
  return owner.evaluate(pre => (window as any).firebase.database().ref('studentRewards/pointRequests').orderByKey().startAt(pre).endAt(pre + '\uf8ff').once('value').then((s: any) => Object.keys(s.val() || {}).length), pre);
}
async function openPage(page: Page) {
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
}
// Every key screen at a laptop and a big screen (owner: test at 1366x768 and 1920x1080).
async function shot2(page: Page, name: string) {
  await shot(page, name + '-1366x768');
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(600);
  await shot(page, name + '-1920x1080');
  await page.setViewportSize({ width: 1366, height: 768 }); await page.waitForTimeout(300);
}
async function openTeacherReport(teacher: Page) {
  await teacher.goto(SITE + '/chazara-cycle/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  const sel = teacher.getByLabel('Choose a class');
  await sel.or(teacher.locator('#classTabs button')).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) {
    await sel.selectOption(CLASS, { timeout: 15000 });
    await teacher.getByRole('button', { name: 'Open this class' }).click();
  }
  await expect(teacher.locator('#classTabs button.on')).toHaveAttribute('data-c', CLASS, { timeout: 45000 });
  await expect(teacher.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 20000 });
}

let boy1: Page, boy2: Page, owner: Page, teacher: Page;
let serverReady = false;

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || boys.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_CHAZARA_CYCLE_PREVIEW, FTT_CHAZARA_CYCLE_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.evaluate(p => (window as any).firebase.database().ref(p).set(true), GRANT(CLASS));
  await owner.evaluate(p => (window as any).firebase.database().ref(p).remove(), CHOICE(CLASS));   // nothing chosen yet
  boy1 = await newPage(browser, true); boy2 = await newPage(browser, true);
  await signInStudent(boy1, boys[0]); await signInStudent(boy2, boys[1]);
  await openPage(boy1); await clearCycle(boy1);
  await openPage(boy2); await clearCycle(boy2);
  // Does the staging server know the new actions yet? (An unknown action is refused with "Unknown action".)
  const probe = await callServer(boy1, { action: 'chazara-live-start', sessionId: 'probe' + Date.now() });
  serverReady = probe.status === 200 && probe.data && probe.data.ok !== false;
  console.log('staging server chazara-live actions:', serverReady ? 'available' : 'NOT available (' + probe.status + ' ' + JSON.stringify(probe.data).slice(0, 120) + ')');
});

test.afterAll(async () => {
  for (const p of [boy1, boy2]) { if (p) await clearCycle(p).catch(() => undefined); }
  if (owner) await owner.evaluate(p => (window as any).firebase.database().ref(p).remove(), CHOICE(CLASS)).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('nothing chosen yet: the boy is told plainly, and cannot start', async () => {
  await boy1.reload(); await expect(boy1.locator('#start')).toBeVisible({ timeout: 45000 });
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle is empty');
  await expect(boy1.locator('#startBtn')).toBeHidden();
  await expect(boy1.locator('#emptyStart')).toContainText('Nothing to review yet. Your teacher will choose the pesukim you learned in class.');
  await expect(boy1.locator('#emptyToPesukim')).toHaveCount(0);
  await shot2(boy1, 'boy1-start-nothing-chosen-yet');
});

test('teacher: Choose pesukim — perek א׳ pesukim 1–5 (typed) and perek ב׳ pasuk 1 (tapped)', async ({ browser }) => {
  teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await openTeacherReport(teacher);
  await expect(teacher.locator('#choiceLabel')).toHaveText('Nothing chosen yet');
  await teacher.locator('#choiceBtn').click();
  await expect(teacher.locator('#choiceDlg')).toBeVisible();
  await expect(teacher.locator('#choiceTitle')).toHaveText('What did the class learn?');
  await teacher.locator('#choiceSefer').selectOption('Bereishis');
  await teacher.locator('#choiceGrid button', { hasText: /^א׳$/ }).click();
  await teacher.locator('#choiceGrid button', { hasText: /^ב׳$/ }).click();
  // Perek א׳: typed range.
  await teacher.locator('#choicePesRows input[data-n="1"]').fill('1-5');
  await teacher.locator('#choicePesRows input[data-n="1"]').press('Tab');
  await expect(teacher.locator('#choicePesRows')).toContainText('5 of 31 pesukim');
  // Perek ב׳: tap the numbers. All 25 start on; tap ב׳..כ״ה off is long, so type 1 then check the grid shows only א׳ on.
  await teacher.locator('#choicePesRows button.tap[data-n="2"]').click();
  await expect(teacher.locator('#choicePesRows .pesgrid[data-n="2"] button.on')).toHaveCount(25);
  await teacher.locator('#choicePesRows input[data-n="2"]').fill('1-2');
  await teacher.locator('#choicePesRows input[data-n="2"]').press('Tab');
  await expect(teacher.locator('#choicePesRows .pesgrid[data-n="2"] button.on')).toHaveCount(2);
  await teacher.locator('#choicePesRows .pesgrid[data-n="2"] button', { hasText: /^ב׳$/ }).click();   // tap pasuk 2 off
  await expect(teacher.locator('#choicePesRows .pesgrid[data-n="2"] button.on')).toHaveCount(1);
  await expect(teacher.locator('#choicePesRows input[data-n="2"]')).toHaveValue('1');
  await shot2(teacher, 'teacher-choose-pesukim-learned');
  await teacher.locator('#choiceSave').click();
  await expect(teacher.locator('#choiceDlg')).toBeHidden();
  await expect(teacher.locator('#choiceLabel')).toHaveText('בראשית א׳ (א׳–ה׳), ב׳ (א׳)');
  const saved = await owner.evaluate(p => (window as any).firebase.database().ref(p).once('value').then((s: any) => s.val()), CHOICE(CLASS));
  expect(saved.perakim).toEqual({ p1: true, p2: true });
  expect(saved.taught).toEqual({ p1: '1-5', p2: '1' });
  await shot2(teacher, 'teacher-pesukim-saved');
});

test('boy 1: his list filled itself (6 pesukim), nothing to tick, starts at the first', async () => {
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 0 of 6', { timeout: 30000 });   // live, no reload
  await expect(boy1.locator('#startAtRef')).toHaveText('פרק א׳ פסוק א׳');
  await expect(boy1.locator('#startBtn')).toBeVisible();
  await shot2(boy1, 'boy1-start-list-filled-itself');
  await boy1.locator('#myPesukimBtn').click();
  await expect(boy1.locator('#perekChips .perek-tab')).toHaveText(['בראשית פרק א׳', 'בראשית פרק ב׳']);
  await expect(boy1.locator('#perekChips .perek-tab.on')).toHaveText('בראשית פרק ב׳');   // the class is on ב׳ now
  await expect(boy1.locator('#pesukimList .prow')).toHaveCount(1, { timeout: 45000 });
  await boy1.locator('#perekChips .perek-tab', { hasText: 'א׳' }).click();
  await expect(boy1.locator('#pesukimList .prow')).toHaveCount(5, { timeout: 45000 });
  await expect(boy1.locator('#pesukimList .prow').first().locator('.hebrew')).toHaveText(/[א-ת][ְ-ּ]/);
  await expect(boy1.locator('#pesukimList .prow.here .pnum b')).toHaveText('א׳');
  await expect(boy1.locator('#pesukimList .know')).toHaveCount(0);
  // Every row is laid out alike: the Hebrew fills most of the row (not squeezed into the narrow tag column).
  const share = await boy1.locator('#pesukimList .prow').evaluateAll(rows => rows.map(r => r.querySelector('.hebrew')!.getBoundingClientRect().width / r.getBoundingClientRect().width));
  expect(Math.min(...share), 'Hebrew width share in every row: ' + share.map(x => x.toFixed(2)).join(' ')).toBeGreaterThan(0.5);
  await expect(boy1.locator('#teacherChoice')).toContainText('בראשית א׳ (א׳–ה׳), ב׳ (א׳)');
  await shot2(boy1, 'boy1-my-pesukim-filled-nothing-to-tick');
  await boy1.locator('#pesukimDone').click();
  // Nothing was written into his record just for being shown.
  expect(await readCycle(boy1)).toBeNull();
});

test('boy 1: live session — reads, presses Next, his place is saved; points by the server; a reload resumes', async () => {
  await boy1.locator('#micTitle').click();
  await expect(boy1.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await boy1.locator('#minuteButtons .chip', { hasText: '2 minutes' }).click();
  await boy1.locator('#startBtn').click();
  await expect(boy1.locator('#live')).toBeVisible();
  if (await boy1.locator('#viewOne').getAttribute('aria-pressed') !== 'true') await boy1.locator('#viewOne').click();
  await expect(boy1.locator('#liveRef')).toContainText('פרק א׳ פסוק א׳');
  await expect(boy1.locator('#listen')).toHaveAttribute('data-heard', '1', { timeout: 30000 });
  await shot2(boy1, 'boy1-live-reading-pasuk-1');
  await boy1.locator('#nextPasuk').click();   // no waiting: moving forward is his review (owner, 27 Dec 2026)
  await expect(boy1.locator('#livePlace')).toHaveText('My cycle · 1 of 6 reviewed this round', { timeout: 20000 });
  await expect.poll(async () => (await readCycle(boy1))?.next, { timeout: 20000 }).toBe('Bereishis_1_2');
  await boy1.locator('#nextPasuk').click();   // no waiting: moving forward is his review (owner, 27 Dec 2026)
  await expect(boy1.locator('#livePlace')).toHaveText('My cycle · 2 of 6 reviewed this round', { timeout: 20000 });
  // Back and forward again: nothing more is saved or counted.
  await boy1.locator('#prevPasuk').click(); await boy1.locator('#nextPasuk').click();
  await expect(boy1.locator('#liveRef')).toContainText('פרק א׳ פסוק ג׳');
  await expect(boy1.locator('#livePlace')).toHaveText('My cycle · 2 of 6 reviewed this round');
  await boy1.locator('#viewMany').click();
  await expect(boy1.locator('#liveMany .mrow.cur .mref')).toContainText('פרק א׳ פסוק ג׳');
  await shot2(boy1, 'boy1-live-many-pesukim-marked-row');
  await boy1.locator('#viewOne').click();
  if (serverReady) {
    // Two minutes of nonstop (fake) speaking pays exactly 6 points through the server: 3 a minute, live since 27 Dec 2026
    // (#1568). This work must not change that.
    await expect(boy1.locator('#after')).toBeVisible({ timeout: 200000 });
    await expect(boy1.locator('#sumPoints')).toHaveText('6 points earned', { timeout: 30000 });
    await expect(boy1.locator('#sumNote')).toHaveText('(3 points per completed minute)');
  } else {
    test.info().annotations.push({ type: 'NOT VERIFIED', description: 'Points: the staging studentRewardsAutoAward function does not have the chazara-live actions.' });
    await boy1.waitForTimeout(5000);
    await boy1.locator('#finishBtn').click();
    await expect(boy1.locator('#after')).toBeVisible();
  }
  await expect(boy1.locator('#sumSoundText')).toHaveText('Sound detected');
  await expect(boy1.locator('#reviewedTitle')).toHaveText('📖 You went through 2 pesukim');
  await expect(boy1.locator('#reviewList .done-chip')).toHaveText(['פרק א׳ פסוק א׳', 'פרק א׳ פסוק ב׳']);
  // He was still on ג׳ when the time ran out: not counted (he did not move on from it), no question; he starts there next time.
  await expect(boy1.locator('#lastPasukRow')).toHaveCount(0);
  await expect(boy1.locator('#afterNext')).toContainText('פרק א׳ פסוק ג׳');
  await shot2(boy1, 'boy1-summary-2-pesukim-saved');
  await boy1.locator('#afterDone').click();
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 2 of 6');
  await expect(boy1.locator('#reviewStats')).toHaveText('📖 Pesukim reviewed: 2 this week · 2 all-time');
  // A reload starts at the next pasuk.
  await openPage(boy1);
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 2 of 6', { timeout: 30000 });
  await expect(boy1.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ג׳');
  const saved = await readCycle(boy1);
  expect(saved.next).toBe('Bereishis_1_3');
  expect(Object.keys(saved.items).sort(), 'only his own pesukim saved, not the whole list').toEqual(['Bereishis_1_1', 'Bereishis_1_2', 'Bereishis_1_3']);
  const sessions = Object.values(saved.sessions || {}) as any[];
  expect(sessions.length).toBe(1);
  expect(sessions[0].keys).toEqual(['Bereishis_1_1', 'Bereishis_1_2']);
  expect(sessions[0].secs).toBeGreaterThan(100);
  await shot2(boy1, 'boy1-reload-resumes-at-pasuk-3');
});

test('boy 2: silent for a whole minute but presses Next once: his review progress counts, and he earns no points', async () => {
  test.skip(!serverReady, 'NOT VERIFIED: the staging server does not have the chazara-live actions');
  await boy2.reload(); await expect(boy2.locator('#startPlace')).toHaveText('My cycle · 0 of 6', { timeout: 45000 });
  await boy2.evaluate(() => { (window as any).__silentBoy = true; });
  const paymentsBefore = await chazaraPayments(boy2);
  await boy2.locator('#micBtn').click();
  await expect(boy2.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await boy2.locator('#minuteButtons .chip', { hasText: /^1 minute/ }).click();
  await boy2.locator('#startBtn').click();
  await expect(boy2.locator('#live')).toBeVisible();
  await boy2.locator('#nextPasuk').click();   // review progress is not points: moving forward counts, with or without sound
  await expect(boy2.locator('#after')).toBeVisible({ timeout: 120000 });
  await expect(boy2.locator('#sumTime')).toHaveText('01:00');
  await expect(boy2.locator('#sumSoundText')).toHaveText('No sound detected');
  await expect(boy2.locator('#sumPoints')).toHaveText('0 points earned');
  await expect(boy2.locator('#reviewedTitle')).toHaveText('📖 You went through 1 pasuk');
  await expect(boy2.locator('#reviewList .done-chip')).toHaveText(['פרק א׳ פסוק א׳']);
  await shot2(boy2, 'boy2-silent-minute-progress-counts-no-points');
  await boy2.locator('#afterDone').click();
  await expect(boy2.locator('#startPlace')).toHaveText('My cycle · 1 of 6');
  // The server paid him nothing for the silent minute: no new payment record (owner-readable pointRequests).
  expect(await chazaraPayments(boy2), 'no new Chazara payment for the silent minute').toBe(paymentsBefore);
});

test('teacher report: list size from what the class learned, each boy\'s place, minutes, points and sessions', async () => {
  await openTeacherReport(teacher);
  if (!serverReady) {
    test.info().annotations.push({ type: 'NOT VERIFIED', description: 'Teacher report: the staging function does not have the chazara-live-class-week action.' });
    return;
  }
  const row1 = teacher.locator('#rows tr.boy', { hasText: boys[0].name });
  await expect(row1).toBeVisible({ timeout: 45000 });
  await expect(row1.locator('td').nth(1)).toHaveText('6');
  await expect(row1).toContainText('2 of 6');
  const row2 = teacher.locator('#rows tr.boy', { hasText: boys[1].name });
  await expect(row2).toContainText('1 of 6');   // the silent boy's Next counted as progress
  await expect(row2.locator('td').nth(5)).toHaveText('⭐ 0');   // and the server gave him no points
  await expect(row1.locator('td').nth(4)).toContainText(/[1-9]/);   // minutes this week (server)
  await expect(row1.locator('td').nth(5)).toContainText(/[1-9]/);   // points this week (server)
  await expect(row1.locator('td').nth(3)).toHaveText('2 · 2');
  // Bird's-eye tiles (owner, 27 Dec 2026): progress and speaking are counted apart. Boy 1 spoke 2 minutes and moved through
  // 2 pesukim (6 points); boy 2 was silent and moved through 1 pasuk (0 points). So 2 boys moved, 3 pesukim, 2 mic-heard
  // minutes from 1 boy, 6 points.
  await expect(teacher.locator('#statMoved')).toContainText('2Boys who moved through pesukim this week');
  await expect(teacher.locator('#statPesukim')).toContainText('3Pesukim moved through with Next this week');
  await expect(teacher.locator('#statHeard')).toContainText('2Mic-heard minutes this week · 1 boy');
  await expect(teacher.locator('#statPoints')).toContainText('⭐ 6');
  // The whole table fits at 1366 wide: no side-scrolling to reach Fri/Sat.
  expect(await teacher.locator('.tableWrap').evaluate(e => e.scrollWidth - e.clientWidth), 'class report table fits without side-scrolling').toBeLessThanOrEqual(1);
  await row1.click();
  const detail = teacher.locator('#rows tr.detail');
  await expect(detail.locator('.chip')).toHaveCount(2);
  // His sessions: date and time, time on the timer, minutes heard, and the pesukim he went through.
  await expect(detail.locator('.sess .s')).toHaveCount(1, { timeout: 20000 });
  await expect(detail.locator('.sess .s')).toContainText('2 pesukim');
  await expect(detail.locator('.sess .s .r')).toHaveText('פרק א׳ פסוק א׳ – פרק א׳ פסוק ב׳');
  await expect(detail.locator('.sess .s')).toContainText('on the timer');
  await shot2(teacher, 'teacher-report-sessions-and-places');

  // The class learns more: the teacher adds all of perek ג׳. Boy 1's list grows (6 + 24 = 30); his place stays.
  await teacher.locator('#choiceBtn').click();
  await teacher.locator('#choiceGrid button', { hasText: /^ג׳$/ }).click();
  await teacher.locator('#choiceSave').click();
  await expect(teacher.locator('#choiceLabel')).toHaveText('בראשית א׳ (א׳–ה׳), ב׳ (א׳), ג׳');
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 2 of 30', { timeout: 30000 });
  await expect(boy1.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ג׳');
  await shot2(boy1, 'boy1-list-grew-place-kept');

  // Clear: nothing chosen. Nothing he did is lost: he sees the pesukim already saved for him, with a plain note.
  teacher.once('dialog', d => d.accept());
  await teacher.locator('#choiceBtn').click();
  await teacher.locator('#choiceAll').click();
  await expect(teacher.locator('#choiceLabel')).toHaveText('Nothing chosen yet');
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 2 of 3', { timeout: 30000 });
  await expect(boy1.locator('#ownListNote')).toBeVisible();
  await expect(boy1.locator('#reviewStats')).toHaveText('📖 Pesukim reviewed: 2 this week · 2 all-time');
  await shot2(boy1, 'boy1-nothing-chosen-keeps-his-pesukim');
});

test('closed by default: without the class grant the page is closed', async () => {
  await owner.evaluate(p => (window as any).firebase.database().ref(p).remove(), GRANT(CLASS));
  try {
    await boy1.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
    await expect(boy1.getByText(/This activity is turned off|Closed right now/).first()).toBeVisible({ timeout: 45000 });
    // The closed cover sits over the whole page: the Start and My pesukim buttons cannot be reached.
    for (const id of ['startBtn', 'myPesukimBtn', 'extraBtn']) {
      const reachable = await boy1.evaluate(i => {
        const el = document.getElementById(i); if (!el) return false;
        const r = el.getBoundingClientRect(); if (!r.width) return false;
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!top && !!top.closest('#start');
      }, id);
      expect(reachable, id + ' must be covered by the closed message').toBe(false);
    }
    await shot(boy1, 'boy1-closed-without-grant');
  } finally {
    await owner.evaluate(p => (window as any).firebase.database().ref(p).set(true), GRANT(CLASS));
  }
  await openPage(boy1);
});

test('signed out: the normal student sign-in comes first, then he is back on Chazara (new and old page)', async ({ browser }) => {
  // Owner, 2026-12-10: a signed-out visitor must not see "Closed right now" / "Please sign in again" before signing in.
  const visitor = await newPage(browser);
  await visitor.goto(SITE + '/chazara-cycle/', { waitUntil: 'domcontentloaded' });
  await expect(visitor).toHaveURL(u => u.pathname === '/index.html', { timeout: 45000 });
  await expect(visitor.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await expect(visitor.getByText(/Closed right now|Please sign in again/)).toHaveCount(0);
  await shot(visitor, 'signed-out-new-chazara-goes-to-sign-in');
  // He signs in on the normal form and comes straight back to the new Chazara, which is open for his class.
  await visitor.locator('#studentNameInput').fill(boys[1].name);
  await visitor.locator('#classPinInput').fill(boys[1].passcode);
  await visitor.locator('#studentSignInBtn').click();
  const pick = visitor.getByRole('button', { name: CLASS_LABEL });
  await pick.or(visitor.locator('#start')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(visitor).toHaveURL(/\/chazara-cycle\/index\.html/, { timeout: 45000 });
  await expect(visitor.locator('#startBtn')).toBeVisible({ timeout: 45000 });
  await expect(visitor.getByText(/Closed right now|Please sign in again/)).toHaveCount(0);
  await shot(visitor, 'signed-out-new-chazara-back-after-sign-in');
  // The old Chazara page shares the gate: signed out it also goes to the sign-in first.
  const visitor2 = await newPage(browser);
  await visitor2.goto(SITE + '/chazara/index.html', { waitUntil: 'domcontentloaded' });
  // Wait for the home page itself ("/chazara/index.html" also ends in /index.html), then check it comes back to the old Chazara.
  await expect(visitor2).toHaveURL(u => u.pathname === '/index.html', { timeout: 45000 });
  expect(await visitor2.evaluate(() => sessionStorage.getItem('b3StudentReturnTo'))).toBe('chazara/index.html');
  await expect(visitor2.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await shot(visitor2, 'signed-out-old-chazara-goes-to-sign-in');
});
