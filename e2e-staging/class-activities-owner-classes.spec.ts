import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openUpload, menuAction } from './class-activities-ui';
import { branchBuild } from './branch-build';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// The site owner gives one activity to classes of his choice (issue #1633), together with Teacher approval (issue #1630), with the real
// sign-ins, database and rules. Fictional people only. Two temporary classes of this run: boy A2 uses the first, boy A1 the second.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-activities-owner-classes.spec.ts" -f students=2
// Needs the staging classActivities function from this branch (it has both features). It never picks a class that is not this run's own.
const SITE = String(process.env.FTT_ACTOWNER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTOWNER_PREVIEW must be a fun-torah-tools-staging address.');
const ONE = String(process.env.FTT_ACTOWNER_CLASS || ''), TWO = String(process.env.FTT_ACTOWNER_CLASS2 || '');
for (const c of [ONE, TWO]) if (c && (!/^TEST-[A-Z0-9-]+$/.test(c) || ['TEST-ALEF', 'TEST-BEIS'].includes(c))) throw new Error('Use your own temporary classes (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_ACTOWNER_SHOTS || path.join('staging-results', 'class-activities-owner-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), adults = credentials?.adultAccounts || [];
const [a1, a2] = ['Test Student A1', 'Test Student A2'].map(n => credentials?.studentAccounts.find(s => s.name === n));
const ownerAccount = adults.find(a => a.role === 'owner'), adult = (cls: string) => adults.find(a => a.role === 'teacher' && a.classId === cls);
const contexts: BrowserContext[] = [], TITLE = 'Owner sharing sample ' + ONE.slice(5), label = (c: string) => 'Temp Test ' + c.slice(5);
let n = 0, id = '', owner: Page, teacher: Page, stranger: Page, inOne: Page, inTwo: Page;
const shot = async (page: Page, name: string) => { n += 1; await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
async function newPage(browser: Browser) { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); const p = await c.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; }
async function signIn(page: Page, s: { name: string; passcode: string }, name: string) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(s.name, { timeout: 30000 }); await page.locator('#classPinInput').fill(s.passcode); await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const auth = (window as any).firebase.auth(); await auth.authStateReady?.();
  for (let i = 0; !auth.currentUser && i < 100; i++) await new Promise(r => setTimeout(r, 100));
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
const inside = (p: Page) => p.frameLocator('iframe[sandbox]');
const open = async (p: Page, counts: string) => { await p.goto(`${SITE}/class-activities/view.html?id=${id}`, { waitUntil: 'domcontentloaded' }); await expect(inside(p).locator('#counts')).toHaveText(counts, { timeout: 60000 }); };
const send = async (p: Page, text: string) => { await inside(p).locator('#text').fill(text); await inside(p).locator('#send').click(); await expect(inside(p).locator('li', { hasText: text })).toBeVisible({ timeout: 30000 }); };
const page1 = async (p: Page) => { await p.goto(`${SITE}/class-activities/teacher.html`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#app')).toBeVisible({ timeout: 60000 }); };
const list = async (p: Page, cls: string) => { await p.goto(`${SITE}/class-activities/approvals.html?class=${cls}`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#app')).toBeVisible({ timeout: 60000 }); await expect(p.locator('#cls')).toHaveValue(cls); };
const saved = async () => (await call(owner, { action: 'mine' })).data.activities.find((a: any) => a.id === id).classIds.sort();
const box = (cls: string) => owner.locator(`#dlg [data-class="${cls}"] input`);
const testClasses = async () => { await expect(owner.locator('#dlg .sharesum')).toBeVisible({ timeout: 60000 }); const pick = owner.locator('#dlg select[aria-label=School]'); if (await pick.count()) await pick.selectOption({ label: 'Test classes' }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!SITE || !ONE || !TWO || !a1 || !a2 || !ownerAccount || !adult('TEST-ALEF') || !adult('TEST-BEIS'), 'NOT VERIFIED: run on GitHub, which makes the two temporary classes');

test.beforeAll(async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE); // also without a free preview place
  [owner, teacher, stranger, inOne, inTwo] = await Promise.all([1, 2, 3, 4, 5].map(() => newPage(browser)));
  await signInAdult(owner, ownerAccount!, SITE); await signInAdult(teacher, adult('TEST-ALEF')!, SITE); await signInAdult(stranger, adult('TEST-BEIS')!, SITE);
  await Promise.all([signIn(inOne, a2!, label(ONE)), signIn(inTwo, a1!, label(TWO))]);
});
test.afterAll(async () => { try { if (id) await call(owner, { action: 'delete', id }); } finally { for (const c of contexts) await c.close(); } });

test('1. the owner uploads one activity for two chosen classes, named before anything is sent', async () => {
  await page1(owner); await openUpload(owner);
  await owner.locator('#title').fill(TITLE); await owner.locator('#file').setInputFiles(path.join(__dirname, 'fixtures', 'class-activity-approval.html'));
  for (const own of await owner.locator('#classes input:checked').all()) await own.uncheck();
  await owner.getByRole('button', { name: 'Other grades and classes' }).click(); await testClasses();
  expect(await owner.locator('#dlg .sharerow input:checked').count(), 'nothing is chosen by itself').toBe(0); await shot(owner, 'owner-picker');
  await box(ONE).check(); await box(TWO).check(); await expect(owner.locator('#dlg .sharesum')).toContainText('2 classes chosen'); await shot(owner, 'owner-two-chosen');
  await owner.getByRole('button', { name: 'Use these classes' }).click();
  expect((await owner.locator('#classes input:checked').evaluateAll(l => l.map(i => (i as HTMLInputElement).value))).sort()).toEqual([ONE, TWO].sort());
  await owner.locator('#upload').click(); await expect(owner.locator('#dlg')).toContainText('Upload for 2 classes?'); await expect(owner.locator('#dlg')).toContainText(label(TWO)); await shot(owner, 'owner-confirm');
  await owner.locator('#dlg').getByRole('button', { name: 'Upload' }).click(); await expect(owner.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  const mine = (await call(owner, { action: 'mine' })).data.activities.filter((a: any) => a.name === TITLE);
  expect(mine).toHaveLength(1); id = mine[0].id; expect(await saved()).toEqual([ONE, TWO].sort());
});
test('2. the same activity in both classes: each class has its own approvals', async () => {
  await open(inOne, '0 approved, 0 waiting, 0 sent back'); await open(inTwo, '0 approved, 0 waiting, 0 sent back');
  await send(inOne, 'Act of the first class'); await send(inTwo, 'Act of the second class');
  await list(teacher, TWO); await expect(teacher.locator('.item')).toHaveCount(1); await expect(teacher.locator('#list')).not.toContainText('first class'); await shot(teacher, 'teacher-second-class');
  await teacher.getByRole('button', { name: '✓ Approve' }).click(); await expect(teacher.locator('[data-tab=approved]')).toHaveText('Approved (1)', { timeout: 30000 });
  await open(inTwo, '1 approved, 0 waiting, 0 sent back'); await open(inOne, '0 approved, 1 waiting, 0 sent back');
});
test('3. teachers and boys do not get the wider choice, and the list has class names only', async () => {
  for (const p of [teacher, stranger, inOne]) {
    expect((await call(p, { action: 'distribution' })).status).toBe(403);
    expect((await call(p, { action: 'assign', id, add: ['TEST-BEIS'] })).status, 'a teacher is told it is not his, a boy that he may not').toBe(p === inOne ? 403 : 404);
  }
  const mine = (await call(teacher, { action: 'mine' })).data; expect('owner' in mine).toBe(false); expect('otherClasses' in mine).toBe(false);
  await page1(teacher); await openUpload(teacher); await expect(teacher.getByRole('button', { name: 'Other grades and classes' })).toHaveCount(0);
  const d = await call(owner, { action: 'distribution' }); expect(d.status).toBe(200);
  for (const c of d.data.classes) expect(Object.keys(c).sort()).toEqual(['grade', 'id', 'name', 'on', 'schoolId', 'test']);
  expect(JSON.stringify(d.data)).not.toMatch(/Test Student|pin|passcode|email/i); expect(await saved()).toEqual([ONE, TWO].sort());
});
test('4. the owner takes one class away and gives it back: the other is untouched and nothing approved is lost', async () => {
  const change = async (cls: string, on: boolean, words: string) => {
    await page1(owner); await menuAction(owner, owner.locator('#list .row', { hasText: TITLE }), 'Which classes'); await testClasses();
    if (on) await box(cls).check(); else await box(cls).uncheck();
    await owner.getByRole('button', { name: 'Next' }).click(); await expect(owner.locator('#dlg')).toContainText(words); await expect(owner.locator('#dlg')).toContainText('1 other class stays as before');
    if (!on) { await shot(owner, 'owner-take-away'); expect(await overlapsAtEverySize(owner)).toEqual([]); await owner.setViewportSize({ width: 1366, height: 768 }); }
    await owner.locator('#dlg').getByRole('button', { name: 'Save' }).click(); await expect(owner.locator('#status')).toHaveText('Classes saved.', { timeout: 30000 });
  };
  await change(TWO, false, 'It will be taken away from'); expect(await saved()).toEqual([ONE]);
  expect((await call(inTwo, { action: 'approvalState', id })).status).toBe(404); await open(inOne, '0 approved, 1 waiting, 0 sent back');
  await list(teacher, TWO); await teacher.locator('[data-tab=approved]').click(); await expect(teacher.locator('.item')).toContainText('Record only'); await shot(teacher, 'teacher-record-only');
  await change(TWO, true, 'Boys in these classes will get it'); expect(await saved()).toEqual([ONE, TWO].sort());
  await open(inTwo, '1 approved, 0 waiting, 0 sent back'); await shot(inTwo, 'boy-still-approved');
});
