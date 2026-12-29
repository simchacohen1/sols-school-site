import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// New Chazara: Hands-free reading (owner, 28 Dec 2026; staging only, fictional boy Test Student A2, the run's own class).
// A boy reads aloud from his own Chumash without touching the screen. Checked:
//   1. hands-free: after Start, NO tap at all until the timer ends; the pesukim show from his place like a Chumash; the
//      timer runs and the (fake) mic is heard; his place and counts do not change during the session; the server pays the
//      same 3 points for the minute (one payment of 3), exactly like the Next mode;
//   2. "Where did you finish?" (optional): No saves nothing; Yes moves his place to the pasuk after it and saves it as
//      self-reported on the session row; nothing is counted as moved through; Change works and never adds a second round;
//   3. the next session starts right after it (also after a reload); Pause stops the timer and Resume goes on;
//      Skip changes nothing;
//   4. the Next mode is unchanged: Next saves his place and counts each pasuk, and no question is asked;
//   5. the teacher report shows the self-reported finish on its own line, apart from mic minutes and pesukim moved through;
//   6. live and summary screens fit 1366x768 without page scrolling.
// ci:reset-chazara-today=test_student_alef2  (the CI runner clears this boy's Chazara day counter first, so the 20-minute
// day limit never gets in the way of the points check)
const SITE = String(process.env.FTT_CHAZARA_HANDSFREE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_HANDSFREE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_HANDSFREE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_HANDSFREE_SHOTS || path.join('staging-results', 'chazara-handsfree-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A2');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const PAGE = '/chazara-cycle/index.html';
const CLASS_PATH = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c;
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const K = (v: number) => 'Bereishis_1_' + v;

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, mic = false) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: mic ? ['microphone'] : [] });
  contexts.push(ctx);
  const page = await ctx.newPage();
  if (mic) {
    // A fake microphone that "reads aloud" (a voice-like tone with a short gap every half second).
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
const studentId = (page: Page) => page.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3StudentId as string);
// His cycle: six pesukim of בראשית א׳, written with his own sign-in (the only way the rules allow). No sessions yet.
const seedCycle = (page: Page) => page.evaluate(async () => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  const now = Date.now(), items: Record<string, unknown> = {};
  for (let p = 1; p <= 6; p++) items['Bereishis_1_' + p] = { sefer: 'Bereishis', perek: 1, pasuk: p, addedAt: now };
  await fb.database().ref('posukPractice/chazara/students/' + sid + '/cycle').set({ items, next: 'Bereishis_1_1', round: 1, started: false, updatedAt: now });
});
const readCycle = (page: Page) => page.evaluate(async () => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  return (await fb.database().ref('posukPractice/chazara/students/' + sid + '/cycle').once('value')).val();
}) as Promise<any>;
const lastSession = (c: any) => Object.values(c.sessions || {}).sort((a: any, b: any) => a.at - b.at).pop() as any;
const total = (c: any) => Number(c?.log?.total || 0);
async function openPage(page: Page, view: 'one' | 'many' | 'read') {
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(v => localStorage.setItem('chazaraCycle_view', v), view);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
}
async function startSession(page: Page, minutes = 1) {
  await page.locator('#micBtn').click();
  await expect(page.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await page.locator('#minuteButtons .chip', { hasText: new RegExp('^' + minutes + ' minutes?') }).click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#live')).toBeVisible();
}
// One screen: the page itself never scrolls (only its own boxes may).
async function fitsOneScreen(page: Page, what: string) {
  const r = await page.evaluate(() => ({ h: document.scrollingElement!.scrollHeight, v: window.innerHeight }));
  expect(r.h, what + ' fits 1366x768 without page scrolling').toBeLessThanOrEqual(r.v + 2);
}
// Today's Chazara payments for this boy, read by the owner: { requestId: record }.
async function payments() {
  const pre = `chazaralive_${sid}_${nyDay()}_`;
  return owner.evaluate(pre => (window as any).firebase.database().ref('studentRewards/pointRequests').orderByKey().startAt(pre).endAt(pre + '\uf8ff').once('value').then((s: any) => s.val() || {}), pre) as Promise<Record<string, any>>;
}

let owner: Page, boyPage: Page, sid = '';
let handsFreeSessionId = '';
test.describe.configure({ mode: 'serial', retries: 0 });
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !ownerAccount || !teacherAccount, 'NOT VERIFIED: set FTT_CHAZARA_HANDSFREE_PREVIEW, FTT_CHAZARA_HANDSFREE_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/toolGrants/chazara').set(true), CLASS_PATH(CLASS));
  boyPage = await newPage(browser, true);
  await signInStudent(boyPage, boy!);
  await boyPage.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(boyPage.locator('#start')).toBeVisible({ timeout: 45000 });
  sid = await studentId(boyPage);
  await seedCycle(boyPage);
});
test.afterAll(async () => {
  // Leave the fictional boy's Chazara record empty again (the class itself is deleted by the runner).
  if (boyPage) await boyPage.evaluate(async () => {
    const fb = (window as any).firebase; const id = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
    await fb.database().ref('posukPractice/chazara/students/' + id + '/cycle').remove();
  }).catch(() => {});
  for (const c of contexts) await c.close().catch(() => {});
});

