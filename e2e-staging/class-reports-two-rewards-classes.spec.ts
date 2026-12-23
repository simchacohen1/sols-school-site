import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Class Reports, Daily points and Attendance (22 Dec 2026): B3 ET said "Nothing was saved" for a week that was saved. B3 ET has TWO
// Student Rewards classes; the days are in the older one ("class-..."), and the report opened the newer, empty one ("b3_et").
// This makes a class of the same shape with fictional boys and removes it after.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-reports-two-rewards-classes.spec.ts" -f students=12
const SITE = String(process.env.FTT_CR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CR_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CR_CLASS || ''), BOYS_FILE = String(process.env.FTT_CR_BOYS || ''), TOKEN = String(process.env.ACCESS_TOKEN || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_CR_SHOTS || path.join('staging-results', 'class-reports-two');
fs.mkdirSync(SHOTS, { recursive: true });
const boys: { id: string; name: string }[] = BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !TOKEN || boys.length < 12 || !owner, 'NOT VERIFIED: needs students=12, the FTT_CR_* variables, ACCESS_TOKEN and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

const NAMES = ['Avi Fictional', 'Ben Fictional', 'Chaim Fictional', 'Dov Fictional', 'Eli Fictional', 'Fishel Fictional', 'Gershon Fictional', 'Hillel Fictional', 'Itche Fictional', 'Koppel Fictional', 'Leibel Fictional', 'Meir Fictional'];
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026/classes/' + CLASS;
const slug = CLASS.replace(/[^A-Za-z0-9]/g, '').slice(-24), NEWER = 'b3_' + CLASS, OLDER = 'class-zzcr2-' + slug, rid = (i: number) => 'zzcr2_' + slug + '_' + i;
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()), sunday = addDays(today, -new Date(today + 'T12:00:00Z').getUTCDay());
const LAST = [1, 2, 3, 4, 5].map(n => addDays(sunday, n - 7)), THIS = [1, 2, 3, 4, 5].map(n => addDays(sunday, n)).filter(d => d <= today);
if (!THIS.length) THIS.push(today);
const absent = (i: number, day: string) => (i === 2 && day === LAST[1]) || (i === 6 && (day === LAST[3] || day === LAST[4])) || (i === 4 && day === THIS[0]);
async function patch(values: Record<string, unknown>) {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('seed failed ' + r.status);
}
test.beforeAll(async () => {
  const v: Record<string, unknown> = {};
  for (const g of ['daily-points', 'student-rewards', 'posuk-practice-scroll']) v[`${WS}/toolGrants/${g}`] = true;
  for (const id of [NEWER, OLDER]) v[`studentRewards/classes/${id}`] = { id, name: 'Fictional class', active: true, b3ClassId: CLASS };
  boys.slice(0, 12).forEach((b, i) => {
    v[`${WS}/members/${b.id}/name`] = NAMES[i]; v[`b3Games/students/${b.id}/profile/name`] = NAMES[i];
    v[`studentRewards/students/${rid(i)}`] = { id: rid(i), b3StudentId: b.id, name: NAMES[i], active: true, classId: NEWER, rewardBalance: 0 };
    v[`studentRewards/enrollments/${NEWER}/${rid(i)}`] = true;
    if (i === 11) return;   // Meir is only in the newer class and has no days yet
    v[`studentRewards/enrollments/${OLDER}/${rid(i)}`] = true;
    [...LAST, ...THIS].forEach((day, n) => {
      const out = absent(i, day);
      v[`studentRewards/dailyAttendance/${rid(i)}/${OLDER}/${day}`] = { status: out ? 'absent' : 'present', savedAt: day + 'T15:00:00.000Z' };
      v[`studentRewards/dailyAwards/${rid(i)}/${OLDER}/${day}`] = { points: out ? 0 : 5 + (i * 3 + n * 2) % 6, savedAt: day + 'T15:00:00.000Z' };
    });
  });
  await patch(v);
});
test.afterAll(async () => {
  if (!TOKEN || !boys.length) return;
  const v: Record<string, null> = {};
  for (const id of [NEWER, OLDER]) { v[`studentRewards/classes/${id}`] = null; v[`studentRewards/enrollments/${id}`] = null; }
  boys.slice(0, 12).forEach((_b, i) => { for (const k of ['students', 'dailyAttendance', 'dailyAwards']) v[`studentRewards/${k}/${rid(i)}`] = null; });
  await patch(v);
});
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('days saved in the older Student Rewards class show in Daily points and Attendance, with every filter', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage(), problems: string[] = [];
  page.on('pageerror', e => problems.push(String(e).slice(0, 300)));
  await signInAdult(page, owner!, SITE);
  await page.goto(`${SITE}/class-reports/index.html?class=${CLASS}&tool=points`, { waitUntil: 'domcontentloaded' });
  const f = page.frameLocator('#view iframe'), LOAD = { timeout: 60000 };
  await expect(page.locator('#fClass')).toHaveValue(CLASS, LOAD);
  const grid = (t: string) => f.locator(`[data-report-grid=${t}]`), rows = (t: string) => grid(t).locator('tbody tr'), row = (t: string, name: string) => rows(t).filter({ hasText: name });
  const time = (t: string) => page.locator(`#fTime [data-t=${t}]`).click(), status = (s: string) => page.locator(`#fStatus [data-s=${s}]`).click();

  await time('lastweek');
  await expect(rows('points')).toHaveCount(12, LOAD);
  await expect(grid('points').locator('thead th')).toHaveCount(2 + LAST.length);
  await expect(row('points', 'Chaim').locator('td.rg-bad')).toHaveText('Absent');
  await expect(row('points', 'Avi').locator('td.rg-bad')).toHaveCount(0);
  await shot(page, '1-daily-points-last-week');
  await status('problems');
  await expect(rows('points')).toHaveCount(3);   // Chaim, Gershon, and Meir who has no days yet
  await shot(page, '2-daily-points-last-week-only-problems');

  await page.locator('#tools [data-tool=attendance]').click();
  await expect(rows('attendance')).toHaveCount(2, LOAD);
  await expect(row('attendance', 'Gershon').locator('td').first()).toHaveText('2');
  await shot(page, '3-attendance-last-week-only-problems');
  await status('all');
  await expect(rows('attendance')).toHaveCount(12);
  await shot(page, '4-attendance-last-week');
  await time('week');
  await expect(grid('attendance').locator('thead th')).toHaveCount(2 + THIS.length);
  await expect(row('attendance', 'Eli').locator('td.rg-bad')).toHaveText('Absent');
  await shot(page, '5-attendance-this-week');

  // Dates, then chosen boys, then a typed name
  await time('custom');
  await page.locator('#fFrom').fill(LAST[1]); await page.locator('#fTo').fill(LAST[2]);
  await expect(grid('attendance').locator('thead th')).toHaveCount(4);
  await page.locator('#boyBtn').click();
  for (const n of ['Avi Fictional', 'Chaim Fictional']) await page.locator('#boyList label', { hasText: n }).click();
  await page.locator('#boyDone').click();
  await expect(rows('attendance')).toHaveCount(2);
  await shot(page, '6-attendance-two-boys-two-dates');
  await page.locator('#fClear').click();
  await time('lastweek');
  await page.locator('#fText').fill('gersh');
  await expect(rows('attendance')).toHaveCount(1);
  await page.locator('#fClear').click();
  await expect(rows('attendance')).toHaveCount(12);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), 'no page scrolling').toBe(true);
  expect(await overlapsAtEverySize(page)).toEqual([]);
  expect(problems, 'no page errors').toEqual([]);
});
