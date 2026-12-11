import { test, expect, type Browser, type BrowserContext, type Page, type Locator } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Teacher "My files" (File Explorer style): the sixth card and the Recent row on the start screen, one place for whiteboards,
// PDFs and worksheets with folders, thumbnails, search, sort, grid/list, paging, drag and drop, a ⋯ / right-click menu, and a
// "Sent to this class" folder. Seeds a few hundred files first, so it is tested the way a busy teacher uses it.
// Runs on a preview channel of fun-torah-tools-staging with the fictional teacher only, in the session's OWN temporary class:
//   node scripts/staging-test-class.mjs create --teacher <uid>      (prints the class id, TEST-<BRANCH>)
//   FTT_MF_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_MF_CLASS=<that class id>
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
//   node scripts/staging-test-class.mjs delete <class id>           (afterwards, also when the run fails)
// Every file this test makes ends in " [e2e]" and is deleted at the end (also when a test fails).
const SITE = String(process.env.FTT_MF_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MF_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_MF_CLASS || '');
if (CLASS && /^(TEST-ALEF|TEST-BEIS|ET|WT)$/i.test(CLASS)) throw new Error('Use your own temporary test class, never a shared fixture.');
const SHOTS = process.env.FTT_MF_SHOTS || path.join('staging-results', 'teacher-my-files-explorer-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher');
test.skip(!SITE || !CLASS || !teacherAccount, 'Needs FTT_MF_PREVIEW, FTT_MF_CLASS and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);

const TAG = ' [e2e]';
const PDF_COUNT = 130, BOARD_COUNT = 40; // a teacher may keep at most 200 saved whiteboards, and the shared fictional account already holds about 90
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, width = 1500, height = 950) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  // A preview address is not in the staging Storage CORS list, so give bucket answers the header the browser needs.
  await ctx.route(/firebasestorage\.googleapis\.com/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    try { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } }); } catch (_) { await route.abort().catch(() => undefined); }
  });
  return ctx.newPage();
}

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cp-source-tile[data-source=openWhiteboard]')).toBeVisible({ timeout: 60000 });
}

const files = (page: Page) => page.locator('dialog#fttTeacherFiles');
const cards = (page: Page) => files(page).locator('.tf-card');
const cardOf = (page: Page, name: string | RegExp) => files(page).locator('.tf-card').filter({ has: page.locator('.tf-name', { hasText: name }) });
const nav = (page: Page, view: string) => files(page).locator('.tf-nav-item[data-view=' + view + ']');
async function openMyFiles(page: Page) {
  await page.locator('.cp-source-tile[data-source=pointerPdfLibrary]').click();
  await expect(files(page)).toBeVisible({ timeout: 30000 });
  await expect(files(page).locator('.tf-status')).toHaveText('', { timeout: 90000 });
  return files(page);
}
async function menuOf(page: Page, card: Locator) {
  await card.getByRole('button', { name: /More actions/ }).click();
  return files(page).locator('.tf-menu');
}
// Hundreds of files are paged, so a file is found the way a teacher finds it: by typing a few words of its name.
const find = async (page: Page, words: string) => { await files(page).getByPlaceholder('Search all my files').fill(words); };
const confirmBox = (page: Page) => page.locator('dialog[aria-label="Please confirm"]');

