import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';
import { openMore } from './shorashim-nav';

// Teachers play every tool to show the class (owner, 22 Dec 2026). The class is LOCKED and Shorashim is switched off for it: the
// teacher still gets in everywhere, sees "Teacher demo", and nothing he plays is saved. A boy of the same class stays locked out.
// Run with the workflow "Staging browser tests" (own temporary class, fictional accounts only).
const SITE = String(process.env.FTT_TEACHERDEMO_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TEACHERDEMO_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = process.env.FTT_TEACHERDEMO_CLASS || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const TOKEN = process.env.ACCESS_TOKEN || '', DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const SHOTS = process.env.FTT_TEACHERDEMO_SHOTS || path.join('staging-results', 'teacher-demo-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const teacherAccount = creds?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF'), boy = creds?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !TOKEN || !teacherAccount || !boy, 'NOT VERIFIED: needs the workflow (preview, own class, fictional staging accounts)');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
test.describe.configure({ retries: 0 });

const CLS = `b3Games/workspaces/b3-2026/classes/${CLASS}`;
async function db(method: 'GET' | 'PUT', at: string, body?: unknown) {
  const r = await fetch(`${DB}/${at}.json`, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${at}: ${r.status}`);
  return r.json();
}
test.beforeAll(async () => {
  await db('PUT', `${CLS}/access`, { mode: 'locked' });
  await db('PUT', `${CLS}/toolGrants/shorashim`, false);
  await db('PUT', `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/itemAccess/defaultOn`, null);
});
async function newPage(browser: Browser) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' })).newPage();
  page.on('dialog', d => { d.accept().catch(() => undefined); });
  return page;
}
// The Homework page refuses unknown preview addresses (assignment-center/staging-guard.js). As in home-saved-signin.spec.ts: only in this
// test browser, only this preview is let through; the page still insists on the staging project.
async function teacherPage(browser: Browser) {
  const p = await newPage(browser), mine = JSON.stringify(new URL(SITE || 'https://x.invalid').hostname);
  await p.context().route(/assignment-center\/staging-guard\.js/, async route => {
    const r = await route.fetch(), body = await r.text();
    if (!body.includes('var hostOk = ')) throw new Error('staging-guard.js changed');
    await route.fulfill({ response: r, body: body.replace('var hostOk = ', () => 'var hostOk = host === ' + mine + ' || ') });
  });
  await p.context().route(/assignment-center\/homework-common\.js/, async route => {
    const r = await route.fetch(), body = await r.text();
    if (!body.includes('(host === STAGING_HOST ||')) throw new Error('homework-common.js changed');
    await route.fulfill({ response: r, body: body.replace('(host === STAGING_HOST ||', () => '(host === ' + mine + ' || host === STAGING_HOST ||') });
  });
  await signInAdult(p, teacherAccount!, SITE);
  return p;
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
async function open(page: Page, at: string) {
  await page.goto(`${SITE}/${at}${at.includes('?') ? '&' : '?'}class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3TeacherDemoTag'), at + ': the tag shows, so the teacher is in').toBeVisible({ timeout: 45000 });
  await expect(page.locator('#b3TeacherDemoTag')).toHaveCount(1);
  await expect(page.locator('#b3GateTitle'), at + ': no "closed" cover').toHaveCount(0);
}

const TOOLS = ['shorashim/revamp/index.html', 'chazara-cycle/index.html', 'record_pesukim/student.html', 'record-mishnayos/student.html', 'rashi-letters/student.html', 'gematria/index.html', 'yiddish/index.html',
  'weekly-quiz/index.html', 'weekly-quiz/practice.html', 'game-show/player.html', 'assignment-center/student.html', 'my-island/index.html', 'student-rewards/student.html', 'daily-checklist/index.html',
  'halacha/index.html', 'sefer-hamitzvos/index.html', 'word-bank/index.html', 'class-activities/index.html', 'chayus-meter/index.html', 'mishnayos/student.html', 'multiplayer/index.html', 'multiplayer/playground.html', 'multiplayer/ice.html'];
for (const half of [0, 1]) test(`a teacher gets into every tool of a locked class, with the tag and nothing overlapping (${half + 1}/2)`, async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  const page = await teacherPage(browser), problems: string[] = [];
  for (const at of TOOLS.filter((_, i) => i % 2 === half)) {
    try {
      await open(page, at);
      await page.waitForTimeout(2500);
      if (at.startsWith('student-rewards')) await expect(page.locator('#loginView'), 'Rewards opens as a preview').toBeHidden({ timeout: 30000 });
      if (at.startsWith('student-rewards')) expect(await page.locator('.studentbalance').first().evaluate(b => b.getBoundingClientRect().right <= innerWidth), 'the points box is not cut off').toBe(true);
      if (at.startsWith('assignment-center')) await expect(page.locator('[data-assignment-card="demo-1"]'), 'sample homework shows').toBeVisible({ timeout: 30000 });
      const text = await page.locator('body').innerText();
      const blocked = /Students use this page|Please sign in first|for students only|is not enabled for|Your saved sign-in expired|Choose a valid class/i.exec(text);
      if (blocked) problems.push(`${at}: says "${blocked[0]}"`);
      await shot(page, 'tool-' + at.replace(/\/(index|student)\.html$/, '').replace(/[^a-z0-9]+/gi, '-'));
      const tag = (await overlapsAtEverySize(page)).filter(o => /Teacher ?demo/i.test(o));
      if (tag.length) problems.push(`${at}: ${tag.join(' | ')}`);
    } catch (e) { await shot(page, 'FAILED-' + at.replace(/[^a-z0-9]+/gi, '-')); problems.push(`${at}: ${String((e as Error).message).split('\n')[0]}`); }
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

test('Shorashim: a teacher plays a round and not one thing is saved in the class', async ({ browser }) => {
  test.setTimeout(4 * 60 * 1000);
  const at = `shorashimPath/b3-2026/${CLASS}/students`, before = await db('GET', at);
  const page = await teacherPage(browser);
  await open(page, 'shorashim/revamp/index.html');
  await expect(page.locator('#v-home')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#who')).toHaveText('Teacher demo');
  await shot(page, 'shorashim-1-home');
  await openMore(page); const shoresh = page.locator('#shoreshBtn');   // (hidden when the class's list has no word with a shoresh)
  if (await shoresh.isVisible()) await expect(shoresh, 'open for a teacher at once').not.toHaveClass(/locked/);
  await page.locator('#moreBack').click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#v-home')).toBeHidden({ timeout: 20000 });
  for (let i = 0; i < 12; i++) {   // play whatever it asks: press what can be pressed
    const b = page.locator('#v-q button:visible:enabled, #v-meet button:visible:enabled, #v-intro button:visible:enabled').first();
    if (await b.isVisible().catch(() => false)) await b.click().catch(() => undefined);
    await page.waitForTimeout(900);
  }
  await shot(page, 'shorashim-2-playing');
  await expect(page.locator('#v-blocked')).toBeHidden();
  expect(await db('GET', at)).toEqual(before);
});

test('Homework: sample homework can be handed in, and the homework service never hears of it', async ({ browser }) => {
  test.setTimeout(3 * 60 * 1000);
  const page = await teacherPage(browser), calls: string[] = [];
  page.on('request', r => { if (/\/homeworkPortal/.test(r.url())) calls.push(r.method()); });
  await open(page, 'assignment-center/student.html');
  const card = page.locator('[data-assignment-card="demo-1"]');
  await expect(card).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot(page, 'homework-1-list');
  await card.locator('summary').first().click();
  await card.locator('textarea').last().fill('I finished it');
  await card.getByRole('button', { name: 'Hand In Homework' }).click();
  await expect(page.getByText('is handed in').first()).toBeVisible();
  await shot(page, 'homework-2-handed-in');
  expect(calls).toEqual([]);
});

test('Game Show: the teacher buzzes on his own screen; the class game does not change', async ({ browser }) => {
  test.setTimeout(3 * 60 * 1000);
  const live = `questionSets/classes/${CLASS}/live`;
  await db('PUT', `questionSets/classes/${CLASS}/set`, { title: 'Demo', questions: [{ q: 'How many days are in a week?', choices: ['7', '6', '8', '5'], correct: 0, a: '7' }] });
  await db('PUT', live, { qIndex: 0, roundActive: true, multipleChoice: true, hostSeenAt: Date.now(), buzzOpenAt: Date.now(), buzzUnlockAt: 0, scores: { 'Test Boy': 3 } });
  const before = await db('GET', live), page = await teacherPage(browser), calls: string[] = [];
  page.on('request', r => { if (/gameShowStudentAction/.test(r.url())) calls.push(r.url()); });
  await open(page, 'game-show/player.html');
  await expect(page.locator('#scoreboardRows')).toContainText('Test Boy', { timeout: 30000 });
  await expect(page.locator('#buzzBtn')).toBeEnabled({ timeout: 30000 });
  await page.locator('#buzzBtn').click();
  await expect(page.locator('#status')).toContainText("You're first");
  // The answer choices open for him after his buzz: his tap stays on his own screen too.
  await page.locator('#choiceButtons button').first().click({ timeout: 3000 });
  await expect(page.locator('#answerFeedback')).toContainText('Teacher demo', { timeout: 2000 });
  await shot(page, 'game-show-buzzed');
  await expect(page.locator('#buzzBtn'), 'he can buzz again').toBeEnabled({ timeout: 15000 });
  expect(await db('GET', live)).toEqual(before);
  expect(calls).toEqual([]);
});

test('▶ Play on a teacher page opens the boys\' page of that tool', async ({ browser }) => {
  test.setTimeout(3 * 60 * 1000);
  const page = await teacherPage(browser);
  await page.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const link = page.locator('#fttPlayDemo');
  await expect(link).toBeVisible({ timeout: 45000 });
  await expect(link).toHaveAttribute('href', new RegExp(`/shorashim/revamp/index\\.html\\?class=${CLASS}$`));
  await shot(page, 'play-link');
  const bad = (await overlapsAtEverySize(page)).filter(o => /▶ Play|fttPlayDemo/.test(o));
  expect(bad, bad.join('\n')).toEqual([]);
});

test('a boy of the same class is still locked out', async ({ browser }) => {
  test.setTimeout(4 * 60 * 1000);
  const name = (await db('GET', `${CLS}/name`)) as string, page = await newPage(browser);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name, exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.goto(`${SITE}/gematria/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3GateTitle')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#b3TeacherDemoTag')).toHaveCount(0);
  await shot(page, 'boy-still-locked');
});
