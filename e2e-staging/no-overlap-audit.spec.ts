import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { pages } from '../e2e/helpers/synthetic-site';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Site-wide rule "nothing may overlap" on the REAL staging site: every page, as a signed-in teacher and as a student,
// at a laptop, a small laptop and a Chromebook window size. Fails with the list of overlapping things per page and
// saves a screenshot of every page that has any (these are the before/after pictures).
//   FTT_AUDIT_SITE=https://fun-torah-tools-staging--<channel>.web.app   (or the main staging address, for "before")
//   FTT_AUDIT_ONLY=<comma list of pages to re-check>  (default: every page)
//   FTT_AUDIT_SHOTS=<folder for the screenshots and report.json>
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
// Uses its OWN temporary fictional class (scripts/staging-test-class.mjs), never the shared TEST-ALEF / TEST-BEIS.
const SITE = String(process.env.FTT_AUDIT_SITE || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_AUDIT_SITE must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_AUDIT_SHOTS || path.join('staging-results', 'overlap-audit');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !studentAccount, 'Needs FTT_AUDIT_SITE and the fictional staging credentials file.');
test.describe.configure({ mode: 'default' });
test.setTimeout(45 * 60_000);

const LINK: Record<string, string> = { 'class-pointer-prototype/classroom.html': '?dashboard=teacher&class=' };
let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const contexts: BrowserContext[] = [];
const report: Record<string, Record<string, string[]>> = { teacher: {}, student: {} };

test.beforeAll(() => {
  CLASS = helper('create', '--name', 'overlap-audit', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!;
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  fs.writeFileSync(path.join(SHOTS, 'report.json'), JSON.stringify(report, null, 1));
  if (CLASS) { try { helper('delete', CLASS); } catch (e) { console.error('Could not delete the temporary class ' + CLASS); } }
});

async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.dismiss().catch(() => undefined));
  return page;
}

async function signInTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: teacherAccount!.email, password: teacherAccount!.password });
}

async function signInStudent(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

async function sweep(page: Page, role: 'teacher' | 'student') {
  const only = (process.env.FTT_AUDIT_ONLY || '').split(',').filter(Boolean);
  for (const rel of pages()) {
    if (only.length && !only.includes(rel)) continue;
    const url = SITE + '/' + rel + (rel in LINK ? LINK[rel] + CLASS : '');
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForLoadState('load', { timeout: 15000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
      const problems = await overlapsAtEverySize(page);
      if (problems.length) {
        report[role][rel] = problems;
        await page.screenshot({ path: path.join(SHOTS, `${role}-${rel.replace(/[\\/]/g, '__')}.png`) });
      }
    } catch (e) {
      report[role][rel] = ['could not check: ' + String(e).slice(0, 160)];
    }
  }
}

for (const role of ['teacher', 'student'] as const) {
  test(`${role}: no overlaps on any page of the staging site`, async ({ browser }) => {
    const page = await newPage(browser);
    if (role === 'teacher') await signInTeacher(page); else await signInStudent(page);
    await sweep(page, role);
    const lines = Object.entries(report[role]).map(([rel, p]) => `${rel}\n    ${p.slice(0, 8).join('\n    ')}`);
    expect(lines, `Things overlap on these pages as ${role}:\n${lines.join('\n')}`).toEqual([]);
  });
}
