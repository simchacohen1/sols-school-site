import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer whiteboard sharing: a new whiteboard is PRIVATE (only the teacher sees it), "Show to students" shares it,
// "Stop sharing" takes it away from the students but keeps it open (with the work on it) for the teacher, and the top-right
// button is "Close whiteboard".
// Runs on a preview channel of fun-torah-tools-staging with the teacher.alef account and two fictional ALEF students, in the
// session's OWN temporary class (scripts/staging-test-class.mjs); never the shared TEST-ALEF / TEST-BEIS.
//   FTT_WB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WB_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WB_SHOTS || path.join('staging-results', 'whiteboard-private-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccounts = credentials?.studentAccounts.filter(a => a.classId === 'TEST-ALEF' && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount?.uid || studentAccounts.length < 2, 'Needs FTT_WB_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'default' });
test.setTimeout(240000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();

test.beforeAll(() => {
  CLASS = helper('create', '--name', 'wb-private', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!;
});
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch (e) { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser, width = 1400, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
}

async function signInStudent(page: Page, account: { name: string; passcode: string }) {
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

const lessonShownToStudent = (page: Page) => page.evaluate(() => {
  const overlay = document.getElementById('fttTeacherLessonOverlay');
  const video = overlay?.querySelector('video') as HTMLVideoElement | null;
  const shown = !!overlay && getComputedStyle(overlay).display !== 'none' && overlay.getBoundingClientRect().width > 0;
  return { shown, hasVideo: !!video?.srcObject };
});

const markCount = (page: Page) => page.evaluate(() => (window as any).ClassPointerBridge.highlights().length);
// Write one pen stroke on the teacher's board and wait until it is kept. A stroke made in the first moments after the board
// opens can be dropped while the board is still resizing, so draw again (up to 4 times) until a mark exists.
async function inkOnBoard(page: Page, dy = 0) {
  const before = await markCount(page);
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.waitForTimeout(500);
    const box = (await page.locator('#stage').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5 + dy);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * 0.5 + dy + (i % 3) * 8);
    await page.mouse.up();
    try { await expect.poll(() => markCount(page), { timeout: 3000 }).toBeGreaterThan(before); return; } catch { /* draw again */ }
  }
  expect(await markCount(page)).toBeGreaterThan(before);
}

test('a new whiteboard is private; Show to students shares it; Stop sharing keeps it open; Close whiteboard closes it', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student, studentAccounts[0]);
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 120000 });

  // 1. Opening the whiteboard does NOT share it.
  await teacher.locator('[data-source="openWhiteboard"]').click();
  const bar = teacher.locator('#cpBoardShare');
  await expect(bar).toBeVisible({ timeout: 30000 });
  await expect(bar).toContainText('Private');
  expect(await bar.evaluate((el) => !!el.closest('#stage'))).toBe(false); // no banner over the writing area
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Show to students');
  await expect(teacher.locator('#cpStopBtn')).toContainText('Close whiteboard');
  await expect(teacher.locator('#cpStopBtn')).not.toContainText('Stop whiteboard');
  await shot(teacher, 'teacher-whiteboard-private-label-and-show-button');

  // Write on it while it is private.
  await teacher.locator('#fttAnnotate button[data-tool="pen"]').click();
  await inkOnBoard(teacher);
  const marksBefore = await teacher.evaluate(() => (window as any).ClassPointerBridge.highlights().length);
  await teacher.waitForTimeout(4000);
  expect(await lessonShownToStudent(student)).toEqual({ shown: false, hasVideo: false });
  await shot(student, 'student-sees-nothing-while-board-is-private');
  await shot(teacher, 'teacher-private-board-with-drawing');

  // 2. Show to students starts sharing.
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
  await expect(bar).toContainText('Live');
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(true);
  await shot(student, 'student-sees-the-board-after-show-to-students');
  await shot(teacher, 'teacher-board-shared-stop-sharing-button');

  // 3. Stop sharing only stops showing it: the board and all the work stay open for the teacher.
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Show to students');
  await expect(bar).toContainText('Private');
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(false);
  expect(await teacher.evaluate(() => (window as any).ClassPointerPdf.isBoardOpen())).toBe(true);
  expect(await teacher.evaluate(() => (window as any).ClassPointerBridge.highlights().length)).toBe(marksBefore);
  await expect(teacher.locator('#cpSourcePicker')).toBeHidden();
  await shot(student, 'student-board-gone-after-stop-sharing');
  await shot(teacher, 'teacher-board-still-open-with-work-after-stop-sharing');

  // The bottom-bar button follows the same two states.
  const quick = teacher.locator('[data-action="quick-stop"]');
  await expect(quick).toContainText('Show to students');
  await quick.click();
  await expect(quick).toContainText('Stop sharing');
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(true);
  await quick.click();
  await expect(quick).toContainText('Show to students');
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(false);

  // 4. Close whiteboard (top right) closes it for good.
  await teacher.locator('#cpStopBtn').click();
  await expect(teacher.locator('#cpSourcePicker')).toBeVisible({ timeout: 30000 });
  expect(await teacher.evaluate(() => (window as any).ClassPointerPdf.isBoardOpen())).toBe(false);
  await shot(teacher, 'teacher-after-close-whiteboard');
});


