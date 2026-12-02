import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Fill-in PDF worksheets: the teacher puts answer boxes (typed answer, checkbox, drawing area) on a PDF and sends it to the
// class; two students fill in their own copies, which save themselves in My files; the teacher looks at and marks them.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
//   FTT_WS_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WS_SHOTS || path.join('staging-results', 'worksheet-fill-in-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentA = credentials?.studentAccounts.find(a => a.classId === CLASS && a.name === 'Test Student A1');
const studentB = credentials?.studentAccounts.find(a => a.classId === CLASS && a.name === 'Test Student A2');
test.skip(!SITE || !teacherAccount || !studentA || !studentB, 'Needs FTT_WS_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const stamp = new Date().toISOString().replace(/\D/g, '').slice(4, 12);
const SHEET = 'E2E Chumash worksheet ' + stamp;
const ANY = /E2E Chumash worksheet \d+/; // every test worksheet of this kind, from this run or an earlier one that stopped half way
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// A real two-page PDF with a few printed questions (English; the answers are typed in Hebrew and English).
function makePdf(): Buffer {
  const pageText = [
    ['Chumash - Parshas Vayera', 'Question 1: Who were the three guests of Avraham?', 'Question 2: Tick the box if Sarah laughed.', 'Question 3: Draw the tent of Avraham.'],
    ['Page 2', 'Question 4: Why did Avraham run to the guests?']
  ];
  const objs: string[] = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>');
  const contents = pageText.map(lines => {
    let y = 740;
    const body = lines.map((line, i) => { const t = `BT /F1 ${i === 0 ? 22 : 15} Tf 50 ${y} Td (${line}) Tj ET\n`; y -= i === 0 ? 60 : 150; return t; }).join('');
    return `<< /Length ${body.length} >>\nstream\n${body}endstream`;
  });
  objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>');
  objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>');
  objs.push(contents[0]); objs.push(contents[1]);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = '%PDF-1.4\n'; const offsets: number[] = [];
  objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

async function newPage(browser: Browser, width = 1400, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  // A preview address is not in the staging bucket's CORS list (only the main staging address is): give the file answers the
  // header they need so pictures and PDFs can be read in these tests. A real address is on the list.
  await ctx.route(/(firebasestorage|storage)\.googleapis\.com/, async route => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    try {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
    } catch (_) { await route.abort().catch(() => undefined); }
  });
  const page = await ctx.newPage();
  page.on('dialog', dialog => { dialog.accept().catch(() => undefined); });
  return page;
}

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: /^Whiteboard/ })).toBeVisible({ timeout: 60000 });
}

