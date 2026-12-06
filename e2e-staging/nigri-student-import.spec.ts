import { test, expect, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { fakeXlsx } from './fake-xlsx';

// Owner-only "Import Nigri student IDs" on a staging PREVIEW channel, with the fictional owner and YOUR OWN temporary fictional class:
//   node scripts/staging-test-class.mjs create --name b9-et-nigri --student test_student_alef --student test_student_alef2 --student test_student_alef3 --teacher <uid>
//   FTT_NSI_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_NSI_CLASS=TEST-B9-ET-NIGRI FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/nigri-student-import.spec.ts --workers=1
// then delete the class again (node scripts/staging-test-class.mjs delete TEST-B9-ET-NIGRI).
// The class name must hold the words "B9 ET" so the fake Nigri class "B9 ET" fits it. The sync service is replaced by a stand-in at the
// network (staging cannot reach the real one), and the "Nigri export" is a made-up .xlsx built in memory. No real student data anywhere.
const SITE = String(process.env.FTT_NSI_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_NSI_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NSI_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_NSI_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_NSI_SHOTS || path.join('staging-results', 'nigri-student-import');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_NSI_PREVIEW, FTT_NSI_CLASS and the fictional staging credentials to run this');
test.setTimeout(6 * 60 * 1000);

const HEAD = ['LastName', 'kidFirst', 'childID', 'childGrades', 'totalDaySection', '', ''];
const FILE = fakeXlsx([
  HEAD,
  ['Student A1', 'Test', '8001', 'B9 ET', 'Full Day', '', ''],
  ['A2 Student', 'Test', '8002', 'B9 ET', 'Morning', '', ''],
  ['Unknown', 'Fakeboy', '8003', 'B9 ET', 'Full Day', '', ''],
  ['Elsewhere', 'Fakeboy', '8004', 'B8', 'Full Day', '', ''],
  ['Else', 'Fakeboy', '8005', 'B8 / B8 ET 1', 'Full Day', '', ''],
  ['Bad', 'Row', 'x', 'B9 ET', 'Full Day', '', '']
]);

async function schoolIdOf(page: any, classId: string): Promise<string> {
  return page.evaluate(async (id: string) => (await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + id + '/schoolId').once('value')).val(), classId);
}

type Logged = { method: string; path: string; body: string; type: string };
async function ownerContext(ctx: BrowserContext, log: Logged[], store: { ids: Record<string, string> | null }) {
  await ctx.route(/nigrisync\.onrender\.com|staging-disabled\.invalid/, async route => {
    const req = route.request(), url = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (status: number, body: any) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (url.pathname === '/health') return json(200, { ok: true });
    log.push({ method: req.method(), path: url.pathname, body: req.postData() || '', type: req.headers()['content-type'] || '' });
    if (url.pathname === '/nigri-student-ids') {
      if (req.method() === 'GET') return json(200, store.ids ? { saved: true, savedAt: Date.now(), ids: store.ids, count: Object.keys(store.ids).length } : { saved: false, ids: {} });
      if (req.method() === 'PUT') { store.ids = JSON.parse(req.postData() || '{}').ids; return json(200, { saved: true, savedAt: Date.now(), count: Object.keys(store.ids || {}).length }); }
    }
    return json(404, {});
  });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  return page;
}

test('owner imports a made-up Nigri export: matched X of Y per class, odd classes flagged, a boy fixed by hand, only ids saved', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1100 } });
  const log: Logged[] = [];
  const store: { ids: Record<string, string> | null } = { ids: null };
  const page = await ownerContext(ctx, log, store);
  let n = 0;
  const shot = (name: string) => page.screenshot({ path: path.join(SHOTS, String(++n).padStart(2, '0') + '-' + name + '.png'), fullPage: true });
  try {
    await signInAdult(page, owner!, SITE);
    const schoolId = await schoolIdOf(page, CLASS);
    expect(schoolId, 'the temporary class has a school').toBeTruthy();
    await page.goto(SITE + '/owner-admin.html#' + encodeURIComponent(schoolId) + '/nigri', { waitUntil: 'domcontentloaded' });
    const card = page.locator('#nigriImportCard');
    await expect(card).toBeVisible({ timeout: 90000 });
    await expect(card).toContainText('Import Nigri student IDs');
    await expect(card).toContainText('read in this browser only');
    await expect(card).toContainText('No Nigri student IDs saved yet.', { timeout: 60000 });
    await shot('admin-import-screen');

    await page.setInputFiles('#nigriStudentFile', { name: 'fake-nigri-students.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: FILE });
    // Matched X of Y, with a line per Nigri class
    await expect(card).toContainText('Matched 2 of 5', { timeout: 60000 });
    const good = card.locator('tr[data-group="B9 ET"]');
    await expect(good).toContainText('Matched 2 of 3');
    await expect(good).toContainText('Temp Test ' + CLASS.slice(5));
    // Odd classes flagged
    await expect(card.locator('tr[data-group="B8"]')).toContainText('Check this class');
    await expect(card.locator('tr[data-group="B8 / B8 ET 1"]')).toContainText('more than one class');
    await expect(card.locator('[data-odd]')).toContainText('2 boys');
    // A bad row is reported, not silently dropped
    await expect(card).toContainText('Row 7 has no valid childID');
    // The three boys who did not match get a picker
    await expect(card.locator('table[data-unmatched] tr')).toHaveCount(3);
    await shot('matched-2-of-5-odd-classes-flagged');

    // Nothing saved yet; fix the unknown boy by hand
    expect(store.ids).toBeNull();
    await card.locator('select[data-child="8003"]').selectOption({ label: 'Test Student A3' });
    await expect(card).toContainText('Matched 3 of 5');
    await expect(card.locator('tr[data-group="B9 ET"]')).toContainText('Matched 3 of 3');
    await shot('fixed-one-boy');

    await card.getByRole('button', { name: 'Save 3 Nigri student IDs' }).click();
    await expect(card).toContainText('Saved ✓ 3 Nigri student IDs', { timeout: 30000 });
    await shot('saved');

    // What was saved: only { ourStudentId: childID }
    const put = log.find(l => l.method === 'PUT' && l.path === '/nigri-student-ids')!;
    expect(put, 'one save request').toBeTruthy();
    expect(JSON.parse(put.body)).toEqual({ ids: { test_student_alef: '8001', test_student_alef2: '8002', test_student_alef3: '8003' } });
    expect(put.body).not.toMatch(/Fakeboy|Student A|B9|B8|Full Day|Morning|Unknown/);
    // The file itself never left the browser: no request carried it, and nothing else went to the service
    expect(log.every(l => /json/.test(l.type) || l.method === 'GET'), 'only small JSON requests').toBe(true);
    expect(log.map(l => l.method + ' ' + l.path).filter(x => !/nigri-student-ids$/.test(x))).toEqual([]);
    // The names from the file are gone from the page and from storage
    const leaks = await page.evaluate(() => ({
      dom: /Fakeboy|Elsewhere|Unknown/.test(document.documentElement.outerHTML),
      storage: /Fakeboy|8001|Elsewhere/.test(JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)))
    }));
    expect(leaks).toEqual({ dom: false, storage: false });

    // Importing again keeps the saved match (including the hand-picked one)
    await page.setInputFiles('#nigriStudentFile', { name: 'fake-nigri-students.xlsx', mimeType: 'application/octet-stream', buffer: FILE });
    await expect(card).toContainText('Matched 3 of 5', { timeout: 60000 });
    await shot('import-again-keeps-saved');
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(card).toContainText('Saved earlier: 3 student IDs');
  } finally {
    await ctx.close();
  }
});

test('a file that is not an Excel export, and one without the id column, get a plain message', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await ownerContext(ctx, [], { ids: null });
  try {
    await signInAdult(page, owner!, SITE);
    const schoolId = await schoolIdOf(page, CLASS);
    await page.goto(SITE + '/owner-admin.html#' + encodeURIComponent(schoolId) + '/nigri', { waitUntil: 'domcontentloaded' });
    const card = page.locator('#nigriImportCard');
    await expect(card).toBeVisible({ timeout: 90000 });
    await page.setInputFiles('#nigriStudentFile', { name: 'notes.xlsx', mimeType: 'text/plain', buffer: Buffer.from('this is not a spreadsheet') });
    await expect(card).toContainText('does not look like an Excel', { timeout: 30000 });
    await page.setInputFiles('#nigriStudentFile', { name: 'wrong.xlsx', mimeType: 'application/octet-stream', buffer: fakeXlsx([['Name', 'Grade'], ['x', 'y']]) });
    await expect(card).toContainText('Could not find the column(s)', { timeout: 30000 });
    await page.screenshot({ path: path.join(SHOTS, '09-bad-files.png') });
  } finally { await ctx.close(); }
});
