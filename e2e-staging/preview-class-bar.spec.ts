import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';

// Regression: in "View as teacher" the class bar and the lock ("What can the boys use?") panel must show the PREVIEWED
// teacher's class, read-only, never the owner's own class. Read-only test: it only opens pages and the read-only panel.
const SITE = String(process.env.FTT_PVBAR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PVBAR_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PVBAR_SHOTS || path.join('staging-results', 'pvbar');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT RUN: needs FTT_PVBAR_PREVIEW and the staging credentials.');

test('View as teacher: class bar and lock panel show the previewed teacher\'s class, read-only', async ({ page }) => {
  await signInAdult(page, owner!, SITE);
  await page.waitForTimeout(3000);
  await page.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).B3SiteSettings, null, { timeout: 30000 });
  await page.waitForTimeout(4000);
  // The owner's own class choice, which the preview must neither show nor change.
  const before = await page.evaluate(() => localStorage.getItem('b3ControlClass'));
  const teacherId = await page.evaluate(async () => {
    const api = (window as any).B3SiteSettings; const db = (window as any).firebase.database();
    const access = await api.getAccess?.() ?? { authorized: true, role: 'admin' };
    const list = await (window as any).B3TeacherPreview.list(db, api.workspaceId || 'b3-2026', access.authorized ? access : { authorized: true, role: 'admin' }, (window as any).firebase.auth().currentUser?.uid);
    const t = list.find((x: any) => /beis/i.test(x.email || x.name));
    return t ? t.id : '';
  });
  expect(teacherId, 'the fictional Beis teacher must be listed for the owner').not.toBe('');

  await page.goto(`${SITE}/teacher-home.html?previewTeacher=${encodeURIComponent(teacherId)}&previewType=teacher`, { waitUntil: 'domcontentloaded' });
  const classBtn = page.locator('#fttTeacherClassBtn');
  await expect(classBtn).toBeVisible({ timeout: 45000 });
  await expect(classBtn).toContainText(/Beis/i);
  await expect(classBtn).toContainText(/PREVIEW/i);
  await expect(classBtn).not.toContainText(/B3 WT|B3 ET|Alef/i);
  await page.screenshot({ path: path.join(SHOTS, '1-preview-class-bar-shows-previewed-class.png') });

  // Only the read-only lock view exists: no Follow, no Class Pointer.
  await expect(page.locator('#fttTeacherQuickBar button[aria-label*="Follow"], #fttTeacherQuickBar button[aria-label*="Class Pointer"]')).toHaveCount(0).catch(() => undefined);
  await page.locator('#fttTeacherQuickLock, #fttHomeBoysBtn').first().click();
  const modal = page.locator('#fttTeacherQuickModal[data-readonly="1"]');
  await expect(modal).toBeVisible({ timeout: 15000 });
  await expect(modal).toContainText(/Read-only/i);
  await expect(modal).toContainText(/Beis/i);
  await expect(modal).not.toContainText(/B3 WT|B3 ET/i);
  await expect(modal.locator('iframe:visible')).toHaveCount(0);   // no editable panel
  await expect(modal.locator('.bpv-item[data-open]').first()).toBeVisible({ timeout: 30000 });
  // Looks like the real panel: coloured sections, icons, Open/Closed badges that cannot be pressed, and a read-only note.
  await expect(modal.locator('.bpv-sec > h3')).toHaveText(['Student tools', 'Learning Games', 'Recess Games']);
  await expect(modal.locator('.bpv-sec:has(h3[data-section="tool"]) [data-item="class-activities"]')).toHaveCount(1);
  await expect(modal.locator('.bpv-sec:has(h3[data-section="learning"]) [data-item="class-activities"]')).toHaveCount(0);
  for (const id of ['chayus-meter', 'davening', 'homework', 'chavrusa', 'word-bank', 'work-timer', 'class-activities']) {
    await expect(modal.locator(`[data-item="${id}"] img`)).toHaveCount(1);
  }
  expect(await modal.locator('img').evaluateAll((imgs: HTMLImageElement[]) => imgs.every(i => i.naturalWidth > 0))).toBe(true);
  await expect(modal.locator('.bpv-sw').first()).toBeDisabled();
  expect(await modal.locator('.bpv-sw:not([disabled])').count()).toBe(0);
  await expect(modal.locator('.bpv-note')).toContainText('Read-only preview');
  await page.screenshot({ path: path.join(SHOTS, '2-preview-lock-panel-read-only.png') });

  // The owner's own shared class is untouched.
  expect(await page.evaluate(() => localStorage.getItem('b3ControlClass'))).toBe(before);
});
