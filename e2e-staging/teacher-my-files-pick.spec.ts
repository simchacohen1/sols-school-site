import { test, expect, type Browser, type BrowserContext, type Page, type Locator } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Teacher "My files" cards (Class Pointer): no Open button (clicking anywhere on the card opens the file), the ⋯ menu is a
// small corner button (shows on hover, always on touch), bigger pictures, and picking several files with tick boxes
// (Shift-click range, Select all / Clear, "N selected" bar with Delete (asks first), Move to folder and Send to class).
// List view: click the row to open, tick box per row. 1366x768: no page scrolling, nothing overlapping.
// Fictional staging teacher only, in the run's OWN temporary class (FTT_MP_CLASS); every file it makes has " [e2e-pick]"
// in its name and is deleted at the end (also when a test fails).
//   FTT_MP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_MP_CLASS=<own test class>  FTT_MP_SHOTS=<folder>
const SITE = String(process.env.FTT_MP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MP_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_MP_CLASS || '');
if (CLASS && /^(TEST-ALEF|TEST-BEIS|ET|WT)$/i.test(CLASS)) throw new Error('Use your own temporary test class, never a shared fixture.');
const SHOTS = process.env.FTT_MP_SHOTS || path.join('staging-results', 'teacher-my-files-pick-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher');
test.skip(!SITE || !CLASS || !teacherAccount, 'Needs FTT_MP_PREVIEW, FTT_MP_CLASS and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

const TAG = ' [e2e-pick]';
const WORD = 'Zpick';
const FOLDER = 'Zpick folder [e2e-pick]';
const PDF_COUNT = 10, BOARD_COUNT = 3;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, opts: { width?: number; height?: number; touch?: boolean } = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 1366, height: opts.height || 768 }, ...(opts.touch ? { hasTouch: true, isMobile: true } : {}) });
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
const nav = (page: Page, view: string) => files(page).locator('.tf-nav-item[data-view=' + view + ']');
const selBar = (page: Page) => files(page).locator('.tf-selbar');
const confirmBox = (page: Page) => page.locator('dialog[aria-label="Please confirm"]');
async function openMyFiles(page: Page, view = 'all') {
  await page.locator('.cp-source-tile[data-source=pointerPdfLibrary]').click();
  await expect(files(page)).toBeVisible({ timeout: 30000 });
  await expect(files(page).locator('.tf-status')).toHaveText('', { timeout: 90000 });
  if (view !== 'all') await nav(page, view).click();
  await files(page).getByPlaceholder('Search all my files').fill(WORD);
  await expect(cards(page).first()).toBeVisible({ timeout: 30000 });
  return files(page);
}
const opacity = (loc: Locator) => loc.evaluate(el => Number(getComputedStyle(el).opacity));
type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
// Nothing in the top rows of the window or on a card's words sits on top of anything else; and the page itself does not scroll.
async function expectNoOverlapNoScroll(page: Page) {
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const doc = document.scrollingElement || document.documentElement;
    if (doc.scrollHeight > innerHeight + 1) out.push('page scrolls: ' + doc.scrollHeight + ' > ' + innerHeight);
    const dlg = document.querySelector('dialog#fttTeacherFiles') as HTMLElement;
    const r = dlg.getBoundingClientRect();
    if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1 || r.left < -1) out.push('window does not fit the screen');
    const seen = (el: Element) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !(el as HTMLElement).closest('[hidden]'); };
    const rows = [...dlg.querySelectorAll('.tf-head > *, .tf-barset:not([hidden]) > *:not(.tf-spacer)')].filter(seen);
    const box = (el: Element) => el.getBoundingClientRect();
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    for (let i = 0; i < rows.length; i += 1) for (let j = i + 1; j < rows.length; j += 1) if (!rows[i].contains(rows[j]) && hit(box(rows[i]), box(rows[j]))) out.push('top row overlap: ' + (rows[i].textContent || rows[i].className).trim().slice(0, 30) + ' / ' + (rows[j].textContent || rows[j].className).trim().slice(0, 30));
    for (const card of [...dlg.querySelectorAll('.tf-card')].slice(0, 12)) {
      const words = [...card.querySelectorAll('.tf-name, .tf-meta')].filter(seen), corners = [...card.querySelectorAll('.tf-check, .tf-more')].filter(seen);
      for (const w of words) for (const c of corners) if (hit(box(w), box(c))) out.push('corner control covers the words on ' + card.getAttribute('data-name'));
      const cb = box(card);
      for (const c of corners) { const b = box(c); if (b.left < cb.left - 0.5 || b.right > cb.right + 0.5 || b.top < cb.top - 0.5 || b.bottom > cb.bottom + 0.5) out.push('corner control sticks out of ' + card.getAttribute('data-name')); }
    }
    return out;
  });
  expect(problems).toEqual([]);
}

