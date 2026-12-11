import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Opening a file from My files (or the Recent row) is PRIVATE: a student browser sees nothing until the teacher presses
// "Show to students". Teacher + one fictional student, in the session's OWN temporary class.
//   FTT_MF_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored credentials file>
const SITE = String(process.env.FTT_MF_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MF_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_MF_SHOTS || path.join('staging-results', 'teacher-my-files-private-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const student = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !student, 'Needs FTT_MF_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);

const TAG = ' [e2e-private]';
let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'myfiles-private', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async ({ browser }) => {
  try {
    const page = await newPage(browser);
    await openTeacherClassroom(page);
    await page.evaluate(async tag => {
      const w = window as any; await w.ClassPointerDashboard.ready;
      for (const f of await w.PointerPdfLibrary.list()) if (String(f.name).endsWith(tag)) await w.PointerPdfLibrary.remove(f.id).catch(() => undefined);
      for (const f of await w.FTTSavedWork.store.list()) if (f.kind === 'whiteboard' && String(f.name).endsWith(tag)) await w.FTTSavedWork.store.remove(f).catch(() => undefined);
      await w.firebase.storage().ref(`pointerWhiteboards/${w.firebase.auth().currentUser.uid}/ftt-prefs.json`).delete().catch(() => undefined);
    }, TAG);
  } catch (e) { console.log('cleanup problem', String(e)); }
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch (e) { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser, width = 1400, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  await ctx.route(/firebasestorage\.googleapis\.com/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    try { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } }); } catch (_) { await route.abort().catch(() => undefined); }
  });
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}
async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cp-source-tile[data-source=openWhiteboard]')).toBeVisible({ timeout: 60000 });
}
async function signInStudent(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student!.name);
  await page.locator('#classPinInput').fill(student!.passcode);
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
const files = (page: Page) => page.locator('dialog#fttTeacherFiles');
async function openMyFiles(page: Page) {
  await page.locator('.cp-source-tile[data-source=pointerPdfLibrary]').click();
  await expect(files(page)).toBeVisible({ timeout: 30000 });
  await expect(files(page).locator('.tf-status[role=status]')).toHaveText('', { timeout: 90000 });
}
async function expectPrivateAndShowCycle(teacher: Page, studentPage: Page, what: string, closeLabel: RegExp) {
  // The one share switch in the top bar: "🔒 Private · Show to students" / "🟢 Live · Stop sharing".
  const share = teacher.locator('#cpBoardShare');
  await expect(share).toContainText('Private', { timeout: 60000 });
  await expect(share).toHaveAttribute('aria-pressed', 'false');
  await expect(teacher.locator('#cpStopBtn')).toContainText(closeLabel);
  await teacher.waitForTimeout(5000);
  expect(await lessonShownToStudent(studentPage), what + ': the student sees nothing while it is private').toEqual({ shown: false, hasVideo: false });
  await shot(studentPage, what + '-student-sees-nothing');
  await shot(teacher, what + '-teacher-private');
  await share.click();
  await expect(share).toContainText('Stop sharing');
  await expect(share).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await lessonShownToStudent(studentPage)).shown, { timeout: 60000 }).toBe(true);
  await shot(studentPage, what + '-student-sees-it-after-show-to-students');
  await share.click();
  await expect(share).toContainText('Private');
  await expect.poll(async () => (await lessonShownToStudent(studentPage)).shown, { timeout: 60000 }).toBe(false);
  await teacher.locator('#cpStopBtn').click();
  await expect(teacher.locator('#cpSourcePicker')).toBeVisible({ timeout: 30000 });
}

test('files opened from My files and from Recent stay private until Show to students; the student browser sees nothing', async ({ browser }) => {
  const teacher = await newPage(browser);
  const studentPage = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(studentPage);
  await expect(teacher.getByText(/ of \d+ joined/)).toBeVisible({ timeout: 120000 });
  // Two files of my own: a PDF and a saved whiteboard.
  await teacher.evaluate(async tag => {
    const w = window as any; await w.ClassPointerDashboard.ready;
    const uid = w.firebase.auth().currentUser.uid;
    const body = 'BT /F1 30 Tf 60 700 Td (Private open test) Tj ET\n';
    const pdf = `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n4 0 obj\n<< /Length ${body.length} >>\nstream\n${body}endstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`;
    await w.firebase.storage().ref(`pointerPdfLibrary/${uid}/${crypto.randomUUID()}.pdf`).put(new Blob([pdf], { type: 'application/pdf' }), { contentType: 'application/pdf', customMetadata: { displayName: 'Private PDF test' + tag, lastPage: '1' } });
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d')!; g.fillStyle = '#e8f0ff'; g.fillRect(0, 0, 320, 180); g.fillStyle = '#234ea8'; g.font = '28px sans-serif'; g.fillText('Private board', 30, 100);
    const picture = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'));
    await w.FTTSavedWork.store.saveBoard({ name: 'Private board test' + tag, subject: 'Chumash', data: { version: 1, kind: 'lesson-whiteboard', size: { w: 1600, h: 900 }, pictures: [], strokes: [] }, picture });
  }, TAG);
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('.cp-source-tile[data-source=openWhiteboard]')).toBeVisible({ timeout: 60000 });
  const sentBefore = await teacher.evaluate(async () => (await (window as any).FTTSavedWork.worksheets.list()).length);

  // 1. Open the PDF from My files: private.
  await openMyFiles(teacher);
  await files(teacher).getByPlaceholder('Search all my files').fill('Private PDF test');
  const pdfCard = files(teacher).locator('.tf-card', { hasText: 'Private PDF test' });
  await expect(pdfCard).toHaveCount(1);
  await shot(teacher, 'my-files-before-opening-pdf');
  await pdfCard.locator('.tf-thumb').click();
  await expect(files(teacher)).toBeHidden({ timeout: 60000 });
  await expectPrivateAndShowCycle(teacher, studentPage, 'pdf-from-my-files', /Close PDF/);

  // 2. Open the whiteboard from My files: private.
  await openMyFiles(teacher);
  await files(teacher).getByPlaceholder('Search all my files').fill('Private board test');
  await files(teacher).locator('.tf-card', { hasText: 'Private board test' }).locator('.tf-thumb').click();
  await expect(files(teacher)).toBeHidden({ timeout: 60000 });
  await expectPrivateAndShowCycle(teacher, studentPage, 'whiteboard-from-my-files', /Close whiteboard/);

  // 3. Open from the Recent row, one click: private.
  const recent = teacher.locator('.cp-recent-card');
  await expect(recent.first()).toBeVisible({ timeout: 60000 });
  await shot(teacher, 'start-screen-recent-row');
  await recent.first().click();
  await expect(teacher.locator('#cpBoardShare')).toBeVisible({ timeout: 60000 });
  await expectPrivateAndShowCycle(teacher, studentPage, 'recent-card', /Close/);

  // 4. Nothing was ever sent to the class: Sent to this class is unchanged.
  const sentAfter = await teacher.evaluate(async () => (await (window as any).FTTSavedWork.worksheets.list()).length);
  expect(sentAfter).toBe(sentBefore);
});
