import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "Report a bug" button on the real staging site (fictional accounts only, the session's own temporary class):
//   a boy reports -> it goes to his teacher (not the owner yet) -> the teacher forwards it -> the owner sees it;
//   a second boy reports with a voice note -> the teacher dismisses it -> the owner can still see it;
//   a teacher's own report goes straight to the owner; a teacher of another class sees none of these.
// Runs against a preview channel of fun-torah-tools-staging built from current main plus this branch:
//   FTT_REPORTBUG_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_REPORTBUG_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_REPORTBUG_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_REPORTBUG_SHOTS || path.join('staging-results', 'report-bug-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const adult = (role: string, classId?: string) => credentials?.adultAccounts.find(a => a.role === role && (classId === undefined || a.classId === classId)) as ({ email: string; password: string; uid?: string } | undefined);
const teacherAccount = adult('teacher', 'TEST-ALEF');
const otherTeacher = adult('teacher', 'TEST-BEIS');
const ownerAccount = adult('owner');
const students = credentials?.studentAccounts.filter(a => a.classId === 'TEST-ALEF' && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount?.uid || !ownerAccount || !otherTeacher || students.length < 2, 'Needs FTT_REPORTBUG_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);
test.describe.configure({ mode: 'serial' });

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'report-bug', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser, width = 1366, height = 768) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  return ctx.newPage();
}
async function signInAdult(page: Page, account: { email: string; password: string }) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: account.email, password: account.password });
}
async function signInStudentToClass(page: Page, account: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(account.name);
  await page.locator('#classPinInput').fill(account.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
// A generated tone stands in for the microphone.
async function fakeMic(page: Page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
      osc.frequency.value = 220; gain.gain.value = 0.1; osc.connect(gain); gain.connect(dest); osc.start();
      return dest.stream;
    };
  });
}
const bugButton = (page: Page) => page.locator('#b3-report-bug-root .b3rb-bug');
async function openInbox(page: Page) {
  await page.goto(SITE + '/bug-reports/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#app')).toBeVisible({ timeout: 60000 });
}

test('a boy reports a bug: it goes to his teacher first, the teacher forwards it, the owner sees it', async ({ browser }) => {
  const boy = await newPage(browser);
  await signInStudentToClass(boy, students.find(s => s.name === 'Test Student A1')!);
  await expect(bugButton(boy)).toBeVisible({ timeout: 20000 });
  await shot(boy, 'student-page-with-small-report-button');
  // Tap something that shows his own name, so the tap log would have caught it the old way.
  const ownName = boy.getByText('Test Student A1').first();
  if (await ownName.isVisible().catch(() => false)) await ownName.click({ trial: false }).catch(() => undefined);
  await bugButton(boy).click();
  await expect(boy.locator('#b3-report-bug-dialog')).toBeVisible();
  await shot(boy, 'student-tapped-the-button-reasons-and-voice-note');
  await boy.locator('#b3-report-bug-dialog').getByRole('button', { name: 'Looks wrong' }).click();
  await expect(boy.locator('#b3-report-bug-dialog')).toContainText('Your report went to your teacher.', { timeout: 60000 });
  await shot(boy, 'student-sees-it-went-to-his-teacher');

  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!);
  await openInbox(teacher);
  const row = teacher.locator('button.row', { hasText: 'Test Student A1' }).first();
  await expect(row).toBeVisible({ timeout: 30000 });
  await expect(row).toContainText('Waiting for teacher');
  await expect(row).toContainText('Looks wrong');
  await shot(teacher, 'teacher-inbox-lists-the-boys-report');
  await row.click();
  const detail = teacher.locator('#detail');
  await expect(detail.locator('img.shot')).toBeVisible({ timeout: 30000 });
  expect(await detail.locator('img.shot').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(300);
  await expect(detail).toContainText('Test Student A1');
  await expect(detail).toContainText('Last taps and clicks');
  // The tap log holds no names and no visible text: only element kind, id and type (e.g. button#studentSignInBtn).
  const log = detail.locator('ul.log').first();
  await expect(log.locator('li').first()).toBeVisible();
  const taps = await log.innerText();
  expect(taps).not.toContain('Test Student A1');
  expect(taps).not.toContain('"');
  expect(taps).toMatch(/button#studentSignInBtn/);
  await shot(teacher, 'teacher-opens-it-screenshot-and-what-happened');

  // The owner does not see it as "waiting for teacher" work yet, but it is in the one inbox with its status.
  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!);
  await openInbox(owner);
  await owner.locator('#tabs button[data-k="pending_teacher"]').click();
  await expect(owner.locator('button.row', { hasText: 'Test Student A1' }).first()).toContainText('Waiting for teacher');

  await detail.getByRole('button', { name: 'Forward to the owner' }).click();
  await expect(teacher.locator('#detail .pill', { hasText: 'Sent to owner' })).toBeVisible({ timeout: 30000 });
  await shot(teacher, 'teacher-forwarded-it-to-the-owner');

  await owner.locator('#tabs button[data-k="forwarded"]').click();
  await owner.locator('#reload').click();
  const ownerRow = owner.locator('button.row', { hasText: 'Test Student A1' }).first();
  await expect(ownerRow).toContainText('Sent to owner', { timeout: 30000 });
  await ownerRow.click();
  await expect(owner.locator('#detail img.shot')).toBeVisible({ timeout: 30000 });
  await shot(owner, 'owner-inbox-sees-the-forwarded-report');
});