// ---------- Seeding and cleaning (in the page, as the fictional teacher) ----------
async function seed(page: Page) {
  return page.evaluate(async ({ pdfCount, boardCount, tag, word }) => {
    const w = window as any, fb = w.firebase;
    await w.ClassPointerDashboard.ready;
    const uid = fb.auth().currentUser.uid;
    const pad = (i: number) => String(i).padStart(2, '0');
    const mkPdf = (title: string) => {
      const body = `BT /F1 40 Tf 60 700 Td (${title}) Tj ET\nBT /F1 18 Tf 60 620 Td (Question 1: ______________________) Tj ET\n`;
      const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${body.length} >>\nstream\n${body}endstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
      let out = '%PDF-1.4\n'; const off: number[] = [];
      objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const x = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
      return new Blob([out], { type: 'application/pdf' });
    };
    const png = (title: string, hue: number) => new Promise<Blob>(resolve => {
      const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d')!;
      g.fillStyle = `hsl(${hue} 55% 95%)`; g.fillRect(0, 0, 640, 360); g.fillStyle = `hsl(${hue} 60% 38%)`; g.font = 'bold 54px system-ui'; g.fillText(title, 36, 170);
      c.toBlob(b => resolve(b!), 'image/png');
    });
    let done = 0; const errors: string[] = [];
    for (let i = 0; i < pdfCount; i += 1) {
      try { await fb.storage().ref(`pointerPdfLibrary/${uid}/${crypto.randomUUID()}.pdf`).put(mkPdf(`${word} sheet ${pad(i)}`), { contentType: 'application/pdf', customMetadata: { displayName: `${word} sheet ${pad(i)}${tag}`, lastPage: '1' } }); done += 1; } catch (e) { errors.push(String((e as any)?.message || e)); }
    }
    for (let i = 0; i < boardCount; i += 1) {
      try { await w.FTTSavedWork.store.saveBoard({ name: `${word} board ${pad(i)}${tag}`, subject: 'Chumash', data: { version: 1, kind: 'lesson-whiteboard', size: { w: 1600, h: 900 }, pictures: [], strokes: [] }, picture: await png(`${word} board ${pad(i)}`, 40 + i * 90) }); done += 1; } catch (e) { errors.push(String((e as any)?.message || e)); }
    }
    return { done, errors };
  }, { pdfCount: PDF_COUNT, boardCount: BOARD_COUNT, tag: TAG, word: WORD });
}
async function cleanup(page: Page) {
  return page.evaluate(async ({ tag, folder }) => {
    const w = window as any;
    await w.ClassPointerDashboard.ready;
    let removed = 0;
    for (const sheet of await w.FTTSavedWork.worksheets.list().catch(() => [])) if (String(sheet.name).includes(tag)) { await w.FTTSavedWork.worksheets.remove(sheet.id).catch(() => undefined); removed += 1; }
    for (const f of await w.PointerPdfLibrary.list()) if (String(f.name).includes(tag)) { await w.PointerPdfLibrary.remove(f.id).catch(() => undefined); removed += 1; }
    for (const f of (await w.FTTSavedWork.store.list()).filter((f: any) => f.kind === 'whiteboard')) if (String(f.name).includes(tag)) { await w.FTTSavedWork.store.remove(f).catch(() => undefined); removed += 1; }
    // Only this test's folder is taken out of the teacher's folder list; the rest of the settings stay.
    try {
      const Core = w.FTTTeacherFilesCore;
      let prefs = Core.cleanPrefs(await w.FTTSavedWork.store.prefs());
      for (const f of prefs.folders.filter((f: any) => f.name === folder)) { const r = Core.removeFolder(prefs, f.id); if (!r.error) prefs = r.prefs; }
      await w.FTTSavedWork.store.savePrefs(prefs);
    } catch (_) { /* nothing to tidy */ }
    return removed;
  }, { tag: TAG, folder: FOLDER });
}
test.afterAll(async ({ browser }) => {
  const page = await newPage(browser);
  try { await openTeacherClassroom(page); console.log('cleanup removed', await cleanup(page)); } catch (error) { console.log('cleanup problem', String(error)); }
  await page.context().close().catch(() => undefined);
});

