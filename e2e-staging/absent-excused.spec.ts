import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Absent / Excused (21 Dec 2026, the owner): one tap per boy per item marks a Posuk Practice recording, a missed pasuk, a whole day
// or a homework assignment as Absent or Excused. It is NOT a 0 in Weekly marks -> Nigri: it is not counted at all, and it shows
// as "Absent" / "Excused" in the breakdown, the parents' PDF and the teacher's marking screens.
// Runs the REAL pages on the staging preview with the REAL staging servers (studentRewardsAutoAward, homeworkPortal). Made-up
// boys and recordings are written under this run's own ids in this run's own TEST-… class, and deleted at the end (also on failure).
// Nothing is sent to Nigri: staging has sending switched off, and any request to the Nigri service is blocked here as well.
//   FTT_AE_PREVIEW = staging preview address, FTT_AE_CLASS = your own temporary TEST-… class (or the CI run's class)
const SITE = String(process.env.FTT_AE_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_AE_CLASS || '');
const HW_SITE = 'https://fun-torah-tools-staging.web.app';
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_AE_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_AE_CLASS must be your own temporary TEST-… class.');
const SHOTS = process.env.FTT_AE_SHOTS || path.join('staging-results', 'absent-excused');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_AE_PREVIEW, FTT_AE_CLASS and the fictional staging credentials');
test.setTimeout(8 * 60 * 1000);
test.describe.configure({ mode: 'serial' });

const RUN = 'ae' + Date.now().toString(36);
// A and D recorded every day (so Wednesday's two pesukim are the class's: half of the boys there). B: present Tue + Wed, made Tuesday's pasuk only (Wednesday's two are missed). C: like B, and his Tuesday
// recording got a low grade. All three are made-up boys that exist only for this run.
const BOYS = { [RUN + '_a']: 'Testboy Alef', [RUN + '_b']: 'Testboy Beis', [RUN + '_c']: 'Testboy Gimmel', [RUN + '_d']: 'Testboy Daled' };
const WEEK = '2026-12-13';                       // Sun Dec 13 - Sat Dec 19
const MEMBERS = 'b3Games/workspaces/b3-2026/classes/' + CLASS + '/members/';

async function openWeek(page: Page) {
  await page.goto(SITE + '/sync-to-nigri/weekly-marks.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wpnBox button[data-week]', { timeout: 60000 });
  await page.evaluate(boys => { (window as any).eval('studentsMap = ' + JSON.stringify(boys)); }, BOYS);
  await page.locator('#wpnDate').fill(WEEK);
  await page.locator('#wpnDate').dispatchEvent('change');
  await expect(page.locator('#wpnOut table').first()).toContainText('Testboy Beis', { timeout: 60000 });
}
const row = (page: Page, name: string) => page.locator('#wpnOut tr', { hasText: name });
async function openBreakdown(page: Page, name: string) {
  const i = await page.evaluate(n => [...document.querySelectorAll('#wpnOut tbody tr')].findIndex(tr => (tr.textContent || '').includes(n)), name);
  await page.locator('button.wpn-score[data-bd="' + i + ':posuk"]').click();
  await expect(page.locator('#wpnBreakdown')).toBeVisible();
  return i;
}

