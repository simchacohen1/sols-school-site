import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Posuk Practice: the teacher's recorded translation ("Need help? Hear it") now has Pause / Play / Stop, and the
// student can never record and listen at the same time.
//   FTT_POSUK_SITE=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
// Runs in the session's own temporary class (scripts/staging-test-class.mjs), never TEST-ALEF / TEST-BEIS.
const SITE = String(process.env.FTT_POSUK_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_POSUK_SITE must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_POSUK_SHOTS || path.join('staging-results', 'posuk-recording-controls');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const studentAccount = credentials?.studentAccounts.find(a => a.name === 'Test Student A1');
test.skip(!SITE || !studentAccount, 'NOT VERIFIED: needs FTT_POSUK_SITE and the fictional staging credentials file.');
test.use({
  permissions: ['microphone'],
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});
test.setTimeout(240000);

const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const pick = () => ({ perek: 10 + Math.floor(Math.random() * 20), posuk: 2 + Math.floor(Math.random() * 7) });
const FRESH1 = pick(); let FRESH2 = pick();
if (FRESH2.perek === FRESH1.perek) FRESH2 = { perek: FRESH1.perek + 1, posuk: FRESH2.posuk };
let CLASS = '';
let TOKEN = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();

// A 30-second silent WAV, so "playing" lasts long enough to test pause and resume.
function silentWavDataUri(seconds: number) {
  const rate = 8000, samples = rate * seconds, data = Buffer.alloc(samples, 128);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + samples, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28);
  h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write('data', 36); h.writeUInt32LE(samples, 40);
  return 'data:audio/wav;base64,' + Buffer.concat([h, data]).toString('base64');
}

