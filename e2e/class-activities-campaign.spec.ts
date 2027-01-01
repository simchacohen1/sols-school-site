import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { overlapsAtEverySize } from './helpers/overlap-detector';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { school, FILE, me, teacher } = require('../tests/helpers/class-activities-campaign-world.cjs');

// One activity for all 23 B2-B6 sections and its one report (issue #1683): the real pages with the real server code on a pretend database.
const ROOT = path.join(__dirname, '..'), SITE = 'https://sols.test', REAL = /^\/(class-activities\/|site-class\.js)/;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
async function open(page: Page, w: any, who: any, file: string, slowSignIn = false) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (u.pathname.endsWith('/firebase-app-compat.js')) return route.fulfill({ contentType: 'text/javascript', body: `(function(){var U={uid:'x',getIdToken:async()=>'x'},L=[],A={currentUser:${slowSignIn ? 'null' : 'U'},onAuthStateChanged:f=>{L.push(f);setTimeout(()=>f(A.currentUser));return()=>{L=L.filter(x=>x!==f)}}};window.signInNow=()=>{A.currentUser=U;L.slice().forEach(f=>f(U))};window.firebase={apps:[1],auth:()=>A,database:()=>({})}})()` });
    if (u.origin === SITE) {
      const f = path.join(ROOT, u.pathname);
      return REAL.test(u.pathname) && fs.existsSync(f) ? route.fulfill({ contentType: TYPES[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) }) : route.fulfill({ contentType: 'text/javascript', body: '' });
    }
    if (u.pathname !== '/classActivities') return route.abort();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try { return await route.fulfill({ headers: cors, json: await w.run(who, route.request().postDataJSON()) }); } catch (e: any) { return route.fulfill({ status: e.code || 500, headers: cors, json: { error: e.message } }); }
  });
  await page.goto(SITE + '/class-activities/' + file);
}
const shot = (p: Page, name: string) => p.screenshot({ path: test.info().outputPath(name + '.png') });
const fits = (p: Page) => p.evaluate(() => { const b = document.getElementById('box')!; return { page: document.documentElement.scrollHeight <= innerHeight, box: b.scrollHeight <= b.clientHeight + 1 }; });

