import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A boy in two classes (like B5 ET Morning and B5 ET Afternoon) signs in to one and is given a quiz in the OTHER. On a staging PREVIEW channel,
// with a teacher and fictional boys in YOUR OWN two temporary classes (the same boy in both, a second boy only in the morning one):
//   node scripts/staging-test-class.mjs create --name mc-afternoon --student test_student_alef --teacher <uid>
//   node scripts/staging-test-class.mjs create --name mc-morning --student test_student_alef --student test_student_alef2 --teacher <uid>
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_CLASS=TEST-MC-AFTERNOON FTT_WQ_CLASS2=TEST-MC-MORNING \
//     FTT_STAGING_CREDENTIALS_FILE=<file> npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-two-classes.spec.ts --workers=1
// then delete both classes again. The staging quiz function must have the same change as the preview page.
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const AFT = String(process.env.FTT_WQ_CLASS || '');      // the class the quiz is given to
const MOR = String(process.env.FTT_WQ_CLASS2 || '');     // the class the boy signs in to
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
for (const c of [AFT, MOR]) if (c && (!/^TEST-[A-Z0-9-]+$/.test(c) || ['TEST-ALEF', 'TEST-BEIS'].includes(c))) throw new Error('Use your own temporary TEST-… classes, never the shared fixtures.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-two-classes');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const both = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && /A1$/.test(s.name));      // in both classes
const morningOnly = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && /A2$/.test(s.name));
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !AFT || !MOR || !both || !morningOnly || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_CLASS, FTT_WQ_CLASS2 and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + AFT;
const MROOT = 'b3Quiz/classes/' + MOR;
const QUIZ = (title: string) => ({
  title, skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'First question?', choices: ['First right', 'First wrong A'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong A', 'Second right'], correctIndex: 1, skillType: 'general' },
  ],
});

const contexts: BrowserContext[] = [];
let teacher: Page;
async function newPage(browser: Browser, label: string) {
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
  page.on('response', async r => {
    if (!/weeklyquizstudent/i.test(r.url()) || r.status() < 400) return;
    try { console.log('REFUSED', label, r.status(), (r.request().postData() || '').slice(0, 140), (await r.text()).slice(0, 100)); } catch { /* page closing */ }
  });
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', label, String(e).slice(0, 300)));
  return page;
}
// Sign in and, as the boy is in two classes, choose which one he is going to (always the MORNING one here).
async function signInAs(page: Page, student: { name: string; passcode: string }, classSlug: string) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: new RegExp('Temp Test ' + classSlug, 'i') });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const teacherEval = <T,>(fn: (a: any) => T | Promise<T>, arg?: any) => teacher.evaluate(fn as any, arg) as Promise<T>;
const choice = (page: Page, text: string) => page.locator('.wq-choice', { hasText: text }).first();
async function answer(page: Page, text: string) { await choice(page, text).click(); await page.locator('#submitBtn').click(); }

