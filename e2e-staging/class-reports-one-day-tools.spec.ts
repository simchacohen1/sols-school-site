import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Class Reports (23 Dec 2026): Daily Checklist and Chayus Meter opened on the last day of last week (an empty Saturday), and Chumash
// Chidon lost a pasuk from last week when the teacher graded its recording this week. Fictional boys, removed after.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-reports-one-day-tools.spec.ts" -f students=12
const SITE = String(process.env.FTT_CR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CR_PREVIEW must be a fun-torah-tools-staging address.');
const MAIN_SITE = 'https://fun-torah-tools-staging.web.app';
const CLASS = String(process.env.FTT_CR_CLASS || ''), BOYS_FILE = String(process.env.FTT_CR_BOYS || ''), TOKEN = String(process.env.ACCESS_TOKEN || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_CR_SHOTS || path.join('staging-results', 'class-reports-one-day');
fs.mkdirSync(SHOTS, { recursive: true });
const boys: { id: string; name: string }[] = BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !TOKEN || boys.length < 12 || !owner, 'NOT VERIFIED: needs students=12, the FTT_CR_* variables, ACCESS_TOKEN and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

const NAMES = ['Avi', 'Ben', 'Chaim', 'Dov', 'Eli', 'Fishel', 'Gershon', 'Hillel', 'Itche', 'Koppel', 'Leibel', 'Meir'].map(n => n + ' Fictional');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026/classes/' + CLASS, LIST = WS + '/resources/daily-checklist';
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()), sunday = addDays(today, -new Date(today + 'T12:00:00Z').getUTCDay());
const LAST = [1, 2, 3, 4, 5].map(n => addDays(sunday, n - 7)), [MON, , WED, THU, FRI] = LAST;   // nothing on Sunday or Saturday
const at = (day: string) => Date.parse(day + 'T16:00:00Z'), now = Date.now();
const ITEMS: [string, string, number][] = [['shacharis', 'Shacharis', 1], ['mincha', 'Mincha', 0], ['tanya-lines', 'New Tanya Lines', 1], ['homework', 'Homework', 0], ['tehillim', 'Daily Tehillim', 1]];
async function patch(values: Record<string, unknown>) {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('seed failed ' + r.status);
}
test.beforeAll(async () => {
  const v: Record<string, unknown> = {};
  for (const g of ['daily-checklist', 'chayus-meter', 'posuk-practice-scroll']) v[`${WS}/toolGrants/${g}`] = true;
  v[`${WS}/posukPracticeLimit`] = { startSefer: 'Bereishis', startPerek: 44, startPosuk: 1, endSefer: 'Bereishis', endPerek: 44, endPosuk: 34 };
  ITEMS.forEach(([id, name, star], o) => { v[`${LIST}/config/items/${id}`] = { name, star: !!star, order: o, removed: false }; });
  boys.slice(0, 12).forEach((b, i) => {
    v[`${WS}/members/${b.id}/name`] = NAMES[i]; v[`b3Games/students/${b.id}/profile/name`] = NAMES[i];
    // Avi answered only on Monday; Leibel and Meir never; everyone else every school day, Dov not everything on Friday.
    LAST.forEach((day, n) => {
      if (i > 9 || (i === 0 && day !== MON)) return;
      v[`${LIST}/answers/${day}/${b.id}`] = { name: NAMES[i], t: at(day), items: Object.fromEntries(ITEMS.slice(0, i === 3 && day === FRI ? 3 : 5).map(([id, name, s], o) => [id, { v: (i + n + o) % 4 ? 1 : 0, n: name, s, o }])) };
      const level = 1 + (i * 2 + n) % 9;
      if (day !== FRI || i < 9) v[`studentRewards/chayusDaily/${b.id}/${day}`] = { countedSeconds: 240 + i * 45 + n * 30, countedMs: (240 + i * 45 + n * 30) * 1000, awardedLevel: Math.min(level, 4), updatedAt: at(day) };
    });
    if (i === 1) for (const n of [-14, -7]) v[`${LIST}/answers/${addDays(MON, n)}/${b.id}`] = { name: NAMES[i], t: at(addDays(MON, n)), items: { mincha: { v: 1, n: 'Mincha', s: 0, o: 1 } } };   // older weeks: more than 7 days to choose from
    // Chumash Chidon, all last week: 44:1-4 by the first three boys. 44:1 was graded this week, 44:2 was read again this week.
    if (i < 3) for (let p = 1; p <= 4; p++) {
      const key = `Vayigash_44_${p}`;
      v[`posukPractice/attempts/${b.id}/${key}/zzcr1`] = { timestamp: at(p < 3 ? WED : THU), questionScore: 70 + i * 10 + p * 2 };
      if (p === 1) v[`posukPractice/reviews/${b.id}/${key}`] = { status: 'scored', score: 9, submittedAt: at(WED), gradedAt: now - 60000 };
      if (p === 2) v[`posukPractice/attempts/${b.id}/${key}/zzcr2`] = { timestamp: now - 60000, hebrewScore: 95 };
    }
  });
  await patch(v);
});
test.afterAll(async () => {
  if (!TOKEN || !boys.length) return;
  const v: Record<string, null> = { [LIST]: null };
  boys.slice(0, 12).forEach(b => { for (const k of ['studentRewards/chayusDaily', 'posukPractice/attempts', 'posukPractice/reviews']) v[`${k}/${b.id}`] = null; });
  await patch(v);
});
// The Chayus server answers only the main staging address: a preview passes its call on to that same real server.
async function relay(page: Page) {
  const cors = { 'access-control-allow-origin': new URL(SITE).origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try { const res = await route.fetch({ headers: { ...route.request().headers(), origin: MAIN_SITE } }); await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } }); }
    catch { await route.abort().catch(() => undefined); }
  });
}

