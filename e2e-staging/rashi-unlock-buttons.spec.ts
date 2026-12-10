import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Rashi practice: a teacher opens each Rashi for recordings with the lock button and "Open up to here" on the Rashi rows.
// Staging preview of the branch, the session's OWN temporary class, fictional staging accounts only.
//   FTT_UNLOCK_SITE=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored file>  [FTT_SHOT_DIR=<dir>]
const SITE = (process.env.FTT_UNLOCK_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_UNLOCK_SITE must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHOT_DIR || path.join('staging-results', 'rashi-unlock-buttons');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test') as any;
test.skip(!SITE || !teacher?.uid, 'NOT VERIFIED: needs FTT_UNLOCK_SITE and the fictional staging credentials file');
test.describe.configure({ mode: 'serial' });
test.setTimeout(240000);
test.use({ viewport: { width: 1366, height: 768 } });

const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
// In CI the workflow's own temporary class (FTT_UNLOCK_CLASS) is used: no gcloud / Google sign-in needed, and the workflow deletes it.
const CI_CLASS = process.env.FTT_UNLOCK_CLASS || '';
let CLS = CI_CLASS;
test.beforeAll(() => { if (!CI_CLASS) CLS = helper('create', '--name', 'rashi-unlock', '--teacher', teacher.uid).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLS && !CI_CLASS) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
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

test('teacher: Rashi rows have a lock and Open up to here (Vayeira list)', async ({ browser }) => {
  const tp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  tp.on('dialog', d => d.accept().catch(() => undefined));
  await relay(tp);
  await signInAdult(tp, teacher, SITE);
  await tp.goto(`${SITE}/rashi-letters/student.html?class=${CLS}`, { waitUntil: 'domcontentloaded' });
  await tp.locator('.vayeira-reading-tile').click({ timeout: 90000 });
  const rows = tp.locator('#recordHub .rr-menu-row');
  await expect(rows.first()).toBeVisible({ timeout: 60000 });
  const lock = (i: number) => rows.nth(i).locator('[data-ofs-act="toggle"]');
  const upTo = (i: number) => rows.nth(i).locator('[data-ofs-act="upto"]');
  const state = (i: number) => rows.nth(i).getAttribute('data-ofs');
  await expect(lock(2)).toBeVisible({ timeout: 60000 });
  await expect(upTo(2)).toContainText('Open up to here');
  await expect.poll(() => state(2), { timeout: 30000 }).toBe('locked');
  await shot(tp, 'rashi-1-every-rashi-has-lock-and-up-to-here');

  await lock(1).click();
  await expect.poll(() => state(1), { timeout: 30000 }).toBe('open');
  await shot(tp, 'rashi-2-one-tap-opens-rashi-2');

  await upTo(3).click();
  for (const i of [0, 1, 2, 3]) await expect.poll(() => state(i), { timeout: 30000 }).toBe('open');
  expect(await state(4)).toBe('locked');
  await shot(tp, 'rashi-3-open-up-to-here-opens-first-four');

  await lock(2).click();
  await expect.poll(() => state(2), { timeout: 30000 }).toBe('locked');
  expect(await state(1)).toBe('open');
  expect(await state(3)).toBe('open');
  await shot(tp, 'rashi-4-one-tap-closes-rashi-3');
  await tp.evaluate(async cls => { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'closeAll' }); }, CLS).catch(() => undefined);
});
