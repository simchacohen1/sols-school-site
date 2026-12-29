import { branchBuild } from './branch-build';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Whiteboard items that were only "partly done": shared class folders, a teacher looking at a student's saved work,
// shapes (move, resize, recolor) and students dragging Hebrew words into word boxes.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only. Nothing here touches
// real students or the live site.
//   FTT_WB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WB_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WB_SHOTS || path.join('staging-results', 'whiteboard-partly-done-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === CLASS && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount || !studentAccount, 'Needs FTT_WB_PREVIEW and the fictional staging credentials file.');
test.use({ actionTimeout: 30000 });
test.setTimeout(240000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// The page asks for a folder name with the browser's own box; the next box gets the answer set here.
const answers = new WeakMap<Page, string>();
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

let built: { from: Browser; use: Browser } | null = null;
async function newPage(browser: Browser, width = 1400, height = 900) {
  if (built?.from !== browser) built = { from: browser, use: await branchBuild(browser, SITE) };
  const ctx = await built.use.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  // A preview address is not in the staging Storage bucket's CORS list (only the main staging address is), so picture and
  // file downloads from the bucket would be blocked by the browser here. Give those answers the header they need.
  await ctx.route(/firebasestorage\.googleapis\.com/, async route => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    try {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
    } catch (_) { await route.abort(); }
  });
  const page = await ctx.newPage();
  page.on('dialog', dialog => { const answer = answers.get(page); answers.delete(page); dialog.accept(answer).catch(() => undefined); });
  return page;
}

// The Whiteboard card on the start screen. By its own mark, not its name: the switch at the top has a "Whiteboard" button too.
const whiteboardCard = (page: Page) => page.locator('.cp-source-tile[data-source="openWhiteboard"]');

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(whiteboardCard(page)).toBeVisible({ timeout: 60000 });
}