// ---------- Seeding and cleaning (in the page, as the fictional teacher) ----------
async function seed(page: Page) {
  return page.evaluate(async ({ pdfCount, boardWanted, tag }) => {
    const w = window as any, fb = w.firebase;
    await w.ClassPointerDashboard.ready;
    // A teacher may keep at most 200 saved whiteboards, and the shared fictional account holds others' boards too, so seed
    // only what fits, keeping room for the boards the later tests (and other specs running at the same time) save.
    const existing = (await w.FTTSavedWork.store.list()).filter((f: any) => f.kind === 'whiteboard').length;
    const boardCount = Math.max(0, Math.min(boardWanted, 200 - existing - 15));
    const uid = fb.auth().currentUser.uid;
    const topics = ['Chumash', 'Mishnayos', 'Gemara', 'Navi', 'Halacha', 'Dikduk'];
    const parshas = ['Bereishis', 'Noach', 'Lech Lecha', 'Vayera', 'Chayei Sarah', 'Toldos', 'Vayetzei', 'Vayishlach'];
    const hues = [210, 15, 140, 275, 45, 340];
    const pad = (i: number) => String(i).padStart(3, '0');
    const mkPdf = (title: string, sub: string) => {
      const body = `BT /F1 34 Tf 60 700 Td (${title}) Tj ET\nBT /F1 20 Tf 60 650 Td (${sub}) Tj ET\nBT /F1 16 Tf 60 600 Td (Question 1: ________________________) Tj ET\nBT /F1 16 Tf 60 540 Td (Question 2: ________________________) Tj ET\n`;
      const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${body.length} >>\nstream\n${body}endstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
      let out = '%PDF-1.4\n'; const off: number[] = [];
      objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const x = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
      return new Blob([out], { type: 'application/pdf' });
    };
    const png = (title: string, hue: number) => new Promise<Blob>(resolve => {
      const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d')!;
      g.fillStyle = `hsl(${hue} 55% 96%)`; g.fillRect(0, 0, 640, 360); g.fillStyle = `hsl(${hue} 60% 40%)`; g.fillRect(0, 0, 640, 14);
      g.font = 'bold 46px system-ui'; g.fillText(title.slice(0, 18), 36, 150); g.font = '28px system-ui'; g.fillText(title.slice(18, 40), 36, 200);
      g.strokeStyle = `hsl(${hue} 60% 45%)`; g.lineWidth = 6; g.beginPath(); g.moveTo(40, 280); g.bezierCurveTo(200, 220, 380, 340, 600, 250); g.stroke();
      c.toBlob(b => resolve(b!), 'image/png');
    });
    const jobs: (() => Promise<unknown>)[] = [];
    for (let i = 0; i < pdfCount; i += 1) {
      const topic = topics[i % topics.length], parsha = parshas[i % parshas.length], name = `${topic} ${parsha} ${pad(i)}${tag}`;
      jobs.push(() => fb.storage().ref(`pointerPdfLibrary/${uid}/${crypto.randomUUID()}.pdf`).put(mkPdf(`${topic} ${pad(i)}`, parsha + ' worksheet'), { contentType: 'application/pdf', customMetadata: { displayName: name, lastPage: '1', ...(i % 5 === 0 ? { boxes: '2' } : {}) } }));
    }
    for (let i = 0; i < boardCount; i += 1) {
      const topic = topics[(i + 2) % topics.length], parsha = parshas[(i + 3) % parshas.length], name = `${topic} ${parsha} board ${pad(i)}${tag}`;
      jobs.push(async () => w.FTTSavedWork.store.saveBoard({ name, subject: topic, data: { version: 1, kind: 'lesson-whiteboard', size: { w: 1600, h: 900 }, pictures: [], strokes: [] }, picture: await png(`${topic} ${pad(i)}`, hues[i % hues.length]) }));
    }
    let done = 0, failed = 0; const errors: string[] = [];
    const lanes = Array.from({ length: 8 }, async () => { while (jobs.length) { const job = jobs.shift()!; try { await job(); done += 1; } catch (e) { failed += 1; if (errors.length < 3) errors.push(String((e as any)?.message || e)); } } });
    await Promise.all(lanes);
    return { done, failed, errors, boardCount, existing };
  }, { pdfCount: PDF_COUNT, boardWanted: BOARD_COUNT, tag: TAG });
}
async function cleanup(page: Page) {
  return page.evaluate(async tag => {
    const w = window as any, fb = w.firebase;
    await w.ClassPointerDashboard.ready;
    const uid = fb.auth().currentUser.uid;
    let removed = 0;
    const sheets = await w.FTTSavedWork.worksheets.list().catch(() => []);
    for (const sheet of sheets) if (String(sheet.name).endsWith(tag) || /\[e2e\]/.test(sheet.name)) { await w.FTTSavedWork.worksheets.remove(sheet.id).catch(() => undefined); }
    const pdfs = await w.PointerPdfLibrary.list();
    const boards = (await w.FTTSavedWork.store.list()).filter((f: any) => f.kind === 'whiteboard');
    const jobs: (() => Promise<unknown>)[] = [];
    for (const f of pdfs) if (String(f.name).includes(tag)) jobs.push(async () => { await w.PointerPdfLibrary.remove(f.id); removed += 1; });
    for (const f of boards) if (String(f.name).includes(tag)) jobs.push(async () => { await w.FTTSavedWork.store.remove(f); removed += 1; });
    await Promise.all(Array.from({ length: 8 }, async () => { while (jobs.length) { const job = jobs.shift()!; try { await job(); } catch (_) { /* next */ } } }));
    // The teacher's folders / stars / last-opened settings file, so the next run starts clean.
    await fb.storage().ref(`pointerWhiteboards/${uid}/ftt-prefs.json`).delete().catch(() => undefined);
    return removed;
  }, TAG);
}
test.afterAll(async ({ browser }) => {
  const page = await newPage(browser);
  try { await openTeacherClassroom(page); console.log('cleanup removed', await cleanup(page)); } catch (error) { console.log('cleanup problem', String(error)); }
  await page.context().close().catch(() => undefined);
});

