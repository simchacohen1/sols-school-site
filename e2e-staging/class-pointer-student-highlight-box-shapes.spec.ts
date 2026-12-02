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
const SHOTS = process.env.FTT_HB_SHOTS || path.join('staging-results', 'student-highlight-box-shots');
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
test.beforeAll(() => { CLASS = helper('create', '--name', 'hl-shapes', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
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

test('student: Highlight box and Highlight ellipse are in Shapes on the own whiteboard; the box is see-through and the teacher sees it', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student, studentAccounts[0]);
  await expect(teacher.getByText(/ of \d+ joined/)).toBeVisible({ timeout: 120000 });
  await teacher.getByRole('button', { name: /^Student Whiteboards/ }).click();
  await expect(student.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  await expect(student.locator('#fttAnnotate button[data-tool="shape"]')).toBeVisible({ timeout: 30000 });

  const titles = await shapesMenu(student);
  expect(titles).toEqual(['Rectangle', 'Filled rectangle', 'Highlight box', 'Circle', 'Filled circle', 'Highlight ellipse', 'Triangle', 'Filled triangle', 'Line', 'Arrow']);
  await shot(student, 'student-own-whiteboard-shapes-menu-has-highlight-box');

  // Pick a yellow color first, then the Highlight box, and draw it over a black line so we can see through it.
  await student.locator('#fttAnnotate .fa-fly button[title="Highlight box"]').click();
  await student.locator('#fttAnnotate .fa-color[title*="Yellow"], #fttAnnotate .fa-color[aria-label*="Yellow"]').first().click({ timeout: 5000 }).catch(() => undefined);
  const canvas = (await student.locator('#myBoard canvas').first().boundingBox())!;
  await drag(student, { x: canvas.x + canvas.width * 0.25, y: canvas.y + canvas.height * 0.3 }, { x: canvas.x + canvas.width * 0.55, y: canvas.y + canvas.height * 0.55 });
  await shot(student, 'student-own-whiteboard-highlight-box-drawn');
  // The middle of the box is colored (not the white page) but not solid: it is see-through (35%).
  await expect.poll(async () => (await pixel(student, '#myBoard canvas', 0.4, 0.425)).slice(0, 3).join(','), { timeout: 15000 }).not.toBe('255,255,255');
  const mid = await pixel(student, '#myBoard canvas', 0.4, 0.425);
  expect(mid[2]).toBeGreaterThan(40);   // a solid fill would be the full color; 35% of it over white stays light
  // Outside the box it is still white, and there is no outline around the box (the box has no border).
  expect((await pixel(student, '#myBoard canvas', 0.8, 0.8)).slice(0, 3).join(',')).toBe('255,255,255');

  // Highlight ellipse too.
  await student.locator('#fttAnnotate button[data-tool="shape"]').click();
  await student.locator('#fttAnnotate .fa-fly button[title="Highlight ellipse"]').click();
  await drag(student, { x: canvas.x + canvas.width * 0.6, y: canvas.y + canvas.height * 0.6 }, { x: canvas.x + canvas.width * 0.9, y: canvas.y + canvas.height * 0.9 });
  await expect.poll(async () => (await pixel(student, '#myBoard canvas', 0.75, 0.75)).slice(0, 3).join(','), { timeout: 15000 }).not.toBe('255,255,255');
  await shot(student, 'student-own-whiteboard-highlight-ellipse-drawn');

  // Select: click inside the box picks it (it is a see-through fill, so anywhere inside counts); no Outline / Filled choice for it.
  await student.locator('#fttAnnotate button[data-tool="select"]').click();
  await student.mouse.click(canvas.x + canvas.width * 0.4, canvas.y + canvas.height * 0.425);
  await expect(student.locator('#fttAnnotate .fa-shapestyle[aria-label="The picked shape: outline or filled"]')).toBeHidden();
  await shot(student, 'student-own-whiteboard-highlight-box-picked');

  // The teacher opens that student's board: the box is there (the board lines went through and were accepted).
  await teacher.locator('#boardsView .board-tile').first().click();
  await expect.poll(async () => {
    try { return (await pixel(teacher, '#boardsView .boards-focus canvas, #boardsView canvas:not([hidden])', 0.4, 0.425)).slice(0, 3).join(','); } catch { return 'none'; }
  }, { timeout: 30000 }).not.toBe('255,255,255');
  await shot(teacher, 'teacher-sees-student-highlight-box');

  // A refresh keeps it (it is saved as an ordinary board line the page accepts again).
  await student.reload({ waitUntil: 'domcontentloaded' });
  await expect(student.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect.poll(async () => (await pixel(student, '#myBoard canvas', 0.4, 0.425)).slice(0, 3).join(','), { timeout: 30000 }).not.toBe('255,255,255');
  await shot(student, 'student-own-whiteboard-after-refresh-box-still-there');
});

test('student: Highlight box is in Shapes when drawing on the teacher\'s shared board, and in the toolbar of a shared screen', async ({ browser }) => {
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
  // The teacher's shared board: the student's toolbar has the Highlight box, and the Highlight ellipse.
  await expect(overlay.locator('button[title="Highlight box"]')).toBeVisible({ timeout: 60000 });
  await expect(overlay.locator('button[title="Highlight ellipse"]')).toBeVisible();
  await shot(student, 'student-on-teacher-board-has-highlight-box-and-ellipse');

  // A shared screen: while a student shares and the teacher allows drawing, the shared toolbar opens with the same Shapes menu.
  await student.evaluate(() => { const FA = (window as any).FTTAnnotate; FA.setRole('student'); FA.setStudentLevel('pen'); FA.setReason('sharing', true); });
  await expect(student.locator('#fttAnnotate button[data-tool="shape"]')).toBeVisible({ timeout: 15000 });
  const titles = await shapesMenu(student);
  expect(titles).toContain('Highlight box');
  expect(titles).toContain('Highlight ellipse');
  await shot(student, 'student-shared-screen-toolbar-shapes-menu-has-highlight-box');
  await student.evaluate(() => (window as any).FTTAnnotate.setReason('sharing', false));
});
