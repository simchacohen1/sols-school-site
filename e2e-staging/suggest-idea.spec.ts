import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "Suggest an idea" on the real staging site (fictional accounts only, the run's own temporary class):
//   two boys send ideas, one with a picture -> their teacher and the owner read them, with working filters and new/read ->
//   a teacher of another class and the boys themselves cannot -> a browser cannot read them straight from the database.
// Runs against a preview channel of fun-torah-tools-staging built from current main plus this branch: FTT_IDEA_PREVIEW.
const SITE = String(process.env.FTT_IDEA_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IDEA_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_IDEA_SHOTS || path.join('staging-results', 'suggest-idea-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const adult = (role: string, classId?: string) => credentials?.adultAccounts.find(a => a.role === role && (classId === undefined || a.classId === classId)) as ({ email: string; password: string; uid?: string } | undefined);
const teacherAccount = adult('teacher', 'TEST-ALEF');
const otherTeacher = adult('teacher', 'TEST-BEIS');
const ownerAccount = adult('owner');
const students = credentials?.studentAccounts.filter(a => a.classId === 'TEST-ALEF' && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount?.uid || !ownerAccount || !otherTeacher || students.length < 2, 'Needs FTT_IDEA_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);
test.describe.configure({ mode: 'serial' });

const stamp = Date.now().toString(36); // ideas stay after the class is deleted, so every run has its own class name
let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'suggest-idea-' + stamp, '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser, width = 1366, height = 768) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  return ctx.newPage();
}
async function signInAdult(page: Page, account: { email: string; password: string }) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: account.email, password: account.password });
}
async function signInStudentToClass(page: Page, account: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(account.name);
  await page.locator('#classPinInput').fill(account.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const ideaButton = (page: Page) => page.locator('#b3-report-bug-root .b3rb-idea');
const FUNCTION = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/bugReport';
const FIRST = 'A timer for Chazara ' + stamp, SECOND = 'משחק חדש, a new game ' + stamp;

async function sendIdea(page: Page, text: string, withPicture: boolean, name: string) {
  await expect(ideaButton(page)).toBeVisible({ timeout: 30000 });
  await shot(page, name + '-sees-the-idea-button');
  await ideaButton(page).click();
  const box = page.locator('#b3-idea-dialog');
  await box.locator('textarea').fill(text);
  if (withPicture) {
    await box.getByRole('button', { name: 'Add a picture of this page' }).click();
    await expect(box.locator('img')).toBeVisible({ timeout: 30000 });
  }
  await shot(page, name + '-typed-his-idea');
  await box.getByRole('button', { name: 'Send my idea' }).click();
  await expect(box).toContainText('Your idea was sent.', { timeout: 60000 });
  await shot(page, name + '-sent');
}
async function openIdeas(page: Page) {
  await page.goto(SITE + '/student-ideas/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#app')).toBeVisible({ timeout: 60000 });
}
const row = (page: Page, text: string) => page.locator('button.row', { hasText: text });

test('boys send ideas; their teacher and the owner read them; nobody else can', async ({ browser }) => {
  if (test.info().retry) await new Promise(r => setTimeout(r, 31000)); // the same boy may send again only after 30 seconds
  const boy1 = await newPage(browser), boy2 = await newPage(browser);
  await signInStudentToClass(boy1, students.find(s => s.name === 'Test Student A1')!);
  await sendIdea(boy1, FIRST, true, 'boy-1');
  await signInStudentToClass(boy2, students.find(s => s.name === 'Test Student A2')!);
  await sendIdea(boy2, SECOND, false, 'boy-2');

  // The boys: the page refuses them, the server refuses them, and the database itself refuses them.
  await boy2.goto(SITE + '/student-ideas/index.html', { waitUntil: 'domcontentloaded' });
  await expect(boy2.locator('#gate')).toBeVisible({ timeout: 60000 });
  await boy2.waitForTimeout(3000);
  await expect(boy2.locator('#app')).toBeHidden();
  await shot(boy2, 'boy-cannot-open-the-ideas-page');
  const answers = await boy1.evaluate(async ({ url }) => {
    const user = (window as any).firebase.auth().currentUser, token = await user.getIdToken();
    const list = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'idea-list' }) });
    const db = await fetch('https://fun-torah-tools-staging-default-rtdb.firebaseio.com/b3StudentIdeas.json?auth=' + token);
    return [list.status, db.status];
  }, { url: FUNCTION });
  expect(answers).toEqual([403, 401]);

  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!);
  await teacher.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#b3-report-bug-root .b3rb-bug')).toBeVisible({ timeout: 60000 });
  await teacher.waitForTimeout(2500);
  await expect(ideaButton(teacher)).toBeHidden(); // boys only
  await teacher.goto(SITE + '/bug-reports/index.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 60000 });
  await teacher.getByRole('link', { name: 'Student ideas' }).click();
  await expect(row(teacher, FIRST)).toBeVisible({ timeout: 60000 });
  await expect(row(teacher, SECOND)).toBeVisible();
  await shot(teacher, 'teacher-sees-his-boys-ideas');
  await row(teacher, FIRST).click();
  await expect(teacher.locator('#detail img.shot')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#detail')).toContainText('Test Student A1');
  await expect(row(teacher, FIRST).locator('.pill')).toHaveCount(0, { timeout: 30000 });

  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!);
  await openIdeas(owner);
  await owner.locator('#classPick').selectOption(CLASS);
  await expect(owner.locator('button.row')).toHaveCount(2); // the teacher read one, but it is still new for the owner
  await expect(owner.locator('#tabs button[data-k="new"]')).toHaveText('New (2)');
  await shot(owner, 'owner-new-ideas-filtered-to-one-class');
  await row(owner, FIRST).click();
  await expect(owner.locator('#detail img.shot')).toBeVisible({ timeout: 30000 });
  await expect(owner.locator('#tabs button[data-k="read"]')).toHaveText('Read (1)', { timeout: 30000 });
  await shot(owner, 'owner-opens-an-idea-with-its-picture');
  expect(await owner.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
  await owner.locator('#reload').click();
  await expect(owner.locator('#tabs button[data-k="read"]')).toHaveText('Read (1)', { timeout: 30000 });
  await owner.locator('#tabs button[data-k="read"]').click();
  await expect(owner.locator('button.row')).toHaveCount(1);
  await expect(row(owner, FIRST)).toBeVisible();
  await shot(owner, 'owner-read-ideas');
  await owner.locator('#tabs button[data-k="all"]').click();
  const pages = await owner.locator('#pagePick option').evaluateAll(list => list.map(o => (o as HTMLOptionElement).value).filter(Boolean));
  expect(pages.length).toBeGreaterThan(0);
  await owner.locator('#pagePick').selectOption(pages[0]);
  await expect(owner.locator('#pagePick')).toHaveValue(pages[0]);

  await owner.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(owner.getByText('Student ideas', { exact: true }).first()).toBeAttached({ timeout: 60000 });
  await owner.waitForTimeout(1500);
  await shot(owner, 'owner-home-with-student-ideas-in-the-menu');
  await owner.locator('[data-admin="student-ideas"]').first().click();
  const ideasFrame = owner.frameLocator('iframe[src*="student-ideas"]');
  await expect(ideasFrame.locator('#app')).toBeVisible({ timeout: 60000 });
  await expect(ideasFrame.locator('button.row').first()).toBeVisible();
  await shot(owner, 'owner-opens-student-ideas-from-the-menu');

  const stranger = await newPage(browser);
  await signInAdult(stranger, otherTeacher!);
  await openIdeas(stranger);
  await stranger.locator('#tabs button[data-k="all"]').click();
  await expect(row(stranger, stamp)).toHaveCount(0);
  await shot(stranger, 'teacher-of-another-class-sees-none-of-them');
});
