import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { setSource } from './shorashim-nav';
import { problems } from '../e2e/helpers/shorashim-layout';

// Real approved artwork (not the emoji suggestions) in the Dictionary and on printed cards. The fixture is given to this test's own browsers
// only: the shared staging picture list, and every approval, stays as it is. Fictional boy and teacher, own temporary class.
//   DRAWN  = our own drawings with the exact addresses the owner approved for these words (loaded from the site the page is on)
//   UPLOAD = an address of the kind an uploaded picture has (another site); answered here with a drawing, so no private address is kept in this file
//   BROKEN = an approved address whose file is gone; every other word has no approved picture and must show none
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-approved-artwork-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const SID = 'test_student_alef2', NAME = 'TEST-SHORASHIM-ARTWORK';
const DRAWN: Record<string, string> = JSON.parse(fs.readFileSync(path.join('e2e-staging', 'fixtures', 'shorashim-approved-drawings.json'), 'utf8'));
const HOST = 'https://firebasestorage.googleapis.com/v0/b/e2e-fixture-only/o/';
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const fits = async (p: Page, what: string) => { await p.waitForTimeout(400); expect(await problems(p), what).toEqual([]); };

test('approved artwork loads in the Dictionary and prints on the cards; the weekly booklet link works', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const data = JSON.parse(fs.readFileSync('shorashim/revamp/perakim.json', 'utf8')), words = data.words, perek: string[] = data.perakim['24'], drawn = Object.keys(DRAWN), others = perek.filter(id => !drawn.includes(id));
  const upload = others.slice(0, 2), broken = others[2], bare = others.slice(3, 6), pics: Record<string, { url: string; at: number }> = {};
  drawn.forEach(id => { expect(perek).toContain(id); pics[id] = { url: DRAWN[id], at: 1 }; }); upload.forEach((id, i) => { pics[id] = { url: HOST + 'upload-' + i + '.webp?alt=media', at: 1 }; }); pics[broken] = { url: HOST + 'gone.webp?alt=media', at: 1 };
  try { tempClass('delete', NAME); } catch (_) { /* nothing left over */ }
  const CLASS = tempClass('create', '--name', 'shorashim-artwork', '--student', SID, '--teacher', teacherAccount.uid), errors: string[] = [];
  const context = async () => {
    const c = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await c.addInitScript((given: any) => { let real: any; Object.defineProperty(window, 'ShorashimStore', { configurable: true, get: () => real, set: v => { real = Object.assign({}, v, { readPictures: async () => given }); } }); }, pics);
    await c.route(HOST + '**', r => /upload-/.test(r.request().url()) ? r.fulfill({ contentType: 'image/webp', body: fs.readFileSync('shorashim/revamp/pics/' + (/upload-0/.test(r.request().url()) ? 'vocab-belt.webp' : 'vocab-calf.webp')) }) : r.fulfill({ status: 404, body: '' }));
    return c;
  };
  const ctx = await context(), tctx = await context(), s = await ctx.newPage(), t = await tctx.newPage(); for (const p of [s, t]) p.on('pageerror', e => errors.push(String(e)));
  // every picture in a box: the word, whether it really loaded, and whether it is inside its own space
  const imgs = (p: Page, box: string) => p.evaluate(b => Array.from(document.querySelectorAll(b + ' img')).map((i: any) => { const r = i.getBoundingClientRect(), h = i.parentElement.closest('.ppic, .wpic').getBoundingClientRect(); return { id: i.closest('[data-id]').dataset.id, ok: i.complete && i.naturalWidth > 20, src: i.currentSrc || i.src, inside: r.left >= h.left - 1 && r.right <= h.right + 1 && r.top >= h.top - 1 && r.bottom <= h.bottom + 1 }; }), box);
  const good = drawn.concat(upload).sort();
  const right = (list: any[], what: string) => { expect(list.filter(x => x.ok).map(x => x.id).sort(), what).toEqual(good); expect(list.filter(x => !x.ok).map(x => x.id), what + ': a missing file leaves just the word, no broken-picture box').toEqual([]); expect(list.filter(x => x.ok && !x.inside), what + ': inside its space').toEqual([]);
    for (const x of list.filter(y => drawn.includes(y.id))) expect(x.src, 'the approved drawing of this word').toBe(SITE + '/shorashim/revamp/pics/' + DRAWN[x.id].split('/').pop()); };
  const printIt = async (p: Page, who: string) => {
    await expect(p.locator('#v-print')).toBeVisible({ timeout: 45000 }); await p.locator('#prNone').click(); await p.locator('#prWhat').selectOption('p24');
    for (const id of drawn.concat(upload, broken, bare)) { await p.locator('#prFind').fill(words[id].en); await p.locator(`#prList .prword[data-id="${id}"]`).click(); }
    await p.locator('#prFind').fill('');
    await expect(p.locator('#prCount')).toHaveText('15 cards, 2 sheets of paper'); await fits(p, who + ' print cards'); await shot(p, who + '-print-preview');
    // at the moment the browser is told to print, every picture must already be there
    await p.evaluate(() => { window.print = () => { (window as any).__atPrint = Array.from(document.querySelectorAll('#printArea img')).map((i: any) => [i.closest('[data-id]').dataset.id, i.complete && i.naturalWidth > 20]); }; });
    await p.locator('#prGo').click(); await expect.poll(() => p.evaluate(() => !!(window as any).__atPrint), { timeout: 15000 }).toBe(true);
    expect((await p.evaluate(() => (window as any).__atPrint)).filter((x: any) => x[1]).map((x: any) => x[0]).sort(), who + ': loaded before printing').toEqual(good);
    const pdf = (await p.pdf({ preferCSSPageSize: true, printBackground: true, path: path.join(SHOTS, who + '-approved-artwork-cards.pdf') })).toString('latin1');
    expect((pdf.match(/\/Type\s*\/Page\b/g) || []).length).toBe(4); expect(pdf).toMatch(/MediaBox\s*\[\s*0 0 612 792\s*\]/); expect((pdf.match(/\/Subtype\s*\/Image\b/g) || []).length, 'the artwork is in the printed file').toBeGreaterThanOrEqual(good.length);
    await p.emulateMedia({ media: 'print' }); await p.setViewportSize({ width: 816, height: 1056 });
    right(await imgs(p, '#printArea'), who + ' printed'); await expect(p.locator('#printArea .picemoji')).toHaveCount(0);
    for (const id of [...bare, broken]) await expect(p.locator(`#printArea .side-front .pc[data-id="${id}"]`), 'no picture, no stand-in').toHaveClass(/nopic/);
    expect(await p.evaluate(() => Array.from(document.querySelectorAll('#printArea .pc')).filter(c => c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1).length), 'nothing cut off').toBe(0);
    for (const i of [0, 1, 2]) { n += 1; await p.locator('#printArea .psheet').nth(i).screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + who + '-printed-page-' + (i + 1) + '.png') }); }
    await p.emulateMedia({ media: null }); await p.setViewportSize({ width: 1366, height: 768 });
  };
  try {
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' }); await s.locator('#studentNameInput').fill(boy!.name); await s.locator('#classPinInput').fill(boy!.passcode); await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) }); await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 }); if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 });
    if (await s.locator('#v-pintro').isVisible()) { await s.locator('#pstartBtn').click(); for (let i = 0; i < 80 && !(await s.locator('#v-pdone:not(.hidden)').count()); i++) { const u = s.locator('#unsureBtn:not(.hidden)'); if (await u.count()) await u.click({ timeout: 3000 }).catch(() => {}); await s.waitForTimeout(250); } await s.locator('#pgoBtn').click(); await expect(s.locator('#v-home')).toBeVisible(); }
    // ---- the Dictionary
    await s.locator('#dictBtn').click(); await s.locator('#dictWhere').selectOption('p24'); const box = s.locator('#dictBox');
    for (let i = 0; i < 6 && await s.locator('#dictMore').count(); i++) await s.locator('#dictMore').click();
    for (const id of drawn.concat(upload, broken)) await box.locator(`.dictrow[data-id="${id}"]`).scrollIntoViewIfNeeded();
    await expect.poll(async () => (await imgs(s, '#dictBox')).filter(x => x.ok).length, { timeout: 15000 }).toBe(good.length); right(await imgs(s, '#dictBox'), 'Dictionary');
    await expect(box.locator('.picemoji')).toHaveCount(0); for (const id of [...bare, broken]) await expect(box.locator(`.dictrow[data-id="${id}"] .wpic`)).toHaveClass(/none/);
    await box.locator(`.dictrow[data-id="${drawn[3]}"]`).scrollIntoViewIfNeeded(); await fits(s, 'Dictionary'); await shot(s, 'boy-dictionary'); await s.locator('#dictBack').click();
    // ---- printed cards, for the boy and for his teacher
    // a boy prints only his class's words, so his teacher chooses perek 24 first (owner 2026-12-28)
    setSource(CLASS, 'c-perek24'); await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 }); await expect(s.locator('#lvlTag')).toHaveText('Perek 24');
    await s.locator('#printBtn').click(); await printIt(s, 'boy');
    await signInAdult(t, teacherAccount, SITE); await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 }); await t.locator('#cardsLink').click(); await printIt(t, 'teacher');
    // ---- the weekly booklet link really opens SOLS Shoroshim (a closed class sees its lock message there)
    await s.locator('#prBack').click(); await s.locator('#solsLink').click(); await s.waitForURL(/\/sols-shoroshim\//, { timeout: 30000 }); await expect(s.locator('body')).toContainText(/Shoroshim|closed|open/i); await s.waitForTimeout(3000); await shot(s, 'boy-weekly-booklet-opens-sols-shoroshim');
    expect(errors).toEqual([]);
  } finally {
    await ctx.close().catch(() => undefined); await tctx.close().catch(() => undefined);
    try { tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
  }
});
