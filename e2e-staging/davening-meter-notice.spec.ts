import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Davening ET page: the teacher's live-meter panel must always match what the boy sees on his own screen.
// If his meter cannot reach the teacher, he is told in plain words (Kehos Notik: meter worked for him, "Meter off" for the teacher).
// Runs on a preview channel of fun-torah-tools-staging with fictional TEST-ALEF accounts only.
//   FTT_DAV_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_DAV_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_DAV_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_DAV_SHOTS || path.join('staging-results', 'davening-meter-notice-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === CLASS && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount || !studentAccount, 'Needs FTT_DAV_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);

const PAGE = '/davening_student_app_et/index.html';
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

// A generated tone stands in for the microphone (speech-like bursts).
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

async function signInStudentToDavening(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: /Class Alef/ });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toHaveClass(/role-student/, { timeout: 45000 });
}

async function openTeacherPanel(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toHaveClass(/role-teacher/, { timeout: 45000 });
  await expect(page.locator('#syncClass')).toBeVisible();
  await page.locator('#syncClass').selectOption(CLASS);
  await expect(page.locator('#liveGrid .live-row').first()).toBeVisible({ timeout: 30000 });
}

test('a boy who is not signed in is told his teacher cannot see his meter', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const page = await ctx.newPage();
    await fakeMic(page);
    await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
    await turnMeterOn(page);
    await shot(page, '1-signed-out-boy-meter-works-on-screen');
    // The meter works on his screen, and he is told plainly that nobody can see it.
    const notice = page.locator('#liveShareNotice');
    await expect(notice).toBeVisible({ timeout: 60000 });
    await expect(notice).toContainText('not signed in');
    await shot(page, '2-signed-out-boy-sees-not-signed-in-notice');
    // Turning the meter off removes the notice.
    await page.getByRole('button', { name: 'Turn microphone off' }).click();
    await expect(notice).toBeHidden({ timeout: 10000 });
  } finally { await ctx.close(); }
});

test('teacher panel and the boy agree: seen live when it reaches the teacher, a notice when it does not', async ({ browser }) => {
  const teacherCtx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  const studentCtx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const teacher = await teacherCtx.newPage();
    await openTeacherPanel(teacher);
    const row = teacher.locator('#liveGrid .live-row', { hasText: studentAccount!.name });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Meter off or not reaching you');
    await shot(teacher, '3-teacher-panel-boy-not-on-yet');

    const student = await studentCtx.newPage();
    await fakeMic(student);
    await signInStudentToDavening(student);
    await turnMeterOn(student);
    await shot(student, '4-signed-in-boy-meter-on');
    const notice = student.locator('#liveShareNotice');

    // Both sides must tell the same story, whichever it is: teacher sees him <=> the boy has no warning.
    const agree = async () => {
      const label = (await row.locator('.live-label').textContent()) || '';
      const teacherSees = !/not reaching you/.test(label);
      const warned = await notice.isVisible().catch(() => false);
      return { teacherSees, warned, label: label.trim() };
    };
    await expect.poll(async () => { const a = await agree(); return a.teacherSees !== a.warned; }, { timeout: 90000, intervals: [1500] }).toBe(true);
    const settled = await agree();
    await shot(teacher, '5-teacher-panel-with-boy-meter-on');
    await shot(student, '6-boy-screen-same-moment');
    console.log('AGREE:', JSON.stringify(settled));
    expect(settled.teacherSees).toBe(true); // the sign-in is good, so the teacher really sees his meter
    expect(settled.warned).toBe(false);

    // Break his connection to the server: the teacher panel fades to off, and the boy is told - they stay in step.
    await studentCtx.setOffline(true);
    await expect(notice).toBeVisible({ timeout: 40000 });
    await expect(notice).toContainText(/no internet|cannot see your meter/i);
    await shot(student, '7-boy-offline-notice');
    await expect(row.locator('.live-label')).toContainText('not reaching you', { timeout: 60000 });
    await shot(teacher, '8-teacher-panel-boy-offline');

    // Connection back: the notice goes away and the teacher sees him again.
    await studentCtx.setOffline(false);
    await expect(notice).toBeHidden({ timeout: 60000 });
    await expect(row.locator('.live-label')).not.toContainText('not reaching you', { timeout: 60000 });
    await shot(teacher, '9-teacher-panel-boy-back');
  } finally { await teacherCtx.close(); await studentCtx.close(); }
});
