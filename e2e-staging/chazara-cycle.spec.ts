import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The new Chazara (cycle) page, chazara-cycle/index.html, on a staging preview with fictional accounts and the run's OWN temporary class.
// Two boys each build their own cycle in My pesukim (any order, kept in Torah order), run a short live session with a fake
// microphone, then "Which pesukim did you review?" (first and last pasuk, prefilled): saving from his place moves the place;
// at the end of the cycle it starts again. The teacher report lists each boy. The tool is closed when the class has no grant.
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

async function openPage(page: Page) {
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
}
async function addPesukim(page: Page, pesukim: number[]) {
  await page.locator('#myPesukimBtn').click();
  await expect(page.locator('#pesukim')).toBeVisible();
  await page.locator('#seferPick').selectOption('Bereishis');
  await page.locator('#perekPick').selectOption('1');
  await expect(page.locator('#pesukimList .prow').nth(30)).toBeVisible({ timeout: 45000 });
  // Full Hebrew with nekudos (the first pasuk starts with בְּרֵאשִׁית).
  await expect(page.locator('#pesukimList .prow').first().locator('.hebrew')).toHaveText(/[א-ת][ְ-ּ]/);
  for (const p of pesukim) await page.locator('#pesukimList .prow').nth(p - 1).locator('.know').click();
}

let boy1: Page, boy2: Page, owner: Page;
let serverReady = false;

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || boys.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_CHAZARA_CYCLE_PREVIEW, FTT_CHAZARA_CYCLE_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.evaluate(p => (window as any).firebase.database().ref(p).set(true), GRANT(CLASS));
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
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('boy 1: My pesukim in any order, kept in Torah order, place starts at the first pasuk (0 of 3 reviewed)', async () => {
  await boy1.reload(); await expect(boy1.locator('#start')).toBeVisible({ timeout: 45000 });
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle is empty');
  // An empty cycle cannot start: no Start button, "Add pesukim to your cycle first" and a way to My pesukim.
  await expect(boy1.locator('#startBtn')).toBeHidden();
  await expect(boy1.locator('#emptyStart')).toContainText('Add pesukim to your cycle first');
  await expect(boy1.locator('#emptyToPesukim')).toBeVisible();
  await shot(boy1, 'boy1-start-empty-cycle');
  await addPesukim(boy1, [3, 1, 2]);
  await expect(boy1.locator('#cycleCount')).toHaveText('📘 3 pesukim in my cycle');
  // Hebrew pickers, and the pasuk numbers in Hebrew letters on the right of each pasuk.
  await expect(boy1.locator('#seferPick option:checked')).toHaveText('בראשית');
  await expect(boy1.locator('#perekPick option:checked')).toHaveText('א׳');
  await expect(boy1.locator('#pesukimList .prow').nth(2).locator('.pnum b')).toHaveText('ג׳');
  await shot(boy1, 'boy1-my-pesukim-added-3');
  await boy1.locator('#pesukimDone').click();
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 0 of 3');
  await expect(boy1.locator('#startAtRef')).toHaveText('פרק א׳ פסוק א׳');
  await expect(boy1.locator('#startBtn')).toBeVisible();
  const saved = await readCycle(boy1);
  expect(Object.keys(saved.items).sort()).toEqual(['Bereishis_1_1', 'Bereishis_1_2', 'Bereishis_1_3']);
  // Saved in his database place, and it survives a reload.
  await boy1.reload(); await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 0 of 3', { timeout: 45000 });
});

