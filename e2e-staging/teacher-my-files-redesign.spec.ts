import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Teacher "My files" window: big picture cards (newest first), two buttons (Open, Send to students) with the rest under
// "⋯", a Templates tab of its own, a search box, and new boards named from their words plus the date.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF teacher only.
//   FTT_WB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WB_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WB_SHOTS || path.join('staging-results', 'teacher-my-files-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
test.skip(!SITE || !teacherAccount, 'Needs FTT_WB_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const answers = new WeakMap<Page, string>();
const contexts: BrowserContext[] = [];
// Close each test's windows at once: two windows on one teacher account take the lesson over from each other.
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  contexts.push(ctx);
  // A preview address is not in the staging Storage CORS list, so give bucket answers the header the browser needs.
  await ctx.route(/firebasestorage\.googleapis\.com/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    try { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } }); } catch (_) { await route.abort().catch(() => undefined); }
  });
  const page = await ctx.newPage();
  page.on('dialog', dialog => { const answer = answers.get(page); answers.delete(page); dialog.accept(answer).catch(() => undefined); });
  return page;
}

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: /^Whiteboard/ })).toBeVisible({ timeout: 60000 });
}

const dialogOf = (page: Page) => page.locator('dialog.ftt-saved-dialog').first();
async function openMyFiles(page: Page, tab: string) {
  await page.locator('[data-action=quick-files]').click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible({ timeout: 30000 });
  await dialog.getByRole('tab', { name: tab, exact: true }).click();
  return dialog;
}
const cardOf = (page: Page, name: string | RegExp) => dialogOf(page).locator('.ftt-saved-card').filter({ has: page.locator('.ftt-saved-cardname', { hasText: name }) });
const stamp = new Date().toISOString().replace(/\D/g, '').slice(4, 12);
const words = 'E2E Vayera ' + stamp;
const drawing = 'E2E drawing ' + stamp;
const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

async function drawRectangle(page: Page) {
  await page.getByRole('button', { name: /Shapes/ }).click();
  await page.getByText('Rectangle', { exact: true }).click();
  await page.mouse.move(500, 350); await page.mouse.down();
  await page.mouse.move(650, 430, { steps: 6 }); await page.mouse.move(800, 520, { steps: 6 }); await page.mouse.up();
}
async function waitSaved(page: Page) { await expect(page.locator('.ftt-autosave')).toHaveText(/✓ Saved/, { timeout: 90000 }); }

test('a board with words is named from them plus the date; a board with only a drawing is "Whiteboard" plus the date', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  await teacher.locator('#fttAnnotate .fa-tool[data-tool="text"]').click();
  await teacher.mouse.click(520, 300);
  await teacher.keyboard.type(words);
  await teacher.locator('#fttAnnotate .fa-tool[data-tool="select"]').click();
  await waitSaved(teacher);
  await shot(teacher, 'words-board-saved');

  // A second board, drawing only.
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.getByRole('button', { name: /^Whiteboard/ })).toBeVisible({ timeout: 60000 });
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  await drawRectangle(teacher);
  await waitSaved(teacher);

  const dialog = await openMyFiles(teacher, 'My whiteboards');
  await expect(dialog.locator('.ftt-saved-card').first()).toBeVisible({ timeout: 30000 });
  await expect(cardOf(teacher, words + ' · ' + today)).toHaveCount(1);
  await expect(dialog.locator('.ftt-saved-cardname', { hasText: /Pointer Classroom|Whiteboard still on/ })).toHaveCount(0);
  await expect(dialog.locator('.ftt-saved-cardname', { hasText: new RegExp('^Whiteboard · ' + today) }).first()).toBeVisible();
  await shot(teacher, 'my-whiteboards-grid');
  // Give the newest drawing-only board (ours: it was just saved) a unique name, so the later tests and the clean-up never touch
  // anyone else's boards on this shared fictional account.
  const mine = dialog.locator('.ftt-saved-card').filter({ has: teacher.locator('.ftt-saved-cardname', { hasText: new RegExp('^Whiteboard · ' + today) }) }).first();
  await mine.getByRole('button', { name: 'More actions' }).click();
  answers.set(teacher, drawing);
  await mine.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(cardOf(teacher, drawing)).toBeVisible({ timeout: 30000 });
});

test('cards: big picture, name, date, only Open and Send to students; the rest under the ⋯ menu; newest first', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  const dialog = await openMyFiles(teacher, 'My whiteboards');
  const card = cardOf(teacher, words + ' · ' + today);
  await expect(card).toBeVisible({ timeout: 30000 });
  await expect(card.locator('.ftt-saved-thumb img')).toBeVisible({ timeout: 45000 });
  const thumb = await card.locator('.ftt-saved-thumb').boundingBox();
  expect(thumb!.width).toBeGreaterThan(180);
  await expect(card.locator('.ftt-saved-cardmeta')).toContainText(/\d{4}/);
  const visibleButtons = await card.getByRole('button').allInnerTexts();
  expect(visibleButtons.map(text => text.trim())).toEqual(['Open', '📤 Send to students', '⋯']);
  for (const hidden of ['Rename', 'Delete', 'Make template', 'Move to folder']) await expect(card.getByRole('menuitem', { name: hidden })).toBeHidden();
  await card.getByRole('button', { name: 'More actions' }).click();
  for (const item of ['Move to folder', 'Make template', 'Rename', 'Delete']) await expect(card.getByRole('menuitem', { name: item })).toBeVisible();
  await shot(teacher, 'card-more-menu-open');
  await dialog.locator('.ftt-saved-head h2').click();
  await expect(card.getByRole('menuitem', { name: 'Rename' })).toBeHidden();
  // Newest first: the drawing-only board was saved after the words board.
  const names = await dialog.locator('.ftt-saved-cardname').allInnerTexts();
  expect(names.findIndex(name => name.startsWith(drawing))).toBeGreaterThanOrEqual(0);
  expect(names.findIndex(name => name.startsWith(drawing))).toBeLessThan(names.findIndex(name => name.startsWith(words)));
});

