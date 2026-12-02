import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// A WebRTC error on the TEACHER's page while the class is open (for example a late connection candidate for a student who just
// rejoined) must never show the student-facing red banner "The browser could not connect to the teacher. Ask the school to allow
// WebRTC connections." The class keeps working and the student stays connected.
// Runs on a preview channel of fun-torah-tools-staging, in the session's OWN temporary class (scripts/staging-test-class.mjs).
//   FTT_RTCBANNER_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_RTCBANNER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_RTCBANNER_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_RTCBANNER_SHOTS || path.join('staging-results', 'webrtc-banner-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !studentAccount, 'Needs FTT_RTCBANNER_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();

test.beforeAll(() => {
  CLASS = helper('create', '--name', 'rtc-banner', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!;
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser, width: number, height: number) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

test('a WebRTC error on the teacher page during an open class shows no red banner and the student stays connected', async ({ browser }) => {
  const teacher = await newPage(browser, 1400, 900);
  const student = await newPage(browser, 1100, 850);

  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });

  await student.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(student.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await student.locator('#studentNameInput').fill(studentAccount!.name);
  await student.locator('#classPinInput').fill(studentAccount!.passcode);
  await student.locator('#studentSignInBtn').click();
  const pick = student.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(student.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(student.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 120000 });
  await shot(teacher, 'teacher-class-open-student-joined-before-error');

  // Make the teacher's connection library report the same error the live class hit.
  await teacher.evaluate(() => { (window as any).eval("peer.emit('error', Object.assign(new Error('Failed to execute addIceCandidate'), { type: 'webrtc' }))"); });
  await teacher.waitForTimeout(1500);
  const banner = teacher.locator('#error');
  await expect(banner).toBeHidden();
  expect(await banner.textContent()).not.toContain('WebRTC');
  await expect(teacher.getByText(/ask the school to allow WebRTC/i)).toHaveCount(0);
  await shot(teacher, 'teacher-after-webrtc-error-no-red-banner');

  // The class is still open and the student is still counted.
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible();
  await expect(student.locator('#studentBar')).toBeVisible();
  await shot(student, 'student-still-connected-after-teacher-error');
});
