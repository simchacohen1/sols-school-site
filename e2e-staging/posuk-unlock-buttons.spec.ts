import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Posuk Practice: a teacher opens pesukim for recordings with the lock button and "Open up to here" on each posuk; boys see none.
// Staging preview of the branch, the session's OWN temporary class, fictional staging accounts only.
//   FTT_UNLOCK_SITE=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored file>  [FTT_SHOT_DIR=<dir>]
const SITE = (process.env.FTT_UNLOCK_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_UNLOCK_SITE must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHOT_DIR || path.join('staging-results', 'posuk-unlock-buttons');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test') as any;
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A3');
test.skip(!SITE || !teacher?.uid || !boy, 'NOT VERIFIED: needs FTT_UNLOCK_SITE and the fictional staging credentials file');
test.describe.configure({ mode: 'serial' });
test.setTimeout(240000);
test.use({ viewport: { width: 1366, height: 768 } });

const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
// In CI the workflow's own temporary class (FTT_UNLOCK_CLASS) is used: no gcloud / Google sign-in needed, and the workflow deletes it.
const CI_CLASS = process.env.FTT_UNLOCK_CLASS || '';
let CLS = CI_CLASS;
test.beforeAll(() => { if (!CI_CLASS) CLS = helper('create', '--name', 'unlock-btns', '--teacher', teacher.uid).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLS && !CI_CLASS) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
// The staging functions only allow the main staging origin, so a preview channel relays them from Node.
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
const cell = (page: Page, v: number) => page.locator('#pkPosuk .pk-btn').nth(v - 1);
const state = (page: Page, v: number) => cell(page, v).getAttribute('data-ofs');

test('teacher: lock button and Open up to here on each posuk; boy sees none', async ({ browser }) => {
  const tp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  tp.on('dialog', d => d.accept().catch(() => undefined));
  await relay(tp);
  await signInAdult(tp, teacher, SITE);
  await tp.goto(`${SITE}/record_pesukim/student.html?class=${CLS}&sefer=Bereishis&perek=1`, { waitUntil: 'domcontentloaded' });
  const lock = (v: number) => cell(tp, v).locator('[data-ofs-act="toggle"]');
  const upTo = (v: number) => cell(tp, v).locator('[data-ofs-act="upto"]');
  await expect(lock(3)).toBeVisible({ timeout: 90000 });
  await expect.poll(() => state(tp, 3), { timeout: 30000 }).toBe('locked');
  await shot(tp, 'teacher-1-every-posuk-has-lock-and-up-to-here');

  await lock(2).click();
  await expect.poll(() => state(tp, 2), { timeout: 30000 }).toBe('open');
  await expect(tp.locator('.ofs-msg')).toContainText(/Opened/, { timeout: 30000 });
  await shot(tp, 'teacher-2-one-tap-opens-posuk-2');

  await upTo(5).click();
  for (const v of [1, 2, 3, 4, 5]) await expect.poll(() => state(tp, v), { timeout: 30000 }).toBe('open');
  expect(await state(tp, 6)).toBe('locked');
  await shot(tp, 'teacher-3-open-up-to-here-opens-1-to-5');

  await tp.reload({ waitUntil: 'domcontentloaded' });
  await expect(lock(3)).toBeVisible({ timeout: 90000 });
  await expect.poll(() => state(tp, 5), { timeout: 30000 }).toBe('open');
  expect(await state(tp, 6), 'saved on the server, not just on screen').toBe('locked');

  await lock(3).click();
  await expect.poll(() => state(tp, 3), { timeout: 30000 }).toBe('locked');
  expect(await state(tp, 2)).toBe('open');
  expect(await state(tp, 4)).toBe('open');
  await shot(tp, 'teacher-4-one-tap-closes-posuk-3');
  // layout: no page scroll needed to reach the grid, and no control sits on another
  const overlap = await tp.evaluate(() => {
    const els = Array.from(document.querySelectorAll('#pkPosuk [data-ofs-act]')).map(e => e.getBoundingClientRect());
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = els[i], b = els[j]; if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) return true; }
    return false;
  });
  expect(overlap).toBe(false);
  // clean up: close everything again
  await tp.evaluate(async cls => { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'closeAll' }); }, CLS).catch(() => undefined);

  // the boy: only sees which are open, never the buttons
  const bp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await relay(bp);
  await bp.route('**/funTorahStudentAuth*', async route => {
    const origin = new URL(SITE).origin;
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...route.request().headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
  await bp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await bp.locator('#studentNameInput').fill(boy!.name);
  await bp.locator('#classPinInput').fill(boy!.passcode);
  await bp.locator('#studentSignInBtn').click();
  try { await bp.getByRole('button', { name: 'Test Class Alef' }).click({ timeout: 15000 }); } catch (_e) { /* single class */ }
  await expect(bp.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await bp.goto(SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1', { waitUntil: 'domcontentloaded' });
  await expect(bp.locator('#pkPosuk .pk-btn').first()).toBeVisible({ timeout: 90000 });
  await expect.poll(() => bp.locator('#pkPosuk .pk-btn').first().getAttribute('data-ofs'), { timeout: 30000 }).toMatch(/open|locked/);
  await expect(bp.locator('[data-ofs-act]')).toHaveCount(0);
  await expect(bp.locator('[data-ofs-ctl]')).toHaveCount(0);
  await shot(bp, 'boy-1-sees-open-or-locked-but-no-buttons');
});
