import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { freshBoys, signInFreshBoy, stagingSite } from './fresh-boys';

// Monday 14 Dec 2026: 1) a highlight on a PDF page must not stay on the next page, for the teacher and the boy. 2) "Send to students"
// with a PDF open sends that PDF (WT). 3) Show to class: after Stop nothing stays on a boy's screen.
// Run with the workflow input students=5 (fresh fictional boys in a temporary class of their own).
const SITE = stagingSite(process.env.FTT_PDFLESSON_PREVIEW);
const FRESH = freshBoys(process.env.FTT_PDFLESSON_BOYS);
const SHOTS = process.env.FTT_PDFLESSON_SHOTS || path.join('staging-results', 'pdf-lesson-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
test.skip(!SITE || !FRESH || !teacherAccount, 'NOT VERIFIED: needs the workflow with students=5 and the fictional credentials');
test.setTimeout(600000);
test.use({ actionTimeout: 45000 });
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

function makePdf(pages = 5): Buffer {
  const objs: string[] = [], kids: number[] = []; let next = 4;
  objs[1] = '<</Type/Catalog/Pages 2 0 R>>'; objs[3] = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>';
  for (let i = 1; i <= pages; i++) {
    const stream = `0.15 0.35 0.85 RG 10 w 7 7 598 778 re S BT /F1 48 Tf 170 640 Td (PAGE ${i}) Tj ET`, content = next++, page = next++;
    objs[content] = `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`;
    objs[page] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${content} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`; kids.push(page);
  }
  objs[2] = `<</Type/Pages/Kids[${kids.map(k => k + ' 0 R').join(' ')}]/Count ${pages}>>`;
  let out = '%PDF-1.4\n'; const at: number[] = [];
  for (let i = 1; i < objs.length; i++) { at[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
  // A preview address is not on the staging bucket's list of allowed sites: give the file answers the header they need.
  await ctx.route(/(firebasestorage|storage)\.googleapis\.com/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' } });
    try { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' } }); } catch { await route.abort().catch(() => undefined); }
  });
  const page = await ctx.newPage(); page.on('dialog', d => d.accept().catch(() => undefined)); return page;
}
// Marks that can be seen inside the lesson picture right now.
const teacherMarks = (t: Page) => t.evaluate(() => { const v = document.getElementById('pdfView')!.getBoundingClientRect(); return Array.from(document.querySelectorAll('#pdfContent [data-stroke-id]')).filter(m => { const r = m.getBoundingClientRect(); return r.bottom > v.top + 4 && r.top < v.bottom - 4; }).length; });
const boyMarks = (b: Page) => b.evaluate(() => { const layer = document.querySelector('#fttTeacherLessonOverlay svg[viewBox="0 0 1000 1000"]'); if (!layer) return -1; const v = layer.getBoundingClientRect(); return Array.from(layer.children).filter(m => { const r = m.getBoundingClientRect(); return r.bottom > v.top + 4 && r.top < v.bottom - 4; }).length; });

test('PDF lesson: marks stay on their own page, the open PDF is sent, and Stop ends Show to class for good', async ({ browser }) => {
  const t = await newPage(browser);
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount.email, password: teacherAccount.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${FRESH!.classId}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);
  const A = await newPage(browser), B = await newPage(browser);
  await signInFreshBoy(A, SITE, FRESH!, FRESH!.boys[0]); await signInFreshBoy(B, SITE, FRESH!, FRESH!.boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);

  // 1) Marks and pages.
  await t.locator('#pdfFile').setInputFiles({ name: 'Stop Send Marks.pdf', mimeType: 'application/pdf', buffer: makePdf() });
  await expect(t.locator('#pdfContent .pdf-page canvas, #pdfContent .pdf-page img').first()).toBeVisible({ timeout: 60000 });
  await t.locator('[data-action="quick-stop"]', { hasText: /Show to students/ }).click();
  await expect(A.locator('#fttTeacherLessonOverlay')).toBeVisible({ timeout: 90000 });
  await t.evaluate(() => {
    const pages = document.querySelectorAll('#pdfContent .pdf-page').length, y = 0.5 / pages;
    const b = (window as any).ClassPointerBridge;
    b.submitStroke({ tool: 'highlight', color: '#ffcc00', size: 0.02, points: [{ x: 0.25, y }, { x: 0.7, y }] });
    b.submitStroke({ tool: 'rectangle', color: '#ef4444', size: 0.008, points: [{ x: 0.3, y: y * 1.2 }, { x: 0.6, y: y * 1.5 }] });
  });
  await expect.poll(() => teacherMarks(t), { timeout: 15000 }).toBe(2);
  await expect.poll(() => boyMarks(A), { timeout: 15000 }).toBe(2);
  await t.waitForTimeout(1500); await shot(t, 'teacher-page-1-with-marks'); await shot(A, 'boy-page-1-with-marks');
  const seen: Record<string, number[]> = {};
  for (const page of [2, 3, 5, 1]) {
    if (page === 2 || page === 3) await t.locator('[data-action="page-next"]').click();
    else { await t.locator('.fa-pagebox input').fill(String(page)); await t.locator('.fa-pagebox input').press('Enter'); }
    await t.waitForTimeout(2500);
    seen[page] = [await teacherMarks(t), await boyMarks(A)];
    await shot(t, 'teacher-page-' + page); await shot(A, 'boy-page-' + page);
  }
  console.log('MARKS SEEN [teacher, boy] PER PAGE', JSON.stringify(seen));
  expect.soft(seen).toEqual({ 1: [2, 2], 2: [0, 0], 3: [0, 0], 5: [0, 0] });

  // 2) Send the PDF that is open.
  await t.locator('[data-action="quick-send"]').click();
  await expect(t.getByText('This whiteboard')).toHaveCount(0);
  await shot(t, 'teacher-Send-menu-offers-This-PDF');
  await t.getByText('This PDF', { exact: true }).click();
  await t.locator('#pointerSendDialog').getByRole('button', { name: 'Send to class' }).click();
  await expect(t.locator('.pointer-library-toast')).toContainText('Sent "Stop Send Marks" to the class', { timeout: 60000 });
  await shot(t, 'teacher-PDF-was-sent');

  // 3) Show to class and Stop.
  await t.evaluate(() => { const P = (window as any).ClassPointerPresent, m = Array.from((window as any).ClassPointerBridge.presence().values()).find((p: any) => /01$/.test(p.name)) as any; P.start(m); });
  await expect(B.locator('#fttPresentOverlay')).toBeVisible({ timeout: 60000 });
  await B.waitForTimeout(6000); await shot(B, 'boy-B-is-shown-boy-A');
  // Boy B's page misses the first Stop (as on a bad connection), so only the repeated one can close it.
  await B.evaluate(() => { const api = (window as any).ClassPointerPresentStudent, real = api.message; let missed = false; api.message = (m: any, s: any) => { if (m?.type === 'present-stop' && !missed) { missed = true; (window as any).__missedStop = true; return; } return real(m, s); }; });
  await t.evaluate(() => (window as any).ClassPointerPresent.stop());
  await expect(B.locator('#fttPresentOverlay')).toHaveCount(0, { timeout: 9000 });
  expect(await B.evaluate(() => (window as any).__missedStop)).toBe(true);
  await B.waitForTimeout(12000);
  await expect(B.locator('#fttPresentOverlay')).toHaveCount(0);
  await shot(B, 'boy-B-after-Stop-nothing-stays');

  // The PDF is in the boy's My files.
  await B.goto(`${SITE}/class-pointer-prototype/my-files.html`, { waitUntil: 'domcontentloaded' });
  await expect(B.locator('article.mf-item', { hasText: 'Stop Send Marks' }).first()).toBeVisible({ timeout: 60000 });
  await shot(B, 'boy-B-My-files-has-the-PDF');
});