test('boy 1: mic check, live session with the next pasuk large, points by the server', async () => {
  await expect(boy1.locator('#startBtn')).toBeDisabled();
  await boy1.locator('#micTitle').click();   // anywhere on the big mic bar
  await expect(boy1.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await boy1.locator('#minuteButtons .chip', { hasText: '2 minutes' }).click();
  await shot(boy1, 'boy1-start-mic-on-2-minutes');
  await boy1.locator('#startBtn').click();
  await expect(boy1.locator('#live')).toBeVisible();
  await expect(boy1.locator('#liveRef')).toContainText('פרק א׳ פסוק א׳');
  await expect(boy1.locator('#listen')).toHaveAttribute('data-heard', '1', { timeout: 30000 });
  await shot(boy1, 'boy1-live-sound-detected');
  if (serverReady) {
    // Two minutes of nonstop (fake) speaking must pay exactly 2 points, through the server (the page never writes points).
    await expect(boy1.locator('#after')).toBeVisible({ timeout: 200000 });
    await expect(boy1.locator('#sumPoints')).toHaveText(/^2 points earned$/, { timeout: 30000 });
    await shot(boy1, 'boy1-after-session-points-from-server');
  } else {
    test.info().annotations.push({ type: 'NOT VERIFIED', description: 'Points: the staging studentRewardsAutoAward function does not have the chazara-live actions yet (needs the staging function deploy).' });
    await boy1.waitForTimeout(5000);
    await boy1.locator('#finishBtn').click();
    await expect(boy1.locator('#after')).toBeVisible();
  }
  await expect(boy1.locator('#sumSoundText')).toHaveText('Sound detected');
});

test('boy 1: first and last pasuk are prefilled; saving his one pasuk moves his place', async () => {
  await expect(boy1.locator('#reviewList .pbox')).toHaveCount(3);
  await expect(boy1.locator('#reviewList .pbox').first().locator('.pbox-num')).toHaveText('א׳');
  await expect(boy1.locator('#rangeFirstRef')).toHaveText('פרק א׳ פסוק א׳');
  await expect(boy1.locator('#rangeLastRef')).toHaveText('פרק א׳ פסוק א׳');
  await expect(boy1.locator('#saveReviewed')).toHaveText('Save 1 pasuk ›');
  expect(await boy1.evaluate(() => document.querySelector('.save-row + .muted')!.getBoundingClientRect().top - document.getElementById('saveReviewed')!.getBoundingClientRect().bottom), 'gap under Save').toBeGreaterThanOrEqual(6);
  await shot(boy1, 'boy1-which-pesukim-first-and-last-prefilled');
  await boy1.locator('#saveReviewed').click();
  await expect(boy1.locator('#start')).toBeVisible();
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 1 of 3');
  await expect(boy1.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ב׳');
  await expect(boy1.locator('#notice')).toContainText('moved forward 1 pasuk');
  // One pasuk counted once: his totals at the top of the page.
  await expect(boy1.locator('#reviewStats')).toHaveText('📖 Pesukim reviewed: 1 this week · 1 all-time');
  expect(await boy1.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('reviewStats')!); return document.querySelector('.cycle-text')!.getBoundingClientRect().right - r.getBoundingClientRect().right; }), 'review totals end before the divider').toBeGreaterThanOrEqual(4);
  await shot(boy1, 'boy1-start-place-moved-1-of-3');
  const saved = await readCycle(boy1);
  expect(saved.next).toBe('Bereishis_1_2');
  expect(saved.started).toBe(true);
  // He can change where he starts: Change, tap Pasuk ג, and his saved place moves there.
  await boy1.locator('#changeStart').click();
  await expect(boy1.locator('#chooseTitle')).toHaveText('Where do you want to start?');
  await boy1.locator('#chooseList .pbox').nth(2).click();
  await expect(boy1.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ג׳');
  await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 2 of 3');
  await shot(boy1, 'boy1-start-changed-to-pasuk-3');
  expect((await readCycle(boy1)).next).toBe('Bereishis_1_3');
});

