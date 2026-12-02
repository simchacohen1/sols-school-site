import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly Quiz improvements on a staging PREVIEW channel, with a teacher and two fictional boys in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name wq-live-marks --student <id> --student <id> --teacher <uid>
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_CLASS=TEST-WQ-LIVE-MARKS FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-live-marks.spec.ts --workers=1
// then delete the class again. Nigri is replaced by an in-page stand-in (staging cannot reach Nigri), so nothing real is ever sent.
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQ_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQ_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-live-marks');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = (title: string) => ({
  title, skillType: 'general', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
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
  await expect(teacher.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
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
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q1, q2 }) => {
    const db = (window as any).firebase.database();
    await db.ref(root + '/quizzes/wqtest1').set(q1); await db.ref(root + '/quizzes/wqtest2').set(q2);
  }, { root: QROOT, q1: QUIZ('Live marks quiz one'), q2: QUIZ('Live marks quiz two') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  // Remove what this run wrote (the temporary class itself is deleted by the caller with scripts/staging-test-class.mjs).
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* the caller also cleans up */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});


const idOf = (name: string) => teacher.evaluate(`Object.keys(roster).find(k => roster[k] && roster[k].name === ${JSON.stringify(name)}) || ''`) as Promise<string>;
const markCell = (name: string) => liveRow(name).locator('td.live-mark');
let one: { id: string; link: string };

test('1. mark is worked out as he goes, before anyone finishes', async () => {
  one = await giveQuiz('wqtest1', { pacing: 'self', change: 'finish', show: 'now', timer: 0 });
  await teacher.locator('#giveOpenPanelBtn').click();
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  for (const b of boys) await b.goto(one.link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boys[0], 'First right');
  await answer(boys[1], 'First wrong A');
  await expect(markCell(students[0].name)).toContainText('(33%)', { timeout: 20000 });
  await expect(markCell(students[0].name)).toContainText('so far');
  await expect(markCell(students[1].name)).toContainText('(0%)');
  await expect(markCell(students[0].name)).toHaveAttribute('data-final', '0');
  await shot(teacher, 'teacher-live-marks-so-far-after-one-answer-each');
  await expect(boys[0].locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 8000 });
  await answer(boys[0], 'Second right');
  await expect(markCell(students[0].name)).toContainText('(67%)', { timeout: 20000 });
  await shot(teacher, 'teacher-live-mark-updates-with-every-answer');
});

test('2. Send to Nigri works before the boy finishes, as a so-far mark', async () => {
  const btn = teacher.locator('#nigriMarksBtn');
  await expect(btn).toBeEnabled({ timeout: 20000 });
  await btn.click();
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('Sent 2 marks', { timeout: 25000 });
  const sent = await teacherEval(() => (window as any).__nigriSent);
  expect(sent.length).toBe(1);
  expect(sent[0].students.map((s: any) => s.mark).sort((a: number, b: number) => a - b)).toEqual([0, 67]);
  await expect(liveRow(students[0].name).locator('.nigri-sent')).toBeVisible();
  await shot(teacher, 'teacher-nigri-sent-so-far-marks-before-finish');
});

test('3. a pending answer counts 0, shows as pending, and the mark updates once marked', async () => {
  const id = await idOf(students[1].name);
  expect(id).not.toBe('');
  await teacherEval(async ({ root, lid, sid, name }) => {
    await (window as any).firebase.database().ref(root + '/responses/' + lid + '/' + sid + '/1').set({ type: 'mc', choiceIndex: -1, points: 0, correct: false, pending: true, name, submittedAt: Date.now() });
  }, { root: QROOT, lid: one.id, sid: id, name: students[1].name });
  await expect(markCell(students[1].name)).toContainText('1 pending', { timeout: 20000 });
  await expect(markCell(students[1].name)).toContainText('(0%)');
  await expect(liveRow(students[1].name).locator('td.cell').nth(1)).toHaveClass(/pending/);
  await shot(teacher, 'teacher-pending-answer-counts-zero-and-shows-pending');
  await liveRow(students[1].name).locator('td.cell').nth(1).click();
  await teacher.getByRole('button', { name: 'Mark Correct' }).click();
  await expect(markCell(students[1].name)).toContainText('(33%)', { timeout: 20000 });
  await expect(markCell(students[1].name)).not.toContainText('pending');
  await shot(teacher, 'teacher-marked-pending-answer-mark-updated');
});

test('4. Finish quiz button appears after the last question; the mark becomes final; sent mark is flagged as changed', async () => {
  await expect(boys[0].locator('#finishBtn')).toBeHidden();
  await answer(boys[0], 'Third right');
  await expect(boys[0].locator('#finishBtn')).toBeVisible({ timeout: 15000 });
  await expect(boys[0].locator('#completeCard')).toBeHidden();
  await shot(boys[0], 'boy1-finish-quiz-button-after-last-question');
  await boys[0].locator('#finishBtn').click();
  await expect(boys[0].locator('#completeCard')).toBeVisible({ timeout: 15000 });
  await expect(markCell(students[0].name)).toHaveAttribute('data-final', '1', { timeout: 20000 });
  await expect(markCell(students[0].name)).toContainText('(100%)');
  await expect(markCell(students[0].name)).not.toContainText('so far');
  await expect(liveRow(students[0].name).locator('.nigri-changed')).toBeVisible({ timeout: 10000 });
  await shot(teacher, 'teacher-finish-makes-mark-final-and-warns-sent-mark-changed');
});

test('5. teacher ends the quiz: a boy who never pressed Finish still has a score', async () => {
  await expect(markCell(students[1].name)).toHaveAttribute('data-final', '0');
  await teacher.evaluate('stopLaunch()');
  await teacher.waitForFunction(`allLaunches[${JSON.stringify(one.id)}] && allLaunches[${JSON.stringify(one.id)}].endedAt`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('results');openResultsLaunch(${JSON.stringify(one.id)})`);
  await expect(teacher.locator('#resultsTable tbody tr', { hasText: students[1].name })).toContainText('33%', { timeout: 20000 });
  await shot(teacher, 'teacher-results-ended-quiz-unfinished-boy-has-score');
});

test('6. "Answers cannot be changed" quiz: no auto-finish, Finish button after the last question', async () => {
  const two = await giveQuiz('wqtest2', { pacing: 'self', change: 'no', show: 'now', timer: 0 });
  await boys[0].goto(two.link, { waitUntil: 'domcontentloaded' });
  await expect(boys[0].locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boys[0], 'First right');
  await expect(boys[0].locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 8000 });
  await answer(boys[0], 'Second right');
  await expect(boys[0].locator('#qmeta')).toContainText('Question 3 of 3', { timeout: 8000 });
  await answer(boys[0], 'Third right');
  await expect(boys[0].locator('#finishBtn')).toBeVisible({ timeout: 15000 });
  await expect(boys[0].locator('#completeCard')).toBeHidden();
  await shot(boys[0], 'boy1-no-change-quiz-finish-button-not-auto-finished');
  await boys[0].locator('#finishBtn').click();
  await expect(boys[0].locator('#completeCard')).toBeVisible({ timeout: 15000 });
  await shot(boys[0], 'boy1-no-change-quiz-finished-by-button');
});
