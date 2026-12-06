import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly Quiz improvements on a staging PREVIEW channel, with a teacher and three fictional boys in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name wq-settings --student <id> --student <id> --student <id> --teacher <uid>
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_CLASS=TEST-WQ-SETTINGS FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-settings.spec.ts --workers=1
// then delete the class again. Nigri is replaced by an in-page stand-in (staging cannot reach Nigri), so nothing real is ever sent.
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQ_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQ_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-settings');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 3);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 3 || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = (title: string) => ({
  title, skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'First question?', choices: ['First right', 'First wrong A', 'First wrong B'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong A', 'Second right', 'Second wrong B'], correctIndex: 1, skillType: 'general' },
    { q: 'Third question?', choices: ['Third wrong A', 'Third wrong B', 'Third right'], correctIndex: 2, skillType: 'general' },
  ],
});

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
let pageCount = 0;
async function newPage(browser: Browser, nigriStandIn = false) {
  const label = nigriStandIn ? 'teacher' : 'boy' + (++pageCount);
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  if (nigriStandIn) {
    // Staging cannot reach Nigri. This stand-in records what WOULD be sent, so we can check the button's behaviour.
    await ctx.addInitScript(() => {
      (window as any).__nigriSent = [];
      (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }) };
      (window as any).NigriConnect = {
        ready: Promise.resolve({ role: 'teacher', saved: true }), state: { role: 'teacher', saved: true, ready: true },
        cannotSync: async () => null, onChange: () => {},
        sendMarks: async (body: any) => { (window as any).__nigriSent.push(JSON.parse(JSON.stringify(body))); return { via: 'teacher', response: { ok: true, status: 200, json: async () => ({ status: 'success', test_id: 'MOCK-' + (window as any).__nigriSent.length, results: [] }) } }; },
      };
    });
  }
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG:', d.message().slice(0, 300)); d.accept().catch(() => undefined); });
  page.on('response', async r => {
    if (!/weeklyquizstudent/i.test(r.url()) || r.status() < 400) return;
    try { console.log('REFUSED', label, r.status(), (r.request().postData() || '').slice(0, 160), (await r.text()).slice(0, 120), 'at', new Date().toISOString().slice(11, 23)); } catch { /* page closing */ }
  });
  page.on('crash', () => console.log('PAGE-CRASH', label));
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', label, String(e).slice(0, 300)));
  page.on('close', () => console.log('PAGE-CLOSED', label));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Class Pointer/.test(m.text())) console.log('PAGE-ERROR:', m.text().slice(0, 250)); });
  return page;
}
async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: new RegExp('Temp Test ' + CLASS.slice(5), 'i') });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const teacherEval = <T,>(fn: (a: any) => T | Promise<T>, arg?: any) => teacher.evaluate(fn as any, arg) as Promise<T>;
// Give a quiz through the teacher page: pick the quiz, choose the settings in the form, press "Give quiz".
async function giveQuiz(quizId: string, s: { pacing: string; change: string; show: string; timer: number }) {
  // currentQuizId is a page-level `let`, so it is set from the page's own scope (a string is evaluated there).
  await teacher.waitForFunction(`!!(quizzes && quizzes[${JSON.stringify(quizId)}])`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId=${JSON.stringify(quizId)};showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });   // the class list loads first
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(3, { timeout: 30000 });
  await teacher.locator('#givePacing').selectOption(s.pacing);
  await teacher.locator('#giveChange').selectOption(s.change);
  await teacher.locator('#giveShow').selectOption(s.show);
  await teacher.locator('#giveTimer').selectOption(String(s.timer));
  await shot(teacher, 'teacher-give-quiz-settings-' + s.pacing);
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = await teacher.locator('#giveLinkBox').inputValue();
  const id = new URL(link).searchParams.get('launch') || '';
  expect(id).not.toBe('');
  return { id, link: SITE + new URL(link).pathname + '?launch=' + encodeURIComponent(id) + (new URL(link).searchParams.get('class') ? '&class=' + CLASS : '') };
}
const choice = (page: Page, text: string) => page.locator('.wq-choice', { hasText: text }).first();
async function answer(page: Page, text: string) { await choice(page, text).click(); await page.locator('#submitBtn').click(); }
const status = (page: Page) => page.locator('#answerStatus');
const liveRow = (name: string) => teacher.locator('#liveGrid tbody tr', { hasText: name });

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 3; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q1, q2 }) => {
    const db = (window as any).firebase.database();
    await db.ref(root + '/quizzes/wqtest1').set(q1); await db.ref(root + '/quizzes/wqtest2').set(q2);
  }, { root: QROOT, q1: QUIZ('Settings quiz one'), q2: QUIZ('Settings quiz two') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 3; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  // Remove what this run wrote (the temporary class itself is deleted by the caller with scripts/staging-test-class.mjs).
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* the caller also cleans up */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

let one: { id: string; link: string };
test('1. self-paced, change until Finish, right away: ✓ Sent, auto-advance, change an answer, Finish, green dots', async () => {
  one = await giveQuiz('wqtest1', { pacing: 'self', change: 'finish', show: 'now', timer: 0 });
  await teacher.locator('#giveOpenPanelBtn').click();
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(3, { timeout: 30000 });
  for (const b of boys) await b.goto(one.link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  // Green dots: all three boys are in the quiz right now.
  await expect(teacher.locator('#liveGrid .pdot.on')).toHaveCount(3, { timeout: 40000 });
  await shot(teacher, 'teacher-live-green-dots-three-boys-in-quiz');

  // Boy 1 answers question 1 correctly: ✓ Sent, then he moves to question 2 by himself.
  await answer(boys[0], 'First right');
  await expect(status(boys[0])).toContainText('Sent', { timeout: 10000 });
  await shot(boys[0], 'boy1-sent-checkmark-and-right-away-result');
  await expect(boys[0].locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 6000 });
  await shot(boys[0], 'boy1-moved-to-next-question-after-one-second');
  // Boys 2 and 3 answer question 1 wrong (the same wrong answer).
  for (const b of [boys[1], boys[2]]) { await answer(b, 'First wrong A'); await expect(b.locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 6000 }); }
  await expect(boys[1].locator('#questionNav button').first()).toHaveClass(/wrong/);
  await shot(boys[1], 'boy2-wrong-answer-red-in-question-list');

  // Boy 1 changes his mind on question 1 (allowed until Finish).
  await boys[0].locator('#questionNav button').first().click();
  await expect(boys[0].locator('#submitBtn')).toHaveText('Change my answer');
  await choice(boys[0], 'First wrong B').click(); await boys[0].locator('#submitBtn').click();
  await expect(boys[0].locator('#questionNav button').first()).toHaveClass(/wrong/, { timeout: 10000 });
  await boys[0].locator('#questionNav button').first().click();
  await choice(boys[0], 'First right').click(); await boys[0].locator('#submitBtn').click();
  await expect(boys[0].locator('#questionNav button').first()).toHaveClass(/right/, { timeout: 10000 });
  await shot(boys[0], 'boy1-changed-answer-twice-before-finish');

  // Boy 1 finishes: Finish button appears only when everything is answered.
  await expect(boys[0].locator('#finishBtn')).toBeHidden();
  await boys[0].locator('#questionNav button').nth(1).click(); await answer(boys[0], 'Second right');
  await expect(boys[0].locator('#qmeta')).toContainText('Question 3 of 3', { timeout: 6000 });
  await answer(boys[0], 'Third right');
  await expect(boys[0].locator('#finishBtn')).toBeVisible({ timeout: 10000 });
  await shot(boys[0], 'boy1-all-answered-finish-button');
  await boys[0].locator('#finishBtn').click();
  await expect(boys[0].locator('#completeCard')).toBeVisible({ timeout: 15000 });
  await shot(boys[0], 'boy1-finished');
  // The server refuses a change after Finish.
  const refused = await boys[0].evaluate(async (id) => { try { await (window as any).callStudentQuiz('answer', { launchId: id, questionIndex: 0, choiceIndex: 2 }); return 'accepted'; } catch (e: any) { return 'refused:' + e.status; } }, one.id);
  expect(refused).toBe('refused:409');
});

