import { test, expect, type Page } from '@playwright/test';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Regression (8 Dec 2026): a boy saw "Your Chayus time is NOT being saved ... (signal timed out)" because the browser
// made ONE 15 second try and the first failure showed the red warning. The live server was never slow; the request
// just did not arrive. Now a stuck save is retried quietly, the warning only appears when saving keeps failing for
// about a minute, it clears when the connection comes back, and the time is saved without being counted twice.
// Staging only, fictional Test Student A3, this session's own temporary class.
//   FTT_CHAYUS_SLOW_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_CHAYUS_SLOW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAYUS_SLOW_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CHAYUS_SLOW_SHOTS || path.join('staging-results', 'chayus-slow-save-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const account = credentials?.studentAccounts.find(a => a.name === 'Test Student A3');
test.skip(!SITE || !account, 'Needs FTT_CHAYUS_SLOW_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);

const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const STUDENT = 'test_student_alef3';
const token = () => execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const db = async (method: string, p: string) => {
  const r = await fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(token())}`, { method });
  if (!r.ok) throw new Error(`${method} ${p} ${r.status}`);
  return r.json();
};
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

let CLASS = '';
test.beforeAll(async () => {
  CLASS = helper('create', '--name', 'chayus-slow', '--student', STUDENT).split(/\s+/).pop()!;
  try { await db('DELETE', `studentRewards/chayusDaily/${STUDENT}`); } catch { /* none yet */ }
});
test.afterAll(async () => {
  try { await db('DELETE', `studentRewards/chayusDaily/${STUDENT}`); } catch { /* nothing saved */ }
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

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
const saved = async () => Number(((await db('GET', `studentRewards/chayusDaily/${STUDENT}/${nyDay()}`)) || {}).countedSeconds) || 0;

test('stuck saves are retried quietly, the warning only shows when it lasts, and it clears when the connection returns', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const page = await ctx.newPage();
    await fakeMic(page);
    // Phase control: a "hang" is a save request that never gets an answer (what a stuck school network does).
    let mode: 'pass' | 'hangFirstTwo' | 'hangAll' = 'pass';
    let posts = 0, hung = 0;
    await page.route(/studentRewardsAutoAward/, route => {
      const req = route.request();
      if (req.method() !== 'POST') return route.continue();
      posts++;
      if (mode === 'hangAll' || (mode === 'hangFirstTwo' && hung < 2)) { hung++; return; }
      return route.continue();
    });
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
    await page.locator('#studentNameInput').fill(account!.name);
    await page.locator('#classPinInput').fill(account!.passcode);
    await page.locator('#studentSignInBtn').click();
    const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await page.goto(SITE + '/chayus-meter/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#chayusCircle')).toBeVisible({ timeout: 45000 });
    const warn = page.locator('#chayusSaveWarn');

    // 1. The first two save attempts hang. A later one goes through: no warning is ever shown and the time is saved.
    mode = 'hangFirstTwo';
    const micOnAt = Date.now(); // real time starts when the meter is switched on, NOT at the first save
    await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
    await expect(page.locator('#chayusCircle')).toHaveAttribute('data-state', /on|calibrating/, { timeout: 30000 });
    await expect.poll(() => hung, { timeout: 60000 }).toBe(2);
    await expect.poll(saved, { timeout: 120000, intervals: [3000] }).toBeGreaterThan(0);
    await expect(warn).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS, '1-two-stuck-tries-retried-quietly-no-warning-time-saved.png') });
    const afterRetry = await saved();

    // 2. Every save hangs for over a minute: only now does the honest warning appear (and no raw "signal timed out").
    mode = 'hangAll';
    await expect(warn).toContainText('NOT being saved', { timeout: 150000 });
    await expect(warn).not.toContainText('signal timed out');
    await page.screenshot({ path: path.join(SHOTS, '2-saving-fails-for-a-minute-warning-appears-in-plain-words.png') });

    // 3. The connection comes back: the warning clears by itself and the day total keeps growing.
    mode = 'pass';
    await expect(warn).toBeHidden({ timeout: 120000 });
    await expect.poll(saved, { timeout: 120000, intervals: [3000] }).toBeGreaterThan(afterRetry);
    await page.screenshot({ path: path.join(SHOTS, '3-connection-back-warning-gone-time-keeps-saving.png') });

    // 4. Nothing was counted twice: the saved total is NEVER more than the real time since the meter was switched on.
    const record = await db('GET', `studentRewards/chayusDaily/${STUDENT}/${nyDay()}`);
    const realSeconds = (Date.now() - micOnAt) / 1000;
    expect(Number(record.countedSeconds)).toBeLessThanOrEqual(realSeconds);
    console.log('POSTS', posts, 'HUNG', hung, 'SAVED', record.countedSeconds, 'REAL', Math.round(realSeconds * 10) / 10);
  } finally { await ctx.close(); }
});
