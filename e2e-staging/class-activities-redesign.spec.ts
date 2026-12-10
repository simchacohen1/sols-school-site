import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { menuAction, openUpload } from './class-activities-ui';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Redesigned teacher Class Activities page: folders, drag onto a folder, picture on each card, Shown/Hidden switch,
// search and filter, the ⋯ menu (move, archive, restore, which classes), and "fits 1366x768 with nothing overlapping".
// Fictional staging teacher and the run's OWN temporary class only. Same variables as class-activities.spec.ts.
const SITE = String(process.env.FTT_ACTIVITIES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTIVITIES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTIVITIES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_ACTIVITIES_SHOTS || path.join('staging-results', 'class-activities-redesign');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-sample.html');
const P = 'Redesign ';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_ACTIVITIES_PREVIEW, FTT_ACTIVITIES_CLASS and the fictional credentials');
test.setTimeout(6 * 60 * 1000);

const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);

async function cleanup(t: Page) {
  const mine = await call(t, { action: 'mine' });
  for (const a of mine.data.activities || []) if (String(a.name).startsWith(P)) await call(t, { action: 'delete', id: a.id });
  for (const f of mine.data.folders || []) if (String(f.name).startsWith(P)) await call(t, { action: 'folderDelete', id: f.id });
}

test('folders, pictures, switch, search, archive and menu on the redesigned page at 1366x768', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await ctx.newPage();
  t.on('dialog', d => d.accept().catch(() => undefined));
  try {
    await signInAdult(t, teacherAccount!, SITE);
    await cleanup(t);
    await t.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
        const row = (title: string) => t.locator('#list .row', { hasText: title });
    const folder = () => t.locator('.fbtn', { hasText: P + 'Chanukah' });

    // Upload two activities through the pop-up; each gets a picture made by the teacher's browser.
    for (const title of [P + 'Chanukah 1', P + 'Dreidel quiz']) {
      await openUpload(t);
      await shot(t, 'upload-popup');
      await t.locator('#title').fill(title);
      await t.locator('#file').setInputFiles(FIXTURE);
      await t.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
      await t.locator('#upload').click();
      await expect(t.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
      await expect(row(title)).toBeVisible({ timeout: 30000 });
      await expect(row(title).locator('.pv img')).toBeVisible({ timeout: 45000 }); // automatic preview picture
      await expect(t.locator('#uploadDlg')).toBeHidden({ timeout: 15000 }); // it closes by itself after the Uploaded message
    }
    await shot(t, 'cards-with-pictures');
    await expect(t.locator('.fbtn', { hasText: 'All activities' })).toContainText('(2)');

    // A folder of the teacher's own; drag a card onto it.
    await t.locator('#newFolder').click();
    await t.getByLabel('Folder name').fill(P + 'Chanukah');
    await t.getByRole('button', { name: 'Create folder' }).click();
    await expect(folder()).toBeVisible({ timeout: 30000 });
    await expect(folder()).toContainText('(0)');
    await t.locator('.fbtn', { hasText: 'All activities' }).click();
    await row(P + 'Chanukah 1').dragTo(folder());
    await expect(folder()).toContainText('(1)', { timeout: 30000 });
    await expect(t.locator('.fbtn', { hasText: 'Unsorted' })).toContainText('(1)');
    await shot(t, 'after-drag-onto-folder');
    await folder().click();
    await expect(t.locator('#bannerName')).toHaveText(P + 'Chanukah');
    await expect(row(P + 'Chanukah 1')).toBeVisible();
    await expect(row(P + 'Dreidel quiz')).toHaveCount(0);

    // Move the other one with the menu.
    await t.locator('.fbtn', { hasText: 'Unsorted' }).click();
    await menuAction(t, row(P + 'Dreidel quiz'), 'Move to folder');
    await t.locator('.pick button', { hasText: P + 'Chanukah' }).click();
    await expect(folder()).toContainText('(2)', { timeout: 30000 });
    await folder().click();
    await row(P + 'Dreidel quiz').getByRole('button', { name: 'More actions' }).click();
    await shot(t, 'menu-open');
    await t.keyboard.press('Escape');

    // Shown / Hidden switch, the All / Shown / Hidden filter and search.
    await row(P + 'Dreidel quiz').getByRole('button', { name: 'Hide from students' }).click();
    await expect(row(P + 'Dreidel quiz')).toContainText('Hidden', { timeout: 30000 });
    await t.locator('.seg button[data-f=hidden]').click();
    await expect(t.locator('#list .row')).toHaveCount(1);
    await t.locator('.seg button[data-f=shown]').click();
    await expect(t.locator('#list .row')).toHaveCount(1);
    await expect(row(P + 'Chanukah 1')).toBeVisible();
    await t.locator('.seg button[data-f=all]').click();
    await t.locator('#q').fill('dreidel');
    await expect(t.locator('#list .row')).toHaveCount(1);
    await shot(t, 'search-and-filter');
    await t.locator('#q').fill('');

    // Which classes: the pop-up shows this class ticked.
    await menuAction(t, row(P + 'Chanukah 1'), 'Which classes');
    await expect(t.locator('#classesFor label', { hasText: CLASS_LABEL }).locator('input')).toBeChecked();
    await shot(t, 'which-classes');
    await t.getByRole('button', { name: 'Cancel' }).click();

    // Archive hides without deleting; restore brings it back.
    await menuAction(t, row(P + 'Dreidel quiz'), 'Archive');
    await expect(row(P + 'Dreidel quiz')).toHaveCount(0, { timeout: 30000 });
    await t.locator('.fbtn', { hasText: 'Archive' }).click();
    await expect(row(P + 'Dreidel quiz')).toBeVisible();
    await shot(t, 'archive-folder');
    const mine = await call(t, { action: 'mine' });
    const dreidel = mine.data.activities.find((a: any) => a.name === P + 'Dreidel quiz');
    expect(dreidel.archived).toBe(true);
    expect(dreidel.hidden).toBe(true);
    expect(dreidel.size).toBeGreaterThan(0); // the file is still there
    await menuAction(t, row(P + 'Dreidel quiz'), 'Restore from archive');
    await expect(row(P + 'Dreidel quiz')).toHaveCount(0, { timeout: 30000 });
    await t.locator('.fbtn', { hasText: 'All activities' }).click();
    await expect(row(P + 'Dreidel quiz')).toBeVisible();

    // The page fits 1366x768 with nothing scrolling and nothing overlapping.
    await t.locator('.fbtn', { hasText: 'All activities' }).click();
    const fit = await t.evaluate(() => ({ h: document.documentElement.scrollHeight - window.innerHeight, w: document.documentElement.scrollWidth - window.innerWidth }));
    expect(fit.h).toBeLessThanOrEqual(1);
    expect(fit.w).toBeLessThanOrEqual(1);
    const problems = await overlapsAtEverySize(t);
    expect(problems, 'Things overlap:\n  ' + problems.join('\n  ')).toEqual([]);
    await t.setViewportSize({ width: 1366, height: 768 });
    await shot(t, 'final-1366x768');

    // Deleting a folder never deletes its activities: they go back to Unsorted.
    await folder().click();
    await t.locator('#deleteFolder').click();
    await expect(folder()).toHaveCount(0, { timeout: 30000 });
    await t.locator('.fbtn', { hasText: 'Unsorted' }).click();
    await expect(row(P + 'Chanukah 1')).toBeVisible();
    await expect(row(P + 'Dreidel quiz')).toBeVisible();
    await shot(t, 'folder-deleted-activities-kept');
  } finally {
    await cleanup(t).catch(() => undefined);
    await ctx.close();
  }
});