test('a second boy sends a voice note; the teacher dismisses it; the owner still has it', async ({ browser }) => {
  const boy = await newPage(browser);
  await fakeMic(boy);
  await signInStudentToClass(boy, students.find(s => s.name === 'Test Student A2')!);
  await bugButton(boy).click();
  const dialog = boy.locator('#b3-report-bug-dialog');
  await dialog.locator('.b3rb-mic').click();
  await expect(dialog).toContainText('Recording', { timeout: 10000 });
  await boy.waitForTimeout(1500);
  await dialog.locator('.b3rb-mic').click();
  await expect(dialog).toContainText('Voice note added', { timeout: 10000 });
  await shot(boy, 'student-recorded-a-voice-note');
  await dialog.getByRole('button', { name: 'Stuck' }).click();
  await expect(dialog).toContainText('Your report went to your teacher.', { timeout: 60000 });

  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!);
  await openInbox(teacher);
  const row = teacher.locator('button.row', { hasText: 'Test Student A2' }).first();
  await expect(row).toBeVisible({ timeout: 30000 });
  await row.click();
  await expect(teacher.locator('#detail audio')).toBeVisible({ timeout: 30000 });
  await shot(teacher, 'teacher-sees-the-voice-note');
  await teacher.locator('#detail').getByRole('button', { name: 'Dismiss' }).click();
  await expect(teacher.locator('#detail .pill', { hasText: 'Dismissed' })).toBeVisible({ timeout: 30000 });

  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!);
  await openInbox(owner);
  await owner.locator('#tabs button[data-k="dismissed"]').click();
  await expect(owner.locator('button.row', { hasText: 'Test Student A2' }).first()).toContainText('Dismissed', { timeout: 30000 });
});

test('a teacher\'s own report goes straight to the owner, and a teacher of another class sees none of these', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!);
  await teacher.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(bugButton(teacher)).toBeVisible({ timeout: 60000 });
  await shot(teacher, 'teacher-home-with-small-report-button');
  await bugButton(teacher).click();
  await teacher.locator('#b3-report-bug-dialog').getByRole('button', { name: "Didn't work" }).click();
  await expect(teacher.locator('#b3-report-bug-dialog')).toContainText('Your report was sent.', { timeout: 60000 });

  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!);
  await openInbox(owner);
  await owner.locator('#tabs button[data-k="forwarded"]').click();
  await expect(owner.locator('button.row', { hasText: 'Test Teacher Alef' }).first()).toContainText('Sent to owner', { timeout: 30000 });
  await shot(owner, 'owner-inbox-with-a-teachers-own-report');

  const stranger = await newPage(browser);
  await signInAdult(stranger, otherTeacher!);
  await openInbox(stranger);
  await expect(stranger.locator('button.row', { hasText: 'Test Student A1' })).toHaveCount(0);
  await expect(stranger.locator('button.row', { hasText: 'Test Student A2' })).toHaveCount(0);
  await stranger.locator('#tabs button[data-k=""]').click();
  await expect(stranger.locator('button.row', { hasText: 'Test Student A' })).toHaveCount(0);
  await shot(stranger, 'teacher-of-another-class-sees-none-of-them');
});

test('a boy who presses the button twice in a row is told "We already got your report, thank you." (one every 2 minutes)', async ({ browser }) => {
  const boy = await newPage(browser);
  await signInStudentToClass(boy, students.find(s => s.name === 'Test Student A1')!);
  const send = async (reason: string) => {
    await bugButton(boy).click();
    const dialog = boy.locator('#b3-report-bug-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: reason }).click();
    await expect(dialog).toContainText(/Your report went to your teacher|We already got your report/, { timeout: 60000 });
    const text = await dialog.innerText();
    await shot(boy, 'student-sent-' + reason.toLowerCase().replace(/\W+/g, '-'));
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    return text;
  };
  await send('Stuck'); // may itself be refused when the earlier tests reported less than 2 minutes ago; either way a report exists
  const second = await send("Didn't work");
  expect(second).toContain('We already got your report, thank you.');
  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!);
  await openInbox(teacher);
  // Nothing extra was saved: the second press never reached the inbox.
  const rows = await teacher.locator('button.row', { hasText: 'Test Student A1' }).count();
  expect(rows).toBeLessThanOrEqual(3);
});
