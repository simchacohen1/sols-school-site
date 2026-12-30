import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInAdult, FORBIDDEN_HOSTS } from './staging-common';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const RC = require('../class-reports/core.js');

// #1601 review comment 8145802615, on the REAL staging homework server, with TWO temporary fictional classes made for this run:
//   class 1 = the fictional boys test_student_alef and test_student_alef2; class 2 = test_student_alef only.
//   So alef is a boy of both classes (shared), alef2 is only in class 1 (different).
// Checked:
//   - standalone: switching class while a boy's page (with "Show all") or one assignment beside the list is open never keeps
//     the old class's page, selection or "Show all": the shared boy's page shows his work in the new class, the other boy's
//     page goes back to the list; the chosen days stay;
//   - inside Class Reports: changing the outer days or the search (item) while a boy's page is open redraws that page at once
//     with the new scope and drops "Show all".
// Only the fictional teacher's own test homework is made (and deleted); the staging-only token turns the Assignments tool on
// for the two temporary classes. No grades, statuses, permissions or real records are touched.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-report-dates-classes.spec.ts" -f students=2
const SITE = String(process.env.FTT_HWDATES2_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWDATES2_PREVIEW must be a fun-torah-tools-staging address.');
const HW_SITE = 'https://fun-torah-tools-staging.web.app';
const C1 = String(process.env.FTT_HWDATES2_CLASS || ''), C2 = String(process.env.FTT_HWDATES2_CLASS2 || ''), TOKEN = String(process.env.ACCESS_TOKEN || '');
for (const c of [C1, C2]) if (c && (!/^TEST-[A-Z0-9-]+$/.test(c) || ['TEST-ALEF', 'TEST-BEIS'].includes(c))) throw new Error('Use the run\'s own temporary classes.');
const SHOTS = process.env.FTT_HWDATES2_SHOTS || path.join('staging-results', 'hwdates2-shots');
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && /^teacher\.alef@/.test(a.email));
test.skip(!SITE || !C1 || !C2 || !TOKEN || !teacherAccount, 'NOT VERIFIED: needs the FTT_HWDATES2_* variables (two temporary classes), ACCESS_TOKEN and the fictional teacher');
test.setTimeout(300000);

