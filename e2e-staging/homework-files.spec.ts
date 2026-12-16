import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult } from './staging-common';

// Homework photos and files, end to end on the REAL staging homework server (no mocks):
// the fictional TEST-ALEF teacher gives a fresh fictional boy an "Other: send images of workbook" homework;
// the boy picks two photos and a PDF at once, checks them, takes one out, sends the rest; a wrong file type
// is refused; the teacher sees the files for that boy and opens a photo large. The homework is then deleted
// permanently (which also deletes the stored files).
// Run with fresh boys (students=5) on a preview whose page talks to the staging homework server, e.g.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-files.spec.ts"
//     -f students=5 -f preview_url=https://fun-torah-tools-staging--homework-406-preview-<hash>.web.app
const SITE = String(process.env.FTT_HWFILES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWFILES_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = process.env.FTT_HWFILES_BOYS || '';
const SHOTS = process.env.FTT_HWFILES_SHOTS || path.join('staging-results', 'hwfiles-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;

test.skip(!SITE || !teacherAccount || !boys || !boys.boys.length, 'NOT VERIFIED: needs FTT_HWFILES_PREVIEW, fresh boys (students=5) and the fictional teacher');
test.setTimeout(360000);

// A tiny real PDF (one page with a line of text).
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
  '4 0 obj<</Length 52>>stream\nBT /F1 18 Tf 30 100 Td (Fictional workbook scan) Tj ET\nendstream endobj\n' +
  '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

// A real photo-sized JPG drawn in the browser, so the boy's page has something genuine to shrink and send.
async function photo(page: Page, label: string, color: string): Promise<Buffer> {
  const b64 = await page.evaluate(({ label, color }) => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2200;
    const x = c.getContext('2d')!; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#fff'; x.fillRect(150, 150, 2700, 1900);
    x.fillStyle = '#1a2744'; x.font = 'bold 160px sans-serif'; x.fillText(label, 260, 500);
    x.font = '90px sans-serif'; for (let i = 0; i < 9; i++) x.fillText('Line ' + (i + 1) + ': fictional workbook answer', 260, 760 + i * 130);
    return c.toDataURL('image/jpeg', 0.95).split(',')[1];
  }, { label, color });
  return Buffer.from(b64, 'base64');
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('a boy sends workbook photos and a PDF with his homework; his teacher opens them large', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, boy = boys!.boys[0];
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const sCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage(), s = await sCtx.newPage();
  const tw = await watchPage(t), sw = await watchPage(s);
  const title = 'Workbook photos ' + Date.now();
  let assignmentId = '', openedHomework = false;
  const teacherApi = (body: any) => t.evaluate(async b => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    return (window as any).HomeworkCommon.call(b, token);
  }, { classId, ...body });
  try {
    // ---- teacher gives the homework (one "Other" part: send images of workbook) ----
    await signInAdult(t, teacherAccount!, SITE);
    await t.goto(SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    const made = await teacherApi({ action: 'create', title, details: 'Take pictures of workbook pages 12 and 13 and send them.',
      studentIds: [boy.id], items: [{ type: 'other', note: 'Send images of workbook' }], autoDone: true, publishNow: true });
    assignmentId = made.id;
    expect(assignmentId).toBeTruthy();
    // Every tool starts closed: the teacher opens Homework for this class for an hour (what the 🔒 panel writes).
    await t.evaluate(async ({ cls, until }) => {
      await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until);
    }, { cls: classId, until: Date.now() + 60 * 60 * 1000 });
    openedHomework = true;

    // ---- the boy ----
    await signInStudent(s, { name: boy.name, passcode: boy.passcode, classId }, SITE);
    await s.goto(SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    const card = s.locator('[data-assignment-card="' + assignmentId + '"]');
    await expect(card).toBeVisible({ timeout: 45000 });
    await card.locator('summary').click();
    const box = card.locator('[data-files-box="' + assignmentId + '"]');
    await expect(box.getByRole('button', { name: '📎 Upload photos/files' })).toBeVisible();
    await expect(card.getByRole('button', { name: /Record/ })).toBeVisible(); // the microphone is still there
    await card.scrollIntoViewIfNeeded();
    await shot(s, '01-boy-homework-has-upload-button');

    // A wrong file type is refused, nothing is queued.
    await box.locator('[data-files-input]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(box.locator('.conversation-feedback')).toContainText('can’t be sent. Send photos or PDF files only.');
    await expect(box.locator('[data-files-pending]')).toHaveCount(0);

    // Several at once: two photos and a PDF. He sees them before sending.
    const p1 = await photo(s, 'Workbook page 12', '#2d7ecc'), p2 = await photo(s, 'Workbook page 13', '#17834a'), p3 = await photo(s, 'Blurry photo', '#c03030');
    await box.locator('[data-files-input]').setInputFiles([
      { name: 'page 12.jpg', mimeType: 'image/jpeg', buffer: p1 },
      { name: 'blurry.jpg', mimeType: 'image/jpeg', buffer: p3 },
      { name: 'page 13.jpg', mimeType: 'image/jpeg', buffer: p2 },
      { name: 'scan.pdf', mimeType: 'application/pdf', buffer: PDF },
    ]);
    await expect(box.locator('[data-files-pending]')).toHaveCount(4, { timeout: 30000 });
    await expect(box).toContainText('Check before sending · 4 files');
    await expect(box.locator('[data-files-pending] img')).toHaveCount(3);
    await box.scrollIntoViewIfNeeded();
    await shot(s, '02-boy-checks-4-files-before-sending');

    // He takes the blurry one out.
    await box.getByRole('button', { name: 'Take out blurry.jpg' }).click();
    await expect(box.locator('[data-files-pending]')).toHaveCount(3);
    await expect(box).not.toContainText('blurry');
    await shot(s, '03-boy-took-one-out');

    const sends: any[] = [];
    s.on('request', r => { if (/homeworkPortal/.test(r.url()) && r.method() === 'POST') { const b = r.postDataJSON(); if (b && b.action === 'fileAdd') sends.push(b); } });
    await box.locator('[data-files-send]').click();
    const fresh = s.locator('[data-files-box="' + assignmentId + '"]');
    await expect(fresh.locator('.conversation-feedback')).toContainText('3 files sent to your teacher ✓', { timeout: 60000 });
    await expect(fresh.locator('[data-file-id]')).toHaveCount(3);
    await expect(fresh).toContainText('Sent to your teacher · 3');
    // Photos were made smaller before sending (a 3000 px photo goes as at most 2000 px, well under 4 MB).
    expect(sends.length).toBe(3);
    for (const b of sends) expect(b.dataURL.length).toBeLessThan(4 * 1000 * 1000 * 1.4);
    await fresh.scrollIntoViewIfNeeded();
    await shot(s, '04-boy-sent-3-files');

    // After a reload the files are still there (saved on the server), and he can open one large.
    await s.reload({ waitUntil: 'domcontentloaded' });
    const again = s.locator('[data-assignment-card="' + assignmentId + '"]');
    await again.locator('summary').click();
    const sent = again.locator('[data-files-box="' + assignmentId + '"] [data-file-id]');
    await expect(sent).toHaveCount(3, { timeout: 45000 });
    // Thumbnails load from the server once they come into view.
    await sent.first().scrollIntoViewIfNeeded();
    await expect(sent.first().locator('img')).toBeVisible({ timeout: 30000 });
    await expect(sent.nth(1).locator('img')).toBeVisible({ timeout: 30000 });

    // Phone size: the box fits without sideways scrolling.
    await s.setViewportSize({ width: 390, height: 844 });
    await again.locator('[data-files-box]').scrollIntoViewIfNeeded();
    expect(await s.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await shot(s, '05-boy-phone-size');

    // ---- the teacher sees them for that boy and opens one large ----
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    await t.locator('#openAssignments').click();
    // One Assignments view: his name on this assignment's card is green and waiting (he sent work).
    const tile = t.locator('[data-assignment-id="' + assignmentId + '"] .track-tile[data-boy="' + boy.id + '"]');
    await expect(tile).toHaveClass(/k-handed/);
    await expect(tile).toContainText('📎 3');
    await tile.click();
    const panel = t.locator('#boyPanel');
    await expect(panel).toContainText('📎 Photos & files from');
    await expect(panel.locator('[data-file-id]')).toHaveCount(3);
    await panel.locator('.home-files').scrollIntoViewIfNeeded();
    await expect(panel.locator('[data-file-id] img')).toHaveCount(2, { timeout: 30000 });
    await shot(t, '06-teacher-sees-boys-files');
    await panel.locator('[data-file-id]').first().locator('.hwf-thumb').click();
    const viewer = t.locator('#hwFileViewer');
    await expect(viewer).toBeVisible();
    await expect(viewer.locator('img.hwf-big')).toBeVisible({ timeout: 30000 });
    await expect(viewer).toContainText('1 of 3');
    expect(await viewer.locator('img.hwf-big').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(1000);
    await shot(t, '07-teacher-opens-photo-large');
    await viewer.getByRole('button', { name: 'Next →' }).click();
    await expect(viewer).toContainText('2 of 3');
    await viewer.getByRole('button', { name: 'Next →' }).click();
    await expect(viewer).toContainText('3 of 3');
    await expect(viewer.locator('iframe.hwf-pdf')).toBeVisible({ timeout: 30000 });
    await shot(t, '08-teacher-opens-pdf');
    await viewer.getByRole('button', { name: '✕ Close' }).click();
    await expect(viewer).toBeHidden();

    // ---- the boy removes one; the teacher list follows ----
    s.once('dialog', d => d.accept());
    await s.setViewportSize({ width: 1366, height: 768 });
    const firstName = await sent.first().locator('.hwf-name').textContent();
    await sent.first().locator('[data-file-remove]').click();
    await expect(s.locator('[data-files-box="' + assignmentId + '"] [data-file-id]')).toHaveCount(2, { timeout: 30000 });
    const list = await teacherApi({ action: 'teacherList' });
    const row = list.assignments.find((a: any) => a.id === assignmentId);
    expect(row.students[boy.id].files.map((f: any) => f.name)).not.toContain(firstName);
    expect(row.students[boy.id].files.length).toBe(2);

    // ---- Monday 14 Dec 2026: the teacher marks him done, then he sends ANOTHER photo ----
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    await t.locator('#openAssignments').click();
    await tile.click();
    await panel.getByRole('button', { name: /^Mark done for/ }).click();
    await expect(tile).toHaveClass(/k-done/, { timeout: 30000 });
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('.home-tabs')).toBeVisible({ timeout: 45000 });
    const doneCard = s.locator('[data-assignment-card="' + assignmentId + '"]');
    if (!await doneCard.isVisible()) await s.getByRole('tab', { name: /Finished|Done/ }).click();
    await doneCard.locator('summary').click();
    const doneBox = doneCard.locator('[data-files-box="' + assignmentId + '"]');
    await expect(doneBox.locator('[data-file-remove]')).toHaveCount(0); // what was checked stays
    await doneBox.locator('[data-files-input]').setInputFiles({ name: 'page 14.jpg', mimeType: 'image/jpeg', buffer: await photo(s, 'Workbook page 14', '#7a3cc0') });
    await doneBox.locator('[data-files-send]').click({ timeout: 30000 });
    await expect(s.locator('[data-files-box="' + assignmentId + '"] .conversation-feedback')).toContainText('Sent to your teacher ✓', { timeout: 60000 });
    await expect(s.locator('[data-files-box="' + assignmentId + '"] [data-file-id]')).toHaveCount(3);
    await doneBox.scrollIntoViewIfNeeded();
    await shot(s, '09-boy-sends-another-photo-after-done');
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    await t.locator('#openAssignments').click();
    await expect(tile).toHaveClass(/k-handed/, { timeout: 30000 });
    await tile.click();
    await expect(panel).toContainText('already done and sent something new');
    await shot(t, '10-teacher-sees-the-new-photo-waiting');
    await panel.getByRole('button', { name: /^Seen/ }).click();
    await expect(tile).toHaveClass(/k-done/, { timeout: 30000 });
    await shot(t, '11-teacher-pressed-seen-he-stays-done');

    expect(tw.productionRequests).toEqual([]);
    expect(sw.productionRequests).toEqual([]);
    expect(sw.pageErrors).toEqual([]);
    expect(tw.pageErrors).toEqual([]);
  } finally {
    // Delete the homework permanently (its stored files go with it), even when the test failed.
    if (assignmentId) await teacherApi({ action: 'deletePermanently', assignmentId, confirm: true }).catch(() => undefined);
    if (openedHomework) await t.evaluate(async cls => {
      await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').remove();
    }, boys!.classId).catch(() => undefined);
    await tCtx.close(); await sCtx.close();
  }
});
