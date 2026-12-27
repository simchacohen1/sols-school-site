import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Attendance: a boy whose Nigri number is not confirmed is marked on the screen and left out of the send; the others still go.
// Fictional owner account and fictional boys only. Nigri is a stand-in in this browser: nothing reaches the real service.
const SITE = String(process.env.FTT_NIGRI_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NIGRI_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_NIGRI_SHOTS || path.join('staging-results', 'nigri-attendance-confirmed');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'Needs FTT_NIGRI_PREVIEW and the fictional staging credentials file.');
test.setTimeout(180000);

test('Attendance: a boy without a confirmed Nigri number is marked and never sent', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), sent: any[] = [];
  await ctx.route(/staging-disabled\.invalid/, route => {
    const req = route.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (/\/sync-points/.test(req.url())) sent.push(JSON.parse(req.postData() || '{}'));
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ ok: true, status: 'success', detail: ['(stand-in) attendance received'] }) });
  });
  const page = await ctx.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: owner!.email, password: owner!.password });
  await page.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#attendanceChoice').waitFor({ state: 'visible', timeout: 60000 });
  await page.locator('#attendanceChoice').click();
  const row = (name: string) => page.locator('#studentList .student-row').filter({ hasText: name });
  await row('Test Student A1').waitFor({ timeout: 30000 });
  await expect(page.locator('.no-nigri-number')).toHaveCount(0);

  // Take one fictional boy off the confirmed list.
  await page.evaluate(() => (window as any).eval('NIGRI_READY.delete("Test Student A3"); drawRows()'));
  await expect(row('Test Student A3')).toContainText('No confirmed Nigri number: not sent to Nigri');
  await expect(page.locator('.no-nigri-number')).toHaveCount(1);
  await page.screenshot({ path: path.join(SHOTS, '01-boy-without-number-is-marked.png') });

  await page.locator('#selectAllSyncBtn').click();
  await page.locator('#syncBtn').click();
  await expect(page.locator('#status')).toContainText('Not sent (no confirmed Nigri number): Test Student A3', { timeout: 30000 });
  await page.locator('#status').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, '02-others-sent-he-is-named.png') });
  expect(sent.length).toBe(1);
  expect(sent[0].students.map((s: any) => s.name)).toEqual(['Test Student A1', 'Test Student A2']);

  // After a refresh he is still not sent. (The staging list starts full again, so he now counts as newly confirmed.)
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#attendanceChoice').waitFor({ state: 'visible', timeout: 60000 });
  await page.locator('#attendanceChoice').click();
  await expect(row('Test Student A3')).toContainText('Not sent to Nigri yet', { timeout: 30000 });
  await expect(page.locator('.not-sent-yet')).toHaveCount(1);
  await expect(page.locator('#status')).toContainText('Test Student A3 can be sent now');
  await page.locator('#status').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, '03-after-refresh-he-is-still-not-sent.png') });

  // The retry sends only him; the other boys are not sent a second time.
  await page.locator('#syncBtn').click();
  await expect(page.locator('#status')).toContainText('Test Student A3 only; the others were already sent', { timeout: 30000 });
  await page.screenshot({ path: path.join(SHOTS, '04-only-he-was-sent.png') });
  expect(sent.length).toBe(2);
  expect(sent[1].students.map((s: any) => s.name)).toEqual(['Test Student A3']);
  await expect(page.locator('.not-sent-yet')).toHaveCount(0);

  // Pressing Sync once more asks first; No (the default here) sends nothing.
  await page.locator('#syncBtn').click();
  await expect(page.locator('#status')).toContainText('Nothing was sent again');
  expect(sent.length).toBe(2);

  // None confirmed: nothing goes out at all.
  await page.evaluate(() => (window as any).eval('NIGRI_READY.clear(); drawRows()'));
  await page.locator('#syncBtn').click();
  await expect(page.locator('#status')).toContainText('Nothing was sent to Nigri');
  expect(sent.length).toBe(2);
  await page.evaluate(() => localStorage.removeItem('syncToNigriDrafts'));
  await ctx.close();
});
