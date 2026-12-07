import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer teacher whiteboard: the Slides menu has Add slide, Duplicate slide and View slides. View slides opens an
// overview where slides can be dragged into a new order, duplicated and deleted. Nothing overlaps, at laptop sizes.
//   FTT_SLIDES_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_SLIDES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SLIDES_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SLIDES_SHOTS || path.join('staging-results', 'slides-menu-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
test.skip(!SITE || !teacherAccount?.uid, 'Needs FTT_SLIDES_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'slides-menu', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

async function openBoard(page: Page) {
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await page.locator('[data-source="openWhiteboard"]').click();
  await expect(page.locator('.fa-pagebox input')).toBeVisible({ timeout: 30000 });
}
const slidesMenu = async (page: Page) => { await page.locator('[data-top="slides"]').click(); };
const count = (page: Page) => page.evaluate(() => (window as any).ClassPointerPdf.pagesInfo().count as number);
const current = (page: Page) => page.evaluate(() => (window as any).ClassPointerPdf.pagesInfo().current as number);
// A different mark on each slide, so the order can be told from what is on a slide.
const mark = (page: Page, y: number) => page.evaluate(yy => (window as any).ClassPointerBridge.submitStroke({ tool: 'pen', color: '#1d4ed8', size: 0.01, points: [{ x: 0.2, y: yy }, { x: 0.6, y: yy }] }), y);
const markY = (page: Page) => page.evaluate(() => ((window as any).ClassPointerBridge.highlights() as any[]).filter(m => m.tool === 'pen').map(m => Math.round(m.points[0].y * 100)));

for (const size of [{ width: 1366, height: 768 }, { width: 1100, height: 650 }]) {
  test(`Slides menu: Add, Duplicate, View slides (reorder, delete) at ${size.width}x${size.height}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: size });
    const page = await ctx.newPage();
    try {
      n = 0;
      await openBoard(page);
      await mark(page, 0.3);
      await slidesMenu(page);
      for (const label of ['Add slide', 'Duplicate slide', 'View slides']) await expect(page.getByRole('button', { name: label })).toBeVisible();
      await shot(page, `${size.width}-slides-menu-with-add-duplicate-view`);

      // Add slide: a blank slide after this one, shown.
      await page.getByRole('button', { name: 'Add slide' }).click();
      await expect.poll(() => count(page)).toBe(2);
      expect(await current(page)).toBe(1);
      expect(await markY(page)).toEqual([]);
      await mark(page, 0.6);

      // Duplicate slide: a copy of slide 2 right after it, with its drawing.
      await slidesMenu(page);
      await page.getByRole('button', { name: 'Duplicate slide' }).click();
      await expect.poll(() => count(page)).toBe(3);
      expect(await current(page)).toBe(2);
      expect(await markY(page)).toEqual([60]);

      // View slides: the overview opens with three slides.
      await slidesMenu(page);
      await page.getByRole('button', { name: 'View slides' }).click();
      const dialog = page.getByRole('dialog', { name: 'All slides' });
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.board-page-card')).toHaveCount(3);
      await shot(page, `${size.width}-view-slides-overview-three-slides`);
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width); expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      // Nothing from the page sits over or clips the dialog: its four corners and its middle all belong to the dialog, and it is centered.
      for (const [fx, fy] of [[0.02, 0.03], [0.98, 0.03], [0.02, 0.97], [0.98, 0.97], [0.5, 0.5]])
        expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.board-pages-panel'), { x: box.x + box.width * fx, y: box.y + box.height * fy })).toBe(true);
      expect(Math.abs(box.x + box.width / 2 - size.width / 2)).toBeLessThan(4);

      // Drag slide 1 (the one with the mark at 30) to the end: the order becomes 60, 60, 30.
      const cards = dialog.locator('.board-page-card');
      await cards.nth(0).dragTo(cards.nth(2));
      await expect.poll(async () => { await page.evaluate(() => (window as any).ClassPointerPdf.showPage(2)); return markY(page); }, { timeout: 15000 }).toEqual([30]);
      await shot(page, `${size.width}-after-dragging-slide-1-to-the-end`);

      // Delete a slide from the overview.
      await slidesMenu(page);
      await page.getByRole('button', { name: 'View slides' }).click();
      await expect(dialog).toBeVisible();
      await dialog.locator('.board-page-card').nth(0).getByRole('button', { name: 'Delete slide' }).click();
      await expect.poll(() => count(page)).toBe(2);
      await dialog.getByRole('button', { name: /Close/ }).click();
      await expect(dialog).toBeHidden();
      await shot(page, `${size.width}-after-deleting-a-slide-overview-closed`);

      // No page scrolling.
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
    } finally { await ctx.close(); }
  });
}
