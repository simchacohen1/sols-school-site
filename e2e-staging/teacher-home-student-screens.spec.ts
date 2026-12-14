import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Teacher Home "Student Screens" button opens Class Pointer straight on the Student Screens view for the current class,
// with a small "Ask all to share screen" button in its Students toolbar, next to Choose students (owner, 2026-12-14).
// The sidebar no longer has that action, and the old big green "Send everyone to share screen" row is gone.
// Staging preview + fictional teacher + the session's OWN temporary class only:
//   FTT_SCREENS_PREVIEW, FTT_SCREENS_CLASS, FTT_SCREENS_SHOTS, FTT_STAGING_CREDENTIALS_FILE.
const SITE = String(process.env.FTT_SCREENS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SCREENS_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_SCREENS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_SCREENS_SHOTS || path.join('staging-results', 'teacher-home-screens');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_SCREENS_PREVIEW, FTT_SCREENS_CLASS and the fictional credentials');
test.setTimeout(4 * 60 * 1000);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('Student Screens opens Class Pointer on the Student Screens view; Ask all to share screen sits next to Choose students, not in the sidebar', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  try {
    await signInAdult(page, teacherAccount!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    const sel = page.getByLabel('Choose a class');
    const ready = page.locator('.th-sec').first();
    await sel.or(ready).first().waitFor({ timeout: 45000 });
    if (await sel.isVisible()) { await sel.selectOption(CLASS); await page.getByRole('button', { name: 'Open this class' }).click(); }
    await expect(ready).toBeVisible({ timeout: 45000 });

    // The sidebar no longer offers the action (not on top, not under More).
    if (await page.locator('#thMoreBtn').count()) await page.locator('#thMoreBtn').click();
    await expect(page.locator('#thSide')).not.toContainText('Share Screen');
    await expect(page.locator('#thSide [data-side="send-share"]')).toHaveCount(0);
    await shot(page, '1-teacher-home-no-send-share-in-sidebar');

    // The top-bar button points at the Student Screens view of the current class.
    const href = await page.locator('#thScreens').getAttribute('href');
    expect(href).toContain('class-pointer-prototype/classroom.html');
    expect(href).toContain('view=screens');
    expect(href).toContain('dashboard=teacher');
    expect(href).not.toContain('sendEveryoneShare');
    await page.locator('#thScreens').click();
    await page.waitForURL(/class-pointer-prototype\/classroom\.html/, { timeout: 45000 });

    // Straight on the Student Screens view, with the small Ask all button right after Choose students.
    const top = page.locator('#askAllShareScreen');
    await expect(top).toBeVisible({ timeout: 90000 });
    await expect(top).toBeEnabled();
    await expect(top).toHaveText('Ask all to share screen');
    await expect(top).toHaveAttribute('title', /^Each boy gets a request to share his whole screen/);
    await expect(page.locator('#boardsView .send-share-row')).toHaveCount(0);
    expect(await top.evaluate(b => (b.previousElementSibling?.textContent || '').includes('Choose students')), 'next to Choose students').toBe(true);
    await expect(page.locator('.cp-workspace-tab[data-workspace="screens"]')).toHaveAttribute('aria-selected', 'true');
    await shot(page, '2-student-screens-view-ask-all-button');
    await expect(page.locator('#boardsView')).toBeVisible();
  } finally {
    await ctx.close();
  }
});
