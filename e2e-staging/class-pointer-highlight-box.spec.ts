import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "Highlight box" in the Shapes menu: a see-through colored rectangle (yellow by default) over words, movable, resizable and
// erasable; for the teacher and for a student the teacher lets draw. Runs on a preview channel of fun-torah-tools-staging, in the
// session's own temporary class (scripts/staging-test-class.mjs), never TEST-ALEF / TEST-BEIS.
//   FTT_WB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WB_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_HB_SHOTS || path.join('staging-results', 'highlight-box-shots');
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
test.beforeAll(() => { CLASS = helper('create', '--name', 'hl-box', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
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

const marks = (page: Page) => page.evaluate(() => (window as any).ClassPointerBridge.highlights().filter((s: any) => s.tool === 'highlight-rectangle').map((s: any) => ({ id: s.id, owner: s.owner, color: String(s.color).toLowerCase(), a: s.points[0], b: s.points[s.points.length - 1] })));
const pasteWords = async (page: Page, text: string) => {
  await page.evaluate(value => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [{ types: ['text/plain'], getType: async () => new Blob([value], { type: 'text/plain' }) }] } });
  }, text);
  await page.locator('#fttAnnotate [data-action="insert"]').click();
  await page.locator('#fttAnnotate .fa-fly').getByRole('button', { name: /Paste/ }).click();
};
async function chooseHighlightBox(page: Page) {
  await page.locator('#fttAnnotate button[data-tool="shape"]').click();
  const item = page.locator('#fttAnnotate .fa-fly button[title="Highlight box"]');
  await expect(item).toBeVisible();
  await item.click();
}
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8);
  await page.mouse.up();
};

test('teacher: Highlight box in the Shapes menu is yellow and see-through over words, and can be moved, resized and erased', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.locator('[data-source="openWhiteboard"]').click();
  await expect(teacher.locator('#cpBoardShare')).toContainText('Private', { timeout: 30000 });
  await pasteWords(teacher, 'Read this lesson');
  const text = teacher.locator('#pdfInk text[data-text-mark]').filter({ hasText: 'Read this lesson' });
  await expect(text).toBeVisible();
  const tb = (await text.boundingBox())!;
  await chooseHighlightBox(teacher);
  await shot(teacher, 'teacher-shapes-menu-highlight-box-chosen');

  // Drag the box over the words.
  await drag(teacher, { x: tb.x - 12, y: tb.y - 8 }, { x: tb.x + tb.width + 12, y: tb.y + tb.height + 8 });
  const first = await marks(teacher);
  expect(first.length).toBe(1);
  expect(first[0].color).toBe('#ffcc00');                                   // yellow by default
  await expect(teacher.locator('#pdfInk g[data-tool="highlight-shape"]')).toHaveAttribute('opacity', '0.35'); // see-through
  await expect(text).toBeVisible();                                         // the words are still there
  await shot(teacher, 'teacher-yellow-box-over-words-words-still-readable');

  // A second box in another color: the chosen color is used.
  await teacher.locator('#fttAnnotate .fa-color').nth(1).click({ timeout: 5000 });
  const stage = (await teacher.locator('#pdfContent').boundingBox())!;
  const from = { x: stage.x + stage.width * 0.2, y: stage.y + stage.height * 0.7 };
  await chooseHighlightBox(teacher);
  await teacher.locator('#fttAnnotate .fa-color').nth(1).click({ timeout: 5000 });
  await drag(teacher, from, { x: from.x + 160, y: from.y + 60 });
  const two = await marks(teacher);
  expect(two.length).toBe(2);
  const blue = two.find(m => m.id !== first[0].id)!;
  expect(blue.color).not.toBe('#ffcc00');
  await shot(teacher, 'teacher-second-box-in-chosen-color');

  // Select: move it, resize it with a corner, then erase it.
  await teacher.locator('#fttAnnotate button[data-tool="select"]').click();
  const cx = from.x + 80, cy = from.y + 30;
  await teacher.mouse.click(cx, cy);
  await drag(teacher, { x: cx, y: cy }, { x: cx + 90, y: cy - 40 });
  const moved = (await marks(teacher)).find(m => m.id === blue.id)!;
  expect(Math.abs(moved.a.x - blue.a.x)).toBeGreaterThan(0.01);
  const handle = teacher.locator('#pdfInk [data-handle]').last();
  await expect(handle).toBeVisible();
  const hb = (await handle.boundingBox())!;
  await drag(teacher, { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, { x: hb.x + hb.width / 2 + 70, y: hb.y + hb.height / 2 + 40 });
  const resized = (await marks(teacher)).find(m => m.id === blue.id)!;
  const w0 = Math.abs(moved.b.x - moved.a.x), w1 = Math.abs(resized.b.x - resized.a.x);
  expect(w1).toBeGreaterThan(w0 + 0.01);
  await shot(teacher, 'teacher-box-moved-and-resized');
  await teacher.keyboard.press('Delete');
  await expect.poll(async () => (await marks(teacher)).length).toBe(1);
  await shot(teacher, 'teacher-box-erased');
});

test('student: Highlight box on the shared board, yellow by default, seen by the teacher', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await openTeacherClassroom(teacher);
  await signInStudent(student, studentAccounts[0]);
  await expect(teacher.getByText(/ of \d+ joined/)).toBeVisible({ timeout: 120000 });
  await teacher.locator('[data-source="openWhiteboard"]').click();
  await expect(teacher.locator('#cpBoardShare')).toBeVisible({ timeout: 30000 });
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
  // The teacher lets everyone point and highlight.
  await teacher.evaluate(() => (window as any).ClassPointerRoster.setAll('highlight'));
  const overlay = student.locator('#fttTeacherLessonOverlay');
  await expect(overlay).toBeVisible({ timeout: 90000 });
  await expect.poll(async () => (await overlay.evaluate(el => ((el.querySelector('video') as HTMLVideoElement | null)?.videoWidth || 0) > 0)), { timeout: 90000 }).toBe(true);
  const button = overlay.locator('button[title="Highlight box"]');
  await expect(button).toBeVisible({ timeout: 60000 });
  await shot(student, 'student-has-highlight-box-tool');
  await button.click();
  const hit = overlay.locator('video').first();
  const hb = (await hit.boundingBox())!;
  await drag(student, { x: hb.x + hb.width * 0.3, y: hb.y + hb.height * 0.4 }, { x: hb.x + hb.width * 0.6, y: hb.y + hb.height * 0.55 });
  await expect.poll(async () => (await marks(teacher)).length, { timeout: 30000 }).toBe(1);
  const m = (await marks(teacher))[0];
  expect(m.owner).not.toBe('teacher');
  expect(m.color).toBe('#ffcc00');
  await shot(student, 'student-yellow-box-drawn');
  await shot(teacher, 'teacher-sees-student-box');
});
