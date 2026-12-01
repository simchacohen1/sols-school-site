import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';

// Davening ET page: boys hear no davening audio (the teacher plays it on Zoom); the teacher keeps the sound,
// and the boy's Chayus meter, microphone and live sharing still work. Fictional staging accounts only.
// Run: FTT_DAV_SITE=<channel url> FTT_STAGING_CREDENTIALS_FILE=<file> [FTT_SHOT_DIR=<dir>] \
//      playwright test -c playwright.staging.config.ts davening-boys-no-audio
const SITE = (process.env.FTT_DAV_SITE || '').replace(/\/$/, '');
const SHOTS = process.env.FTT_SHOT_DIR || '';
const credentials = loadCredentials();
test.skip(!SITE || !credentials, 'NOT VERIFIED: FTT_DAV_SITE and credentials are required');
test.use({
  permissions: ['microphone'],
  viewport: { width: 1100, height: 1000 },
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
});

// The staging functions only allow the main staging origin (CORS), so the test relays them from Node.
async function relayFunctions(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function signInStudent(page: Page, st: { name: string; passcode: string }) {
  await relayFunctions(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(st.name);
  await page.locator('#classPinInput').fill(st.passcode);
  await page.locator('#studentSignInBtn').click();
  try { await page.getByRole('button', { name: 'Test Class Alef' }).click({ timeout: 15000 }); } catch (_e) { /* single-class student */ }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
async function shot(page: Page, name: string) {
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); }
}
// A silent WAV stands in for the staging mp3 (staging has no audio files); the teacher's page plays it.
function silentWav(seconds = 120): Buffer {
  const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); b.fill(128, 44);
  return b;
}

const student = () => credentials!.studentAccounts.find(s => s.name === 'Test Student A3')!;
const teacher = () => credentials!.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test')!;

test('boys hear nothing while the teacher plays; teacher keeps sound; meter, mic and live view still work', async ({ browser }) => {
  // ---- teacher plays (sound stays on the teacher's side)
  const tctx = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
  const tp = await tctx.newPage();
  await tp.route(/\/audio\/.*\.mp3/, r => r.fulfill({ status: 200, contentType: 'audio/wav', body: silentWav() }));
  await relayFunctions(tp);
  await signInAdult(tp, teacher(), SITE);
  await tp.goto(SITE + '/davening_student_app_et/index.html', { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#teacherPanel')).toBeVisible({ timeout: 60000 });
  const cls = tp.locator('#syncClass');
  await expect(cls.locator('option')).not.toHaveCount(0, { timeout: 30000 });
  await tp.locator('#playBtn').click();
  await expect.poll(() => tp.evaluate(() => { const a = document.getElementById('audio') as HTMLAudioElement; return !a.paused && a.currentTime > 0.5; }), { timeout: 30000 }).toBe(true);
  expect(await tp.evaluate(() => (document.getElementById('audio') as HTMLAudioElement).muted)).toBe(false);
  await expect(tp.locator('#syncNote')).toContainText(/Sharing with/, { timeout: 30000 });
  await shot(tp, 'davening-1-teacher-playing-with-sound');

  // ---- boy: sees the teacher is playing, but his page makes no sound at all
  const sctx = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
  const sp = await sctx.newPage();
  const audioRequests: string[] = [];
  sp.on('request', r => { if (/\.(mp3|wav|ogg|m4a)(\?|$)/i.test(r.url())) audioRequests.push(r.url().split('?')[0]); });
  await sp.addInitScript(() => {
    (window as any).__playEvents = 0;
    document.addEventListener('playing', () => { (window as any).__playEvents++; }, true);
  });
  await signInStudent(sp, student());
  await sp.goto(SITE + '/davening_student_app_et/index.html', { waitUntil: 'domcontentloaded' });
  await expect(sp.locator('#liveStatus')).toContainText(/Your teacher is davening/, { timeout: 60000 });
  audioRequests.length = 0; // the page's own start-up may touch its first file before it knows he is a student; nothing after that
  await sp.waitForTimeout(6000);
  const audio = await sp.evaluate(() => { const a = document.getElementById('audio') as HTMLAudioElement; return { paused: a.paused, muted: a.muted, volume: a.volume, time: a.currentTime, playing: (window as any).__playEvents }; });
  expect(audio.paused).toBe(true); expect(audio.muted).toBe(true); expect(audio.volume).toBe(0); expect(audio.time).toBe(0); expect(audio.playing).toBe(0);
  expect(audioRequests).toEqual([]);
  // Even a forced play() on his page is stopped straight away
  const forced = await sp.evaluate(async () => { const a = document.getElementById('audio') as HTMLAudioElement; try { await a.play(); } catch (_e) { /* stopped or no source */ } await new Promise(r => setTimeout(r, 800)); return a.paused; });
  expect(forced).toBe(true);
  for (const id of ['muteBtn', 'tapAudio', 'volume']) await expect(sp.locator('#' + id)).toBeHidden();
  await shot(sp, 'davening-2-boy-page-teacher-playing-no-sound');

  // ---- boy's meter + microphone + teacher's live view all still work
  // a shared whiteboard "focus" left on the staging class can cover the page: send it back to the activity first
  const back = sp.getByRole('button', { name: /Back to Activity/ });
  if (await back.isVisible().catch(() => false)) await back.click();
  await sp.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
  await expect(sp.getByRole('button', { name: /Turn microphone off|Pause/ }).first()).toBeVisible({ timeout: 30000 });
  await sp.waitForTimeout(6000);
  await shot(sp, 'davening-3-boy-meter-on-microphone-working');
  const row = tp.locator('#liveGrid .live-row').filter({ hasText: 'Test Student A3' });
  await expect(row).toBeVisible({ timeout: 60000 });
  // NOTE: staging's database rules have no daveningLive path, so the boy's live meter status cannot arrive on staging;
  // that sharing code is unchanged by this fix (see tests/davening-sync.test.cjs) and is not verified here.
  await shot(tp, 'davening-4-teacher-panel-with-class-roster');
  // teacher still hears; boy still silent after the meter started
  expect(await tp.evaluate(() => !(document.getElementById('audio') as HTMLAudioElement).paused)).toBe(true);
  expect(await sp.evaluate(() => (document.getElementById('audio') as HTMLAudioElement).paused)).toBe(true);
  expect(audioRequests).toEqual([]);
  await tctx.close(); await sctx.close();
});
