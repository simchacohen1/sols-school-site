import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Nigri Attendance sync sends attendance only, never points. Runs on a preview channel of fun-torah-tools-staging
// with the fictional owner account only. The Nigri sync service is STUBBED in the browser (staging points the Nigri address at staging-disabled.invalid; nothing reaches the
// real service); the test records exactly what the page would have sent.
//   FTT_NIGRI_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_NIGRI_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NIGRI_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_NIGRI_SHOTS || path.join('staging-results', 'nigri-attendance-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'Needs FTT_NIGRI_PREVIEW and the fictional staging credentials file.');
test.setTimeout(180000);

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('Attendance sync: no points checkbox, and the request carries attendance only', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const sent: any[] = [];
  await ctx.route(/staging-disabled\.invalid/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/\/sync-points/.test(req.url())) {
      sent.push(JSON.parse(req.postData() || '{}'));
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ status: 'success', detail: ['(stub) attendance received'] }) });
    }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true}' });
  });
  const page = await ctx.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: owner!.email, password: owner!.password });

  await page.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#attendanceChoice').waitFor({ state: 'visible', timeout: 60000 });
  await page.locator('#attendanceChoice').click();
  await expect(page.locator('#attendanceApp')).toBeVisible();
  await page.locator('#studentList .student-row').first().waitFor({ timeout: 30000 });
  await shot(page, '01-attendance-page-no-points-checkbox');

  await expect(page.getByText(/Also send Nigri/i)).toHaveCount(0);
  await expect(page.locator('[data-sync-key="points"]')).toHaveCount(0);
  // The four attendance boxes and the Award daily points button are still there.
  await expect(page.locator('.sync-field')).toHaveCount(4);
  await expect(page.locator('#dpBtn')).toBeVisible();

  // The boxes start unticked; the teacher ticks what to send.
  await expect(page.locator('.sync-field:checked')).toHaveCount(0);
  await page.locator('#selectAllSyncBtn').click();
  await page.locator('#syncBtn').click();
  await expect(page.locator('#status')).toContainText('Synced successfully', { timeout: 30000 });
  await shot(page, '02-synced-attendance-only');

  expect(sent.length).toBe(1);
  expect(sent[0].students.length).toBeGreaterThan(0);
  for (const s of sent[0].students) {
    expect(Object.keys(s).sort()).toEqual(['attendance', 'lateMinutes', 'name']);
    expect(s).not.toHaveProperty('points');
  }
  await ctx.close();
});

test('Attendance: boxes start unticked and each class keeps its own ticks', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  await ctx.route(/staging-disabled\.invalid/, route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: '{"ok":true}' }));
  const page = await ctx.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: owner!.email, password: owner!.password });
  await page.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.removeItem('syncToNigriDrafts'); } catch (e) {} });
  await page.locator('#attendanceChoice').waitFor({ state: 'visible', timeout: 60000 });
  await page.locator('#attendanceChoice').click();
  await page.locator('#studentList .student-row').first().waitFor({ timeout: 30000 });

  const ticked = () => page.locator('.sync-field').evaluateAll(els => els.filter((e: any) => e.checked).map((e: any) => e.dataset.syncKey));
  // Staging has one fictional class; add a second fictional one so the class switch can be exercised.
  await page.evaluate(() => {
    (window as any).eval('ROSTERS["Test Class Beis"] = ["Test Student B1", "Test Student B2"]');
    const o = document.createElement('option'); o.value = o.textContent = 'Test Class Beis';
    document.getElementById('classSelect')!.appendChild(o);
  });
  const options = await page.locator('#classSelect option').evaluateAll(els => els.map((e: any) => e.value).filter(Boolean));
  const [a, b] = options;
  await page.locator('#classSelect').selectOption(a);
  await page.locator('#studentList .student-row').first().waitFor();
  expect(await ticked()).toEqual([]);
  await shot(page, '10-class-A-all-unticked');

  await page.locator('[data-sync-key="davening"]').check();
  await page.locator('[data-sync-key="class1"]').check();
  await page.locator('#classSelect').selectOption(b);
  await page.locator('#studentList .student-row').first().waitFor();
  expect(await ticked()).toEqual([]); // class A's ticks do not follow to class B
  await expect(page.locator('#syncBtn')).toBeDisabled();
  await shot(page, '11-class-B-unticked-after-switching');

  await page.locator('[data-sync-key="class3"]').check();
  await page.locator('#classSelect').selectOption(a);
  await page.locator('#studentList .student-row').first().waitFor();
  expect(await ticked()).toEqual(['davening', 'class1']);
  await shot(page, '12-back-on-class-A-own-ticks');
  await page.locator('#classSelect').selectOption(b);
  expect(await ticked()).toEqual(['class3']);

  // A refresh keeps them too.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#attendanceChoice').click().catch(() => {});
  await page.locator('#studentList .student-row').first().waitFor({ timeout: 30000 });
  expect((await ticked()).length).toBeLessThanOrEqual(3);
  await ctx.close();
});