test('seed a few files for the fictional teacher', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  console.log('cleaned earlier leftovers:', await cleanup(page));
  const result = await seed(page);
  console.log('seeded', JSON.stringify(result));
  expect(result.errors).toEqual([]);
  expect(result.done).toBe(PDF_COUNT + BOARD_COUNT);
});

test('grid at 1366x768: no Open button, ⋯ is a small corner button shown on hover, bigger pictures, nothing overlaps, no page scroll', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page);
  await expect(cards(page)).toHaveCount(PDF_COUNT + BOARD_COUNT);
  await expect(files(page).getByRole('button', { name: /^(Open|Use)$/ })).toHaveCount(0);
  const card = cards(page).first();
  await expect(card.locator('.tf-thumb img')).toBeVisible({ timeout: 60000 });
  // Bigger pictures than before (125px tall at the default size).
  expect((await card.locator('.tf-thumb').boundingBox())!.height).toBeGreaterThanOrEqual(160);
  // Corner controls: hidden until the mouse is on the card.
  await page.mouse.move(5, 5);
  const more = card.getByRole('button', { name: /More actions/ }), tick = card.locator('.tf-check');
  expect(await opacity(more)).toBe(0);
  expect(await opacity(tick)).toBe(0);
  await shot(page, 'grid-1366-no-open-button');
  await card.hover();
  await expect.poll(() => opacity(more)).toBe(1);
  await expect.poll(() => opacity(tick)).toBe(1);
  // ⋯ sits in the top-right corner of the picture, the tick box in the top-left.
  const c = (await card.boundingBox())!, m = (await more.boundingBox())!, t = (await tick.boundingBox())!, th = (await card.locator('.tf-thumb').boundingBox())!;
  expect(m.x + m.width).toBeGreaterThan(c.x + c.width - 30);
  expect(m.y).toBeLessThan(c.y + 30);
  expect(t.x).toBeLessThan(c.x + 30);
  expect(t.y).toBeLessThan(c.y + 30);
  expect(overlaps(m, th) && overlaps(t, th)).toBe(true);
  await shot(page, 'grid-hover-corner-buttons');
  await expectNoOverlapNoScroll(page);
  // The ⋯ menu still has everything.
  await more.click();
  for (const item of ['Rename', 'Move to folder…', 'Send to class…', 'Delete']) await expect(files(page).locator('.tf-menu').getByRole('menuitem', { name: item })).toBeVisible();
  await shot(page, 'corner-menu-open');
  await page.keyboard.press('Escape');
  await expect(files(page)).toBeVisible();
  // Every zoom size keeps the window on one screen with nothing overlapping.
  for (const step of ['−', '−', '＋', '＋', '＋', '＋']) { await files(page).getByRole('button', { name: step === '−' ? /Smaller/ : /Bigger/ }).click(); await expectNoOverlapNoScroll(page); }
  await shot(page, 'grid-biggest-size');
  for (let i = 0; i < 2; i += 1) await files(page).getByRole('button', { name: /Smaller/ }).click();
});

test('clicking anywhere on a card opens the file (picture, name, empty space)', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page, 'pdf');
  const card = cards(page).filter({ hasText: `${WORD} sheet 03` });
  await expect(card).toHaveCount(1);
  // Click the name line (not the picture) to prove the whole card is the button.
  await card.locator('.tf-name').click();
  await expect(files(page)).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#stage.pdf-open')).toBeVisible({ timeout: 60000 });
  await shot(page, 'card-click-opened-pdf');
  // A whiteboard opens the same way, from the empty space at the bottom of its card; Enter also opens a card.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cp-source-tile[data-source=pointerPdfLibrary]')).toBeVisible({ timeout: 60000 });
  await openMyFiles(page, 'whiteboard');
  const board = cards(page).first();
  const b = (await board.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height - 4);
  await expect(files(page)).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#stage.pdf-open')).toBeVisible({ timeout: 60000 });
  await shot(page, 'card-click-opened-whiteboard');
});