test('hands-free: no tap after Start; pesukim from his place; timer and mic run; place unchanged; 3 points for the minute', async () => {
  await openPage(boyPage, 'read');
  const before = await payments();
  const cycleBefore = await readCycle(boyPage);
  await startSession(boyPage, 1);
  // From here on, nothing on the page is touched until the timer ends.
  await expect(boyPage.locator('#viewRead')).toHaveAttribute('aria-pressed', 'true');
  await expect(boyPage.locator('#liveRead')).toBeVisible();
  await expect(boyPage.locator('#liveRead .read-pasuk')).toHaveCount(6);
  expect(await boyPage.locator('#liveRead .read-pasuk').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.key))).toEqual([K(1), K(2), K(3), K(4), K(5), K(6)]);
  await expect(boyPage.locator('#liveRead .read-perek').first()).toHaveText('פרק א׳');
  await expect(boyPage.locator('#liveRead .read-pasuk').first()).toHaveText(/[\u05D0-\u05EA].{20,}/, { timeout: 20000 });   // the real text loaded
  await expect(boyPage.locator('#prevPasuk')).toBeHidden();
  await expect(boyPage.locator('#nextPasuk')).toBeHidden();
  await expect(boyPage.locator('#liveFoot')).toContainText(/saved by themselves|Points/);
  await boyPage.waitForTimeout(20000);
  await expect(boyPage.locator('#listen')).toHaveAttribute('data-heard', /[01]/);
  const t20 = await boyPage.locator('#timer').textContent();
  expect(t20 && t20 >= '00:18', 'the timer runs on its own: ' + t20).toBeTruthy();
  await fitsOneScreen(boyPage, 'Hands-free live screen');
  await shot(boyPage, 'boy-hands-free-reading-no-taps-1366x768');
  const mid = await readCycle(boyPage);
  expect(mid.next, 'his place does not move while he reads hands-free').toBe(cycleBefore.next);
  expect(total(mid), 'nothing is counted while he reads hands-free').toBe(total(cycleBefore));
  // The timer ends the session by itself.
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 75000 });
  await expect(boyPage.locator('#finishCard')).toBeVisible();
  await expect(boyPage.locator('#reviewedCard')).toBeHidden();
  await expect(boyPage.locator('#finishDone')).toBeVisible();
  await expect(boyPage.locator('#sumPoints')).toHaveText('3 points earned', { timeout: 20000 });
  const after = await readCycle(boyPage);
  const row = lastSession(after);
  expect(row.hf).toBe(true);
  expect(row.keys || []).toEqual([]);
  expect(row.self).toBeUndefined();
  expect(after.next).toBe(cycleBefore.next);
  expect(total(after)).toBe(total(cycleBefore));
  handsFreeSessionId = Object.entries(after.sessions).find(([, s]: any) => s.at === row.at)![0];
  // Points: the same server, the same 3 a minute, as one payment of 3 for this session's first minute.
  let fresh: any[] = [];
  for (let i = 0; i < 10 && !fresh.length; i++) { const now = await payments(); fresh = Object.keys(now).filter(id => !(id in before) && id.includes('_' + handsFreeSessionId + '_')).map(id => now[id]); if (!fresh.length) await boyPage.waitForTimeout(1500); }
  expect(fresh.length, 'one payment for the minute').toBe(1);
  expect(Number(fresh[0].amount)).toBe(3);
  await fitsOneScreen(boyPage, 'Summary with Where did you finish');
  await shot(boyPage, 'boy-summary-where-did-you-finish-optional-1366x768');
  test.info().annotations.push({ type: 'hands-free points', description: `session ${handsFreeSessionId}: ${fresh.length} payment of ${fresh[0].amount}; place ${after.next}; counts ${total(after)}` });
});

