import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// Workbook homework from start to finish, on the real teacher and student pages with the REAL homework service code
// (backend/functions/homework-staging) running on an in-memory store with fictional boys. No network, no real classes.
//  - teacher: Workbook button, picks the workbook, adds a new workbook name, types pages; the name fills in by itself;
//  - boy: one tile per page, several photos at once, one PDF for all pages, taking one out, sending;
//  - teacher: every page listed, missing ones too; send back; the boy sends the page again; done.
const ROOT = path.join(__dirname, '..');
const HOST = 'https://fun-torah-tools-staging.web.app';
const { homeworkApi } = require('../backend/functions/homework-staging/homework-core.cjs');
const { makeStore, teachers, students } = require('../tests/fixtures/synthetic-class.cjs');
const STUB = /teacher-page-guard\.js|b3-loading\.js|domain-redirect\.js|guest-mode\.js|owner-teacher-view\.js|back-nav\.js|game-gate\.js|student-lock\.js|teacher-account\.js|activity-share\.js|\/vendor\/firebase\//;
const SHOTS = process.env.FTT_HWBOOK_SHOTS;
const BOOK = 'B3 Chayei Sarah Workbook 1', NEW_BOOK = 'B3 Toldos Workbook 1';
const PDF = Buffer.from('%PDF-1.4\n%fictional workbook scan\n');

test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for these pages');

