import { test, expect, type Page, type FrameLocator } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Class Reports: the tools on the left, one filter bar on top, and each tool's own by-boy page on the right.
// Needs fresh fictional boys (students=6): their work is written to the staging database here and removed after.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-reports.spec.ts" -f students=6
const SITE = String(process.env.FTT_CR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CR_PREVIEW must be a fun-torah-tools-staging address.');
const HW_SITE = 'https://fun-torah-tools-staging.web.app';   // the homework server only answers the main staging address
const CLASS = String(process.env.FTT_CR_CLASS || ''), BOYS_FILE = String(process.env.FTT_CR_BOYS || ''), TOKEN = String(process.env.ACCESS_TOKEN || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_CR_SHOTS || path.join('staging-results', 'class-reports');
fs.mkdirSync(SHOTS, { recursive: true });
const boys: { id: string; name: string }[] = BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
const teacher = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && /^teacher\.alef@/.test(a.email));
test.skip(!SITE || !CLASS || !TOKEN || boys.length < 6 || !teacher, 'NOT VERIFIED: needs students=6, the FTT_CR_* variables, ACCESS_TOKEN and the fictional credentials');
test.setTimeout(10 * 60 * 1000);

const NAMES = ['Fictional Avi', 'Fictional Ben', 'Fictional Chaim', 'Fictional Dov', 'Fictional Eli', 'Fictional Fishel'];
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026/classes/' + CLASS;
const Q = 'b3Quiz/classes/' + CLASS, RC = 'b3_' + CLASS, rid = (i: number) => 'zzcr_' + CLASS.replace(/[^A-Za-z0-9]/g, '').slice(-24) + '_' + i;
const DAY = 86400000, now = Date.now(), dayOf = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ms));
const today = dayOf(now), weekday = new Date(today + 'T12:00:00Z').getUTCDay(), old = now - (weekday + 3) * DAY;   // "old" is always in last week
async function patch(values: Record<string, unknown>) {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('seed failed ' + r.status);
}

