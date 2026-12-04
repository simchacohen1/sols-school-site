import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Chayus Meter on the ET Davening page: a boy whose microphone is silent (muted or dead) is told so on his own screen, and
// his teacher's live panel shows a small "No voice heard... mic may be too quiet or not working" note for that boy only.
// A boy who davens (a speech-like generated tone) gets no note on either side.
// Runs on a preview channel of fun-torah-tools-staging in the session's own temporary class, never TEST-ALEF / TEST-BEIS.
//   FTT_MICNOTE_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_MICNOTE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MICNOTE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_MICNOTE_SHOTS || path.join('staging-results', 'chayus-mic-note-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const students = credentials?.studentAccounts.filter(a => a.classId === 'TEST-ALEF' && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount?.uid || students.length < 2, 'Needs FTT_MICNOTE_PREVIEW and the fictional staging credentials file.');
test.setTimeout(300000);

const PAGE = '/davening_student_app_et/index.html';
let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'mic-note', '--student', 'test_student_alef', '--student', 'test_student_alef2', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser, width = 1300, height = 1000) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  return ctx.newPage();
}
// A generated tone stands in for the microphone: speech-like bursts, or total silence (gain 0) for a dead or muted mic.
async function fakeMic(page: Page, silent: boolean) {
  await page.addInitScript((isSilent) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
      osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
      let tick = 0; setInterval(() => { gain.gain.value = isSilent ? 0 : (tick++ % 5 === 4) ? 0 : 0.1; }, 100);
      return dest.stream;
    };
  }, silent);
}
async function signInStudentToDavening(page: Page, account: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(account.name);
  await page.locator('#classPinInput').fill(account.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toHaveClass(/role-student/, { timeout: 45000 });
}
async function turnMeterOn(page: Page) {
  await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
  await expect(page.locator('#chayusCircle')).toHaveAttribute('data-state', /on|calibrating/, { timeout: 30000 });
}

test('a silent mic: the boy is told, the teacher sees a note for him only; a boy who davens gets none', async ({ browser }) => {
  const teacher = await newPage(browser);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('body')).toHaveClass(/role-teacher/, { timeout: 45000 });
  await teacher.locator('#syncClass').selectOption(CLASS);
  await expect(teacher.locator('#liveGrid .live-row').first()).toBeVisible({ timeout: 30000 });

  const quietBoy = await newPage(browser, 1000, 900);
  await fakeMic(quietBoy, true);
  await signInStudentToDavening(quietBoy, students.find(s => s.name === 'Test Student A1')!);
  await turnMeterOn(quietBoy);
  const davener = await newPage(browser, 1000, 900);
  await fakeMic(davener, false);
  await signInStudentToDavening(davener, students.find(s => s.name === 'Test Student A2')!);
  await turnMeterOn(davener);

  // The silent boy is told on his own screen.
  await expect(quietBoy.locator('#chayusLive')).toContainText('I hear nothing from your microphone', { timeout: 60000 });
  await shot(quietBoy, 'silent-boy-sees-mic-hint');
  await expect(davener.locator('#chayusLive')).not.toContainText(/microphone/i);

  // The teacher sees a note on the silent boy's row only, after about a minute and a half.
  const quietRow = teacher.locator('#liveGrid .live-row', { hasText: 'Test Student A1' });
  const dav = teacher.locator('#liveGrid .live-row', { hasText: 'Test Student A2' });
  await expect(quietRow.locator('.live-note')).toContainText('No voice heard', { timeout: 150000 });
  await expect(quietRow.locator('.live-note')).toContainText('too quiet or not working');
  await expect(dav.locator('.live-note')).toHaveCount(0);
  await shot(teacher, 'teacher-panel-note-on-silent-boy-only');
});
