import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Work Timer is the owner's own client time tracker, NOT a student tool (PR "Work Timer is teacher-only").
// - The teacher's 🔒 "What can the boys use?" panel has no Work Timer in Student tools.
// - A boy can never open the page, even when the class record says it is open (written straight to the database).
// - The teacher still opens it.
// Runs on GitHub Actions ("Staging browser tests"), which gives FTT_WORKTIMER_PREVIEW / _CLASS / _SHOTS and a temporary class
// with the fictional boy A1 and the fictional TEST-ALEF teacher. Never live, never real students.
const SITE = String(process.env.FTT_WORKTIMER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WORKTIMER_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_WORKTIMER_CLASS || '');
const SHOTS = process.env.FTT_WORKTIMER_SHOTS || path.join('staging-results', 'work-timer-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');

test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_WORKTIMER_PREVIEW, FTT_WORKTIMER_CLASS and the fictional staging credentials');

const contexts: BrowserContext[] = [];
let teacher: Page, kid: Page;
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test.beforeAll(async ({ browser }) => {
  for (const size of [{ width: 1366, height: 768 }, { width: 1100, height: 800 }]) contexts.push(await browser.newContext({ viewport: size }));
  teacher = await contexts[0].newPage();
  kid = await contexts[1].newPage();
  await signInAdult(teacher, teacherAccount!, SITE);
  await kid.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(kid.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await kid.locator('#studentNameInput').fill(boy!.name);
  await kid.locator('#classPinInput').fill(boy!.passcode);
  await kid.locator('#studentSignInBtn').click();
  const pick = kid.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(kid.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(kid.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => { for (const c of contexts) await c.close(); });

test('1. the teacher\'s 🔒 panel has no Work Timer in Student tools', async () => {
  await teacher.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  await expect(dialog).toBeVisible({ timeout: 30000 });
  await expect(dialog.locator('h3[data-section="tool"]')).toContainText('Student tools');
  await expect(dialog.locator('[data-switch="halacha"]')).toBeVisible();
  await expect(dialog.locator('[data-switch="work-timer"]')).toHaveCount(0);
  await expect(dialog).not.toContainText('Work Timer');
  await shot(teacher, '01-teacher-panel-student-tools-without-work-timer');
  await dialog.locator('#chooserCloseBtn').click();
});

test('2. a boy cannot open Work Timer, even when the class record says it is open', async () => {
  // Write "open for an hour" straight into the class record, the way an old panel could have.
  await teacher.evaluate(async (cls) => {
    const db = (window as any).firebase.database();
    await db.ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/work-timer').set(Date.now() + 3600000);
  }, CLASS);
  await kid.goto(`${SITE}/work-timer/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(kid.getByText('This is a teacher tool')).toBeVisible({ timeout: 30000 });
  await shot(kid, '02-boy-work-timer-teacher-tool-screen');
  await kid.goto(`${SITE}/work_timer_v4/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(kid.getByText('This is a teacher tool')).toBeVisible({ timeout: 30000 });
  await teacher.evaluate(async (cls) => {
    await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/work-timer').remove();
  }, CLASS);
});

test('3. the teacher still opens Work Timer', async () => {
  await teacher.goto(`${SITE}/work-timer/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.getByRole('heading', { name: 'Work Timer' })).toBeVisible({ timeout: 30000 });
  await expect(teacher.getByText('This is a teacher tool')).toHaveCount(0);
  await shot(teacher, '03-teacher-work-timer-opens');
});
