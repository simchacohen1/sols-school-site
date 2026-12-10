import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { menuAction, openUpload } from './class-activities-ui';

// Class Activities saved progress: a sample activity counts clicks, saves through the sols-ready / sols-load / sols-save
// messages, and comes back after a refresh. Teacher resets one boy / the class; replace keeps progress unless "Reset progress";
// delete removes it. Runs on a staging preview channel with the fictional accounts and the session's OWN temporary class only.
//   FTT_ACTIVITIES_PREVIEW = the preview address, FTT_ACTIVITIES_CLASS = the temporary class id (TEST-...),
//   FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
// Needs the staging database rules to contain classActivityProgress (HIGH RISK rules PR) and the staging classActivities function
// with the progress / resetProgress actions. Run it through: node scripts/pw-lock.cjs run <session> -- <playwright command>
const SITE = String(process.env.FTT_ACTIVITIES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTIVITIES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTIVITIES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_ACTIVITIES_SHOTS || path.join('staging-results', 'class-activities-progress-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
// Two boys: the TEST-ALEF boy and the TEST-BEIS boy (the run puts both in the temporary class: students=test_student_alef,test_student_beis).
const aleph = [credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF'), credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS')].filter(Boolean) as { name: string; passcode: string; classId: string }[];
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-progress.html');
const TITLE = 'Progress sample activity';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function signInStudent(page: Page, student: { name: string; passcode: string }, classLabel: string) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: classLabel });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
// What is stored for this boy right now (read with his own sign-in, the only way the rules allow).
const stored = (page: Page, id: string) => page.evaluate(async activity => {
  const fb = (window as any).firebase;
  const claims = (await fb.auth().currentUser.getIdTokenResult()).claims;
  const snap = await fb.database().ref('classActivityProgress/b3-2026/' + claims.b3ClassId + '/' + activity + '/' + claims.b3StudentId).once('value');
  const v = snap.val();
  return v && typeof v.state === 'string' ? JSON.parse(v.state) : null;
}, id);

let boy1: Page, boy2: Page, teacher: Page;
let activityId = '';
let ownClassId = '';

