import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadCredentials, signInAdult } from './staging-common';

// Principal fixes on a staging preview (fictional accounts only; reads only, writes nothing, so no temporary class):
//  1. School usage report: a real principal AND the owner's "view as" principal see exactly one school (no picker).
//  2. Principal Home: Student Report, School usage report, Whole school export; export is off in view-as.
//  3. Whole school export: one ZIP, folder per class with CSV + quiz PDFs, plus one combined CSV with a Class column.
//   FTT_PRINCIPAL_PREVIEW=<preview url> FTT_STAGING_CREDENTIALS_FILE=<fictional creds> -> run this spec
const SITE = String(process.env.FTT_PRINCIPAL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PRINCIPAL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PRINCIPAL_SHOTS || path.join('staging-results', 'principal-school-scope-export');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const principal = credentials?.adultAccounts.find(a => a.role === 'principal');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher');
test.skip(!SITE || !owner || !principal || !teacher, 'NOT VERIFIED: set FTT_PRINCIPAL_PREVIEW and the fictional credentials');
test.setTimeout(8 * 60 * 1000);

// Minimal ZIP reader for STORE/DEFLATE archives written by JSZip (sizes are in the local headers).
function readZip(buf: Buffer) {
  const out: Record<string, Buffer> = {};
  let p = 0;
  while (p + 30 <= buf.length && buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8), csize = buf.readUInt32LE(p + 18), nlen = buf.readUInt16LE(p + 26), elen = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 30, p + 30 + nlen), start = p + 30 + nlen + elen;
    const data = buf.subarray(start, start + csize);
    out[name] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    p = start + csize;
  }
  return out;
}
// A picture is taken only when the page has finished loading: the school numbers, or the usage report.
const schoolReady = async (p: Page) => { await expect(p.locator('#pdSentence')).not.toContainText('Loading', { timeout: 90000 }); await expect(p.locator('#pdGrid')).toBeVisible({ timeout: 90000 }); await expect(p.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 20000 }); };
const usageReady = async (p: Page) => { await expect(p.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 }); await expect(p.locator('#app')).toBeVisible(); await expect(p.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 20000 }); };
async function previewQuery(page: Page, email: string) {
  return page.evaluate(async ({ email }) => {
    const w = window as any;
    const list = await w.B3TeacherPreview.list(w.firebase.database(), 'b3-2026', { authorized: true, role: 'admin' }, w.firebase.auth().currentUser.uid);
    const t = list.filter((x: any) => String(x.email).toLowerCase() === email.toLowerCase()).find((x: any) => x.accountType === 'principal');
    return t ? '?previewTeacher=' + encodeURIComponent(t.id) + '&previewType=' + t.type : '';
  }, { email });
}