test('2. teacher: click a question column for results, Zoom view without names, hidden test/demo accounts', async () => {
  await expect(liveRow('Test Student A2').locator('td.cell').first()).toContainText('✗', { timeout: 20000 });
  await teacher.locator('#liveGrid th.qhead').first().click();
  const modal = teacher.locator('#qResultsModal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.qr-stat.good b')).toHaveText('1');
  await expect(modal.locator('.qr-stat.bad b')).toHaveText('2');
  await expect(modal).toContainText('Most common wrong answer');
  await expect(modal).toContainText('First wrong A');
  await shot(teacher, 'teacher-question-1-results-right-wrong-most-common-wrong');
  await modal.getByRole('button', { name: 'Close' }).click();

  // Zoom view: while the question is open the right answer and the right/wrong split stay hidden; no names ever.
  await teacher.getByRole('button', { name: 'Show on Zoom' }).click();
  const zoom = teacher.locator('#zoomOverlay');
  await expect(zoom).toBeVisible();
  await expect(zoom.locator('.zoom-q')).toContainText('First question?');
  await expect(zoom).not.toContainText('Test Student');
  await expect(zoom.locator('.zoom-choice.key')).toHaveCount(0);
  await shot(teacher, 'teacher-zoom-view-question-open-answer-hidden');
  await zoom.getByRole('button', { name: 'Lock' }).click();
  await expect(zoom.locator('.zoom-choice.key')).toHaveCount(1, { timeout: 10000 });
  await expect(zoom.locator('.zoom-wrong')).toContainText('First wrong A');
  await expect(zoom).not.toContainText('Test Student');
  await shot(teacher, 'teacher-zoom-view-question-locked-results-no-names');
  await zoom.getByRole('button', { name: 'Exit (Esc)' }).click();
  await expect(zoom).toBeHidden();
  await teacherEval(async () => { await (window as any).setCurrentOpen(true); });

  // Test and demo accounts are hidden in real classes (checked with the page's own rule).
  const rule = await teacherEval(() => ({
    realClassDemo: (window as any).isHiddenStudent('demo_boy', 'et', 'Demo Boy'),
    realClassTest: (window as any).isHiddenStudent('x1', 'wt', 'Test Student'),
    realClassNormal: (window as any).isHiddenStudent('chaim_chaikin', 'et', 'Chaim Chaikin'),
    fictionalClass: (window as any).isHiddenStudent('test_student_alef', 'TEST-X', 'Test Student A1'),
  }));
  expect(rule).toEqual({ realClassDemo: true, realClassTest: true, realClassNormal: false, fictionalClass: false });
});

