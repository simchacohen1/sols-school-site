import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly Quiz must list the boys of a class named "testing" even though their names say "Test". Run on a staging PREVIEW:
//   node scripts/staging-roster-test-class.mjs create wqtmp-roster --teacher <teacher.alef uid> --student test_student_alef --student test_student_alef2
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_ROSTER_CLASS=wqtmp-roster FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-roster.spec.ts --workers=1
//   node scripts/staging-roster-test-class.mjs delete wqtmp-roster
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQ_ROSTER_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && !/^wqtmp-[a-z0-9-]+$/.test(CLASS)) throw new Error('FTT_WQ_ROSTER_CLASS must be your own temporary wqtmp-… class.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-roster');
fs.mkdirSync(SHOTS, { recursive: true });
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_ROSTER_CLASS and the fictional staging credentials');

test('class "testing": Give step and Quiz control list the test boys', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 } });
  const page = await ctx.newPage();
  await signInAdult(page, teacherAccount!, SITE);
  await page.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  await page.evaluate(async root => {
    await (window as any).firebase.database().ref(root + '/quizzes/rostertest').set({ title: 'Roster check', skillType: 'general', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
      questions: [{ q: 'One?', choices: ['Right', 'Wrong'], correctIndex: 0, skillType: 'general' }] });
  }, 'b3Quiz/classes/' + CLASS);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(`!!(quizzes && quizzes['rostertest'])`, null, { timeout: 30000 });
  await page.evaluate(`showTab('setup');currentQuizId='rostertest';showSetupStep('assign')`);
  await expect(page.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
  await expect(page.locator('#giveStudents')).toContainText('Test Student A1');
  await expect(page.locator('#giveStudents')).toContainText('Test Student A2');
  await expect(page.locator('#giveStudents')).not.toContainText('No students are in this class yet');
  await page.screenshot({ path: path.join(SHOTS, '01-give-step-lists-both-test-boys.png') });
  await page.locator('#giveBtn').click();
  await expect(page.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#giveMsg')).toContainText('2 students');
  await page.evaluate(`showTab('live');syncLive()`);
  await expect(page.locator('#liveGrid')).toContainText('Test Student A1', { timeout: 30000 });
  await expect(page.locator('#liveGrid')).toContainText('Test Student A2');
  await page.screenshot({ path: path.join(SHOTS, '02-quiz-control-lists-both-test-boys.png') });
  await ctx.close();
});
