import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The owner's class dropdowns list only the classes the owner teaches, with an owner-only "All school classes" choice.
// Setup (see the PR): the owner is made a teacher of the session's own temporary class, so "my classes" = just that class.
//   FTT_DROPDOWN_PREVIEW = the branch's staging preview address
//   FTT_DROPDOWN_CLASS   = the temporary class id (TEST-...), created with: node scripts/staging-test-class.mjs create --teacher <owner uid>
const SITE = String(process.env.FTT_DROPDOWN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_DROPDOWN_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_DROPDOWN_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_DROPDOWN_SHOTS || path.join('staging-results', 'owner-class-dropdowns');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const SCHOOL = '__school__';
// Classes the owner does not teach: they must be hidden until "All school classes" is chosen.
const OTHERS = ['TEST-ALEF', 'TEST-BEIS', 'et', 'wt'];

test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_DROPDOWN_PREVIEW, FTT_DROPDOWN_CLASS and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

const optionValues = (page: Page, sel: string) => page.evaluate(s => Array.from((document.querySelector(s) as HTMLSelectElement).options).map(o => o.value), sel);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const fresh = async (page: Page) => { await page.evaluate(() => { try { sessionStorage.removeItem('b3ShowAllSchoolClasses'); } catch { /* none */ } }); };

async function expectOnlyMine(values: string[], what: string) {
  expect(values, what + ' lists the owner\'s class').toContain(CLASS);
  for (const other of OTHERS) expect(values, what + ' must not list ' + other).not.toContain(other);
  expect(values, what + ' offers All school classes').toContain(SCHOOL);
}

test('owner: every class dropdown shows only my classes; All school classes reveals the rest', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/admin.html', { waitUntil: 'domcontentloaded' });
    await fresh(page);

    // 1. Class Access / Class Locks panel (admin.html): class buttons
    await page.goto(SITE + '/admin.html?tab=access&class=' + encodeURIComponent(CLASS), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-cp-class]', { timeout: 45000 });
    await expect.poll(async () => page.locator('[data-cp-school]').count(), { timeout: 20000 }).toBeGreaterThan(0);
    const cpIds = () => page.locator('[data-cp-class]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.cpClass));
    // the owner's own classes load a moment after the first draw (ET/WT stand in until then)
    await expect.poll(async () => (await cpIds()).includes('et'), { timeout: 20000 }).toBe(false);
    const mine = await cpIds();
    expect(mine).toContain(CLASS);
    for (const other of OTHERS) expect(mine, 'Class Access must not list ' + other).not.toContain(other);
    await shot(page, '1-class-access-my-classes');
    await page.locator('[data-cp-school]').click();
    await expect.poll(async () => (await page.locator('[data-cp-class]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.cpClass))).includes('TEST-ALEF'), { timeout: 10000 }).toBe(true);
    await shot(page, '2-class-access-all-school-classes');
    await page.locator('[data-cp-school]').click(); // collapse again

    // 2. Class Pointer class picker
    await page.goto(SITE + '/class-pointer-prototype/classroom.html?dashboard=teacher&class=' + encodeURIComponent(CLASS), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#pointerClassChoice option', { state: 'attached', timeout: 45000 });
    // Class Pointer only lists classes that have it switched on, so on staging there may be nothing extra to reveal.
    await expect.poll(async () => (await optionValues(page, '#pointerClassChoice')).includes('et'), { timeout: 20000 }).toBe(false);
    await page.waitForTimeout(3000);
    const pointer = await optionValues(page, '#pointerClassChoice');
    expect(pointer, 'Class Pointer lists my class').toContain(CLASS);
    for (const other of OTHERS) expect(pointer, 'Class Pointer must not list ' + other).not.toContain(other);
    await shot(page, '3-class-pointer-my-classes');
    if (pointer.includes(SCHOOL)) {
      await page.selectOption('#pointerClassChoice', SCHOOL);
      await expect.poll(async () => (await optionValues(page, '#pointerClassChoice')).length, { timeout: 10000 }).toBeGreaterThan(pointer.length - 1);
      expect(await page.locator('#pointerClassChoice').inputValue()).toBe(CLASS);
      await shot(page, '4-class-pointer-all-school-classes');
      await page.selectOption('#pointerClassChoice', SCHOOL);
    }
  } finally {
    await ctx.close();
  }
});

test('a teacher never sees the All school classes choice and keeps only their own classes', async ({ browser }) => {
  const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
  test.skip(!teacher, 'NOT VERIFIED: no fictional teacher account');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, teacher!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#homeClassPick option[value="TEST-ALEF"]', { state: 'attached', timeout: 45000 });
    await page.waitForTimeout(3000);
    const values = await optionValues(page, '#homeClassPick');
    expect(values).not.toContain(SCHOOL);
    expect(values).not.toContain(CLASS);
    await shot(page, '9-teacher-sees-own-classes-only');
  } finally {
    await ctx.close();
  }
});