test('boy 2: his own cycle; at the end of the cycle it starts again', async () => {
  await boy2.reload(); await expect(boy2.locator('#start')).toBeVisible({ timeout: 45000 });
  await expect(boy2.locator('#startPlace')).toHaveText('My cycle is empty');
  await addPesukim(boy2, [5]);
  await boy2.locator('#pesukimDone').click();
  await expect(boy2.locator('#startPlace')).toHaveText('My cycle · 0 of 1');
  await boy2.locator('#micBtn').click();
  await expect(boy2.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await boy2.locator('#minuteButtons .chip', { hasText: '2 minutes' }).click();
  await boy2.locator('#startBtn').click();
  await expect(boy2.locator('#liveRef')).toContainText('פרק א׳ פסוק ה׳');
  await expect(boy2.locator('#listen')).toHaveAttribute('data-heard', '1', { timeout: 30000 });
  await boy2.waitForTimeout(3000);
  await boy2.locator('#finishBtn').click();
  await expect(boy2.locator('#after')).toBeVisible();
  await expect(boy2.locator('#saveReviewed')).toHaveText('Save 1 pasuk ›');
  await boy2.locator('#saveReviewed').click();
  await expect(boy2.locator('#notice')).toContainText(/start|again|round/i);
  await expect(boy2.locator('#startPlace')).toHaveText('My cycle · 0 of 1');
  await shot(boy2, 'boy2-cycle-finished-starts-again');
  // Boy 1's cycle was not touched by boy 2 (still where he chose to start: 2 of 3).
  await boy1.reload(); await expect(boy1.locator('#startPlace')).toHaveText('My cycle · 2 of 3', { timeout: 45000 });
});

test('boy 2: the mic is on but he says nothing for a whole minute: no points, his place stays', async () => {
  test.skip(!serverReady, 'NOT VERIFIED: the staging server does not have the chazara-live actions');
  await boy2.reload(); await expect(boy2.locator('#startPlace')).toHaveText('My cycle · 0 of 1', { timeout: 45000 });
  await boy2.evaluate(() => { (window as any).__silentBoy = true; });
  await boy2.locator('#micBtn').click();
  await expect(boy2.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await boy2.locator('#minuteButtons .chip', { hasText: /^1 minute/ }).click();
  await boy2.locator('#startBtn').click();
  await expect(boy2.locator('#after')).toBeVisible({ timeout: 120000 });
  await expect(boy2.locator('#sumTime')).toHaveText('01:00');
  await expect(boy2.locator('#sumSoundText')).toHaveText('No sound detected');
  await expect(boy2.locator('#sumPoints')).toHaveText('0 points earned');
  await shot(boy2, 'boy2-silent-minute-no-points');
  // He reviewed nothing: "I didn't review any" saves no pasuk (nothing is counted just from the prefilled pasuk).
  await boy2.locator('#noneReviewed').click();
  await boy2.locator('#confirmYes').click();
  await expect(boy2.locator('#startPlace')).toHaveText('My cycle · 0 of 1');
});

test('teacher report: each boy\'s cycle size, place, minutes and points this week', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(SITE + '/chazara-cycle/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  // "Which class?" (class-confirm-gate): pick our temporary class and open it.
  const sel = teacher.getByLabel('Choose a class');
  await sel.or(teacher.locator('#classTabs button')).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) {
    const options = await sel.locator('option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value + '=' + o.textContent));
    console.log('Which class? options:', options.join(' | '));
    await sel.selectOption(CLASS, { timeout: 15000 });
    await teacher.getByRole('button', { name: 'Open this class' }).click();
  }
  await expect(teacher.locator('#classTabs button.on')).toHaveAttribute('data-c', CLASS, { timeout: 45000 });
  await expect(teacher.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 20000 });
  await shot(teacher, 'teacher-report-class-chosen');
  if (!serverReady) {
    test.info().annotations.push({ type: 'NOT VERIFIED', description: 'Teacher report: the staging function does not have the chazara-live-class-week action yet.' });
    await shot(teacher, 'teacher-report-server-not-deployed');
    return;
  }
  const row1 = teacher.locator('#rows tr', { hasText: boys[0].name });
  await expect(row1).toBeVisible({ timeout: 45000 });
  await expect(row1).toContainText('3');
  await expect(row1).toContainText('2 of 3');
  await expect(teacher.locator('#rows tr', { hasText: boys[1].name })).toContainText('0 of 1');
  // The teacher really sees it: the page's loading cover is gone, and the row shows minutes and points from the server.
  await expect(teacher.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 20000 });
  await expect(row1.locator('td').nth(4)).toContainText(/[1-9]/);   // minutes this week
  await expect(row1.locator('td').nth(5)).toContainText(/[1-9]/);   // points this week
  if ((await row1.locator('td').nth(3).innerText()).trim() === '—') {
    test.info().annotations.push({ type: 'NOT VERIFIED', description: 'Teacher report review counts: the staging function does not send them yet (needs the updated studentRewardsAutoAward on staging).' });
  } else {
  await expect(row1.locator('td').nth(3)).toHaveText('1 · 1');      // pesukim reviewed: this week · all-time (first = last = א׳)
  // Tap the boy: how many times he reviewed each pasuk.
  await row1.click();
  const detail = teacher.locator('#rows tr.detail');
  await expect(detail).toContainText('פרק א׳ פסוק א׳');
  await expect(detail.locator('.chip')).toHaveCount(1);
  await expect(detail.locator('.chip i').first()).toHaveText('×1');
  await shot(teacher, 'teacher-report-review-counts');
  }
  await shot(teacher, 'teacher-report-two-boys');

  // The teacher chooses which perakim this class's boys can add from: בראשית א׳–ב׳.
  await teacher.locator('#choiceBtn').click();
  await expect(teacher.locator('#choiceDlg')).toBeVisible();
  await teacher.locator('#choiceSefer').selectOption('Bereishis');
  await teacher.locator('#choiceGrid button', { hasText: /^א׳$/ }).click();
  await teacher.locator('#choiceGrid button', { hasText: /^ב׳$/ }).click();
  await shot(teacher, 'teacher-choose-perakim');
  await teacher.locator('#choiceSave').click();
  await expect(teacher.locator('#choiceDlg')).toBeHidden();
  await expect(teacher.locator('#choiceLabel')).toHaveText('בראשית א׳–ב׳');
  await shot(teacher, 'teacher-perakim-chosen');
  // Boy 1's My pesukim shows only those perakim; ספר on the right, פרק on the left.
  await openPage(boy1); await boy1.locator('#myPesukimBtn').click();
  await expect(boy1.locator('#seferPick option')).toHaveText(['בראשית']);
  await expect(boy1.locator('#perekPick option')).toHaveText(['א׳', 'ב׳']);
  await expect(boy1.locator('#teacherChoice')).toContainText('בראשית א׳–ב׳');
  // It opens on the perek the class is learning now: the newest one the teacher opened (owner, 22 Dec 2026).
  await expect(boy1.locator('#perekPick')).toHaveValue('2');
  // Big perek buttons instead of the drop-downs (owner, 22 Dec 2026), only the perakim the teacher opened.
  await expect(boy1.locator('#perekChips .perek-tab')).toHaveText(['בראשית פרק א׳', 'בראשית פרק ב׳']);
  await expect(boy1.locator('#perekPick')).toBeHidden();
  await boy1.locator('#perekChips .perek-tab', { hasText: 'א׳' }).click();
  await expect(boy1.locator('#pesukimList .prow').nth(20)).toBeAttached({ timeout: 45000 });
  // "×1" on the one pasuk he reviewed (first = last = א׳), nothing on the others: nothing counts just from being shown.
  await expect(boy1.locator('#pesukimList .prow').nth(0).locator('.times')).toHaveText('×1');
  await expect(boy1.locator('#pesukimList .prow').nth(1).locator('.times')).toBeHidden();
  await expect(boy1.locator('#pesukimList .prow').nth(2).locator('.times')).toBeHidden();
  const aBox = await boy1.locator('#perekChips .perek-tab').nth(0).boundingBox(), bBox = await boy1.locator('#perekChips .perek-tab').nth(1).boundingBox();
  expect(aBox!.x, 'פרק א׳ is to the right of פרק ב׳ (right to left)').toBeGreaterThan(bBox!.x);
  await shot(boy1, 'boy1-my-pesukim-teacher-perakim');
  // He adds פרק ב׳ פסוק א׳ too, so his cycle has pesukim in two perakim.
  await boy1.locator('#perekChips .perek-tab', { hasText: 'ב׳' }).click();
  await expect(boy1.locator('#pesukimList .prow').nth(5)).toBeVisible({ timeout: 45000 });
  await boy1.locator('#pesukimList .prow').nth(0).locator('.know').click();
  await expect.poll(async () => Object.keys((await readCycle(boy1))?.items || {}).sort(), { timeout: 20000 })
    .toEqual(['Bereishis_1_1', 'Bereishis_1_2', 'Bereishis_1_3', 'Bereishis_2_1']);
  // The teacher closes perek א: his perek א pesukim are HIDDEN from him everywhere (owner, 21 Dec 2026), but kept saved.
  await teacher.locator('#choiceBtn').click();
  await expect(teacher.locator('#choiceDlg')).toContainText('hidden from him');
  await teacher.locator('#choiceGrid button', { hasText: /^א׳$/ }).click();
  await teacher.locator('#choiceSave').click();
  await expect(teacher.locator('#choiceLabel')).toHaveText('בראשית ב׳');
  await expect(boy1.locator('#perekPick option')).toHaveText(['ב׳'], { timeout: 20000 });
  await boy1.locator('#pesukimDone').click();
  // Start: only the one open pasuk, and he starts there.
  await expect(boy1.locator('#startPlace')).toHaveText(/of 1$/, { timeout: 20000 });
  await expect(boy1.locator('#startAtRef')).toHaveText('פרק ב׳ פסוק א׳');
  await shot(boy1, 'boy1-start-only-open-perek');
  // Choose a pasuk (extra practice) and "Change" list only the open pasuk.
  await boy1.locator('#extraBtn').click();
  await expect(boy1.locator('#chooseList .pbox')).toHaveCount(1);
  await expect(boy1.locator('#chooseList')).toContainText('א׳');
  await shot(boy1, 'boy1-choose-pasuk-only-open-perek');
  await boy1.locator('#chooseBack').click();
  await boy1.locator('#changeStart').click();
  await expect(boy1.locator('#chooseList .pbox')).toHaveCount(1);
  await boy1.locator('#chooseBack').click();
  // After a reload too.
  await openPage(boy1);
  await expect(boy1.locator('#startPlace')).toHaveText(/of 1$/, { timeout: 20000 });
  // Nothing was deleted: all four pesukim are still saved in his cycle.
  expect(Object.keys((await readCycle(boy1)).items).sort()).toEqual(['Bereishis_1_1', 'Bereishis_1_2', 'Bereishis_1_3', 'Bereishis_2_1']);
  // "Show every perek": no choice, every perek again, and his perek א pesukim are back.
  await teacher.locator('#choiceBtn').click();
  await teacher.locator('#choiceAll').click();
  await expect(teacher.locator('#choiceLabel')).toHaveText('All perakim');
  await expect(boy1.locator('#startPlace')).toHaveText(/of 4$/, { timeout: 20000 });
  await shot(boy1, 'boy1-every-perek-again-all-back');
  await boy1.locator('#myPesukimBtn').click();
  await expect(boy1.locator('#perekPick option')).toHaveCount(50, { timeout: 20000 });
  await expect(boy1.locator('#seferPick option')).toHaveCount(5);
  await boy1.locator('#pesukimDone').click();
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