test.beforeAll(async () => {
  const v: Record<string, unknown> = {};
  for (const g of ['posuk-practice-scroll', 'homework', 'rashi-letters', 'shorashim', 'chazara', 'weekly-quiz', 'daily-points', 'student-rewards', 'daily-checklist', 'chayus-meter', 'gematria', 'yiddish', 'halacha']) v[`${WS}/toolGrants/${g}`] = true;
  v[`${WS}/posukPracticeLimit`] = { startSefer: 'Bereishis', startPerek: 44, startPosuk: 1, endSefer: 'Bereishis', endPerek: 44, endPosuk: 34 };
  v[`studentRewards/classes/${RC}`] = { id: RC, name: 'Fictional class', active: true, b3ClassId: CLASS };
  const qs = [{ q: 'Who?', choices: ['Avrohom', 'Lot'], correctIndex: 0 }, { q: 'How many?', choices: ['One', 'Two'], correctIndex: 1 }];
  const quiz = (title: string, when: number) => ({ classId: CLASS, deliveryType: 'anytime', started: true, createdAt: when, startedAt: when, quizSnapshot: { title, questions: qs.map(q => ({ ...q, q: title + ': ' + q.q })) } });
  const answers = (when: number) => ({ 0: { choiceIndex: 0, correct: true, submittedAt: when }, 1: { choiceIndex: 1, correct: true, submittedAt: when } });
  v[`${Q}/launches/crNew`] = quiz('Fictional New Quiz', now - 60000); v[`${Q}/launches/crOld`] = quiz('Fictional Old Quiz', old);
  boys.slice(0, 6).forEach((b, i) => {
    v[`${WS}/members/${b.id}/name`] = NAMES[i];
    v[`b3Games/students/${b.id}/profile/name`] = NAMES[i];
    // Posuk Practice: pesukim 18-21 last week by everyone but Fishel; 22-23 this week by Avi, Ben, Chaim, Dov.
    for (let p = 18; p <= 23; p++) {
      if (i === 5 || (p > 21 && i > 3)) continue;
      const key = `Vayigash_44_${p}`, id = `zzcr_${p}`, at = (p > 21 ? now - 60000 : old) - p * 1000;
      v[`posukPractice/submissions/${b.id}/${id}`] = { id, studentId: b.id, classId: CLASS, selectionKey: key, posukKeys: [key], sefer: 'Bereishis', perek: 44, startPosuk: p, endPosuk: p, submittedAt: at, timestamp: at, status: 'scored', score: 9 };
    }
    // Daily points and attendance: today and one day last week. Eli was absent last week; Fishel has no points today.
    v[`studentRewards/students/${rid(i)}`] = { id: rid(i), b3StudentId: b.id, name: NAMES[i], active: true, classId: RC, rewardBalance: 0 };
    v[`studentRewards/enrollments/${RC}/${rid(i)}`] = true;
    if (i < 5) { v[`studentRewards/dailyAwards/${rid(i)}/${RC}/${today}`] = { points: i + 3, savedAt: now }; v[`studentRewards/dailyAttendance/${rid(i)}/${RC}/${today}`] = { status: 'present', savedAt: now }; }
    v[`studentRewards/dailyAwards/${rid(i)}/${RC}/${dayOf(old)}`] = { points: i === 4 ? 0 : 6, savedAt: old };
    v[`studentRewards/dailyAttendance/${rid(i)}/${RC}/${dayOf(old)}`] = { status: i === 4 ? 'absent' : 'present', savedAt: old };
    if (i < 3) v[`rashiLetters/progress/${b.id}`] = { currentUnitIndex: i, lastActive: i ? old : now, units: { zayin_letter: { attempts: 10, correct: 9 } } };
    if (i < 3) v[`shorashimPath/b3-2026/${CLASS}/students/${b.id}`] = { profile: { level: 1 + i, lastActive: now, totalActiveSeconds: 900 }, daily: { [i === 2 ? dayOf(old) : today]: { planned: 20, done: 20, right: 15, seconds: 600, points: 10 } } };
    if (i < 4) { v[`${Q}/responses/crNew/${b.id}`] = answers(now); v[`${Q}/completions/crNew/${b.id}`] = { completedAt: now, correct: 2, total: 2 }; }
    v[`${Q}/responses/crOld/${b.id}`] = answers(old); v[`${Q}/completions/crOld/${b.id}`] = { completedAt: old, correct: 2, total: 2 };
    if (i < 2) v[`${WS}/resources/gematria/progress/${b.id}`] = { name: NAMES[i], stars: 5, learn: { attempts: 10, correct: 8 } };
  });
  await patch(v);
});
test.afterAll(async () => {
  if (!TOKEN || !boys.length) return;
  const v: Record<string, null> = { [Q]: null, [`studentRewards/classes/${RC}`]: null, [`studentRewards/enrollments/${RC}`]: null, [`shorashimPath/b3-2026/${CLASS}`]: null };
  boys.forEach((b, i) => { for (const k of [`posukPractice/submissions/${b.id}`, `rashiLetters/progress/${b.id}`, `studentRewards/students/${rid(i)}`, `studentRewards/dailyAwards/${rid(i)}`, `studentRewards/dailyAttendance/${rid(i)}`]) v[k] = null; });
  await patch(v);
});

// Preview addresses are not on every staging server's list: pass the calls on to the same real server from the main staging address.
async function relay(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try { const res = await route.fetch({ headers: { ...req.headers(), origin: HW_SITE } }); await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } }); }
    catch { await route.abort().catch(() => undefined); }
  });
}
let n = 0;
const shot = async (page: Page, name: string) => { await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, String(++n).padStart(2, '0') + '-' + name + '.png') }); };
const frame = (page: Page): FrameLocator => page.frameLocator('#view iframe');
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
const tool = async (page: Page, id: string) => { if (!(await page.locator(`[data-tool=${id}]`).isVisible())) await page.locator('#moreBtn').click(); await page.locator(`[data-tool=${id}]`).click(); await expect(page.locator(`[data-tool=${id}]`)).toHaveAttribute('aria-current', 'true'); };
const time = (page: Page, id: string) => page.locator(`#fTime [data-t=${id}]`).click();
const LOAD = { timeout: 60000 };

