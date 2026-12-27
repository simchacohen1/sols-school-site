import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// New Chazara, what happens to existing classes when "the teacher chooses what the class learned" goes live (owner review,
// 27 Dec 2026). Copies the live setup read on 27 Dec 2026: four live classes have "Choose perakim" = בראשית י״ח–כ״ג with
// whole perakim (no pesukim chosen, so every pasuk: 167); twenty have Chazara open and nothing chosen.
// One fictional boy (Test Student A2) with a list he built himself under the old design (בראשית א׳ 1–3, reviewed, and
// י״ט 1–2, his place at י״ט א׳):
//   1. nothing chosen: he keeps reviewing his own saved list, with a plain note; nothing is written just by opening;
//   2. the teacher's choice is whole perakim י״ח–כ״ג: his list becomes those 167 pesukim, his place stays at י״ט א׳, and his
//      old pesukim and their review counts stay saved (only hidden while the choice is set);
//   3. the choice is cleared: his own list is back, unchanged;
//   4. a boy with no list and nothing chosen: "Nothing to review yet", and he cannot start.
// Staging preview, fictional accounts, the run's OWN temporary class. Run with the default students=2.
//   FTT_CHAZARA_MIGRATION_PREVIEW = the preview address, FTT_CHAZARA_MIGRATION_CLASS = the temporary class (TEST-...).
const SITE = String(process.env.FTT_CHAZARA_MIGRATION_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_MIGRATION_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_MIGRATION_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_MIGRATION_SHOTS || path.join('staging-results', 'chazara-migration-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A2');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const CHOICE = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c + '/access/chazaraPerakim';
const GRANT = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/chazara';
const PAGE = '/chazara-cycle/index.html';
// The live choice of b3_wt_afternoon / b3_et_afternoon / et / wt on 27 Dec 2026 (whole perakim, nothing narrowed).
const LIVE_CHOICE = { sefer: 'Bereishis', perakim: { p18: true, p19: true, p20: true, p21: true, p22: true, p23: true } };

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  return ctx.newPage();
}
async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const cycleOp = (page: Page, op: 'read' | 'clear' | 'seed') => page.evaluate(async op => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  const ref = fb.database().ref('posukPractice/chazara/students/' + sid + '/cycle');
  if (op === 'read') return (await ref.once('value')).val();
  if (op === 'clear') return ref.remove();
  // His list from the old design: he added these himself; perek א׳ reviewed twice each; his place at י״ט א׳.
  const t = Date.now() - 3 * 86400000, items: Record<string, unknown> = {};
  for (const p of [1, 2, 3]) items['Bereishis_1_' + p] = { sefer: 'Bereishis', perek: 1, pasuk: p, addedAt: t, reviews: 2, lastReviewedAt: t };
  for (const p of [1, 2]) items['Bereishis_19_' + p] = { sefer: 'Bereishis', perek: 19, pasuk: p, addedAt: t };
  return ref.set({ items, next: 'Bereishis_19_1', round: 1, started: true, updatedAt: t });
}, op);
const ownerSet = (p: string, v: unknown) => owner.evaluate(({ p, v }) => (window as any).firebase.database().ref(p).set(v), { p, v });
async function openPage(page: Page) {
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
}

