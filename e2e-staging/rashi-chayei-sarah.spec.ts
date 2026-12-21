import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Parshas Chayei Sarah Rashis (Perek 23, 8 Rashis) in Rashi Letters: the boy's tile, the list of the 8 Rashis,
// one Rashi shown in Rashi script, the Vayeira tile still working, no overlap of the tiles, and the teacher's
// lock buttons on the Chayei Sarah rows. Staging preview only, fictional staging accounts, own temporary class.
//   FTT_CHAYEI_SITE=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored file>
//   [FTT_CHAYEI_CLASS=<own class>] [FTT_CHAYEI_SHOTS=<dir>]
const SITE = (process.env.FTT_CHAYEI_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAYEI_SITE must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CHAYEI_SHOTS || process.env.FTT_SHOT_DIR || path.join('staging-results', 'rashi-chayei-sarah');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test') as any;
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !teacher || !boy, 'NOT VERIFIED: needs FTT_CHAYEI_SITE and the fictional staging credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(240000);

const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const CI_CLASS = process.env.FTT_CHAYEI_CLASS || '';
let CLS = CI_CLASS;
test.beforeAll(() => { if (!CI_CLASS && teacher?.uid) CLS = helper('create', '--name', 'rashi-chayei', '--student', 'test_student_alef', '--teacher', teacher.uid).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLS && !CI_CLASS) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } } });

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
async function relay(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function signInBoy(page: Page) {
  await relay(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  // The boy signs into the run's own temporary class (games open), never the shared Test Class Alef, whose games may be closed.
  await page.getByRole('button', { name: new RegExp('Temp Test ' + CLS.slice(5), 'i') }).click({ timeout: 30000 });
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rashi-letters', 'data', 'chayei-sarah-rashi.json'), 'utf8'));
const overlaps = (a: any, b: any) => a && b && a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

test('boy: Chayei Sarah tile, the 8 Rashis, one Rashi in Rashi script, Vayeira still there', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await signInBoy(page);
  await page.goto(`${SITE}/rashi-letters/student.html`, { waitUntil: 'domcontentloaded' });
  const chayei = page.locator('.chayei-sarah-reading-tile'), vayeira = page.locator('.vayeira-reading-tile');
  await expect(chayei).toBeVisible({ timeout: 90000 });
  await expect(chayei).toContainText('רש"י פרשת חיי שרה');
  await expect(vayeira).toBeVisible();
  // The tile label is in Rashi script, like the Vayeira tile.
  expect(await chayei.locator('small').evaluate(e => getComputedStyle(e).fontFamily)).toMatch(/Mekorot Rashi/);
  // Side by side in one row, and nothing overlaps, at a laptop, a small laptop and a Chromebook size.
  for (const [w, h] of [[1366, 768], [1280, 720], [1100, 640]]) {
    await page.setViewportSize({ width: w, height: h });
    const boxes = await page.locator('#letterGrid > *').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
    const a = await chayei.boundingBox(), b = await vayeira.boundingBox();
    expect(overlaps(a, b), `tiles overlap at ${w}x${h}`).toBe(false);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j]), `grid items ${i},${j} overlap at ${w}x${h}`).toBe(false);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await shot(page, '01-boy-home-chayei-sarah-tile-next-to-vayeira');

  await chayei.click();
  await expect(page.locator('#recordHub h2')).toHaveText('📖 Parshas Chayei Sarah — Rashi Readings', { timeout: 60000 });
  const rows = page.locator('#recordHub .rr-menu-row');
  await expect(rows).toHaveCount(8, { timeout: 60000 });
  const names = await rows.locator('strong').allTextContents();
  expect(names).toEqual(catalog.passages.map((p: any) => `Perek 23, Pasuk ${p.pasuk}`));
  await expect(rows.nth(1)).toContainText('הַמַּכְפֵּלָה: בַּיִת');
  await shot(page, '02-boy-list-of-8-chayei-sarah-rashis');

  // Open the Rashi on pasuk 9: the full Rashi, in Rashi script, labelled Chayei Sarah 23:9.
  await rows.nth(1).locator('button').last().click();
  const passage = page.locator('.rr-passage');
  await expect(passage).toBeVisible({ timeout: 30000 });
  expect((await passage.textContent())!.normalize('NFC')).toBe(catalog.passages[1].text.normalize('NFC'));
  expect(await passage.evaluate(e => getComputedStyle(e).fontFamily)).toMatch(/Mekorot Rashi/);
  await expect(page.locator('#recordScreen')).toContainText('Parshas Chayei Sarah · 23:9');
  await expect(page.locator('#recordScreen')).toContainText('Read This Rashi');
  await shot(page, '03-boy-rashi-23-9-in-rashi-script');

  // The longest one (pasuk 1) also shows whole.
  await page.goto(`${SITE}/rashi-letters/student.html`, { waitUntil: 'domcontentloaded' });
  await page.locator('.chayei-sarah-reading-tile').click({ timeout: 90000 });
  await page.locator('#recordHub .rr-menu-row').first().locator('button').last().click();
  await expect(page.locator('.rr-passage')).toContainText('וּבַת כ׳ כְּבַת ז׳ לְיֹפִי:', { timeout: 30000 });
  await shot(page, '04-boy-rashi-23-1-whole');

  // Vayeira is unchanged: its tile still opens its own 36 Rashis.
  await page.goto(`${SITE}/rashi-letters/student.html`, { waitUntil: 'domcontentloaded' });
  await page.locator('.vayeira-reading-tile').click({ timeout: 90000 });
  await expect(page.locator('#recordHub h2')).toHaveText('📖 Parshas Vayeira — Rashi Readings', { timeout: 60000 });
  await expect(page.locator('#recordHub .rr-menu-row').first()).toBeVisible({ timeout: 60000 });
  await shot(page, '05-boy-vayeira-still-works');
  expect(errors, 'page errors').toEqual([]);
});

test('teacher: Chayei Sarah rows have lock buttons, and one tap opens a Rashi for sending', async ({ browser }) => {
  const tp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  tp.on('dialog', d => d.accept().catch(() => undefined));
  await relay(tp);
  await signInAdult(tp, teacher, SITE);
  await tp.goto(`${SITE}/rashi-letters/student.html?class=${CLS}`, { waitUntil: 'domcontentloaded' });
  await tp.locator('.chayei-sarah-reading-tile').click({ timeout: 90000 });
  const rows = tp.locator('#recordHub .rr-menu-row');
  await expect(rows).toHaveCount(8, { timeout: 60000 });
  const lock = (i: number) => rows.nth(i).locator('[data-ofs-act="toggle"]');
  const state = (i: number) => rows.nth(i).getAttribute('data-ofs');
  await expect(lock(0)).toBeVisible({ timeout: 60000 });
  await expect.poll(() => state(0), { timeout: 30000 }).toBe('locked');
  await shot(tp, '06-teacher-chayei-sarah-rows-with-locks');
  await lock(0).click();
  await expect.poll(() => state(0), { timeout: 30000 }).toBe('open');
  expect(await state(1)).toBe('locked');
  await shot(tp, '07-teacher-one-tap-opens-rashi-23-1');
  await tp.evaluate(async cls => { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'closeAll' }); }, CLS).catch(() => undefined);
});