test('pick several: tick, Shift-click a range, Select all, Clear, Escape', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page, 'pdf');
  await expect(cards(page)).toHaveCount(PDF_COUNT);
  await expect(selBar(page)).toBeHidden();
  await expect(files(page).getByRole('button', { name: 'Select all files here' })).toBeVisible();
  await cards(page).nth(1).hover();
  await cards(page).nth(1).locator('.tf-check input').click();
  await expect(selBar(page)).toBeVisible();
  await expect(selBar(page).locator('strong')).toHaveText('1 selected');
  // Once one is ticked, every tick box shows (also without the mouse on it).
  await page.mouse.move(5, 5);
  await expect.poll(() => opacity(cards(page).nth(6).locator('.tf-check'))).toBe(1);
  // Shift-click the 5th: 2nd to 5th are picked.
  await cards(page).nth(4).locator('.tf-check input').click({ modifiers: ['Shift'] });
  await expect(selBar(page).locator('strong')).toHaveText('4 selected');
  for (const i of [1, 2, 3, 4]) await expect(cards(page).nth(i)).toHaveClass(/picked/);
  await expect(cards(page).nth(0)).not.toHaveClass(/picked/);
  await expect(cards(page).nth(5)).not.toHaveClass(/picked/);
  for (const name of ['Move to folder…', 'Send to class…', 'Delete']) await expect(selBar(page).getByRole('button', { name })).toBeVisible();
  await expectNoOverlapNoScroll(page);
  await shot(page, 'picked-range-with-selected-bar');
  // Picking a card never opened anything.
  await expect(files(page)).toBeVisible();
  await selBar(page).getByRole('button', { name: /^Select all/ }).click();
  await expect(selBar(page).locator('strong')).toHaveText(PDF_COUNT + ' selected');
  await shot(page, 'select-all');
  await selBar(page).getByRole('button', { name: 'Clear the picked files' }).click();
  await expect(selBar(page)).toBeHidden();
  await expect(files(page).locator('.tf-card.picked')).toHaveCount(0);
  // Escape clears the picks first, without closing My files.
  await files(page).getByRole('button', { name: 'Select all files here' }).click();
  await expect(selBar(page).locator('strong')).toHaveText(PDF_COUNT + ' selected');
  await cards(page).first().focus();
  await page.keyboard.press('Escape');
  await expect(selBar(page)).toBeHidden();
  await expect(files(page)).toBeVisible();
});

