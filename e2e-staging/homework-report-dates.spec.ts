import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult, FORBIDDEN_HOSTS } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const RC = require('../class-reports/core.js');

// #347 comment 8129428168 item 3, on the REAL staging homework server, with a fresh fictional class and fresh fictional boys.
// The fictional teacher gives Boy 1 seven assignments over two weeks: last week one done and two missing; this week one Absent,
// one handed in and waiting, one sent back and one missing. The Assignments page (on its own, not inside Class Reports) must:
//   - keep "All assignments" as the default (nothing changes until the teacher picks days),
//   - show This week / Last week / chosen days with the date rule written out (open during / given / due),
//   - count the same on By boy and on the boy's own page (Absent never counted, never missing),
//   - keep the class, the view (By boy), the days and the boy when the teacher opens the boy, one assignment, and comes Back,
//   - let the teacher deliberately show all of the boy's assignments.
// Nothing here changes grades, points, permissions or how statuses are worked out; the test only sets up its own fictional work.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-report-dates.spec.ts" -f students=5
// students=5 is required: fewer gives no fresh boys and the test skips itself (NOT VERIFIED).
const SITE = String(process.env.FTT_HWDATES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWDATES_PREVIEW must be a fun-torah-tools-staging address.');
const HW_SITE = 'https://fun-torah-tools-staging.web.app';
const BOYS_FILE = process.env.FTT_HWDATES_BOYS || '';
const SHOTS = process.env.FTT_HWDATES_SHOTS || path.join('staging-results', 'hwdates-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;

test.skip(!SITE || !teacherAccount || !boys || boys.boys.length < 5, 'NOT VERIFIED: needs FTT_HWDATES_PREVIEW, fresh boys (students=5) and the fictional teacher');
test.setTimeout(300000);

const shot = async (page: Page, name: string) => { await page.waitForTimeout(500); return page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
// The main staging address may hold an older build, so every file on it comes from this run's own preview (latest main + this
// branch, as the staging build made it). The live hosts come from staging-common, so this file names none; watchPage blocks them.
const LIVE_SERVERS = FORBIDDEN_HOSTS.filter(h => /firebaseio|cloudfunctions|firebaseapp|firebasestorage/.test(h));
const namesLiveServer = (text: string) => { const t = text.toLowerCase(); return LIVE_SERVERS.some(h => t.includes(h)); };
async function serveBranch(page: Page) {
  await page.route(u => u.origin === HW_SITE, async r => {
    if (r.request().method() !== 'GET') return r.continue();
    const u = new URL(r.request().url());
    const resp = await r.fetch({ url: SITE + u.pathname + u.search }).catch(() => null);
    if (!resp || !resp.ok()) return r.continue();
    const type = resp.headers()['content-type'] || '';
    // The page may move on while a file is on its way (sign-in goes straight to the next page): then the file is not needed.
    let body: Buffer;
    try { body = await resp.body(); } catch { return r.continue().catch(() => undefined); }
    if (!u.pathname.startsWith('/staging/') && /text|javascript|json/.test(type) && namesLiveServer(body.toString('utf8'))) throw new Error(u.pathname + ' on the branch preview still names a live server; refusing to serve it.');
    return r.fulfill({ status: 200, headers: { 'content-type': type, 'cache-control': 'no-store' }, body }).catch(() => undefined);
  });
}

test('Assignments report: week / chosen days, labelled date rule, same counts on By boy and the boy page, drilldown and Back keep them', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, [boy1, boy2] = boys!.boys;
  // New York weeks, the same helper the page uses: Sunday to Saturday.
  const now = Date.now(), today = RC.dayOf(now), sun = RC.addDays(today, -new Date(today + 'T12:00:00Z').getUTCDay());
  const noon = (d: string) => RC.startMs(d) + 12 * 3600000;
  const lastSun = RC.addDays(sun, -7), lastSat = RC.addDays(sun, -1);
  const thisGiven = Math.min(now - 60000, RC.startMs(sun) + 3600000);      // this week, and already visible to the boys
  const thisDue = noon(RC.addDays(sun, 6));
  // A short run tag keeps names short: the waiting strip cuts long names with an ellipsis, and the overlap check measures the
  // full uncut text (a false overlap with the count beside it). The strip itself is not part of this change.
  const stamp = Date.now().toString(36).slice(-5);
  const T = (n: string) => n + ' · ' + stamp;
  const plan = [
    { key: 'lwDone', title: T('LW done: Ch 1'), assignedAt: noon(RC.addDays(lastSun, 1)), dueAt: noon(RC.addDays(lastSun, 2)) },
    { key: 'lwMiss1', title: T('LW miss: WB 2'), assignedAt: noon(RC.addDays(lastSun, 1)), dueAt: noon(RC.addDays(lastSun, 3)) },
    { key: 'lwMiss2', title: T('LW miss: Mi 3'), assignedAt: noon(RC.addDays(lastSun, 2)), dueAt: noon(RC.addDays(lastSun, 4)) },
    { key: 'twAbsent', title: T('TW absent: Ra 4'), assignedAt: thisGiven, dueAt: thisDue },
    { key: 'twWaiting', title: T('TW wait: WB 5'), assignedAt: thisGiven, dueAt: thisDue },
    { key: 'twReturned', title: T('TW back: Cz 6'), assignedAt: thisGiven, dueAt: thisDue },
    { key: 'twMissing', title: T('TW miss: Sh 7'), assignedAt: thisGiven, dueAt: thisDue }
  ];
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage();
  const tw = await watchPage(t);   // first: Playwright runs the newest route first
  await serveBranch(t);
  const id: Record<string, string> = {};
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId, ...body });
  async function boySubmits(boy: { id: string; name: string; passcode: string }, assignmentId: string) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), s = await ctx.newPage();
    try {
      const sw = await watchPage(s); await serveBranch(s);
      await signInStudent(s, { name: boy.name, passcode: boy.passcode, classId }, HW_SITE);
      await s.goto(HW_SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
      await expect(s.locator('[data-assignment-card="' + assignmentId + '"]')).toBeVisible({ timeout: 45000 });
      await s.evaluate(async b => { const ss = (k: string) => sessionStorage.getItem(k) || localStorage.getItem(k) || '';
        return (window as any).HomeworkCommon.call({ studentId: ss('b3Games_studentId'), studentName: ss('b3Games_studentName'), pin: ss('b3Games_classPin'),
          classId: ss('b3Games_studentClass'), ...b }); }, { action: 'submit', assignmentId, answer: 'Fictional hand-in.' });
      expect(sw.productionRequests).toEqual([]);
    } finally { await ctx.close(); }
  }
  async function openTeacher() {
    for (let tries = 0; tries < 3; tries++) {
      await t.goto(HW_SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
      if (await t.locator('#app').waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false)) break;
    }
    await expect(t.locator('#app')).toBeVisible({ timeout: 15000 });
  }
  const row = t.locator('#list .boy-row[data-boy="' + boy1.id + '"]');
  const detailRows = t.locator('#oneStudent table.report-table tbody tr');
  const sameClass = async () => expect(await t.locator('#cls').inputValue()).toBe(classId);
  try {
    await signInAdult(t, teacherAccount!, HW_SITE);
    await t.getByText('Teacher Home').first().waitFor({ timeout: 30000 }).catch(() => undefined);
    await openTeacher();
    await t.evaluate(async ({ cls, until }) => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until); },
      { cls: classId, until: Date.now() + 60 * 60 * 1000 });
    for (const p of plan) {
      const r: any = await api({ action: 'create', title: p.title, details: 'Fictional test homework.', studentIds: [boy1.id, boy2.id],
        items: [{ type: 'other', note: p.title }], publishNow: true, assignedAt: p.assignedAt, dueAt: p.dueAt });
      id[p.key] = r.id;
    }
    await api({ action: 'markComplete', assignmentId: id.lwDone, studentId: boy1.id, note: 'On paper' });
    await api({ action: 'markExcused', assignmentId: id.twAbsent, studentId: boy1.id, why: 'absent' });
    await boySubmits(boy1, id.twWaiting);
    await boySubmits(boy1, id.twReturned);
    await api({ action: 'return', assignmentId: id.twReturned, studentId: boy1.id, feedback: 'Please redo it.' });

    await openTeacher();
    await t.locator('#openAssignments').click();
    await t.locator('#viewStudents').click();
    await expect(row).toBeVisible({ timeout: 30000 });
    // 1. Default: All assignments, exactly as before. 7 given, Absent not counted -> 6; done = last week's + the waiting one.
    await expect(t.locator('#rangeTime')).toHaveValue('all');
    await expect(t.locator('#reportSummary')).toBeHidden();
    await expect(t.locator('#waitingAllDates')).toHaveCount(0);
    await expect(row.locator('.boy-count')).toHaveText('2 of 6');
    await shot(t, '01-by-boy-all-assignments-default');

    // 2. This week, open on any of its days (the Class Reports rule), written out above the list.
    await t.locator('#rangeTime').selectOption('week');
    await expect(t.locator('#reportSummary')).toContainText('This week');
    await expect(t.locator('#reportSummary')).toContainText('open on any of these days');
    await expect(t.locator('#rangeBasis')).toHaveValue('open');
    // The waiting strip still lists every date, and now says so.
    await expect(t.locator('#waitingAllDates')).toHaveText('· all dates, not only the days chosen');
    await expect(row.locator('.boy-count')).toHaveText('1 of 3');
    await expect(row.locator('.boy-tag.wait')).toBeVisible();
    await expect(row.locator('.boy-tag.back')).toBeVisible();
    await expect(row).not.toContainText('LW miss');
    expect(await fits(t)).toBe(true);
    await shot(t, '02-by-boy-this-week-labelled');

    // 3. Last week: 3 given, 1 done, both missing ones named.
    await t.locator('#rangeTime').selectOption('lastweek');
    await expect(t.locator('#reportSummary')).toContainText('Last week');
    await expect(row.locator('.boy-count')).toHaveText('1 of 3');
    await expect(row.locator('.miss')).toHaveCount(2);
    // Chosen days = the same Sunday to Saturday, counted by the day each was given.
    await t.locator('#rangeTime').selectOption('custom');
    await t.locator('#rangeFrom').fill(lastSun); await t.locator('#rangeFrom').dispatchEvent('change');
    await t.locator('#rangeTo').fill(lastSat); await t.locator('#rangeTo').dispatchEvent('change');
    await t.locator('#rangeBasis').selectOption('given');
    await expect(t.locator('#reportSummary')).toContainText('given on these days');
    await expect(row.locator('.boy-count')).toHaveText('1 of 3');
    expect(await overlapsAtEverySize(t)).toEqual([]);   // the fullest header: both day boxes and the date rule shown
    await t.setViewportSize({ width: 1366, height: 768 });
    await shot(t, '03-by-boy-chosen-days-given');

    // 4. This week again; the boy's own page keeps the days and counts the same (0 done + 1 waiting of 3; Absent apart).
    await t.locator('#rangeTime').selectOption('week');
    await t.locator('#rangeBasis').selectOption('open');
    await expect(row.locator('.boy-count')).toHaveText('1 of 3');
    await row.locator('.boy-name').click();
    await expect(t.locator('#screenStudent')).toBeVisible();
    await expect(t.locator('#detailRange')).toContainText('This week');
    await expect(detailRows).toHaveCount(4);
    await expect(t.locator('#oneStudent')).toContainText('Done: 0 of 3 assignments');
    await expect(t.locator('#oneStudent')).toContainText('1 assignment marked Absent or Excused (not counted)');
    await expect(t.locator('#oneStudent')).toContainText('1 assignment handed in, waiting for your check');
    await expect(t.locator('#oneStudent')).not.toContainText('LW ');
    await sameClass();
    await shot(t, '04-boy-page-same-week-same-counts');

    // 5. "Show all" is deliberate, and can be undone.
    await t.locator('#detailAllToggle').click();
    await expect(detailRows).toHaveCount(7);
    await expect(t.locator('#detailRange')).toContainText('Showing all his assignments');
    await t.locator('#detailAllToggle').click();
    await expect(detailRows).toHaveCount(4);

    // 6. Open one assignment from his page: By boy stays, the days stay, his work opens beside it, and Back returns to him.
    await t.locator('#oneStudent table.report-table').getByRole('button', { name: plan[5].title }).click();
    await expect(t.locator('#screenAssignments')).toBeVisible();
    await expect(t.locator('#viewStudents')).toHaveAttribute('aria-pressed', 'true');
    await expect(t.locator('#rangeTime')).toHaveValue('week');
    await expect(t.locator('#boyPanel')).toContainText(plan[5].title);
    await expect(t.locator('#backToStudent')).toBeVisible();
    await sameClass();
    await shot(t, '05-assignment-beside-same-list-back-to-boy');
    await t.locator('#backToStudent').click();
    await expect(t.locator('#screenStudent')).toBeVisible();
    await expect(detailRows).toHaveCount(4);

    // 7. "← Assignments" returns to the same By boy list and days.
    await t.locator('#screenStudent .backReports').click();
    await expect(t.locator('#viewStudents')).toHaveAttribute('aria-pressed', 'true');
    await expect(t.locator('#rangeTime')).toHaveValue('week');
    await expect(row.locator('.boy-count')).toHaveText('1 of 3');

    // 8. By assignment uses the same days: this week's four only; All brings back all seven.
    await t.locator('#viewAssignments').click();
    const mine = t.locator('#list .asg-card').filter({ hasText: ' · ' + stamp });
    await expect(mine).toHaveCount(4);
    await expect(t.locator('#list')).not.toContainText('LW done');
    await shot(t, '06-by-assignment-this-week');
    await t.locator('#rangeTime').selectOption('all');
    await expect(mine).toHaveCount(7);
    await sameClass();

    expect(tw.productionRequests).toEqual([]);
    expect(tw.pageErrors).toEqual([]);
  } finally {
    for (const k of Object.keys(id)) await api({ action: 'deletePermanently', assignmentId: id[k], confirm: true }).catch(() => undefined);
    await tCtx.close();
  }
});
