import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { freshBoys, openItem, signInFreshBoy, stagingDb, stagingSite } from './fresh-boys';

// Monday 14 Dec 2026 (WT): a minute of davening counted as only about 40 seconds, because the pauses between words were
// left out. A boy "davens" for a real minute through a pretend microphone (words with short gaps, a breath now and then):
// the meter and the saved time must both be close to the full minute and never more. A silent minute adds nothing.
// Run with the workflow input students=5 (fresh fictional boys).
const SITE = stagingSite(process.env.FTT_MINUTE_PREVIEW);
const FRESH = freshBoys(process.env.FTT_MINUTE_BOYS);
const SHOTS = process.env.FTT_MINUTE_SHOTS || path.join('staging-results', 'minute-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE || !FRESH || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs the workflow with students=5');
test.setTimeout(300000);

const boy = FRESH?.boys[0];
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
test.afterAll(async () => { if (boy && process.env.ACCESS_TOKEN) await stagingDb('DELETE', `studentRewards/chayusDaily/${boy.id}`).catch(() => undefined); });

test('a minute of davening with normal pauses counts as a minute, and silence adds nothing', async ({ page }) => {
  await openItem(FRESH!.classId, 'chayus-meter');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() => {
    (window as any).__davening = false;
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
      osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
      // Words of about 0.8 s with 0.4 s between them, and a 1 second breath every 8 seconds.
      const began = Date.now();
      setInterval(() => {
        const t = Date.now() - began, word = t % 1200 < 800 && t % 8000 < 7000;
        gain.gain.value = (window as any).__davening && word ? 0.07 + 0.05 * Math.random() : 0;
      }, 100);
      return dest.stream;
    };
  });
  await signInFreshBoy(page, SITE, FRESH!, boy!);
  await page.goto(SITE + '/chayus-meter/index.html', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click({ timeout: 45000 });
  await expect(page.locator('#chayusCircle')).toHaveAttribute('data-state', 'on', { timeout: 30000 });

  const began = Date.now();
  await page.evaluate(() => { (window as any).__davening = true; });
  await page.waitForTimeout(60000);
  await page.evaluate(() => { (window as any).__davening = false; });
  const real = (Date.now() - began) / 1000;
  await page.screenshot({ path: path.join(SHOTS, '1-after-one-real-minute-of-davening.png') });

  const saved = async () => Number((await stagingDb('GET', `studentRewards/chayusDaily/${boy!.id}/${nyDay()}`))?.countedSeconds) || 0;
  await expect.poll(saved, { timeout: 60000, intervals: [3000] }).toBeGreaterThanOrEqual(54);
  await page.waitForTimeout(32000); // the time is saved every 30 seconds: the last seconds of the minute come with the next save
  const total = await saved();
  expect(total).toBeLessThanOrEqual(real + 1);
  console.log(`REAL ${real.toFixed(1)} s, COUNTED ${total} s`);

  await page.waitForTimeout(45000); // silence: nothing is added
  expect(await saved()).toBe(total);
  await page.screenshot({ path: path.join(SHOTS, '2-silence-afterwards-adds-nothing.png') });
});