test('picked files: Move to folder, Send to class (one question), Delete (asks first)', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page, 'pdf');
  const name = (i: number) => `${WORD} sheet ${String(i).padStart(2, '0')}${TAG}`;
  const pickNames = async (list: number[]) => {
    for (const i of list) { const card = cards(page).filter({ hasText: name(i) }); await card.hover(); await card.locator('.tf-check input').check(); }
    await expect(selBar(page).locator('strong')).toHaveText(list.length + ' selected');
  };
  // Move 3 into a new folder.
  await pickNames([0, 1, 2]);
  await selBar(page).getByRole('button', { name: 'Move to folder…' }).click();
  const box = page.locator('dialog.tf-sub');
  await expect(box.locator('h3')).toHaveText('Move 3 files to…');
  await box.getByLabel('New folder name').fill(FOLDER);
  await shot(page, 'move-picked-to-folder');
  await box.getByRole('button', { name: 'Make folder and move' }).click();
  const folder = files(page).locator('.tf-nav-item[data-view=folder]', { hasText: FOLDER });
  await expect(folder.locator('.tf-nav-count')).toHaveText('3');
  await expect(selBar(page)).toBeHidden();

  // Send 2 PDFs: one question for both; both arrive in "Sent to this class".
  const sentBefore = Number(await nav(page, 'sent').locator('.tf-nav-count').innerText());
  await pickNames([4, 5]);
  await selBar(page).getByRole('button', { name: 'Send to class…' }).click();
  const ask = page.locator('dialog#pointerSendDialog');
  await expect(ask).toBeVisible();
  await expect(ask).toContainText('Send these 2 files to every student');
  await shot(page, 'send-picked-one-question');
  await ask.getByRole('button', { name: 'Send to class' }).click();
  await expect(ask).toHaveCount(0);
  await expect(nav(page, 'sent').locator('.tf-nav-count')).toHaveText(String(sentBefore + 2), { timeout: 60000 });
  await expect(files(page).locator('.tf-status')).toContainText('Sent 2 files to the class');

  // Delete 3: asks first; Cancel keeps them; Delete removes them.
  await nav(page, 'pdf').click();
  await files(page).getByPlaceholder('Search all my files').fill(WORD);
  await pickNames([7, 8, 9]);
  await selBar(page).getByRole('button', { name: 'Delete' }).click();
  await expect(confirmBox(page)).toBeVisible();
  await expect(confirmBox(page)).toContainText('Delete 3 files from My files?');
  await shot(page, 'delete-picked-asks-first');
  await confirmBox(page).getByRole('button', { name: /Cancel|No/ }).click();
  await expect(cards(page)).toHaveCount(PDF_COUNT);
  await expect(selBar(page).locator('strong')).toHaveText('3 selected');
  await selBar(page).getByRole('button', { name: 'Delete' }).click();
  await confirmBox(page).getByRole('button', { name: 'Delete 3 files' }).click();
  await expect(cards(page)).toHaveCount(PDF_COUNT - 3, { timeout: 60000 });
  await expect(files(page).locator('.tf-status')).toContainText('Deleted 3 files');
  for (const i of [7, 8, 9]) await expect(cards(page).filter({ hasText: name(i) })).toHaveCount(0);
  await shot(page, 'after-delete-picked');
});

test('list view: click the row to open, a tick box on every row', async ({ browser }) => {
  const page = await newPage(browser);
  await openTeacherClassroom(page);
  await openMyFiles(page, 'whiteboard');
  await files(page).getByRole('button', { name: '☰ List' }).click();
  await expect(files(page).locator('.tf-list')).toBeVisible();
  await page.mouse.move(5, 5);
  const rows = cards(page);
  await expect(rows).toHaveCount(BOARD_COUNT);
  for (let i = 0; i < BOARD_COUNT; i += 1) {
    expect(await opacity(rows.nth(i).locator('.tf-check'))).toBe(1);
    expect(await opacity(rows.nth(i).getByRole('button', { name: /More actions/ }))).toBe(1);
  }
  await rows.nth(0).locator('.tf-check input').check();
  await rows.nth(2).locator('.tf-check input').click({ modifiers: ['Shift'] });
  await expect(selBar(page).locator('strong')).toHaveText('3 selected');
  await expectNoOverlapNoScroll(page);
  await shot(page, 'list-view-ticks');
  await selBar(page).getByRole('button', { name: 'Clear the picked files' }).click();
  await rows.nth(1).locator('.tf-name').click();
  await expect(files(page)).toBeHidden({ timeout: 60000 });
  await expect(page.locator('#stage.pdf-open')).toBeVisible({ timeout: 60000 });
  await shot(page, 'list-row-click-opened');
  // Put the grid back for the next run.
  await page.evaluate(() => localStorage.setItem('fttTeacherFiles:mode', 'grid'));
});

test('touch screen: ⋯ and the tick boxes are always visible', async ({ browser }) => {
  const page = await newPage(browser, { width: 1366, height: 768, touch: true });
  await openTeacherClassroom(page);
  const touchLike = await page.evaluate(() => matchMedia('(hover:none),(pointer:coarse)').matches);
  test.skip(!touchLike, 'This browser does not report a touch screen, so this check cannot run here.');
  await openMyFiles(page, 'pdf');
  expect(await opacity(cards(page).first().getByRole('button', { name: /More actions/ }))).toBe(1);
  expect(await opacity(cards(page).first().locator('.tf-check'))).toBe(1);
  await shot(page, 'touch-corner-buttons-visible');
});