test('seed a few hundred files for the fictional teacher', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  console.log('cleaned earlier leftovers:', await cleanup(page));
  const result = await seed(page);
  console.log('seeded', JSON.stringify(result));
  // The tests below look for boards up to number 004, so at least a few must fit.
  expect(result.boardCount, 'the fictional teacher has ' + result.existing + ' saved whiteboards; too full to seed boards').toBeGreaterThanOrEqual(8);
  expect(result.failed).toBe(0);
  expect(result.done).toBe(PDF_COUNT + result.boardCount);
});

test('start screen: seven cards (Interactive added), the last is My files, and a Recent row shows the last 6 files as pictures', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const tiles = page.locator('.cp-source-tile');
  await expect(tiles).toHaveCount(7);
  expect(await tiles.locator('.cp-source-name').allInnerTexts()).toEqual(['Share my screen', 'Whiteboard', 'PDF', 'Webpage', 'Fill-in worksheet', 'Interactive', 'My files']);
  await expect(page.locator('.cp-recent-title')).toHaveText('Recent');
  const recent = page.locator('.cp-recent-card');
  await expect(recent).toHaveCount(6, { timeout: 60000 });
  await expect(recent.first().locator('.tf-thumb img')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.cp-recent-card .tf-thumb img').nth(5)).toBeVisible({ timeout: 60000 });
  await expect(page.getByRole('button', { name: /PDF Library/i })).toHaveCount(0);
  await shot(page, 'start-screen-six-cards-and-recent-row');
});

test('My files: folders on the left, thumbnails (first page of each PDF), counts for hundreds of files, no old PDF Library window', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page);
  const dialog = files(page);
  await expect(dialog.locator('.tf-nav-item[data-view=all] .tf-nav-count')).toHaveText(/^\d+$/);
  const total = Number(await dialog.locator('.tf-nav-item[data-view=all] .tf-nav-count').innerText());
  expect(total).toBeGreaterThanOrEqual(PDF_COUNT + 8);
  for (const view of ['recent', 'starred', 'whiteboard', 'pdf', 'worksheet', 'templates', 'sent']) await expect(nav(page, view)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /New folder/ })).toBeVisible();
  await expect(page.locator('dialog#pointerPdfLibraryDialog')).toHaveCount(0);
  // Paging: only the first page of cards is on the page at once.
  expect(await cards(page).count()).toBeLessThanOrEqual(60);
  await expect(dialog.getByRole('button', { name: /more \(\d+ not shown yet\)/ })).toBeVisible();
  // First-page pictures for PDFs, saved pictures for whiteboards.
  await nav(page, 'pdf').click();
  await expect(cards(page).first().locator('.tf-thumb img')).toBeVisible({ timeout: 90000 });
  await expect(cards(page).nth(3).locator('.tf-thumb img')).toBeVisible({ timeout: 90000 });
  await shot(page, 'pdfs-with-first-page-thumbnails');
  await nav(page, 'whiteboard').click();
  await expect(cards(page).first().locator('.tf-thumb img')).toBeVisible({ timeout: 90000 });
  await shot(page, 'whiteboards-with-pictures');
  await nav(page, 'all').click();
  await expect(cards(page).first().locator('.tf-thumb img')).toBeVisible({ timeout: 90000 });
  await shot(page, 'all-files-grid-hundreds');
});

