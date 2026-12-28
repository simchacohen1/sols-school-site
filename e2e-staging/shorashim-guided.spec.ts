import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { setSource } from './shorashim-nav';
import { problems } from '../e2e/helpers/shorashim-layout';
// Shorashim guided redesign, Phase 1 (owner 2026-12-26): simple home, Words I know as review words, the same in a perek, Dictionary, print cards, and the
// teacher page without the booklet week. Old progress stays. Fictional staging accounts and the run's OWN temporary class.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-guided-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const SID = 'test_student_alef2', NAME = 'TEST-SHORASHIM-GUIDED';
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const fits = async (p: Page, what: string) => { await p.waitForTimeout(400); const bad = await problems(p); expect(bad, what).toEqual([]); };

test('guided home, Words I know, Dictionary, print cards; old progress stays', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  try { tempClass('delete', NAME); } catch (_) { /* nothing left over */ }
  const CLASS = tempClass('create', '--name', 'shorashim-guided', '--student', SID, '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), s = await ctx.newPage(), errors: string[] = [];
  // word pictures for this browser only (the owner's own suggestions), so the shared staging picture list is never changed
  const sugg = (await (await fetch(SITE + '/shorashim/revamp/picture-suggestions.json')).json()).words, pics: Record<string, string> = {}; Object.keys(sugg).forEach(id => { if (sugg[id]?.p?.[0]) pics[id] = sugg[id].p[0]; });
  await ctx.addInitScript((given: any) => { let real: any; Object.defineProperty(window, 'ShorashimStore', { configurable: true, get: () => real, set: v => { real = Object.assign({}, v, { readPictures: async () => { const P = (window as any).ShorashimPics, out: any = {}; for (const id of Object.keys(given)) out[id] = { url: P.emojiUrl(given[id]) }; return out; } }); } }); }, pics);
  s.on('pageerror', e => errors.push(String(e)));
  const mine = (f: string, a: any = null): Promise<any> => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id); if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id);
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return null; }
    if (f === 'master') { for (const x of a) await store.saveWord(x, Object.assign(w.ShorashimEngine.newWord('2026-12-01'), { s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 2 }, masteredOn: '2026-12-02', due: '2099-01-01' })); return null; }
    return await store.load();
  }, [f, a, CLASS, SID]);
  const open = async () => { await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  try {
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await s.locator('#studentNameInput').fill(boy!.name); await s.locator('#classPinInput').fill(boy!.passcode); await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 }); if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    setSource(CLASS, 'vocab1'); await open(); await mine('clean');
    const get = async (f: string) => (await fetch(SITE + '/shorashim/revamp/' + f + '?t=' + Date.now())).json(), bank = await get('bank.json'), perakim = await get('perakim.json');
    const old = bank.entries.slice(0, 3).map((e: any) => e.id); await mine('master', old); await open();
    if (await s.locator('#v-pintro').isVisible()) {   // his first time: he starts at the beginning
      await s.locator('#pstartBtn').click();
      for (let i = 0; i < 80 && !(await s.locator('#v-pdone:not(.hidden)').count()); i++) { const u = s.locator('#unsureBtn:not(.hidden)'); if (await u.count()) await u.click({ timeout: 3000 }).catch(() => {}); await s.waitForTimeout(250); }
      await s.locator('#pgoBtn').click(); await expect(s.locator('#v-home')).toBeVisible();
    }
    const before = await mine('load');
    // ---- home
    await expect(s.locator('#startBtn')).toHaveText('Continue Learning'); await expect(s.locator('#tally .mastered')).toHaveAttribute('data-n', '3');
    expect(await s.locator('#v-home').innerText()).not.toMatch(/Level|Test my/); await expect(s.locator('[data-tab="booklet"]')).toHaveCount(0); await expect(s.locator('#solsLink')).toHaveAttribute('href', /sols-shoroshim\/index\.html$/);
    for (const z of [{ width: 1093, height: 614 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }]) { await s.setViewportSize(z); await fits(s, 'home ' + z.width); if (z.width !== 1280) await shot(s, 'home-' + z.width); }
    // ---- Words I know
    await s.locator('#knowBtn').click(); expect(await s.locator('#knowBox').innerText()).not.toMatch(/[a-z]/i); await expect(s.locator('#knowBox img, #knowBox .picemoji')).toHaveCount(0);
    const mark = bank.entries.slice(3, 9).map((e: any) => e.id); for (const id of mark) await s.locator(`#knowBox [data-id="${id}"]`).click();
    await expect(s.locator('#knowBox .ktile.picked')).toHaveCount(6); await fits(s, 'Words I know'); await shot(s, 'words-i-know');
    await expect.poll(async () => Object.values((await mine('load')).words).filter((w: any) => w.src === 'picked').length).toBe(6);
    let now = await mine('load'); mark.forEach((id: string) => expect(now.words[id].s, 'marking never masters').toBe('learning')); old.forEach((id: string) => expect(now.words[id], 'old progress as it was').toEqual(before.words[id])); expect(now.points).toEqual(before.points);
    await s.locator('#knowBack').click(); await expect(s.locator('#tally .review')).toHaveAttribute('data-n', '6'); await shot(s, 'home-6-to-review');
    // ---- the same in a perek, in the order of the perek
    setSource(CLASS, 'c-perek23'); await open(); await expect(s.locator('#lvlTag')).toHaveText('Perek 23');
    await s.locator('#knowBtn').click(); expect(await s.locator('#knowBox .ktile').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.id))).toEqual(perakim.perakim['23']); await fits(s, 'perek 23, Words I know'); await shot(s, 'perek-23-words-i-know'); await s.locator('#knowBack').click();
    // ---- Dictionary: nothing saved, sound only from its button
    now = await mine('load'); await s.evaluate(() => { (window as any).__said = []; document.addEventListener('sols-voice', (e: any) => { (window as any).__said.push(e.detail.text); }); });
    await s.locator('#dictBtn').click(); await expect(s.locator('#dictWhere')).toHaveValue('p23'); await s.locator('#dictWhere').selectOption(''); await expect(s.locator('#dictBox .dictrow')).toHaveCount(60);
    await fits(s, 'Dictionary'); await shot(s, 'dictionary'); await s.locator('#dictFind').fill('house'); await shot(s, 'dictionary-search-house');
    expect(await s.evaluate(() => (window as any).__said)).toEqual([]); await s.locator('#dictBox .dictrow .say').first().click(); await expect.poll(() => s.evaluate(() => (window as any).__said.length)).toBe(1);
    await s.locator('#dictBack').click();
    // ---- print cards: the preview and the real pages
    await s.locator('#printBtn').click(); await s.locator('#prNone').click(); expect(await s.locator('#prWhat option').evaluateAll(l => l.map(x => (x as HTMLOptionElement).value)).then(v => v.filter(x => /^(p\d+|vocab1|booklet|perek)/.test(x))), 'only the perek of his class').toEqual(['p23']); await s.locator('#prWhat').selectOption('p23'); for (let i = 0; i < 11; i++) await s.locator('#prList .prword').nth(i).click();
    await expect(s.locator('#prCount')).toHaveText('11 cards, 2 sheets of paper'); await fits(s, 'Print cards'); await shot(s, 'print-cards-preview');
    await s.evaluate(() => { window.print = () => { (window as any).__printed = true; }; }); await s.locator('#prGo').click(); await expect.poll(() => s.evaluate(() => (window as any).__printed)).toBe(true);
    const pdf = await s.pdf({ preferCSSPageSize: true, printBackground: true, path: path.join(SHOTS, 'print-cards.pdf') }); expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 'front, back, front, back').toBe(4); expect(pdf.toString('latin1')).toMatch(/MediaBox\s*\[\s*0 0 612 792\s*\]/);
    await s.emulateMedia({ media: 'print' }); await s.setViewportSize({ width: 816, height: 1056 });
    expect(await s.locator('#printArea').innerText(), 'no name on the pages').not.toContain(boy!.name);
    expect(await s.evaluate(() => { const ps = Array.from(document.querySelectorAll('#printArea .psheet')), bad: string[] = [], at = (sh: Element) => new Map(Array.from(sh.querySelectorAll('.pc[data-id]')).map(c => { const a = sh.getBoundingClientRect(), r = c.getBoundingClientRect(); return [(c as HTMLElement).dataset.id!, [r.left - a.left, r.top - a.top, a.right - r.right]]; }));
      for (let i = 0; i < ps.length; i += 2) { const f = at(ps[i]), b = at(ps[i + 1]); f.forEach((x, id) => { const y = b.get(id)!; if (!y || Math.abs(x[0] - y[2]) > 1 || Math.abs(x[1] - y[1]) > 1) bad.push(id); }); }
      document.querySelectorAll('#printArea .pc').forEach(c => { if (c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1) bad.push('cut off ' + (c as HTMLElement).dataset.id); }); return bad; }), 'each English is exactly behind its Hebrew').toEqual([]);
    for (const i of [0, 1]) { n += 1; await s.locator('#printArea .psheet').nth(i).screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + (i ? '-printed-back.png' : '-printed-front.png')) }); }
    await s.emulateMedia({ media: null }); await s.setViewportSize({ width: 1366, height: 768 });
    expect((await mine('load')).words, 'the Dictionary and Print cards save nothing').toEqual(now.words);
    await s.locator('#prBack').click(); setSource(CLASS, 'vocab1'); await open(); await s.locator('#moreActs').click(); await expect(s.locator('#v-more')).toBeVisible(); await fits(s, 'More'); await shot(s, 'more'); await s.locator('#moreBack').click();
    // ---- Continue Learning: a word he did not mark
    await s.locator('#startBtn').click(); await expect(s.locator('#v-meet')).toBeVisible({ timeout: 30000 }); const he = (await s.locator('#meetHe').innerText()).trim();
    expect(bank.entries.filter((e: any) => mark.includes(e.id) || old.includes(e.id)).map((e: any) => e.he)).not.toContain(he); await shot(s, 'continue-learning-a-new-word');
    expect(errors).toEqual([]);
    // ---- the teacher's page: no booklet week, a link to SOLS Shoroshim, and his Dictionary and Print cards; a saved week is left alone and is not shown as a list
    const tctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    try {
      const t = await tctx.newPage(); t.on('pageerror', e => errors.push('teacher: ' + e)); await signInAdult(t, teacherAccount, SITE);
      const page = async () => { await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 }); };
      const week = (set: boolean) => t.evaluate(async ([cls, set]: any) => { const w = window as any, db = w.firebase.database(), ws = (w.B3SiteSettings && w.B3SiteSettings.workspaceId) || 'b3-2026', S = w.ShorashimStore, L = w.ShorashimLists; if (set) await S.writeList(db, ws, cls, L.WEEK_ID, L.weekStored(12, true, '2026-12-23')); return JSON.stringify((await S.readAllLists(db, ws, cls))[L.WEEK_ID]); }, [CLASS, set]);
      await page(); const saved = await week(true); await page(); await expect(t.locator('#weekSel')).toBeHidden(); await expect(t.locator('#boysBody tr')).toHaveCount(1);
      await expect(t.locator('#solsLink')).toHaveAttribute('href', '../../sols-shoroshim/teacher.html?class=' + CLASS);
      for (const z of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }]) { await t.setViewportSize(z); await fits(t, 'teacher page ' + z.width); } await shot(t, 'teacher-page');
      await t.locator('#changeList').click(); await expect(t.locator('#mineRows')).not.toContainText(/week/i); await t.locator('#pickCancel').click(); expect(await week(false), 'the saved week is still there').toBe(saved);
      await t.locator('#dictLink').click(); await expect(t.locator('#v-dict')).toBeVisible({ timeout: 45000 }); await shot(t, 'teacher-dictionary');
      await page(); await t.locator('#cardsLink').click(); await expect(t.locator('#v-print')).toBeVisible({ timeout: 45000 }); await t.locator('#prWhat').selectOption('p1'); await t.locator('#prAll').click(); await expect(t.locator('#prGo')).toBeEnabled(); await fits(t, 'teacher print cards'); await shot(t, 'teacher-print-cards');
      expect(errors).toEqual([]);
    } finally { await tctx.close().catch(() => undefined); }
  } finally {
    await mine('clean').catch(e => console.warn('cleanup failed', e)); await ctx.close().catch(() => undefined);
    try { tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
  }
});