test('one filter bar for every tool, each showing its own by-boy view', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage(), problems: string[] = [];
  page.on('pageerror', e => problems.push(String(e).slice(0, 300)));
  await relay(page);
  await signInAdult(page, teacher!, SITE);

  // Teacher Home has the link
  await page.goto(`${SITE}/teacher-home.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const ask = page.getByRole('button', { name: 'Open this class' }), link = page.locator('a[href*="class-reports/"]').first();
  if (await ask.waitFor({ timeout: 15000 }).then(() => true, () => false)) { await page.getByLabel('Choose a class').selectOption(CLASS); await ask.click(); await expect(ask).toBeHidden(); }
  await expect(link).toBeVisible(LOAD);
  await link.scrollIntoViewIfNeeded();
  await shot(page, 'teacher-home-link');

  await page.goto(`${SITE}/class-reports/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const f = frame(page);
  await expect(page.locator('#tools [data-tool=posuk]')).toBeVisible(LOAD);
  await expect(page.locator('#fClass')).toHaveValue(CLASS);

  // Back and Home have their own row until the class bar has loaded, so wait for the final height.
  await expect.poll(() => page.locator('.bar').evaluate(e => e.getBoundingClientRect().top), { message: 'the site bar on top keeps its normal height', timeout: 20000 }).toBeLessThan(140);
  // Posuk Practice: this week = only the pesukim recorded this week
  await expect(f.locator('.wdi-t tbody tr')).toHaveCount(6, LOAD);
  await expect(f.locator('.tab-bar')).toBeHidden();
  await expect(f.locator('[data-play="Vayigash_44_22"]').first()).toBeVisible();
  await expect(f.locator('[data-play="Vayigash_44_19"]')).toHaveCount(0);
  expect(await fits(page), 'no page scrolling').toBe(true);
  await shot(page, 'posuk-this-week');
  await time(page, 'lastweek');
  await expect(f.locator('[data-play="Vayigash_44_19"]').first()).toBeVisible();
  await expect(f.locator('[data-play="Vayigash_44_22"]')).toHaveCount(0);
  await page.locator('#fStatus [data-s=problems]').click();
  await expect(f.locator('.wdi-t tbody tr')).toHaveCount(1);
  await expect(f.locator('.wdi-t tbody')).toContainText('Fictional Fishel');
  await shot(page, 'posuk-last-week-only-problems');

  // The same filters in the next tools
  await tool(page, 'points');
  await expect(page.locator('#fTime [data-t=lastweek]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#fStatus [data-s=problems]')).toHaveAttribute('aria-pressed', 'true');
  await expect(f.locator('[data-report-grid=points] tbody tr')).toHaveCount(1, LOAD);
  await expect(f.locator('[data-report-grid=points] tbody')).toContainText('Fictional Eli');
  await shot(page, 'daily-points-same-filters-kept');
  await tool(page, 'attendance');
  await expect(f.locator('[data-report-grid=attendance] tbody')).toContainText('Absent', LOAD);
  await expect(f.locator('[data-report-grid=attendance] tbody tr')).toHaveCount(1);
  await page.locator('#fStatus [data-s=all]').click();
  await expect(f.locator('[data-report-grid=attendance] tbody tr')).toHaveCount(6);
  await shot(page, 'attendance-everything');

  // Quiz Center: only quizzes of the chosen time; "only problems" = a boy who did not take one
  await tool(page, 'quiz');
  await expect(f.locator('#resultsTable')).toContainText('Fictional Old Quiz', LOAD);
  await expect(f.locator('#resultsTable')).not.toContainText('Fictional New Quiz');
  await time(page, 'week');
  await expect(f.locator('#resultsTable')).toContainText('Fictional New Quiz');
  await expect(f.locator('#resultsTable')).not.toContainText('Fictional Old Quiz');
  await shot(page, 'quiz-center-this-week');

  // Several boys, kept across tools and after a refresh
  await page.locator('#boyBtn').click();
  await page.locator('#boyList label', { hasText: 'Fictional Avi' }).click();
  await page.locator('#boyList label', { hasText: 'Fictional Eli' }).click();
  await shot(page, 'choosing-boys');
  await page.locator('#boyDone').click();
  await expect(page.locator('#boyBtn')).toContainText('2 boys');
  await expect(f.locator('#resultsTable')).not.toContainText('Fictional Ben');
  await tool(page, 'rashi');
  await expect(f.locator('body')).toContainText('Fictional Avi', { ...LOAD, useInnerText: true });
  await expect(f.locator('body')).toContainText('Fictional Eli', { useInnerText: true });
  await expect(f.locator('body')).not.toContainText('Fictional Ben', { useInnerText: true });
  await shot(page, 'rashi-two-boys');
  await tool(page, 'shorashim');
  await expect(f.locator('body')).toContainText('Fictional Avi', { ...LOAD, useInnerText: true });
  await expect(f.locator('body')).not.toContainText('Fictional Ben', { useInnerText: true });
  await shot(page, 'shorashim-two-boys');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boyBtn')).toContainText('2 boys', LOAD);
  await expect(page.locator('[data-tool=shorashim]')).toHaveAttribute('aria-current', 'true');

  // Search: a boy, then a pasuk; Clear filters
  await page.locator('#fClear').click();
  await expect(page.locator('#boyBtn')).toContainText('All boys');
  await page.locator('#fText').fill('chaim');
  await expect(f.locator('body')).toContainText('Fictional Chaim', { ...LOAD, useInnerText: true });
  await expect(f.locator('body')).not.toContainText('Fictional Avi', { useInnerText: true });
  await tool(page, 'posuk');
  await page.locator('#fText').fill('44:20');
  await expect(f.locator('[data-play="Vayigash_44_20"]').first()).toBeVisible(LOAD);
  await expect(f.locator('[data-play="Vayigash_44_21"]')).toHaveCount(0);
  await shot(page, 'posuk-search-one-pasuk');
  await page.locator('#fClear').click();
  await time(page, 'perek');
  await expect(f.locator('[data-play="Vayigash_44_18"]').first()).toBeVisible();
  await shot(page, 'posuk-this-perek');

  // Chumash Chidon and Chazara open on their by-boy view; Chazara says why other dates are not offered
  await tool(page, 'chidon');
  await expect(f.locator('#reportViewMode')).toHaveValue('byStudent', LOAD);
  await expect(f.locator('#reportStudentFilter')).toBeHidden();
  await expect(f.locator('.report-student-detail')).toHaveCount(6);
  await shot(page, 'chumash-chidon');
  await tool(page, 'chazara');
  await expect(f.locator('body')).toContainText('Fictional Avi', { ...LOAD, useInnerText: true });
  await expect(page.locator('#fTime [data-t=lastweek]')).toBeDisabled();
  await shot(page, 'chazara');

  // The smaller tools
  for (const [id, sel] of [['checklist', '#grid'], ['chayus', '#rows'], ['mishnayos', 'tr.roster-row'], ['gematria', '#rows'], ['yiddish', '#roster'], ['wordbank', '#roster'], ['halacha', '#grid']] as const) {
    await tool(page, id);
    await expect(f.locator(sel).first(), id).toBeAttached(LOAD);
    if (id === 'yiddish') {   // staging has no Yiddish server for teachers: the page's own table is drawn from a made-up answer
      await expect(f.locator('#notice, body').first()).toContainText('not enabled on staging', LOAD);
      const inner = await (await page.locator('#view iframe').elementHandle())!.contentFrame();
      await inner!.evaluate(list => { (window as any).eval(`roster=${JSON.stringify(Object.fromEntries(list.map(b => [b.id, { name: b.name, classId: 'et' }])))};students={${JSON.stringify(list[0].id)}:{lastActive:Date.now()}};document.getElementById('dashboard').hidden=false;table()`); }, boys.slice(0, 6).map((b, i) => ({ id: b.id, name: NAMES[i] })));
      await page.locator('#fStatus [data-s=problems]').click();
      await expect(f.locator('#roster .student-name:visible')).toHaveCount(5);
      await page.locator('#fStatus [data-s=all]').click();
      await expect(f.locator('#roster .student-name:visible')).toHaveCount(6);
    }
    if (id === 'wordbank') {
      await expect(f.locator('#classSelect option', { hasText: 'Temp Test' }).first(), 'a teacher can open Word Bank on his own class').toBeAttached(LOAD);
      await expect(f.locator('#status')).not.toHaveText(/Checking|Loading/, LOAD);
      if (!/^Loaded/.test((await f.locator('#status').textContent()) || '')) {   // no Word Bank server on staging: its own list is drawn from a made-up answer
        test.info().annotations.push({ type: 'NOT VERIFIED', description: 'Word Bank with its real server: ' + await f.locator('#status').textContent() });
        const inner = await (await page.locator('#view iframe').elementHandle())!.contentFrame();
        await inner!.evaluate(list => { (window as any).FTTWordBank.teacherRequest = async () => ({ students: list }); return (window as any).eval('showRoster()'); },
          boys.slice(0, 6).map((b, i) => ({ id: b.id, name: NAMES[i], collected: i ? 0 : 4, practiced: 0, mastered: 0 })));
      }
    }
    if (id === 'checklist' || id === 'chayus') await expect(f.locator('#day'), id + ': only one place to choose the day').toBeHidden();
    if (id !== 'halacha') await expect(f.locator('body'), id).toContainText('Fictional Avi', { ...LOAD, useInnerText: true });
    expect(await fits(page), id + ': no page scrolling').toBe(true);
    const over = await page.evaluate(() => { const v = document.querySelector('#view')!.getBoundingClientRect(); return [...document.querySelectorAll('button,a')].filter(e => /Report a bug/.test(e.textContent || '')).some(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > v.left && b.bottom > v.top; }); });
    expect(over, id + ': "Report a bug" never covers the report').toBe(false);
    await shot(page, 'more-' + id);
  }
  await tool(page, 'gematria');
  await page.locator('#fStatus [data-s=problems]').click();
  await expect(f.locator('#rows tr:visible')).toHaveCount(4, LOAD);

  // Nothing overlaps at any window size
  expect(await overlapsAtEverySize(page)).toEqual([]);
  expect(problems, 'no page errors').toEqual([]);
});

