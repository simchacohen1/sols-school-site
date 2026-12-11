import { test, expect, type Page, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Teacher Home "Edit home": a regular teacher moves tiles, the layout is saved to the DATABASE (the page says "Saved",
// not "Saved on this device only"), and it is still there after a reload with this device's copy wiped, and on a
// second, fresh browser (another computer). Then Reset to default puts everything back.
// Staging preview + fictional accounts + the session's OWN temporary class only.
//   FTT_THLAYOUT_PREVIEW, FTT_THLAYOUT_CLASS, FTT_THLAYOUT_SHOTS, FTT_STAGING_CREDENTIALS_FILE.
const SITE = String(process.env.FTT_THLAYOUT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_THLAYOUT_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_THLAYOUT_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_THLAYOUT_SHOTS || path.join('staging-results', 'teacher-home-layout');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_THLAYOUT_PREVIEW, FTT_THLAYOUT_CLASS and the fictional credentials');
test.setTimeout(5 * 60 * 1000);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

const pickClassIfAsked = async (page: Page) => {
  const sel = page.getByLabel('Choose a class');
  const ready = page.locator('.th-sec').first();
  await sel.or(ready).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) {
    await sel.selectOption(CLASS);
    await page.getByRole('button', { name: 'Open this class' }).click();
  }
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
};
const openHome = async (page: Page) => {
  await signInAdult(page, teacherAccount!, SITE);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await pickClassIfAsked(page);
};
// Section id -> tool ids, in screen order.
const layoutOnScreen = (page: Page) => page.$$eval('.th-sec', secs => secs.map(s => ({
  sec: (s as HTMLElement).dataset.sec || '',
  tools: Array.from(s.querySelectorAll('[data-tool]')).map(t => (t as HTMLElement).dataset.tool || ''),
})));
// Saved to the teacher's account, not only this device.
const expectSavedToAccount = async (page: Page) => {
  const state = page.locator('#thEditBar .th-savestate');
  await expect(state).toHaveText(/^(Saved|Saved on this device only|Could not save)$/, { timeout: 20000 });
  await expect(state, 'layout must be saved to the database, not only this device').toHaveText('Saved');
};
const newTeacherPage = async (browser: Browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  return { ctx, page: await ctx.newPage() };
};

test('teacher moves tiles; layout is saved to the account and survives a reload and a second computer; reset restores it', async ({ browser }) => {
  const a = await newTeacherPage(browser);
  let original: { sec: string; tools: string[] }[] = [];
  let moved: { sec: string; tools: string[] }[] = [];
  try {
    await openHome(a.page);
    // Start from the default so the run is repeatable.
    await a.page.click('#thEditBtn');
    await expect(a.page.locator('#thEditBar')).toBeVisible();
    await a.page.click('#thReset');
    await a.page.click('#thReset');
    await expectSavedToAccount(a.page);
    original = await layoutOnScreen(a.page);
    const first = original.find(s => s.tools.length >= 2);
    const other = original.find(s => s !== first && s.tools.length >= 1);
    expect(first, 'a section with two tiles').toBeTruthy();
    expect(other, 'a second section with a tile').toBeTruthy();
    await shot(a.page, '01-edit-mode-default-layout');

    // 1) Move a tile one place later with its › button.
    const t0 = first!.tools[0];
    await a.page.locator(`.th-sec[data-sec="${first!.sec}"] [data-tool="${t0}"] button[title="Move later"]`).click();
    let now = await layoutOnScreen(a.page);
    expect(now.find(s => s.sec === first!.sec)!.tools.indexOf(t0), 'tile moved one place later').toBe(1);

    // 2) Drag a tile from another section onto the first tile of the first section.
    const dragged = other!.tools[other!.tools.length - 1];
    const target = now.find(s => s.sec === first!.sec)!.tools[0];
    await a.page.locator(`.th-sec[data-sec="${other!.sec}"] [data-tool="${dragged}"]`)
      .dragTo(a.page.locator(`.th-sec[data-sec="${first!.sec}"] [data-tool="${target}"]`));
    now = await layoutOnScreen(a.page);
    expect(now.find(s => s.sec === first!.sec)!.tools[0], 'dragged tile landed first in the other section').toBe(dragged);
    expect(now.find(s => s.sec === other!.sec)!.tools, 'dragged tile left its old section').not.toContain(dragged);
    await expectSavedToAccount(a.page);
    moved = now;
    await shot(a.page, '02-tiles-moved-saved');
    await a.page.click('#thDone');

    // 3) Reload with this device's copy wiped: the layout must come back from the account.
    await a.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('b3-teacher-home-layout-')).forEach(k => localStorage.removeItem(k)));
    await a.page.reload({ waitUntil: 'domcontentloaded' });
    await pickClassIfAsked(a.page);
    expect(await layoutOnScreen(a.page), 'same layout after reload (device copy wiped)').toEqual(moved);
    await shot(a.page, '03-after-reload-same-layout');
  } finally { await a.ctx.close(); }

  // 4) A brand-new browser (another computer) sees the same layout, then resets it.
  const b = await newTeacherPage(browser);
  try {
    await openHome(b.page);
    expect(await layoutOnScreen(b.page), 'same layout on a second computer').toEqual(moved);
    await shot(b.page, '04-second-computer-same-layout');
    await b.page.click('#thEditBtn');
    await b.page.click('#thReset');
    await b.page.click('#thReset');
    await expectSavedToAccount(b.page);
    expect(await layoutOnScreen(b.page), 'reset to default').toEqual(original);
    await b.page.click('#thDone');
    await shot(b.page, '05-reset-to-default');
  } finally { await b.ctx.close(); }
});
