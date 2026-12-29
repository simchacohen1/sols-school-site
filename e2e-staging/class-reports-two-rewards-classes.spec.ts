import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Class Reports, Daily points and Attendance (22 Dec 2026): B3 ET said "Nothing was saved" for a week that was saved. B3 ET has TWO
// Student Rewards classes; the days are in the older one ("class-..."), and the report opened the newer, empty one ("b3_et").
// Also (28 Dec 2026): points are not attendance. A day with points and no attendance is "not recorded", never present, and 0 is only a saved 0.
// This makes a class of the same shape with fictional boys and removes it after.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-reports-two-rewards-classes.spec.ts" -f students=12
const SITE = String(process.env.FTT_CR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CR_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CR_CLASS || ''), BOYS_FILE = String(process.env.FTT_CR_BOYS || ''), TOKEN = String(process.env.ACCESS_TOKEN || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_CR_SHOTS || path.join('staging-results', 'class-reports-two');
fs.mkdirSync(SHOTS, { recursive: true });
const boys: { id: string; name: string }[] = BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner'), teacher = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher');
test.skip(!SITE || !CLASS || !TOKEN || boys.length < 12 || !owner || !teacher, 'NOT VERIFIED: needs students=12, the FTT_CR_* variables, ACCESS_TOKEN and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

const NAMES = ['Avi Fictional', 'Ben Fictional', 'Chaim Fictional', 'Dov Fictional', 'Eli Fictional', 'Fishel Fictional', 'Gershon Fictional', 'Hillel Fictional', 'Itche Fictional', 'Koppel Fictional', 'Leibel Fictional', 'Meir Fictional'];
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026/classes/' + CLASS;
const slug = CLASS.replace(/[^A-Za-z0-9]/g, '').slice(-24), NEWER = 'b3_' + CLASS, OLDER = 'class-zzcr2-' + slug, rid = (i: number) => 'zzcr2_' + slug + '_' + i;
// Another site class's Student Rewards class: Avi is in both, and was absent THERE on the first day of last week; the stranger is only there.
const OTHER = 'class-zzcr2-other-' + slug, STRANGER = 'zzcr2_' + slug + '_stranger', OTHER_SITE = CLASS + '-OTHER', WS2 = 'b3Games/workspaces/b3-2026/classes/' + OTHER_SITE;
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
      const first = n === 0;   // the first day of last week: Hillel has points only, Itche an attendance row with no status, Gershon a saved 0, Leibel a saved -3, Meir's place is empty
      if (!(first && i === 7)) v[`studentRewards/dailyAttendance/${rid(i)}/${OLDER}/${day}`] = { ...(first && i === 8 ? {} : { status: out ? 'absent' : 'present' }), savedAt: day + 'T15:00:00.000Z' };
      v[`studentRewards/dailyAwards/${rid(i)}/${OLDER}/${day}`] = { points: first && i === 10 ? -3 : out || (first && i === 6) ? 0 : 5 + (i * 3 + n * 2) % 6, savedAt: day + 'T15:00:00.000Z' };
    });
  });
  v[`studentRewards/classes/${OTHER}`] = { id: OTHER, name: 'Fictional other class', active: true, b3ClassId: OTHER_SITE };
  // The fictional teacher teaches CLASS (the staging setup puts him there), and nobody teaches this one.
  v[WS2] = { name: 'Fictional other class', active: true, tempTestClass: true, toolGrants: { 'daily-points': true, 'student-rewards': true }, members: { [STRANGER]: { name: 'Stranger Fictional', active: true } } };
  v[`studentRewards/students/${STRANGER}`] = { id: STRANGER, name: 'Stranger Fictional', active: true, classId: OTHER, rewardBalance: 0 };
  for (const id of [STRANGER, rid(0)]) {
    v[`studentRewards/enrollments/${OTHER}/${id}`] = true;
    v[`studentRewards/dailyAttendance/${id}/${OTHER}/${LAST[0]}`] = { status: 'absent', savedAt: LAST[0] + 'T20:00:00.000Z' };
    v[`studentRewards/dailyAwards/${id}/${OTHER}/${LAST[0]}`] = { points: 99, savedAt: LAST[0] + 'T20:00:00.000Z' };
  }
  await patch(v);
});
test.afterAll(async () => {
  if (!TOKEN || !boys.length) return;
  const v: Record<string, null> = { [WS2]: null };
  for (const id of [NEWER, OLDER, OTHER]) { v[`studentRewards/classes/${id}`] = null; v[`studentRewards/enrollments/${id}`] = null; }
  boys.slice(0, 12).forEach((_b, i) => { for (const k of ['students', 'dailyAttendance', 'dailyAwards']) v[`studentRewards/${k}/${rid(i)}`] = null; });
  for (const k of ['students', 'dailyAttendance', 'dailyAwards']) v[`studentRewards/${k}/${STRANGER}`] = null;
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
  await expect(row('points', 'Chaim').locator('td.rg-bad')).toHaveText('Absent · 0');
  await expect(row('points', 'Avi').locator('td.rg-bad')).toHaveCount(0);
  // Another class stays out: its boy is not listed, and Avi keeps this class's own 5 points (99 and absent were saved there, later that day).
  await expect(row('points', 'Stranger')).toHaveCount(0);
  await expect(row('points', 'Avi').locator('td').last()).toHaveText('5 ★');
  // Newest day first, so the first day of last week is the last column.
  await expect(row('points', 'Hillel').locator('td').last()).toHaveText(/^\d+ ★$/);
  await expect(row('points', 'Gershon').locator('td').last()).toHaveText('0');
  // A saved minus is shown as saved, and the total beside it is the sum of what the row shows.
  await expect(row('points', 'Leibel').locator('td').last()).toHaveText('-3 ★');
  const shown = (await row('points', 'Leibel').locator('td').allInnerTexts()).map(t => Number((t.match(/-?\d+/) || ['0'])[0]));
  expect(shown[0]).toBe(shown.slice(1).reduce((a, b) => a + b, 0));
  await expect(row('points', 'Meir').locator('td').last()).toHaveText('—');
  await expect(row('points', 'Meir').locator('td').first()).toHaveText('— · 5 days not recorded');
  await expect(grid('points').locator('caption')).toContainText('no school, or not filled in');
  await shot(page, '1-daily-points-last-week');
  await status('problems');
  await expect(rows('points')).toHaveCount(3);   // Chaim (absent), Gershon (absent, a saved 0) and Leibel (-3); Meir has nothing recorded, which is not a problem
  await expect(row('points', 'Meir')).toHaveCount(0);
  await expect(grid('points').locator('caption')).toContainText('Not listed: 1 boy has no recorded problem, but some days not recorded.');
  await shot(page, '2-daily-points-last-week-only-problems');

  await page.locator('#tools [data-tool=attendance]').click();
  await expect(rows('attendance')).toHaveCount(2, LOAD);
  await expect(row('attendance', 'Gershon').locator('td').first()).toHaveText('2');
  await expect(grid('attendance').locator('caption')).toContainText('Not listed: 3 boys have no recorded problem, but some days not recorded.');
  await shot(page, '3-attendance-last-week-only-problems');
  await status('all');
  await expect(rows('attendance')).toHaveCount(12);
  for (const n of ['Hillel', 'Itche']) {
    await expect(row('attendance', n).locator('td').last(), n + ': not recorded, not present').toHaveText('—');
    await expect(row('attendance', n).locator('td').first(), n + ': 0 absences recorded, 1 day missing').toHaveText('0 · 1 day not recorded');
    await expect(row('attendance', n).locator('td.rg-ok')).toHaveCount(LAST.length - 1);
  }
  await expect(row('attendance', 'Gershon').locator('td').last()).toHaveText('✓');
  await expect(row('attendance', 'Avi').locator('td').last(), 'absent in the other class only').toHaveText('✓');
  await expect(row('attendance', 'Stranger')).toHaveCount(0);
  await expect(row('attendance', 'Meir').locator('td').first()).toHaveText('— · 5 days not recorded');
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

test('the daily report, its CSV and a boy\'s own history say the same: not recorded is never present', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true })).newPage(), problems: string[] = [], LOAD = { timeout: 60000 };
  page.on('pageerror', e => problems.push(String(e).slice(0, 300)));
  await signInAdult(page, owner!, SITE);
  await page.goto(`${SITE}/student-rewards/teacher.html?tab=Reports&class=${encodeURIComponent(OLDER)}`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('details.reports-box');
  await expect(box).toBeAttached(LOAD);
  if (!(await box.evaluate(d => (d as HTMLDetailsElement).open))) await box.locator('summary').click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#csvBtn').click()]);
  const lines = fs.readFileSync((await file.path())!, 'utf8').split('\n'), line = (name: string) => lines.find(l => l.startsWith(`"${name} Fictional","${LAST[0]}"`));
  expect(line('Hillel')).toMatch(/,"not recorded","\d+"$/);
  expect(line('Itche')).toMatch(/,"not recorded","\d+"$/);
  expect(line('Gershon')).toMatch(/,"present","0"$/);
  expect(line('Leibel')).toMatch(/,"present","-3"$/);
  expect(line('Avi')).toMatch(/,"present","\d+"$/);
  await expect(box.locator('tbody tr', { hasText: 'Hillel' }).filter({ hasText: 'not recorded' })).toHaveCount(1);
  await box.locator('tbody tr', { hasText: 'Hillel' }).filter({ hasText: 'not recorded' }).scrollIntoViewIfNeeded();
  await shot(page, '7-daily-report-not-recorded');
  await page.locator('[data-open-student="' + rid(7) + '"]').first().click();
  const history = page.locator('section.panel', { hasText: 'Daily History' }).locator('tbody tr');
  await expect(history).toHaveCount(LAST.length + THIS.length, LOAD);
  await expect(history.filter({ hasText: 'not recorded' })).toHaveCount(1);
  await history.last().scrollIntoViewIfNeeded();
  await shot(page, '8-one-boy-history-not-recorded');
  expect(problems, 'no page errors').toEqual([]);
});