test('Assignments: By boy, with the shared filters', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await watchPage(page);
  // The homework server only answers the main staging address, so this branch's files are shown there.
  for (const p of ['/class-reports/index.html', '/class-reports/core.js', '/shared/report-view.js'])
    await page.route(u => u.origin === HW_SITE && u.pathname === p, async r => { const res = await fetch(SITE + p); await r.fulfill({ status: 200, contentType: res.headers.get('content-type') || 'text/html', body: await res.text() }); });
  const branchPage = fs.readFileSync(path.join(__dirname, '..', 'assignment-center', 'teacher.html'), 'utf8');
  await page.route(u => u.origin === HW_SITE && u.pathname === '/assignment-center/teacher.html', async r => {
    const live = await (await r.fetch()).text(), head = live.indexOf('<head>') + 6, added = live.slice(head, live.indexOf('<script src="../teacher-page-guard.js'));
    if (!/staging\/firebase-config\.generated\.js/.test(added)) throw new Error('Staging homework page has no staging config scripts.');
    const i = branchPage.indexOf('<head>') + 6;
    await r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: branchPage.slice(0, i) + added + branchPage.slice(i) });
  });
  await signInAdult(page, teacher!, HW_SITE);
  await page.getByText('Teacher Home').first().waitFor({ timeout: 30000 }).catch(() => undefined);
  await page.goto(`${HW_SITE}/assignment-center/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#app')).toBeVisible(LOAD);
  const api = (body: any) => page.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId: CLASS, ...body });
  const ids: string[] = [];
  try {
    for (const [title, due] of [['Fictional Workbook page 4', now - DAY], ['Fictional Pasuk sheet', now + 5 * DAY]] as const) {
      const r: any = await api({ action: 'create', title, details: 'Fictional test homework.', studentIds: boys.slice(0, 6).map(b => b.id), items: [{ type: 'other', note: title }], publishNow: true, assignedAt: now - 2 * DAY, dueAt: due });
      ids.push(r.id);
    }
    for (const b of boys.slice(0, 4)) await api({ action: 'markComplete', assignmentId: ids[0], studentId: b.id, note: 'On paper' });
    await page.goto(`${HW_SITE}/class-reports/index.html?class=${CLASS}&tool=homework`, { waitUntil: 'domcontentloaded' });
    const f = frame(page);
    await time(page, 'any');
    await expect(f.locator('#list .boy-row')).toHaveCount(6, LOAD);
    await shot(page, 'assignments-by-boy');
    await page.locator('#fText').fill('workbook');
    await page.locator('#fStatus [data-s=problems]').click();
    await expect(f.locator('#list .boy-row')).toHaveCount(2);
    await shot(page, 'assignments-search-workbook-only-problems');
  } finally { for (const id of ids) await api({ action: 'deletePermanently', assignmentId: id, confirm: true }).catch(() => undefined); }
});