async function serve(page: Page, store: any) {
  await page.addInitScript(boy => {
    for (const [k, v] of [['b3Games_studentId', boy.studentId], ['b3Games_studentName', boy.studentName], ['b3Games_classPin', boy.pin], ['b3Games_studentClass', boy.classId]]) sessionStorage.setItem(k, v);
    const user = { uid: 'synthTeacherA', email: 'teacher@fictional.test', getIdToken: async () => 'fixture' };
    const authI = { currentUser: user, onAuthStateChanged(cb: (u: unknown) => void) { setTimeout(() => cb(user), 0); return () => undefined; }, signOut: async () => undefined };
    const authF: any = () => authI; authF.GoogleAuthProvider = function () {};
    const apps: unknown[] = [];
    (window as any).firebase = { apps, initializeApp(o: unknown) { apps.push(o); }, auth: authF, database() { return { ref: () => ({ once: async () => ({ val: () => null }) }) }; } };
  }, students.a1);
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.protocol === 'blob:' || u.protocol === 'data:') return route.continue();
    if (u.pathname.endsWith('/homeworkPortal')) {
      const auth = route.request().headers().authorization ? teachers.a : {};
      let status = 200, body: any;
      try { body = await homeworkApi(store, auth, route.request().postDataJSON()); }
      catch (e: any) { status = e.code || 500; body = { error: e.message }; }
      return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    }
    if (u.origin !== HOST) return route.abort();
    const p = decodeURIComponent(u.pathname), js = (body: string) => route.fulfill({ status: 200, contentType: 'application/javascript', body });
    if (STUB.test(p)) return js('');
    if (p.endsWith('/firebase-config.js')) return js('window.B3_FIREBASE_CONFIG={projectId:"fun-torah-tools-staging"};');
    if (p.endsWith('/class-confirm-gate.js')) return js('window.B3ClassGate={choose:async o=>o.ids[0]};');
    const f = path.join(ROOT, p);
    return fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({ status: 200, path: f }) : route.fulfill({ status: 404, body: '' });
  });
}
function world() {
  const store = makeStore(), types = new Map<string, string>(), put = store.putFile;
  store.putFile = async (p: string, b: Buffer, type: string) => { types.set(p, type); await put(p, b); };
  store.getFile = async (p: string) => (store.files.has(p) ? { data: store.files.get(p), contentType: types.get(p) } : null);
  return store;
}
async function photo(page: Page, label: string) {
  const b64 = await page.evaluate(l => { const c = document.createElement('canvas'); c.width = 700; c.height = 900; const x = c.getContext('2d')!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, 700, 900); x.fillStyle = '#1a2744'; x.font = 'bold 60px sans-serif'; x.fillText(l, 60, 120);
    x.font = '30px sans-serif'; for (let i = 0; i < 9; i++) x.fillText('Line ' + (i + 1) + ': fictional answer', 60, 220 + i * 70);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, label);
  return { name: label + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
// Kept in the Playwright report; also written to a folder when FTT_HWBOOK_SHOTS is set.
const shot = async (page: Page, name: string) => { await test.info().attach(name, { body: await page.screenshot(), contentType: 'image/png' }); if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const openTeacher = async (t: Page) => { await t.goto(HOST + '/assignment-center/teacher.html', { waitUntil: 'domcontentloaded' }); await expect(t.locator('#app')).toBeVisible(); await expect(t.locator('#homeClass')).not.toBeEmpty(); };
const openBoy = async (s: Page) => { await s.goto(HOST + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' }); await s.locator('.home-fold summary').first().click(); await expect(s.locator('[data-workbook-box]')).toBeVisible(); };

test('a teacher gives workbook pages, the boy sends each one, the teacher checks them page by page', async ({ browser }) => {
  test.setTimeout(120000);
  const store = world(), ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await ctx.newPage(), s = await ctx.newPage();
  await serve(t, store); await serve(s, store);

  // ---- the teacher gives it, with a workbook name he adds himself ----
  await openTeacher(t);
  await t.locator('#openCreate').click();
  const order = await t.locator('.hwi-chip:visible').allTextContents();
  expect(order.slice(0, 3)).toEqual(['📖 Posuk Practice', '📚 Mishnayos', '📒 Workbook']);
  await t.getByRole('button', { name: '📒 Workbook' }).click();
  await expect(t.getByLabel('Workbook', { exact: true })).toHaveValue(BOOK);
  await t.getByRole('button', { name: '＋ Add a workbook name' }).click();
  await t.getByLabel('New workbook name').fill(NEW_BOOK);
  await t.getByRole('button', { name: 'Save name' }).click();
  await expect(t.getByLabel('Workbook', { exact: true })).toHaveValue(NEW_BOOK);
  await t.getByLabel('Workbook', { exact: true }).selectOption(BOOK);
  await t.getByLabel('Pages', { exact: true }).fill('33-31');
  await t.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(t.locator('.hwi-msg')).toHaveText('The last page must come after the first.');
  await t.getByLabel('Pages', { exact: true }).fill('31-33');
  await expect(t.locator('.hwi-editor')).toContainText('each page: 31, 32, 33');
  await shot(t, '01-teacher-picks-workbook-and-pages');
  await t.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(t.locator('#autoName')).toHaveText('Workbook: pages 31–33');
  await expect(t.locator('#details')).toHaveValue('• Workbook: pages 31–33 (' + BOOK + ')');
  await shot(t, '02-teacher-name-filled-in');
  await t.locator('#publishNow').click();
  await expect(t.locator('#oneAssignment')).toContainText('Workbook: pages 31–33');

  // Changing the pages later changes the name with them.
  await t.locator('#oneAssignment').getByRole('button', { name: 'Edit' }).click();
  await t.locator('.hwi-row').getByRole('button', { name: 'Edit item 1' }).click();
  await t.getByLabel('Pages', { exact: true }).fill('31-34');
  await t.locator('.hwi-editor').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(t.locator('#title')).toHaveValue('Workbook: pages 31–34');
  await expect(t.locator('#details')).toHaveValue('• Workbook: pages 31–34 (' + BOOK + ')');
  await t.locator('#publishNow').click();
  await expect(t.locator('#oneAssignment')).toContainText('Workbook: pages 31–34');

  // ---- the boy: three photos at once fill the first three pages ----
  await openBoy(s);
  const box = s.locator('[data-workbook-box]'), page = (n: number) => box.locator('[data-page="' + n + '"]');
  await expect(box.locator('[data-page]')).toHaveCount(4);
  await expect(box).toContainText(BOOK);
  await expect(s.locator('[data-files-box]')).toHaveCount(0); // one place to send, not two
  await shot(s, '03-boy-sees-each-page');
  await page(31).locator('[data-page-input]').setInputFiles([await photo(s, 'Page 31'), await photo(s, 'Page 32'), await photo(s, 'Page 33')]);
  for (const n of [31, 32, 33]) await expect(page(n)).toHaveClass(/is-ready/);
  await expect(page(34)).toHaveClass(/is-empty/);
  await box.getByRole('button', { name: 'Take out page 33' }).click();
  await expect(page(33)).toHaveClass(/is-empty/);
  await shot(s, '04-boy-checks-before-sending');
  await box.getByRole('button', { name: 'Send 2 pages to my teacher' }).click();
  await expect(box.locator('.conversation-feedback')).toHaveText('Sent to your teacher ✓');
  await expect(box).toContainText('2 of 4 pages sent');
  await expect(s.locator('.fold-sum .hwi-progress')).toHaveText('2/4 pages');
  expect(await fits(s)).toBe(true);
  expect(await overlapsAtEverySize(s)).toEqual([]);
  await shot(s, '05-boy-sent-two-pages');

  // ---- the teacher sees every page, also the missing ones, and sends it back ----
  await t.setViewportSize({ width: 1366, height: 768 });
  await openTeacher(t);
  await t.locator('#openAssignments').click();
  const tile = t.locator('.track-tile[data-boy="synthA1"]'), panel = t.locator('#boyPanel');
  await expect(tile).toHaveClass(/k-handed/);
  await expect(tile).toContainText('📒 2/4');
  await tile.click();
  const view = panel.locator('[data-workbook-view]');
  await expect(view.locator('[data-page]')).toHaveCount(4);
  await expect(view.locator('.is-sent')).toHaveCount(2);
  await expect(view.locator('.is-missing')).toHaveText([/Page 33.*Not sent/, /Page 34.*Not sent/]);
  await expect(view.locator('.is-sent img')).toHaveCount(2);
  expect(await t.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
  await view.scrollIntoViewIfNeeded();
  await shot(t, '06-teacher-sees-pages-and-missing');
  await view.getByRole('button', { name: 'Open page 32 large' }).click();
  await expect(t.locator('#hwFileViewer')).toContainText('Page 32');
  await expect(t.locator('#hwFileViewer')).toContainText('2 of 2');
  await expect(t.locator('#hwFileViewer img.hwf-big')).toBeVisible();
  await shot(t, '07-teacher-opens-page-large');
  await t.getByRole('button', { name: '✕ Close', exact: true }).last().click();
  expect(await overlapsAtEverySize(t)).toEqual([]);
  await t.setViewportSize({ width: 1366, height: 768 });
  await panel.getByRole('button', { name: /^Send back to/ }).click();
  await panel.getByRole('button', { name: 'Missing pages' }).click();
  await panel.getByRole('button', { name: /with this note/ }).click();
  await expect(tile).toHaveClass(/k-returned/);

  // ---- the boy sends the missing pages as one PDF and hands it in again ----
  await s.setViewportSize({ width: 1366, height: 768 });
  await openBoy(s);
  await expect(page(31)).toHaveClass(/is-before/);
  await expect(box.locator('[data-page-remove]')).toHaveCount(0); // what was checked stays
  await page(33).locator('[data-page-input]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: PDF });
  await box.getByLabel(/has all the pages/).check();
  await expect(box.locator('.is-ready')).toHaveCount(4);
  await shot(s, '08-boy-sent-back-one-pdf-for-all');
  await box.getByRole('button', { name: 'Send 4 pages to my teacher' }).click();
  await expect(box).toContainText('4 of 4 pages sent');
  await s.getByRole('button', { name: 'Hand In Again' }).click();
  await expect(s.locator('.flash')).toContainText('is handed in');

  // ---- done ----
  await openTeacher(t);
  await t.locator('#openAssignments').click();
  await tile.click();
  await expect(view.locator('.is-sent')).toHaveCount(4);
  await shot(t, '09-teacher-second-hand-in');
  await panel.getByRole('button', { name: /^Mark done for/ }).click();
  await expect(tile).toHaveClass(/k-done/);
  await ctx.close();
});

test('on a phone the page tiles fit, with a camera button on each page', async ({ browser }) => {
  const store = world();
  await homeworkApi(store, teachers.a, { action: 'create', classId: 'synth-a', title: 'Workbook: pages 31–33', autoDone: true, publishNow: true,
    items: [{ type: 'workbook', details: { workbook: BOOK, pages: [31, 32, 33] } }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const s = await ctx.newPage();
  await serve(s, store); await openBoy(s);
  await expect(s.getByRole('button', { name: /^Take a photo of page/ })).toHaveCount(3);
  await s.locator('[data-workbook-box]').scrollIntoViewIfNeeded();
  expect(await fits(s)).toBe(true);
  await shot(s, '10-boy-phone');
  await ctx.close();
});
