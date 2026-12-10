import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { menuAction, openUpload } from './class-activities-ui';

// Class Activities: a teacher uploads one HTML file; students of the class open it in a sandboxed frame.
// Runs on a staging preview channel with the fictional accounts and the session's OWN temporary class only.
//   FTT_ACTIVITIES_PREVIEW = the preview address, FTT_ACTIVITIES_CLASS = the temporary class id (TEST-...),
//   FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
const SITE = String(process.env.FTT_ACTIVITIES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTIVITIES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTIVITIES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_ACTIVITIES_SHOTS || path.join('staging-results', 'class-activities-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const aleph = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const beis = credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-sample.html');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function signInStudent(page: Page, student: { name: string; passcode: string }, classLabel: string | null) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  if (classLabel) {
    const pick = page.getByRole('button', { name: classLabel });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
  }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}
// Call the server function from inside a signed-in page (the same call the pages make).
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);

let student: Page, studentOther: Page, teacher: Page;
let activityId = '';

test.describe.configure({ mode: 'serial' });
test.setTimeout(3 * 60 * 1000);
test.skip(!SITE || !CLASS || aleph.length < 1 || !beis || !teacherAccount, 'NOT VERIFIED: set FTT_ACTIVITIES_PREVIEW, FTT_ACTIVITIES_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  student = await newPage(browser); studentOther = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(student, aleph[0], CLASS_LABEL);
  await signInStudent(studentOther, beis!, null);
  await signInAdult(teacher, teacherAccount!, SITE);
  // Start clean: remove anything an earlier (failed) run left in this teacher's list.
  const mine = await call(teacher, { action: 'mine' });
  for (const a of mine.data.activities || []) if (a.name.includes('crossword')) await call(teacher, { action: 'delete', id: a.id });
});
test.afterAll(async () => { for (const c of contexts) await c.close(); });

const studentCards = (page: Page) => page.locator('#cards .card');
async function studentList() {
  await student.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' });
  await expect(student.locator('#msg:visible, #cards:visible').first()).toBeVisible({ timeout: 45000 });
}
async function setClassLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}