test.beforeAll(async () => {
  CLASS = helper('create', '--name', 'posuk-rec', '--student', 'test_student_alef').split(/\s+/).pop()!;
  TOKEN = execFileSync('gcloud', ['auth', 'application-default', 'print-access-token'], { encoding: 'utf8', shell: true }).trim();
  // Open Bereishis 1:1 to 30:10 for this temporary class (the class node, and so this setting, is deleted afterwards).
  const lim = await fetch(`${DB}/b3Games/workspaces/b3-2026/classes/${CLASS}/posukPracticeLimit.json?access_token=${encodeURIComponent(TOKEN)}`, {
    method: 'PUT', body: JSON.stringify({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 30, endPosuk: 10 }),
  });
  if (!lim.ok) throw new Error('Could not open the posuk range: ' + lim.status);
  // Posuk 1:1 for the pause test. The recording tests use a random far-away perek, which earlier runs and other sessions
  // have not touched, so the shared fictional student has no saved or sent take there (that would hide Split and lock recording).
  for (const k of ['1_1', FRESH1.perek + '_' + FRESH1.posuk, FRESH2.perek + '_' + FRESH2.posuk]) {
    const r = await fetch(`${DB}/posukPractice/translationAudio/${CLASS}/Bereishis_${k}.json?access_token=${encodeURIComponent(TOKEN)}`, {
      method: 'PUT', body: JSON.stringify({ audio: silentWavDataUri(30), mime: 'audio/wav', updatedAt: Date.now() }),
    });
    if (!r.ok) throw new Error('Could not write the test recording: ' + r.status);
  }
});
test.afterAll(async () => {
  if (TOKEN && CLASS) await fetch(`${DB}/posukPractice/translationAudio/${CLASS}.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'DELETE' }).catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function signIn(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route('**/funTorahStudentAuth*', async route => {
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...route.request().headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// Remember every Audio the page creates so the test can read the teacher audio's real playback position.
async function trackAudio(page: Page) {
  await page.addInitScript(() => {
    const Real = window.Audio; (window as any).__audios = [];
    (window as any).Audio = function (...args: any[]) { const a = new (Real as any)(...args); (window as any).__audios.push(a); return a; };
    (window as any).Audio.prototype = Real.prototype;
  });
}
const audioState = (page: Page) => page.evaluate(() => { const l = (window as any).__audios.filter((a: any) => !a.muted); const a = l[l.length - 1]; return a ? { t: a.currentTime, paused: a.paused, count: l.length } : null; });

async function openPosuk(page: Page, at: { perek: number; posuk: number } = { perek: 1, posuk: 1 }) {
  await page.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=' + at.perek + '&posuk=' + at.posuk, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.teacher-help-btn')).toBeVisible({ timeout: 60000 });
}

test('Pause keeps the place, Play resumes, Stop goes back to the start; the mic is greyed out only while playing', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await trackAudio(page);
  await signIn(page);
  await openPosuk(page);
  const help = page.locator('.teacher-help-btn'), stop = page.locator('.teacher-help-stop');
  const mic = page.locator('#combinedRecordBtn');
  await expect(help).toHaveText(/Need help\? Hear it/);
  await expect(stop).toBeHidden();
  await expect(mic).not.toHaveClass(/teacher-audio-locked/);
  await shot(page, 'before-playing-mic-normal');

  await help.click();
  await expect(help).toHaveText(/Pause/);
  await expect(stop).toBeVisible();
  await expect(mic).toHaveClass(/teacher-audio-locked/);
  await expect(page.locator('#combinedRecordStage .teacher-audio-hint')).toHaveText('Finish listening first');
  await expect(mic).toHaveAttribute('title', 'Finish listening first');
  await page.waitForTimeout(1500);
  await shot(page, 'teacher-audio-playing-mic-greyed-out-with-hint');
  // A tap on the greyed-out mic does nothing.
  await mic.click({ force: true });
  await expect(mic).not.toHaveClass(/recording/);

  await help.click();                        // Pause
  await expect(help).toHaveText(/Play/);
  await expect(mic).not.toHaveClass(/teacher-audio-locked/);
  const paused = await audioState(page);
  expect(paused!.paused).toBe(true);
  expect(paused!.t).toBeGreaterThan(0.5);
  await page.waitForTimeout(1200);
  expect((await audioState(page))!.t).toBeCloseTo(paused!.t, 2);   // place is kept
  await shot(page, 'paused-mic-available-again');

  await help.click();                        // Play resumes from the same place
  await expect(help).toHaveText(/Pause/);
  await page.waitForTimeout(800);
  const resumed = await audioState(page);
  expect(resumed!.paused).toBe(false);
  expect(resumed!.t).toBeGreaterThanOrEqual(paused!.t);
  expect(resumed!.count).toBe(paused!.count);   // same audio, not a new one

  await stop.click();                        // Stop goes back to the start
  await expect(help).toHaveText(/Need help\? Hear it/);
  await expect(stop).toBeHidden();
  await expect(mic).not.toHaveClass(/teacher-audio-locked/);
  await help.click();
  const again = await audioState(page);
  expect(again!.count).toBe(paused!.count);   // the same audio, from its start
  expect(again!.t).toBeLessThan(paused!.t);
  await shot(page, 'stop-then-play-restarts-from-the-start');
  await page.context().close();
});

test('pressing the teacher audio while recording stops the recording and throws it away (whole posuk)', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await trackAudio(page);
  await signIn(page);
  await openPosuk(page, FRESH1);
  const mic = page.locator('#combinedRecordBtn'), status = page.locator('#combinedStatus');
  await mic.click();
  await expect(mic).toHaveClass(/recording/, { timeout: 20000 });
  await page.waitForTimeout(2200);           // long enough that a kept take would be saved
  await shot(page, 'recording-in-progress');
  await page.locator('.teacher-help-btn').click();
  await expect(page.locator('.teacher-help-btn')).toHaveText(/Pause/);
  await expect(mic).not.toHaveClass(/recording/);
  await expect(status).toHaveText('Recording stopped and not saved.');
  await expect(page.locator('#combinedAudioPlayback')).toBeHidden();      // no take was kept
  await expect(page.locator('#combinedDeleteBtn')).toBeHidden();
  expect((await audioState(page))!.paused).toBe(false);                   // the teacher's audio is playing
  await expect(mic).toHaveClass(/teacher-audio-locked/);
  await shot(page, 'recording-discarded-teacher-audio-playing');
  await page.waitForTimeout(1500);
  await expect(page.locator('#combinedAudioPlayback')).toBeHidden();      // still nothing saved
  await page.context().close();
});

test('split-into-parts: a recording in progress is discarded when the teacher audio plays, and the part mics are greyed out', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await trackAudio(page);
  await signIn(page);
  await openPosuk(page, FRESH2);
  const splitOn = page.locator('#splitOnBtn');
  await expect(splitOn).toBeVisible({ timeout: 20000 });
  await splitOn.click();
  const part = page.locator('#splitList .split-row').first();
  const partMic = part.locator('.seal-btn');
  await partMic.click();
  await expect(partMic).toHaveClass(/recording/, { timeout: 20000 });
  await page.waitForTimeout(2200);
  await page.locator('.teacher-help-btn').click();
  await expect(page.locator('.teacher-help-btn')).toHaveText(/Pause/);
  await expect(partMic).not.toHaveClass(/recording/);
  await expect(part.locator('.status-tag')).toHaveText('Recording stopped and not saved.');
  await expect(part.locator('audio')).toBeHidden();                       // nothing kept for this part
  for (const m of await page.locator('#splitList .seal-btn').all()) await expect(m).toHaveClass(/teacher-audio-locked/);
  await expect(part.locator('.teacher-audio-hint')).toHaveText('Finish listening first');
  await shot(page, 'split-part-recording-discarded-all-part-mics-greyed');
  await page.locator('.teacher-help-stop').click();
  for (const m of await page.locator('#splitList .seal-btn').all()) await expect(m).not.toHaveClass(/teacher-audio-locked/);
  await expect(page.locator('#splitList .teacher-audio-hint')).toHaveCount(0);
  await partMic.click();                                                   // can record again once the audio is stopped
  await expect(partMic).toHaveClass(/recording/, { timeout: 20000 });
  await shot(page, 'split-part-can-record-again-after-stop');
  await page.context().close();
});