let launchId = '', linkWithClass = '', linkWithoutClass = '';

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, 'teacher');
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${AFT}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, quiz }) => { await (window as any).firebase.database().ref(root + '/quizzes/mctest1').set(quiz); }, { root: QROOT, quiz: QUIZ('Afternoon quiz for a two-class boy') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
});
test.afterAll(async () => {
  // Remove what this run wrote; the temporary classes themselves are deleted by the caller with scripts/staging-test-class.mjs.
  for (const root of [QROOT, MROOT]) {
    try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => undefined); }, { root }); } catch { /* the page may be closed */ }
  }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('1. the teacher gives a quiz to the AFTERNOON class', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes["mctest1"])`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId="mctest1";showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(1, { timeout: 30000 });       // only the two-class boy is in the afternoon class
  await teacher.locator('#givePacing').selectOption('self');
  await teacher.locator('#giveChange').selectOption('finish');
  await teacher.locator('#giveShow').selectOption('now');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = new URL(await teacher.locator('#giveLinkBox').inputValue());
  launchId = link.searchParams.get('launch') || '';
  expect(launchId).not.toBe('');
  linkWithClass = `${SITE}/weekly-quiz/?launch=${encodeURIComponent(launchId)}&class=${AFT}`;
  linkWithoutClass = `${SITE}/weekly-quiz/?launch=${encodeURIComponent(launchId)}`;
  await shot(teacher, 'teacher-gave-afternoon-quiz');
});

test('2. the boy signed in as MORNING opens the afternoon quiz link: it opens, no "different class"', async ({ browser }) => {
  const boy = await newPage(browser, 'boy-with-class-link');
  await signInAs(boy, both!, MOR.slice(5));
  await shot(boy, 'boy-signed-in-as-morning');
  await boy.goto(linkWithClass, { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await expect(boy.locator('#quizErrorCard')).toBeHidden();
  await expect(boy.locator('#qmeta')).toContainText('Question 1 of 2');
  await shot(boy, 'boy-opened-afternoon-quiz-from-morning');
  await answer(boy, 'First right');
  await expect(boy.locator('#answerStatus')).not.toHaveText('', { timeout: 15000 });
  // The answer went to the AFTERNOON class's records, nothing to the morning class's.
  const saved = await teacherEval(async ({ root, id }) => (await (window as any).firebase.database().ref(root + '/responses/' + id).once('value')).val(), { root: QROOT, id: launchId });
  expect(JSON.stringify(saved || {})).toContain('"choiceIndex":0');
  const stray = await teacherEval(async ({ root, id }) => (await (window as any).firebase.database().ref(root + '/responses/' + id).once('value')).val(), { root: MROOT, id: launchId });
  expect(stray).toBeNull();
});

test('3. the same link WITHOUT the class in it (like an ET / WT link) also opens, by trying his other class', async ({ browser }) => {
  const boy = await newPage(browser, 'boy-without-class-link');
  await signInAs(boy, both!, MOR.slice(5));
  await boy.goto(linkWithoutClass, { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#quizCard')).toBeVisible({ timeout: 60000 });
  await expect(boy.locator('#quizErrorCard')).toBeHidden();
  await shot(boy, 'boy-opened-link-without-class');
});

test('4. My Quizzes shows the afternoon quiz to the boy signed in as morning, and opening it works', async ({ browser }) => {
  const boy = await newPage(browser, 'boy-my-quizzes');
  await signInAs(boy, both!, MOR.slice(5));
  await boy.goto(`${SITE}/weekly-quiz/`, { waitUntil: 'domcontentloaded' });
  const row = boy.locator('#assignedList .assigned-row[data-launch="' + launchId + '"]');           // this run's quiz (an earlier run may have left another)
  await expect(row).toBeVisible({ timeout: 60000 });
  await shot(boy, 'boy-my-quizzes-lists-afternoon-quiz');
  // It is his only open quiz, so it may already have opened by itself (switching him to the afternoon class); otherwise he taps it.
  const opened = await expect(row).toHaveClass(/current/, { timeout: 15000 }).then(() => true, () => false);
  if (!opened) await row.getByRole('button').click();
  await expect(row).toHaveClass(/current/, { timeout: 45000 });
  await expect(boy.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await expect(boy.locator('#quizErrorCard')).toBeHidden();
  await expect(boy.locator('#qmeta')).toContainText('Question 1 of 2');
  await shot(boy, 'boy-opened-afternoon-quiz-from-my-quizzes');
});

test('5. he finishes it: the mark is saved in the afternoon class', async ({ browser }) => {
  const boy = await newPage(browser, 'boy-finishes');
  await signInAs(boy, both!, MOR.slice(5));
  await boy.goto(linkWithClass, { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await boy.locator('#questionNav button').nth(1).click();
  await answer(boy, 'Second right');
  await boy.locator('#finishBtn').click();
  await expect(boy.locator('#completeCard')).toBeVisible({ timeout: 20000 });
  await shot(boy, 'boy-finished-afternoon-quiz');
  const done = await teacherEval(async ({ root, id }) => (await (window as any).firebase.database().ref(root + '/completions/' + id).once('value')).val(), { root: QROOT, id: launchId });
  expect(Object.keys(done || {}).length).toBe(1);
  const stray = await teacherEval(async ({ root, id }) => (await (window as any).firebase.database().ref(root + '/completions/' + id).once('value')).val(), { root: MROOT, id: launchId });
  expect(stray).toBeNull();
});

test('6. a boy who is really NOT in the afternoon class is still refused', async ({ browser }) => {
  const boy = await newPage(browser, 'boy-not-in-class');
  await signInAs(boy, morningOnly!, MOR.slice(5));
  await boy.goto(linkWithClass, { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#quizErrorCard')).toBeVisible({ timeout: 45000 });
  await expect(boy.locator('#quizErrorTitle')).toContainText('different class');
  await expect(boy.locator('#quizCard')).toBeHidden();
  await shot(boy, 'boy-not-in-class-is-refused');
});
