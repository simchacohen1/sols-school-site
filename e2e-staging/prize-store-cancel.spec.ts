import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Prize Store: a fictional boy buys a prize and cancels it. The Cancel must work (the request disappears from
// "pending", the points come back, a "Request canceled" message shows) or, if it cannot, show a clear reason.
// Live bug it guards against: every Cancel answered "That request no longer exists." because the server's
// database transaction started from an empty value.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
// Set FTT_CANCEL_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_CANCEL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CANCEL_PREVIEW must be a fun-torah-tools-staging address.');
// The workflow sets FTT_CANCEL_CLASS to its own temporary class (everything open, deleted after the run). Without it the shared fixture class is used.
const CLASS = process.env.FTT_CANCEL_CLASS || 'TEST-ALEF';
const CLASS_LABEL = CLASS === 'TEST-ALEF' ? 'Test Class Alef' : 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CANCEL_SHOTS || path.join('staging-results', 'prize-store-cancel-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const student = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function signIn(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student!.name);
  await page.locator('#classPinInput').fill(student!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL, exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// A fresh temporary class starts every boy at 0 points: a class teacher adds 60 first (the studentRewardsTeacher server function), as in a real class.
async function addPoints(browser: import('@playwright/test').Browser) {
  if (!teacherAccount) return;
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  const page = await ctx.newPage();
  page.on('dialog', d => { if (d.type() === 'prompt') d.accept(/Adjust/i.test(d.message()) ? '60' : 'Playwright proof').catch(() => undefined); else d.accept().catch(() => undefined); });
  await signInAdult(page, teacherAccount, SITE);
  await page.goto(`${SITE}/student-rewards/teacher.html?class=${CLASS}&tab=Students`, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: '#fttTeacherLessonOverlay,#fttActivityScreenShare{display:none!important}' });
  await page.locator('.points-student-card', { hasText: student!.name }).first().click({ timeout: 90000 });
  const bal = async () => Number((await page.locator('#adjustPoints b').innerText()).replace(/[^0-9-]/g, ''));
  await expect(page.locator('#adjustPoints')).toBeVisible({ timeout: 30000 });
  const before = await bal();
  if (before < 30) {
    await page.locator('#adjustPoints').click();
    await expect.poll(bal, { timeout: 60000 }).toBe(before + 60);
  }
  await ctx.close();
}

test.skip(!SITE || !student, 'NOT VERIFIED: set FTT_CANCEL_PREVIEW and the fictional staging credentials');

const balanceOf = async (page: Page) => Number(await page.locator('.prize-points-pill b').first().innerText());

test('a boy buys a prize and Cancel returns the points and removes the pending request', async ({ browser }) => {
  test.setTimeout(240000);
  await addPoints(browser);
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  const dialogs: string[] = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept().catch(() => undefined); });
  const cancelCalls: { status: number; body: string }[] = [];
  page.on('response', async r => {
    if (r.url().includes('/studentRewardsCancel') && r.request().method() === 'POST') cancelCalls.push({ status: r.status(), body: await r.text().catch(() => '') });
  });

  await signIn(page);
  await page.goto(SITE + '/student-rewards/student.html', { waitUntil: 'domcontentloaded' });
  // Another session's teacher lesson shared to the staging class can cover the page and keeps coming back; hide it so this test is about the Prize Store only.
  await page.addStyleTag({ content: '#fttTeacherLessonOverlay,#fttActivityScreenShare{display:none!important}' });
  await page.locator('#studentNav').getByText('Rewards').first().click({ timeout: 60000 });
  const buy = page.locator('[data-redeem="pz-pencil"]');
  await expect(buy).toBeVisible({ timeout: 60000 });
  const before = await balanceOf(page);
  expect(before, 'the fictional boy needs at least 10 points on staging').toBeGreaterThanOrEqual(10);
  await shot(page, 'before-buying-the-prize');

  const pendingBefore = await page.locator('.cancel-request[data-cancel-request]').count();
  await buy.click();
  await expect(page.locator('.cancel-request[data-cancel-request]')).toHaveCount(pendingBefore + 1, { timeout: 60000 });
  await shot(page, 'prize-bought-pending-with-cancel-button');
  const afterBuy = await balanceOf(page);
  expect(afterBuy).toBe(before - 10);

  await page.locator('.cancel-request[data-cancel-request]').first().click();
  await expect(page.locator('#prizeAskBox')).toContainText('Cancel your request');
  await shot(page, 'cancel-question-in-the-page');
  await page.locator('#prizeAskYes').click();
  await expect(page.getByText(/Request canceled/i).first()).toBeVisible({ timeout: 30000 });
  await shot(page, 'cancel-clicked-request-canceled-message');
  await expect(page.locator('.cancel-request[data-cancel-request]')).toHaveCount(pendingBefore, { timeout: 30000 });
  await expect.poll(() => balanceOf(page), { timeout: 30000 }).toBe(before);
  await shot(page, 'points-returned-pending-request-gone');

  expect(cancelCalls.length).toBeGreaterThanOrEqual(1);
  expect(cancelCalls.at(-1)?.status, 'server answer: ' + cancelCalls.at(-1)?.body).toBe(200);
  expect(dialogs.join(' '), 'no browser pop-up dialog is used for Cancel').not.toContain('Cancel your request');
  await ctx.close();
});

