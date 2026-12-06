import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Usage log (PR for the School usage report): who / when / which class for Class Pointer lessons, Class Activities opens and games.
// Staging preview channel only, fictional accounts, the session's OWN temporary class (node scripts/staging-test-class.mjs create
// --name usage-log --student test_student_alef --teacher <teacher.alef uid>).
//   FTT_USAGE_PREVIEW = preview address, FTT_USAGE_CLASS = TEST-USAGE-LOG, FTT_USAGE_STUDENT_ID = id of the student in that class,
//   FTT_USAGE_TOKEN = admin read token (gcloud ADC), only used to READ the log back, FTT_STAGING_CREDENTIALS_FILE.
const SITE = String(process.env.FTT_USAGE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_USAGE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_USAGE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const STUDENT_ID = String(process.env.FTT_USAGE_STUDENT_ID || '');
const TOKEN = String(process.env.FTT_USAGE_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const SHOTS = process.env.FTT_USAGE_SHOTS || path.join('staging-results', 'usage-log-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const studentAccount = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const principalAccount = credentials?.adultAccounts.find(a => a.role === 'principal');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

type Ev = { tool: string; by: string; at: number; game?: string; s?: string };
async function log(): Promise<Ev[]> {
  const r = await fetch(`${DB}/b3UsageLog/b3-2026/${CLASS}.json?access_token=${encodeURIComponent(TOKEN)}`);
  return Object.values((await r.json()) || {}) as Ev[];
}
const waitFor = async (pred: (e: Ev[]) => boolean, ms = 25000) => {
  const end = Date.now() + ms; let last: Ev[] = [];
  while (Date.now() < end) { last = await log(); if (pred(last)) return last; await new Promise(r => setTimeout(r, 1000)); }
  return last;
};

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInStudentToClass(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const restRead = (page: Page, p: string) => page.evaluate(async ({ db, p }) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(`${db}/${p}.json?auth=${encodeURIComponent(token)}`);
  return r.status;
}, { db: DB, p });

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!SITE || !CLASS || !STUDENT_ID || !TOKEN || !studentAccount || !teacherAccount || !principalAccount, 'NOT VERIFIED: set FTT_USAGE_PREVIEW, FTT_USAGE_CLASS, FTT_USAGE_STUDENT_ID, FTT_USAGE_TOKEN and the staging credentials');
// Start from an empty log for this temporary class (admin token, own TEST- class only).
test.beforeAll(async () => { await fetch(`${DB}/b3UsageLog/b3-2026/${CLASS}.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'DELETE' }); });
test.afterAll(async () => { for (const c of contexts) await c.close(); });

let student: Page;

test('a student opening a game and Class Activities adds one record each: who, when, class, nothing else', async ({ browser }) => {
  const before = (await log()).length;
  student = await newPage(browser);
  await signInStudentToClass(student);
  await student.goto(SITE + '/gematria/index.html', { waitUntil: 'domcontentloaded' });
  await expect(student.locator('body')).toBeVisible();
  await student.waitForTimeout(4500);
  await shot(student, 'student-game-open-looks-normal');
  await student.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' });
  await student.waitForTimeout(4500);
  await shot(student, 'student-class-activities-open-looks-normal');
  const events = await waitFor(e => e.some(x => x.tool === 'game') && e.some(x => x.tool === 'class-activities'));
  const game = events.find(x => x.tool === 'game')!, act = events.find(x => x.tool === 'class-activities')!;
  expect(game.by).toBe(STUDENT_ID); expect(game.game).toBe('gematria');
  expect(act.by).toBe(STUDENT_ID);
  for (const e of [game, act]) {
    expect(Math.abs(e.at - Date.now())).toBeLessThan(10 * 60 * 1000);
    expect(Object.keys(e).sort().filter(k => !['tool', 'by', 'at', 'game', 's'].includes(k))).toEqual([]);
  }
  expect(events.length - before).toBe(2);
});

test('opening the same game again within 5 minutes does not add a second record', async () => {
  const before = (await log()).filter(e => e.tool === 'game').length;
  await student.goto(SITE + '/gematria/index.html', { waitUntil: 'domcontentloaded' });
  await student.waitForTimeout(5000);
  expect((await log()).filter(e => e.tool === 'game').length).toBe(before);
});

test('a student who is not on a game page (a non-game tool) records nothing', async () => {
  const before = (await log()).length;
  await student.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await student.waitForTimeout(5000);
  expect((await log()).length).toBe(before);
});

test('a refused write changes nothing on screen: the page opens and shows no error', async ({ browser }) => {
  const page = await newPage(browser);
  // Fail every usage-log write at the network, as if the rules refused it or the school network dropped it.
  await page.route('**/b3UsageLog/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Permission denied"}' }));
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
  await signInStudentToClass(page);
  const before = (await log()).length;
  await page.goto(SITE + '/game-show/player.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  await expect(page.getByText(/permission|denied|error/i)).toHaveCount(0);
  await shot(page, 'blocked-write-page-looks-normal-no-error');
  expect(errors.filter(e => /usage|UsageLog|permission/i.test(e))).toEqual([]);
  expect((await log()).length).toBe(before);
});

test('a teacher starting a Class Pointer lesson and opening Class Activities adds records for that teacher and class', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  const uid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  // The lesson has really started once its session row exists (the page says "Opening your classroom automatically..." until then).
  const sessions = async () => Object.keys((await (await fetch(`${DB}/b3Games/workspaces/b3-2026/classes/${CLASS}/classPointerSessions.json?access_token=${encodeURIComponent(TOKEN)}`)).json()) || {}).length;
  await expect.poll(sessions, { timeout: 90000, intervals: [1000] }).toBeGreaterThan(0);
  await teacher.waitForTimeout(1500);
  await shot(teacher, 'teacher-lesson-started');
  await teacher.goto(SITE + '/class-activities/teacher.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 60000 });
  await shot(teacher, 'teacher-class-activities-open');
  const events = await waitFor(e => e.some(x => x.tool === 'class-pointer') && e.some(x => x.tool === 'class-activities' && x.by === uid), 30000);
  expect(events.find(x => x.tool === 'class-pointer')?.by).toBe(uid);
  expect(events.some(x => x.tool === 'class-activities' && x.by === uid)).toBe(true);
  // Remove the lesson this test opened.
  await teacher.evaluate(async cls => { await (window as any).firebase.database().ref(`b3Games/workspaces/b3-2026/classes/${cls}/classPointerSessions`).remove(); }, CLASS).catch(() => undefined);
});

test('who may read the log: a principal yes, a student no; and nobody can change or delete a record', async ({ browser }) => {
  const principal = await newPage(browser);
  await signInAdult(principal, principalAccount!, SITE);
  expect(await restRead(principal, 'b3UsageLog/b3-2026')).toBe(200);
  expect(await restRead(student, `b3UsageLog/b3-2026/${CLASS}`)).toBe(401);
  // The student cannot rewrite or delete a record of his own, either.
  const key = Object.keys(await (await fetch(`${DB}/b3UsageLog/b3-2026/${CLASS}.json?access_token=${encodeURIComponent(TOKEN)}`)).json())[0];
  const statuses = await student.evaluate(async ({ db, cls, key }) => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    const u = `${db}/b3UsageLog/b3-2026/${cls}/${key}.json?auth=${encodeURIComponent(token)}`;
    const put = await fetch(u, { method: 'PUT', body: JSON.stringify({ tool: 'game', by: 'x', game: 'x', at: { '.sv': 'timestamp' } }) });
    const del = await fetch(u, { method: 'DELETE' });
    return [put.status, del.status];
  }, { db: DB, cls: CLASS, key });
  expect(statuses).toEqual([401, 401]);
  await shot(principal, 'principal-can-read-log-page-loaded');
});

// No new "permission denied" anywhere a student or teacher already worked: the console must stay free of database permission errors.
test('students and teachers still do everything they did before: no permission denied in the console', async ({ browser }) => {
  const denied: string[] = [];
  const watch = (page: Page, who: string) => {
    page.on('console', m => { if (/permission_denied|permission denied/i.test(m.text())) denied.push(`${who}: ${m.text().slice(0, 200)}`); });
    page.on('pageerror', e => { if (/permission_denied|permission denied/i.test(String(e))) denied.push(`${who}: ${String(e).slice(0, 200)}`); });
  };
  const stu = await newPage(browser); watch(stu, 'student');
  await signInStudentToClass(stu);
  for (const p of ['/gematria/index.html', '/yiddish/index.html', '/weekly-quiz/index.html', '/daily-checklist/index.html', '/class-activities/index.html', '/multiplayer/index.html', '/class-pointer-prototype/student-view.html']) {
    await stu.goto(SITE + p, { waitUntil: 'domcontentloaded' });
    await stu.waitForTimeout(3500);
  }
  await shot(stu, 'student-after-seven-pages-no-denied');
  const tea = await newPage(browser); watch(tea, 'teacher');
  await signInAdult(tea, teacherAccount!, SITE);
  for (const p of [`/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, '/class-activities/teacher.html', '/school-usage-report/index.html']) {
    await tea.goto(SITE + p, { waitUntil: 'domcontentloaded' });
    await tea.waitForTimeout(6000);
  }
  await shot(tea, 'teacher-after-three-pages-no-denied');
  await tea.evaluate(async cls => { await (window as any).firebase.database().ref(`b3Games/workspaces/b3-2026/classes/${cls}/classPointerSessions`).remove(); }, CLASS).catch(() => undefined);
  // Weekly Quiz reads the student's HOME class (TEST-ALEF) while this run is signed in to the temporary class: a fixture mismatch that
  // predates the usage log and has nothing to do with it. Anything else, above all b3UsageLog, fails the test.
  expect(denied.filter(d => !/b3Quiz\/classes\/TEST-ALEF\//.test(d))).toEqual([]);
});