let owner: Page, boyPage: Page, before: any;
test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !ownerAccount || !teacherAccount, 'NOT VERIFIED: set FTT_CHAZARA_MIGRATION_PREVIEW, FTT_CHAZARA_MIGRATION_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await ownerSet(GRANT(CLASS), true);
  await ownerSet(CHOICE(CLASS), null);
  boyPage = await newPage(browser);
  await signInStudent(boyPage, boy!);
  await openPage(boyPage);
  await cycleOp(boyPage, 'seed');
  before = await cycleOp(boyPage, 'read');
});
test.afterAll(async () => {
  if (boyPage) await cycleOp(boyPage, 'clear').catch(() => undefined);
  if (owner) await ownerSet(CHOICE(CLASS), null).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('1. nothing chosen: he keeps reviewing the list he built himself, with a plain note', async () => {
  await openPage(boyPage);
  await expect(boyPage.locator('#startPlace')).toHaveText('My cycle · 3 of 5', { timeout: 30000 });
  await expect(boyPage.locator('#startAtRef')).toHaveText('פרק י״ט פסוק א׳');
  await expect(boyPage.locator('#ownListNote')).toBeVisible();
  await expect(boyPage.locator('#startBtn')).toBeVisible();
  await shot(boyPage, 'nothing-chosen-his-own-list-1366x768');
  expect(await cycleOp(boyPage, 'read'), 'nothing written just by opening').toEqual(before);
});

test('2. the live choice (whole perakim י״ח–כ״ג): his list is those 167 pesukim, his place stays, his old pesukim stay saved', async ({ browser }) => {
  await ownerSet(CHOICE(CLASS), { ...LIVE_CHOICE, updatedAt: Date.now() });
  await expect(boyPage.locator('#startPlace')).toHaveText('My cycle · 33 of 167', { timeout: 30000 });   // live, no reload: י״ח has 33
  await expect(boyPage.locator('#startAtRef')).toHaveText('פרק י״ט פסוק א׳');
  await expect(boyPage.locator('#ownListNote')).toBeHidden();
  await shot(boyPage, 'live-choice-167-pesukim-place-kept-1366x768');
  await boyPage.locator('#myPesukimBtn').click();
  await expect(boyPage.locator('#perekChips .perek-tab')).toHaveCount(6);
  await expect(boyPage.locator('#cycleCount')).toHaveText('📘 167 pesukim to review');
  await expect(boyPage.locator('#teacherChoice')).toContainText('בראשית י״ח, י״ט, כ׳, כ״א, כ״ב, כ״ג');
  await boyPage.locator('#perekChips .perek-tab', { hasText: 'י״ט' }).click();
  await expect(boyPage.locator('#pesukimList .prow')).toHaveCount(38, { timeout: 45000 });
  await expect(boyPage.locator('#pesukimList .prow.here .pnum b')).toHaveText('א׳');
  await shot(boyPage, 'live-choice-my-pesukim-perek-19-1366x768');
  await boyPage.locator('#pesukimDone').click();
  const after = await cycleOp(boyPage, 'read');
  expect(after, 'his record is not rewritten just because the teacher chose').toEqual(before);
  // Teacher report for that class.
  const teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(SITE + '/chazara-cycle/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  const sel = teacher.getByLabel('Choose a class');
  await sel.or(teacher.locator('#classTabs button')).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) { await sel.selectOption(CLASS, { timeout: 15000 }); await teacher.getByRole('button', { name: 'Open this class' }).click(); }
  await expect(teacher.locator('#choiceLabel')).toHaveText('בראשית י״ח, י״ט, כ׳, כ״א, כ״ב, כ״ג', { timeout: 45000 });
  await expect(teacher.locator('#rows tr.boy', { hasText: boy!.name }).locator('td').nth(1)).toHaveText('167', { timeout: 45000 });
  await shot(teacher, 'live-choice-teacher-report-1366x768');
});

test('3. the choice is cleared: his own list is back, unchanged', async () => {
  await ownerSet(CHOICE(CLASS), null);
  await expect(boyPage.locator('#startPlace')).toHaveText('My cycle · 3 of 5', { timeout: 30000 });
  await expect(boyPage.locator('#startAtRef')).toHaveText('פרק י״ט פסוק א׳');
  expect(await cycleOp(boyPage, 'read')).toEqual(before);
});

test('4. a boy with no list and nothing chosen: "Nothing to review yet", he cannot start', async () => {
  await cycleOp(boyPage, 'clear');
  await openPage(boyPage);
  await expect(boyPage.locator('#startPlace')).toHaveText('My cycle is empty', { timeout: 30000 });
  await expect(boyPage.locator('#emptyStart')).toContainText('Your teacher will choose the pesukim you learned in class.');
  await expect(boyPage.locator('#startBtn')).toBeHidden();
  await shot(boyPage, 'nothing-chosen-no-list-cannot-start-1366x768');
});