test('a file has no Open button (the card opens it) and a small ⋯ corner button; Rename, Move, Add answer boxes, Send to class, Delete are in the menu (also on right-click)', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const dialog = await openMyFiles(page);
  await nav(page, 'pdf').click();
  await find(page, 'Mishnayos 001');
  const card = cardOf(page, /Mishnayos .* 001 \[e2e\]/).first();
  await expect(card).toBeVisible({ timeout: 30000 });
  expect((await card.getByRole('button').allInnerTexts()).map(text => text.trim())).toEqual(['⋯']);
  const menu = await menuOf(page, card);
  for (const item of ['Rename', 'Move to folder…', 'Send to class…', 'Delete']) await expect(menu.getByRole('menuitem', { name: item })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /answer boxes/ })).toBeVisible();
  await shot(page, 'file-more-menu');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();
  // Right-click opens the same menu.
  await card.click({ button: 'right' });
  await expect(files(page).locator('.tf-menu').getByRole('menuitem', { name: 'Rename' })).toBeVisible();
  await shot(page, 'file-right-click-menu');
  await page.keyboard.press('Escape');
});

test('search, sort and views make hundreds of files easy to find', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const dialog = await openMyFiles(page);
  const search = dialog.getByPlaceholder('Search all my files');
  await search.fill('mishnayos noach 001');
  await expect(cards(page).first()).toBeVisible();
  expect(await cards(page).count()).toBeLessThanOrEqual(3);
  await expect(dialog.locator('.tf-bar h3')).toContainText('All files');
  await shot(page, 'search-narrows-to-few');
  await search.fill('zzzz nothing');
  await expect(dialog.getByText('Nothing matches')).toBeVisible();
  await search.fill('');
  // Sort by name A to Z: numbers in order (…000 before …010).
  await dialog.getByLabel('Sort by').selectOption('name-asc');
  const names = await dialog.locator('.tf-name').allInnerTexts();
  expect(names.length).toBeGreaterThan(20);
  expect([...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))).toEqual(names);
  await shot(page, 'sorted-by-name');
  await dialog.getByLabel('Sort by').selectOption('date-desc');
  // List view and the size buttons.
  await dialog.getByRole('button', { name: /List/ }).click();
  await expect(dialog.locator('.tf-list')).toBeVisible();
  await shot(page, 'list-view');
  await dialog.getByRole('button', { name: /Grid/ }).click();
  await dialog.getByRole('button', { name: 'Smaller thumbnails: see more files' }).click();
  await dialog.getByRole('button', { name: 'Smaller thumbnails: see more files' }).click();
  await shot(page, 'small-thumbnails-more-at-once');
  // Type views: worksheets only, whiteboards only.
  await nav(page, 'worksheet').click();
  await expect(dialog.locator('.tf-meta').first()).toHaveAttribute('data-kind', 'worksheet');
  expect(await dialog.locator('.tf-meta:not([data-kind=worksheet])').count()).toBe(0);
  // "Show more" adds the next page.
  await nav(page, 'all').click();
  const before = await cards(page).count();
  await dialog.getByRole('button', { name: /more \(\d+ not shown yet\)/ }).click();
  expect(await cards(page).count()).toBeGreaterThan(before);
});