// ---------- Every other way of opening something is private too ----------
const MINI_PDF = Buffer.from('%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 36 Tf 100 400 Td (Private test) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R/Size 6>>\n%%EOF');
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function teacherAndStudent(browser: Browser) {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student, studentAccounts[1]);
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 120000 });
  return { teacher, student };
}
const closeTop = (teacher: Page) => teacher.locator('#cpStopBtn').click();
async function expectPrivate(teacher: Page, student: Page, what: string, closeLabel: RegExp) {
  await expect(teacher.locator('#cpBoardShare')).toContainText('Private', { timeout: 30000 });
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Show to students');
  await expect(teacher.locator('#cpStopBtn')).toContainText(closeLabel);
  await teacher.waitForTimeout(3500);
  expect((await lessonShownToStudent(student)).shown, what + ': the student must see nothing').toBe(false);
}

test('PDF opens private, Show to students shares it, Stop sharing keeps it open, Close PDF closes it', async ({ browser }) => {
  const { teacher, student } = await teacherAndStudent(browser);
  await teacher.locator('#pdfFile').setInputFiles({ name: 'private-test.pdf', mimeType: 'application/pdf', buffer: MINI_PDF });
  await expectPrivate(teacher, student, 'PDF', /Close PDF/);
  await shot(teacher, 'pdf-teacher-private-label-and-show-button');
  await shot(student, 'pdf-student-sees-nothing');
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(true);
  await shot(student, 'pdf-student-sees-it-after-show');
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Show to students');
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(false);
  expect(await teacher.evaluate(() => (window as any).ClassPointerPdf.isDocOpen())).toBe(true);
  await shot(teacher, 'pdf-teacher-still-open-after-stop-sharing');
  await closeTop(teacher);
  await expect(teacher.locator('#cpSourcePicker')).toBeVisible({ timeout: 30000 });
});

test('webpage and still picture open private (nothing reaches the student until Show to students)', async ({ browser }) => {
  const { teacher, student } = await teacherAndStudent(browser);
  // Webpage from an HTML file.
  await teacher.locator('[data-source="openWebpage"]').click();
  await teacher.locator('#webpageFile').setInputFiles({ name: 'page.html', mimeType: 'text/html', buffer: Buffer.from('<h1>Private webpage</h1><p>Only the teacher</p>') });
  await expectPrivate(teacher, student, 'webpage', /Close webpage/);
  await shot(teacher, 'webpage-teacher-private-label-and-show-button');
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Show to students');
  await closeTop(teacher);
  await expect(teacher.locator('#cpSourcePicker')).toBeVisible({ timeout: 30000 });
  // Still picture (what "Share a still picture instead" produces after the teacher picks a window).
  await teacher.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 450;
    const g = c.getContext('2d')!; g.fillStyle = '#7c3aed'; g.fillRect(0, 0, 800, 450); g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText('Still picture', 250, 240);
    await (window as any).ClassPointerPdf.openSnapshot(c.toDataURL('image/jpeg', 0.9), 800, 450);
  });
  await expectPrivate(teacher, student, 'still picture', /Close /);
  await shot(teacher, 'still-picture-teacher-private-label-and-show-button');
});

test('saved board and pasted image open private', async ({ browser }) => {
  const { teacher, student } = await teacherAndStudent(browser);
  await teacher.locator('[data-source="openWhiteboard"]').click();
  await expect(teacher.locator('#cpBoardShare')).toBeVisible({ timeout: 30000 });
  await teacher.locator('#fttAnnotate button[data-tool="pen"]').click();
  await inkOnBoard(teacher);
  // An image added to a private board stays private.
  await teacher.evaluate(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await (window as any).ClassPointerPdf.pastePicture(new Blob([bytes], { type: 'image/png' }));
  }, PNG_1PX.toString('base64'));
  await expectPrivate(teacher, student, 'board with an image', /Close whiteboard/);
  // Save it, close it, open the saved copy (the My files / template route): it comes back private.
  const marks = await teacher.evaluate(() => (window as any).ClassPointerBridge.highlights().length);
  const saved = await teacher.evaluate(() => (window as any).ClassPointerPdf.exportWhiteboard());
  await closeTop(teacher);
  await expect(teacher.locator('#cpSourcePicker')).toBeVisible({ timeout: 30000 });
  await teacher.evaluate(async (data) => { await (window as any).ClassPointerPdf.importWhiteboard(data); }, saved);
  await expectPrivate(teacher, student, 'saved board', /Close whiteboard/);
  expect(marks).toBeGreaterThan(0);
  expect(await teacher.evaluate(() => (window as any).ClassPointerBridge.highlights().length)).toBeGreaterThanOrEqual(marks);
  await shot(teacher, 'saved-board-reopened-private');
});

