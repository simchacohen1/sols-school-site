import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A principal sees a clear "School usage report" button on Teacher Home, and the owner's "view as" shows the same home.
// Read-only: it writes nothing, so it needs no temporary class. Staging only, fictional accounts only.
//   FTT_PRINCIPAL_PREVIEW=<preview url> FTT_STAGING_CREDENTIALS_FILE=<fictional creds> -> run this spec
const SITE = String(process.env.FTT_PRINCIPAL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PRINCIPAL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PRINCIPAL_SHOTS || path.join('staging-results', 'principal-home-view-as');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const principal = credentials?.adultAccounts.find(a => a.role === 'principal');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher');
test.skip(!SITE || !owner || !principal || !teacher, 'NOT VERIFIED: set FTT_PRINCIPAL_PREVIEW and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

// A picture is taken only when the page has finished loading: the school numbers, or the usage report.
const schoolReady = async (p: Page) => { await expect(p.locator('#pdSentence')).not.toContainText('Loading', { timeout: 90000 }); await expect(p.locator('#pdGrid')).toBeVisible({ timeout: 90000 }); await expect(p.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 20000 }); };
const usageReady = async (p: Page) => { await expect(p.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 }); await expect(p.locator('#app')).toBeVisible(); await expect(p.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 20000 }); };
async function previewLink(page: Page, email: string, wantPrincipal: boolean) {
  return page.evaluate(async ({ email, wantPrincipal }) => {
    const w = window as any;
    const uid = w.firebase.auth().currentUser.uid;
    const list = await w.B3TeacherPreview.list(w.firebase.database(), 'b3-2026', { authorized: true, role: 'admin' }, uid);
    // The fictional staging principal has both an invitation and a teacher record; use the one that is marked principal.
    const same = list.filter((x: any) => String(x.email).toLowerCase() === email.toLowerCase());
    const t = same.find((x: any) => (x.accountType === 'principal') === wantPrincipal) || same[0];
    return t ? 'teacher-home.html?previewTeacher=' + encodeURIComponent(t.id) + '&previewType=' + t.type + '#' + t.accountType + '|' + Object.keys(t.supervisedTeachers || {}).length : '';
  }, { email, wantPrincipal });
}

test('principal home has the button; view-as shows the same; a teacher has none', async ({ browser }) => {
  const sizes = [{ width: 1280, height: 800 }, { width: 390, height: 800 }];
  const ctx = await browser.newContext({ viewport: sizes[0] });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    // 1. The principal's own home.
    await signInAdult(page, principal!, SITE);
    await page.goto(`${SITE}/teacher-home.html?pv=reports`, { waitUntil: 'domcontentloaded' });
    const btn = page.locator('#phUsage');
    await expect(btn).toBeVisible({ timeout: 60000 });
    await expect(btn).toContainText('School usage report');
    await expect(page.locator('#thHomeBox')).toBeHidden();   // Principal Home, not the class tiles
    await schoolReady(page);
    await page.screenshot({ path: path.join(SHOTS, '1-principal-own-home-has-button.png') });
    for (const s of sizes) {
      await page.setViewportSize(s);
      const b = await btn.boundingBox();
      expect(b && b.x >= 0 && b.x + b.width <= s.width, 'button inside the window at ' + s.width).toBeTruthy();
    }
    await page.setViewportSize(sizes[0]);
    // 2. The button opens the report for his school (no refusal).
    // The first-visit "Which class?" dialog can open over the page, so follow the link instead of clicking through it.
    await expect(btn).toHaveAttribute('href', 'school-usage-report/index.html');
    await page.goto(`${SITE}/school-usage-report/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/school-usage-report/);
    await expect(page.locator('#app')).toBeVisible({ timeout: 90000 });
    // The rules let only the owner read school names, so a principal's page may say "My school"; it never names another school.
    await expect(page.locator('#who')).toContainText('Your school:');
    await expect(page.locator('#who')).not.toContainText('Test School Two');
    await usageReady(page);
    await page.screenshot({ path: path.join(SHOTS, '2-principal-button-opens-report.png') });
    await ctx.close();

    // 3. The owner's "view as" the principal shows the same button.
    const octx = await browser.newContext({ viewport: sizes[0] });
    const op = await octx.newPage();
    op.on('pageerror', e => errors.push(String(e)));
    await signInAdult(op, owner!, SITE);
    await op.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
    await op.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 60000 });
    const pHref = await previewLink(op, principal!.email, true);
    expect(pHref, 'principal is in the view-as list').toContain('#principal');
    await op.goto(`${SITE}/${pHref.replace('#', '&pv=reports#')}`, { waitUntil: 'domcontentloaded' });
    await expect(op.locator('#teacherPreviewBanner')).toContainText('Viewing as', { timeout: 60000 });
    await expect(op.locator('#thHomeBox')).toBeHidden();   // Principal Home, not the class tiles
    await expect(op.locator('#phUsage')).toBeVisible();
    await schoolReady(op);
    await op.screenshot({ path: path.join(SHOTS, '3-owner-view-as-principal-has-button.png') });

    // 4. View-as an ordinary teacher still has no button.
    const tHref = await previewLink(op, teacher!.email, false);
    expect(tHref, 'teacher is in the view-as list').not.toBe('');
    await op.goto(`${SITE}/${tHref}`, { waitUntil: 'domcontentloaded' });
    await expect(op.locator('#teacherPreviewBanner')).toContainText('Viewing as', { timeout: 60000 });
    await expect(op.locator('#phUsage')).toHaveCount(0);
    await expect(op.locator('.th-sec').first()).toBeVisible({ timeout: 60000 });   // an ordinary teacher home with class tiles
    await op.screenshot({ path: path.join(SHOTS, '4-owner-view-as-teacher-no-button.png') });
    await octx.close();
  } finally {
    expect(errors, errors.join('\n')).toEqual([]);
  }
});
