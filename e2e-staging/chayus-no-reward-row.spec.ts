import { test, expect, type Page } from '@playwright/test';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Regression (7 Dec 2026): a boy whose Student Rewards row could not be found got "Could not match this student to
// Student Rewards" (404) from the Chayus save, so his whole day of Chayus time was lost and the page said it was NOT
// being saved. Now his time saves anyway, the page says so calmly, and the points wait for his row.
// Staging only, fictional Test Student A3, the session's own temporary class. A3's Student Rewards row is taken away for
// the run and ALWAYS put back (also when the run fails).
//   FTT_CHAYUS_NOROW_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_CHAYUS_NOROW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAYUS_NOROW_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CHAYUS_NOROW_SHOTS || path.join('staging-results', 'chayus-no-reward-row-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const account = credentials?.studentAccounts.find(a => a.name === 'Test Student A3');
test.skip(!SITE || !account, 'Needs FTT_CHAYUS_NOROW_PREVIEW and the fictional staging credentials file.');
test.setTimeout(300000);

const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const STUDENT = 'test_student_alef3';
const token = () => execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const db = async (method: string, p: string, body?: unknown) => {
  const r = await fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(token())}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p} ${r.status}`);
  return r.json();
};
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

let CLASS = '';
let savedRows: Record<string, unknown> = {};
test.beforeAll(async () => {
  CLASS = helper('create', '--name', 'chayus-norow', '--student', STUDENT).split(/\s+/).pop()!;
  const all = (await db('GET', 'studentRewards/students')) || {};
  for (const [k, v] of Object.entries<any>(all)) if (v && (v.b3StudentId === STUDENT || v.name === 'Test Student A3')) savedRows[k] = v;
  expect(Object.keys(savedRows).length).toBeGreaterThan(0);
  for (const k of Object.keys(savedRows)) await db('DELETE', `studentRewards/students/${k}`);
});
test.afterAll(async () => {
  for (const [k, v] of Object.entries(savedRows)) { try { await db('PUT', `studentRewards/students/${k}`, v); } catch { console.error('COULD NOT RESTORE reward row ' + k); } }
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

test('a boy with no Student Rewards row still has his Chayus time saved, and the page says so calmly', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const page = await ctx.newPage();
    await fakeMic(page);
    page.on('response', async r => { if (/studentRewardsAutoAward/.test(r.url()) && r.request().method() === 'POST') console.log('AUTOAWARD', r.status(), (await r.text().catch(() => '')).slice(0, 300)); });
    await page.goto(SITE + '/',{ waitUntil: 'domcontentloaded' });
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
    // The page only talks to the server once the meter is on.
    await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
    await expect(page.locator('#chayusCircle')).toHaveAttribute('data-state', /on|calibrating/, { timeout: 30000 });
    await expect(warn).toContainText('Your Chayus time is saved', { timeout: 45000 });
    await expect(warn).not.toContainText('NOT being saved');
    await page.screenshot({ path: path.join(SHOTS, '1-boy-without-rewards-row-sees-calm-saved-note.png') });
    // His counted time reaches the database although he has no Student Rewards row.
    await expect.poll(async () => Number(((await db('GET', `studentRewards/chayusDaily/${STUDENT}/${nyDay()}`)) || {}).countedSeconds) || 0, { timeout: 120000, intervals: [3000] }).toBeGreaterThan(0);
    await expect(warn).not.toContainText('NOT being saved');
    await page.screenshot({ path: path.join(SHOTS, '2-boy-meter-on-time-saved-in-database.png') });
    // No points were paid (there is no row to pay), and none are lost: the level stays unpaid.
    const record = await db('GET', `studentRewards/chayusDaily/${STUDENT}/${nyDay()}`);
    expect(Number(record.awardedLevel) || 0).toBe(0);
  } finally { await ctx.close(); }
});
