import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage } from './staging-common';

// Student Report "Today" and "Yesterday" on a staging preview, with FRESH fictional boys made for this run (students=5 or more),
// so no shared test boy's history changes. Their activity is written for today and yesterday, then removed.
//   gh workflow run staging-browser-tests.yml ... -f specs="student-report-day-periods.spec.ts" -f students=5
const SITE = String(process.env.FTT_REPORT_DAYS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('staging only');
const SHOTS = process.env.FTT_REPORT_DAYS_SHOTS || path.join('staging-results', 'student-report-days');
fs.mkdirSync(SHOTS, { recursive: true });
const BOYS = process.env.FTT_REPORT_DAYS_BOYS || '';
const TOKEN = process.env.ACCESS_TOKEN || '';
const DBURL = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const teacher = loadCredentials()?.adultAccounts.find(a => a.email.startsWith('teacher.alef@'));
test.skip(!SITE || !BOYS || !TOKEN || !teacher, 'NOT VERIFIED: needs a preview, 5+ fresh boys, a staging database token and the fictional teacher');
test.setTimeout(6 * 60 * 1000);

const patch = async (updates: Record<string, unknown>) => {
  const r = await fetch(`${DBURL}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(updates) });
  if (!r.ok) throw new Error('staging write ' + r.status);
};

test('Today and Yesterday: class table, one boy, CSV and PDF', async ({ page }) => {
  const made = JSON.parse(fs.readFileSync(BOYS, 'utf8')) as { classId: string; boys: { id: string; name: string }[] };
  expect(made.classId).toMatch(/^TEST-.+-STABILITY$/);
  const [a, b, c] = made.boys;
  for (const x of made.boys) expect(x.id).toMatch(/^stab_/);
  const now = Date.now(), day = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ms));
  const yNoon = Date.parse(day(now - 86400000) + 'T17:00:00Z'), old = now - 5 * 86400000, recent = Math.max(now - 60000, Date.parse(day(now) + 'T05:00:01Z'));
  const qs = [{ q: 'Who?', choices: ['Avrohom', 'Lot'], correctIndex: 0 }, { q: 'How many?', choices: ['One', 'Two'], correctIndex: 1 }];
  const quiz = (title: string, when: number) => ({ classId: made.classId, deliveryType: 'anytime', started: true, createdAt: when, startedAt: when, quizSnapshot: { title, questions: qs.map(q => ({ ...q, q: title + ': ' + q.q })) } });
  const ans = (i: number, ok: boolean, when: number) => ({ choiceIndex: ok ? qs[i].correctIndex : 1 - qs[i].correctIndex, correct: ok, submittedAt: when });
  const ev = (posuk: number, when: number) => ({ reviewApplied: true, perek: 18, posuk, createdAt: when });
  const Q = `b3Quiz/classes/${made.classId}`;
  const seed: Record<string, unknown> = {
    [`posukPractice/attempts/${a.id}`]: { perek18_posuk1: { x: { timestamp: recent, hebrewFinalScore: 100 }, y: { timestamp: yNoon, hebrewFinalScore: 60 } }, perek18_posuk2: { x: { timestamp: yNoon, hebrewFinalScore: 80 } } },
    [`posukPractice/attempts/${b.id}`]: { perek18_posuk3: { x: { timestamp: yNoon, hebrewFinalScore: 100 } } },
    [`posukPractice/chazara/events/${a.id}`]: { e1: ev(1, recent), e2: ev(2, recent), e3: ev(1, yNoon) },
    [`posukPractice/chazara/students/${a.id}`]: { goal: 10, reviews: { '18:1': { count: 2, lastAt: recent }, '18:2': { count: 1, lastAt: recent } } },
    [`rashiLetters/progress/${a.id}`]: { currentUnitIndex: 2, lastActive: recent, units: { zayin_letter: { attempts: 10, correct: 9 } } },
    [`rashiLetters/progress/${b.id}`]: { currentUnitIndex: 1, lastActive: yNoon, units: { zayin_letter: { attempts: 8, correct: 4 } } },
    [`rashiLetters/progress/${c.id}`]: { currentUnitIndex: 0, lastActive: old, units: { zayin_letter: { attempts: 5, correct: 5 } } },
    // b = the reported case: 126 minutes and 17 games altogether on the older Shorashim page, nothing for 8 days
    [`posukPractice/shorashimLearning/classes/${made.classId}/students/${b.id}`]: { lastActive: now - 8 * 86400000, totalActiveSeconds: 7560, gamesPlayed: 17, cards: { x: { learnedAt: now - 8 * 86400000 } }, stats: { daily: { [day(now - 8 * 86400000)]: { a: 30, r: 20, s: 900 } } } },
    // a = practises on the new Shorashim page
    [`shorashimPath/b3-2026/${made.classId}/students/${a.id}`]: { profile: { level: 1, lastActive: recent, totalActiveSeconds: 1500 }, daily: { [day(now)]: { planned: 20, done: 20, right: 15, seconds: 600, points: 10 } } },
    [Q]: {
      launches: { tq: quiz('Today Test Quiz', recent), yq: quiz('Yesterday Test Quiz', yNoon) },
      responses: { tq: { [a.id]: { 0: ans(0, true, recent), 1: ans(1, true, recent) } }, yq: { [a.id]: { 0: ans(0, true, yNoon), 1: ans(1, false, yNoon) } } },
      completions: { tq: { [a.id]: { completedAt: recent, correct: 2, total: 2 } }, yq: { [a.id]: { completedAt: yNoon, correct: 1, total: 2 } } },
    },
  };
  await patch(seed);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    const watch = await watchPage(page);
    await signInAdult(page, teacher!, SITE);
    await page.goto(`${SITE}/student-report/index.html?class=${made.classId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#rows .name').first()).toBeVisible({ timeout: 90000 });
    const row = (n: string) => page.locator('#rows tr', { hasText: n });
    const csvOf = async (sel: string) => { const [d] = await Promise.all([page.waitForEvent('download'), page.locator(sel).click()]); return fs.readFileSync((await d.path())!, 'utf8'); };
    const noOverflow = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways page scroll').toBe(true);

    await page.locator('#period').selectOption('today');
    await expect(row(a.name)).toContainText('1 try today');
    await expect(row(a.name)).toContainText('2 chazaras today');
    await expect(row(a.name)).toContainText('✓ Used today');
    await expect(row(b.name)).not.toContainText('Used today');
    await expect(page.locator('#summary')).toContainText('Active today');
    await noOverflow();
    await page.screenshot({ path: path.join(SHOTS, '1-class-today.png') });
    let csv = await csvOf('#csv');
    expect(csv).toContain('Posuk tries (Today – ');

    await page.locator('#period').selectOption('yesterday');
    await expect(row(a.name)).toContainText('2 tries yesterday');
    await expect(row(a.name)).toContainText('Not known yesterday');
    await expect(row(b.name)).toContainText('✓ Used yesterday');
    await noOverflow();
    await page.screenshot({ path: path.join(SHOTS, '2-class-yesterday.png') });
    csv = await csvOf('#csv');
    expect(csv).toContain('Posuk tries (Yesterday – ');

    await page.locator('#period').selectOption('today');
    await page.getByRole('button', { name: a.name }).click();
    await expect(page.locator('.qsec')).toContainText('Today Test Quiz');
    await expect(page.locator('.qsec')).not.toContainText('Yesterday Test Quiz');
    await page.screenshot({ path: path.join(SHOTS, '3-one-boy-today.png'), fullPage: true });
    csv = await csvOf('#studentCsv');
    expect(csv).toContain('Today Test Quiz'); expect(csv).not.toContain('Yesterday Test Quiz');
    const [pdf] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('#quizPdfBtn').click()]);
    const file = path.join(SHOTS, 'one-boy-today-quizzes.pdf'); await pdf.saveAs(file);
    expect(fs.readFileSync(file).subarray(0, 4).toString()).toBe('%PDF');

    await page.locator('#period').selectOption('yesterday');
    await expect(page.locator('.qsec')).toContainText('Yesterday Test Quiz');
    await expect(page.locator('.qsec')).not.toContainText('Today Test Quiz');
    await page.screenshot({ path: path.join(SHOTS, '4-one-boy-yesterday.png'), fullPage: true });
    // Last 7 days: nothing that is all time may look like this week
    await page.locator('#closeBtn').click();
    await page.locator('#period').selectOption('7');
    await expect(row(b.name)).toContainText('tools used last 7 days');
    await noOverflow();
    expect(await page.locator('#classView .tablebox').evaluate(b => b.scrollWidth - b.clientWidth), 'the class table fits without side-scrolling').toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(SHOTS, '5-class-last-7-days.png') });
    const card = page.locator('#report .tool', { hasText: 'Shorashim' });
    await page.getByRole('button', { name: b.name }).click();
    await expect(card).toContainText('Nothing last 7 days');
    await expect(card.locator('.alltime')).toContainText(/All time.*17 games.*126 minutes/);
    await page.screenshot({ path: path.join(SHOTS, '6-reported-case-last-7-days.png'), fullPage: true });
    await page.locator('#closeBtn').click();
    await page.getByRole('button', { name: a.name }).click();
    await expect(card).toContainText('10 minutes of practice last 7 days');
    await page.screenshot({ path: path.join(SHOTS, '7-new-shorashim-page-last-7-days.png'), fullPage: true });
    expect(watch.productionRequests).toEqual([]);
    expect(watch.pageErrors).toEqual([]);
  } finally {
    await patch(Object.fromEntries(Object.keys(seed).map(k => [k, null])));
  }
});
