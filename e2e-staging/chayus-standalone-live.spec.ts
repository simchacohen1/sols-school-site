import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The stand-alone "My Chayus Meter" page (the student home's Davening tile) must share a boy's live meter with his teacher,
// just like the Davening ET/WT pages. Before: his meter worked and his minutes saved, but the teacher's live panel said
// "Meter off or not reaching you" (Leibel Vogel and Zev Rosenfeld, B3 WT).
// Runs on a preview channel of fun-torah-tools-staging with fictional TEST-ALEF accounts only.
//   FTT_STANDALONE_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_STANDALONE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_STANDALONE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_STANDALONE_SHOTS || path.join('staging-results', 'chayus-standalone-live-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === CLASS && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount || !studentAccount, 'Needs FTT_STANDALONE_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);

const STANDALONE = '/chayus-meter/index.html';
const DAVENING = '/davening_student_app_et/index.html';
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

async function fakeMic(page: Page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
      osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
      let tick = 0; setInterval(() => { gain.gain.value = (tick++ % 5 === 4) ? 0 : 0.1; }, 100);
      return dest.stream;
    };
  });
}

async function turnMeterOn(page: Page) {
  await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
  await expect(page.locator('#chayusCircle')).toHaveAttribute('data-state', /on|calibrating/, { timeout: 30000 });
}

async function signInStudent(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef', exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 }).catch(() => undefined);
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

async function openTeacherPanel(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(SITE + DAVENING, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toHaveClass(/role-teacher/, { timeout: 45000 });
  await page.locator('#syncClass').selectOption(CLASS);
  await expect(page.locator('#liveGrid .live-row').first()).toBeVisible({ timeout: 30000 });
}

test('a boy on the stand-alone Chayus Meter page is seen live by his teacher', async ({ browser }) => {
  const teacherCtx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  const studentCtx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const teacher = await teacherCtx.newPage();
    await openTeacherPanel(teacher);
    const row = teacher.locator('#liveGrid .live-row', { hasText: studentAccount!.name });
    await expect(row).toBeVisible();
    await expect(row).toContainText('not reaching you');
    await shot(teacher, '1-teacher-panel-boy-not-on-yet');

    const student = await studentCtx.newPage();
    await fakeMic(student);
    await signInStudent(student);
    await student.goto(SITE + STANDALONE, { waitUntil: 'domcontentloaded' });
    await expect(student.locator('#chayusCircle')).toBeVisible({ timeout: 45000 });
    await turnMeterOn(student);
    await shot(student, '2-boy-on-standalone-meter-page-meter-on');

    // The teacher sees him live (this failed before: it stayed "not reaching you" while his minutes saved).
    await expect(row.locator('.live-label')).not.toContainText('not reaching you', { timeout: 90000 });
    await shot(teacher, '3-teacher-panel-sees-boy-from-standalone-page');
    await expect(student.locator('#liveShareNotice')).toBeHidden();

    // Pausing his meter shows in the teacher panel, and turning it off removes him again.
    await student.getByRole('button', { name: /Pause/ }).click();
    await expect(row.locator('.live-label')).toContainText(/Paused/, { timeout: 60000 });
    await shot(teacher, '4-teacher-panel-boy-paused');
    await student.getByRole('button', { name: 'Turn microphone off' }).click();
    await expect(row.locator('.live-label')).toContainText('not reaching you', { timeout: 60000 });
    await shot(teacher, '5-teacher-panel-boy-meter-off');
  } finally { await teacherCtx.close(); await studentCtx.close(); }
});

test('a signed-out boy on the stand-alone page is told his teacher cannot see his meter', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const page = await ctx.newPage();
    await fakeMic(page);
    await page.goto(SITE + STANDALONE, { waitUntil: 'domcontentloaded' });
    await turnMeterOn(page);
    const notice = page.locator('#liveShareNotice');
    await expect(notice).toBeVisible({ timeout: 60000 });
    await expect(notice).toContainText('not signed in');
    await shot(page, '6-signed-out-boy-standalone-notice');
  } finally { await ctx.close(); }
});