test('Posuk Practice: Absent / Excused from the breakdown and the marking screen are not a 0, and show in the PDF', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.route(/nigrisync\.onrender\.com/, route => route.abort());          // never reach Nigri
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  let seeded = false;
  try {
    await page.addInitScript(() => { (window as any).__WEEKLY_NIGRI_TEST__ = {}; });
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/sync-to-nigri/weekly-marks.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#wpnBox button[data-week]', { timeout: 60000 });

    // Seed: the boys join this run's class (so the server lets the teacher mark them), their recordings and their attendance.
    seeded = true;
    await page.evaluate(async ({ boys, cls, members }) => {
      const C = (window as any).WeeklyPracticeMarks, db = (window as any).firebase.database();
      const at = (day: string, h: number) => C.nyMidnightMs(day) + h * 3600000, rid = (b: string) => b + '_sr';
      const ids = Object.keys(boys), [a, b, c, d] = ids, u: any = {};
      ids.forEach(boy => { u[members + boy] = { active: true, name: boys[boy], studentId: boy }; });
      const rec = (boy: string, key: string, day: string, score: number, posuk: number) => {
        u['posukPractice/submissions/' + boy + '/' + key] = { id: key, studentId: boy, classId: cls, rewardStudentId: rid(boy), status: 'scored', score, submittedAt: at(day, 10), gradedAt: at(day, 18),
          sefer: 'Bereishis', perek: 23, startPosuk: posuk, endPosuk: posuk, posukKeys: ['ChayeiSarah_23_' + posuk], hebrewText: 'וַיִּהְיוּ חַיֵּי שָׂרָה' };
      };
      rec(a, 'r1', '2026-12-15', 9, 1); rec(a, 'r2', '2026-12-16', 10, 2); rec(a, 'r3', '2026-12-16', 8, 3);
      rec(d, 'r1', '2026-12-15', 10, 1); rec(d, 'r2', '2026-12-16', 10, 2); rec(d, 'r3', '2026-12-16', 10, 3);
      rec(b, 'r1', '2026-12-15', 7, 1);
      rec(c, 'r1', '2026-12-15', 2, 1);
      ids.forEach(boy => ['2026-12-15', '2026-12-16'].forEach(d => { u['studentRewards/dailyAttendance/' + rid(boy) + '/' + cls + '/' + d] = { status: 'present', teacherEmail: 'staging-test', savedAt: Date.now() }; }));
      await db.ref().update(u);
    }, { boys: BOYS, cls: CLASS, members: MEMBERS });

    // Before: Beis 70 + two missed Wednesday pesukim = 23%. Gimmel 20 + two missed = 7%.
    await openWeek(page);
    await expect(row(page, 'Testboy Beis')).toContainText('23%');
    await expect(row(page, 'Testboy Beis')).toContainText('2 missed');
    await expect(row(page, 'Testboy Gimmel')).toContainText('7%');

    // 1) One missed pasuk -> Excused (one tap in the breakdown). Beis: (70 + 0) / 2 = 35%, "1 excused".
    await openBreakdown(page, 'Testboy Beis');
    const bd = page.locator('#wpnBreakdown');
    await expect(bd.locator('th', { hasText: 'Not counted?' })).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, '1-breakdown-before-absent-excused-buttons.png') });
    await bd.locator('tr', { hasText: 'Pasuk 3: Missed' }).locator('button[data-why="excused"]').click();
    await expect(bd).toContainText('Saved', { timeout: 30000 });
    await expect(row(page, 'Testboy Beis')).toContainText('35%');
    await expect(row(page, 'Testboy Beis')).toContainText('1 missed');
    await expect(row(page, 'Testboy Beis')).toContainText('1 excused');
    const exRow = bd.locator('tr.wpn-excrow', { hasText: 'Pasuk 3' });
    await expect(exRow).toContainText('Excused');
    await expect(exRow.locator('button[data-why="excused"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(bd).toContainText('1 item marked Absent or Excused does not count.');
    await page.screenshot({ path: path.join(SHOTS, '2-missed-pasuk-excused-not-a-zero.png') });

    // 2) The whole of Wednesday -> Absent for Gimmel: both missed pesukim go; his graded Tuesday recording still counts (20%).
    await openBreakdown(page, 'Testboy Gimmel');
    await bd.locator('#wpnExcDay').selectOption('2026-12-16');
    await bd.locator('button[data-exc="day"][data-why="absent"]').click();
    await expect(bd).toContainText('Saved', { timeout: 30000 });
    await expect(row(page, 'Testboy Gimmel')).toContainText('20%');
    await expect(row(page, 'Testboy Gimmel')).not.toContainText('missed');
    await expect(bd.locator('tr', { has: page.locator('td', { hasText: /^Whole day$/ }) })).toContainText('Absent');
    await expect(bd.locator('tr.wpn-excrow')).toHaveCount(3);                // the day line + its two missed pesukim
    await page.screenshot({ path: path.join(SHOTS, '3-whole-day-absent-graded-work-still-counts.png') });
    const overlap = await overlapsAtEverySize(page);
    expect(overlap, 'Things overlap on Weekly marks (breakdown with Absent / Excused):\n  ' + overlap.join('\n  ')).toEqual([]);
    await page.setViewportSize({ width: 1366, height: 768 });

    // 3) The marking screen: Alef's 80% recording -> Absent with one tap on its grade card. Weekly mark: (90 + 100) / 2 = 95%.
    const m = await ctx.newPage();
    m.on('pageerror', e => console.log('MARKING-JS-ERROR', String(e).slice(0, 300)));
    await m.goto(SITE + '/record_pesukim/teacher.html?class=' + CLASS + '&open=' + encodeURIComponent(RUN + '_a|r3'), { waitUntil: 'domcontentloaded' });
    await m.locator('#gradeTabBtn').click({ timeout: 60000 });
    const item = m.locator('.gm-item[data-item="' + RUN + '_a|r3"]');
    await expect(item).toBeVisible({ timeout: 60000 });
    const card = item.locator('.grade-card');
    if (!(await card.isVisible().catch(() => false))) await item.locator('[data-row]').first().click();
    await expect(card).toBeVisible({ timeout: 30000 });
    await card.locator('button[data-excuse="absent"]').click();
    await expect(card.locator('[data-field="excuseMsg"]')).toContainText('Marked Absent', { timeout: 30000 });
    await expect(card.locator('button[data-excuse="absent"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(item.locator('.gm-chip')).toContainText('Absent (not counted)');
    await card.scrollIntoViewIfNeeded();
    await m.screenshot({ path: path.join(SHOTS, '4-marking-screen-recording-marked-absent.png') });
    await m.close();

    await openWeek(page);
    await expect(row(page, 'Testboy Alef')).toContainText('95%');
    await expect(row(page, 'Testboy Alef')).toContainText('1 excused');
    await page.screenshot({ path: path.join(SHOTS, '5-table-after-absent-excused.png') });

    // 4) What Nigri gets, and the parents' PDF (rows say Absent / Excused).
    const bodies = await page.evaluate(() => (window as any).__WEEKLY_NIGRI_TEST__.bodies());
    const posuk = bodies.find((x: any) => x.kind === 'posuk').body;
    const by = (n: string) => posuk.students.find((s: any) => s.name === n);
    expect(by('Testboy Beis').mark).toBe(35);
    expect(by('Testboy Beis').comment).toBe("Did 1 of 2 recordings, which scored 70%. The 1 missed recording counts as 0, so this week's mark is 35%. 1 item marked Absent or Excused does not count.");
    expect(by('Testboy Gimmel').mark).toBe(20);
    expect(by('Testboy Alef').mark).toBe(95);
    const idx = (n: string) => page.evaluate(n => [...document.querySelectorAll('#wpnOut tbody tr')].findIndex(tr => tr.textContent!.includes(n)), n);
    const rep = await page.evaluate(i => (window as any).__WEEKLY_NIGRI_TEST__.reportOf(i, 'posuk'), await idx('Testboy Gimmel'));
    expect(rep.rows.filter((r: any) => r.excused).map((r: any) => r.score)).toEqual(['Absent', 'Absent', 'Absent']);
    expect(rep.summary.join(' ')).toContain('not a 0');
    fs.writeFileSync(path.join(SHOTS, '6-parents-pdf-Testboy-Gimmel-absent.pdf'), Buffer.from(by('Testboy Gimmel').report_base64, 'base64'));
    fs.writeFileSync(path.join(SHOTS, '6-parents-pdf-Testboy-Beis-excused.pdf'), Buffer.from(by('Testboy Beis').report_base64, 'base64'));

    // 5) Tap the lit one again: it counts again (Beis back to 23%).
    await openBreakdown(page, 'Testboy Beis');
    await bd.locator('tr', { hasText: 'Pasuk 3' }).locator('button[data-why="excused"]').click();
    await expect(bd).toContainText('Saved', { timeout: 30000 });
    await expect(row(page, 'Testboy Beis')).toContainText('23%');
    await expect(page.locator('button[data-kind="posuk"]')).toBeDisabled();       // sending stays off on staging
  } finally {
    if (seeded) {
      await page.evaluate(async ({ boys, members }) => {
        const db = (window as any).firebase.database(), u: any = {};
        Object.keys(boys).forEach(b => { u['posukPractice/submissions/' + b] = null; u['posukPractice/excusals/' + b] = null; u['studentRewards/dailyAttendance/' + b + '_sr'] = null; u[members + b] = null; });
        await db.ref().update(u);
      }, { boys: BOYS, members: MEMBERS }).catch(e => console.log('CLEANUP FAILED (excusals are server-only: they may stay on staging)', String(e)));
    }
    await ctx.close();
  }
});

test('Homework: Absent / Excused for one boy, one tap: not late, not missing, shown on his tile and panel', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await ctx.newPage();
  t.on('pageerror', e => console.log('HOMEWORK-JS-ERROR', String(e).slice(0, 300)));
  let id = '';
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId: CLASS, ...body });
  // The homework page and its server only work on the main staging address (its staging guard and the server's allowed
  // addresses refuse a branch's own preview channel). So the test runs there, and this branch's version of the homework
  // teacher page is served from the checkout: the page under test is this branch's, the server is the staging one.
  const branchPage = fs.readFileSync(path.join(__dirname, '..', 'assignment-center', 'teacher.html'), 'utf8');
  // The staging build adds its staging config scripts right after <head>: copy them from the real staging page.
  await t.route(u => u.origin === HW_SITE && u.pathname === '/assignment-center/teacher.html', async r => {
    const live = await (await r.fetch()).text();
    const head = live.indexOf('<head>') + 6;
    const added = live.slice(head, live.indexOf('<script src="../teacher-page-guard.js'));
    if (!/staging\/firebase-config\.generated\.js/.test(added)) throw new Error('Staging homework page has no staging config scripts.');
    const i = branchPage.indexOf('<head>') + 6;
    await r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: branchPage.slice(0, i) + added + branchPage.slice(i) });
  });
  try {
    await signInAdult(t, owner!, HW_SITE);
    // Teacher Home moves on by itself after the sign-in; let it settle first, so it cannot pull this page back to Home.
    await t.getByText('Teacher Home').first().waitFor({ timeout: 30000 }).catch(() => undefined);
    for (let tries = 0; tries < 3; tries++) {
      await t.goto(HW_SITE + '/assignment-center/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
      if (await t.locator('#app').waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false)) break;
    }
    await expect(t.locator('#app')).toBeVisible({ timeout: 15000 });
    const now = Date.now();
    id = (await api({ action: 'create', title: 'Workbook page 12 · ' + RUN, details: 'Page 12.', items: [{ type: 'other', note: 'Workbook page 12' }],
      autoDone: true, publishNow: true, assignedAt: now - 3 * 86400000, dueAt: now - 86400000 })).id;
    const list = (await api({ action: 'teacherList' })).assignments.find((a: any) => a.id === id);
    const boy = Object.keys(list.students).sort()[0];
    expect(list.students[boy].late).toBe(true);
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    await t.locator('#openAssignments').click();
    const tile = t.locator('[data-assignment-id="' + id + '"] .track-tile[data-boy="' + boy + '"]');
    await expect(tile).toHaveClass(/overdue/, { timeout: 30000 });
    await tile.click();
    const panel = t.locator('#boyPanel');
    await panel.locator('button[data-excuse="absent"]').click();
    await expect(tile).toHaveClass(/k-excused/, { timeout: 30000 });
    await expect(tile).not.toHaveClass(/overdue/);
    await expect(t.locator('#boyPanel')).toContainText('Absent · not counted for him');
    await expect(t.locator('#boyPanel button[data-excuse="absent"]')).toHaveAttribute('aria-pressed', 'true');
    await t.screenshot({ path: path.join(SHOTS, '7-homework-boy-marked-absent.png') });
    const overlap = await overlapsAtEverySize(t);
    expect(overlap, 'Things overlap on the homework page (Absent / Excused):\n  ' + overlap.join('\n  ')).toEqual([]);
    await t.setViewportSize({ width: 1366, height: 768 });
    const after = (await api({ action: 'teacherList' })).assignments.find((a: any) => a.id === id);
    expect(after.students[boy].excused).toBe('absent');
    expect(after.students[boy].late).toBe(false);
    expect(after.counts.excused).toBe(1);
    // Tap again: he counts again (late again).
    await t.locator('#boyPanel button[data-excuse="absent"]').click();
    await expect(tile).toHaveClass(/overdue/, { timeout: 30000 });
  } finally {
    if (id) await api({ action: 'deletePermanently', assignmentId: id, confirm: true }).catch(e => console.log('CLEANUP FAILED', String(e)));
    await ctx.close();
  }
});
