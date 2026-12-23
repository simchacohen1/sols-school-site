import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openUpload } from './class-activities-ui';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Class Reports > Class Activities, end to end on a staging preview: a teacher and three fictional boys in this run's own temporary class.
//   one boy finishes an activity, one stops in the middle, one never opens it -> the teacher sees who, when, how long and the full answers,
//   with the shared filters -> a competition's score stays in the report after the competition is closed.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-activities-report.spec.ts" -f students=3
// Needs the staging classActivities function from this branch.
const SITE = String(process.env.FTT_ACTREPORT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTREPORT_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTREPORT_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_ACTREPORT_SHOTS || path.join('staging-results', 'class-activities-report-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const accounts = ['Test Student A1', 'Test Student A2', 'Test Student A3'].map(n => credentials?.studentAccounts.find(s => s.name === n)).filter(Boolean) as { name: string; passcode: string }[];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

const contexts: BrowserContext[] = [], problems: string[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signIn(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const auth = (window as any).firebase.auth(); await auth.authStateReady?.();
  for (let i = 0; !auth.currentUser && i < 100; i++) await new Promise(r => setTimeout(r, 100)); // the page may have only just opened
  const token = await auth.currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
const game = (page: Page) => page.frameLocator('iframe[sandbox]');
const open = async (page: Page, asTeacher = false) => {
  await page.goto(`${SITE}/class-activities/view.html?id=${ids.main}` + (asTeacher ? '&class=' + CLASS : ''), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('iframe[sandbox]')).toBeAttached({ timeout: 45000 });
  await expect(game(page).locator('#status')).toContainText('Answered', { timeout: 45000 });
};
const ids = { main: '', plain: '' };
let teacher: Page, boys: Page[] = [], boyIds: string[] = [];
const report = () => teacher.frameLocator('#view iframe');
const row = (i: number) => report().locator(`#rows tr[data-boy="${boyIds[i]}"]`);
async function openReport() {
  await teacher.goto(`${SITE}/class-reports/index.html?class=${CLASS}&tool=activities`, { waitUntil: 'domcontentloaded' });
  await expect(report().locator('#rows tbody tr').first()).toBeVisible({ timeout: 60000 });
  await report().locator(`[data-activity="${ids.main}"]`).click();
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || accounts.length < 3 || !teacherAccount, 'NOT VERIFIED: run on GitHub with students=3');

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser);
  teacher.on('pageerror', e => problems.push(String(e).slice(0, 300)));
  await signInAdult(teacher, teacherAccount!, SITE);
  boys = await Promise.all(accounts.map(async a => { const p = await newPage(browser); await signIn(p, a); return p; }));
  boyIds = await Promise.all(boys.map(b => b.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3StudentId as string)));
});
test.afterAll(async () => {
  try {
    if (teacher && ids.main) {
      await teacher.evaluate(async p => { await (window as any).firebase.database().ref(p).update({ scores: null, names: null }).catch(() => undefined); }, `liveScores/b3-2026/${CLASS}/${ids.main}`).catch(() => undefined);
      const mine = await call(teacher, { action: 'mine' });
      for (const a of mine.data.activities || []) if ((a.classIds || []).includes(CLASS)) await call(teacher, { action: 'delete', id: a.id });
    }
  } finally { for (const c of contexts) await c.close(); }
});

