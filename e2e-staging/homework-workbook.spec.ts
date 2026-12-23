import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult } from './staging-common';

// Workbook homework, end to end on the REAL staging homework server (no mocks). The fictional TEST-ALEF teacher adds a
// workbook name, gives pages 31-33 with the Create Assignment form, and a fresh fictional boy sends a photo of each page.
// The teacher sees every page (missing ones too), sends it back, the boy sends page 33, and it is marked done.
// The homework is deleted permanently and the extra workbook name removed at the end, also when the test fails.
// Run with fresh boys (students=5) on the homework preview channel, which talks to the staging homework server:
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-workbook.spec.ts"
//     -f students=5 -f preview_url=https://fun-torah-tools-staging--homework-406-preview-<hash>.web.app
const SITE = String(process.env.FTT_HWBOOK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWBOOK_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = process.env.FTT_HWBOOK_BOYS || '';
const SHOTS = process.env.FTT_HWBOOK_SHOTS || path.join('staging-results', 'hwbook-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;
const BOOK = 'B3 Chayei Sarah Workbook 1';

test.skip(!SITE || !teacherAccount || !boys || boys.boys.length < 2, 'NOT VERIFIED: needs FTT_HWBOOK_PREVIEW, fresh boys (students=5) and the fictional teacher');
test.setTimeout(300000);

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
async function photo(page: Page, label: string) {
  const b64 = await page.evaluate(l => { const c = document.createElement('canvas'); c.width = 900; c.height = 1100; const x = c.getContext('2d')!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 1100); x.fillStyle = '#1a2744'; x.font = 'bold 70px sans-serif'; x.fillText(l, 60, 130);
    x.font = '34px sans-serif'; for (let i = 0; i < 12; i++) x.fillText('Line ' + (i + 1) + ': fictional workbook answer', 60, 230 + i * 70);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, label);
  return { name: label + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}

test('workbook pages: given on the form, sent page by page, checked, sent back and done', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, boy = boys!.boys[0], extra = 'Fictional Workbook ' + Date.now();
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), sCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage(), s = await sCtx.newPage();
  const tw = await watchPage(t), sw = await watchPage(s);
  let id = '';
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId, ...body });
  const openTeacher = async () => { await t.goto(SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 }); await expect(t.locator('#homeClass')).not.toBeEmpty({ timeout: 30000 }); };
  const tile = () => t.locator('[data-assignment-id="' + id + '"] .track-tile[data-boy="' + boy.id + '"]'), panel = t.locator('#boyPanel');
  const card = () => s.locator('[data-assignment-card="' + id + '"]'), box = () => card().locator('[data-workbook-box]');
  const page = (n: number) => box().locator('[data-page="' + n + '"]');
  const openBoy = async () => { await s.goto(SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    await expect(card()).toBeVisible({ timeout: 45000 }); await card().locator('summary').first().click(); await expect(box()).toBeVisible(); };
  try {
    // ---- the teacher ----
    await signInAdult(t, teacherAccount!, SITE);
    await openTeacher();
    expect(await t.locator('#cls').inputValue()).toBe(classId);
    await t.locator('#openCreate').click();
    await shot(t, '01-teacher-workbook-button');
    await t.getByRole('button', { name: '📒 Workbook' }).click({ timeout: 30000 });
    await t.getByRole('button', { name: '＋ Add a workbook name' }).click();
    await t.getByLabel('New workbook name').fill(extra);
    await t.getByRole('button', { name: 'Save name' }).click();
    await expect(t.getByLabel('Workbook', { exact: true })).toHaveValue(extra, { timeout: 30000 });
    await t.getByLabel('Workbook', { exact: true }).selectOption(BOOK);
    await t.getByLabel('Pages', { exact: true }).fill('31-33');
    await shot(t, '02-teacher-picks-workbook-and-pages');
    await t.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(t.locator('#autoName')).toHaveText('Workbook: pages 31–33');
    await shot(t, '03-teacher-name-filled-in');
    await t.locator('#publishNow').click();
    await expect(t.locator('#oneAssignment')).toContainText('Workbook: pages 31–33', { timeout: 30000 });
    const list = await api({ action: 'teacherList' });
    id = list.assignments[0].id;
    expect(list.assignments[0].items[0].details).toEqual({ workbook: BOOK, pages: [31, 32, 33] });
    expect(list.workbooks).toContain(extra); // saved for the class
    await t.evaluate(async ({ cls, until }) => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until); },
      { cls: classId, until: Date.now() + 60 * 60 * 1000 });

    // ---- the boy ----
    await signInStudent(s, { name: boy.name, passcode: boy.passcode, classId }, SITE);
    await openBoy();
    await expect(box().locator('[data-page]')).toHaveCount(3);
    await box().scrollIntoViewIfNeeded();
    await shot(s, '04-boy-sees-each-page');
    await page(31).locator('[data-page-input]').setInputFiles([await photo(s, 'Page 31'), await photo(s, 'Page 32')]);
    await expect(box().locator('.is-ready')).toHaveCount(2, { timeout: 30000 });
    await shot(s, '05-boy-checks-before-sending');
    await box().getByRole('button', { name: 'Send 2 pages to my teacher' }).click();
    await expect(box()).toContainText('2 of 3 pages sent', { timeout: 60000 });
    await expect(box().locator('.conversation-feedback')).toHaveText('Sent to your teacher ✓', { timeout: 30000 });
    await shot(s, '06-boy-sent-two-of-three');
    await openBoy(); // saved on the server
    await expect(box().locator('.is-sent img')).toHaveCount(2, { timeout: 45000 });

    // ---- the teacher sees the missing page and sends it back ----
    await openTeacher();
    await t.locator('#openAssignments').click();
    await expect(tile()).toHaveClass(/k-handed/, { timeout: 30000 });
    await expect(tile()).toContainText('📒 2/3');
    await tile().click();
    const view = panel.locator('[data-workbook-view]');
    await expect(view.locator('.is-sent img')).toHaveCount(2, { timeout: 30000 });
    await expect(view.locator('.is-missing')).toContainText('Page 33');
    expect(await fits(t)).toBe(true);
    await view.scrollIntoViewIfNeeded();
    await shot(t, '07-teacher-sees-pages-and-missing');
    await view.getByRole('button', { name: 'Open page 32 large' }).click();
    await expect(t.locator('#hwFileViewer img.hwf-big')).toBeVisible({ timeout: 30000 });
    await shot(t, '08-teacher-opens-page-large');
    await t.locator('#hwFileViewer').getByRole('button', { name: '✕ Close' }).click();
    await panel.getByRole('button', { name: 'Send back to ' + boy.name }).click();
    await panel.getByRole('button', { name: 'Missing pages' }).click();
    await panel.getByRole('button', { name: 'Send back to ' + boy.name + ' with this note' }).click();
    await expect(tile()).toHaveClass(/k-returned/, { timeout: 30000 });

    // ---- the boy sends page 33 and hands it in again ----
    await openBoy();
    await expect(page(31)).toHaveClass(/is-before/);
    await page(33).locator('[data-page-input]').setInputFiles([await photo(s, 'Page 33')]);
    await box().getByRole('button', { name: 'Send 1 page to my teacher' }).click();
    await expect(box()).toContainText('3 of 3 pages sent', { timeout: 60000 });
    await s.waitForTimeout(1000);
    expect(await fits(s)).toBe(true);
    await shot(s, '09-boy-sent-back-page-33');
    await card().getByRole('button', { name: 'Hand In Again' }).click();
    await expect(s.locator('.flash')).toContainText('is handed in', { timeout: 30000 });

    // ---- done ----
    await openTeacher();
    await t.locator('#openAssignments').click();
    await tile().click();
    await expect(view.locator('.is-missing')).toHaveCount(0);
    await expect(view.locator('[data-page] img')).toHaveCount(3, { timeout: 30000 });
    await shot(t, '10-teacher-all-pages');
    await panel.getByRole('button', { name: /^Mark done for/ }).click();
    await expect(tile()).toHaveClass(/k-done/, { timeout: 30000 });
    await shot(t, '11-teacher-done');
    expect(tw.productionRequests).toEqual([]); expect(sw.productionRequests).toEqual([]);
  } finally {
    if (id) await api({ action: 'deletePermanently', assignmentId: id, confirm: true }).catch(() => {});
    await api({ action: 'workbookSave', remove: extra }).catch(() => {});
    await tCtx.close(); await sCtx.close();
  }
});