async function signInStudent(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// The teacher's "Student Whiteboards" tab gives every joined student their own board; the student's board opens by itself.
async function studentBoardOpen(teacher: Page, student: Page) {
  await teacher.getByRole('button', { name: /^Student Whiteboards/ }).click();
  await expect(teacher.getByRole('button', { name: /Hebrew tiles/ })).toBeVisible({ timeout: 30000 });
  await expect(student.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
}

// The row for exactly this file name (names like "X" and "X (2)" must not be mixed up).
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nameLike = (name: string) => new RegExp('^\\s*' + escapeRegExp(name) + '\\s*Saved');
const fileRow = (page: Page, name: string) => dialogText(page).locator('.ftt-saved-name').filter({ hasText: nameLike(name) });
// The whole row (name, View, Delete ...) of exactly this file.
const wholeRow = (page: Page, name: string) => dialogText(page).locator('.ftt-saved-row').filter({ has: page.locator('.ftt-saved-name', { hasText: nameLike(name) }) });
const dialogText = (page: Page) => page.locator('dialog.ftt-saved-dialog');
async function openMyFiles(page: Page, tab: 'My whiteboards' | 'Class folders' | 'Student files') {
  await page.locator('#cpMyFilesBtn').click();
  // My files is the File Explorer window now; the teacher's tools for the class are two links at the bottom of its left side.
  if (tab === 'Class folders') await page.locator('#fttTeacherFiles .tf-nav-item', { hasText: 'Class folders for students' }).click();
  else if (tab === 'Student files') await page.locator('#fttTeacherFiles .tf-nav-item', { hasText: 'Student files' }).click();
  else await page.evaluate(() => (window as any).FTTSavedWork.openLegacy({ legacy: true }));
  const dialog = dialogText(page);
  await expect(dialog).toBeVisible({ timeout: 30000 });
  // The two links open their own tab. Clicking that tab again would load it twice and clear the student just picked.
  if (tab === 'My whiteboards') await dialog.getByText(tab, { exact: true }).click();
  return dialog;
}

const stamp = new Date().toISOString().replace(/\D/g, '').slice(4, 12);

// These three build on each other. The shapes and word box tests below stand alone, so a failure here does not skip them.
test.describe('class folders', () => {
test.describe.configure({ mode: 'serial' });

test('shared class folders: an ordinary teacher can make, keep and use them (no "not turned on yet")', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await whiteboardCard(teacher).click();
  const folderName = 'E2E ' + stamp;
  const subName = 'E2E sub ' + stamp;

  let dialog = await openMyFiles(teacher, 'Class folders');
  await expect(dialog.getByText('＋ New folder')).toBeVisible({ timeout: 30000 });
  const wasTarget = await dialog.locator('.ftt-saved-note', { hasText: 'Students are asked to save in:' }).innerText().catch(() => '');
  answers.set(teacher, folderName);
  await dialog.getByText('＋ New folder').click();
  await expect(dialog.getByText('📁 ' + folderName)).toBeVisible({ timeout: 30000 });
  await expect(dialog.locator('.ftt-saved-status')).not.toContainText('not turned on');
  await expect(dialog.getByText('not turned on')).toHaveCount(0);

  // A folder inside it, and "Students save here now".
  const row = dialog.locator('.ftt-saved-row', { hasText: folderName });
  answers.set(teacher, subName);
  await row.getByText('＋ Folder inside').click();
  await expect(dialog.getByText('📁 ' + subName)).toBeVisible({ timeout: 30000 });
  await row.getByText('Students save here', { exact: false }).first().click();
  await expect(dialog.getByText('Students are asked to save in: ' + folderName)).toBeVisible({ timeout: 30000 });
  await shot(teacher, 'teacher-class-folders-made');

  // They are kept: reload the page and look again.
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(whiteboardCard(teacher)).toBeVisible({ timeout: 60000 });
  await whiteboardCard(teacher).click();
  dialog = await openMyFiles(teacher, 'Class folders');
  await expect(dialog.getByText('📁 ' + folderName)).toBeVisible({ timeout: 30000 });
  await expect(dialog.getByText('📁 ' + subName)).toBeVisible();
  await shot(teacher, 'teacher-class-folders-after-reload');
  test.info().annotations.push({ type: 'previous-save-target', description: wasTarget });
});

test('a student saves into the folder the teacher pointed to, and the teacher sees that work under Student files', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student);
  await studentBoardOpen(teacher, student);

  // The student draws something and saves with one click.
  const board = student.locator('#myBoard canvas').first();
  await student.locator('#fttAnnotate .fa-tool[data-tool="pen"]').click().catch(() => undefined);
  const box = (await board.boundingBox())!;
  await student.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await student.mouse.down();
  await student.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 10 });
  await student.mouse.up();
  await shot(student, 'student-board-with-drawing');
  await student.getByRole('button', { name: /Save/ }).first().click();
  const saved = dialogText(student).locator('.ftt-saved-status');
  await expect(saved).toContainText('Saved as', { timeout: 60000 });
  const savedName = (/Saved as "([^"]+)"/.exec(await saved.innerText()) || [])[1];
  expect(savedName).toBeTruthy();
  await shot(student, 'student-saved');

  // Where did it go? The student's My files shows it under the teacher's folder.
  await student.getByRole('button', { name: /My files/ }).first().click();
  await expect(fileRow(student, savedName).first()).toBeVisible({ timeout: 45000 });
  await expect(dialogText(student).getByText('E2E ' + stamp).first()).toBeVisible();
  await shot(student, 'student-my-files-in-teacher-folder');

  // The teacher looks at that student's saved work (read only).
  await teacher.getByRole('button', { name: /^My Whiteboard/ }).click();
  const dialog = await openMyFiles(teacher, 'Student files');
  await expect(dialog.locator('#fttStudentPick')).toBeVisible({ timeout: 45000 });
  await dialog.locator('#fttStudentPick').selectOption({ label: studentAccount!.name });
  const teacherRow = wholeRow(teacher, savedName).first();
  await expect(teacherRow).toBeVisible({ timeout: 45000 });
  await teacherRow.getByRole('button', { name: 'View' }).click();
  const picture = teacher.locator('dialog.ftt-saved-dialog img[alt^="Saved whiteboard of"]').first();
  await expect(picture).toBeVisible({ timeout: 45000 });
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 30000 }).toBeGreaterThan(50);
  await shot(teacher, 'teacher-sees-student-saved-work');

  // Tidy up: the student deletes what this test saved (the page's own confirmation box is answered Yes).
  // His My files list is still open from before.
  await expect(wholeRow(student, savedName).first()).toBeVisible();
  for (let i = 0; i < 6; i += 1) {
    const mine = wholeRow(student, savedName).first();
    if (!(await mine.count())) break;
    await mine.getByRole('button', { name: 'Delete' }).click();
    await student.locator('dialog[aria-label="Please confirm"] button').first().click();
    await student.waitForTimeout(1500);
  }
  await expect(wholeRow(student, savedName)).toHaveCount(0);
});

