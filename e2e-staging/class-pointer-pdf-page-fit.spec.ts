import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Owner report 13 Dec: a workbook PDF in Class Pointer opened zoomed in too far; the whole page never showed, even in full
// screen, unless the browser itself was zoomed out (which shrank every toolbar). Now 100% = one whole page.
// The teacher opens a 4-page workbook-shaped PDF at a laptop window (1366x657, a 1366x768 screen less the browser bar), in
// full screen, and on a big screen: the whole page must be inside the lesson area and under no button, the toolbar keeps its
// size, Zoom + makes the page bigger than the screen, Fit brings the whole page back, and turning pages keeps it whole.
// A boy (1366x657) gets the lesson picture: it is the whole page (a portrait picture) and sits fully inside his screen.
// Runs on a preview channel of fun-torah-tools-staging, in the session's OWN temporary class (scripts/staging-test-class.mjs).
//   FTT_PAGEFIT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_PAGEFIT_PREVIEW || process.env.FTT_STAGING_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PAGEFIT_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PAGEFIT_SHOTS || path.join('staging-results', 'pdf-page-fit-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const boy = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !boy, 'Needs FTT_PAGEFIT_PREVIEW and the fictional staging credentials file.');
test.setTimeout(360000);

// On GitHub Actions the run makes the temporary class (FTT_PAGEFIT_CLASS) and deletes it; locally this spec makes its own.
const CI_CLASS = String(process.env.FTT_PAGEFIT_CLASS || '');
let CLASS = CI_CLASS;
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!CI_CLASS) CLASS = helper('create', '--name', 'pdf-page-fit', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS && !CI_CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// A 4-page US-letter "workbook": a thick frame at the very edge of each page and the words TOP / BOTTOM, so a screenshot
// shows at once whether the whole page is on screen.
function workbookPdf(pages = 4): Buffer {
  const objs: string[] = [];
  const kids: number[] = [];
  objs[1] = '<</Type/Catalog/Pages 2 0 R>>';
  objs[3] = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>';
  let next = 4;
  for (let i = 1; i <= pages; i++) {
    const stream = `0.15 0.35 0.85 RG 14 w 7 7 598 778 re S BT /F1 40 Tf 170 720 Td (TOP of page ${i}) Tj ET BT /F1 26 Tf 120 400 Td (Workbook page ${i} of ${pages}) Tj ET BT /F1 40 Tf 130 40 Td (BOTTOM of page ${i}) Tj ET`;
    const content = next++, page = next++;
    objs[content] = `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`;
    objs[page] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${content} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`;
    kids.push(page);
  }
  objs[2] = `<</Type/Pages/Kids[${kids.map(k => k + ' 0 R').join(' ')}]/Count ${pages}>>`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) { offsets[i] = Buffer.byteLength(out); out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

async function newPage(browser: Browser, width: number, height: number) {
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
async function signInBoy(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// Where the current page sits compared with the lesson area, and whether any visible button covers it.
const pageFit = (page: Page) => page.evaluate(() => {
  const view = document.getElementById('pdfView')!.getBoundingClientRect();
  const pages = Array.from(document.querySelectorAll('#pdfContent .pdf-page')) as HTMLElement[];
  const mid = view.top + view.height / 2;
  const cur = pages.map(p => p.getBoundingClientRect()).find(r => r.top <= mid && r.bottom >= mid) || pages[0].getBoundingClientRect();
  const r = { left: cur.left, top: cur.top, right: cur.right, bottom: cur.bottom, width: cur.width, height: cur.height };
  const covering = Array.from(document.querySelectorAll('button,a,[role="toolbar"]')).filter(el => {
    const b = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (!b.width || !b.height || cs.visibility === 'hidden' || cs.display === 'none' || (el as HTMLElement).closest('#pdfContent')) return false;
    if ((el as HTMLElement).closest('#pdfView') && !(el as HTMLElement).closest('#pdfNav')) return false;
    const ix = Math.min(b.right, r.right) - Math.max(b.left, r.left), iy = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top);
    if (!(ix > 2 && iy > 2)) return false;
    // Only a button that is really on top counts (full screen covers the top bar; those buttons are behind the lesson).
    const x = Math.max(b.left, r.left) + ix / 2, y = Math.max(b.top, r.top) + iy / 2, top = document.elementFromPoint(x, y);
    return !!top && (top === el || el.contains(top));
  }).map(el => (el.id || el.getAttribute('data-action') || el.textContent || '').trim().slice(0, 40));
  return { page: r, view: { left: view.left, top: view.top, right: view.right, bottom: view.bottom, width: view.width, height: view.height }, covering, window: { w: innerWidth, h: innerHeight } };
});
// Every button of the teacher's top bar is whole and on screen (owner, 13 Dec: "⋯ Menu" was cut off at 1366, Full screen off the screen).
async function expectTopBarFits(page: Page, what: string) {
  const r = await page.evaluate(() => {
    const bar = document.querySelector('.cp-topbar') as HTMLElement;
    const box = bar.getBoundingClientRect();
    const items = Array.from(bar.querySelectorAll('button,a,select')).filter(el => (el as HTMLElement).offsetWidth > 0 && !(el as HTMLElement).closest('.cp-topmenu,.cp-topbar-holder'));
    const cut = items.filter(el => { const b = el.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1 || b.right > innerWidth || b.left < 0; })
      .map(el => (el.id || el.textContent || '').trim().slice(0, 30));
    const names = items.map(el => (el.textContent || '').replace(/\s+/g, ' ').trim());
    return { cut, names, level: bar.className, overflow: bar.scrollWidth - bar.clientWidth, w: innerWidth };
  });
  expect(r.cut, what + ': no top bar button cut off or off the screen (' + r.level + ')').toEqual([]);
  expect(r.overflow, what + ': the top bar does not overflow').toBeLessThanOrEqual(1);
  expect(r.names.some(n => /Menu/.test(n)), what + ': Menu is there').toBe(true);
  expect(r.names.some(n => /Full screen/.test(n)), what + ': Full screen is there').toBe(true);
  return r;
}
async function expectWholePage(page: Page, what: string) {
  await expect.poll(async () => { const f = await pageFit(page); return f.page.top >= f.view.top - 1 && f.page.bottom <= f.view.bottom + 1 && f.page.left >= f.view.left - 1 && f.page.right <= f.view.right + 1; }, { timeout: 15000, message: what + ': the whole page is inside the lesson area' }).toBe(true);
  const f = await pageFit(page);
  expect(f.page.bottom, what + ': the page bottom is on screen').toBeLessThanOrEqual(f.window.h + 1);
  expect(f.covering, what + ': no button sits on the page').toEqual([]);
  // The page is as big as fits: it touches the top and bottom (portrait) or the sides.
  expect(Math.max(f.page.height / f.view.height, f.page.width / f.view.width), what + ': as big as fits').toBeGreaterThan(0.97);
  return f;
}

test('a workbook PDF opens with the whole page showing; zoom + goes closer; Fit, full screen and a big screen keep it whole; the boy sees the whole page', async ({ browser }) => {
  const teacher = await newPage(browser, 1366, 657);
  const student = await newPage(browser, 1366, 657);
  await openTeacherClassroom(teacher);
  await signInBoy(student);
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 120000 });

  await teacher.locator('#pdfFile').setInputFiles({ name: 'workbook-page-fit.pdf', mimeType: 'application/pdf', buffer: workbookPdf() });
  await expect(teacher.locator('#pdfContent .pdf-page canvas').first()).toBeVisible({ timeout: 60000 });
  await teacher.waitForTimeout(1200);
  const zoomIn = teacher.locator('[data-action="zoom-in"]'), fit = teacher.locator('[data-action="zoom-fit"]');
  await expect(zoomIn).toBeVisible();
  const toolbarHeight = (await zoomIn.boundingBox())!.height;
  expect(toolbarHeight, 'toolbar buttons keep their normal size').toBeGreaterThanOrEqual(28);

  // 0. The top bar fits at 1366 (and at a 1280 Chromebook), every button whole.
  await expectTopBarFits(teacher, 'top bar 1366x657');
  await teacher.locator('.cp-topbar').screenshot({ path: path.join(SHOTS, '00-teacher-top-bar-1366.png') });
  await teacher.setViewportSize({ width: 1280, height: 657 });
  await teacher.waitForTimeout(800);
  await expectTopBarFits(teacher, 'top bar 1280x657');
  await teacher.locator('.cp-topbar').screenshot({ path: path.join(SHOTS, '00-teacher-top-bar-1280.png') });
  await teacher.setViewportSize({ width: 1366, height: 657 });
  await teacher.waitForTimeout(1200);
  await expectTopBarFits(teacher, 'top bar 1366x657 again');

  // 1. Laptop window: whole page.
  const laptop = await expectWholePage(teacher, '1366x657 window');
  expect(laptop.page.height).toBeGreaterThan(340); // the lesson area is ~380px tall at 1366x657 (top bar, tabs, bottom bar)
  await shot(teacher, 'teacher-1366x657-whole-page-on-open');

  // 2. Zoom + goes in closer: the page is now bigger than the lesson area.
  await zoomIn.click();
  await expect.poll(async () => (await pageFit(teacher)).page.height, { timeout: 10000 }).toBeGreaterThan(laptop.page.height * 1.2);
  await zoomIn.click();
  await expect.poll(async () => (await pageFit(teacher)).page.height, { timeout: 10000 }).toBeGreaterThan(laptop.view.height);
  expect((await zoomIn.boundingBox())!.height, 'zooming the PDF does not change the toolbar').toBeCloseTo(toolbarHeight, 0);
  await shot(teacher, 'teacher-zoomed-in-closer');

  // 3. Fit brings the whole page back.
  await fit.click();
  await expectWholePage(teacher, 'after Fit');
  await shot(teacher, 'teacher-fit-whole-page-again');

  // 3b. Fit width: the page is as wide as the lesson area (the rest is below); then Whole page again.
  const fitWidth = teacher.locator('[data-action="zoom-fit-width"]');
  await expect(fitWidth).toBeVisible();
  await fitWidth.click();
  await expect.poll(async () => { const f = await pageFit(teacher); return f.page.width >= f.view.width * 0.95 && f.page.width <= f.view.width + 1 && f.page.top >= f.view.top - 2; }, { timeout: 10000, message: 'Fit width: page as wide as the lesson, starting at its top' }).toBe(true);
  await shot(teacher, 'teacher-fit-width');
  await fit.click();
  await expectWholePage(teacher, 'Whole page after Fit width');

  // 4. Next page: still whole.
  const pageBox = teacher.locator('.fa-pagebox input').first();
  await pageBox.fill('2');
  await pageBox.press('Enter');
  await teacher.waitForTimeout(800);
  await expectWholePage(teacher, 'page 2');
  await shot(teacher, 'teacher-page-2-whole');

  // 5. The boy: Show to students. His lesson picture is the whole page (portrait, like the page) and fits his screen.
  await teacher.locator('[data-action="quick-stop"]').click();
  await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Stop sharing', { timeout: 30000 });
  await expect.poll(() => student.evaluate(() => {
    const v = document.querySelector('#fttTeacherLessonOverlay video') as HTMLVideoElement | null;
    return !!v && v.videoWidth > 0 && v.videoHeight > 0;
  }), { timeout: 90000 }).toBe(true);
  await student.waitForTimeout(2500);
  const boyView = await student.evaluate(() => {
    const v = document.querySelector('#fttTeacherLessonOverlay video') as HTMLVideoElement;
    const r = v.getBoundingClientRect();
    return { ratio: v.videoWidth / v.videoHeight, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight };
  });
  expect(boyView.ratio, 'the boy\'s picture is the page (612/792 = 0.77), not a strip of it').toBeGreaterThan(0.62);
  expect(boyView.ratio).toBeLessThan(0.9);
  expect(boyView.top).toBeGreaterThanOrEqual(-1);
  expect(boyView.bottom).toBeLessThanOrEqual(boyView.h + 1);
  await shot(student, 'boy-1366x657-sees-the-whole-page');

  // 6. Full screen at 1366x768: still the whole page, and bigger than in the window.
  await teacher.setViewportSize({ width: 1366, height: 768 });
  // The Full screen tile sits at the end of the top bar (in the overflow at this width); it presses #fullScreenLesson.
  await teacher.evaluate(() => (document.getElementById('fullScreenLesson') as HTMLButtonElement).click());
  await expect.poll(() => teacher.evaluate(() => document.getElementById('stage')!.classList.contains('lesson-fullscreen') || !!document.fullscreenElement), { timeout: 10000 }).toBe(true);
  await teacher.waitForTimeout(1500);
  const full = await expectWholePage(teacher, 'full screen 1366x768');
  expect(full.page.height).toBeGreaterThanOrEqual(laptop.page.height);
  await shot(teacher, 'teacher-full-screen-1366x768-whole-page');
  await zoomIn.click();
  await expect.poll(async () => (await pageFit(teacher)).page.height, { timeout: 10000 }).toBeGreaterThan(full.page.height * 1.2);
  await shot(teacher, 'teacher-full-screen-zoomed-in');
  await fit.click();
  await expectWholePage(teacher, 'full screen after Fit');
  await teacher.evaluate(async () => { const b = document.getElementById('exitFullScreenLesson') as HTMLButtonElement | null; if (b && !b.hidden) b.click(); else if (document.fullscreenElement) await document.exitFullscreen(); });
  await teacher.waitForTimeout(1000);

  // 7. A big screen (1920x960): whole page, bigger still.
  await teacher.setViewportSize({ width: 1920, height: 960 });
  await teacher.waitForTimeout(1200);
  const big = await expectWholePage(teacher, '1920x960 window');
  await expectTopBarFits(teacher, 'top bar 1920x960');
  expect(big.page.height).toBeGreaterThan(laptop.page.height);
  await shot(teacher, 'teacher-1920x960-whole-page');
});
