import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A non-B3 teacher (a B5-style class, not ET/WT) opens "Student version" in Weekly Quiz. It must preview THEIR class
// (the ?class= in the link, or the class the ?launch= quiz was given to) and offer their other classes, never B3 ET / WT.
//   node scripts/staging-test-class.mjs create --name wq-prev-b5a --teacher <uid>
//   node scripts/staging-test-class.mjs create --name wq-prev-b5b --teacher <uid>
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_CLASS=TEST-WQ-PREV-B5A FTT_WQ_CLASS2=TEST-WQ-PREV-B5B \
//     FTT_STAGING_CREDENTIALS_FILE=<file> npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-preview-own-class.spec.ts --workers=1
// then delete both classes with scripts/staging-test-class.mjs delete <id>.
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const A = String(process.env.FTT_WQ_CLASS || '');
const B = String(process.env.FTT_WQ_CLASS2 || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
for (const c of [A, B]) if (c && (!/^TEST-[A-Z0-9-]+$/.test(c) || ['TEST-ALEF', 'TEST-BEIS'].includes(c))) throw new Error('Use your own temporary TEST-… classes.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-preview-own-class');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !A || !B || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_CLASS, FTT_WQ_CLASS2 and the fictional staging credentials');
test.setTimeout(5 * 60 * 1000);
test.describe.configure({ mode: 'serial' });

const QUIZ = { title: 'Preview class quiz', skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [{ q: 'Which class sees this?', choices: ['Mine', 'Other'], correctIndex: 0, skillType: 'general' }] };
let teacher: Page, launchId = '';
const shot = (name: string) => teacher.screenshot({ path: path.join(SHOTS, name + '.png') });
const bar = () => teacher.locator('#previewBar');

test.beforeAll(async ({ browser }) => {
  teacher = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  teacher.on('dialog', d => { d.accept().catch(() => undefined); });
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${A}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  await teacher.evaluate(async ({ root, quiz }) => { await (window as any).firebase.database().ref(root + '/quizzes/pvtest1').set(quiz); }, { root: 'b3Quiz/classes/' + A, quiz: QUIZ });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
});
test.afterAll(async () => {
  try { await teacher.evaluate(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => undefined); }, { root: 'b3Quiz/classes/' + A }); } catch { /* closed */ }
});

test('1. teacher gives a quiz to the B5-style class', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes["pvtest1"])`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId="pvtest1";showSetupStep('assign')`);
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 30000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(1, { timeout: 30000 });
  await teacher.locator('#giveShow').selectOption('now');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  launchId = new URL(await teacher.locator('#giveLinkBox').inputValue()).searchParams.get('launch') || '';
  expect(launchId).not.toBe('');
  await shot('01-teacher-gave-quiz-to-b5-class');
});

test('2. "Student version" from the teacher page previews the teacher\'s own class and its quiz', async () => {
  await teacher.locator('#b3ToolVersions a', { hasText: 'Student version' }).click();
  await expect(teacher).toHaveURL(/weekly-quiz\/(index\.html)?\?.*class=TEST-WQ-PREV-B5A/);
  await expect(bar()).toBeVisible({ timeout: 45000 });
  await expect(bar()).not.toContainText('B3 ET'); await expect(bar()).not.toContainText('B3 WT');
  await expect(teacher.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#noQuizCard')).toBeHidden();
  await shot('02-student-version-shows-b5-class-quiz');
});

test('3. the preview bar offers the teacher\'s other class, never ET/WT', async () => {
  await expect(bar().locator('a', { hasText: /Preview/ }).filter({ hasText: /B3 (ET|WT)/ })).toHaveCount(0);
  await expect(bar().locator(`a[href*="class=${B}"]`)).toHaveCount(1, { timeout: 30000 });
  await shot('03-preview-bar-offers-own-other-class');
  await bar().locator(`a[href*="class=${B}"]`).click();
  await expect(bar()).toContainText('students see', { timeout: 30000 });
  await expect(bar()).not.toContainText('B3 ET');
  await expect(teacher.locator('#noQuizCard')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#noQuizCard')).not.toContainText('B3 ET');
  await shot('04-other-class-has-no-quiz-yet-not-b3');
});

test('4. a link with only ?launch= (no class) opens the class the quiz was given to', async () => {
  await teacher.goto(`${SITE}/weekly-quiz/?launch=${encodeURIComponent(launchId)}`, { waitUntil: 'domcontentloaded' });
  await expect(bar()).toBeVisible({ timeout: 45000 });
  await expect(bar()).not.toContainText('B3 ET');
  await expect(teacher.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await shot('05-launch-only-link-finds-b5-class');
});