test('folders: make one, move files with the menu and by dragging, search inside it, delete it (files stay)', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const dialog = await openMyFiles(page);
  await dialog.getByRole('button', { name: /New folder/ }).click();
  const box = page.locator('dialog.tf-sub');
  await box.getByLabel('Folder name').fill('Vayera unit [e2e]');
  await box.getByRole('button', { name: 'OK' }).click();
  const folder = dialog.locator('.tf-nav-item[data-view=folder]', { hasText: 'Vayera unit [e2e]' });
  await expect(folder).toBeVisible();
  await expect(dialog.locator('.tf-empty')).toContainText('This folder is empty');
  await shot(page, 'new-empty-folder');
  // Move with the menu.
  await nav(page, 'pdf').click();
  await find(page, 'Mishnayos 001');
  const first = cardOf(page, /Mishnayos .* 001 \[e2e\]/).first();
  const firstName = (await first.locator('.tf-name').innerText()).trim();
  await (await menuOf(page, first)).getByRole('menuitem', { name: 'Move to folder…' }).click();
  await page.locator('dialog.tf-sub').getByRole('button', { name: '📁 Vayera unit [e2e]' }).click();
  // Move by dragging a card onto the folder.
  await find(page, 'Gemara 002');
  const second = cardOf(page, /Gemara .* 002 \[e2e\]/).first();
  const secondName = (await second.locator('.tf-name').innerText()).trim();
  await second.dragTo(folder);
  await folder.click();
  await expect(cards(page)).toHaveCount(2, { timeout: 30000 });
  await expect(folder.locator('.tf-nav-count')).toHaveText('2');
  expect(await files(page).locator('.tf-name').allInnerTexts()).toEqual(expect.arrayContaining([firstName, secondName]));
  await shot(page, 'folder-with-two-files');
  // The folder is saved: close and open My files again (a new page load), it is still there with the two files.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openMyFiles(page);
  await expect(files(page).locator('.tf-nav-item[data-view=folder]', { hasText: 'Vayera unit [e2e]' }).locator('.tf-nav-count')).toHaveText('2', { timeout: 30000 });
  // Rename and delete the folder from its ⋯ menu; the files are not deleted.
  const folder2 = files(page).locator('.tf-nav-item[data-view=folder]', { hasText: 'Vayera unit [e2e]' });
  await files(page).getByRole('button', { name: /Folder actions for Vayera unit/ }).click();
  await files(page).locator('.tf-menu').getByRole('menuitem', { name: 'Rename folder…' }).click();
  await page.locator('dialog.tf-sub').getByLabel('Folder name').fill('Vayera renamed [e2e]');
  await page.locator('dialog.tf-sub').getByRole('button', { name: 'OK' }).click();
  await expect(files(page).locator('.tf-nav-item[data-view=folder]', { hasText: 'Vayera renamed [e2e]' })).toBeVisible();
  await files(page).getByRole('button', { name: /Folder actions for Vayera renamed/ }).click();
  await files(page).locator('.tf-menu').getByRole('menuitem', { name: 'Delete folder' }).click();
  await confirmBox(page).getByRole('button', { name: 'Delete folder' }).click();
  await expect(files(page).locator('.tf-nav-item[data-view=folder]')).toHaveCount(0);
  await expect(folder2).toHaveCount(0);
  await nav(page, 'all').click();
  await files(page).getByPlaceholder('Search all my files').fill(firstName);
  await expect(cardOf(page, firstName)).toHaveCount(1);
});

test('opening a PDF from My files shows it as the lesson and never sends it to the class', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page);
  await nav(page, 'pdf').click();
  await find(page, 'Navi 003');
  const card = cardOf(page, /Navi .* 003 \[e2e\]/).first();
  await expect(card).toBeVisible();
  const sentBefore = await page.evaluate(async () => (await (window as any).FTTSavedWork.worksheets.list()).length);
  await card.locator('.tf-thumb').click();
  await expect(files(page)).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#stage.pdf-open')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.pdf-save-btn')).toContainText('In my library', { timeout: 30000 });
  await shot(page, 'pdf-opened-from-my-files');
  const sentAfter = await page.evaluate(async () => (await (window as any).FTTSavedWork.worksheets.list()).length);
  expect(sentAfter).toBe(sentBefore);
  // And it moves to the front of Recent.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cp-recent-card').first()).toHaveAttribute('title', /Navi .* 003 \[e2e\]/, { timeout: 60000 });
});

test('opening a whiteboard from My files opens the whiteboard; one click on a Recent card opens a file', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page);
  await nav(page, 'whiteboard').click();
  await find(page, 'board 004');
  const card = cardOf(page, /board 004 \[e2e\]/).first();
  await expect(card).toBeVisible();
  await card.locator('.tf-thumb').click();
  await expect(files(page)).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#stage.pdf-open')).toBeVisible({ timeout: 60000 });
  await shot(page, 'whiteboard-opened-from-my-files');
  // Back to the start screen, then open one from the Recent row with one click.
  await page.reload({ waitUntil: 'domcontentloaded' });
  const recent = page.locator('.cp-recent-card');
  await expect(recent).toHaveCount(6, { timeout: 60000 });
  const title = await recent.first().getAttribute('title');
  await recent.first().click();
  await expect(page.locator('#stage.pdf-open')).toBeVisible({ timeout: 60000 });
  console.log('opened from Recent:', title);
  await shot(page, 'opened-from-recent-row');
  const sent = await page.evaluate(async () => (await (window as any).FTTSavedWork.worksheets.list()).length);
  expect(sent).toBe(0);
});

