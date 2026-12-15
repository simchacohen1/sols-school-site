import { test, expect, type Page, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult } from './staging-common';

// Homework teacher page, one Assignments view, end to end on the REAL staging homework server (no mocks).
// The fictional TEST-ALEF teacher gives fresh fictional boys two homeworks:
//   A1 "hand-in" homework (older kind): boy 0 hands it in, boy 3 starts it (Save for later), boy 2 does nothing;
//   A2 simple homework (Other part, nothing to hand in): boy 1 sends a photo of his workbook.
// The teacher's home badge and Assignments page show 2 waiting, every boy's name is coloured by status on each card,
// the teacher approves boy 0 from the waiting list, marks boy 1 done (photo), and marks boy 2 done with a note even
// though he never handed in online. Boy 2's own page then shows it Finished. Undo puts boy 2 back. Everything fits one
// screen at 1366x768. Both homeworks are deleted permanently at the end, even when the test fails.
// Run with fresh boys (students=5) on the homework preview channel, which talks to the staging homework server:
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-teacher-assignments.spec.ts"
//     -f students=5 -f preview_url=https://fun-torah-tools-staging--homework-406-preview-<hash>.web.app
const SITE = String(process.env.FTT_HWASSIGN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWASSIGN_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = process.env.FTT_HWASSIGN_BOYS || '';
const SHOTS = process.env.FTT_HWASSIGN_SHOTS || path.join('staging-results', 'hwassign-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;

test.skip(!SITE || !teacherAccount || !boys || boys.boys.length < 4, 'NOT VERIFIED: needs FTT_HWASSIGN_PREVIEW, 4+ fresh boys (students=5) and the fictional teacher');
test.setTimeout(300000);

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const fitsOneScreen = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1);

async function boyPage(browser: Browser, boy: { name: string; passcode: string }, classId: string) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const watch = await watchPage(page);
  await signInStudent(page, { name: boy.name, passcode: boy.passcode, classId }, SITE);
  await page.goto(SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
  return { ctx, page, watch };
}
async function openCard(page: Page, assignmentId: string) {
  const card = page.locator('[data-assignment-card="' + assignmentId + '"]');
  await expect(card).toBeVisible({ timeout: 45000 });
  if (await card.locator('summary').count()) await card.locator('summary').first().click();
  return card;
}

test('teacher sees waiting work on top, every boy coloured by status, and can Mark done with a note', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, [b0, b1, b2, b3] = boys!.boys;
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage();
  const tw = await watchPage(t);
  const stamp = Date.now();
  const titleA1 = 'Write two lines ' + stamp, titleA2 = 'Workbook photo ' + stamp;
  const ids: string[] = [];
  let openedHomework = false;
  const teacherApi = (body: any) => t.evaluate(async b => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    return (window as any).HomeworkCommon.call(b, token);
  }, { classId, ...body });
  const boyCtxs: any[] = [];
  try {
    // ---- the teacher gives two homeworks ----
    await signInAdult(t, teacherAccount!, SITE);
    await t.goto(SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    const a1 = await teacherApi({ action: 'create', type: 'other', title: titleA1, details: 'Write two lines about the parsha.', studentIds: [b0.id, b2.id, b3.id] });
    await teacherApi({ action: 'publish', assignmentId: a1.id });
    ids.push(a1.id);
    const a2 = await teacherApi({ action: 'create', title: titleA2, details: 'Send a photo of workbook page 12.', studentIds: [b1.id, b2.id],
      items: [{ type: 'other', note: 'Send a photo of page 12' }], autoDone: true, publishNow: true });
    ids.push(a2.id);
    // Every tool starts closed: the teacher opens Homework for this class for an hour (what the 🔒 panel writes).
    await t.evaluate(async ({ cls, until }) => {
      await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until);
    }, { cls: classId, until: Date.now() + 60 * 60 * 1000 });
    openedHomework = true;

    // ---- boy 0 hands in A1 ----
    const s0 = await boyPage(browser, b0, classId); boyCtxs.push(s0.ctx);
    let card = await openCard(s0.page, a1.id);
    await card.locator('textarea').last().fill('My two lines about the parsha.');
    await card.getByRole('button', { name: 'Hand In Homework' }).click();
    await expect(s0.page.locator('[data-assignment-card="' + a1.id + '"]')).toContainText('You handed it in', { timeout: 30000 });
    // ---- boy 3 starts A1 (Save for later) ----
    const s3 = await boyPage(browser, b3, classId); boyCtxs.push(s3.ctx);
    card = await openCard(s3.page, a1.id);
    await card.locator('textarea').last().fill('Half done');
    await card.getByRole('button', { name: 'Save for later' }).click();
    await expect(card).toContainText('Saved ✓', { timeout: 30000 });
    // ---- boy 1 sends a photo on the simple homework A2 (nothing to hand in) ----
    const s1 = await boyPage(browser, b1, classId); boyCtxs.push(s1.ctx);
    card = await openCard(s1.page, a2.id);
    const box = card.locator('[data-files-box="' + a2.id + '"]');
    const jpg = Buffer.from(await s1.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, 800, 600); x.fillStyle = '#1a2744'; x.font = 'bold 48px sans-serif'; x.fillText('Workbook page 12', 60, 120); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64');
    await box.locator('[data-files-input]').setInputFiles({ name: 'page 12.jpg', mimeType: 'image/jpeg', buffer: jpg });
    await expect(box.locator('[data-files-pending]')).toHaveCount(1, { timeout: 30000 });
    await box.locator('[data-files-send]').click();
    await expect(s1.page.locator('[data-files-box="' + a2.id + '"] .conversation-feedback')).toContainText(/sent to your teacher/i, { timeout: 60000 });

    // Other staging specs can run at the same time in the same temporary class (homework-files sends a photo there and
    // deletes its homework when it is done). Wait until only this test's work is waiting, so the class-wide counts are exact.
    await expect.poll(async () => {
      const l = await teacherApi({ action: 'teacherList' });
      return (l.assignments || []).filter((x: any) => x.id !== a1.id && x.id !== a2.id)
        .reduce((n: number, x: any) => n + ((x.counts && x.counts.waiting) || 0), 0);
    }, { timeout: 180000, intervals: [5000] }).toBe(0);

    // ---- the teacher: 2 waiting on the home badge and on the Assignments page ----
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    await expect(t.locator('#reviewCount')).toHaveText('2', { timeout: 30000 });
    await shot(t, '01-teacher-home-2-waiting');
    await t.locator('#openAssignments').click();
    await expect(t.locator('#waitBadge')).toHaveText('2 waiting');
    const strip = t.locator('#waitingStrip .waiting-chip');
    await expect(strip).toHaveCount(2);
    await expect(t.locator('#waitingStrip')).toContainText(b0.name);
    await expect(t.locator('#waitingStrip')).toContainText(b1.name);
    // Name tags grouped by assignment (each assignment once, with its count); the box never scrolls; a tag opens his work.
    await expect(t.locator('#waitingStrip .waiting-group-title')).toHaveCount(2);
    await expect(t.locator('#waitingStrip [data-group="' + a2.id + '"] .waiting-chip')).toHaveText([b1.name]);
    expect(await t.locator('#waitingStrip').evaluate((e: HTMLElement) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    await t.locator('#waitingStrip [data-group="' + a2.id + '"] .waiting-chip').click();
    await expect(t.locator('#boyPanel')).toContainText(b1.name);
    await shot(t, '01b-waiting-name-tags-open-work');
    // Each assignment shows every boy, coloured by status, without opening it.
    const c1 = t.locator('[data-assignment-id="' + a1.id + '"]'), c2 = t.locator('[data-assignment-id="' + a2.id + '"]');
    const tile = (c: any, id: string) => c.locator('.track-tile[data-boy="' + id + '"]');
    await expect(tile(c1, b0.id)).toHaveClass(/k-handed/);
    await expect(tile(c1, b3.id)).toHaveClass(/k-started/);
    await expect(tile(c1, b2.id)).toHaveClass(/k-not/);
    await expect(tile(c2, b1.id)).toHaveClass(/k-handed/);
    await expect(tile(c2, b1.id)).toContainText('📎 1');
    await expect(tile(c2, b2.id)).toHaveClass(/k-not/);
    expect(await fitsOneScreen(t)).toBe(true);
    await shot(t, '02-assignments-waiting-on-top-and-boys-grid');

    // ---- approve boy 0 from the waiting list ----
    await strip.filter({ hasText: b0.name }).click();
    await expect(t.locator('#boyPanel')).toContainText('My two lines about the parsha.');
    await shot(t, '03-checking-handed-in-work');
    await t.getByRole('button', { name: 'Approve work by ' + b0.name }).click();
    await expect(t.locator('#waitBadge')).toHaveText('1 waiting', { timeout: 30000 });
    await expect(tile(c1, b0.id)).toHaveClass(/k-done/);
    // The next waiting boy (boy 1, his photo) opened by himself.
    await expect(t.locator('#boyPanel')).toContainText('He sent his work');
    await expect(t.locator('#boyPanel [data-file-id]')).toHaveCount(1);
    await shot(t, '04-next-waiting-boy-photo-opens');
    await t.getByRole('button', { name: 'Mark done for ' + b1.name }).click();
    await expect(t.locator('#waitBadge')).toBeHidden({ timeout: 30000 });
    await expect(t.locator('#waitingStrip')).toContainText('Nothing is waiting for your check');
    await expect(tile(c2, b1.id)).toHaveClass(/k-done/);

    // ---- Mark done for boy 2, who never handed in online, with a note ----
    await tile(c1, b2.id).click();
    await t.locator('#boyPanel input').fill('Gave it in on paper');
    await shot(t, '05-mark-done-with-note');
    await t.getByRole('button', { name: 'Mark done for ' + b2.name }).click();
    await expect(tile(c1, b2.id)).toHaveClass(/k-done/, { timeout: 30000 });
    await expect(t.locator('#boyPanel')).toContainText('Note: Gave it in on paper');
    expect(await fitsOneScreen(t)).toBe(true);
    await shot(t, '06-marked-done-counts-as-done');
    const row = (await teacherApi({ action: 'teacherList' })).assignments.find((a: any) => a.id === a1.id);
    expect(row.students[b2.id].status).toBe('approved');
    expect(row.students[b2.id].teacherDone.note).toBe('Gave it in on paper');
    expect(row.counts.waiting).toBe(0);

    // ---- it counts as done for the boy too ----
    // A spec running beside this one in the same class closes Homework when it finishes: open it again for this boy.
    await t.evaluate(async ({ cls, until }) => {
      await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until);
    }, { cls: classId, until: Date.now() + 60 * 60 * 1000 });
    const s2 =await boyPage(browser, b2, classId); boyCtxs.push(s2.ctx);
    await s2.page.getByRole('tab', { name: /Finished/ }).click({ timeout: 45000 });
    await expect(s2.page.locator('[data-assignment-card="' + a1.id + '"]')).toBeVisible();
    await expect(s2.page.locator('[data-assignment-card="' + a1.id + '"]')).toContainText('Finished');
    await shot(s2.page, '07-boy-sees-it-finished');

    // ---- Undo puts boy 2 back to Not handed in ----
    await t.locator('#boyPanel').getByRole('button', { name: 'Undo Mark done' }).click();
    await expect(tile(c1, b2.id)).toHaveClass(/k-not/, { timeout: 30000 });

    expect(tw.productionRequests).toEqual([]);
    expect(tw.pageErrors).toEqual([]);
    for (const b of [s0, s1, s2, s3]) { expect(b.watch.productionRequests).toEqual([]); expect(b.watch.pageErrors).toEqual([]); }
  } finally {
    for (const id of ids) await teacherApi({ action: 'deletePermanently', assignmentId: id, confirm: true }).catch(() => undefined);
    if (openedHomework) await t.evaluate(async cls => {
      await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').remove();
    }, classId).catch(() => undefined);
    for (const c of boyCtxs) await c.close().catch(() => undefined);
    await tCtx.close();
  }
});