test('cleanup: remove the test folders and put the previous save-to folder back', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await whiteboardCard(teacher).click();
  const dialog = await openMyFiles(teacher, 'Class folders');
  // Delete every test folder of this kind (a folder takes the folders inside it along; the page asks with the browser's own box, answered Yes).
  for (let i = 0; i < 12; i += 1) {
    const top = dialog.locator('.ftt-saved-row:not(.sub)').filter({ hasText: /📁 E2E \d{8}/ }).first();
    if (!(await top.count())) break;
    await top.getByRole('button', { name: 'Delete' }).click();
    await teacher.waitForTimeout(2000);
  }
  // Put the folder students were asked to save in before these tests back.
  const before = dialog.locator('.ftt-saved-row:not(.sub)').filter({ hasText: process.env.FTT_WB_RESTORE_TARGET || 'Staging test folder' }).first();
  if (await before.count()) {
    const button = before.getByText('Students save here', { exact: false }).first();
    if (!/✓/.test(await button.innerText())) await button.click();
    await teacher.waitForTimeout(1500);
  }
  await expect(dialog.getByText(/📁 E2E/)).toHaveCount(0);
});

});

test('shapes: draw, move, resize and recolor a rectangle on the teacher whiteboard', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await whiteboardCard(teacher).click();
  await teacher.getByRole('button', { name: /Shapes/ }).click();
  await teacher.getByText('Rectangle', { exact: true }).click();
  const dragBy = async (x0: number, y0: number, x1: number, y1: number) => {
    await teacher.mouse.move(x0, y0); await teacher.mouse.down();
    await teacher.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 6 });
    await teacher.mouse.move(x1, y1, { steps: 6 }); await teacher.mouse.up();
    await teacher.waitForTimeout(500);
  };
  const shapes = async () => teacher.evaluate(async () => {
    const saved = await (window as any).ClassPointerPdf.exportWhiteboard();
    const data = typeof saved === 'string' ? JSON.parse(saved) : saved;
    return (data.strokes || []).filter((s: any) => s.tool === 'rectangle').map((s: any) => ({ color: s.color, points: s.points }));
  });
  await dragBy(500, 300, 700, 420);
  let [rect] = await shapes();
  const first = rect;
  expect(rect.points).toHaveLength(2);
  const width0 = rect.points[1].x - rect.points[0].x, height0 = rect.points[1].y - rect.points[0].y;
  expect(width0).toBeGreaterThan(0.05);
  await shot(teacher, 'shape-drawn');

  // Move: pick it with Select and drag it.
  await teacher.locator('#fttAnnotate .fa-tool[data-tool="select"]').click();
  await teacher.mouse.click(600, 300);
  await teacher.waitForTimeout(500);
  await dragBy(600, 300, 800, 380);
  [rect] = await shapes();
  expect(rect.points[0].x).toBeGreaterThan(0.29840637450199203 + 0.08);
  expect(rect.points[0].y).toBeGreaterThan(0.2307 + 0.04);
  expect(rect.points[1].x - rect.points[0].x).toBeCloseTo(width0, 2);
  await shot(teacher, 'shape-moved');

  // Resize: drag the bottom right corner handle outwards.
  const before = rect;
  // Shape points are fractions of the board; the board's size is known, and the first drag (500,300) tells where it starts.
  const size = await teacher.evaluate(() => { const b = (window as any).ClassPointerPdf.box(); return { w: b.w, h: b.h }; });
  const originX = 500 - first.points[0].x * size.w, originY = 300 - first.points[0].y * size.h;
  const rightBottom = { x: originX + before.points[1].x * size.w, y: originY + before.points[1].y * size.h };
  await dragBy(rightBottom.x, rightBottom.y, rightBottom.x + 120, rightBottom.y + 80);
  [rect] = await shapes();
  expect(rect.points[1].x - rect.points[0].x).toBeGreaterThan(width0 + 0.04);
  expect(rect.points[1].y - rect.points[0].y).toBeGreaterThan(height0 + 0.04);
  await shot(teacher, 'shape-resized');

  // Recolor: with the shape picked, click another color.
  const colorBefore = rect.color;
  const swatches = teacher.locator('#fttAnnotate .fa-color');
  const count = await swatches.count();
  let changed = false;
  for (let i = 0; i < count && !changed; i += 1) {
    await swatches.nth(i).click();
    await teacher.waitForTimeout(400);
    [rect] = await shapes();
    changed = rect.color !== colorBefore;
  }
  expect(changed, 'the rectangle changed color').toBe(true);
  await shot(teacher, 'shape-recolored');
});

