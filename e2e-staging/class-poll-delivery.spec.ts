import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer live poll: every boy sees it wherever he is on the site, his answer always reaches the teacher, and
// he is told plainly when it cannot. Runs on a preview channel of fun-torah-tools-staging with fictional accounts only.
//   FTT_POLL_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_POLL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_POLL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_POLL_SHOTS || path.join('staging-results', 'class-poll-delivery-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const boys = (credentials?.studentAccounts || []).filter(s => s.classId === CLASS).slice(0, 3);
test.skip(!SITE || !teacherAccount || boys.length < 3, 'Needs FTT_POLL_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function newPage(browser: Browser, contexts: BrowserContext[], viewport = { width: 1200, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  return ctx.newPage();
}
// Same as signInStudent in staging-common, plus the class picker a boy in two classes sees.
async function signIn(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const alef = page.getByRole('button', { name: 'Test Class Alef', exact: true });
  // A boy in two classes picks one; a boy in one class goes straight in.
  await alef.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ state: 'visible', timeout: 45000 });
  if (await alef.isVisible()) await alef.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const connected = (page: Page) => page.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });
// The poll's own dialog (the teacher classroom page has other dialogs too).
const pollDialog = (page: Page) => page.locator('dialog.cp-poll');
async function goTo(page: Page, pathName: string) {
  await page.goto(SITE + pathName, { waitUntil: 'domcontentloaded' });
  await connected(page);
}

test('the poll reaches boys on different pages and every answer reaches the teacher; a lost answer is shown and recovered', async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    // Teacher: the fictional TEST-ALEF teacher opens the classroom (the lesson starts by itself).
    const teacher = await newPage(browser, contexts, { width: 1400, height: 900 });
    await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.getByRole('button', { name: /Poll/ })).toBeVisible({ timeout: 60000 });
    await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

    // Three boys on three different pages: the home page, and two pages that never carried the poll before.
    const [b1, b2, b3] = boys;
    const s1 = await newPage(browser, contexts), s2 = await newPage(browser, contexts), s3 = await newPage(browser, contexts);
    await signIn(s1, b1); await connected(s1);
    await signIn(s2, b2); await goTo(s2, '/daily-checklist/index.html');
    await signIn(s3, b3); await goTo(s3, '/student-rewards/index.html');
    await shot(s2, 'boy-2-on-daily-checklist-connected');

    // Teacher asks a Yes / No poll.
    await teacher.getByRole('button', { name: /Poll/ }).click();
    await teacher.getByLabel('Auto-close timer').selectOption('120');
    await teacher.getByRole('button', { name: 'Send', exact: true }).click();
    for (const [i, s] of [s1, s2, s3].entries()) {
      await expect(s.getByRole('button', { name: '👍 Yes', exact: true })).toBeVisible({ timeout: 30000 });
      await shot(s, `boy-${i + 1}-sees-the-poll`);
    }

    // Boy 3's answers are lost on the way (the send looks fine but nothing arrives): the poll must NOT say "received".
    await s3.evaluate(() => {
      const w = window as any, bridge = w.ClassPointerBridge, original = bridge.sendTeacher;
      w.__dropVotes = true;
      bridge.sendTeacher = (message: any) => (w.__dropVotes && message?.type === 'poll-vote') ? true : original(message);
    });
    await s1.getByRole('button', { name: '👍 Yes', exact: true }).click();
    await s2.getByRole('button', { name: '👎 No', exact: true }).click();
    await s3.getByRole('button', { name: '👍 Yes', exact: true }).click();
    await expect(s1.getByText('✅ You picked: 👍 Yes', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(s2.getByText('✅ You picked: 👎 No', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(s3.getByText('Sending your answer', { exact: false }).first()).toBeVisible();
    await expect(s3.getByText('✅', { exact: false })).toHaveCount(0);
    await expect(s3.getByRole('alert')).toContainText('has not reached your teacher', { timeout: 15000 });
    await shot(s3, 'boy-3-link-down-warning-not-received');
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b1.name })).toContainText('Yes', { timeout: 20000 });
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b2.name })).toContainText('No');
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b3.name })).toContainText('waiting');
    await shot(teacher, 'teacher-two-answered-boy-3-still-waiting');

    // The link comes back: the answer is re-sent by itself and confirmed to both sides.
    await s3.evaluate(() => { (window as any).__dropVotes = false; });
    await expect(s3.getByText('✅ You picked: 👍 Yes', { exact: true })).toBeVisible({ timeout: 30000 });
    await expect(s3.getByRole('alert')).toHaveCount(0);
    await expect(pollDialog(teacher).locator('.cp-poll-roster li', { hasText: b3.name })).toContainText('Yes', { timeout: 20000 });
    await shot(s3, 'boy-3-link-back-answer-confirmed');
    await shot(teacher, 'teacher-all-three-answered');

    // A boy who moves to other pages mid-poll still sees the poll and keeps his answer (pages that now carry it).
    for (const [s, p] of [[s1, '/multiplayer/index.html'], [s2, '/weekly-quiz/practice.html'], [s3, '/mishnayos/student.html']] as [Page, string][]) {
      await goTo(s, p);
      await expect(s.getByText(/You picked: /)).toBeVisible({ timeout: 30000 });
    }
    await shot(s1, 'boy-1-moved-to-multiplayer-still-sees-poll');
    await shot(s2, 'boy-2-moved-to-weekly-quiz-practice-still-sees-poll');
    await shot(s3, 'boy-3-moved-to-mishnayos-still-sees-poll');
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});