const SHARED = 'test_student_alef', ONLY1 = 'test_student_alef2';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
async function patch(values: Record<string, unknown>) {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('staging seed failed ' + r.status);
}
const shot = async (page: Page, name: string) => { await page.waitForTimeout(500); return page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const LIVE_SERVERS = FORBIDDEN_HOSTS.filter(h => /firebaseio|cloudfunctions|firebaseapp|firebasestorage/.test(h));
const namesLiveServer = (text: string) => { const t = text.toLowerCase(); return LIVE_SERVERS.some(h => t.includes(h)); };
// Every file on the main staging address (also inside the Class Reports frame) comes from this run's preview.
async function serveBranch(page: Page) {
  await page.route(u => u.origin === HW_SITE, async r => {
    if (r.request().method() !== 'GET') return r.continue();
    const u = new URL(r.request().url());
    const resp = await r.fetch({ url: SITE + u.pathname + u.search }).catch(() => null);
    if (!resp || !resp.ok()) return r.continue();
    const type = resp.headers()['content-type'] || '';
    let body: Buffer;
    try { body = await resp.body(); } catch { return r.continue().catch(() => undefined); }
    if (!u.pathname.startsWith('/staging/') && /text|javascript|json/.test(type) && namesLiveServer(body.toString('utf8'))) throw new Error(u.pathname + ' on the branch preview still names a live server; refusing to serve it.');
    return r.fulfill({ status: 200, headers: { 'content-type': type, 'cache-control': 'no-store' }, body }).catch(() => undefined);
  });
}

test('Assignments report: class switch mid-drilldown (shared and other boy) and Class Reports filters with a boy page open', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const now = Date.now(), today = RC.dayOf(now), sun = RC.addDays(today, -new Date(today + 'T12:00:00Z').getUTCDay());
  const noon = (d: string) => RC.startMs(d) + 12 * 3600000, lastSun = RC.addDays(sun, -7);
  const thisGiven = Math.min(now - 60000, RC.startMs(sun) + 3600000), thisDue = noon(RC.addDays(sun, 6));
  const tag = now.toString(36).slice(-5);
  // Class 1: this week (Gimmel) and last week (Daled) for both boys. Class 2: this week (Hei) for the shared boy.
  const plan = [
    { key: 'g', cls: C1, title: 'Gimmel TW · ' + tag, ids: [SHARED, ONLY1], assignedAt: thisGiven, dueAt: thisDue },
    { key: 'd', cls: C1, title: 'Daled LW · ' + tag, ids: [SHARED, ONLY1], assignedAt: noon(RC.addDays(lastSun, 1)), dueAt: noon(RC.addDays(lastSun, 3)) },
    { key: 'h', cls: C2, title: 'Hei TW · ' + tag, ids: [SHARED], assignedAt: thisGiven, dueAt: thisDue }
  ];
  const grants: Record<string, unknown> = {};
  for (const c of [C1, C2]) grants[`b3Games/workspaces/b3-2026/classes/${c}/toolGrants/homework`] = true;
  await patch(grants);

  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await ctx.newPage();
  const tw = await watchPage(t);
  await serveBranch(t);
  const made: { cls: string; id: string }[] = [];
  const id: Record<string, string> = {};
  const api = (cls: string, body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId: cls, ...body });
  async function openTeacher(cls: string) {
    for (let tries = 0; tries < 3; tries++) {
      await t.goto(HW_SITE + '/assignment-center/teacher.html?class=' + cls, { waitUntil: 'domcontentloaded' });
      if (await t.locator('#app').waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false)) break;
    }
    await expect(t.locator('#app')).toBeVisible({ timeout: 15000 });
  }
  const row = (boy: string) => t.locator('#list .boy-row[data-boy="' + boy + '"]');
  const detailRows = t.locator('#oneStudent table.report-table tbody tr');
  const switchClass = async (cls: string) => { await t.locator('#cls').selectOption(cls); await expect(t.locator('#cls')).toHaveValue(cls); };
  try {
    await signInAdult(t, teacherAccount!, HW_SITE);
    await t.getByText('Teacher Home').first().waitFor({ timeout: 30000 }).catch(() => undefined);
    await openTeacher(C1);
    for (const p of plan) {
      const r: any = await api(p.cls, { action: 'create', title: p.title, details: 'Fictional test homework.', studentIds: p.ids,
        items: [{ type: 'other', note: p.title }], publishNow: true, assignedAt: p.assignedAt, dueAt: p.dueAt });
      id[p.key] = r.id; made.push({ cls: p.cls, id: r.id });
    }
    await api(C1, { action: 'markComplete', assignmentId: id.d, studentId: SHARED, note: 'On paper' });

    // ---------- Standalone: class switch mid-drilldown ----------
    await openTeacher(C1);
    await t.locator('#openAssignments').click();
    await t.locator('#viewStudents').click();
    await t.locator('#rangeTime').selectOption('week');
    await expect(row(ONLY1)).toBeVisible({ timeout: 30000 });
    await expect(row(ONLY1).locator('.boy-count')).toHaveText('0 of 1');

    // A. The boy who is only in class 1: his page, Show all, then class 2 -> back to the list, days kept, nothing open.
    await row(ONLY1).locator('.boy-name').click();
    await expect(detailRows).toHaveCount(1);
    await t.locator('#detailAllToggle').click();
    await expect(detailRows).toHaveCount(2);
    await switchClass(C2);
    await expect(t.locator('#screenAssignments')).toBeVisible({ timeout: 30000 });
    await expect(t.locator('#screenStudent')).toBeHidden();
    await expect(row(SHARED)).toBeVisible({ timeout: 30000 });
    await expect(row(ONLY1)).toHaveCount(0);
    await expect(t.locator('#rangeTime')).toHaveValue('week');
    await expect(t.locator('#viewStudents')).toHaveAttribute('aria-pressed', 'true');
    await expect(t.locator('#boyPanel')).toHaveCount(0);
    await expect(t.locator('#list')).not.toContainText('Gimmel');
    await shot(t, '01-other-boy-page-then-class-2-back-to-list');

    // B. The shared boy: his page in class 1 with Show all, then class 2 -> his page again, class 2 work only, Show all reset.
    await switchClass(C1);
    await expect(row(ONLY1)).toBeVisible({ timeout: 30000 });
    await row(SHARED).locator('.boy-name').click();
    await expect(detailRows).toHaveCount(1);
    await expect(t.locator('#oneStudent')).toContainText('Gimmel');
    await t.locator('#detailAllToggle').click();
    await expect(detailRows).toHaveCount(2);
    await switchClass(C2);
    await expect(t.locator('#screenStudent')).toBeVisible();
    await expect(t.locator('#oneStudent')).toContainText('Hei', { timeout: 30000 });
    await expect(t.locator('#oneStudent')).not.toContainText('Gimmel');
    await expect(t.locator('#oneStudent')).not.toContainText('Daled');
    await expect(detailRows).toHaveCount(1);
    const toggle = t.locator('#detailAllToggle');
    if (await toggle.count()) await expect(toggle).toHaveText(/^Show all his assignments/);   // reset, not "Show only these days"
    await shot(t, '02-shared-boy-page-follows-to-class-2');

    // C. One assignment open beside the list (with "Back to <boy>"), then another class: nothing of the old class stays open.
    await t.locator('#screenStudent .backReports').click();
    await switchClass(C1);
    await expect(row(SHARED)).toBeVisible({ timeout: 30000 });
    await row(SHARED).locator('.boy-name').click();
    await t.locator('#oneStudent table.report-table').getByRole('button', { name: plan[0].title }).click();
    await expect(t.locator('#boyPanel')).toContainText(plan[0].title);
    await expect(t.locator('#backToStudent')).toBeVisible();
    await switchClass(C2);
    await expect(row(SHARED)).toBeVisible({ timeout: 30000 });
    await expect(t.locator('#boyPanel')).toHaveCount(0);
    await expect(t.locator('#backToStudent')).toHaveCount(0);
    await expect(t.locator('#rangeTime')).toHaveValue('week');
    await shot(t, '03-assignment-open-then-class-2-nothing-stale');

    // D. (#1601 review 8147251320) Class 1's list is slow, then fails, then Try again works. Only this test's own page is held:
    // its request for class 1's list is answered with a fictional error; nothing reaches or changes the server.
    let mode: 'hold' | 'fail' | 'pass' = 'hold', release: () => void = () => undefined;
    const held = new Promise<void>(r => { release = r; });
    const hwCall = (u: URL) => u.pathname.endsWith('/homeworkPortal') && /fun-torah-tools-staging/.test(u.host);
    await t.route(hwCall, async r => {
      let b: any = {};
      try { b = JSON.parse(r.request().postData() || '{}'); } catch { b = {}; }
      if (b.action !== 'teacherList' || b.classId !== C1 || mode === 'pass') return r.fallback();
      if (mode === 'hold') await held;
      return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Fictional test outage' }) });
    });
    await switchClass(C1);
    // While it loads: nothing of class 2 is shown (list, waiting strip, side panel); the days and By boy stay.
    await expect(t.locator('#classLoadState')).toHaveText('Loading this class…');
    await expect(t.locator('#list .boy-row')).toHaveCount(0);
    await expect(t.locator('#list')).not.toContainText('Hei');
    await expect(t.locator('#waitingStrip')).toHaveText('Waiting for your check: loading this class…');
    await expect(t.locator('#sidePanel')).toHaveText('Loading…');
    await expect(t.locator('#rangeTime')).toHaveValue('week');
    await expect(t.locator('#viewStudents')).toHaveAttribute('aria-pressed', 'true');
    await shot(t, '03a-class-1-slow-loading-nothing-of-class-2');
    mode = 'fail'; release();
    await expect(t.locator('#classLoadState')).toContainText('Could not load this class', { timeout: 30000 });
    await expect(t.locator('#classLoadRetry')).toBeVisible();
    await expect(t.locator('#list .boy-row')).toHaveCount(0);
    await expect(t.locator('#list')).not.toContainText('Hei');
    await shot(t, '03b-class-1-failed-error-and-try-again');
    mode = 'pass';
    await t.locator('#classLoadRetry').click();
    await expect(row(ONLY1)).toBeVisible({ timeout: 30000 });
    await expect(row(ONLY1).locator('.boy-count')).toHaveText('0 of 1');
    await expect(t.locator('#classLoadState')).toHaveCount(0);
    await expect(t.locator('#rangeTime')).toHaveValue('week');
    await shot(t, '03c-try-again-class-1-loaded');
    // The shared boy's page open while the next class fails: error and Try again on his page, then his class 2 page.
    await switchClass(C2);
    await expect(row(SHARED)).toBeVisible({ timeout: 30000 });
    await row(SHARED).locator('.boy-name').click();
    await expect(t.locator('#oneStudent')).toContainText('Hei');
    mode = 'fail';
    await switchClass(C1);
    await expect(t.locator('#oneStudent #classLoadState')).toContainText('Could not load this class', { timeout: 30000 });
    await expect(t.locator('#oneStudent')).not.toContainText('Hei');
    mode = 'pass';
    await t.locator('#oneStudent #classLoadRetry').click();
    await expect(t.locator('#screenStudent')).toBeVisible();
    await expect(t.locator('#oneStudent')).toContainText('Gimmel', { timeout: 30000 });
    await expect(t.locator('#oneStudent')).not.toContainText('Hei');
    await shot(t, '03d-shared-boy-page-failed-then-try-again');
    await t.unroute(hwCall).catch(() => undefined);

    // ---------- Inside Class Reports: outer days and search change while a boy's page is open ----------
    await t.goto(`${HW_SITE}/class-reports/index.html?class=${C1}&tool=homework`, { waitUntil: 'domcontentloaded' });
    const f = t.frameLocator('#view iframe');
    await t.locator('#fTime [data-t=week]').click();
    const fRow = f.locator('#list .boy-row[data-boy="' + SHARED + '"]');
    await expect(fRow).toBeVisible({ timeout: 45000 });
    await fRow.locator('.boy-name').click();
    const fDetail = f.locator('#oneStudent table.report-table tbody tr');
    await expect(fDetail).toHaveCount(1);
    await expect(f.locator('#oneStudent')).toContainText('Gimmel');
    await expect(f.locator('#detailRange')).toContainText('Class Reports days');
    await f.locator('#detailAllToggle').click();
    await expect(fDetail).toHaveCount(2);
    await shot(t, '04-class-reports-this-week-boy-page-show-all');
    // Outer days -> last week: the open page redraws at once, last week's only, Show all dropped.
    await t.locator('#fTime [data-t=lastweek]').click();
    await expect(fDetail).toHaveCount(1);
    await expect(f.locator('#oneStudent')).toContainText('Daled');
    await expect(f.locator('#oneStudent')).not.toContainText('Gimmel');
    await expect(f.locator('#detailAllToggle')).toHaveText(/^Show all his assignments/);
    await shot(t, '05-class-reports-days-changed-boy-page-redrawn');
    // Any time + search for one assignment (the item): the open page shows only that one.
    await t.locator('#fTime [data-t=any]').click();
    await expect(fDetail).toHaveCount(2);
    await t.locator('#fText').fill('gimmel');
    await expect(fDetail).toHaveCount(1);
    await expect(f.locator('#oneStudent')).toContainText('Gimmel');
    await expect(f.locator('#oneStudent')).not.toContainText('Daled');
    await shot(t, '06-class-reports-item-search-boy-page-redrawn');

    expect(tw.productionRequests).toEqual([]);
    expect(tw.pageErrors).toEqual([]);
  } finally {
    if (!/assignment-center\/teacher\.html/.test(t.url())) await openTeacher(C1).catch(() => undefined);
    for (const m of made) await api(m.cls, { action: 'deletePermanently', assignmentId: m.id, confirm: true }).catch(() => undefined);
    await ctx.close();
  }
});
