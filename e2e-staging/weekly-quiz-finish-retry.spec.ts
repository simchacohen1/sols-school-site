import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// "Finish quiz" must never fail silently. On a staging PREVIEW channel, with a teacher and one fictional boy in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name wq-finish-retry --student <id> --teacher <uid>
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_CLASS=TEST-WQ-FINISH-RETRY FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-finish-retry.spec.ts --workers=1
// then delete the class again.
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQ_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQ_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-finish-retry');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
// The boy comes from scripts/staging-stability-boys.mjs (--out file kept outside the repo, never committed).
const boysFile = process.env.FTT_WQ_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_WQ_BOYS, 'utf8')) : null;
const students: { name: string; passcode: string }[] = (boysFile?.boys || []).slice(0, 1);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 1 || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = (title: string) => ({
  title, skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'First question?', choices: ['First right', 'First wrong'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong', 'Second right'], correctIndex: 1, skillType: 'general' },
  ],
});

const contexts: BrowserContext[] = [];
let teacher: Page, boy: Page;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { d.accept().catch(() => undefined); });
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
const choice = (page: Page, text: string) => page.locator('.wq-choice', { hasText: text }).first();
async function answer(page: Page, text: string) { await choice(page, text).click(); await page.locator('#submitBtn').click(); }
// Completions written for THIS run's quiz only (a leftover from an earlier run must not count).
const completionCount = () => teacherEval(async ({ root, lid }) => {
  const s = await (window as any).firebase.database().ref(root + '/completions/' + lid).once('value');
  return Object.keys(s.val() || {}).length;
}, { root: QROOT, lid: launchId });

async function giveQuiz(quizId: string) {
  await teacher.waitForFunction(`!!(quizzes && quizzes[${JSON.stringify(quizId)}])`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId=${JSON.stringify(quizId)};showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await teacher.locator('#givePacing').selectOption('self');
  await teacher.locator('#giveChange').selectOption('finish');
  await teacher.locator('#giveShow').selectOption('now');
  await teacher.locator('#giveTimer').selectOption('0');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = new URL(await teacher.locator('#giveLinkBox').inputValue());
  const id = link.searchParams.get('launch') || '';
  expect(id).not.toBe('');
  return SITE + link.pathname + '?launch=' + encodeURIComponent(id) + (link.searchParams.get('class') ? '&class=' + CLASS : '');
}

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser); boy = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q }) => { await (window as any).firebase.database().ref(root + '/quizzes/wqfin1').set(q); }, { root: QROOT, q: QUIZ('Finish retry quiz') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  await signInStudent(boy, students[0]);
});
test.afterAll(async () => {
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* the caller also cleans up */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

let launchId = '';
const isComplete = (req: { postData(): string | null }) => /"action"\s*:\s*"complete"/.test(req.postData() || '');

test('1. offline press: retry message shows, answers stay safe, the next press finishes', async () => {
  const link = await giveQuiz('wqfin1');
  launchId = new URL(link).searchParams.get('launch') || '';
  await boy.goto(link, { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boy, 'First right');
  await expect(boy.locator('#qmeta')).toContainText('Question 2 of 2', { timeout: 8000 });
  await answer(boy, 'Second right');
  await expect(boy.locator('#finishBtn')).toBeVisible({ timeout: 15000 });
  let blocked = 0;
  await boy.route(/weeklyquizstudent/i, route => { if (isComplete(route.request())) { blocked++; return route.abort('internetdisconnected'); } return route.continue(); });
  await boy.locator('#finishBtn').click();
  await expect(boy.locator('#finishNote')).toContainText("didn't finish saving", { timeout: 15000 });
  await expect(boy.locator('#finishNote')).toContainText('Press Finish quiz again');
  await expect(boy.locator('#finishBtn')).toBeVisible();
  await expect(boy.locator('#finishBtn')).toBeEnabled();
  await expect(boy.locator('#completeCard')).toBeHidden();
  expect(blocked).toBe(1);
  await shot(boy, 'boy-finish-failed-retry-message-shown');
  expect(await completionCount()).toBe(0);
  await boy.unroute(/weeklyquizstudent/i);
  await boy.locator('#finishBtn').click();
  await expect(boy.locator('#completeCard')).toBeVisible({ timeout: 20000 });
  expect(await completionCount()).toBe(1);
  await shot(boy, 'boy-second-press-quiz-finished');
});

test('2. reply lost after the server saved: the retry counts as success and there is still one attempt', async () => {
  // A second boy-less path: reload the finished quiz; "complete" again is answered "already completed" and must not be shown as an error.
  await boy.reload({ waitUntil: 'domcontentloaded' });
  await boy.waitForFunction(`typeof callStudentQuiz==='function'&&!!myStudentId&&!!myClassId`, null, { timeout: 45000 });
  const lid = launchId;
  // The server answers a second "complete" with ok + alreadyCompleted (or a 409 "already"): both must read as success.
  const r = await boy.evaluate(`callStudentQuiz('complete',{launchId:${JSON.stringify(lid)}}).then(r=>({ok:r&&r.ok,already:!!(r&&r.alreadyCompleted)}),e=>({err:e.status+' '+e.message}))`) as any;
  console.log('second complete call ->', JSON.stringify(r));
  expect(r.err === undefined || /already/i.test(r.err)).toBeTruthy();
  await boy.evaluate(`activeLaunchId=${JSON.stringify(lid)}`);
  const ok = await boy.evaluate(`markCompletion()`);
  expect(ok).toBe(true);
  expect(await completionCount()).toBe(1);
  await shot(boy, 'boy-already-saved-counts-as-success-one-attempt');
});
