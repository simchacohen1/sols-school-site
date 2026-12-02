import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Activity History, "Each student, by tool": hovering (mouse / Chromebook touchpad), keyboard focus and press-and-hold
// show a preview of that student's activities. Click still opens the list. Runs on the session's own temporary class:
//   node scripts/staging-test-class.mjs create --student test_student_alef --student test_student_alef2
//   FTT_HOVER_PREVIEW=<preview url> FTT_HOVER_CLASS=<class id> (and the fictional credentials) -> run this spec.
// The spec seeds 13 Daily Points rows for the first student (and removes them again). Staging only.
const SITE = String(process.env.FTT_HOVER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HOVER_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_HOVER_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_HOVER_SHOTS || path.join('staging-results', 'activity-history-hover');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const BUSY = 'test_student_alef', QUIET = 'test_student_alef2';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';

test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_HOVER_PREVIEW, FTT_HOVER_CLASS and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

const dates = Array.from({ length: 13 }, (_, i) => { const d = new Date(Date.now() - i * 86400000); return d.toISOString().slice(0, 10); });
const seedPath = (d: string) => `studentRewards/dailyAwards/${BUSY}/${CLASS}/${d}`;
async function patch(values: Record<string, unknown>) {
  const token = process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(token)}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('seed failed ' + r.status);
}
test.beforeAll(async () => {
  const v: Record<string, unknown> = {};
  dates.forEach((d, i) => { v[seedPath(d)] = { points: i + 1, savedAt: Date.parse(d + 'T15:00:00Z'), byCategory: { davening: { category: i % 2 ? 'Learning' : 'Davening', rating: 'Great', points: i + 1 } } }; });
  await patch(v);
});
test.afterAll(async () => { await patch(Object.fromEntries(dates.map(d => [seedPath(d), null]))); });

const pop = (p: Page) => p.locator('#cellPop');
const cell = (p: Page, sid: string, tool: string) => p.locator(`td.cell[data-student="${sid}"][data-tool="${tool}"]`);

test('hover, focus and press-and-hold show the preview; click still opens the list', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(`${SITE}/activity-history/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await page.locator('#periods button[data-p="all"]').click({ timeout: 60000 });
    const busy = cell(page, BUSY, 'daily');
    await expect(busy).toHaveText('13', { timeout: 60000 });

    // 1. Mouse / touchpad hover: popup with what, date/time, points; latest 10 and "+ 3 more".
    await busy.hover();
    await expect(pop(page)).toBeVisible();
    await expect(pop(page).locator('li')).toHaveCount(10);
    await expect(pop(page)).toContainText('+ 3 more');
    await expect(pop(page)).toContainText('Daily Points');
    await expect(pop(page).locator('li .p').first()).toContainText(/\+\d+ points?/);
    await expect(pop(page).locator('li .t').first()).toContainText(/\d/);
    const cb = (await busy.boundingBox())!, pb = (await pop(page).boundingBox())!;
    expect(pb.y >= cb.y + cb.height - 1 || pb.y + pb.height <= cb.y + 1, 'popup must not cover the hovered number').toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '1-hover-popup-latest-10-and-more.png') });

    // 2. Moving away closes it. Zero cells never show one.
    await page.mouse.move(5, 5);
    await expect(pop(page)).toBeHidden();
    await cell(page, QUIET, 'daily').hover();
    await page.waitForTimeout(400);
    await expect(pop(page)).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS, '2-zero-cell-no-popup.png') });

    // 3. Keyboard focus shows it, Escape closes it.
    await busy.focus();
    await expect(pop(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pop(page)).toBeHidden();

    // 4. Touch screen: press and hold shows it and does NOT open the list; a quick tap opens the list.
    const fire = (type: string, el: string) => page.evaluate(({ type, el }) => {
      const t = document.querySelector(el)!; const r = t.getBoundingClientRect();
      t.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', clientX: r.left + 5, clientY: r.top + 5 }));
    }, { type, el });
    const sel = `td.cell[data-student="${BUSY}"][data-tool="daily"]`;
    await fire('pointerdown', sel);
    await expect(pop(page)).toBeVisible({ timeout: 3000 });
    await page.screenshot({ path: path.join(SHOTS, '3-touch-press-and-hold.png') });
    await fire('pointerup', sel);
    await busy.dispatchEvent('click');
    await expect(page.locator('#overview')).toBeVisible();
    await expect(page.locator('#detailView')).toBeHidden();

    // 5. Real click (mouse / touchpad tap) keeps the old behaviour: drill into that student's list for the tool.
    await busy.click();
    await expect(page.locator('#detailView')).toBeVisible();
    await expect(pop(page)).toBeHidden();
    await expect(page.locator('#rows tr.row').first()).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, '4-click-still-opens-list.png') });
  } finally {
    await ctx.close();
  }
});
