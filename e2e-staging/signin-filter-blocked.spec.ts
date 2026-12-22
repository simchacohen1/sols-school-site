import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, chooseClassIfAsked } from './staging-common';

// Sign-in when an internet filter blocks Google's sign-in service (2026-12-14).
// A boy's passcode was accepted but the browser could not reach identitytoolkit.googleapis.com,
// and he saw "Firebase sign-in was interrupted"; the Teacher Sign In card showed the raw
// "Firebase: A network AuthError ... (auth/network-request-failed)".
//
// Checks (fictional staging accounts only):
//  1. Boy: with identitytoolkit/securetoken blocked, a right passcode shows the new plain message
//     naming the exact addresses, and he is NOT let in half signed in.
//  2. Boy: the filter is opened again, the same sign-in works (normal path unchanged).
//  3. Teacher Sign In card, computer: with Google's sign-in addresses blocked, the card shows the
//     teacher message naming the addresses, never the raw Firebase text.
//  4. Teacher Sign In card, phone return: a saved raw network error from a redirect trip is shown
//     as the teacher message.
//  5. Boy (21 Dec 2026, sign-in relay): with ONLY Google's two addresses blocked, sign-in goes through our own
//     function funTorahSignInRelay instead, he gets in, his login refreshes through it, and he stays signed in
//     after a reload. Check 1 therefore blocks the relay too (a filter that blocks both).
//
//   FTT_SIGNINFILTER_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app

const SITE = String(process.env.FTT_SIGNINFILTER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SIGNINFILTER_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SIGNINFILTER_SHOTS || path.join('staging-results', 'signin-filter-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE, 'Needs FTT_SIGNINFILTER_PREVIEW.');

const GOOGLE_SIGNIN = /^https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//;
const RELAY = /^https:\/\/us-central1-fun-torah-tools-staging\.cloudfunctions\.net\/funTorahSignInRelay\//;
const GOOGLE_TEACHER = /^https:\/\/((identitytoolkit|securetoken)\.googleapis\.com|apis\.google\.com|accounts\.google\.com|[a-z0-9-]+\.firebaseapp\.com\/__\/auth)\b/;

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('boy: blocked Google sign-in shows the exact addresses, then works once allowed', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const creds = loadCredentials();
  test.skip(!creds?.studentAccounts?.length, 'No staging student credentials.');
  const boy = creds!.studentAccounts[0];
  let blocked = 0;
  const block = async (route: import('@playwright/test').Route) => { blocked++; await route.abort('connectionrefused'); };
  await page.context().route(GOOGLE_SIGNIN, block);
  await page.context().route(RELAY, block); // a filter that blocks our relay too

  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  await chooseClassIfAsked(page, boy.classId);

  const msg = page.locator('#loginMsg');
  await expect(msg).toContainText('passcode is right', { timeout: 60000 });
  await expect(msg).toContainText('identitytoolkit.googleapis.com');
  await expect(msg).toContainText('securetoken.googleapis.com');
  await expect(msg).not.toContainText('Firebase');
  await expect(page.locator('#studentBar')).toBeHidden();
  expect(blocked).toBeGreaterThan(0);
  // The whole message fits on one screen at 1366x768 (no page scrolling).
  const box = await msg.boundingBox();
  expect(box && box.y + box.height).toBeLessThanOrEqual(768);
  await shot(page, '1-boy-filter-blocked-message');

  // Filter opened: the same sign-in now works.
  await page.context().unroute(GOOGLE_SIGNIN, block);
  await page.context().unroute(RELAY, block);
  await page.locator('#studentSignInBtn').click();
  await chooseClassIfAsked(page, boy.classId);
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  await shot(page, '2-boy-signed-in-after-filter-allows');
});

test('boy: Google sign-in blocked by the filter, he still gets in through our relay and stays in', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const creds = loadCredentials();
  test.skip(!creds?.studentAccounts?.length, 'No staging student credentials.');
  const boy = creds!.studentAccounts[0];
  let blockedGoogle = 0;
  const relayed: string[] = [];
  await page.context().route(GOOGLE_SIGNIN, async route => { blockedGoogle++; await route.abort('connectionrefused'); });
  page.on('response', res => { if (RELAY.test(res.url())) relayed.push(res.url().replace(/\?.*$/, '').split('/').pop() + ' ' + res.status()); });

  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  await chooseClassIfAsked(page, boy.classId);
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#loginMsg')).not.toContainText('cannot reach Google');
  expect(blockedGoogle).toBeGreaterThan(0);
  expect(relayed).toContain('accounts:signInWithCustomToken 200');
  await shot(page, '5-boy-signed-in-through-relay');

  // His login is refreshed through the relay too (Firebase does this every hour).
  const fresh = await page.evaluate(async () => {
    const user = (window as any).firebase?.auth?.().currentUser;
    if (!user) return 'no user';
    try { return (await user.getIdToken(true)) ? 'ok' : 'empty'; } catch (e) { return String((e as Error)?.message || e); }
  });
  expect(fresh).toBe('ok');
  expect(relayed).toContain('token 200');

  // After a reload he is still signed in (the saved login is checked through the relay).
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  await shot(page, '6-boy-still-signed-in-after-reload');
});

test('teacher card on a computer: blocked Google sign-in names the addresses', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.context().route(GOOGLE_TEACHER, route => route.abort('connectionrefused'));
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  const btn = page.locator('#teacherGoogleSignInBtn');
  await expect(btn).toBeVisible({ timeout: 30000 });
  const popup = page.waitForEvent('popup', { timeout: 10000 }).catch(() => null);
  await btn.click();
  const msg = page.locator('#teacherSignInMsg');
  await expect(msg).toContainText('internet filter', { timeout: 60000 });
  await expect(msg).toContainText('auth.sols.tools');
  await expect(msg).toContainText('identitytoolkit.googleapis.com');
  await expect(msg).not.toContainText('Firebase');
  await expect(btn).toBeEnabled();
  const tbox = await msg.boundingBox();
  expect(tbox && tbox.y + tbox.height).toBeLessThanOrEqual(768);
  const p = await popup; if (p) await p.close().catch(() => undefined);
  await shot(page, '3-teacher-card-filter-blocked-message');
});

test('teacher card after a phone trip to Google: raw network error becomes the plain message', async ({ page }) => {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#teacherGoogleSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => {
    const raw = 'Firebase: A network AuthError (such as timeout, interrupted connection or unreachable host) has occurred. (auth/network-request-failed).';
    sessionStorage.setItem('b3GoogleSignInError', raw);
    window.dispatchEvent(new CustomEvent('b3-google-signin-error', { detail: { message: raw } }));
  });
  const msg = page.locator('#teacherSignInMsg');
  await expect(msg).toContainText('internet filter', { timeout: 10000 });
  await expect(msg).not.toContainText('Firebase');
  await shot(page, '4-teacher-card-phone-return-message');
});
