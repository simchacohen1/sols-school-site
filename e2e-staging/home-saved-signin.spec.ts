import { test, expect, type Page, type Route } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInStudent, chooseClassIfAsked } from './staging-common';

// Home page stuck on "Loading…" for boys who are already signed in (bug reports of 14-15 Dec 2026).
// One fictional staging boy: a normal return to Home uses ONE sign-in call; a slow connection says so; no connection shows
// "Can't reach the server" with Try again, and he gets in without typing his passcode again.
//   FTT_HOMELOADING_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_HOMELOADING_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HOMELOADING_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_HOMELOADING_SHOTS || path.join('staging-results', 'home-loading-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE, 'Needs FTT_HOMELOADING_PREVIEW.');
const AUTH = /\/funTorahStudentAuth$/;
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('a signed-in boy comes back to Home: one call, a slow message, and a retry', async ({ page }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const boy = loadCredentials()?.studentAccounts?.[0];
  test.skip(!boy, 'No staging student credentials.');
  await signInStudent(page, boy!, SITE);
  const bar = page.locator('#studentBar'), msg = page.locator('#loginMsg'), form = page.locator('#studentNameInput');

  // Home signs him in once (it was: verify, login, login). The Class Pointer script on this page makes one 'verify' of its own in the
  // background (activity-share.js); Home does not wait for it.
  const calls: string[] = [];
  page.on('request', r => { if (AUTH.test(r.url()) && r.method() === 'POST') calls.push(String(JSON.parse(r.postData() || '{}').action)); });
  const started = Date.now();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(bar).toBeVisible({ timeout: 30000 });
  console.log('Back on Home after ' + (Date.now() - started) + ' ms, sign-in calls: ' + calls.join(', '));
  expect(calls.filter(a => a === 'login')).toHaveLength(1);
  expect(calls.filter(a => a !== 'login').length).toBeLessThanOrEqual(1);
  await shot(page, '1-back-on-home');

  const slow = async (route: Route) => { await new Promise(r => setTimeout(r, 9000)); await route.continue().catch(() => undefined); };
  await page.route(AUTH, slow);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(msg).toContainText('Your internet is slow', { timeout: 15000 });
  await expect(form).toBeHidden();
  await shot(page, '2-slow-internet-message');
  await expect(bar).toBeVisible({ timeout: 40000 });
  await page.unroute(AUTH, slow);

  const block = (route: Route) => route.abort('connectionrefused');
  await page.route(AUTH, block);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#loginCard h2')).toHaveText("Can't reach the server", { timeout: 20000 });
  await expect(page.locator('#restoreRetryBtn')).toBeVisible();
  await expect(form).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
  await shot(page, '3-cannot-reach-server');
  await page.unroute(AUTH, block);
  await page.locator('#restoreRetryBtn').click();
  await expect(bar).toBeVisible({ timeout: 40000 });
  await expect(form).toBeHidden();
  await shot(page, '4-in-after-try-again');
});

// The Homework page refuses unknown preview addresses (assignment-center/staging-guard.js) and then starts no Firebase at all. As in
// teacher-home-waiting.spec.ts: only in this test browser, only this preview is let through; the page still insists on the staging project.
async function allowHomework(page: Page) {
  const mine = JSON.stringify(new URL(SITE).hostname);
  const allow = (file: RegExp, from: string, to: string) => page.context().route(file, async route => {
    const r = await route.fetch(), body = await r.text();
    if (!body.includes(from)) throw new Error(String(file) + ' changed');
    await route.fulfill({ response: r, body: body.replace(from, () => to) });
  });
  await allow(/assignment-center\/staging-guard\.js/, 'var hostOk = ', 'var hostOk = host === ' + mine + ' || ');
  await allow(/assignment-center\/homework-common\.js/, '(host === STAGING_HOST ||', '(host === ' + mine + ' || host === STAGING_HOST ||');
  await page.context().route('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/homeworkPortal', async route => {
    const cors = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type,authorization', 'access-control-allow-methods': 'POST' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try {
      const r = await route.fetch({ headers: { ...route.request().headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
      await route.fulfill({ response: r, headers: { ...r.headers(), ...cors } });
    } catch { await route.abort().catch(() => undefined); }
  });
}

test('a brand-new passcode sign-in from scratch: wrong passcode refused, right one gets in, and a tool opens', async ({ browser }) => {
  test.setTimeout(180000);
  const boy = loadCredentials()?.studentAccounts?.find(b => b.classId === 'TEST-ALEF');
  test.skip(!boy, 'No staging student credentials.');
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } }); // nothing saved from any earlier visit
  const page = await context.newPage();
  await allowHomework(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#restoreRetryBtn')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('b3Games_studentId'))).toBeNull();
  await shot(page, '5-new-sign-in-form');

  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill('wrong-' + Date.now());
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#loginMsg')).toContainText('Name or passcode is wrong', { timeout: 45000 });
  await expect(page.locator('#studentBar')).toBeHidden();
  await page.locator('#classPinInput').fill('');
  await shot(page, '6-wrong-passcode-refused');

  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  await chooseClassIfAsked(page, boy!.classId);
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#studentNameLabel')).toContainText(boy!.name);
  // His class was really read: he sees his tools or a clear locked card, never an empty page.
  await expect(page.locator('#gamesArea:not(.hidden) .game-card:not(.hidden), #lockedCard:not(.hidden)').first()).toBeVisible({ timeout: 20000 });
  await shot(page, '7-new-sign-in-done');

  // Another page of the site accepts the same sign-in, and Home still knows him when he comes back.
  const studentId = await page.evaluate(() => sessionStorage.getItem('b3Games_studentId'));
  const profileRead = page.waitForResponse(r => r.url().includes('/b3Games/students/' + studentId + '/profile.json') && r.status() === 200, { timeout: 45000 });
  await page.goto(SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
  await profileRead; // the database accepts his sign-in here too
  expect(await page.evaluate(async () => (await (window as any).firebase.auth().currentUser?.getIdTokenResult())?.claims?.b3StudentId)).toBe(studentId);
  // Homework may be open or closed for this class; either is a real answer. "Can't reach" or "sign in" is not.
  const tabs = page.locator('#tab-todo'), closed = page.getByText(/closed|locked|not open/i).first();
  await expect(tabs.or(closed).first()).toBeVisible({ timeout: 45000 });
  await expect(page.getByText(/Can't reach the server|sign in again|Please sign in/i)).toHaveCount(0);
  console.log('Homework: ' + (await closed.isVisible() ? 'closed for this class' : 'open'));
  await shot(page, '8-homework-accepts-sign-in');
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#studentNameInput')).toBeHidden();
  await context.close();
});