test('principal: one school, Principal Home, Whole school export; view-as is the same and read-only', async ({ browser }) => {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  // A page alert means the export failed: show its text and fail fast instead of waiting for a download.
  let alertText = '';
  page.on('dialog', d => { alertText = d.message(); d.dismiss().catch(() => {}); });
  try {
    // --- A real principal: Principal Home ---
    await signInAdult(page, principal!, SITE);
    await page.goto(`${SITE}/teacher-home.html?pv=reports`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#principalTiles')).toBeVisible({ timeout: 60000 });
    await expect(page.locator('#thHomeBox')).toBeHidden();   // the class tiles and class sidebar are not part of Principal Home
    await expect(page.locator('#thSide')).toBeHidden();
    for (const id of ['#phStudentReport', '#phUsage', '#phExport']) await expect(page.locator(id)).toBeVisible();
    await expect(page.locator('.th-sec')).toHaveCount(0);
    await expect(page.locator('a.th-tile')).toHaveCount(0);
    await schoolReady(page);
    await page.screenshot({ path: path.join(SHOTS, '1-principal-home-three-tiles-no-class-cards.png') });

    // --- A real principal: usage report shows one school, no picker ---
    await page.goto(`${SITE}/school-usage-report/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#app')).toBeVisible({ timeout: 90000 });
    await expect(page.locator('#who')).toContainText('Your school:');
    await expect(page.locator('#schoolWrap')).toBeHidden();
    expect(await page.locator('#fSchool option').count(), 'a principal has exactly one school').toBe(1);
    await usageReady(page);
    await page.screenshot({ path: path.join(SHOTS, '2-principal-usage-report-one-school.png') });

    // --- Whole school export ---
    await page.goto(`${SITE}/student-report/index.html?schoolExport=1`, { waitUntil: 'domcontentloaded' });
    const exportBtn = page.locator('#schoolExport');
    await expect(exportBtn).toBeVisible({ timeout: 90000 });
    await expect(page.locator('#app')).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, '3-student-report-whole-school-export-button.png') });
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 3 * 60 * 1000 }).catch(e => { throw new Error('No download. Page said: ' + alertText + ' / ' + e.message); }), exportBtn.click()]);
    expect(download.suggestedFilename()).toMatch(/^whole-school-export-.*\.zip$/);
    const file = path.join(SHOTS, 'export.zip');
    await download.saveAs(file);
    const zip = readZip(fs.readFileSync(file));
    const names = Object.keys(zip);
    console.log('ZIP entries:', names.join(' | '));
    const combined = names.find(n => /^All-students-.*\.csv$/.test(n))!;
    expect(combined, 'combined CSV').toBeTruthy();
    const csvLines = zip[combined].toString('utf8').replace(/^﻿/, '').split('\r\n');
    expect(csvLines[0].startsWith('"Class","Student"'), 'combined CSV has a Class column first').toBe(true);
    const folders = [...new Set(names.filter(n => n.includes('/')).map(n => n.split('/')[0]))];
    expect(folders.length, 'one folder per class').toBeGreaterThan(0);
    for (const f of folders) expect(names.some(n => n.startsWith(f + '/') && n.endsWith('-students.csv')), f + ' has its class CSV').toBe(true);
    expect(names.filter(n => /\/quiz-pdfs\/.*\.pdf$/.test(n)).length, 'quiz PDFs').toBeGreaterThan(0);
    await expect(page.locator('#zipStatus')).toContainText('ZIP downloaded');
    await page.screenshot({ path: path.join(SHOTS, '4-export-downloaded.png') });
    await ctx.close();

    // --- An ordinary teacher has no export button ---
    const tctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const tp = await tctx.newPage();
    tp.on('pageerror', e => errors.push(String(e)));
    await signInAdult(tp, teacher!, SITE);
    await tp.goto(`${SITE}/student-report/index.html?schoolExport=1`, { waitUntil: 'domcontentloaded' });
    // A teacher still gets the normal class chooser (the export link skips it only for principals/owner).
    const open = tp.getByRole('button', { name: 'Open this class' });
    await tp.waitForFunction(() => (document.getElementById('app') as HTMLElement)?.style.display === '' || [...document.querySelectorAll('button')].some(b => /Open this class/.test(b.textContent || '') && (b as HTMLElement).offsetParent), null, { timeout: 90000 });
    if (await open.first().isVisible()) {
      await tp.locator('select:visible').first().selectOption({ index: 1 });
      await open.first().click();
    }
    await expect(tp.locator('#app')).toBeVisible({ timeout: 90000 });
    await expect(tp.locator('#schoolExport')).toBeHidden();
    await tctx.close();

    // --- Owner view-as principal: same one school, read-only home ---
    const octx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const op = await octx.newPage();
    op.on('pageerror', e => errors.push(String(e)));
    await signInAdult(op, owner!, SITE);
    await op.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
    await op.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 60000 });
    const q = await previewQuery(op, principal!.email);
    expect(q, 'principal is in the view-as list').not.toBe('');
    await op.goto(`${SITE}/teacher-home.html${q}&pv=reports`, { waitUntil: 'domcontentloaded' });
    await expect(op.locator('#teacherPreviewBanner')).toContainText('Viewing as', { timeout: 60000 });
    await expect(op.locator('#principalTiles')).toBeVisible();
    await expect(op.locator('#phExport')).toHaveAttribute('aria-disabled', 'true');
    await expect(op.locator('a#phExport')).toHaveCount(0);
    await schoolReady(op);
    await op.screenshot({ path: path.join(SHOTS, '5-owner-view-as-principal-home-export-off.png') });
    const usageHref = await op.locator('#phUsage').getAttribute('href');
    expect(usageHref).toContain('previewTeacher=');
    await op.goto(`${SITE}/${usageHref}`, { waitUntil: 'domcontentloaded' });
    await expect(op.locator('#app'), 'report gate says: ' + (await op.locator('#gate').textContent().catch(() => ''))).toBeVisible({ timeout: 90000 }).catch(async e => { throw new Error('view-as report did not open. Gate: ' + (await op.locator('#gate').textContent()) + ' | ' + usageHref); });
    await expect(op.locator('#who')).toContainText('Viewing as');
    await expect(op.locator('#schoolWrap')).toBeHidden();
    expect(await op.locator('#fSchool option').count(), 'view-as principal shows one school, not the owner picker').toBe(1);
    await usageReady(op);
    await op.screenshot({ path: path.join(SHOTS, '6-owner-view-as-principal-usage-one-school.png') });
    // The owner's own report keeps the owner view.
    await op.goto(`${SITE}/school-usage-report/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(op.locator('#who')).toContainText('Owner view', { timeout: 90000 });
    await usageReady(op);
    await op.screenshot({ path: path.join(SHOTS, '7-owner-own-report-keeps-picker.png') });
    await octx.close();
  } finally {
    expect(errors, errors.join('\n')).toEqual([]);
  }
});