test.describe.configure({ mode: 'serial' });
test.setTimeout(3 * 60 * 1000);
test.skip(!SITE || !CLASS || aleph.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_ACTIVITIES_PREVIEW, FTT_ACTIVITIES_CLASS and the fictional staging credentials (two students) to run this');

test.beforeAll(async ({ browser }) => {
  // Class Activities needs the Class Access grant for the class. Our own temporary class gets it from the fictional owner account (the rules let the owner write the class).
  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.evaluate(c => (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/class-activities').set(true), CLASS);
  boy1 = await newPage(browser); boy2 = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(boy1, aleph[0], CLASS_LABEL);
  await signInStudent(boy2, aleph[1], CLASS_LABEL);
  await signInAdult(teacher, teacherAccount!, SITE);
  const mine = await call(teacher, { action: 'mine' });
  for (const a of mine.data.activities || []) if (a.name === TITLE) await call(teacher, { action: 'delete', id: a.id });
});
test.afterAll(async () => {
  try { if (activityId) await call(teacher, { action: 'delete', id: activityId }); } catch { /* already gone */ }
  for (const c of contexts) await c.close();
});

async function openActivity(page: Page) {
  // The tool gate reads the class record when the page starts; if the fresh grant has not reached it yet, load again (up to 4 times).
  for (let i = 0; i < 4; i++) {
    await page.goto(SITE + '/class-activities/view.html?id=' + activityId, { waitUntil: 'domcontentloaded' });
    if (await page.locator('iframe').first().waitFor({ timeout: 15000 }).then(() => true, () => false)) break;
    await page.waitForTimeout(3000);
  }
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('#status')).not.toHaveText('starting', { timeout: 45000 });
  return frame;
}
async function clickTimes(page: Page, times: number) {
  const frame = page.frameLocator('iframe');
  for (let i = 0; i < times; i++) await frame.locator('#count').click();
}
const teacherRow = () => teacher.locator('#list .row', { hasText: TITLE });
async function teacherPage() {
  await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
}

test('teacher page shows the how-to note with the exact message format', async () => {
  await teacherPage();
  await openUpload(teacher);
  await teacher.locator('#how summary').click();
  const text = await teacher.locator('#howText').innerText();
  for (const m of ['{ type: "sols-ready" }', 'type === "sols-load"', '{ type: "sols-save", state: myProgress }', '100 KB']) expect(text).toContain(m);
  await shot(teacher, 'teacher-how-to-note');
});

test('teacher uploads the sample activity for the temporary class', async () => {
  await teacherPage();
  await openUpload(teacher);
  await teacher.locator('#title').fill(TITLE);
  await teacher.locator('#file').setInputFiles(FIXTURE);
  await teacher.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
  await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  activityId = (await teacherRow().getAttribute('data-id')) || '';
  expect(activityId).toMatch(/^ad_[a-z0-9]{16}$/);
  ownClassId = (await boy1.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3ClassId)) as string;
  expect(ownClassId).toBeTruthy();
});

test('a boy opens it fresh, clicks three times, refreshes, and comes back where he stopped (sandbox still locked)', async () => {
  const frame = await openActivity(boy1);
  await expect(frame.locator('#status')).toHaveText('fresh');
  const sandbox = await boy1.locator('iframe').getAttribute('sandbox');
  expect(sandbox).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
  await clickTimes(boy1, 3);
  await expect(frame.locator('#count')).toHaveText('Clicks: 3');
  await shot(boy1, 'boy1-three-clicks');
  await expect.poll(() => stored(boy1, activityId), { timeout: 20000 }).toEqual({ clicks: 3 }); // debounced save reached the database
  await boy1.reload({ waitUntil: 'domcontentloaded' });
  const again = boy1.frameLocator('iframe');
  await expect(again.locator('#status')).toHaveText('restored', { timeout: 45000 });
  await expect(again.locator('#count')).toHaveText('Clicks: 3');
  await shot(boy1, 'boy1-after-refresh-restored-3');
});

test('progress is per boy: the second boy starts fresh and does not touch the first', async () => {
  const frame = await openActivity(boy2);
  await expect(frame.locator('#status')).toHaveText('fresh');
  await clickTimes(boy2, 1);
  await expect.poll(() => stored(boy2, activityId), { timeout: 20000 }).toEqual({ clicks: 1 });
  expect(await stored(boy1, activityId)).toEqual({ clicks: 3 });
  await shot(boy2, 'boy2-own-progress');
});

test('a message from the page itself (not the activity frame) cannot write progress', async () => {
  await boy1.evaluate(() => window.postMessage({ type: 'sols-save', state: { clicks: 999 } }, '*'));
  await boy1.waitForTimeout(3000);
  expect(await stored(boy1, activityId)).toEqual({ clicks: 3 });
});

test('a save over 100 KB is refused with a console warning and the old progress stays', async () => {
  const warnings: string[] = [];
  boy1.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  await openActivity(boy1);
  const frame = boy1.frames().find(f => f !== boy1.mainFrame() && /apps/.test(f.url()))!;
  await frame.evaluate(() => window.parent.postMessage({ type: 'sols-save', state: { big: 'x'.repeat(110 * 1024) } }, '*'));
  await expect.poll(() => warnings.some(w => /100 KB/.test(w)), { timeout: 10000 }).toBe(true);
  expect(await stored(boy1, activityId)).toEqual({ clicks: 3 });
});

test('teacher sees who saved progress and resets one boy; the other keeps his', async () => {
  await teacherPage();
  await menuAction(teacher, teacherRow(), 'Saved progress');
  const panel = teacher.locator('.reset');
  await expect(panel.locator('.who')).toHaveCount(2, { timeout: 30000 });
  await shot(teacher, 'teacher-saved-progress-list');
  await panel.locator('.who').first().getByRole('button', { name: /^Reset / }).click();
  await expect(panel.locator('.who')).toHaveCount(1, { timeout: 30000 });
  await shot(teacher, 'teacher-reset-one-boy');
});

test('after the reset the boy starts fresh; the other boy still comes back', async () => {
  const results = [await stored(boy1, activityId), await stored(boy2, activityId)];
  expect(results.filter(r => r === null)).toHaveLength(1); // exactly one boy was reset
  expect(results.filter(r => r !== null)).toHaveLength(1);
});

test('replacing the file keeps progress; "Reset progress" clears the whole class', async () => {
  const remaining = (await stored(boy1, activityId)) ? boy1 : boy2;
  const before = await stored(remaining, activityId);
  await teacherPage();
  // Replace without the tick: progress stays.
  await menuAction(teacher, teacherRow(), 'Replace file');
  await teacher.locator('#replaceFile').setInputFiles(FIXTURE);
  await expect(teacherRow()).toContainText('version 2', { timeout: 45000 });
  expect(await stored(remaining, activityId)).toEqual(before);
  // Replace with "Reset progress" ticked: everyone starts again.
  await menuAction(teacher, teacherRow(), 'Replace file');
  await teacher.getByLabel('Reset progress when replacing').check();
  await teacher.locator('#replaceFile').setInputFiles(FIXTURE);
  await expect(teacherRow()).toContainText('version 3', { timeout: 45000 });
  await expect.poll(() => stored(remaining, activityId), { timeout: 20000 }).toBeNull();
  await shot(teacher, 'teacher-replaced-with-reset');
});

test('whole-class reset, then deleting the activity deletes every boy\'s progress', async () => {
  const frame = await openActivity(boy1);
  await clickTimes(boy1, 2);
  await expect.poll(() => stored(boy1, activityId), { timeout: 20000 }).toEqual({ clicks: 2 });
  await teacherPage();
  await menuAction(teacher, teacherRow(), 'Saved progress');
  await teacher.locator('.reset').getByRole('button', { name: 'Reset the whole class' }).click();
  await expect.poll(() => stored(boy1, activityId), { timeout: 20000 }).toBeNull();
  // Save again, then delete the activity: the progress goes with it.
  await openActivity(boy1);
  await clickTimes(boy1, 1);
  await expect.poll(() => stored(boy1, activityId), { timeout: 20000 }).toEqual({ clicks: 1 });
  await teacherPage();
  await menuAction(teacher, teacherRow(), 'Delete');
  await expect(teacherRow()).toHaveCount(0, { timeout: 30000 });
  await expect.poll(() => stored(boy1, activityId), { timeout: 20000 }).toBeNull();
  activityId = '';
  void frame;
  await shot(teacher, 'teacher-activity-deleted');
});