test('attendance that could not be read shows an error, never a list of boys, present or 0', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage(), LOAD = { timeout: 60000 };
  await signInAdult(page, owner!, SITE);
  // Only this one read is refused, in this browser. Nothing in the database or its rules changes.
  await page.addInitScript(() => {
    const timer = setInterval(() => {
      const proto = (window as any).firebase?.database?.Reference?.prototype;
      if (!proto) return;
      clearInterval(timer);
      const base = Object.getPrototypeOf(proto), owns = Object.prototype.hasOwnProperty.call(proto, 'once') ? proto : base, once = owns.once;
      owns.once = function (...a: any[]) { if (String(this).endsWith('/studentRewards/dailyAttendance')) { (window as any).__refused = true; return Promise.reject(new Error('permission_denied (refused by the test)')); } return once.apply(this, a); };
    }, 1);
  });
  await page.goto(`${SITE}/class-reports/index.html?class=${CLASS}&tool=attendance`, { waitUntil: 'domcontentloaded' });
  const f = page.frameLocator('#view iframe');
  await expect(f.locator('#loginError')).toContainText('Could not open Student Rewards', LOAD);
  await expect(f.locator('#loginError')).toContainText('Refresh the page to try again');
  await expect(f.locator('[data-report-grid]')).toHaveCount(0);
  await shot(page, '9-attendance-could-not-be-read');
});

