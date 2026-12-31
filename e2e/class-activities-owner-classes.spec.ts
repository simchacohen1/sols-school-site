import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { overlapsAtEverySize } from './helpers/overlap-detector';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { world, owner, teacher } = require('../tests/helpers/class-activities-owner-world.cjs');

// The site owner's class picker in Class Activities (issue #1633): the real teacher page with the real server code on a pretend database.
const ROOT = path.join(__dirname, '..'), SITE = 'https://sols.test', REAL = /^\/(class-activities\/|site-class\.js)/;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const HTML = '<!doctype html><html><body><h1>Hello</h1></body></html>';
async function open(page: Page, w: any, who: any) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (u.pathname.endsWith('/firebase-app-compat.js')) return route.fulfill({ contentType: 'text/javascript', body: `(function(){var A={currentUser:{uid:'x',getIdToken:async()=>'x'}};window.firebase={apps:[1],auth:()=>A,database:()=>({})}})()` });
    if (u.origin === SITE) {
      const file = path.join(ROOT, u.pathname);
      return REAL.test(u.pathname) && fs.existsSync(file) ? route.fulfill({ contentType: TYPES[path.extname(file)] || 'text/plain', body: fs.readFileSync(file) }) : route.fulfill({ contentType: 'text/javascript', body: '' });
    }
    if (u.pathname !== '/classActivities') return route.abort();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try { return await route.fulfill({ headers: cors, json: await w.run(who, route.request().postDataJSON()) }); } catch (e: any) { return route.fulfill({ status: e.code || 500, headers: cors, json: { error: e.message } }); }
  });
  await page.goto(SITE + '/class-activities/teacher.html'); await expect(page.locator('#app')).toBeVisible();
}
const shot = (p: Page, name: string) => p.screenshot({ path: test.info().outputPath(name + '.png') });
const given = (w: any) => Object.keys((Object.values(w.data.teacherAddons.profile)[0] as any).classIds).sort();

test('the owner uploads once for several grades, after seeing every class by name', async ({ page }) => {
  const w = world(); await open(page, w, owner);
  await page.locator('#openUpload').click();
  await expect(page.locator('#classes input')).toHaveCount(2); // only his own classes at first
  await page.locator('#title').fill('Yud Shvat'); await page.locator('#file').setInputFiles({ name: 'a.html', mimeType: 'text/html', buffer: Buffer.from(HTML) });
  await page.getByRole('button', { name: 'Other grades and classes' }).click();
  const dlg = page.locator('#dlg');
  await expect(dlg.locator('.sharerow')).toHaveCount(6); expect(await dlg.locator('.sharerow input:checked').count()).toBe(0);
  await expect(dlg).not.toContainText('last year'); await expect(dlg.locator('.sharerows')).not.toContainText('Temp Test'); await shot(page, '01-owner-picker');
  expect(await overlapsAtEverySize(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  await dlg.getByRole('checkbox', { name: 'All B4', exact: true }).check(); await dlg.getByRole('checkbox', { name: 'B2', exact: true }).check(); await dlg.getByRole('checkbox', { name: 'B5 ET Morning (off)', exact: true }).check(); await dlg.getByRole('checkbox', { name: 'East Track', exact: true }).check();
  await expect(dlg.locator('.sharesum')).toContainText('5 classes chosen'); await shot(page, '02-owner-chosen');
  await dlg.getByRole('button', { name: 'Use these classes' }).click();
  await expect(page.locator('#classes input:checked')).toHaveCount(5);
  await page.locator('#upload').click();
  await expect(dlg).toContainText('Upload for 5 classes?'); await expect(dlg.locator('.warn')).toContainText('B5 ET Morning'); await shot(page, '03-owner-confirm');
  expect(w.data.teacherAddons).toBeUndefined(); // nothing is sent before he agrees
  await dlg.getByRole('button', { name: 'Upload' }).click();
  await expect(page.locator('#uploadErr')).toContainText('Uploaded');
  expect(given(w)).toEqual(['b2', 'b4et', 'b4wt', 'b5', 'et']); expect(w.files.size).toBe(1);
  await expect(page.locator('#list .row .meta')).toContainText('B4 WT');
});

test('the owner changes the classes: only what he changed is saved', async ({ page }) => {
  const w = world(); await w.run(owner, { action: 'upload', name: 'Yud Shvat', classIds: ['et', 'b2', 'b4et'], html: HTML });
  await w.set('b3Games/workspaces/b3-2026/classes/b4et/active', false);
  await open(page, w, owner);
  const dlg = page.locator('#dlg'), start = async () => { await page.getByRole('button', { name: 'More actions' }).click(); await page.getByRole('menuitem', { name: 'Which classes' }).click(); await expect(dlg.locator('.sharesum')).toContainText('3 classes chosen (up to 20), 1 of them not in use now'); };
  await start(); await dlg.getByRole('button', { name: 'Next' }).click(); await expect(dlg).toBeHidden(); expect(given(w)).toEqual(['b2', 'b4et', 'et']);
  await start(); await dlg.getByRole('checkbox', { name: 'B2', exact: true }).uncheck(); await dlg.getByRole('checkbox', { name: 'B10', exact: true }).check(); await dlg.getByRole('button', { name: 'Next' }).click();
  await expect(dlg).toContainText('Their saved progress is kept'); await expect(dlg).toContainText('2 other classes stay as before'); await shot(page, '04-owner-change');
  await dlg.getByRole('button', { name: 'Save' }).click(); await expect(page.locator('#status')).toHaveText('Classes saved.');
  expect(given(w)).toEqual(['b10', 'b4et', 'et']);
});

test('a teacher sees only his own classes, as before', async ({ page }) => {
  const w = world(); await w.run(teacher('tB4'), { action: 'upload', name: 'Mine', classIds: ['b4et'], html: HTML });
  await open(page, w, teacher('tB4'));
  await page.locator('#openUpload').click(); await expect(page.locator('#classes input')).toHaveCount(1); await expect(page.locator('#classes button')).toHaveCount(0); await page.locator('#closeUpload').click();
  await page.getByRole('button', { name: 'More actions' }).click(); await page.getByRole('menuitem', { name: 'Which classes' }).click();
  await expect(page.locator('#classesFor input')).toHaveCount(1); await expect(page.locator('.sharerow')).toHaveCount(0);
});
