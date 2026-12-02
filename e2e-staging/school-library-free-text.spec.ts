import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Free Text grading of imported library quizzes, by a fictional student on a staging preview channel.
// A key like "head, top, beginning" accepts ANY one meaning ("Top"), one letter off earns half ("begining"), a wrong word earns nothing ("foot").
// Needs the staging library quiz "zz-free-text-test" (4 Free Text questions) and the fictional credentials.
//   FTT_LIBRARY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_LIBRARY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LIBRARY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LIBRARY_SHOTS || path.join('staging-results', 'school-library-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const alef = creds?.adultAccounts.find(a => a.classId === 'TEST-ALEF' && a.role === 'teacher');
const kid = creds?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !alef || !kid, 'Needs FTT_LIBRARY_PREVIEW and the fictional staging credentials file.');
test.setTimeout(5 * 60 * 1000);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, 'free-text-' + name + '.png') });

test('Free Text: any listed meaning, one letter off is half, wrong is zero', async ({ browser }) => {
  const ctxA = await browser.newContext({ viewport: { width: 1300, height: 950 } });
  const A = await ctxA.newPage();
  await A.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await A.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await A.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, alef!);
  await A.goto(SITE + '/weekly-quiz/teacher.html?class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
  await expect(A.locator('#mainContent')).not.toHaveClass(/hidden/, { timeout: 60000 });
  await A.locator('#tabSetup').click();
  await A.locator('#quizTabLibrary').click();
  await A.locator('#quizSearch').fill('ZZ Free Text grading test');
  await A.locator('.lib-item', { hasText: 'ZZ Free Text grading test' }).getByRole('button', { name: /^Give to class/ }).click();
  await expect(A.locator('#stepAssign')).toBeVisible({ timeout: 20000 });
  await A.locator('#giveClassPicker').getByRole('button', { name: 'Test Class Alef' }).click();
  await A.locator('#giveBtn').click();
  await expect(A.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = await A.locator('#giveLinkBox').inputValue();
  const launchId = new URL(link).searchParams.get('launch') || new URL(link).searchParams.get('l') || '';

  const ctxS = await browser.newContext({ viewport: { width: 900, height: 900 } });
  const S = await ctxS.newPage();
  await S.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(S.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await S.locator('#studentNameInput').fill(kid!.name);
  await S.locator('#classPinInput').fill(kid!.passcode);
  await S.locator('#studentSignInBtn').click();
  await S.getByRole('button', { name: 'Test Class Alef', exact: true }).click({ timeout: 45000 });
  await expect(S.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await S.goto(SITE + link.replace(/^https?:\/\/[^/]+/, ''), { waitUntil: 'domcontentloaded' });

  const typed = ['Top', 'begining', 'foot', 'Read'];
  for (let i = 0; i < typed.length; i++) {
    await expect(S.locator('input.wq-gap').first()).toBeVisible({ timeout: 60000 });
    await expect(S.locator('body')).toContainText('Question ' + (i + 1) + ' of 4');
    await S.locator('input.wq-gap').first().fill(typed[i]);
    if (i === 0) await shot(S, '1-student-types-Top');
    await S.locator('#submitBtn').click();
    await S.waitForTimeout(2500);
    await expect(S.locator('body')).toContainText('Answer recorded', { timeout: 20000 });
    if (i < typed.length - 1) await S.getByRole('button', { name: String(i + 2), exact: true }).click();
  }
  await shot(S, '2-student-finished');

  // The teacher reads each saved answer's points.
  const points = await A.evaluate(async () => {
    const db = (window as any).firebase.database();
    const launches = (await db.ref('b3Quiz/classes/TEST-ALEF/launches').orderByChild('createdAt').limitToLast(1).once('value')).val() || {};
    const id = Object.keys(launches)[0];
    const resp = (await db.ref('b3Quiz/classes/TEST-ALEF/responses/' + id).once('value')).val() || {};
    const sid = Object.keys(resp)[0];
    const r = resp[sid] || {};
    return { title: launches[id].quizSnapshot.title, pts: [0, 1, 2, 3].map(k => (r[k] ? r[k].points : null)) };
  });
  expect(points.title).toBe('ZZ Free Text grading test');
  expect(points.pts).toEqual([1, 0.5, 0, 1]);
  await ctxA.close(); await ctxS.close();
});