test('where did you finish: No saves nothing; Yes moves his place after it, self-reported, nothing counted; Change keeps one round', async () => {
  const grid = boyPage.locator('#finishGrid');
  await expect(grid.locator('.pbox[data-key="' + K(1) + '"] .pbox-tag')).toHaveText('You started here');
  await expect(grid.locator('.pbox[data-key="' + K(3) + '"] .pbox-words')).not.toHaveText('…', { timeout: 20000 });
  // No: nothing saved.
  await grid.locator('.pbox[data-key="' + K(3) + '"]').click();
  await expect(boyPage.locator('#confirmText')).toContainText('That is 3 pesukim from');
  await expect(boyPage.locator('#confirmText')).toContainText('Next time you start at');
  await shot(boyPage, 'boy-confirm-finished-at-pasuk-3');
  await boyPage.locator('#confirmNo').click();
  expect((await readCycle(boyPage)).next).toBe(K(1));
  // Yes: his place moves to the pasuk after it.
  await grid.locator('.pbox[data-key="' + K(3) + '"]').click();
  await boyPage.locator('#confirmYes').click();
  await expect(boyPage.locator('#finishSaved')).toBeVisible();
  await expect(boyPage.locator('#finishSavedText')).toContainText('Next time you start at');
  await expect(boyPage.locator('#afterNext')).toContainText('פסוק ד׳');
  let c = await readCycle(boyPage);
  expect(c.next).toBe(K(4));
  expect(c.round).toBe(1);
  expect(total(c), 'his own report is not counted as moved through').toBe(0);
  expect(c.sessions[handsFreeSessionId].self).toEqual({ to: K(3), n: 3, from: K(1) });
  expect(c.sessions[handsFreeSessionId].keys || []).toEqual([]);
  await shot(boyPage, 'boy-finish-saved-next-time-start-at-4');
  // Change to the last pasuk (a new round), then back: the round goes back too.
  await boyPage.locator('#finishChange').click();
  await grid.locator('.pbox[data-key="' + K(6) + '"]').click();
  await boyPage.locator('#confirmYes').click();
  await expect(boyPage.locator('#finishSaved')).toBeVisible();
  c = await readCycle(boyPage);
  expect([c.next, c.round]).toEqual([K(1), 2]);
  await boyPage.locator('#finishChange').click();
  await grid.locator('.pbox[data-key="' + K(3) + '"]').click();
  await boyPage.locator('#confirmYes').click();
  await expect(boyPage.locator('#finishSaved')).toBeVisible();
  c = await readCycle(boyPage);
  expect([c.next, c.round, total(c)]).toEqual([K(4), 1, 0]);
  expect(c.sessions[handsFreeSessionId].self.to).toBe(K(3));
  await expect(boyPage.locator('#afterDone, #finishDone').filter({ visible: true })).toHaveCount(1);
  await boyPage.locator('#finishDone').click();
  await expect(boyPage.locator('#start')).toBeVisible();
  expect((await readCycle(boyPage)).next, 'Done changes nothing').toBe(K(4));
});

