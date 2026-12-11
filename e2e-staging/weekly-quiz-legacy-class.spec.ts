import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly Quiz for B3's own top-level class ("wt"), which keeps its quizzes, launches, answers and assignments directly under
// b3Quiz (not b3Quiz/classes/<id>). These are the database paths the real ET/WT pages use, so this is the check that matters when
// staging runs the HARDENED rules. Owner: give quiz. Boy: open it, answer, finish. Teacher: live marks and results.
// Every Firebase "permission_denied" seen in any page fails the run.
//
//   node scripts/staging-legacy-class-fixture.mjs add      (puts the fictional boy test_student_alef2 into class wt)
//   FTT_HRS_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-legacy-class.spec.ts --workers=1
//   node scripts/staging-legacy-class-fixture.mjs remove      (also when the run fails)
const SITE = String(process.env.FTT_HRS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HRS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_HRS_SHOTS || path.join('staging-results', 'weekly-quiz-legacy-class');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = (credentials?.studentAccounts || []).find(s => s.name === 'Test Student A2');
// Only the owner opens the top-level (ET/WT) Weekly Quiz teacher page; every other teacher is sent to their own class page.
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const BOY_ID = 'test_student_alef2';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_HRS_PREVIEW and the fictional staging credentials to run this');

const QUIZ_ID = 'hrstest1';
const QUIZ = {
  title: 'HRS test quiz', skillType: 'general', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'First question?', choices: ['First right', 'First wrong A', 'First wrong B'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong A', 'Second right', 'Second wrong B'], correctIndex: 1, skillType: 'general' },
    { q: 'Third question?', choices: ['Third wrong A', 'Third wrong B', 'Third right'], correctIndex: 2, skillType: 'general' },
  ],
};

const contexts: BrowserContext[] = [];
const denied: string[] = [];
let teacher: Page, boyPage: Page;
async function newPage(browser: any, label: string) {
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
  page.on('dialog', d => { console.log('DIALOG', label, d.message().slice(0, 200)); d.accept().catch(() => undefined); });
  page.on('console', m => { if (/permission_denied|PERMISSION_DENIED/.test(m.text())) denied.push(label + ': ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => { if (/permission_denied/i.test(String(e))) denied.push(label + ': ' + String(e).slice(0, 300)); });
  return page;
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(4 * 60 * 1000);
  teacher = await newPage(browser, 'teacher');
  boyPage = await newPage(browser, 'boy');
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=wt`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacher.evaluate(async ({ id, quiz }) => {
    await (window as any).firebase.database().ref('b3Quiz/quizzes/' + id).set(quiz);
  }, { id: QUIZ_ID, quiz: QUIZ });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
});
test.afterAll(async () => {
  try {
    await teacher.evaluate(async id => { const db = (window as any).firebase.database(); await db.ref('b3Quiz/quizzes/' + id).remove().catch(() => {}); }, QUIZ_ID);
  } catch { /* the fixture "remove" command also cleans up */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

let launchId = '', link = '';

test('1. teacher page lists the saved quiz and gives it (writes launch, active quiz and the boy\'s assignment)', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes[${JSON.stringify(QUIZ_ID)}])`, null, { timeout: 30000 });
  // On staging the page has no ET/WT roster of real names; give class wt exactly the one fictional boy.
  await teacher.evaluate(`CLASS_ROSTERS.wt={label:'B3 WT',students:[${JSON.stringify(BOY_ID)}]};roster[${JSON.stringify(BOY_ID)}]={name:'Test Student A2'};giveRosterCache={};`);
  await teacher.evaluate(`showTab('setup');currentQuizId=${JSON.stringify(QUIZ_ID)};showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(1, { timeout: 30000 });
  await teacher.locator('#givePacing').selectOption('self');
  await teacher.locator('#giveChange').selectOption('finish');
  await teacher.locator('#giveShow').selectOption('now');
  await shot(teacher, 'teacher-give-quiz-screen-wt');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveMsg')).toContainText('Given to', { timeout: 15000 });
  const raw = await teacher.locator('#giveLinkBox').inputValue();
  launchId = new URL(raw).searchParams.get('launch') || '';
  expect(launchId).not.toBe('');
  link = SITE + new URL(raw).pathname + '?launch=' + encodeURIComponent(launchId);
  await shot(teacher, 'teacher-quiz-given-link-shown');
  // The teacher can read back what was written (the page's own listeners).
  await teacher.waitForFunction(`!!allLaunches[${JSON.stringify(launchId)}]`, null, { timeout: 30000 });
});

test('2. the boy signs in to class WT, opens the quiz, answers all three, finishes', async () => {
  await boyPage.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boyPage.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await boyPage.locator('#studentNameInput').fill(boy!.name);
  await boyPage.locator('#classPinInput').fill(boy!.passcode);
  await boyPage.locator('#studentSignInBtn').click();
  const pick = boyPage.getByRole('button', { name: /^(B3 )?WT$/i });
  await pick.or(boyPage.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) { await shot(boyPage, 'boy-which-class-screen'); await pick.click(); }
  await expect(boyPage.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await boyPage.goto(link, { waitUntil: 'domcontentloaded' });
  await expect(boyPage.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await shot(boyPage, 'boy-quiz-open-first-question');
  const answer = async (text: string) => { await boyPage.locator('.wq-choice', { hasText: text }).first().click(); await boyPage.locator('#submitBtn').click(); };
  await answer('First right');
  await expect(boyPage.locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 10000 });
  await answer('Second wrong A');
  await expect(boyPage.locator('#qmeta')).toContainText('Question 3 of 3', { timeout: 10000 });
  await answer('Third right');
  await expect(boyPage.locator('#finishBtn')).toBeVisible({ timeout: 15000 });
  await shot(boyPage, 'boy-all-answered-finish-button');
  await boyPage.locator('#finishBtn').click();
  await expect(boyPage.locator('#completeCard')).toBeVisible({ timeout: 15000 });
  await shot(boyPage, 'boy-quiz-finished');
});

test('3. the boy\'s own saves: own assignment readable, own practice attempt saved, other boys\' data not readable', async () => {
  const probe = await boyPage.evaluate(async id => {
    const db = (window as any).firebase.database(); const out: any = {};
    const tryRead = async (k: string, p: string) => { try { const s = await db.ref(p).once('value'); out[k] = 'read:' + (s.exists() ? 'data' : 'empty'); } catch (e: any) { out[k] = 'denied'; } };
    await tryRead('ownAssignment', 'b3Quiz/settings/studentAssignments/' + id);
    await tryRead('ownActiveLaunch', 'b3Quiz/settings/studentActiveLaunch/' + id);
    await tryRead('classActiveLaunch', 'b3Quiz/settings/activeLaunchByClass/wt');
    await tryRead('otherAssignment', 'b3Quiz/settings/studentAssignments/some_other_boy');
    await tryRead('allAssignments', 'b3Quiz/settings/studentAssignments');
    try { await db.ref('b3Quiz/practiceAttempts/' + id).push({ at: Date.now(), score: 1, total: 1, quizTitle: 'HRS probe' }); out.ownPracticeSave = 'saved'; } catch (e: any) { out.ownPracticeSave = 'denied'; }
    return out;
  }, BOY_ID);
  console.log('BOY PROBE', JSON.stringify(probe));
  expect(probe.ownAssignment).toMatch(/^read:/);
  expect(probe.ownActiveLaunch).toMatch(/^read:/);
  expect(probe.ownPracticeSave).toBe('saved');
  expect(probe.otherAssignment).toBe('denied');
  expect(probe.allAssignments).toBe('denied');
});

test('4. teacher sees the boy\'s answers and result, then ends the quiz', async () => {
  await teacher.evaluate(`liveClassId='wt';selectedRunId=${JSON.stringify(launchId)};showTab('live');syncLive()`);
  await expect(teacher.locator('#liveGrid')).toContainText(/Test Student A2|test_student_alef2/, { timeout: 30000 });
  await shot(teacher, 'teacher-live-grid-shows-the-boy');
  await teacher.evaluate('stopLaunch().catch(() => {})');   // the page throws after the write when its own listener has already cleared the live run (same on live rules)
  await teacher.waitForFunction(`allLaunches[${JSON.stringify(launchId)}] && allLaunches[${JSON.stringify(launchId)}].endedAt`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('results');openResultsLaunch(${JSON.stringify(launchId)})`);
  // 2 of 3 right (first and third right, second wrong) = 67%
  await expect(teacher.locator('#resultsTable tbody tr', { hasText: /Test Student A2|test_student_alef2/ })).toContainText('67%', { timeout: 30000 });
  await shot(teacher, 'teacher-results-boy-scored-67-percent');
});

test('5. no permission-denied error appeared in any page during the whole run', async () => {
  console.log('DENIED COUNT', denied.length);
  expect(denied, denied.join('\n')).toEqual([]);
});
