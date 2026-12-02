import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Weekly Quiz School Library, on a preview channel of fun-torah-tools-staging with fictional accounts only:
// two fictional teachers (Alef, Beis), the fictional owner, and one fictional student.
//   FTT_LIBRARY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
// The staging library must already hold the imported B6 quizzes (scripts/classtime-to-school-library.py).
const SITE = String(process.env.FTT_LIBRARY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LIBRARY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LIBRARY_SHOTS || path.join('staging-results', 'school-library-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const alef = creds?.adultAccounts.find(a => a.classId === 'TEST-ALEF' && a.role === 'teacher');
const beis = creds?.adultAccounts.find(a => a.classId === 'TEST-BEIS' && a.role === 'teacher');
const owner = creds?.adultAccounts.find(a => a.role === 'owner');
const kid = creds?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !alef || !beis || !owner || !kid, 'Needs FTT_LIBRARY_PREVIEW and the fictional staging credentials file.');
test.setTimeout(10 * 60 * 1000);

const RUN = Date.now().toString(36);
const T_LIB = 'Alef shared ' + RUN, T_COPY = 'Alef copy ' + RUN;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png'), fullPage: false }); };

async function openTeacher(ctx: BrowserContext, who: { email: string; password: string }, classId: string | null) {
  const page = await ctx.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, who);
  await page.goto(SITE + '/weekly-quiz/teacher.html' + (classId ? '?class=' + classId : ''), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#mainContent')).not.toHaveClass(/hidden/, { timeout: 60000 });
  await page.locator('#tabSetup').click();
  return page;
}
const libCards = (page: Page) => page.locator('.lib-item');
const card = (page: Page, text: string) => page.locator('.lib-item', { hasText: text }).first();
async function openLibrary(page: Page) {
  await page.locator('#quizTabLibrary').click();
  await expect(libCards(page).first()).toBeVisible({ timeout: 30000 });
}
const libraryRecord = (page: Page, id: string) => page.evaluate(async i => (await (window as any).firebase.database().ref('b3Quiz/library/' + i).once('value')).val(), id);

test('School Library: two teachers, owner and a student', async ({ browser }) => {
  const ctxA = await browser.newContext({ viewport: { width: 1300, height: 950 } });
  const ctxB = await browser.newContext({ viewport: { width: 1300, height: 950 } });
  const ctxO = await browser.newContext({ viewport: { width: 1300, height: 950 } });
  const ctxS = await browser.newContext({ viewport: { width: 900, height: 900 } });
  const pageErrors: string[] = [];
  const A = await openTeacher(ctxA, alef!, 'TEST-ALEF');
  A.on('pageerror', e => pageErrors.push(String(e.message)));

  // 1. Browse, filter, search
  await openLibrary(A);
  await expect(A.locator('.lib-count')).toContainText(/of (2[89]|[3-9]\d) /);
  await shot(A, 'teacher-alef-school-library-all-28-quizzes');
  await A.locator('#libFilterGrade').selectOption('B6');
  await A.locator('#libFilterCls').selectOption('ET');
  await A.locator('#libFilterWeek').selectOption('21');
  await expect(libCards(A)).toHaveCount(1);
  await expect(libCards(A).first()).toContainText('B6 ET Shorashim – Week 21');
  await shot(A, 'filter-grade-B6-class-ET-week-21');
  await A.getByRole('button', { name: 'Clear filters' }).click();
  await A.locator('#quizSearch').fill('week 5');
  await expect(card(A, 'ET1 Shorashim – Week 5')).toBeVisible();
  await expect(libCards(A).first()).toContainText('Week 5');
  await shot(A, 'search-week-5');
  await A.locator('#quizSearch').fill('');
  await A.getByRole('button', { name: 'Clear filters' }).click();

  // 2. A quiz with a missing answer is flagged and cannot be given as it is
  await A.locator('#quizSearch').fill('ET1 Shorashim – Week 4');
  const flagged = card(A, 'B6 ET1 Shorashim – Week 4');
  await expect(flagged).toContainText('need an answer');
  await flagged.getByRole('button', { name: /^Give to class/ }).click();
  await expect(A.locator('#libraryMsg')).toContainText('no saved answer');
  await shot(A, 'flagged-quiz-cannot-be-given-until-answers-added');

  // 3. Copy to my quizzes (the library copy stays unchanged)
  const before = await libraryRecord(A, 'b6-et-shorashim-wk11');
  await A.locator('#quizSearch').fill('ET Shorashim – Week 11');
  await card(A, 'B6 ET Shorashim – Week 11').getByRole('button', { name: /^Copy to my quizzes/ }).click();
  await expect(A.locator('#stepEdit')).toBeVisible({ timeout: 20000 });
  await shot(A, 'copied-to-my-quizzes-editor');
  await A.locator('#editorTitle').fill(T_COPY);
  await A.getByRole('button', { name: /^Save/ }).first().click();
  await expect(A.locator('#setupMsg')).toContainText('Saved', { timeout: 30000 });
  expect(JSON.stringify(await libraryRecord(A, 'b6-et-shorashim-wk11'))).toBe(JSON.stringify(before));

  // 4. Add that quiz to the library as Alef's own
  await A.locator('#stepEdit .back-link').first().click();
  await A.locator('#quizTabCurrent').click();
  await A.locator('#quizSearch').fill('');
  const mine = A.locator('.quiz-item', { hasText: T_COPY });
  await expect(mine).toBeVisible();
  await mine.getByRole('button', { name: 'Add to school library' }).click();
  await expect(A.locator('#libDialog')).toBeVisible();
  await A.locator('#libTitle').fill(T_LIB);
  await A.locator('#libGrade').fill('B6');
  await A.locator('#libClass').fill('ET');
  await A.locator('#libSubject').fill('Shorashim');
  await A.locator('#libWeek').fill('11');
  await shot(A, 'alef-adds-own-quiz-to-library-form');
  await A.locator('#libSaveBtn').click();
  await expect(A.locator('#libDialog')).toHaveCount(0, { timeout: 20000 });
  await A.locator('#quizTabLibrary').click();
  await A.locator('#quizSearch').fill(T_LIB);
  await expect(card(A, T_LIB)).toContainText('Added by');
  // a teacher cannot edit or remove library quizzes, even their own
  await expect(card(A, T_LIB).getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await expect(card(A, T_LIB).getByRole('button', { name: 'Edit details' })).toHaveCount(0);

  // 5. Give a library quiz straight to Alef's class, then a fictional student opens it
  await A.locator('#quizSearch').fill('ET Shorashim – Week 11');
  await card(A, 'B6 ET Shorashim – Week 11').getByRole('button', { name: /^Give to class/ }).click();
  await expect(A.locator('#stepAssign')).toBeVisible({ timeout: 20000 });
  await shot(A, 'give-library-quiz-to-class-step');
  A.on('dialog', d => { console.log('PAGE DIALOG: ' + d.message()); void d.dismiss(); });
  await A.locator('#giveClassPicker').getByRole('button', { name: 'Test Class Alef' }).click();
  await A.locator('#giveBtn').click();
  await A.waitForTimeout(3000); console.log('giveMsg: ' + await A.locator('#giveMsg').innerText());
  await expect(A.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = await A.locator('#giveLinkBox').inputValue();
  await shot(A, 'quiz-given-link-ready');
  expect(JSON.stringify(await libraryRecord(A, 'b6-et-shorashim-wk11'))).toBe(JSON.stringify(before));

  const S = await ctxS.newPage();
  await S.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(S.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await S.locator('#studentNameInput').fill(kid!.name);
  await S.locator('#classPinInput').fill(kid!.passcode);
  await S.locator('#studentSignInBtn').click();
  await S.getByRole('button', { name: 'Test Class Alef', exact: true }).click({ timeout: 45000 });
  await expect(S.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await S.goto(SITE + link.replace(/^https?:\/\/[^/]+/, ''), { waitUntil: 'domcontentloaded' });
  await expect(S.locator('body')).toContainText(/What does|Type the meaning|Match the word/, { timeout: 60000 });
  await shot(S, 'student-opens-given-library-quiz');

  // 6. Teacher Beis sees Alef's quiz, has no edit/remove, and the database refuses a delete
  const B = await openTeacher(ctxB, beis!, 'TEST-BEIS');
  await openLibrary(B);
  await B.locator('#quizSearch').fill(T_LIB);
  await expect(card(B, T_LIB)).toBeVisible();
  await expect(card(B, T_LIB).getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await expect(card(B, T_LIB).getByRole('button', { name: 'Copy to my quizzes' })).toBeVisible();
  await shot(B, 'teacher-beis-sees-alefs-quiz-no-edit-or-remove');
  const denied = await B.evaluate(async () => {
    const db = (window as any).firebase.database();
    const out: Record<string, string> = {};
    const ids = Object.keys((await db.ref('b3Quiz/library').once('value')).val() || {}).filter(k => k.startsWith('u-'));
    try { await db.ref('b3Quiz/library/' + ids[0]).remove(); out.remove = 'allowed'; } catch (e) { out.remove = 'denied'; }
    try { await db.ref('b3Quiz/library/b6-et-shorashim-wk11/title').set('hijack'); out.edit = 'allowed'; } catch (e) { out.edit = 'denied'; }
    return out;
  });
  expect(denied).toEqual({ remove: 'denied', edit: 'denied' });
  await card(B, T_LIB).getByRole('button', { name: 'Copy to my quizzes' }).click();
  await expect(B.locator('#stepEdit')).toBeVisible({ timeout: 20000 });
  await shot(B, 'teacher-beis-copied-alefs-quiz-to-own-quizzes');

  // 7. The owner can edit details and remove
  const O = await openTeacher(ctxO, owner!, null);
  await openLibrary(O);
  await O.locator('#quizSearch').fill(T_LIB);
  const oc = card(O, T_LIB);
  await expect(oc.getByRole('button', { name: 'Edit details' })).toBeVisible();
  await shot(O, 'owner-sees-edit-details-and-remove');
  await oc.getByRole('button', { name: 'Edit details' }).click();
  await O.locator('#libTitle').fill(T_LIB + ' (owner edited)');
  await O.locator('#libSaveBtn').click();
  await expect(card(O, 'owner edited')).toBeVisible({ timeout: 20000 });
  await shot(O, 'owner-edited-title');
  O.once('dialog', d => d.accept());
  await card(O, 'owner edited').getByRole('button', { name: 'Remove' }).click();
  await expect(card(O, 'owner edited')).toHaveCount(0, { timeout: 20000 });
  await shot(O, 'owner-removed-the-quiz');

  expect(pageErrors).toEqual([]);
  await Promise.all([ctxA.close(), ctxB.close(), ctxO.close(), ctxS.close()]);
});
