import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';
import { branchBuild } from './branch-build';

// Posuk Practice, teacher's Marking tab: nothing plays unless the teacher presses Play or is in Start marking.
// A fictional boy sends recordings while the teacher page is open. Fictional staging accounts, own temporary class.
//   FTT_SELFPLAY_SITE=<preview url> FTT_STAGING_CREDENTIALS_FILE=<file> playwright test -c playwright.staging.config.ts posuk-no-self-play
const SITE = (process.env.FTT_SELFPLAY_SITE || '').replace(/\/$/, '');
const SHOTS = process.env.FTT_SHOT_DIR || path.join('staging-results', 'selfplay-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccount = credentials?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !studentAccount, 'NOT VERIFIED: FTT_SELFPLAY_SITE and the staging credentials file are required');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SELFPLAY_SITE must be a fun-torah-tools-staging address.');
test.use({
  permissions: ['microphone'],
  viewport: { width: 1100, height: 900 },
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const log = (m: string) => console.log(new Date().toISOString().slice(11, 19), m);
let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'selfplay', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

let soundDelay = 0;   // how long the teacher page waits for the sound link (a slow connection)
async function relayFunctions(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (soundDelay && /privateMediaUrl/i.test(req.url())) await new Promise(r => setTimeout(r, soundDelay));
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } }).catch(() => {});
  });
}
async function signInStudent(page: Page) {
  await relayFunctions(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  try { await page.getByRole('button', { name: new RegExp(CLASS.replace(/^TEST-/, ''), 'i') }).click({ timeout: 15000 }); } catch (_e) { /* single class */ }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  log('boy signed in; class label = ' + (await page.locator('#studentClassLabel').innerText().catch(() => '?')) + '; pick buttons = ' + (await page.locator('#classPick button').allInnerTexts().catch(() => [])).join(' / '));
}
async function shot(page: Page, name: string) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); }
async function recordAndSend(page: Page, posuk: number) {
  log('boy: posuk ' + posuk + ' open');
  await page.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=' + posuk, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const del = page.getByRole('button', { name: /Delete/ });
  if (await del.count()) {   // a recording of his still waiting from an earlier run
    page.once('dialog', d => d.accept());
    const gone = page.waitForResponse(r => /posuk-student-delete/.test(r.request().postData() || ''), { timeout: 30000 }).catch(() => null);
    await del.first().click(); await gone; await page.waitForTimeout(4000);
  }
  // Already waiting for the teacher (left by an earlier run of this test): nothing to send, the teacher will grade that one.
  if (/sent this to your teacher/.test(await page.locator('#combinedStateBox').innerText().catch(() => ''))) { log('boy: posuk ' + posuk + ' already waiting, not sending again'); return; }
  await expect(page.locator('#combinedRecordBtn')).toBeEnabled({ timeout: 60000 });
  log('boy: record button ready; visible=' + await page.locator('#combinedRecordBtn').isVisible() + ' url=' + page.url() + ' open=' + (await page.locator('#combinedOpenBox').innerText().catch(() => '?')).slice(0, 120) + ' fetchMsg=' + (await page.locator('#fetchMsg').innerText().catch(() => '?')) + ' | ' + (await page.locator('#combinedStateBox').innerText().catch(() => '?')).slice(0, 160));
  await page.locator('#combinedRecordBtn').click({ timeout: 30000 });
  await expect(page.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(2600);
  await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  page.once('dialog', d => d.accept());
  const sent = page.waitForResponse(r => /studentrewardsautoaward|run\.app/i.test(r.url()) && r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
  await page.locator('#combinedSubmitBtn').click();
  expect((await (await sent).json()).ok).toBe(true);
  log('boy: posuk ' + posuk + ' sent');
}

// Every start of any sound on the page, whoever asked for it (also from a player that is no longer on the screen).
async function spySound(page: Page) {
  await page.addInitScript(() => {
    (window as any).__plays = [];
    const native = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { (window as any).__plays.push({ onScreen: this.isConnected }); return native.apply(this); };
  });
}
const plays = (page: Page) => page.evaluate(() => (window as any).__plays.length as number);
const FIRST = 21, SECOND = 22, THIRD = 23;
// The fictional boy's recordings of these three posukim, also ones left waiting by a run that failed.
async function removeRecordings(page: Page) {
  await expect(page.locator('#gradeWaiting')).toBeVisible({ timeout: 60000 });
  log('removed: ' + await page.evaluate(`(async () => { let n = 0; for (const s of gradeData.items.filter(x => x.sid === 'test_student_alef' && x.status === 'pending' && [${[FIRST, SECOND, THIRD]}].includes(Number(x.startPosuk)))) { await postGradeAction({ action: 'posuk-delete', studentId: s.sid, submissionId: s.id }); n++; } return n; })()`));
}

test('recordings arrive while the teacher page is open: silent; only Play and Start marking make sound', async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE);
  test.setTimeout(540000);
  const tp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  tp.on('pageerror', e => console.log('TEACHER PAGEERROR', e.message));
  await spySound(tp); await relayFunctions(tp);
  await signInAdult(tp, teacherAccount!, SITE);
  await tp.goto(SITE + '/record_pesukim/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
  expect(await tp.evaluate(async cls => { try { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'open', rule: 'p:Bereishis_1' }); return true; } catch (_e) { return false; } }, CLASS)).toBe(true);
  expect(await tp.evaluate(async cls => { try { await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').set({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 31 }); return true; } catch (_e) { return false; } }, CLASS)).toBe(true);
  await tp.locator('#gradeTabBtn').click();
  await removeRecordings(tp);

  const sp = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  await signInStudent(sp);
  await recordAndSend(sp, FIRST);

  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.locator('#gradeTabBtn').click();
  const card = (n: number) => tp.locator('#gradeWaiting .gm-item').filter({ hasText: studentAccount!.name }).filter({ hasText: 'Posuk ' + n }).first();
  await expect(card(FIRST)).toBeVisible({ timeout: 60000 });
  const chip = tp.locator('#whoRecordedStrip [data-wr-sid="test_student_alef"]');
  await expect(chip).toHaveClass(/done/, { timeout: 30000 });
  const before = await chip.innerText();

  // 1. Two new recordings come in while he touches nothing.
  await recordAndSend(sp, SECOND);
  await expect(chip).not.toHaveText(before, { timeout: 30000 });   // the page did hear about it
  await recordAndSend(sp, THIRD);
  await tp.waitForTimeout(6000);
  expect(await plays(tp), 'new recordings make no sound').toBe(0);
  await shot(tp, 'selfplay-1-new-recordings-arrived-silent');
  await tp.locator('#gradeNav [data-refresh]').click();
  await expect(card(THIRD)).toBeVisible({ timeout: 60000 });
  await tp.waitForTimeout(4000);
  expect(await plays(tp), 'refreshing the list makes no sound').toBe(0);

  // 2. The reported bug: Play pressed on a slow connection, then the card is closed. It must not start later.
  soundDelay = 5000;
  await card(FIRST).locator('[data-playopen]').click();
  await expect(card(FIRST)).toHaveClass(/is-open/);
  await expect.soft(card(FIRST).locator('[data-clock]')).toHaveText('Loading…');
  await shot(tp, 'selfplay-2-play-pressed-slow-connection-loading');
  await card(FIRST).locator('[data-row]').first().click();
  await expect(card(FIRST)).not.toHaveClass(/is-open/);
  await tp.waitForTimeout(10000);
  expect(await plays(tp), 'closed before it loaded').toBe(0);
  await shot(tp, 'selfplay-3-card-closed-stays-silent');

  // 3. Same, but he goes to another tab.
  await card(SECOND).locator('[data-playopen]').click();
  await expect(card(SECOND)).toHaveClass(/is-open/);
  await tp.locator('#overviewTabBtn').click();
  await tp.waitForTimeout(10000);
  expect(await plays(tp), 'left the tab before it loaded').toBe(0);

  // 4. Play pressed on one boy and then on another: only the second one is heard.
  await tp.locator('#gradeTabBtn').click();
  await expect(card(FIRST)).toBeVisible({ timeout: 60000 });
  await card(FIRST).locator('[data-playopen]').click();
  await expect(card(FIRST)).toHaveClass(/is-open/);
  await card(THIRD).locator('[data-playopen]').click();
  await expect(card(THIRD)).toHaveClass(/is-open/);
  await expect.poll(() => plays(tp), { timeout: 15000 }).toBe(1);
  await tp.waitForTimeout(8000);
  expect(await tp.evaluate(() => (window as any).__plays)).toEqual([{ onScreen: true }]);

  // 5. Start marking plays; going to another tab ends it, and Space there does nothing.
  soundDelay = 0;
  await tp.locator('#gradeStartBtn').click();
  await expect(tp.locator('#gradeCard_mark')).toBeVisible({ timeout: 30000 });
  await expect.poll(() => plays(tp), { timeout: 20000 }).toBe(2);
  await shot(tp, 'selfplay-4-start-marking-plays');
  await tp.locator('#overviewTabBtn').click();
  await tp.waitForTimeout(1500);
  await tp.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await tp.keyboard.press('Space');
  await tp.waitForTimeout(4000);
  expect(await plays(tp), 'Space on another tab').toBe(2);
  await shot(tp, 'selfplay-5-other-tab-silent');

  // clean up: the boy's test recordings
  await tp.locator('#gradeTabBtn').click();
  await expect(card(FIRST)).toBeVisible({ timeout: 60000 });
  await removeRecordings(tp);
});

test('live Student Screens: a boy playing his own recording is silent on the teacher computer', async ({ page }) => {
  await page.goto(SITE + '/whats-new/index.html', { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ url: SITE + '/class-pointer-prototype/live-mirror-teacher.js' });
  await page.evaluate(() => {
    const rate = 8000, n = rate * 5, bytes = new Uint8Array(44 + n).fill(128), v = new DataView(bytes.buffer), w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    const src = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    const host = document.createElement('div'); host.id = 'mirrorHost'; host.style.cssText = 'position:relative;width:600px;height:400px'; document.body.prepend(host);
    const el = (id: number, tagName: string, attributes: any, childNodes: any[]) => ({ type: 2, id, tagName, attributes, childNodes });
    const boy = { id: 'presence:a', studentId: 'test_boy' }, send = (events: any[]) => (window as any).ClassPointerLiveMirror.fromStudent(boy, { type: 'mirror-data', c: 0, d: JSON.stringify(events) });
    (window as any).ClassPointerLiveMirror.attach(boy, host, true);
    send([{ type: 4, timestamp: 1, data: { href: 'https://x/', width: 600, height: 400 } },
      { type: 2, timestamp: 2, data: { initialOffset: { left: 0, top: 0 }, node: { type: 0, id: 1, childNodes: [el(2, 'html', {}, [el(3, 'head', {}, []), el(4, 'body', {}, [el(5, 'audio', { controls: '', src, rr_mediaState: 'paused', rr_mediaMuted: false, rr_mediaVolume: 1, rr_mediaCurrentTime: 0 }, [])])])] } } }]);
    setTimeout(() => send([{ type: 3, timestamp: 3, data: { source: 7, type: 0, id: 5, currentTime: 0, volume: 1, muted: false, playbackRate: 1, loop: false } }]), 2500);
  });
  await page.waitForTimeout(5000);
  const audio = await page.evaluate(() => { const a = document.querySelector<HTMLIFrameElement>('#mirrorHost iframe')?.contentDocument?.querySelector('audio'); return a ? { muted: a.muted } : null; });
  expect(audio, 'his player is shown in the replay, with no sound').toEqual({ muted: true });
});