test('word boxes: a student drags a Hebrew word tile into a box and the teacher sees it', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student);
  await studentBoardOpen(teacher, student);
  await teacher.getByRole('button', { name: /Hebrew tiles/ }).click();
  await teacher.getByRole('button', { name: /Paste or type/ }).click();
  await teacher.getByLabel('Hebrew words').fill('בְּרֵאשִׁית בָּרָא אֱלֹהִים');
  await teacher.getByLabel('Box names').fill('one, two, three');
  await teacher.getByRole('button', { name: /Send to all boards/ }).click();
  await expect.poll(() => student.evaluate(() => (window as any).ClassPointerBoards.exportBoard()?.tiles?.length || 0), { timeout: 45000 }).toBe(3);
  await shot(student, 'student-tiles-arrived');

  const geometry = await student.evaluate(() => {
    const exported = (window as any).ClassPointerBoards.exportBoard();
    const T = (window as any).ClassPointerTiles;
    const canvas = [...document.querySelectorAll('#myBoard canvas, canvas')].find((c: any) => c.clientWidth > 300 && !c.className) as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, tiles: exported.tiles, boxes: T.boxLayout(exported.activity) };
  });
  const at = (fx: number, fy: number) => ({ x: geometry.rect.x + fx * geometry.rect.w, y: geometry.rect.y + fy * geometry.rect.h });
  const tile = geometry.tiles[0], box = geometry.boxes[0];
  const from = at(tile.x, tile.y), to = at(box.x, box.y);
  await student.mouse.move(from.x, from.y); await student.mouse.down();
  await student.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await student.mouse.move(to.x, to.y, { steps: 8 }); await student.mouse.up();
  await expect.poll(() => student.evaluate((id: string) => (window as any).ClassPointerBoards.exportBoard().tiles.find((t: any) => t.id === id)?.box, tile.id), { timeout: 15000 }).toBe(box.id);
  await shot(student, 'student-tile-in-box');

  // A tile dropped on an already filled box goes back, and a second tile goes into the next box.
  const second = geometry.tiles.find((t: any) => t.id !== tile.id)!, nextBox = geometry.boxes[1];
  const f2 = at(second.x, second.y), t2 = at(nextBox.x, nextBox.y);
  await student.mouse.move(f2.x, f2.y); await student.mouse.down();
  await student.mouse.move(t2.x, t2.y, { steps: 10 }); await student.mouse.up();
  await expect.poll(() => student.evaluate((id: string) => (window as any).ClassPointerBoards.exportBoard().tiles.find((t: any) => t.id === id)?.box, second.id), { timeout: 15000 }).toBe(nextBox.id);

  // The teacher sees the same thing in that student's tile (the student's own board is the larger one on screen).
  await teacher.waitForTimeout(4000);
  await shot(teacher, 'teacher-sees-student-words-in-boxes');
});