test('a teacher is refused a class that is not his, and every boy\'s saved days', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await signInAdult(page, teacher!, SITE);
  await page.route('**/student-rewards/**', r => r.abort());   // only who may read is checked here, so the tool itself is not opened
  await page.goto(`${SITE}/class-reports/index.html?class=${OTHER_SITE}&tool=attendance`, { waitUntil: 'domcontentloaded' });
  // A class that is not his does not open: he is asked which class, and only his own classes are in that list.
  const pick = page.getByLabel('Choose a class');
  await expect(pick.locator(`option[value="${CLASS}"]`), 'his own class can be chosen').toBeAttached({ timeout: 60000 });
  await expect(pick.locator(`option[value="${OTHER_SITE}"]`)).toHaveCount(0);
  await shot(page, '10-not-his-class');
  await pick.selectOption(CLASS);
  await page.getByRole('button', { name: 'Open this class' }).click();
  await expect(page.locator(`#fClass option[value="${CLASS}"]`), 'his own class is offered').toBeAttached({ timeout: 60000 });
  await expect(page.locator(`#fClass option[value="${OTHER_SITE}"]`)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Stranger Fictional');
  const answers = await page.evaluate(paths => Promise.all(paths.map(p => (window as any).firebase.database().ref(p).once('value').then(() => 'read', (e: any) => String(e.code || e.message)))),
    [WS, WS2, `studentRewards/dailyAttendance/${STRANGER}`, `studentRewards/dailyAwards/${STRANGER}`]);
  expect(answers[0], 'his own class can be read').toBe('read');
  for (const a of answers.slice(1)) expect(a).toMatch(/permission.denied/i);
});