test('a closed poll disappears at once on every page; results show only if shared, briefly; pages opened later never show it', async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    const teacher = await newPage(browser, contexts, { width: 1400, height: 900 });
    await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.getByRole('button', { name: /Poll/ })).toBeVisible({ timeout: 60000 });
    await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);
    const [b1, b2, b3] = boys;
    const s1 = await newPage(browser, contexts), s2 = await newPage(browser, contexts), s3 = await newPage(browser, contexts);
    await signIn(s1, b1); await connected(s1);
    await signIn(s2, b2); await goTo(s2, '/daily-checklist/index.html');
    await signIn(s3, b3); await goTo(s3, '/weekly-quiz/practice.html');
    const gone = (s: Page) => expect(pollDialog(s)).not.toBeVisible({ timeout: 4000 });
    const send = async (seconds: string) => {
      const timer = teacher.getByLabel('Auto-close timer');
      // From the toolbar's Poll button, or (when the last poll's results are still open) from its New poll button.
      if (!(await timer.isVisible())) {
        const newPoll = teacher.getByRole('button', { name: 'New poll', exact: true });
        if (!(await newPoll.isVisible())) await teacher.getByRole('button', { name: /Poll/ }).click();
        // The Poll button reopens the last poll's results once there has been one; New poll starts the next.
        if (await newPoll.isVisible()) await newPoll.click();
      }
      await timer.selectOption(seconds);
      await teacher.getByRole('button', { name: 'Send', exact: true }).click();
      for (const s of [s1, s2, s3]) await expect(s.getByRole('button', { name: '👍 Yes', exact: true })).toBeVisible({ timeout: 30000 });
    };

    // 1) Teacher presses End poll (results not shared): gone at once everywhere, answered or not.
    await send('0');
    await s1.getByRole('button', { name: '👍 Yes', exact: true }).click();
    await expect(s1.getByText('✅ You picked: ', { exact: false })).toBeVisible({ timeout: 20000 });
    await teacher.getByRole('button', { name: 'End poll', exact: true }).click();
    for (const s of [s1, s2, s3]) await gone(s);
    await shot(s2, 'end-poll-boy-2-nothing-on-screen');
    // A boy who switches page or reconnects after it ended never sees it.
    await goTo(s2, '/student-rewards/index.html');
    await goTo(s3, '/mishnayos/student.html');
    await s2.waitForTimeout(4000);
    for (const s of [s2, s3]) await gone(s);
    await shot(s3, 'after-switching-page-boy-3-nothing-on-screen');

    // 2) Teacher presses Close on an open poll: it ends and disappears at once.
    await send('0');
    await teacher.locator('dialog.cp-poll').getByRole('button', { name: 'Close', exact: true }).click();
    for (const s of [s1, s2, s3]) await gone(s);
    await shot(s1, 'teacher-close-boy-1-nothing-on-screen');

    // 3) Timer runs out, results shared: results show only briefly, then go.
    await send('30');
    await s2.getByRole('button', { name: '👎 No', exact: true }).click();
    await expect(s2.getByText('✅ You picked: ', { exact: false })).toBeVisible({ timeout: 20000 });
    await teacher.locator('dialog.cp-poll').getByRole('checkbox', { name: 'Show results to class' }).check();
    await expect(s1.locator('dialog.cp-poll progress').first()).toBeVisible({ timeout: 20000 });
    await expect(s1.locator('dialog.cp-poll')).toContainText('Poll ended', { timeout: 45000 });
    await shot(s1, 'timer-ended-results-shown-briefly-boy-1');
    for (const s of [s1, s2, s3]) await expect(pollDialog(s)).not.toBeVisible({ timeout: 15000 });
    await shot(s2, 'results-gone-after-a-few-seconds-boy-2');

    // 4) Timer runs out, results NOT shared: nothing lingers.
    await send('30');
    for (const s of [s1, s2, s3]) await expect(pollDialog(s)).not.toBeVisible({ timeout: 50000 });
    await shot(s3, 'timer-ended-no-results-boy-3-nothing-on-screen');
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