test('3. Send marks to Nigri (#1118 marks): every boy with a mark goes at once, a ✓ on each, never the same mark twice, a later change is flagged', async () => {
  const btn = teacher.locator('#nigriMarksBtn');
  await expect(btn).toBeVisible();
  // Marks count as the boys go: boy 1 is finished (100%), boys 2 and 3 have one wrong answer each (0% so far).
  await expect(btn).toContainText('(3)', { timeout: 15000 });
  await btn.click();
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('Sent 3 marks', { timeout: 20000 });
  for (const n of ['Test Student A1', 'Test Student A2', 'Test Student A3']) await expect(liveRow(n).locator('.nigri-sent')).toBeVisible();
  const sent1 = await teacherEval(() => (window as any).__nigriSent);
  expect(sent1).toHaveLength(1);
  expect(sent1[0].students.map((s: any) => s.name).sort()).toEqual(['Test Student A1', 'Test Student A2', 'Test Student A3']);
  const markOf = (n: string) => sent1[0].students.find((s: any) => s.name === n).mark;
  expect([markOf('Test Student A1'), markOf('Test Student A2'), markOf('Test Student A3')]).toEqual([100, 0, 0]);
  await shot(teacher, 'teacher-nigri-marks-sent-all-three-boys-check');
  // Pressing it again with nothing new sends nothing.
  await btn.click();
  expect(await teacherEval(() => (window as any).__nigriSent.length)).toBe(1);
  // Boy 2 finishes (his mark rises from 0% to 33%): he is flagged as changed since sending, and nothing is resent.
  await boys[1].bringToFront();
  await boys[1].locator('#questionNav button').nth(1).click(); await answer(boys[1], 'Second right');
  await expect(boys[1].locator('#qmeta')).toContainText('Question 3 of 3', { timeout: 6000 });
  await answer(boys[1], 'Third wrong A');
  await boys[1].locator('#finishBtn').click();
  await expect(boys[1].locator('#completeCard')).toBeVisible({ timeout: 15000 });
  const changed2 = liveRow('Test Student A2').locator('.nigri-changed');
  await expect(changed2).toContainText('mark changed since sending — update in Nigri?', { timeout: 20000 });
  await expect(liveRow('Test Student A1').locator('.nigri-changed')).toHaveCount(0);
  await expect(liveRow('Test Student A3').locator('.nigri-changed')).toHaveCount(0);
  await shot(teacher, 'teacher-nigri-second-boy-mark-changed-since-sending');
  await changed2.click();
  await expect(changed2).toHaveCount(0, { timeout: 15000 });
  expect(await teacherEval(() => (window as any).__nigriSent.length)).toBe(1);
  // Boy 3 finishes with the same 0%: no warning, nothing sent.
  await boys[2].bringToFront();
  await expect(boys[2].locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 6000 });   // he already answered question 1
  await answer(boys[2], 'Second wrong A'); await expect(boys[2].locator('#qmeta')).toContainText('Question 3 of 3', { timeout: 6000 });
  await answer(boys[2], 'Third wrong A'); await boys[2].locator('#finishBtn').click();
  await expect(boys[2].locator('#completeCard')).toBeVisible({ timeout: 15000 });
  await btn.click();
  expect(await teacherEval(() => (window as any).__nigriSent.length)).toBe(1);
  await expect(liveRow('Test Student A3').locator('.nigri-changed')).toHaveCount(0);
  // A changed mark: teacher adjusts boy 1's first answer after it was sent -> warning for that boy only, nothing resent.
  await teacher.evaluate(`db.ref(QROOT + '/responses/' + activeLaunchId + '/test_student_alef/0').update({ points: 0, correct: false, adjusted: true })`).catch(() => undefined);
  const changed = liveRow('Test Student A1').locator('.nigri-changed');
  await expect(changed).toContainText('mark changed since sending — update in Nigri?', { timeout: 20000 });
  await expect(liveRow('Test Student A2').locator('.nigri-changed')).toHaveCount(0);
  await shot(teacher, 'teacher-nigri-mark-changed-since-sending-warning');
  await changed.click();
  await expect(changed).toHaveCount(0, { timeout: 15000 });
  expect(await teacherEval(() => (window as any).__nigriSent.length)).toBe(1);
});