async function signInStudent(page: Page, account: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(account.name);
  await page.locator('#classPinInput').fill(account.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const myFiles = (page: Page) => page.goto(`${SITE}/class-pointer-prototype/my-files.html`, { waitUntil: 'domcontentloaded' });
const tile = (page: Page) => page.locator('article.mf-item', { hasText: SHEET }).first();

// ---------- Teacher: boxes on a PDF, saved to reuse, sent to the class ----------
test('teacher puts answer boxes on a PDF, saves it to reuse, and sends it to the class', async ({ browser }) => {
  const teacher = await newPage(browser, 1500, 950);
  await openTeacherClassroom(teacher);
  await shot(teacher, 'teacher-classroom');

  // "Fill-in worksheet" is one of the choices on the start screen, next to Whiteboard and PDF.
  await expect(teacher.locator('.cp-source-tile[data-source=pointerWorksheet]')).toBeVisible();
  await shot(teacher, 'teacher-start-screen-with-fill-in-worksheet-choice');
  await teacher.locator('.cp-source-tile[data-source=pointerWorksheet]').click();
  const files = teacher.locator('dialog#fttTeacherFiles');
  await expect(files).toBeVisible();
  await expect(files.getByRole('heading', { name: /Fill-in worksheets/ })).toBeVisible();
  await shot(teacher, 'teacher-fill-in-worksheets-start');

  // Upload a PDF to start from (the "Upload a PDF and add answer boxes" button asks for the file, then opens the box editor).
  const chooser = teacher.waitForEvent('filechooser');
  await files.getByRole('button', { name: /Upload a PDF and add answer boxes/ }).click();
  await (await chooser).setFiles({ name: SHEET + '.pdf', mimeType: 'application/pdf', buffer: makePdf() });
  const editor = teacher.locator('#fttWsEditor');
  await expect(editor).toBeVisible({ timeout: 30000 });
  await expect(editor.locator('.we-stage canvas')).toBeVisible({ timeout: 30000 });
  await shot(teacher, 'teacher-editor-empty-pdf');

  const stage = editor.locator('.we-stage');
  const box = async () => (await stage.boundingBox())!;
  const drag = async (fx0: number, fy0: number, fx1: number, fy1: number) => {
    const b = await box();
    await teacher.mouse.move(b.x + b.width * fx0, b.y + b.height * fy0);
    await teacher.mouse.down();
    await teacher.mouse.move(b.x + b.width * fx1, b.y + b.height * fy1, { steps: 8 });
    await teacher.mouse.up();
  };
  // 1. A typed answer, labelled. Question 1 is near the top of page 1.
  await editor.getByRole('button', { name: /Typed answer/ }).click();
  await drag(0.08, 0.17, 0.80, 0.22);
  await editor.getByLabel('Label for this box').fill('Answer 1');
  // 2. A checkbox: a single click makes a usual-sized one.
  await editor.getByRole('button', { name: /Checkbox/ }).click();
  const b = await box();
  await teacher.mouse.click(b.x + b.width * 0.10, b.y + b.height * 0.425);
  // 3. A drawing area.
  await editor.getByRole('button', { name: /Drawing area/ }).click();
  await drag(0.08, 0.55, 0.78, 0.82);
  await editor.getByLabel('Label for this box').fill('Draw the tent');
  await expect(editor.locator('.we-box')).toHaveCount(3);
  await shot(teacher, 'teacher-editor-three-boxes-on-page-1');

  // Move one box, resize another (the corner handle shows on the selected box).
  const text = editor.locator('.we-box').first();
  await text.click();
  const tb = (await text.boundingBox())!;
  await teacher.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await teacher.mouse.down();
  await teacher.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2 + 6, { steps: 4 });
  await teacher.mouse.up();
  const handle = editor.locator('.we-box.we-on .we-handle');
  const hb = (await handle.boundingBox())!;
  await teacher.mouse.move(hb.x + 6, hb.y + 6);
  await teacher.mouse.down();
  await teacher.mouse.move(hb.x + 26, hb.y + 12, { steps: 4 });
  await teacher.mouse.up();

  // Page 2: another typed answer.
  await editor.getByRole('button', { name: 'Next page' }).click();
  await expect(editor.getByText('Page 2 of 2')).toBeVisible();
  await editor.getByRole('button', { name: /Typed answer/ }).click();
  await drag(0.08, 0.28, 0.80, 0.34);
  await editor.getByLabel('Label for this box').fill('Answer 4');
  await expect(editor.getByText('4 in all')).toBeVisible();
  await shot(teacher, 'teacher-editor-page-2-box');

  // Save only (it stays in My files to use again).
  await editor.getByRole('button', { name: /^💾 Save$/ }).click();
  await expect(editor.locator('.we-status')).toContainText('Saved in My files', { timeout: 60000 });
  await shot(teacher, 'teacher-editor-saved-to-reuse');

  // Save and send to the class: the usual "Send to the class?" question comes first.
  await editor.getByRole('button', { name: /Save and send to class/ }).click();
  const ask = teacher.locator('dialog', { hasText: 'Send to the class?' });
  await expect(ask).toBeVisible({ timeout: 60000 });
  await shot(teacher, 'teacher-send-to-class-question');
  await ask.getByRole('button', { name: 'Send to class' }).click();
  await expect(editor).toHaveCount(0, { timeout: 60000 });
  await shot(teacher, 'teacher-after-send');

  // The worksheet is in the library with its boxes, ready to reuse: open it again and the boxes are all there.
  await teacher.locator('.cp-source-tile[data-source=pointerWorksheet]').click();
  const row = library.locator('.pointer-library-row', { hasText: SHEET }).first();
  await expect(row).toContainText('4 answer boxes', { timeout: 30000 });
  await expect(library.getByText('Worksheets sent to this class')).toBeVisible({ timeout: 30000 });
  await shot(teacher, 'teacher-worksheet-saved-to-reuse-in-library');
  await row.getByRole('button', { name: /Edit boxes/ }).click();
  await expect(editor).toBeVisible({ timeout: 30000 });
  await expect(editor.locator('.we-box')).toHaveCount(3);
  await expect(editor.getByText('4 in all')).toBeVisible();
  await shot(teacher, 'teacher-editor-reopened-boxes-kept');
  await editor.getByRole('button', { name: '← Close' }).click();
});

// ---------- Two students fill in their own copies ----------
async function fillIn(student: Page, who: 'A' | 'B') {
  await signInStudent(student, who === 'A' ? studentA! : studentB!);
  await myFiles(student);
  await expect(tile(student)).toBeVisible({ timeout: 60000 });
  await expect(tile(student)).toContainText('From my teacher');
  if (who === 'A') await shot(student, 'student-a-my-files-new-worksheet');
  await tile(student).getByRole('button', { name: 'Open' }).click();
  const layer = student.locator('.ftt-ws-layer');
  await expect(layer.locator('.ftt-ws-box')).toHaveCount(3, { timeout: 60000 });
  await expect(student.locator('#viewerProgress')).toHaveText('0 of 4 answered');
  if (who === 'A') await shot(student, 'student-a-worksheet-opened-boxes');

  const answer = layer.locator('textarea');
  if (who === 'A') {
    await answer.first().click();
    await student.keyboard.type('שרה, אברהם ושלושה מלאכים');
    await layer.locator('[role=checkbox]').click();
    const canvas = layer.locator('.ftt-ws-draw canvas');
    const cb = (await canvas.boundingBox())!;
    await student.mouse.move(cb.x + cb.width * 0.2, cb.y + cb.height * 0.7);
    await student.mouse.down();
    await student.mouse.move(cb.x + cb.width * 0.5, cb.y + cb.height * 0.2, { steps: 8 });
    await student.mouse.move(cb.x + cb.width * 0.8, cb.y + cb.height * 0.7, { steps: 8 });
    await student.mouse.move(cb.x + cb.width * 0.2, cb.y + cb.height * 0.7, { steps: 8 });
    await student.mouse.up();
    await expect(student.locator('#viewerProgress')).toHaveText('3 of 4 answered');
    await shot(student, 'student-a-answers-page-1-hebrew-tick-drawing');
  } else {
    await answer.first().click();
    await student.keyboard.type('Three angels visited Avraham');
    await shot(student, 'student-b-typed-english-answer');
  }
  // It saves by itself: nobody presses Save.
  await expect(student.locator('#viewerSave')).toHaveText('✓ Saved', { timeout: 90000 });
  // Page 2.
  await student.getByRole('button', { name: /Next/ }).click();
  await expect(student.locator('#viewerCount')).toHaveText('Page 2 of 2');
  await expect(layer.locator('textarea')).toHaveCount(1);
  await layer.locator('textarea').click();
  await student.keyboard.type(who === 'A' ? 'כי הוא היה אוהב אורחים' : 'He loved to welcome guests');
  await expect(student.locator('#viewerSave')).toHaveText('✓ Saved', { timeout: 90000 });
  await shot(student, who === 'A' ? 'student-a-page-2-answer-saved' : 'student-b-page-2-answer-saved');
}

test('student A fills in the worksheet in Hebrew, with a tick and a drawing, and it saves by itself', async ({ browser }) => {
  const student = await newPage(browser, 1250, 900);
  await fillIn(student, 'A');
  // Close it and come back: everything is still there (works on any computer: it is in his My files).
  await student.getByRole('button', { name: '← My files' }).click();
  const fresh = await newPage(browser, 1250, 900);
  await signInStudent(fresh, studentA!);
  await myFiles(fresh);
  await expect(tile(fresh)).toBeVisible({ timeout: 60000 });
  await tile(fresh).getByRole('button', { name: 'Open' }).click();
  const layer = fresh.locator('.ftt-ws-layer');
  // It opens where he left off (page 2): go back to page 1.
  await expect(fresh.locator('#viewerCount')).toHaveText(/Page \d of 2/, { timeout: 60000 });
  await expect(layer.locator('.ftt-ws-box')).toHaveCount(1, { timeout: 60000 });
  await expect(layer.locator('textarea')).toHaveValue('כי הוא היה אוהב אורחים');
  await fresh.getByRole('button', { name: /Previous/ }).click();
  await expect(layer.locator('.ftt-ws-box')).toHaveCount(3, { timeout: 60000 });
  await expect(layer.locator('textarea').first()).toHaveValue('שרה, אברהם ושלושה מלאכים');
  await expect(layer.locator('[role=checkbox]')).toHaveAttribute('aria-checked', 'true');
  await expect(fresh.locator('#viewerProgress')).toHaveText('4 of 4 answered');
  await shot(fresh, 'student-a-on-another-computer-answers-kept');
});

test('student B fills in his own copy: English answers, not mixed up with student A', async ({ browser }) => {
  const student = await newPage(browser, 1250, 900);
  await fillIn(student, 'B');
  await student.getByRole('button', { name: '← My files' }).click();
  await expect(tile(student)).toBeVisible({ timeout: 60000 });
  await shot(student, 'student-b-my-files-with-his-copy');
  await tile(student).getByRole('button', { name: 'Open' }).click();
  const layer = student.locator('.ftt-ws-layer');
  // It opens on page 2, where he left off; his page 2 answer is there, then page 1.
  await expect(layer.locator('textarea')).toHaveValue('He loved to welcome guests', { timeout: 60000 });
  await student.getByRole('button', { name: /Previous/ }).click();
  await expect(layer.locator('textarea').first()).toHaveValue('Three angels visited Avraham', { timeout: 60000 });
  await expect(layer.locator('[role=checkbox]')).toHaveAttribute('aria-checked', 'false');
});

// ---------- The teacher looks at both and marks one ----------
test('the teacher sees each boy\'s filled-in worksheet and marks one on the whiteboard', async ({ browser }) => {
  const teacher = await newPage(browser, 1500, 950);
  await openTeacherClassroom(teacher);
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  await teacher.locator('[data-action=quick-files]').click();
  await teacher.locator('#fttTeacherFiles .tf-nav-item', { hasText: 'Student files' }).click();
  const dialog = teacher.locator('dialog.ftt-saved-dialog');
  await expect(dialog).toBeVisible({ timeout: 30000 });
  await expect(dialog.locator('#fttStudentPick')).toBeVisible({ timeout: 45000 });

  for (const [account, shotName] of [[studentB!, 'teacher-sees-student-b-worksheet'], [studentA!, 'teacher-sees-student-a-worksheet']] as const) {
    await dialog.locator('#fttStudentPick').selectOption({ label: account.name });
    const row = dialog.locator('.ftt-saved-row', { hasText: 'Worksheet, 2 pages' }).first();
    await expect(row).toBeVisible({ timeout: 60000 });
    await row.getByRole('button', { name: 'View' }).click();
    const first = teacher.locator('dialog.ftt-saved-dialog img[alt^="Page 1 of the worksheet of"]').first();
    await expect(first).toBeVisible({ timeout: 60000 });
    await expect.poll(() => first.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 30000 }).toBeGreaterThan(50);
    await expect(teacher.locator('dialog.ftt-saved-dialog img[alt^="Page 2 of the worksheet of"]').first()).toBeVisible({ timeout: 60000 });
    await shot(teacher, shotName);
    await teacher.locator('dialog.ftt-saved-dialog').last().locator('button[aria-label=Close]').click().catch(() => undefined);
    await expect(dialog.locator('#fttStudentPick')).toBeVisible();
  }

  // Mark student A's worksheet: its pages open on the whiteboard, with the red pen.
  await dialog.locator('#fttStudentPick').selectOption({ label: studentA!.name });
  const row = dialog.locator('.ftt-saved-row', { hasText: 'Worksheet, 2 pages' }).first();
  await row.getByRole('button', { name: '✏️ Mark' }).click();
  await expect(teacher.locator('.ftt-saved-toast', { hasText: 'Marking the worksheet of' })).toBeVisible({ timeout: 90000 });
  await teacher.waitForTimeout(2500);
  await shot(teacher, 'teacher-marking-student-a-worksheet-on-whiteboard');
  // A tick and a red line with the pen on the page.
  const stage = teacher.locator('#stage');
  const sb = (await stage.boundingBox())!;
  await teacher.mouse.move(sb.x + sb.width * 0.40, sb.y + sb.height * 0.55);
  await teacher.mouse.down();
  await teacher.mouse.move(sb.x + sb.width * 0.43, sb.y + sb.height * 0.62, { steps: 6 });
  await teacher.mouse.move(sb.x + sb.width * 0.50, sb.y + sb.height * 0.45, { steps: 6 });
  await teacher.mouse.up();
  await teacher.waitForTimeout(1500);
  await shot(teacher, 'teacher-marked-with-red-tick');

  // Send the marked copy back to student A, who is in the class right now (his page is open and joined).
  const live = await newPage(browser, 1250, 900);
  await signInStudent(live, studentA!);
  const bar = teacher.locator('.ftt-marking-bar');
  await expect(bar).toContainText("Test Student A1's worksheet");
  await shot(teacher, 'teacher-send-back-to-student-button');
  const note = bar.locator('[role=status]');
  let sent = false;
  for (let attempt = 0; attempt < 6 && !sent; attempt += 1) {
    await bar.getByRole('button', { name: /Send back to student/ }).click();
    await expect(note).not.toHaveText('Sending…', { timeout: 60000 });
    sent = /✓ Sent/.test(await note.innerText());
    if (!sent) await teacher.waitForTimeout(8000); // he may still be joining
  }
  expect(sent, await note.innerText()).toBe(true);
  await shot(teacher, 'teacher-marked-copy-sent-back');
  await expect(live.locator('.ftt-saved-toast', { hasText: 'marked your work' })).toBeVisible({ timeout: 30000 });
  await shot(live, 'student-a-told-his-marked-copy-arrived');
  await myFiles(live);
  const marked = live.locator('article.mf-item', { hasText: 'Marked: ' + SHEET }).first();
  await expect(marked).toBeVisible({ timeout: 60000 });
  await expect(marked.locator('.mf-marked')).toHaveText('✔ Marked');
  await expect(marked).toContainText('From my teacher');
  await shot(live, 'student-a-my-files-with-marked-badge');
  await marked.getByRole('button', { name: 'Open' }).click();
  const picture = live.locator('dialog.ftt-saved-dialog img.ftt-picture').first();
  await expect(picture).toBeVisible({ timeout: 60000 });
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 30000 }).toBeGreaterThan(50);
  await shot(live, 'student-a-opens-his-marked-copy');
  // His own worksheet file was not touched: it has no Marked badge and still has his answers.
  await live.locator('dialog.ftt-saved-dialog button[aria-label=Close]').click().catch(() => undefined);
  await expect(live.locator('article.mf-worksheet', { hasText: SHEET }).locator('.mf-marked')).toHaveCount(0);

  // Student B is signed out (not in the class): the server saves the marked copy straight into his My files.
  await teacher.locator('[data-action=quick-files]').click();
  await teacher.locator('#fttTeacherFiles .tf-nav-item', { hasText: 'Student files' }).click();
  const files = teacher.locator('dialog.ftt-saved-dialog');
  await expect(files).toBeVisible({ timeout: 30000 });
  await files.locator('#fttStudentPick').selectOption({ label: studentB!.name });
  await files.locator('.ftt-saved-row', { hasText: 'Worksheet, 2 pages' }).first().getByRole('button', { name: '✏️ Mark' }).click();
  await expect(bar).toContainText("Test Student A2's worksheet", { timeout: 90000 });
  await bar.getByRole('button', { name: /Send back to student/ }).click();
  await expect(note).toContainText("✓ Saved in Test Student A2's My files", { timeout: 90000 });
  await shot(teacher, 'teacher-marked-copy-saved-for-signed-out-student-b');
  // Pressing it again (after more marking) sends another copy; each press is its own new file.
  await bar.getByRole('button', { name: /Send back to student/ }).click();
  await expect(note).toContainText('✓ Saved in', { timeout: 90000 });

  // Later, student B signs in on his own computer: the notice, the Marked badge, and the marked pages.
  const later = await newPage(browser, 1250, 900);
  await signInStudent(later, studentB!);
  await myFiles(later);
  await expect(later.locator('#mfNotice')).toContainText('Your teacher marked your work', { timeout: 60000 });
  await shot(later, 'student-b-signs-in-later-notice-and-marked-badge');
  const markedB = later.locator('article.mf-item', { hasText: 'Marked: ' + SHEET });
  await expect(markedB.first()).toBeVisible({ timeout: 60000 });
  await expect(markedB.first().locator('.mf-marked')).toHaveText('✔ Marked');
  await expect(markedB.first().locator('.mf-thumb img')).toBeVisible({ timeout: 30000 });
  await markedB.first().getByRole('button', { name: 'Open' }).click();
  const pictureB = later.locator('dialog.ftt-saved-dialog img.ftt-picture').first();
  await expect(pictureB).toBeVisible({ timeout: 60000 });
  await expect.poll(() => pictureB.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 30000 }).toBeGreaterThan(50);
  await shot(later, 'student-b-opens-his-marked-copy');
  await later.locator('dialog.ftt-saved-dialog button[aria-label=Close]').click().catch(() => undefined);
  // Two presses made two new files, and his own worksheet file has no badge.
  await expect(markedB).toHaveCount(2);
  await expect(later.locator('article.mf-worksheet', { hasText: SHEET }).locator('.mf-marked')).toHaveCount(0);
});

