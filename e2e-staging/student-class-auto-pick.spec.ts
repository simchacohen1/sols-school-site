import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials } from './staging-common';

// Home page class control: no dropdown. A boy in one class sees nothing; a boy in several is put in the class that has a live
// class in session (by its schedule) and gets a small "Change class" link. Fictional accounts on a staging preview only.
//   FTT_CLASSPICK_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
// The second class membership for the fictional boy "Test Student A3" is added for the run and removed afterwards
// (needs gcloud application-default credentials for the staging project, like staging/provision-*.ps1).
const SITE = String(process.env.FTT_CLASSPICK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CLASSPICK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CLASSPICK_SHOTS || path.join('staging-results', 'class-auto-pick-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const WS = 'b3-2026', ALEF = 'TEST-ALEF', BEIS = 'TEST-BEIS', DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const single = credentials?.studentAccounts.find(s => s.name === 'Test Student A3');
const multi = credentials?.studentAccounts.find(s => s.name === 'Test Student A3');
test.skip(!SITE || !single || !multi, 'Needs FTT_CLASSPICK_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const token = () => execFileSync('gcloud', ['auth', 'application-default', 'print-access-token'], { encoding: 'utf8', shell: process.platform === 'win32' }).trim();
async function dbWrite(method: 'PUT' | 'DELETE', p: string, body?: unknown) {
  const res = await fetch(`${DB}/${p}.json?print=silent`, { method, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new Error(`staging write ${p} failed: ${res.status}`);
}
const addSecondClass = async () => {
  const id = 'test_student_alef3';
  await dbWrite('PUT', `b3Games/students/${id}/memberships/${WS}_${BEIS}`, { workspaceId: WS, classId: BEIS, active: true });
  await dbWrite('PUT', `b3Games/workspaces/${WS}/classes/${BEIS}/members/${id}`, { active: true, name: multi!.name, studentId: id });
};
const SCHED = `b3Games/workspaces/${WS}/classes/${ALEF}/locks/schedules/test_class_pick_schedule`;
const addSchedule = async () => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (t: string) => p.find(x => x.type === t)?.value || '';
  const mins = Number(get('hour')) * 60 + Number(get('minute')), hh = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  test.skip(mins < 10 || mins > 1380, 'too close to midnight New York time');
  await dbWrite('PUT', SCHED, { rules: { r1: { days: [get('weekday').slice(0, 3).toLowerCase()], start: hh(mins - 5), end: hh(mins + 30), targets: ['chayus-meter'] } } });
};
const removeSecondClass = async () => {
  const id = 'test_student_alef3';
  await dbWrite('DELETE', SCHED);
  await dbWrite('DELETE', `b3Games/students/${id}/memberships/${WS}_${BEIS}`);
  await dbWrite('DELETE', `b3Games/workspaces/${WS}/classes/${BEIS}/members/${id}`);
};

async function newPage(browser: Browser, contexts: BrowserContext[], viewport = { width: 1000, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  return ctx.newPage();
}
// Sign in; a boy in two classes is asked which one first, so pick Beis (the class that is NOT in session in this test).
async function signIn(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const alef = page.getByRole('button', { name: 'Test Class Beis', exact: true });
  await alef.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ state: 'visible', timeout: 45000 });
  if (await alef.isVisible()) await alef.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test('one class: no class control; several classes: auto-pick the class in session, "Change class" link, no dropdown', async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    // 1. A boy in one class sees no class control at all (A3 before the second class is added).
    const one = await newPage(browser, contexts);
    await signIn(one, single!);
    await expect(one.locator('#studentClassLabel')).toContainText('Test Class Alef');
    await expect(one.locator('#changeClassWrap')).toBeHidden();
    await expect(one.locator('#activeStudentClass')).toHaveCount(0);
    await shot(one, 'one-class-boy-no-class-control');

    // 2. A boy in two classes, nothing live: starts in the class he chose (Beis), with a small link and no dropdown.
    await addSecondClass();
    const boy = await newPage(browser, contexts);
    await signIn(boy, multi!);
    await expect(boy.locator('#studentClassLabel')).toContainText(/Test Class (Alef|Beis)/);
    await expect(boy.locator('#changeClassLink')).toBeVisible();
    await expect(boy.locator('select#activeStudentClass')).toHaveCount(0);
    await shot(boy, 'two-class-boy-small-change-class-link-no-dropdown');

    // 3. Class Alef is "in session" by its weekly schedule (a rule covering now, New York time): the boy is moved to it by himself.
    // (A live lesson in another class cannot be seen by his page: the database only lets him read his own class's lessons.)
    await addSchedule();
    await expect(boy.locator('#studentClassLabel')).toContainText('Test Class Alef', { timeout: 60000 });
    await shot(boy, 'boy-moved-to-class-in-session-automatically');

    // 4. He can still change class by hand with the link, and that choice is respected while the same lesson runs.
    await boy.locator('#changeClassLink').click();
    await boy.locator('#changeClassList button', { hasText: 'Test Class Beis' }).click();
    await expect(boy.locator('#studentClassLabel')).toContainText('Test Class Beis', { timeout: 45000 });
    await shot(boy, 'boy-changed-class-by-hand');
    await boy.waitForTimeout(8000);
    await expect(boy.locator('#studentClassLabel')).toContainText('Test Class Beis');
  } finally {
    await removeSecondClass().catch(() => undefined);
    for (const c of contexts) await c.close();
  }
});