test('4. teacher-paced with a timer: Waiting for your teacher, Next moves everyone, time up locks, marks at the end', async () => {
  // End quiz one first so the boys land on the new one.
  await teacherEval(async () => { (window as any).confirm = () => true; try { await (window as any).stopLaunch(); } catch (e) { /* nothing was out */ } });
  await teacher.waitForTimeout(1500);
  const two = await giveQuiz('wqtest2', { pacing: 'teacher', change: 'no', show: 'reveal', timer: 45 });
  await teacher.locator('#giveOpenPanelBtn').click();
  for (const b of boys) await b.goto(two.link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await expect(boys[0].locator('#qmeta')).toContainText('Question 1 of 3');
  await expect(boys[0].locator('#questionNav')).toBeHidden();         // no wandering ahead in teacher-paced mode
  await expect(boys[0].locator('#qTimer')).toBeVisible({ timeout: 10000 });
  await shot(boys[0], 'boy1-teacher-paced-timer-running');
  await answer(boys[0], 'First right');
  await expect(status(boys[0])).toContainText('Waiting for your teacher', { timeout: 10000 });
  await expect(boys[0].locator('#qmeta')).toContainText('Question 1 of 3');   // he stays put
  await shot(boys[0], 'boy1-waiting-for-your-teacher');
  // Boy 2 does not answer in time: the question locks by itself, he cannot answer.
  await expect(boys[1].locator('#qTimer')).toContainText("Time's up", { timeout: 90000 });
  await expect(boys[1].locator('#submitBtn')).toBeHidden();
  await shot(boys[1], 'boy2-time-is-up-question-locked');
  await expect(teacher.locator('#liveCountdown')).toContainText('Time is up', { timeout: 20000 });
  await shot(teacher, 'teacher-timer-ran-out-question-locked');
  // Settings, "Move everyone" and "One student" sit in the page's More panel.
  if (!(await teacher.locator('#liveMore').evaluate(el => (el as HTMLDetailsElement).open))) await teacher.locator('#liveMore > summary').click();
  // Teacher presses Next for everyone: all three boys move to question 2.
  await teacher.getByRole('button', { name: /Next question for everyone/ }).click();
  for (const b of boys) await expect(b.locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 15000 });
  await shot(boys[2], 'boy3-moved-to-question-2-with-teacher-next');
  // A setting changed while the quiz is live reaches the boys: "show if right" goes to "at the end".
  const dump = async (tag: string) => console.log('STATE', tag, await teacher.evaluate('JSON.stringify({a:liveLaunch.activeQuestion,qs:liveLaunch.questionStates,s:liveLaunch.settings,t:Date.now()})'));
  await dump('after-next-1');
  await teacher.locator('#liveShow').selectOption('end');
  await dump('after-setting-change');
  await dump('before-answer-2');
  await answer(boys[0], 'Second right');
  await teacher.waitForTimeout(1500);
  await dump('after-answer-2');
  console.log('BOY1-STATE', await boys[0].evaluate('JSON.stringify({d:displayedQuestion,a:launchData.activeQuestion,qs:launchData.questionStates,skew:clockSkew,now:Date.now()})'));
  await expect(status(boys[0])).toContainText('Waiting for your teacher', { timeout: 10000 });
  await teacher.getByRole('button', { name: /Next question for everyone/ }).click();
  await expect(boys[0].locator('#qmeta')).toContainText('Question 3 of 3', { timeout: 15000 });
  await answer(boys[0], 'Third right');
  // #1118: a quiz where answers cannot be changed no longer ends by itself; the boy presses Finish after the last question.
  await expect(boys[0].locator('#finishBtn')).toBeVisible({ timeout: 15000 });
  await boys[0].locator('#finishBtn').click();
  await expect(boys[0].locator('#completeCard')).toBeVisible({ timeout: 15000 });
  await expect(boys[0].locator('#completeScore')).toContainText('3 / 3', { timeout: 15000 });
  await shot(boys[0], 'boy1-finished-score-shown-at-the-end');
  await shot(teacher, 'teacher-live-after-teacher-paced-quiz');
});