// ---------- Tidy up the test data ----------
test('cleanup: the test worksheet is stopped, removed from the library, and the students\' copies are deleted', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.locator('.cp-source-tile[data-source=pointerPdfLibrary]').click();
  const files = teacher.locator('dialog#fttTeacherFiles');
  await expect(files).toBeVisible();
  const confirm = teacher.locator('dialog[aria-label="Please confirm"]');
  // Stop sharing every test worksheet still sent to the class (the "Sent to this class" folder).
  await files.locator('.tf-nav-item[data-view=sent]').click();
  for (let i = 0; i < 6; i += 1) {
    const sent = files.locator('.tf-card', { hasText: ANY }).first();
    if (!(await sent.count())) break;
    await sent.getByRole('button', { name: /More actions/ }).click();
    await files.getByRole('menuitem', { name: 'Stop sharing' }).click();
    await confirm.getByRole('button', { name: 'Stop sharing' }).click();
    await teacher.waitForTimeout(2500);
  }
  // Then delete them from My files.
  await files.locator('.tf-nav-item[data-view=all]').click();
  for (let i = 0; i < 6; i += 1) {
    const mine = files.locator('.tf-card', { hasText: ANY }).first();
    if (!(await mine.count())) break;
    await mine.getByRole('button', { name: /More actions/ }).click();
    await files.getByRole('menuitem', { name: 'Delete' }).click();
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await teacher.waitForTimeout(2500);
  }
  for (const account of [studentA!, studentB!]) {
    const student = await newPage(browser);
    await signInStudent(student, account);
    await myFiles(student);
    for (let i = 0; i < 14; i += 1) {
      const mine = student.locator('article.mf-item', { hasText: ANY }).first();
      if (!(await mine.count())) break;
      await mine.locator('summary').click();
      await mine.getByRole('button', { name: /Delete/ }).click();
      await student.locator('dialog[aria-label="Please confirm"] button').first().click();
      await student.waitForTimeout(2500);
    }
  }
});
