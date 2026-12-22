import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Assignments "By boy" (21 Dec 2026), on the REAL staging homework server. The fictional teacher gives five fresh fictional boys three
// assignments (one already past due) and puts each boy in a different state. "By boy" must show one row per boy, worst first, with
// a red / yellow / green bar, "X of 3", the missing assignments (past due in red), a "waiting for your check" or "sent back" tag,
// and no Handed in / Sent back columns. The fifth boy stands for an afternoon-only boy (Nissan Eber in B3 ET): he is left off this
// class's morning list (window.HW_MORNING_BOYS_TEST, the staging stand-in for the real B3 lists) and must not be shown.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-by-boy.spec.ts" -f students=5
const SITE = String(process.env.FTT_HWBYBOY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWBYBOY_PREVIEW must be a fun-torah-tools-staging address.');
// The homework page and its server only work on the main staging address (its staging guard and the server's allowed addresses
// refuse a branch's own preview channel). So the test runs there, and this branch's teacher page and boy-progress.js are served
// from the checkout (boy-progress.js with its real lists replaced, exactly as staging/prepare-site.cjs does).
const HW_SITE = 'https://fun-torah-tools-staging.web.app';
const BOYS_FILE = process.env.FTT_HWBYBOY_BOYS || '';
const SHOTS = process.env.FTT_HWBYBOY_SHOTS || path.join('staging-results', 'hwbyboy-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;

test.skip(!SITE || !teacherAccount || !boys || boys.boys.length < 5, 'NOT VERIFIED: needs FTT_HWBYBOY_PREVIEW, fresh boys (students=5) and the fictional teacher');
test.setTimeout(300000);

const shot = async (page: Page, name: string) => { await page.waitForTimeout(500); return page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
const DAY = 24 * 60 * 60 * 1000;

test('By boy: one row per boy, worst first, coloured bar, missing names, small tags, only this class\'s boys', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, [allDone, waiting, behind, sentBack, afternoon] = boys!.boys;
  const morning = [allDone, waiting, behind, sentBack].map(b => b.id);
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage();
  await t.addInitScript(({ cls, ids }) => { (window as any).HW_MORNING_BOYS_TEST = { [cls]: ids }; }, { cls: classId, ids: morning });
  // watchPage first: Playwright runs the newest route first, so the branch page routes below must come after its catch-all.
  const tw = await watchPage(t);
  const branchPage = fs.readFileSync(path.join(__dirname, '..', 'assignment-center', 'teacher.html'), 'utf8');
  const branchScript = fs.readFileSync(path.join(__dirname, '..', 'assignment-center', 'boy-progress.js'), 'utf8')
    .replace(/\/\*morning-lists\*\/[\s\S]*?\/\*end-morning-lists\*\//, '(typeof window !== "undefined" && window.HW_MORNING_BOYS_TEST) || {}');
  if (/chaikin/.test(branchScript)) throw new Error('real lists must not be served');
  await t.route(u => u.origin === HW_SITE && u.pathname === '/assignment-center/teacher.html', async r => {
    const live = await (await r.fetch()).text();
    const head = live.indexOf('<head>') + 6;
    const added = live.slice(head, live.indexOf('<script src="../teacher-page-guard.js'));
    if (!/staging\/firebase-config\.generated\.js/.test(added)) throw new Error('Staging homework page has no staging config scripts.');
    const i = branchPage.indexOf('<head>') + 6;
    await r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: branchPage.slice(0, i) + added + branchPage.slice(i) });
  });
  await t.route(u => u.origin === HW_SITE && u.pathname === '/assignment-center/boy-progress.js',
    r => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: branchScript }));
  const ids: string[] = [];
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId, ...body });
  const stamp = Date.now();
  const titles = ['Past due: Chumash pasuk 1 · ' + stamp, 'Workbook page 4 · ' + stamp, 'Shorashim list 2 · ' + stamp];
  async function boySubmits(boy: { id: string; name: string; passcode: string }, assignmentId: string) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), s = await ctx.newPage();
    try {
      await signInStudent(s, { name: boy.name, passcode: boy.passcode, classId }, HW_SITE);
      await s.goto(HW_SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
      await expect(s.locator('[data-assignment-card="' + assignmentId + '"]')).toBeVisible({ timeout: 45000 });
      // The boy's own page signs its calls with his name and passcode (kept for this tab), exactly as its Hand In button does.
      await s.evaluate(async b => { const ss = (k: string) => sessionStorage.getItem(k) || localStorage.getItem(k) || '';
        return (window as any).HomeworkCommon.call({ studentId: ss('b3Games_studentId'), studentName: ss('b3Games_studentName'), pin: ss('b3Games_classPin'),
          classId: ss('b3Games_studentClass'), ...b }); }, { action: 'submit', assignmentId, answer: 'I did it.' });
    } finally { await ctx.close(); }
  }
  const row = (boy: { id: string }) => t.locator('#list .boy-row[data-boy="' + boy.id + '"]');
  const openByBoy = async () => {
    await openTeacher();
    await t.locator('#openAssignments').click();
    await t.locator('#viewStudents').click();
    await expect(row(behind)).toBeVisible({ timeout: 30000 });
  };
  async function openTeacher() {
    for (let tries = 0; tries < 3; tries++) {
      await t.goto(HW_SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
      if (await t.locator('#app').waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false)) break;
    }
    await expect(t.locator('#app')).toBeVisible({ timeout: 15000 });
  }
  try {
    await signInAdult(t, teacherAccount!, HW_SITE);
    // Teacher Home moves on by itself after the sign-in; let it settle first, so it cannot pull this page back to Home.
    await t.getByText('Teacher Home').first().waitFor({ timeout: 30000 }).catch(() => undefined);
    await openTeacher();
    const all = boys!.boys.map(b => b.id), now = Date.now();
    const make = (title: string, extra: any) => api({ action: 'create', title, details: 'Fictional test homework.', studentIds: all,
      items: [{ type: 'other', note: title }], publishNow: true, ...extra }).then((r: any) => { ids.push(r.id); return r.id as string; });
    const [pastDue, page4, list2] = [await make(titles[0], { assignedAt: now - 3 * DAY, dueAt: now - DAY }),
      await make(titles[1], { dueAt: now + 7 * DAY }), await make(titles[2], { dueAt: now + 8 * DAY })];
    await t.evaluate(async ({ cls, until }) => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until); },
      { cls: classId, until: Date.now() + 60 * 60 * 1000 });
    const done = (boy: { id: string }, aid: string) => api({ action: 'markComplete', assignmentId: aid, studentId: boy.id, note: 'On paper' });
    // allDone: everything done. waiting: past due done, page 4 handed in (waiting), list 2 open.
    // behind: nothing done (the past-due one is late). sentBack: past due + list 2 done, page 4 handed in then sent back.
    for (const aid of [pastDue, page4, list2]) await done(allDone, aid);
    await done(waiting, pastDue); await boySubmits(waiting, page4);
    await done(sentBack, pastDue); await done(sentBack, list2); await boySubmits(sentBack, page4);
    await api({ action: 'return', assignmentId: page4, studentId: sentBack.id, feedback: 'Page 4 is missing.' });
    await done(afternoon, pastDue);

    await openByBoy();
    // Only this class's (morning) boys, worst first: behind, then the two with one missing (by name), then all done.
    const shown = await t.locator('#list .boy-row').evaluateAll(rs => rs.map(r => (r as HTMLElement).dataset.boy));
    expect(shown).not.toContain(afternoon.id);
    await expect(t.locator('#list')).not.toContainText(afternoon.name);
    const mine = shown.filter(id => morning.includes(String(id)));
    const yellow = [waiting, sentBack].sort((a, b) => a.name.localeCompare(b.name)).map(b => b.id);
    expect(mine).toEqual([behind.id, ...yellow, allDone.id]);
    expect(shown.indexOf(behind.id)).toBe(0);

    await expect(row(behind)).toHaveAttribute('data-level', 'behind');
    await expect(row(behind).locator('.boy-count')).toHaveText('0 of 3');
    await expect(row(behind).locator('.miss.late')).toHaveText(titles[0]);
    await expect(row(behind).locator('.miss')).toHaveCount(3);
    await expect(row(waiting)).toHaveAttribute('data-level', 'some');
    await expect(row(waiting).locator('.boy-count')).toHaveText('2 of 3');
    await expect(row(waiting).locator('.boy-tag.wait')).toHaveText('⏳ waiting for your check');
    await expect(row(waiting).locator('.miss')).toHaveText([titles[2]]);
    await expect(row(sentBack)).toHaveAttribute('data-level', 'some');
    await expect(row(sentBack).locator('.boy-count')).toHaveText('2 of 3');
    await expect(row(sentBack).locator('.boy-tag.back')).toHaveText('↩ sent back');
    await expect(row(sentBack).locator('.miss')).toHaveText([titles[1]]);
    await expect(row(allDone)).toHaveAttribute('data-level', 'all');
    await expect(row(allDone).locator('.boy-count')).toHaveText('3 of 3');
    await expect(row(allDone)).toContainText('All done ✓');
    // Bar colours: red, yellow, green.
    const colour = (boy: { id: string }) => row(boy).locator('.boy-bar > i').evaluate(e => getComputedStyle(e).backgroundColor);
    expect(await colour(behind)).toBe('rgb(224, 82, 82)');
    expect(await colour(waiting)).toBe('rgb(232, 184, 0)');
    expect(await colour(allDone)).toBe('rgb(61, 186, 110)');
    // No Handed in / Sent back columns any more.
    await expect(t.locator('#list th')).toHaveCount(0);
    expect(await fits(t)).toBe(true);
    await shot(t, '01-by-boy-worst-first-1366x768');

    // Tapping a missing assignment opens that boy on that assignment beside the list; By boy stays open.
    await row(behind).locator('.miss.late').click();
    await expect(t.locator('#viewStudents')).toHaveAttribute('aria-pressed', 'true');
    await expect(row(behind)).toHaveClass(/open/);
    await expect(t.locator('#boyPanel')).toContainText(behind.name);
    await expect(t.locator('#boyPanel')).toContainText(titles[0]);
    await shot(t, '02-tap-missing-opens-boy-on-that-assignment');

    // A small laptop / Chromebook: still one screen, nothing cut off.
    await t.setViewportSize({ width: 1280, height: 720 });
    await expect(row(behind)).toBeVisible();
    await expect.poll(() => fits(t), { timeout: 5000 }).toBe(true); // the page re-fits itself just after a resize
    await shot(t, '03-by-boy-1280x720');

    // Nothing overlaps on the By boy view (laptop, small laptop, Chromebook), with and without a boy open beside it.
    expect(await overlapsAtEverySize(t)).toEqual([]);
    await t.getByRole('button', { name: 'Close details' }).click();
    await expect(t.locator('#boyPanel')).toHaveCount(0);
    expect(await overlapsAtEverySize(t)).toEqual([]);
    await t.setViewportSize({ width: 1366, height: 768 });
    await shot(t, '04-by-boy-panel-closed-1366x768');

    expect(tw.productionRequests).toEqual([]);
    expect(tw.pageErrors).toEqual([]);
  } finally {
    for (const id of ids) await api({ action: 'deletePermanently', assignmentId: id, confirm: true }).catch(() => undefined);
    await tCtx.close();
  }
});
