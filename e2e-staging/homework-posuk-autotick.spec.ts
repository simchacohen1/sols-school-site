import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult, FORBIDDEN_HOSTS } from './staging-common';

// #1574 (27 Dec 2026), on the REAL staging homework server and Posuk Practice. Fictional teacher, fresh fictional boys.
// The teacher gives a Posuk Practice homework (Bereishis 1:5, Reading). Boy 1 goes STRAIGHT to Posuk Practice (no homework link),
// records and sends: his homework must tick and be Done by itself, and the teacher sees it. Boy 2 records but does not send (a
// draft): his homework must stay open and show what is still left. Needs this branch's homeworkPortal on staging.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-posuk-autotick.spec.ts" -f students=5
// (students=5 is required: the runner makes fresh boys only for more than 4; with fewer the test skips as NOT VERIFIED.)
const SITE = String(process.env.FTT_HWPOSUK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWPOSUK_PREVIEW must be a fun-torah-tools-staging address.');
// The homework page and server only work on the main staging address, so the test runs there and serves this branch's pages.
const HW_SITE = 'https://fun-torah-tools-staging.web.app';
const BOYS_FILE = process.env.FTT_HWPOSUK_BOYS || '';
const SHOTS = process.env.FTT_HWPOSUK_SHOTS || path.join('staging-results', 'hwposuk-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;

test.skip(!SITE || !teacherAccount || !boys || boys.boys.length < 2, 'NOT VERIFIED: needs FTT_HWPOSUK_PREVIEW, fresh boys (students=5) and the fictional teacher');
test.setTimeout(420000);
test.use({
  permissions: ['microphone'],
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const shot = async (page: Page, name: string) => { await page.waitForTimeout(500); return page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
// The homework server accepts only the main staging address, but that address may hold an older build (for example
// without assignment-center/homework-workbook.js). So every file on it is served from this run's own preview channel
// (latest main + this branch, as the staging build made it); the page keeps the main staging address. Raw repo files are
// never used: they still name the live servers, which the staging build rewrites. watchPage still blocks any live request.
// The live hosts come from staging-common's FORBIDDEN_HOSTS (the list watchPage blocks), so this file names none itself.
// Only the live data and sign-in servers (database, functions, sign-in, storage) are checked in page text; website addresses
// may appear in links on purpose. Any request to any of FORBIDDEN_HOSTS is still blocked by watchPage.
const LIVE_SERVERS = FORBIDDEN_HOSTS.filter(h => /firebaseio|cloudfunctions|firebaseapp|firebasestorage/.test(h));
const namesLiveServer = (text: string) => { const t = text.toLowerCase(); return LIVE_SERVERS.some(h => t.includes(h)); };
async function serveBranch(page: Page) {
  await page.route(u => u.origin === HW_SITE, async r => {
    if (r.request().method() !== 'GET') return r.continue();
    const u = new URL(r.request().url());
    const resp = await r.fetch({ url: SITE + u.pathname + u.search }).catch(() => null);
    if (!resp || !resp.ok()) return r.continue();
    const type = resp.headers()['content-type'] || '';
    const body = await resp.body();
    // The staging guard files (/staging/*) list the live servers on purpose, to block them; every other page or script must not.
    if (!u.pathname.startsWith('/staging/') && /text|javascript|json/.test(type) && namesLiveServer(body.toString('utf8'))) throw new Error(u.pathname + ' on the branch preview still names a live server; refusing to serve it.');
    return r.fulfill({ status: 200, headers: { 'content-type': type, 'cache-control': 'no-store' }, body });
  });
}
async function boyPage(ctx: BrowserContext, boy: { name: string; passcode: string }, classId: string) {
  const page = await ctx.newPage();
  const watch = await watchPage(page); // first: Playwright runs the newest route first
  await serveBranch(page);
  await signInStudent(page, { name: boy.name, passcode: boy.passcode, classId }, HW_SITE);
  return { page, watch };
}
// Records one whole-pasuk recording on Posuk Practice's normal page (no homework link). send=false leaves it a saved draft.
async function recordPasuk(page: Page, send: boolean) {
  await page.goto(HW_SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=5', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#combinedRecordBtn')).toBeVisible({ timeout: 60000 });
  expect(await page.evaluate(() => location.search)).not.toMatch(/hw=|hwItem=/);
  await page.waitForTimeout(3000);
  if (await page.locator('#combinedDeleteBtn').isVisible()) { page.once('dialog', d => d.accept()); await page.locator('#combinedDeleteBtn').click(); }
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(2600);
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  if (!send) return;
  page.once('dialog', d => d.accept());
  const synced = page.waitForResponse(r => r.request().method() === 'POST' && /"action":"syncTools"/.test(r.request().postData() || ''), { timeout: 60000 });
  const sent = page.waitForResponse(r => /studentrewardsautoaward/i.test(r.url()) && r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
  await page.locator('#combinedSubmitBtn').click();
  expect((await (await sent).json()).ok).toBe(true);
  await expect(page.locator('#combinedMsg')).toContainText(/Sent to your teacher/, { timeout: 30000 });
  // Posuk Practice asks Homework to look, also on its normal page.
  const r = await (await synced).json();
  return r;
}

test('Posuk Practice homework ticks by itself when the boy sends straight from Posuk Practice; a draft does not', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, [sender, drafter] = boys!.boys;
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage();
  const tw = await watchPage(t);
  await serveBranch(t);
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId, ...body });
  const access = (op: string) => t.evaluate(async ({ cls, op }) => { try { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op, rule: 'p:Bereishis_1' }); return true; } catch (_e) { return false; } }, { cls: classId, op });
  let assignmentId = '';
  const contexts: BrowserContext[] = [];
  try {
    await signInAdult(t, teacherAccount!, HW_SITE);
    await t.getByText('Teacher Home').first().waitFor({ timeout: 30000 }).catch(() => undefined);
    // Open Bereishis 1 for sending in this class (Posuk Practice teacher page), then give the homework.
    await t.goto(HW_SITE + '/record_pesukim/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
    expect(await access('open')).toBe(true);
    for (let tries = 0; tries < 3; tries++) {
      await t.goto(HW_SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
      if (await t.locator('#app').waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false)) break;
    }
    const made = await api({ action: 'create', title: 'Posuk Practice: Bereishis 1:5 · ' + Date.now(), details: 'Fictional test homework.',
      studentIds: [sender.id, drafter.id], items: [{ type: 'posuk', details: { sefer: 'Bereishis', perek: 1, from: 5, to: 5, skills: ['reading'] } }],
      autoDone: true, publishNow: true });
    assignmentId = made.id;
    // A fresh class has every tool closed and no practice window: open Homework and Posuk Practice (item posuk-practice-scroll)
    // for an hour, and let the class practise Bereishis 1 (as posuk-boy-recordings.spec.ts does), as a teacher would.
    await t.evaluate(async ({ cls, until }) => {
      const db = (window as any).firebase.database();
      await db.ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil').update({ homework: until, 'posuk-practice-scroll': until });
      await db.ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').set({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 31 });
    }, { cls: classId, until: Date.now() + 60 * 60 * 1000 });

    // Boy 1: straight to Posuk Practice, records and sends. Its own page asks Homework to look; the homework is Done.
    const c1 = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c1);
    const b1 = await boyPage(c1, sender, classId);
    const sync = await recordPasuk(b1.page, true);
    expect(sync && sync.done).toContain(assignmentId);
    await shot(b1.page, '01-boy1-sent-straight-from-posuk-practice');
    await b1.page.goto(HW_SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    const card1 = b1.page.locator('[data-assignment-card="' + assignmentId + '"]');
    // Done homework lives under the Finished tab (To Do · 0, Finished · 1); open it to see the card.
    await expect(b1.page.locator('#tab-finished')).toContainText('Finished · 1', { timeout: 45000 });
    await expect(b1.page.locator('#tab-todo')).toContainText('To Do · 0');
    await b1.page.locator('#tab-finished').click();
    await expect(card1).toBeVisible({ timeout: 15000 });
    await expect(card1).toContainText(/— done/);
    await expect(card1.locator('[data-homework-left]')).toHaveCount(0);
    await shot(b1.page, '02-boy1-homework-ticked-and-done-by-itself');

    // Boy 2: records but does not send (a saved draft). Nothing is ticked; he sees exactly what is left.
    const c2 = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c2);
    const b2 = await boyPage(c2, drafter, classId);
    await recordPasuk(b2.page, false);
    await b2.page.goto(HW_SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    const card2 = b2.page.locator('[data-assignment-card="' + assignmentId + '"]');
    await expect(card2).toBeVisible({ timeout: 45000 });
    await expect(card2.locator('[data-homework-left]')).toHaveText('Still to do: Reading 0/1');
    await expect(card2).not.toContainText(/— done/);
    await shot(b2.page, '03-boy2-draft-not-sent-shows-still-to-do');

    // The teacher sees boy 1 Done (ticked by the site) and boy 2 not started.
    const list = await api({ action: 'teacherList' });
    const row = list.assignments.find((a: any) => a.id === assignmentId);
    expect(row.students[sender.id].status).toBe('approved');
    expect(row.students[drafter.id].status).not.toBe('approved');
    expect(Object.keys(row.students[drafter.id].itemsDone || {})).toEqual([]);
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 30000 });
    await shot(t, '04-teacher-assignments-after');

    for (const w of [tw, b1.watch, b2.watch]) { expect(w.productionRequests).toEqual([]); expect(w.pageErrors).toEqual([]); }
  } finally {
    if (assignmentId) await api({ action: 'deletePermanently', assignmentId, confirm: true }).catch(() => undefined);
    await t.goto(HW_SITE + '/record_pesukim/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await t.locator('#gradeTabBtn').waitFor({ timeout: 60000 }).then(() => access('close')).catch(() => undefined);
    for (const c of contexts) await c.close().catch(() => undefined);
    await tCtx.close();
  }
});