test('Rename, Add answer boxes and Delete work from the ⋯ menu', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const dialog = await openMyFiles(page);
  await nav(page, 'pdf').click();
  await find(page, 'Halacha 004');
  const card = cardOf(page, /Halacha .* 004 \[e2e\]/).first();
  await expect(card).toBeVisible();
  await (await menuOf(page, card)).getByRole('menuitem', { name: 'Rename' }).click();
  const box = page.locator('dialog.tf-sub');
  await box.getByLabel('New name').fill('Renamed by test [e2e]');
  await box.getByRole('button', { name: 'OK' }).click();
  await find(page, 'Renamed by test');
  await expect(cardOf(page, 'Renamed by test [e2e]')).toHaveCount(1, { timeout: 30000 });
  await shot(page, 'renamed-file');
  // Add answer boxes: My files closes and the box editor opens on this PDF.
  const renamed = cardOf(page, 'Renamed by test [e2e]');
  await (await menuOf(page, renamed)).getByRole('menuitem', { name: /answer boxes/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#fttWsEditor')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#fttWsEditor .we-stage canvas')).toBeVisible({ timeout: 30000 });
  await shot(page, 'add-answer-boxes-editor');
  await page.locator('#fttWsEditor').getByRole('button', { name: /Close|Cancel|Back|✕/ }).first().click();
  // Delete (asks first).
  await openMyFiles(page);
  await nav(page, 'pdf').click();
  await find(page, 'Renamed by test');
  const again = cardOf(page, 'Renamed by test [e2e]');
  await (await menuOf(page, again)).getByRole('menuitem', { name: 'Delete' }).click();
  await shot(page, 'delete-asks-first');
  await confirmBox(page).getByRole('button', { name: 'Delete' }).click();
  await expect(cardOf(page, 'Renamed by test [e2e]')).toHaveCount(0, { timeout: 30000 });
});

test('Upload PDF button and drag and drop add PDFs (several at once)', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const dialog = await openMyFiles(page);
  const pdf = (title: string) => Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n4 0 obj\n<< /Length 50 >>\nstream\nBT /F1 24 Tf 20 150 Td (${title}) Tj ET\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`, 'latin1');
  // The button.
  await dialog.locator('input[type=file]').setInputFiles({ name: 'Uploaded by button [e2e].pdf', mimeType: 'application/pdf', buffer: pdf('Button') });
  await expect(dialog.locator('.tf-status')).toContainText(/Added 1 PDF/, { timeout: 90000 });
  await dialog.getByPlaceholder('Search all my files').fill('Uploaded by button');
  await expect(cardOf(page, 'Uploaded by button [e2e]')).toHaveCount(1);
  // Drag and drop of two PDFs and one text file.
  await dialog.getByPlaceholder('Search all my files').fill('');
  await page.evaluate(([a, b]) => {
    const dt = new DataTransfer();
    dt.items.add(new File([a], 'Dropped one [e2e].pdf', { type: 'application/pdf' }));
    dt.items.add(new File([b], 'Dropped two [e2e].pdf', { type: 'application/pdf' }));
    dt.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    const target = document.querySelector('#fttTeacherFiles .tf-scroll')!;
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, [pdf('One').toString('latin1'), pdf('Two').toString('latin1')]);
  await expect(dialog.locator('.tf-status')).toContainText(/Added 2 PDFs/, { timeout: 90000 });
  await expect(dialog.locator('.tf-status')).toContainText(/1 file was not a PDF/);
  await dialog.getByPlaceholder('Search all my files').fill('Dropped');
  await expect(cardOf(page, /Dropped (one|two) \[e2e\]/)).toHaveCount(2);
  await expect(cardOf(page, /Dropped one/).locator('.tf-thumb img')).toBeVisible({ timeout: 60000 });
  await shot(page, 'uploaded-and-dropped-pdfs');
});

test('Send to class puts a PDF in "Sent to this class"; Stop sharing there removes it; the original stays', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const dialog = await openMyFiles(page);
  await expect(nav(page, 'sent').locator('.tf-nav-count')).toHaveText('0');
  await nav(page, 'pdf').click();
  await find(page, 'Chumash 006');
  const card = cardOf(page, /Chumash .* 006 \[e2e\]/).first();
  await expect(card).toBeVisible();
  const name = (await card.locator('.tf-name').innerText()).trim();
  await (await menuOf(page, card)).getByRole('menuitem', { name: 'Send to class…' }).click();
  const ask = page.locator('dialog#pointerSendDialog');
  await expect(ask).toBeVisible();
  await shot(page, 'send-to-class-question');
  await ask.getByRole('button', { name: 'Send to class' }).click();
  await expect(nav(page, 'sent').locator('.tf-nav-count')).toHaveText('1', { timeout: 60000 });
  await nav(page, 'sent').click();
  await expect(dialog.locator('.tf-bar h3')).toContainText('Sent to this class');
  await expect(cardOf(page, name)).toHaveCount(1);
  expect((await cardOf(page, name).getByRole('button').allInnerTexts()).map(t => t.trim())).toEqual(['⋯']);
  await shot(page, 'sent-to-this-class-folder');
  const menu = await menuOf(page, cardOf(page, name));
  await expect(menu.getByRole('menuitem')).toHaveText(['Stop sharing']);
  await menu.getByRole('menuitem', { name: 'Stop sharing' }).click();
  await shot(page, 'stop-sharing-asks-first');
  await confirmBox(page).getByRole('button', { name: 'Stop sharing' }).click();
  await expect(nav(page, 'sent').locator('.tf-nav-count')).toHaveText('0', { timeout: 60000 });
  await expect(dialog.locator('.tf-empty')).toContainText('Nothing sent to this class yet');
  // The original is still in My files.
  await nav(page, 'pdf').click();
  await find(page, 'Chumash 006');
  await expect(cardOf(page, name)).toHaveCount(1);
});

test('a board with words is saved by itself and shows in My files named from them plus the date', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await page.locator('.cp-source-tile[data-source=openWhiteboard]').click();
  await page.locator('#fttAnnotate .fa-tool[data-tool="text"]').click();
  await page.mouse.click(520, 300);
  const words = 'E2E Vayera ' + Date.now().toString().slice(-6);
  await page.keyboard.type(words);
  await page.locator('#fttAnnotate .fa-tool[data-tool="select"]').click();
  await expect(page.locator('.ftt-autosave')).toHaveText(/✓ Saved/, { timeout: 90000 });
  // Close the whiteboard (it is already saved), and the start screen's My files card shows it.
  await page.locator('#cpStopBtn').click();
  await openMyFiles(page);
  const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const mine = cardOf(page, words + ' · ' + today);
  await expect(mine).toHaveCount(1, { timeout: 60000 });
  await expect(mine.locator('.tf-thumb img')).toBeVisible({ timeout: 60000 });
  await shot(page, 'new-board-saved-in-my-files');
  // Delete this board (its name is unique to this run).
  await (await menuOf(page, mine)).getByRole('menuitem', { name: 'Delete' }).click();
  await confirmBox(page).getByRole('button', { name: 'Delete' }).click();
  await expect(cardOf(page, words)).toHaveCount(0, { timeout: 30000 });
});

test('card names stay readable: scale with the card, wrap, full name on hover, wide in list view, info line without the type word', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  const dialog = await openMyFiles(page);
  await expect(cards(page).first()).toBeVisible();
  const fontOf = () => dialog.locator('.tf-name').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const bigger = dialog.getByRole('button', { name: 'Bigger thumbnails' }), smaller = dialog.getByRole('button', { name: 'Smaller thumbnails: see more files' });
  for (let i = 0; i < 4; i += 1) await bigger.click();
  const big = await fontOf();
  for (let i = 0; i < 4; i += 1) await smaller.click();
  const small = await fontOf();
  expect(small).toBeLessThan(big);
  expect(small).toBeGreaterThanOrEqual(10.5);
  // Names wrap to two lines (not one cut-off line) even on the smallest cards, and the card shows the full name on hover.
  const longCard = cardOf(page, /Chayei Sarah board \d+ \[e2e\]/).first();
  await expect(longCard).toBeVisible();
  const lines = await longCard.locator('.tf-name').evaluate(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
  expect(lines).toBeGreaterThanOrEqual(2);
  expect(await longCard.getAttribute('title')).toMatch(/Chayei Sarah board \d+ \[e2e\]$/);
  await shot(page, 'smallest-cards-names-wrap');
  // Info line: an icon, no type word, a short date ("Dec 1").
  const meta = (await dialog.locator('.tf-meta').first().innerText()).trim();
  expect(meta).not.toMatch(/Whiteboard|PDF|Worksheet/);
  expect(meta).toMatch(/[A-Z][a-z]{2} \d{1,2}|pages/);
  await expect(dialog.locator('.tf-meta .tf-kind').first()).toHaveAttribute('title', /Whiteboard|PDF|Worksheet/);
  // List view: the name column shows the whole name on one line.
  await dialog.getByRole('button', { name: /List/ }).click();
  const name = dialog.locator('.tf-list .tf-name', { hasText: /Chayei Sarah board \d+ \[e2e\]/ }).first();
  await expect(name).toBeVisible();
  const clipped = await name.evaluate(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
  expect(clipped).toBe(false);
  expect((await name.boundingBox())!.width).toBeGreaterThan(250);
  await shot(page, 'list-view-full-names');
});

test('old "Pointer Classroom" boards are renamed from their content; thumbnails fill the card; My files is always in the top bar', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  // Two boards saved the old way: one with words on it, one empty.
  const made = await page.evaluate(async tag => {
    const w = window as any; await w.ClassPointerDashboard.ready;
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; c.getContext('2d')!.fillRect(0, 0, 320, 180);
    const picture = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'));
    const text = { tool: 'text', text: 'Zzold ' + tag.trim(), color: '#1f2937', size: 0.04, owner: 'teacher', points: [{ x: 0.1, y: 0.1 }] };
    const base = { version: 1, kind: 'lesson-whiteboard', size: { w: 1600, h: 900 }, pictures: [] };
    const a = await w.FTTSavedWork.store.saveBoard({ name: 'Pointer Classroom · Nov 29', data: { ...base, strokes: [text] }, picture });
    const b = await w.FTTSavedWork.store.saveBoard({ name: 'Whiteboard still on – Pointer Classroom', data: { ...base, strokes: [] }, picture });
    return [a, b];
  }, TAG);
  expect(made.length).toBe(2);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  // The top bar button is on the start screen and stays when a whiteboard is open.
  const topButton = page.locator('#cpMyFilesBtn');
  await expect(topButton).toBeVisible({ timeout: 60000 });
  await expect(topButton).toContainText('My files');
  await shot(page, 'top-bar-my-files-button-start-screen');
  await topButton.click();
  await expect(files(page)).toBeVisible({ timeout: 30000 });
  // The renamed board shows its words and the day; no "Pointer Classroom" name is left among ours.
  const renamed = cardOf(page, 'Zzold ' + TAG.trim() + ' · ' + today);
  await expect(renamed).toHaveCount(1, { timeout: 90000 });
  await expect(files(page).locator('.tf-name', { hasText: /^Pointer Classroom|Whiteboard still on/ })).toHaveCount(0);
  await expect(files(page).locator('.tf-name', { hasText: new RegExp('^Whiteboard · ' + today) }).first()).toBeVisible();
  await shot(page, 'old-boards-renamed-from-content');
  // Thumbnails zoom to fill the card.
  await expect(renamed.locator('.tf-thumb img')).toBeVisible({ timeout: 60000 });
  expect(await renamed.locator('.tf-thumb img').evaluate(el => getComputedStyle(el).objectFit)).toBe('cover');
  await nav(page, 'pdf').click();
  await expect(cards(page).first().locator('.tf-thumb img')).toBeVisible({ timeout: 90000 });
  await shot(page, 'thumbnails-fill-the-card');
  // The button also works with a whiteboard open.
  await files(page).getByRole('button', { name: 'Close My files' }).click();
  await page.locator('.cp-source-tile[data-source=openWhiteboard]').click();
  await expect(topButton).toBeVisible();
  await topButton.click();
  await expect(files(page)).toBeVisible({ timeout: 30000 });
  await shot(page, 'top-bar-my-files-button-with-whiteboard-open');
  await files(page).getByRole('button', { name: 'Close My files' }).click();
  // Delete the second one (an empty board renamed "Whiteboard · day"; only this test made it).
  await page.evaluate(async ids => { const w = window as any; for (const f of await w.FTTSavedWork.store.list()) if (ids.includes(f.id)) await w.FTTSavedWork.store.remove(f); }, made);
});

test('the explorer is usable on a narrow window (phone / small laptop)', async ({ browser }) => {
  const page = await newPage(browser, 700, 900);
  await openTeacherClassroom(page);
  await openMyFiles(page);
  await expect(files(page).locator('.tf-card').first()).toBeVisible();
  const box = await files(page).boundingBox();
  expect(box!.width).toBeLessThanOrEqual(700);
  await shot(page, 'narrow-window');
});