test('1. the teacher gives the class two activities', async () => {
  for (const [key, name, file] of [['plain', 'Clicks (never says finished)', 'class-activity-progress.html'], ['main', 'Three questions', 'class-activity-report.html']] as const) {
    await teacher.goto(`${SITE}/class-activities/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
    await openUpload(teacher);
    await expect(teacher.locator('#howText')).toContainText('sols-done');
    await teacher.locator('#title').fill(name);
    await teacher.locator('#file').setInputFiles(path.join(__dirname, 'fixtures', file));
    await teacher.locator('#upload').click();
    await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
    ids[key] = (await call(teacher, { action: 'mine' })).data.activities.find((a: any) => a.name === name && a.classIds.includes(CLASS)).id;
  }
});

test('2. one boy finishes, one stops in the middle, one never opens it', async () => {
  await Promise.all([open(boys[0]), open(boys[1])]);
  await boys[0].waitForTimeout(12000);
  await game(boys[0]).locator('#right').click(); await game(boys[0]).locator('#wrong').click(); await game(boys[0]).locator('#right').click();
  await expect(game(boys[0]).locator('#q')).toHaveText('All done');
  await game(boys[1]).locator('#wrong').click();
  await shot(boys[0], 'boy-finished-activity');
  await Promise.all([boys[0], boys[1]].map(b => b.locator('#back').click()));
  await Promise.all([boys[0], boys[1]].map(b => expect(b).toHaveURL(/class-activities\/(index\.html)?($|\?)/, { timeout: 15000 })));
  const a = (await call(teacher, { action: 'report', classId: CLASS })).data.activities.find((x: any) => x.id === ids.main), one = a.students[boyIds[0]], two = a.students[boyIds[1]];
  expect(one.secs).toBeGreaterThanOrEqual(10); expect(one.secs).toBeLessThan(120);
  expect(one.done).toBeGreaterThan(0); expect(two.done).toBeFalsy(); expect(two.secs).toBeGreaterThanOrEqual(10); expect(a.students[boyIds[2]]).toBeUndefined();
});

test('3. a boy cannot read the report, another boy\'s answers, or the new records', async () => {
  expect((await call(boys[1], { action: 'report', classId: CLASS })).status).toBe(403);
  expect((await call(boys[1], { action: 'answers', classId: CLASS, id: ids.main, studentId: boyIds[0] })).status).toBe(403);
  for (const p of [boys[1], teacher]) expect(await p.evaluate(async c => { try { await (window as any).firebase.database().ref('classActivityUse/b3-2026/' + c).once('value'); return 'read'; } catch { return 'refused'; } }, CLASS)).toBe('refused');
});

test('4. the teacher sees each boy, and his full answers with one click', async () => {
  await openReport();
  await expect(row(0)).toHaveAttribute('data-status', 'done'); await expect(row(1)).toHaveAttribute('data-status', 'part'); await expect(row(2)).toHaveAttribute('data-status', 'none');
  await expect(row(0)).toContainText('under 1 min'); await expect(row(2)).toContainText('Didn’t open');
  await expect(report().locator(`[data-activity="${ids.main}"]`)).toContainText('2 of 3 opened · 1 finished');
  await shot(teacher, 'report-every-boy');
  await row(0).click();
  await expect(report().locator('#answers')).toContainText('Who built the teivah?', { timeout: 30000 });
  await expect(report().locator('#answers')).toContainText('not sure'); await expect(report().locator('#answers')).toContainText('✗ No');
  await expect(report().locator('#facts')).toContainText('Finished');
  await shot(teacher, 'one-boy-full-answers');
  await report().locator('#back').click();
  await row(2).click();
  await expect(report().locator('#answers')).toContainText('He did not open this activity.');
  await report().locator('#back').click();
  await expect(row(0)).toBeVisible();
});

test('5. the shared filters: only problems, one boy, search and dates', async () => {
  await teacher.locator('#fStatus [data-s=problems]').click();
  await expect(row(0)).toHaveCount(0); await expect(row(1)).toBeVisible(); await expect(row(2)).toBeVisible();
  await shot(teacher, 'only-problems');
  await teacher.locator('#fStatus [data-s=all]').click();
  await teacher.locator('#boyBtn').click(); await teacher.locator(`#boyList input[value="${boyIds[0]}"]`).check(); await teacher.locator('#boyDone').click();
  await expect(report().locator('#rows tbody tr')).toHaveCount(2); // his line in both activities
  await shot(teacher, 'one-boy-every-activity');
  await teacher.locator('#fClear').click();
  await teacher.locator('#fText').fill('Three');
  await expect(report().locator('#acts button')).toHaveCount(1);
  await teacher.locator('#fClear').click();
  await expect(report().locator('#acts button')).toHaveCount(2);
  await teacher.locator('#fTime [data-t=lastweek]').click();
  await expect(report().locator('#msg')).toBeVisible();
  await teacher.locator('#fClear').click();
  // An activity that never says "finished": the boy who opened nothing is a problem, and nobody is called unfinished.
  await report().locator(`[data-activity="${ids.plain}"]`).click();
  await expect(report().locator('#sub')).toContainText('does not say when a boy has finished');
});

test('6. a competition score stays in the report after the competition is closed', async () => {
  await open(boys[0]);
  await open(teacher, true);
  await teacher.locator('#compete').click();
  await teacher.locator('#live').getByRole('button', { name: /Start/ }).click();
  await expect(boys[0].locator('#myScore')).toBeVisible({ timeout: 20000 });
  await expect(boys[0].locator('#hold')).toBeHidden({ timeout: 20000 });
  await game(boys[0]).locator('#right').click();
  await expect(boys[0].locator('#myScore')).toContainText('10');
  await expect(teacher.locator('#live .ls-row').first()).toContainText('10', { timeout: 15000 });
  await teacher.locator('#live').getByRole('button', { name: /Stop/ }).click();
  await teacher.locator('#live').getByRole('button', { name: /End|Close/ }).click();
  await expect(teacher.locator('#compete')).toBeVisible({ timeout: 20000 });
  await openReport();
  await expect(row(0)).toContainText('10 points · 1st of 1');
  await shot(teacher, 'competition-score-kept');
});

test('7. it fits the screen and nothing overlaps', async () => {
  expect(await teacher.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1), 'no page scrolling').toBe(true);
  expect(await report().locator('body').evaluate(b => b.scrollHeight <= innerHeight + 1 && b.scrollWidth <= innerWidth + 1), 'no scrolling around the report').toBe(true);
  expect(await overlapsAtEverySize(teacher)).toEqual([]);
  expect(problems, 'no page errors').toEqual([]);
});