test('switching tabs never starts sharing; Resume presenting brings back exactly what it was', async ({ browser }) => {
  const { teacher, student } = await teacherAndStudent(browser);
  await teacher.locator('#pdfFile').setInputFiles({ name: 'private-test.pdf', mimeType: 'application/pdf', buffer: MINI_PDF });
  await expectPrivate(teacher, student, 'PDF before tab switch', /Close PDF/);
  // Private PDF: go to Student Screens and back.
  await teacher.locator('[data-workspace="screens"]').click();
  await teacher.waitForTimeout(2500);
  await teacher.locator('[data-workspace="teach"]').click();
  await teacher.locator('#cpResumePresenting').click();
  await expectPrivate(teacher, student, 'PDF after tab switch and Resume', /Close PDF/);
  await shot(teacher, 'tabs-private-pdf-after-resume-still-private');
  // Shared PDF stays shared after the same trip (the teacher chose to show it earlier).
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(true);
  await teacher.locator('[data-workspace="screens"]').click();
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(false);
  await teacher.locator('[data-workspace="teach"]').click();
  await expect(teacher.locator('#cpResumePresenting')).toBeVisible({ timeout: 15000 });
  // Coming back to the tab alone shows nothing to students; only Resume presenting does.
  await teacher.waitForTimeout(3000);
  expect((await lessonShownToStudent(student)).shown).toBe(false);
  await teacher.locator('#cpResumePresenting').click();
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(true);
  await shot(student, 'tabs-shared-pdf-back-after-resume');
});

test('mode switch Whiteboard | PDF | Fill-in worksheet: the board is kept, nothing starts sharing', async ({ browser }) => {
  const { teacher, student } = await teacherAndStudent(browser);
  const modes = teacher.locator('#cpModeSwitch');
  await expect(modes).toBeVisible();
  await expect(modes.locator('.cp-mode-btn')).toHaveText(['Whiteboard', 'PDF', 'Fill-in worksheet']);
  await shot(teacher, 'mode-switch-before-anything-open');
  await modes.getByRole('button', { name: 'Whiteboard' }).click();
  await expect(teacher.locator('#cpBoardShare')).toContainText('Private', { timeout: 30000 });
  await expect(modes.getByRole('button', { name: 'Whiteboard' })).toHaveAttribute('aria-pressed', 'true');
  await teacher.locator('#fttAnnotate button[data-tool="pen"]').click();
  await inkOnBoard(teacher);
  const marks = await teacher.evaluate(() => (window as any).ClassPointerBridge.highlights().length);
  // Show the board to the student, then switch to PDF: the student's view goes away and nothing is shared afterwards.
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect.poll(async () => (await lessonShownToStudent(student)).shown, { timeout: 60000 }).toBe(true);

  // PDF: the library / upload opens; the board is still there until a PDF is chosen.
  await modes.getByRole('button', { name: 'PDF' }).click();
  await expect(teacher.locator('dialog#fttTeacherFiles')).toBeVisible({ timeout: 30000 }); // the PDF button opens the My files explorer
  await shot(teacher, 'mode-switch-pdf-my-files-opens');
  expect(await teacher.evaluate(() => (window as any).ClassPointerPdf.isBoardOpen())).toBe(true);
  await teacher.keyboard.press('Escape');
  await expect(teacher.locator('dialog#fttTeacherFiles')).toBeHidden();
  await teacher.locator('#pdfFile').setInputFiles({ name: 'private-test.pdf', mimeType: 'application/pdf', buffer: MINI_PDF });
  await expectPrivate(teacher, student, 'PDF after switching from a shared board', /Close PDF/);
  await expect(modes.getByRole('button', { name: 'PDF' })).toHaveAttribute('aria-pressed', 'true');
  await shot(teacher, 'mode-switch-pdf-open-private');
  await shot(student, 'mode-switch-student-sees-nothing-on-pdf');

  // Back to Whiteboard: the same board returns with all its marks, private.
  await modes.getByRole('button', { name: 'Whiteboard' }).click();
  await expect(modes.getByRole('button', { name: 'Whiteboard' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 });
  await expectPrivate(teacher, student, 'restored board', /Close whiteboard/);
  expect(marks).toBeGreaterThan(0);
  expect(await teacher.evaluate(() => (window as any).ClassPointerBridge.highlights().length)).toBeGreaterThanOrEqual(marks);
  await shot(teacher, 'mode-switch-board-back-with-work-private');

  // Fill-in worksheet: its window opens, the board stays open and private.
  await modes.getByRole('button', { name: 'Fill-in worksheet' }).click();
  await expect(teacher.locator('dialog#fttTeacherFiles')).toBeVisible({ timeout: 30000 }); // the PDF button opens the My files explorer
  await shot(teacher, 'mode-switch-worksheet-opens');
  await teacher.keyboard.press('Escape');
  await expect(teacher.locator('dialog#fttTeacherFiles')).toBeHidden();
  expect(await teacher.evaluate(() => (window as any).ClassPointerPdf.isBoardOpen())).toBe(true);
  await expectPrivate(teacher, student, 'board after worksheet', /Close whiteboard/);
});
