import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Student Rewards + Prize Store, real pages, real writes, for the hardened-rules proof (PR #1133).
// Who writes what (this is what the database rules gate):
//   class teacher : everything goes through the studentRewardsTeacher server function (load, adjust, review); the page only reads/writes
//                   a little directly. Proven here: adjust points, approve a prize, mark it Given.
//   boy           : reads his own student/redemption/refund records, the rewards list and the class catalog directly; buys and cancels through
//                   the server (studentRewardsRedeem / Cancel); asks for a refund and takes it back with DIRECT writes to
//                   studentRewards/refundRequests/<him>/<key>. Proven here.
//   owner         : approves a refund and adjusts points with DIRECT database writes (balance, redemptions, refund request status,
//                   pointAdjustments, audit). Proven here.
// Runs in the workflow's own temporary class (FTT_RWD_CLASS = the TEST-CI-... class the workflow makes and deletes) with the fictional
// accounts only. Locally set FTT_RWD_CLASS=TEST-ALEF to debug against the shared fixture.
const SITE = String(process.env.FTT_RWD_PREVIEW || process.env.FTT_STAGING_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_RWD_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = process.env.FTT_RWD_CLASS || '';
const SHOTS = process.env.FTT_RWD_SHOTS || path.join('staging-results', 'hardened-rewards-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !boy || !teacher || !owner, 'NOT VERIFIED: needs FTT_RWD_PREVIEW (or FTT_STAGING_SITE), FTT_RWD_CLASS and the fictional staging credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const HIDE = '#fttTeacherLessonOverlay,#fttActivityScreenShare{display:none!important}';
const balanceOf = async (page: Page) => Number(await page.locator('.prize-points-pill b').first().innerText());

// prompt() answers: the amount for "Adjust ...", the reason for "Reason:", the refund reason; every confirm() is accepted.
function answerDialogs(page: Page, amount: string) {
  page.on('dialog', d => {
    const m = d.message();
    if (d.type() === 'prompt') d.accept(/Adjust/i.test(m) ? amount : 'Playwright proof').catch(() => undefined);
    else d.accept().catch(() => undefined);
  });
}

async function boySignIn(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  // He is in the fixture class AND the temporary class: pick the TEMPORARY class (the fixture class is closed by default, so its
  // Rewards page shows "Closed right now"; the temporary class opens everything and is where the teacher adds his points).
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
async function boyRewards(page: Page) {
  await page.goto(SITE + '/student-rewards/student.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  await page.locator('#studentNav').getByText('Rewards').first().click({ timeout: 60000 });
  await expect(page.locator('[data-redeem="pz-sticker"]')).toBeVisible({ timeout: 60000 });
}
async function openStudentAsAdult(page: Page, who: string) {
  await page.goto(`${SITE}/student-rewards/teacher.html?class=${CLASS}&tab=Students`, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: HIDE });
  await page.locator('.points-student-card', { hasText: boy!.name }).first().click({ timeout: 90000 });
  await expect(page.locator('#adjustPoints')).toBeVisible({ timeout: 30000 });
  await shot(page, who + '-1-student-open');
}
const detailBalance = async (page: Page) => Number((await page.locator('#adjustPoints b').innerText()).replace(/[^0-9-]/g, ''));
const prizeStoreTab = (page: Page) => page.goto(`${SITE}/student-rewards/teacher.html?class=${CLASS}&tab=Prize%20Store`, { waitUntil: 'domcontentloaded' }).then(() => page.addStyleTag({ content: HIDE }));

let bctx: BrowserContext, tctx: BrowserContext, octx: BrowserContext;
let boyPage: Page, teacherPage: Page, ownerPage: Page;
let cost = 0;

test.beforeAll(async ({ browser }) => {
  bctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  tctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  octx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  boyPage = await bctx.newPage(); teacherPage = await tctx.newPage(); ownerPage = await octx.newPage();
  answerDialogs(boyPage, '0'); answerDialogs(teacherPage, '60'); answerDialogs(ownerPage, '1');
});
test.afterAll(async () => { await bctx?.close(); await tctx?.close(); await octx?.close(); });

test('class teacher: opens Student Rewards for his class and adds points to a boy (server function)', async () => {
  await signInAdult(teacherPage, teacher!, SITE);
  await openStudentAsAdult(teacherPage, 'teacher');
  const before = await detailBalance(teacherPage);
  await teacherPage.locator('#adjustPoints').click();
  await expect.poll(() => detailBalance(teacherPage), { timeout: 60000 }).toBe(before + 60);
  await shot(teacherPage, 'teacher-2-added-60-points');
});

test('boy: signs in, sees the added points (direct read of his own record) and buys a prize (server function)', async () => {
  await boySignIn(boyPage);
  await boyRewards(boyPage);
  const before = await balanceOf(boyPage);
  expect(before, 'the teacher added 60').toBeGreaterThanOrEqual(60);
  await shot(boyPage, 'boy-1-sees-balance-and-prizes');
  const pendingBefore = await boyPage.locator('.cancel-request[data-cancel-request]').count();
  await boyPage.locator('[data-redeem="pz-sticker"]').click();
  await expect(boyPage.locator('.cancel-request[data-cancel-request]')).toHaveCount(pendingBefore + 1, { timeout: 60000 });
  const after = await balanceOf(boyPage);
  cost = before - after;
  expect(cost, 'the prize costs points').toBeGreaterThan(0);
  await shot(boyPage, 'boy-2-prize-bought-pending');
});

test('class teacher: sees the waiting prize, approves it and marks it Given (server function)', async () => {
  await prizeStoreTab(teacherPage);
  const approve = teacherPage.locator('[data-approve-prize]').first();
  await expect(approve).toBeVisible({ timeout: 90000 });
  await shot(teacherPage, 'teacher-3-waiting-prize');
  const approveCount = await teacherPage.locator('[data-approve-prize]').count();
  const giveBefore = await teacherPage.locator('[data-give]').count();
  await approve.click();
  await expect(teacherPage.locator('[data-approve-prize]')).toHaveCount(approveCount - 1, { timeout: 45000 });
  await expect(teacherPage.locator('[data-give]')).toHaveCount(giveBefore + 1, { timeout: 45000 });
  await shot(teacherPage, 'teacher-4-approved-give-button');
  await teacherPage.locator('[data-give]').first().click();
  await expect(teacherPage.locator('[data-give]')).toHaveCount(giveBefore, { timeout: 45000 });
  await shot(teacherPage, 'teacher-5-marked-given');
});

test('boy: sees the prize as Given, asks for a refund, takes it back, asks again (direct writes to his own refund request)', async () => {
  await boyRewards(boyPage);
  const ask = boyPage.locator('[data-refund-request]').first();
  await expect(ask).toBeVisible({ timeout: 60000 });
  // The staging test boy may still have a pending refund left by an earlier run, so count relative to now.
  const withdrawBefore = await boyPage.locator('[data-refund-withdraw]').count();
  await ask.click();
  await expect(boyPage.locator('[data-refund-withdraw]')).toHaveCount(withdrawBefore + 1, { timeout: 30000 });
  await expect(boyPage.getByText('Refund requested').first()).toBeVisible({ timeout: 30000 });
  await shot(boyPage, 'boy-3-refund-requested');
  await boyPage.locator('[data-refund-withdraw]').first().click();
  await expect(boyPage.locator('[data-refund-withdraw]')).toHaveCount(withdrawBefore, { timeout: 30000 });
  await expect(boyPage.locator('[data-refund-request]').first()).toBeVisible({ timeout: 30000 });
  await shot(boyPage, 'boy-4-refund-taken-back');
  await boyPage.locator('[data-refund-request]').first().click();
  await expect(boyPage.getByText('Refund requested').first()).toBeVisible({ timeout: 30000 });
});

test('owner: approves the refund (direct database writes) and the boy gets the points back', async () => {
  const before = await balanceOf(boyPage);
  await signInAdult(ownerPage, owner!, SITE);
  await prizeStoreTab(ownerPage);
  const approve = ownerPage.locator('[data-refund-approve]').first();
  await expect(approve).toBeVisible({ timeout: 90000 });
  await shot(ownerPage, 'owner-1-refund-request-waiting');
  const approveBefore = await ownerPage.locator('[data-refund-approve]').count();
  await approve.click();
  await expect(ownerPage.locator('[data-refund-approve]')).toHaveCount(approveBefore - 1, { timeout: 45000 });
  await shot(ownerPage, 'owner-2-refund-approved');
  await boyRewards(boyPage);
  await expect.poll(() => balanceOf(boyPage), { timeout: 60000 }).toBe(before + cost);
  await shot(boyPage, 'boy-5-points-back-after-refund');
});

test('owner: adjusts a boy\'s points directly (balance + pointAdjustments + audit), the boy sees it', async () => {
  await openStudentAsAdult(ownerPage, 'owner');
  const before = await detailBalance(ownerPage);
  await ownerPage.locator('#adjustPoints').click();
  await expect.poll(() => detailBalance(ownerPage), { timeout: 60000 }).toBe(before + 1);
  await shot(ownerPage, 'owner-3-adjusted-plus-1');
  await boyRewards(boyPage);
  await expect.poll(() => balanceOf(boyPage), { timeout: 60000 }).toBe(before + 1);
});
