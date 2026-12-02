import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials } from './staging-common';
import { findOverlaps } from '../e2e/helpers/overlap-detector';

// While a teacher shares, the dark "Your teacher's lesson" bar (Watch only / Back to Activity / Make it small) must never
// sit on top of page content (the boy's name card and My files) at any window size.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
//   FTT_OVERLAY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_OVERLAY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OVERLAY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_OVERLAY_SHOTS || path.join('staging-results', 'lesson-bar-overlap-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount || !boy, 'NOT VERIFIED: set FTT_OVERLAY_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);
// Own temporary fictional class (never TEST-ALEF / TEST-BEIS): created before, deleted after, also on failure.
let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'lesson-bar', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function newPage(browser: Browser, contexts: BrowserContext[], viewport = { width: 1200, height: 850 }) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signIn(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

type R = { l: number; t: number; r: number; b: number };
// Where the dark bar is, and which visible page pieces (outside the lesson panel) it touches.
const barReport = (page: Page) => page.evaluate(() => {
  const ov = document.getElementById('fttTeacherLessonOverlay') as HTMLElement | null;
  const rect = (e: Element | null): R | null => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const bar = ov ? (ov.firstElementChild as HTMLElement) : null;
  const barR = rect(bar);
  const hit = (a: R, b: R) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const pieces = ['#studentNameLabel', '#studentSavedFilesLink', '#switchStudentBtn', '#studentBar'];
  const touched = barR ? pieces.filter(sel => { const e = document.querySelector(sel); if (!e) return false; const s = getComputedStyle(e); const r = rect(e)!; return s.display !== 'none' && r.r > r.l && hit(barR, r); }) : [];
  const ovs = ov ? getComputedStyle(ov) : null;
  return { overlay: rect(ov), overlayPosition: ovs?.position, overlayBg: ovs?.backgroundColor, bar: barR, touched, vw: innerWidth, vh: innerHeight, scrollY };
});

for (const size of [{ width: 1366, height: 768 }, { width: 1024, height: 640 }, { width: 800, height: 600 }]) {
  test(`the lesson bar never sits on the boy's name card or My files at ${size.width}x${size.height}`, async ({ browser }) => {
    const contexts: BrowserContext[] = [];
    try {
      const teacher = await newPage(browser, contexts, { width: 1400, height: 900 });
      await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
      await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
      await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
      await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
      await expect(teacher.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
      await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

      const s = await newPage(browser, contexts, size);
      await signIn(s);
      await s.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });
      await shot(s, `${size.width}-boy-home-before-share`);
      await teacher.locator('[data-source="openWhiteboard"]').click();
      await teacher.getByRole('button', { name: 'Show to students' }).click();
      await expect(s.locator('#fttTeacherLessonOverlay')).toBeVisible({ timeout: 60000 });
      await s.waitForTimeout(1500);
      const report = await barReport(s);
      console.log(`DIAG ${size.width}x${size.height} ` + JSON.stringify(report));
      await shot(s, `${size.width}-boy-home-while-teacher-shares`);
      expect(report.touched, 'The dark lesson bar sits on top of page content: ' + JSON.stringify(report)).toEqual([]);
      // Made small, the bar must still leave the name card and My files alone.
      await s.locator('#fttShrinkTeacherShare').click();
      await s.waitForTimeout(500);
      const small = await barReport(s);
      await shot(s, `${size.width}-boy-home-lesson-small`);
      expect(small.touched, 'The small lesson window sits on page content: ' + JSON.stringify(small)).toEqual([]);
      // The site-wide overlap detector (same one as e2e/no-overlap-every-page.spec.ts) sees nothing on top of anything.
      const found = await findOverlaps(s);
      expect(found, 'Things overlap while the lesson is small: ' + JSON.stringify(found)).toEqual([]);
      // The row is in the page's flow: the page starts below it.
      const rowBottom = small.bar ? small.overlay!.b : 0;
      const cardTop = await s.evaluate(() => document.querySelector('#studentBar')!.getBoundingClientRect().top);
      expect(cardTop, 'The name card starts below the lesson row').toBeGreaterThanOrEqual(rowBottom - 1);
    } finally {
      for (const c of contexts) await c.close().catch(() => undefined);
    }
  });
}
