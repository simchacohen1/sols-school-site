import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
// Shorashim (new page), owner 2026-12-15: the main path goes on after Vocab 1 (Vocab 2 and 3, 70 levels); the Booklet and Perek tabs open the
// 3rd grade booklet and Perek 18 / 19 lists; every word has a suggested picture the OWNER approves or replaces on pictures.html, and a boy
// sees a word's picture (Meet screen, cards) only once it is approved.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-pictures-tabs-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boyA2 = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
const STUDENTS = ['test_student_alef2'];   // A2: the other Shorashim specs use A1 (a run may share one class)
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: the page must not scroll down (${r.h} > ${r.ih})`).toBeLessThanOrEqual(r.ih + 1);
  expect(r.w, `${what}: the page must not scroll sideways`).toBeLessThanOrEqual(r.iw + 1);
};
const overlaps = (p: Page) => p.evaluate(() => {
  const els = Array.from(document.querySelectorAll('button, select, input, .tab, .p2card, .p2en, .p2he, .p2note, .chip, h1, .status')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden');
  }) as HTMLElement[];
  const bad: string[] = [];
  // a card scrolled out of the words box is not on screen: only its visible part counts
  const seen = (e: HTMLElement) => { const r = e.getBoundingClientRect(), g = e.closest('.p2grid')?.getBoundingClientRect(); return { left: r.left, right: r.right, top: g ? Math.max(r.top, g.top) : r.top, bottom: g ? Math.min(r.bottom, g.bottom) : r.bottom }; };
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    const x = seen(a), y = seen(b);
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 1 && h > 1) bad.push((a.className || a.tagName) + ' / ' + (b.className || b.tagName));
  }
  return bad;
});
async function signInBoy(p: Page, acct: { name: string; passcode: string }, cls: string) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(acct.name);
  await p.locator('#classPinInput').fill(acct.passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + cls.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test('main path to level 70, Booklet and Perek tabs, owner approves and replaces pictures, a boy sees only approved ones', async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-PICS'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-pics', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const sCtx = await browser.newContext({ viewport: view }), ownerCtx = await browser.newContext({ viewport: view });
  const bank = await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json();
  const sug = await (await fetch(SITE + '/shorashim/revamp/picture-suggestions.json?v=' + Date.now())).json();
  expect(bank.levels.length, 'the main path has 70 levels').toBe(70);
  expect(bank.entries.length).toBe(688);
  const lv25 = bank.levels[24].ids as string[];
  const house = bank.entries.find((e: any) => e.en === 'House');
  const sent = bank.entries.find((e: any) => e.en === 'Sent');
  expect(house && sent).toBeTruthy();
  const touched = Array.from(new Set([...lv25, house.id, sent.id]));
  const ownerDb = async (fn: string, args: any) => {
    const o = await ownerCtx.newPage();
    try {
      await signInAdult(o, ownerAccount, SITE);
      await o.goto(SITE + '/', { waitUntil: 'load' });
      await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
      await o.waitForTimeout(1000);
      return await o.evaluate(async ([f, a]: any) => {
        const db = (window as any).firebase.database(), P = (x: string) => db.ref(x);
        if (f === 'clean') { for (const id of a.ids) await P(`shorashimPath/b3-2026/${a.cls}/students/${id}`).remove().catch(() => undefined); for (const w of a.words) { await P('shorashimPictures/approved/' + w).remove().catch(() => undefined); await P('shorashimPictures/proposed/' + w).remove().catch(() => undefined); } }
        if (f === 'startAt') await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}/teacher`).set({ startLevel: a.level, updatedAt: Date.now() });   // as the teacher page does
        if (f === 'whoami') return String((window as any).firebase.auth().currentUser?.email || 'none');
        if (f === 'approve') for (const [w, url] of Object.entries(a)) await P('shorashimPictures/approved/' + w).set({ url, at: Date.now() });
        if (f === 'approved') return JSON.stringify((await P('shorashimPictures/approved/' + a.word).once('value')).val());
        return 'ok';
      }, [fn, args]);
    } finally { await o.close(); }
  };
  const o0 = await ownerCtx.newPage(); await signInAdult(o0, ownerAccount, SITE); await o0.close();
  const clean = () => ownerDb('clean', { cls: CLASS, ids: STUDENTS, words: touched }).catch(e => console.warn('cleanup failed', e));
  await clean();
  try {
    // ---- the owner picture page: each word with its suggested picture, 12 to a page, Approve / Replace
    const o = await ownerCtx.newPage();
    o.on('dialog', d => d.accept().catch(() => undefined));
    await o.goto(`${SITE}/shorashim/revamp/pictures.html`, { waitUntil: 'domcontentloaded' });
    await expect(o.locator('#p-body')).toBeVisible({ timeout: 60000 });
    await expect(o.locator('.p2card')).toHaveCount(12);
    await expect(o.locator('.p2card .picemoji').first()).toBeVisible();
    await expect(o.locator('#pList option')).toHaveCount(4);
    await expect(o.locator('#pCount')).toContainText('of 1101 words have an approved picture');
    await noScroll(o, 'owner pictures page'); expect(await overlaps(o), 'nothing overlaps on the owner page').toEqual([]);
    await shot(o, 'owner-pictures-page-each-word-with-its-picture');
    for (const size of [{ width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
      await o.setViewportSize(size); await o.waitForTimeout(1000);   // the Report a bug button moves to its free spot just after a resize
      await expect.poll(() => overlaps(o), { message: `nothing overlaps on the owner page at ${size.width}x${size.height}`, timeout: 6000 }).toEqual([]);
      await shot(o, `owner-pictures-page-${size.width}x${size.height}`);
    }
    await o.setViewportSize(view);
    expect(await o.evaluate(() => { const g = document.querySelector('#pGrid')!; return g.scrollHeight - g.clientHeight; }), 'all 12 words fit at 1366x768').toBeLessThanOrEqual(1);
    await o.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(o.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await noScroll(o, 'teacher page'); expect(await overlaps(o), 'nothing overlaps on the teacher page').toEqual([]);
    await shot(o, 'owner-teacher-page-link-to-pictures');
    await o.locator('#picLink').click();
    await expect(o.locator('.p2card')).toHaveCount(12, { timeout: 60000 });
    // House: approve the suggested house
    await o.locator('#pSearch').fill('House');
    const hCard = o.locator(`.p2card[data-id="${house.id}"]`);
    await expect(hCard.locator('.picemoji')).toHaveText(sug.words[house.id].p[0]);
    await shot(o, 'owner-house-word-shows-a-house');
    await hCard.getByRole('button', { name: 'Approve' }).click();
    await expect(o.locator('#status')).toContainText('Approved');
    await o.locator('[data-show="ok"]').click();
    await expect(o.locator(`.p2card[data-id="${house.id}"]`)).toContainText('Approved');
    expect(JSON.parse(await ownerDb('approved', { word: house.id }) as string).url).toContain('/shorashim/revamp/pics/emoji/');
    // Sent: Replace with the second suggestion, then approve it
    await o.locator('[data-show="all"]').click();
    await o.locator('#pSearch').fill('Sent');
    const sCard = o.locator(`.p2card[data-id="${sent.id}"]`);
    await sCard.getByRole('button', { name: 'Replace' }).click();
    await expect(o.locator('#pDlg')).toBeVisible();
    await expect(o.locator('#pAlts .p2alt')).toHaveCount(sug.words[sent.id].p.length);
    await o.locator('#pAlts .p2alt').nth(1).click();
    await shot(o, 'owner-replace-picture-choices');
    await o.locator('#pUse').click();
    await expect(o.locator('#pDlg')).toBeHidden();
    await expect(sCard.locator('.picemoji')).toHaveText(sug.words[sent.id].p[1]);
    await sCard.getByRole('button', { name: 'Approve' }).click();
    await expect(sCard).toContainText('Approved');
    await shot(o, 'owner-replaced-picture-approved');
    await o.close();

    // ---- a boy: starts at level 25 (the first level of Vocab 2); the level-25 words get their pictures approved
    const approveAll: Record<string, string> = {};
    for (const id of lv25) approveAll[id] = 'https://funtorahtools.com/shorashim/revamp/pics/emoji/' + Array.from(sug.words[id].p[0] as string).map(c => c.codePointAt(0)!.toString(16)).join('-');
    await ownerDb('approve', approveAll);
    await ownerDb('startAt', { cls: CLASS, id: STUDENTS[0], level: 25 });
    const s = await sCtx.newPage();
    await signInBoy(s, boyA2!, CLASS);
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await expect(s.locator('#lvlTag')).toHaveText('Level 25');
    await expect(s.locator('#tiles .tile')).toHaveCount(10);
    await expect(s.locator('.tab.on')).toHaveText('My Path');
    await noScroll(s, 'boy home level 25'); await shot(s, 'boy-my-path-level-25-vocab-2-words');
    // Booklet tab: the booklet roots, from level 1
    await s.locator('.tab[data-tab="booklet"]').click();
    await expect(s.locator('.tab.on')).toContainText('Booklet');
    await expect(s.locator('#lvlTag')).toHaveText('Level 1');
    await expect(s.locator('#tiles .tile .he').first()).toHaveText('א.כ.ל');
    await noScroll(s, 'booklet tab'); expect(await overlaps(s), 'nothing overlaps on the tabs').toEqual([]);
    await shot(s, 'boy-booklet-tab-3rd-grade-booklet-roots');
    // Perek tab: Perek 18 first, 19 on its button
    await s.locator('.tab[data-tab="perek"]').click();
    await expect(s.locator('#perekPick')).toBeVisible();
    await expect(s.locator('#perekPick [data-perek="18"]')).toHaveClass(/on/);
    await shot(s, 'boy-perek-tab-perek-18');
    await s.locator('#perekPick [data-perek="19"]').click();
    await expect(s.locator('#perekPick [data-perek="19"]')).toHaveClass(/on/);
    await noScroll(s, 'perek 19'); expect(await overlaps(s), 'nothing overlaps with the Perek buttons').toEqual([]);
    await shot(s, 'boy-perek-tab-perek-19');
    // back to My Path: still level 25
    await s.locator('.tab[data-tab="vocab1"]').click();
    await expect(s.locator('#lvlTag')).toHaveText('Level 25');
    await expect(s.locator('#perekPick')).toBeHidden();
    // play: the first new word is met on the Meet screen, with its approved picture
    await s.locator('#startBtn').click();
    await expect(s.locator('#v-meet')).toBeVisible({ timeout: 30000 });
    await expect(s.locator('#meetPic .picemoji')).toBeVisible();
    await noScroll(s, 'meet screen'); await shot(s, 'boy-meet-screen-with-approved-picture');
  } finally {
    await clean();
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([sCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});

test('a word with no approved picture shows none to a boy (the suggestions file is never read on the boy page)', async () => {
  test.skip(!SITE, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW');
  const html = await (await fetch(SITE + '/shorashim/revamp/index.html')).text();
  const app = await (await fetch(SITE + '/shorashim/revamp/app.js?v=' + Date.now())).text();
  expect(html + app).not.toContain('picture-suggestions');
});