test('next session starts right after it (also after a reload); Pause stops the timer, Resume goes on; Skip changes nothing', async () => {
  await openPage(boyPage, 'read');   // a reload
  await expect(boyPage.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ד׳');
  await shot(boyPage, 'boy-start-resumes-at-pasuk-4');
  await startSession(boyPage, 1);
  expect(await boyPage.locator('#liveRead .read-pasuk').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.key))).toEqual([K(4), K(5), K(6), K(1), K(2), K(3)]);
  await boyPage.waitForTimeout(8000);
  await boyPage.locator('#pauseBtn').click();
  await expect(boyPage.locator('#pauseBtn')).toHaveText('▶ Resume');
  const held = await boyPage.locator('#timer').textContent();
  await boyPage.waitForTimeout(6000);
  await expect(boyPage.locator('#timer')).toHaveText(held!);
  await shot(boyPage, 'boy-hands-free-paused-timer-stopped');
  await boyPage.locator('#pauseBtn').click();
  await expect(boyPage.locator('#pauseBtn')).toHaveText('⏸ Pause');
  await boyPage.waitForTimeout(4000);
  expect((await boyPage.locator('#timer').textContent())! > held!, 'the timer goes on after Resume').toBeTruthy();
  await boyPage.locator('#finishBtn').click();
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 30000 });
  await expect(boyPage.locator('#finishCard')).toBeVisible();
  const paidBeforeSkip = await payments();
  expect(Object.keys(paidBeforeSkip).some(id => id.includes('_' + handsFreeSessionId + '_')), 'the first session\'s 3 points are there before Skip').toBeTruthy();
  await boyPage.locator('#finishSkip').click();
  await expect(boyPage.locator('#finishSavedText')).toContainText('Skipped. Your place stays at');
  await boyPage.waitForTimeout(3000);
  const amounts = (p: Record<string, any>) => Object.fromEntries(Object.entries(p).map(([id, r]) => [id, r && r.amount]));
  const paidAfterSkip = amounts(await payments());
  for (const [id, amt] of Object.entries(amounts(paidBeforeSkip))) expect(paidAfterSkip[id], `Skip keeps payment ${id} and its amount`).toBe(amt);
  test.info().annotations.push({ type: 'skip keeps points', description: `${Object.keys(paidBeforeSkip).length} payment(s) before Skip, all still there with the same amount after` });
  await shot(boyPage, 'boy-skip-place-stays');
  const c = await readCycle(boyPage);
  expect([c.next, c.round, total(c)]).toEqual([K(4), 1, 0]);
  const row = lastSession(c);
  expect(row.hf).toBe(true);
  expect(row.self).toBeUndefined();
  expect(row.secs).toBeGreaterThan(10);
  await boyPage.locator('#finishDone').click();
  await expect(boyPage.locator('#start')).toBeVisible();
});

test('the Next mode is unchanged: Next saves his place and counts each pasuk; no question is asked', async () => {
  await openPage(boyPage, 'one');
  await startSession(boyPage, 1);
  await expect(boyPage.locator('#liveHebrew')).toBeVisible();
  await expect(boyPage.locator('#nextPasuk')).toBeVisible();
  await boyPage.waitForTimeout(3000);
  await boyPage.locator('#nextPasuk').click();
  await boyPage.waitForTimeout(3000);
  await boyPage.locator('#nextPasuk').click();
  await boyPage.waitForTimeout(1500);
  await boyPage.locator('#finishBtn').click();
  await expect(boyPage.locator('#after')).toBeVisible({ timeout: 30000 });
  await expect(boyPage.locator('#finishCard')).toBeHidden();
  await expect(boyPage.locator('#reviewedCard')).toBeVisible();
  await expect(boyPage.locator('#reviewedTitle')).toHaveText('📖 You went through 2 pesukim');
  const c = await readCycle(boyPage);
  expect([c.next, total(c)]).toEqual([K(6), 2]);
  const row = lastSession(c);
  expect(row.keys).toEqual([K(4), K(5)]);
  expect(row.hf).toBeUndefined();
  await fitsOneScreen(boyPage, 'Next-mode summary');
  await shot(boyPage, 'boy-next-mode-unchanged-summary');
  await boyPage.locator('#afterDone').click();
});

test('teacher report: the self-reported finish on its own line, apart from mic minutes and pesukim moved through', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(SITE + '/chazara-cycle/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  const sel = teacher.getByLabel('Choose a class');
  await sel.or(teacher.locator('#classTabs button')).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) { await sel.selectOption(CLASS, { timeout: 15000 }); await teacher.getByRole('button', { name: 'Open this class' }).click(); }
  const row = teacher.locator('#rows tr.boy', { hasText: boy!.name });
  await expect(row).toBeVisible({ timeout: 45000 });
  await row.click();
  const sess = teacher.locator('#rows tr.detail .sess');
  await expect(sess).toContainText('Self-reported finish: פרק א׳ פסוק ג׳', { timeout: 30000 });
  await expect(sess).toContainText('3 pesukim from פרק א׳ פסוק א׳');
  await expect(sess).toContainText('Hands-free: did not say where he finished');
  await expect(sess).toContainText('2 pesukim: פרק א׳ פסוק ד׳ – פרק א׳ פסוק ה׳');
  await expect(sess).toContainText('min heard');
  await expect(sess).toContainText('his own report, not checked, and not counted as pesukim moved through');
  await sess.scrollIntoViewIfNeeded();
  await shot(teacher, 'teacher-report-self-reported-finish-apart-from-mic-minutes');
});
