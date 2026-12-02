import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "Highlight box" (and "Highlight ellipse") must be in the Shapes menu everywhere a student draws:
//   1. the student's OWN whiteboard (opened by the teacher with Student Whiteboards), drawn on and seen by the teacher;
//   2. drawing on the teacher's shared board when the teacher allows it (the lesson overlay's own toolbar);
//   3. the student's shared screen (the shared toolbar opens while sharing when the teacher allows drawing).
// Runs on a preview channel of fun-torah-tools-staging in the session's own temporary class, never TEST-ALEF / TEST-BEIS.
//   FTT_WB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WB_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_HB_SHOTS || path.join('staging-results', 'highlight-tool-kinds-shots');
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
test.beforeAll(() => { CLASS = helper('create', '--name', 'hl-kinds', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
test.afterAll(async () => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

async function newPage(browser: Browser, width = 1400, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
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
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8);
  await page.mouse.up();
};
// The titles of the rows in the Shapes menu of the shared drawing toolbar.
async function shapesMenu(page: Page) {
  await page.locator('#fttAnnotate button[data-tool="shape"]').click();
  const rows = page.locator('#fttAnnotate .fa-fly button');
  await expect(rows.first()).toBeVisible({ timeout: 10000 });
  return rows.evaluateAll(list => list.map(b => (b as HTMLElement).title));
}
const pixel = (page: Page, selector: string, fx: number, fy: number) => page.evaluate(({ selector, fx, fy }) => {
  const c = document.querySelector(selector) as HTMLCanvasElement;
  const ctx = c.getContext('2d')!;
  const d = ctx.getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data;
  return Array.from(d);
}, { selector, fx, fy });


const marks = (page: Page) => page.evaluate(() => (window as any).ClassPointerBridge.highlights().map((s: any) => ({ id: s.id, owner: s.owner, tool: s.tool, color: String(s.color).toLowerCase() })));
const titles = (page: Page) => page.locator('#fttAnnotate .fa-fly button').evaluateAll(list => list.map(b => (b as HTMLElement).title));
const toolButton = (page: Page, tool: string) => page.locator('#fttAnnotate button[data-tool="' + tool + '"]');

test('teacher: Highlight opens Freehand / Box / Ellipse, remembers the choice, shares one color, and Shapes keeps them', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.locator('[data-source="openWhiteboard"]').click();
  await expect(teacher.locator('#cpBoardShare')).toContainText('Private', { timeout: 30000 });
  await toolButton(teacher, 'highlight').click();
  await expect(teacher.locator('#fttAnnotate .fa-fly button').first()).toBeVisible();
  expect((await titles(teacher)).slice(0, 3)).toEqual(['Freehand', 'Box', 'Ellipse']);
  await shot(teacher, 'teacher-highlight-menu-freehand-box-ellipse');
  await teacher.locator('#fttAnnotate .fa-fly button[title="Box"]').click();
  const stage = (await teacher.locator('#pdfContent').boundingBox())!;
  await drag(teacher, { x: stage.x + stage.width * 0.2, y: stage.y + stage.height * 0.3 }, { x: stage.x + stage.width * 0.4, y: stage.y + stage.height * 0.4 });
  await toolButton(teacher, 'highlight').click();
  await teacher.locator('#fttAnnotate .fa-fly button[title="Ellipse"]').click();
  await drag(teacher, { x: stage.x + stage.width * 0.5, y: stage.y + stage.height * 0.3 }, { x: stage.x + stage.width * 0.7, y: stage.y + stage.height * 0.45 });
  await toolButton(teacher, 'highlight').click();
  await teacher.locator('#fttAnnotate .fa-fly button[title="Freehand"]').click();
  await drag(teacher, { x: stage.x + stage.width * 0.2, y: stage.y + stage.height * 0.7 }, { x: stage.x + stage.width * 0.5, y: stage.y + stage.height * 0.72 });
  const m = await marks(teacher);
  expect(m.map(x => x.tool)).toEqual(['highlight-rectangle', 'highlight-ellipse', 'highlight']);
  expect(m[0].color).toBe(m[1].color);
  expect(m[1].color).toBe(m[2].color);                       // Box, Ellipse and Freehand share the highlight color
  await shot(teacher, 'teacher-box-ellipse-freehand-drawn-same-color');
  // Remembered: Pen, then back to Highlight: the last choice (Freehand) is still the chosen one in the menu.
  await toolButton(teacher, 'pen').click();
  await toolButton(teacher, 'highlight').click();
  await expect(teacher.locator('#fttAnnotate .fa-fly button[title="Freehand"]')).toHaveAttribute('aria-pressed', 'true');
  await shot(teacher, 'teacher-highlight-menu-remembers-freehand');
  // Shapes still lists them.
  await toolButton(teacher, 'shape').click();
  const shapes = await titles(teacher);
  expect(shapes).toContain('Highlight box'); expect(shapes).toContain('Highlight ellipse');
  await shot(teacher, 'teacher-shapes-menu-still-has-highlight-box-and-ellipse');
});

test('student: own whiteboard Highlight menu draws a box and remembers it; Shapes keeps the highlight shapes', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student, studentAccounts[0]);
  await expect(teacher.getByText(/ of \d+ joined/)).toBeVisible({ timeout: 120000 });
  await teacher.getByRole('button', { name: /^Student Whiteboards/ }).click();
  await expect(student.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  await expect(toolButton(student, 'highlight')).toBeVisible({ timeout: 30000 });
  await toolButton(student, 'highlight').click();
  await expect(student.locator('#fttAnnotate .fa-fly button').first()).toBeVisible();
  expect(await titles(student)).toEqual(['Freehand', 'Box', 'Ellipse']);
  await shot(student, 'student-own-whiteboard-highlight-menu');
  await student.locator('#fttAnnotate .fa-fly button[title="Box"]').click();
  const canvas = (await student.locator('#myBoard canvas').first().boundingBox())!;
  await drag(student, { x: canvas.x + canvas.width * 0.25, y: canvas.y + canvas.height * 0.3 }, { x: canvas.x + canvas.width * 0.55, y: canvas.y + canvas.height * 0.55 });
  await expect.poll(async () => (await pixel(student, '#myBoard canvas', 0.4, 0.425)).slice(0, 3).join(','), { timeout: 15000 }).not.toBe('255,255,255');
  await shot(student, 'student-own-whiteboard-box-drawn-from-highlight-menu');
  // The choice is remembered: another tool, then Highlight again keeps Box.
  await toolButton(student, 'pen').click();
  await toolButton(student, 'highlight').click();
  await expect(student.locator('#fttAnnotate .fa-fly button[title="Box"]')).toHaveAttribute('aria-pressed', 'true');
  await shot(student, 'student-highlight-menu-remembers-box');
  await teacher.locator('#boardsView .board-tile').first().click();
  await expect.poll(async () => { try { return (await pixel(teacher, '#boardsView .boards-focus canvas, #boardsView canvas:not([hidden])', 0.4, 0.425)).slice(0, 3).join(','); } catch { return 'none'; } }, { timeout: 30000 }).not.toBe('255,255,255');
  await shot(teacher, 'teacher-sees-student-box');
  await toolButton(student, 'shape').click();
  expect(await titles(student)).toContain('Highlight box');
  await shot(student, 'student-shapes-menu-still-has-highlight-box');
});

test('student: the lesson overlay Highlight button opens Freehand / Box / Ellipse and both reach the teacher in one highlight color', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student, studentAccounts[1]);
  await expect(teacher.getByText(/ of \d+ joined/)).toBeVisible({ timeout: 120000 });
  await teacher.locator('[data-source="openWhiteboard"]').click();
  await expect(teacher.locator('#cpBoardShare')).toBeVisible({ timeout: 30000 });
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
  await teacher.evaluate(() => (window as any).ClassPointerRoster.setAll('highlight'));
  const overlay = student.locator('#fttTeacherLessonOverlay');
  await expect(overlay).toBeVisible({ timeout: 90000 });
  await expect.poll(async () => (await overlay.evaluate(el => ((el.querySelector('video') as HTMLVideoElement | null)?.videoWidth || 0) > 0)), { timeout: 90000 }).toBe(true);
  const highlight = overlay.locator('#fttLessonDrawTools > button[title="Highlight"]');
  await expect(highlight).toBeVisible({ timeout: 60000 });
  await highlight.click();
  await expect(overlay.locator('#fttHighlightKinds button')).toHaveText(['Freehand', 'Box', 'Ellipse']);
  await shot(student, 'student-lesson-overlay-highlight-menu');
  await overlay.locator('#fttHighlightKinds button[data-kind="highlight-rectangle"]').click();
  const hb = (await overlay.locator('video').first().boundingBox())!;
  await drag(student, { x: hb.x + hb.width * 0.3, y: hb.y + hb.height * 0.4 }, { x: hb.x + hb.width * 0.6, y: hb.y + hb.height * 0.55 });
  await highlight.click();
  await overlay.locator('#fttHighlightKinds button[data-kind="highlight"]').click();
  await drag(student, { x: hb.x + hb.width * 0.3, y: hb.y + hb.height * 0.7 }, { x: hb.x + hb.width * 0.7, y: hb.y + hb.height * 0.72 });
  await expect.poll(async () => (await marks(teacher)).length, { timeout: 30000 }).toBe(2);
  const m = await marks(teacher);
  expect(m.map(x => x.tool).sort()).toEqual(['highlight', 'highlight-rectangle']);
  expect(m[0].color).toBe(m[1].color);                         // one highlight color for both kinds
  await shot(student, 'student-lesson-overlay-box-and-freehand-same-color');
  await shot(teacher, 'teacher-sees-student-box-and-freehand');
});