test('last week: Checklist and Chayus open on a day with answers, and Chidon keeps every pasuk', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage(), problems: string[] = [];
  page.on('pageerror', e => problems.push(String(e).slice(0, 300)));
  await relay(page);
  await signInAdult(page, owner!, SITE);
  await page.goto(`${SITE}/class-reports/index.html?class=${CLASS}&tool=checklist`, { waitUntil: 'domcontentloaded' });
  const f = page.frameLocator('#view iframe'), LOAD = { timeout: 60000 };
  await expect(page.locator('#fClass')).toHaveValue(CLASS, LOAD);
  const time = (t: string) => page.locator(`#fTime [data-t=${t}]`).click(), status = (s: string) => page.locator(`#fStatus [data-s=${s}]`).click();
  const shot = async (name: string) => { await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const day = (d: string) => f.locator(`[data-report-day="${d}"]`), label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fits = () => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1);
  const pickBoy = async (n: string) => { await page.locator('#boyBtn').click(); await page.locator('#boyList label', { hasText: n }).click(); await page.locator('#boyDone').click(); };

  // Daily Checklist
  const boysShown = f.locator('#grid td.nm:visible');
  await expect(boysShown).toHaveCount(12, LOAD);
  await time('lastweek');
  await expect(day(FRI)).toHaveAttribute('aria-pressed', 'true', LOAD);
  await expect(f.locator('[data-report-day]')).toHaveCount(7);
  await expect(f.locator('[data-report-day].has')).toHaveCount(5);
  await expect(page.locator('#now')).toContainText(label(FRI));
  await expect(f.locator('#summary')).toContainText('9 of 12');
  await expect(f.locator('#grid td.y').first()).toBeVisible();
  await shot('1-checklist-last-week');
  await status('problems');
  await expect(boysShown).toHaveCount(4);   // Avi, Dov, Leibel, Meir
  await shot('2-checklist-only-problems');
  await status('all');
  await day(WED).click();
  await expect(day(WED)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#now')).toContainText(label(WED));
  await expect(f.locator('#summary')).toContainText(WED);
  await pickBoy('Avi Fictional');
  await expect(day(MON), 'one boy: the newest day HE answered').toHaveAttribute('aria-pressed', 'true');
  await expect(boysShown).toHaveCount(1);
  await shot('3-checklist-one-boy');
  await page.locator('#fClear').click();
  await time('today');
  await expect(page.locator('#now')).toContainText(label(today));
  await expect(f.locator('#b3ReportDays')).toBeHidden();
  await time('custom');
  await page.locator('#fFrom').fill(MON); await page.locator('#fTo').fill(WED);
  await expect(day(WED)).toHaveAttribute('aria-pressed', 'true');
  await expect(f.locator('[data-report-day]')).toHaveCount(3);
  await page.locator('#fFrom').fill(addDays(MON, -21)); await page.locator('#fTo').fill(today);
  await expect(f.locator('#b3ReportDays select')).toHaveValue(FRI);
  await expect(f.locator('#b3ReportDays option')).toHaveCount(8);   // two older days, five last week, today
  await shot('4-checklist-a-month');
  expect(await fits(), 'no page scrolling').toBe(true);
  expect(await overlapsAtEverySize(page)).toEqual([]);

  // Chayus Meter
  await page.locator('#fClear').click();
  await time('lastweek');
  if (!(await page.locator('[data-tool=chayus]').isVisible())) await page.locator('#moreBtn').click();
  await page.locator('[data-tool=chayus]').click();
  await expect(day(FRI)).toHaveAttribute('aria-pressed', 'true', LOAD);
  await expect(f.locator('#rows tr:not(.none)')).toHaveCount(8);
  await expect(page.locator('#now')).toContainText(label(FRI));
  await shot('5-chayus-last-week');
  await day(THU).click();
  await expect(f.locator('#rows tr:not(.none)')).toHaveCount(9);
  await status('problems');
  await expect(f.locator('#rows tr:visible')).toHaveCount(3);   // Avi, Leibel, Meir
  await shot('6-chayus-only-problems');
  await status('all');
  expect(await fits(), 'no page scrolling').toBe(true);
  expect(await overlapsAtEverySize(page)).toEqual([]);

  // Chumash Chidon
  await page.locator('[data-tool=chidon]').click();
  const boy = (n: string) => f.locator('.report-student-detail', { hasText: n });
  await expect(boy('Avi Fictional').locator('.report-student-score')).toContainText('4 pesukim', LOAD);
  await expect(boy('Chaim Fictional').locator('.report-student-score')).toContainText('4 pesukim');
  await boy('Avi Fictional').locator('summary').click();
  await expect(boy('Avi Fictional').locator('tbody tr')).toHaveCount(4);
  await shot('7-chidon-last-week');
  await time('week');
  await expect(boy('Avi Fictional').locator('.report-student-score'), 'graded or read again this week is not Chidon work').toContainText('0 pesukim');
  await shot('8-chidon-this-week');
  await time('any');
  await expect(boy('Avi Fictional').locator('.report-student-score')).toContainText('4 pesukim');
  expect(problems, 'no page errors').toEqual([]);
});
