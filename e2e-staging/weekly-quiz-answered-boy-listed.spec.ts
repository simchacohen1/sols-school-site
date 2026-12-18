import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// 18 Dec 2026, B3 ET: Berel Raichik took a quiz, his answers were saved, but the teacher dashboard never listed him,
// because the class list the dashboard used did not have his account id. This spec makes the same situation in YOUR OWN
// temporary class: a whole-class quiz whose remembered class list (expectedStudents) leaves out the second boy. That boy
// answers, and he must show on the dashboard with his name and his answer. Run it on GitHub Actions:
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="weekly-quiz-answered-boy-listed.spec.ts"
const SITE = String(process.env.FTT_WQMISS_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQMISS_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQMISS_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQMISS_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQMISS_SHOTS || path.join('staging-results', 'weekly-quiz-answered-boy-listed');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.use({ actionTimeout: 20000 });
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_WQMISS_PREVIEW, FTT_WQMISS_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = {
  title: 'Missing boy quiz', skillType: 'general', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'What is 1 + 1?', choices: ['2', '3', '4'], correctIndex: 0, skillType: 'general' },
    { q: 'What is 2 + 2?', choices: ['5', '4', '6'], correctIndex: 1, skillType: 'general' },
  ],
};

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
async function newPage(browser: Browser, label: string) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', label, String(e).slice(0, 300)));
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
async function answer(page: Page, text: string) { await page.locator('.wq-choice', { hasText: text }).first().click(); await page.locator('#submitBtn').click(); }
const liveRow = (name: string) => teacher.locator('#liveGrid tbody tr', { hasText: name });

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, 'teacher');
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser, 'boy' + (i + 1)));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q }) => { await (window as any).firebase.database().ref(root + '/quizzes/wqmiss1').set(q); }, { root: QROOT, q: QUIZ });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* page already closed */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

let link = '';
test('1. a whole-class quiz whose class list leaves out the second boy: the dashboard shows only the first', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes.wqmiss1)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId='wqmiss1';showSetupStep('assign')`);
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 30000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const l = await teacher.locator('#giveLinkBox').inputValue();
  link = SITE + new URL(l).pathname + '?launch=' + encodeURIComponent(new URL(l).searchParams.get('launch') || '') + '&class=' + CLASS;
  await teacher.locator('#giveOpenPanelBtn').click();
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  // The class list this quiz remembers has only the first boy (like Berel, whose id was not on the B3 ET list).
  // roster and activeLaunchId are the page's own top-level variables (not on window), so they are read by name.
  const firstId = String(await teacher.evaluate(`Object.keys(roster||{}).find(id=>roster[id].name===${JSON.stringify(students[0].name)})||''`));
  const launchId = String(await teacher.evaluate('activeLaunchId'));
  expect(launchId).not.toBe('');
  expect(firstId, 'the first boy is on the class roster').not.toBe('');
  await teacherEval(async ({ root, lid, id }) => { await (window as any).firebase.database().ref(root + '/launches/' + lid + '/expectedStudents').set({ [id]: true }); }, { root: QROOT, lid: launchId, id: firstId });
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(1, { timeout: 20000 });
  await expect(liveRow(students[1].name)).toHaveCount(0);
  await shot(teacher, 'teacher-before-second-boy-answers-only-first-boy-listed');
});

test('2. the left-out boy answers: he appears on the dashboard with his name and his answer', async () => {
  await boys[1].goto(link, { waitUntil: 'domcontentloaded' });
  await expect(boys[1].locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boys[1], '2');
  await shot(boys[1], 'left-out-boy-answered-question-1');
  await expect(liveRow(students[1].name)).toHaveCount(1, { timeout: 20000 });
  await expect(liveRow(students[1].name).locator('td.cell.correct')).toBeVisible({ timeout: 20000 });
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2);
  await shot(teacher, 'teacher-left-out-boy-now-listed-with-his-answer');
});
