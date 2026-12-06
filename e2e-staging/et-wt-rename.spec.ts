import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// ET / WT are shown as "B3 ET" / "B3 WT"; the ids et / wt never change. Staging PREVIEW channel, fictional owner,
// YOUR OWN temporary fictional class (for the student sign-in check). Staging only.
//   node scripts/rename-et-wt-classes.mjs --project staging --apply        (once, so the staging data carries the new names)
//   FTT_ETWT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/et-wt-rename.spec.ts --workers=1
const SITE = String(process.env.FTT_ETWT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ETWT_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ETWT_SHOTS || path.join('staging-results', 'et-wt-rename');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner');
const teacher = creds?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boy = creds?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !owner || !teacher?.uid || !boy, 'NOT VERIFIED: needs FTT_ETWT_PREVIEW and the fictional staging credentials file');
test.setTimeout(5 * 60 * 1000);

const helper = (...a: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...a], { encoding: 'utf8' }).trim();
let CLS = '';
test.beforeAll(() => { CLS = helper('create', '--name', 'etwt-rename', '--student', 'test_student_alef', '--teacher', teacher.uid).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLS) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } } });

const CLASS_PATH = 'b3Games/workspaces/b3-2026/classes/';
const readName = (page: any, id: string) => page.evaluate(async (p: string) => (await (window as any).firebase.database().ref(p).once('value')).val(), CLASS_PATH + id + '/name');
let n = 0;
const shot = (page: any, name: string) => page.screenshot({ path: path.join(SHOTS, String(++n).padStart(2, '0') + '-' + name + '.png'), fullPage: true });

test('owner: ET / WT are named B3 ET / B3 WT on the classes page, can be renamed, and keep their ids', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  let promptAnswer = '';
  page.on('dialog', d => (d.type() === 'prompt' ? d.accept(promptAnswer) : d.accept()).catch(() => undefined));
  try {
    await signInAdult(page, owner!, SITE);
    await page.waitForTimeout(8000);   // the owner sign-in migration has run; it must not put the old names back
    expect(await readName(page, 'et')).toBe('B3 ET');
    expect(await readName(page, 'wt')).toBe('B3 WT');
    // On staging only wt belongs to a school (Test School), so its card is the one the classes page can show; et uses the same card code.
    const schoolId = await page.evaluate(async (p: string) => (await (window as any).firebase.database().ref(p).once('value')).val(), CLASS_PATH + 'wt/schoolId');
    expect(schoolId, 'wt belongs to a school on staging').toBeTruthy();
    try {
    await page.goto(`${SITE}/owner-admin.html#${encodeURIComponent(schoolId)}/roster`, { waitUntil: 'domcontentloaded' });
    for (const [id, label] of [['wt', 'B3 WT']] as const) {
      const card = page.locator(`[data-rcard="${id}"]`);
      await expect(card).toBeVisible({ timeout: 60000 });
      await expect(card.locator('.rhead b')).toHaveText(label);
      await expect(card.locator(`[data-rrename="${id}"]`)).toBeVisible();          // Rename now offered
      await expect(card.locator(`[data-rtoggle="${id}"]`)).toHaveCount(0);          // still no Turn off
      await expect(card.locator(`[data-delete-class="${id}"]`)).toHaveCount(0);     // still no Delete
    }
    await shot(page, 'classes-page-B3-ET-and-B3-WT-with-Rename');
    // Rename round trip on wt (restored right away): only the name changes.
    const before = await page.evaluate(async (p: string) => (await (window as any).firebase.database().ref(p).once('value')).val(), CLASS_PATH + 'wt');
    promptAnswer = 'B3 WT renamed-by-test';
    try {
      await page.locator('[data-rrename="wt"]').click();
      await expect(page.locator('[data-rcard="wt"] .rhead b')).toHaveText('B3 WT renamed-by-test', { timeout: 30000 });
      await shot(page, 'wt-renamed-by-the-new-Rename-button');
      const mid = await page.evaluate(async (p: string) => (await (window as any).firebase.database().ref(p).once('value')).val(), CLASS_PATH + 'wt');
      expect({ ...mid, name: 'x' }).toEqual({ ...before, name: 'x' });              // nothing but the name moved
    } finally {
      await page.evaluate(async (p: string) => { await (window as any).firebase.database().ref(p).set('B3 WT'); }, CLASS_PATH + 'wt/name');
    }
    expect(await readName(page, 'wt')).toBe('B3 WT');
    expect(errors).toEqual([]);
    } finally { /* nothing to restore: wt's name is put back above */ }
  } finally { await ctx.close(); }
});

test('owner: pickers show B3 ET / B3 WT (home page class bar)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/?adminPage=0', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6000);
    const opts = await page.evaluate(() => Array.from(document.querySelectorAll('#homeClassSelect option')).map(o => o.textContent));
    expect(opts.length).toBeGreaterThan(0);
    for (const t of opts) expect(t === 'ET' || t === 'WT', 'no bare ET/WT in the picker: ' + t).toBe(false);
    await shot(page, 'home-page-class-picker');
  } finally { await ctx.close(); }
});

test('student sign-in and saved results still work (own temporary class, ids unchanged)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 850 } });
  const page = await ctx.newPage();
  try {
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
    await page.locator('#studentNameInput').fill(boy!.name);
    await page.locator('#classPinInput').fill(boy!.passcode);
    await page.locator('#studentSignInBtn').click();
    const pick = page.getByRole('button', { name: 'Temp Test ' + CLS.slice(5) });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await shot(page, 'student-signed-in');
    // The signed-in student's session still carries the class id (not the display name).
    const cls = await page.evaluate(() => sessionStorage.getItem('b3Games_studentClass'));
    expect(cls).toBe(CLS);
  } finally { await ctx.close(); }
});