test('search narrows the cards by name; no match says so', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  const dialog = await openMyFiles(teacher, 'My whiteboards');
  await expect(cardOf(teacher, words)).toBeVisible({ timeout: 30000 });
  await dialog.getByPlaceholder('Search by name or subject').fill('vayera ' + stamp);
  await expect(dialog.locator('.ftt-saved-card')).toHaveCount(1);
  await expect(cardOf(teacher, words)).toBeVisible();
  await shot(teacher, 'search-one-match');
  await dialog.getByPlaceholder('Search by name or subject').fill('zzzz-nothing-here');
  await expect(dialog.locator('.ftt-saved-card')).toHaveCount(0);
  await expect(dialog.getByText('Nothing matches')).toBeVisible();
  await shot(teacher, 'search-no-match');
});

test('Make template moves a board to the Templates tab (with the starter templates); Not a template brings it back', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  const dialog = await openMyFiles(teacher, 'My whiteboards');
  const card = cardOf(teacher, words);
  await expect(card).toBeVisible({ timeout: 30000 });
  await card.getByRole('button', { name: 'More actions' }).click();
  await card.getByRole('menuitem', { name: 'Make template' }).click();
  await expect(cardOf(teacher, words)).toHaveCount(0, { timeout: 30000 });

  await dialog.getByRole('tab', { name: 'Templates', exact: true }).click();
  await expect(cardOf(teacher, words)).toBeVisible({ timeout: 30000 });
  await expect(dialog.locator('.ftt-saved-cardmeta', { hasText: 'Starter template' }).first()).toBeVisible();
  const asTemplate = cardOf(teacher, words);
  expect((await asTemplate.getByRole('button').allInnerTexts()).map(text => text.trim())).toEqual(['Use template', '📤 Send to students', '⋯']);
  await shot(teacher, 'templates-tab');

  await asTemplate.getByRole('button', { name: 'More actions' }).click();
  await asTemplate.getByRole('menuitem', { name: 'Not a template' }).click();
  await expect(cardOf(teacher, words)).toHaveCount(0, { timeout: 30000 });
  await dialog.getByRole('tab', { name: 'My whiteboards', exact: true }).click();
  await expect(cardOf(teacher, words)).toBeVisible({ timeout: 30000 });
});

test('Send to students starts the usual preview; Rename and Delete work from the ⋯ menu', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  const dialog = await openMyFiles(teacher, 'My whiteboards');
  const card = cardOf(teacher, words);
  await expect(card).toBeVisible({ timeout: 30000 });
  await card.getByRole('button', { name: '📤 Send to students' }).click();
  await expect(teacher.getByText(/Send to every|Every student|every whiteboard/i).first()).toBeVisible({ timeout: 45000 });
  await shot(teacher, 'send-to-students-preview');
  await teacher.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(teacher.getByText('Send to every whiteboard?')).toBeHidden({ timeout: 15000 });
  await teacher.waitForTimeout(500);

  const dialog2 = (await dialogOf(teacher).isVisible().catch(() => false)) ? dialogOf(teacher) : await openMyFiles(teacher, 'My whiteboards');
  await expect(dialog2).toBeVisible();
  const target = cardOf(teacher, words);
  await target.getByRole('button', { name: 'More actions' }).click();
  answers.set(teacher, words + ' renamed');
  await target.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(cardOf(teacher, words + ' renamed')).toBeVisible({ timeout: 30000 });
  // Clean up: delete the renamed card and the drawing board made by this run (both have names unique to it).
  for (const name of [words + ' renamed', drawing]) {
    const c = cardOf(teacher, name).first();
    await c.getByRole('button', { name: 'More actions' }).click();
    await c.getByRole('menuitem', { name: 'Delete' }).click();
    await teacher.locator('dialog[aria-label="Please confirm"]').getByRole('button', { name: 'Delete' }).click();
    await expect(cardOf(teacher, name)).toHaveCount(0, { timeout: 30000 });
  }
  // Also sweep leftovers of earlier runs of this test (names that only this test makes).
  for (let i = 0; i < 10; i += 1) {
    const old = dialogOf(teacher).locator('.ftt-saved-card').filter({ has: teacher.locator('.ftt-saved-cardname', { hasText: /^E2E (Vayera|drawing) d+/ }) }).first();
    if (!(await old.isVisible().catch(() => false))) break;
    await old.getByRole('button', { name: 'More actions' }).click();
    await old.getByRole('menuitem', { name: 'Delete' }).click();
    await teacher.locator('dialog[aria-label="Please confirm"]').getByRole('button', { name: 'Delete' }).click();
    await teacher.waitForTimeout(1500);
  }
  await shot(teacher, 'after-rename-and-delete');
});