test('a teacher approves a prize and marks it Given (it used to fail as already handled)', async ({ browser }) => {
  test.skip(!teacherAccount, 'NOT VERIFIED: no fictional TEST-ALEF teacher account');
  test.setTimeout(240000);
  const hide = '#fttTeacherLessonOverlay,#fttActivityScreenShare{display:none!important}';
  await addPoints(browser);
  const sctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const spage = await sctx.newPage();
  spage.on('dialog', d => d.accept().catch(() => undefined));
  await signIn(spage);
  await spage.goto(SITE + '/student-rewards/student.html', { waitUntil: 'domcontentloaded' });
  await spage.addStyleTag({ content: hide });
  await spage.locator('#studentNav').getByText('Rewards').first().click({ timeout: 60000 });
  const pendingBefore = await spage.locator('.cancel-request[data-cancel-request]').count();
  await spage.locator('[data-redeem="pz-sticker"]').click();
  await expect(spage.locator('.cancel-request[data-cancel-request]')).toHaveCount(pendingBefore + 1, { timeout: 60000 });

  const tctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  const tpage = await tctx.newPage();
  tpage.on('dialog', d => d.accept().catch(() => undefined));
  await signInAdult(tpage, teacherAccount!, SITE);
  // Teacher pages ask 'Which class?' unless the link names one: name the class.
  await tpage.goto(SITE + '/student-rewards/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await tpage.addStyleTag({ content: hide });
  await tpage.getByText(/prize requests? waiting/i).first().click({ timeout: 60000 });
  const approve = tpage.locator('[data-approve-prize]').first();
  await expect(approve).toBeVisible({ timeout: 90000 });
  await shot(tpage, 'teacher-sees-pending-prize');
  const approveCount = await tpage.locator('[data-approve-prize]').count();
  const giveBefore = await tpage.locator('[data-give]').count();
  await approve.click();
  // Approved: the request leaves the Approve list and appears with a Give button.
  await expect(tpage.locator('[data-approve-prize]')).toHaveCount(approveCount - 1, { timeout: 30000 });
  await expect(tpage.locator('[data-give]')).toHaveCount(giveBefore + 1, { timeout: 30000 });
  await shot(tpage, 'teacher-approved-give-button-shows');
  await tpage.locator('[data-give]').first().click();
  await expect(tpage.locator('[data-give]')).toHaveCount(giveBefore, { timeout: 30000 });
  await shot(tpage, 'teacher-marked-given');
  await sctx.close(); await tctx.close();
});