test('teacher uploads an HTML file for the class', async () => {
  await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await openUpload(teacher);
  await teacher.locator('#title').fill('Test crossword');
  await teacher.locator('#file').setInputFiles(FIXTURE);
  await teacher.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
  await shot(teacher, 'teacher-upload-form-filled');
  await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  const row = teacher.locator('#list .row', { hasText: 'Test crossword' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Shown');
  activityId = (await row.getAttribute('data-id')) || '';
  expect(activityId).toMatch(/^ad_[a-z0-9]{16}$/);
  await shot(teacher, 'teacher-list-after-upload');
});

test('a teacher cannot upload something that is not an HTML page, or is too big', async () => {
  await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await openUpload(teacher);
  await teacher.locator('#title').fill('Not html');
  await teacher.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
  await teacher.locator('#file').setInputFiles({ name: 'pic.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('not an .html file');
  await teacher.locator('#file').setInputFiles({ name: 'big.html', mimeType: 'text/html', buffer: Buffer.from('<html>' + 'a'.repeat(25 * 1024 * 1024)) });
  await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('25.0 MB, which is bigger than the 25 MB limit');
  await shot(teacher, 'teacher-too-big-refused');
});

test('student sees the card in Class Activities and opens it inside the locked box', async () => {
  await studentList();
  await expect(studentCards(student)).toHaveCount(1, { timeout: 30000 });
  await expect(studentCards(student).first()).toContainText('Test crossword');
  await shot(student, 'student-class-activities-card');
  await studentCards(student).first().click();
  const frameEl = student.locator('iframe');
  await expect(frameEl).toBeVisible({ timeout: 45000 });
  // The frame: sandboxed with scripts only, no same-origin, no top navigation, no pop-ups.
  const sandbox = await frameEl.getAttribute('sandbox');
  expect(sandbox).toContain('allow-scripts');
  expect(sandbox).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
  expect(await frameEl.getAttribute('src')).toMatch(/^https:\/\/fun-torah-tools-staging-apps\.web\.app\/a\/ad_[a-z0-9]{16}\/\?t=/);
  const frame = student.frameLocator('iframe');
  await expect(frame.locator('#title')).toHaveText('Sample activity is running', { timeout: 30000 });
  await frame.locator('#count').click(); await frame.locator('#count').click();
  await expect(frame.locator('#count')).toHaveText('Clicks: 2');           // it really runs (scripts work)
  await expect(frame.locator('#p-done')).toBeVisible({ timeout: 30000 });
  for (const k of ['fetch', 'cookie', 'storage', 'parent', 'top', 'popup', 'outsideScript']) await expect(frame.locator('#p-' + k)).toHaveText(k + ': blocked');
  expect(student.url()).toContain('/class-activities/view.html');           // our page was not moved
  await shot(student, 'student-activity-open-in-sandbox-all-blocked');
});

test('the add-ons address serves the page with a strict policy and no cookies, and refuses without a pass', async () => {
  const opened = await call(student, { action: 'open', id: activityId });
  expect(opened.status).toBe(200);
  const url = new URL(opened.data.url);
  const ok = await teacher.request.get(url.href);
  expect(ok.status()).toBe(200);
  const headers = ok.headers();
  expect(headers['content-security-policy']).toContain("connect-src 'none'");
  expect(headers['content-security-policy']).toContain('sandbox allow-scripts allow-forms allow-modals');
  expect(headers['content-security-policy']).not.toMatch(/allow-same-origin/);
  expect(headers['set-cookie']).toBeUndefined();
  expect(headers['x-content-type-options']).toBe('nosniff');
  // Print the policy the browser actually received (visible in the test log).
  console.log('CSP:', headers['content-security-policy']);
  expect((await teacher.request.get(url.origin + url.pathname)).status()).toBe(404);                 // no pass
  expect((await teacher.request.get(url.origin + url.pathname + '?t=' + 'a'.repeat(40))).status()).toBe(404); // wrong pass
});

test('a student of another class cannot see or open it', async () => {
  await studentOther.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' });
  await expect(studentOther.locator('#msg')).toContainText('has not added any activities', { timeout: 45000 });
  await shot(studentOther, 'other-class-student-sees-nothing');
  const attempt = await call(studentOther, { action: 'open', id: activityId });
  expect(attempt.status).toBe(404);
  const attempt2 = await call(studentOther, { action: 'delete', id: activityId });
  expect(attempt2.status).toBe(403);
});

test('hide, show and rename reach the student', async () => {
  await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  const row = () => teacher.locator('#list .row', { hasText: 'Test crossword' });
  await expect(row()).toBeVisible({ timeout: 45000 });
  await row().getByRole('button', { name: 'Hide from students' }).click();
  await expect(row()).toContainText('Hidden', { timeout: 30000 });
  await shot(teacher, 'teacher-activity-hidden');
  await studentList();
  await expect(student.locator('#msg')).toContainText('has not added any activities', { timeout: 30000 });
  const hiddenOpen = await call(student, { action: 'open', id: activityId });
  expect(hiddenOpen.status).toBe(404);
  await shot(student, 'student-hidden-activity-gone');
  await row().getByRole('button', { name: 'Show to students' }).click();
  await expect(row()).toContainText('Shown', { timeout: 30000 });
  await menuAction(teacher, row(), 'Rename');
  await teacher.locator('.rename input').fill('Parsha crossword (renamed)');
  await teacher.getByRole('button', { name: 'Save name' }).click();
  await expect(teacher.locator('#list .row', { hasText: 'Parsha crossword (renamed)' })).toBeVisible({ timeout: 30000 });
  await studentList();
  await expect(studentCards(student).first()).toContainText('Parsha crossword (renamed)', { timeout: 30000 });
  await shot(student, 'student-sees-renamed-activity');
});

test('a class lock stops the students; opening the class again lets them in', async () => {
  await setClassLock(true);
  await shot(teacher, 'teacher-class-access-LOCKED');
  const blocked = await call(student, { action: 'open', id: activityId });
  expect(blocked.status).toBe(403);
  await student.goto(SITE + '/class-activities/view.html?id=' + activityId, { waitUntil: 'domcontentloaded' });
  await expect(student.locator('#b3-gate-overlay, #b3StudentLockCover, #msg:visible').first()).toBeVisible({ timeout: 45000 });
  await expect(student.locator('iframe')).toHaveCount(0);
  await shot(student, 'student-locked-cannot-open');
  await setClassLock(false);
  const again = await call(student, { action: 'open', id: activityId });
  expect(again.status).toBe(200);
  await shot(teacher, 'teacher-class-access-OPEN');
});

test('a 20 MB activity (a coloring page with pictures) uploads through the page and opens for a student', async () => {
  const sample = fs.readFileSync(FIXTURE, 'utf8');
  const big = sample.replace('</body>', '<!-- ' + 'p'.repeat(20 * 1024 * 1024) + ' --></body>');
  await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await openUpload(teacher);
  await teacher.locator('#title').fill('Big coloring page');
  await teacher.locator('#file').setInputFiles({ name: 'coloring.html', mimeType: 'text/html', buffer: Buffer.from(big) });
  await teacher.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
  await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 120000 });
  const row = teacher.locator('#list .row', { hasText: 'Big coloring page' });
  await expect(row).toContainText('20.0 MB');
  const bigId = (await row.getAttribute('data-id')) || '';
  await shot(teacher, 'teacher-20mb-uploaded');
  try {
    await studentList();
    await student.locator('#cards .card', { hasText: 'Big coloring page' }).click();
    await expect(student.frameLocator('iframe').locator('#title')).toHaveText('Sample activity is running', { timeout: 120000 });
    await shot(student, 'student-20mb-activity-open');
  } finally {
    await call(teacher, { action: 'delete', id: bigId });
  }
});

test('delete removes it for the students', async () => {
  const before = await call(student, { action: 'open', id: activityId });
  const oldUrl = new URL(before.data.url);
  await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  const row = teacher.locator('#list .row', { hasText: 'Parsha crossword (renamed)' });
  await expect(row).toBeVisible({ timeout: 45000 });
  await menuAction(teacher, row, 'Delete');
  await expect(row).toHaveCount(0, { timeout: 30000 }); // other test activities of the same teacher may remain in the list, so check this one is gone
  await shot(teacher, 'teacher-after-delete');
  await studentList();
  await expect(student.locator('#msg')).toContainText('has not added any activities', { timeout: 30000 });
  expect((await teacher.request.get(oldUrl.href)).status()).toBe(404); // an old pass no longer serves anything
  await shot(student, 'student-after-delete');
});