test('the approved file goes once to all 23 approved sections, each named first', async ({ page }) => {
  const { w, ids } = await school(); await w.set('b3Games/workspaces/b3-2026/classes/sec20/toolGrants', null);
  await open(page, w, me, 'teacher.html'); await expect(page.locator('#app')).toBeVisible(); expect(await overlapsAtEverySize(page)).toEqual([]); await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole('button', { name: 'Mivtza: all classes' }).click(); await expect(page).toHaveURL(/campaign-report\.html$/);
  const go = page.getByRole('button', { name: 'Upload for all 23 classes' }); await expect(go).toBeVisible(); await expect(page.locator('.grade')).toHaveCount(5);
  await expect(page.locator('#box')).toContainText('B6 WT · Morning'); await expect(page.locator('#box')).toContainText('off in 1 of them'); await shot(page, '01-before-upload');
  expect(await fits(page)).toEqual({ page: true, box: true }); expect(await overlapsAtEverySize(page)).toEqual([]); await page.setViewportSize({ width: 1366, height: 768 });
  const choose = (html: string) => page.getByLabel('The approved file').setInputFiles({ name: 'a.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await go.click(); await expect(page.locator('#status')).toContainText('choose the approved file');
  await page.getByLabel('Title').fill('Kind acts'); await choose(FILE + ' '); await go.click(); await expect(page.locator('#status')).toContainText('not the approved mivtza file'); expect(w.data.teacherAddons.profile).toBeUndefined();
  await choose(FILE); await go.click(); await expect(page.locator('.tile')).toHaveCount(23); await shot(page, '02-uploaded');
  expect(Object.keys((Object.values(w.data.teacherAddons.profile)[0] as any).classIds).sort()).toEqual(ids);
  await page.reload(); await expect(page.locator('.tile')).toHaveCount(23); await expect(page.getByRole('button', { name: /Upload/ })).toHaveCount(0);
  await page.goto(SITE + '/class-activities/teacher.html'); await page.getByRole('button', { name: 'More actions' }).click();
  for (const no of ['Delete', 'Replace file', 'Reset progress']) await expect(page.getByRole('menuitem', { name: no })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Which classes' }).click(); await expect(page.locator('#dlg .sharerows [data-class]')).toHaveCount(23);
  await page.locator('#dlg [data-class=sec04] input').uncheck(); await page.locator('#dlg').getByRole('button', { name: 'Next' }).click(); await page.locator('#dlg').getByRole('button', { name: 'Save' }).click(); await expect(page.locator('#status')).toHaveText('Classes saved.');
  expect(Object.keys((Object.values(w.data.teacherAddons.profile)[0] as any).classIds)).toHaveLength(22);
});

test('the upload was saved but its answer was lost: the page looks, and shows the report', async ({ page }) => {
  const { w } = await school(), run = w.run; let tries = 0;
  w.run = async (who: any, body: any) => { const r = await run(who, body); if (body.action === 'campaignCreate') { tries++; throw Object.assign(new Error('lost'), { code: 500 }); } return r; };
  await open(page, w, me, 'campaign-report.html'); await page.getByLabel('Title').fill('Kind acts'); await page.getByLabel('The approved file').setInputFiles({ name: 'a.html', mimeType: 'text/html', buffer: Buffer.from(FILE) });
  await page.getByRole('button', { name: 'Upload for all 23 classes' }).click(); await expect(page.locator('.tile')).toHaveCount(23); await expect(page.getByRole('button', { name: /Upload/ })).toHaveCount(0);
  expect(tries).toBe(1); expect(Object.keys(w.data.teacherAddons.profile)).toHaveLength(1);
});

test('the report: all classes at a glance, one class, the file, and a class that cannot be read', async ({ page }) => {
  const { w, give, send, decide, breakClass } = await school(), id = await give();
  await send(id, 'a0', 'sec01', 'e1', 'I helped'); await send(id, 'a0', 'sec01', 'e2', 'I helped'); await send(id, 'b0', 'sec01', 'e3', 'I shared <b>snack</b>'); await send(id, 'a22', 'sec23', 'e1', 'I called my Zaidy');
  await decide(id, 'sec01', 'a0', 'e1', 'approve'); await decide(id, 'sec01', 'a0', 'e2', 'approve'); await decide(id, 'sec01', 'b0', 'e3', 'sendBack', 'r0', 1, 'With whom?');
  await w.set('b3Games/workspaces/b3-2026/classes/sec20/toolGrants', null);
  await open(page, w, me, 'campaign-report.html');
  await expect(page.locator('.tile')).toHaveCount(23); await expect(page.locator('.grade')).toHaveCount(5);
  await expect(page.locator('#totals')).toContainText('2approved acts'); await expect(page.locator('#totals')).toContainText('1waiting'); await expect(page.locator('#totals')).toContainText('1possible repeat to check');
  await expect(page.locator('[data-class=sec20]')).toContainText('Class Activities is off'); await expect(page.locator('[data-class=sec07]')).toContainText('0 approved');
  await expect(page.locator('body')).not.toContainText('Ari'); await shot(page, '03-report-all');
  expect(await fits(page)).toEqual({ page: true, box: true });
  expect(await overlapsAtEverySize(page)).toEqual([]); await page.setViewportSize({ width: 1366, height: 768 });

  await page.locator('[data-class=sec01]').click(); await expect(page.locator('.item')).toHaveCount(2); await expect(page.locator('.item').first()).toContainText('Ari 0'); await expect(page.locator('#totals')).toBeEmpty(); await shot(page, '04-report-class');
  await expect(page.getByRole('button', { name: /approve$/i })).toHaveCount(0);
  expect(await overlapsAtEverySize(page)).toEqual([]); await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole('button', { name: 'Sent back (1)' }).click(); await expect(page.locator('.item')).toContainText('I shared b snack /b'); await expect(page.locator('.item')).toContainText('With whom?');
  await page.getByRole('button', { name: 'All classes', exact: false }).click();

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download for a spreadsheet' }).click()]);
  const text = fs.readFileSync(await file.path(), 'utf8'); expect(text.split('\r\n')).toHaveLength(5); expect(text).toContain('Zaidy');

  const fix = breakClass('sec05'); await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('#warn')).toContainText('B3 ET. The totals are not complete.'); await expect(page.locator('[data-class=sec05]')).toContainText('Could not be read'); await expect(page.locator('#totals')).toContainText('at least 2'); await shot(page, '05-one-class-not-read');
  expect(await overlapsAtEverySize(page)).toEqual([]);
  let got = false; page.on('download', () => { got = true; });
  await page.getByRole('button', { name: 'Download for a spreadsheet' }).click(); await expect(page.locator('#status')).toContainText('Not downloaded'); expect(got).toBe(false); fix();
});

test('a slow sign-in: the report comes by itself when the sign-in is there', async ({ page }) => {
  const { w, give } = await school(); await give(); await open(page, w, me, 'campaign-report.html', true);
  await expect(page.locator('#msg')).toContainText('sign in', { timeout: 15000 }); await page.evaluate(() => (window as any).signInNow()); await expect(page.locator('.tile')).toHaveCount(23);
});

test('a rebbi gets no report and no menu entry', async ({ page }) => {
  const { w, give } = await school(); await give();
  await open(page, w, teacher('r0'), 'campaign-report.html'); await expect(page.locator('#msg')).toContainText('not available'); await expect(page.locator('#app')).toBeHidden();
  await w.run(teacher('r0'), { action: 'upload', name: 'Mine', classIds: ['sec01'], html: FILE });
  await page.goto(SITE + '/class-activities/teacher.html'); await expect(page.locator('#campaignBtn')).toBeHidden(); await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Which classes' })).toBeVisible(); await expect(page.getByRole('menuitem', { name: 'All classes report' })).toHaveCount(0);
});
