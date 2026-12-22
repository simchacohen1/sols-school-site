import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials } from './staging-common';
// Shorashim Perakim (owner 2026-12-21): one Perakim button, he picks a perek of Bereishis and practices our words that are in it, on the same cards and
// progress as My Path. My Path stays the default.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-perakim-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boyA2 = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA2 || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
const STUDENTS = ['test_student_alef2'];   // A2: the other Shorashim specs use A1 (a run may share one class)
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: the page must not scroll down (${r.h} > ${r.ih})`).toBeLessThanOrEqual(r.ih + 1);
  expect(r.w, `${what}: the page must not scroll sideways`).toBeLessThanOrEqual(r.iw + 1);
};
const overlaps = (p: Page) => p.evaluate(() => {
  const els = Array.from(document.querySelectorAll('button, a, select, input, h1, h2, .knowhelp, .status')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden');
  }) as HTMLElement[];
  const bad: string[] = [];
  // only the visible part counts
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

test('Perakim: pick a perek, practice its words, one progress with My Path', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-PERAKIM'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-perakim', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const data = await (await fetch(SITE + '/shorashim/revamp/perakim.json?v=' + Date.now())).json();
  expect(data.perakim['23'].length).toBe(74);
  const s = await ctx.newPage(), errors: string[] = [];
  s.on('pageerror', e => errors.push(String(e)));
  // his own saved words, written and read by his own sign-in, the way the page does it
  const mine = (fn: string, arg: any = null) => s.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, info = await w.FunTorahStudentClass.resolve(w.firebase.database(), id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(w.firebase.database(), info.workspaceId, info.classId, id);
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return 'ok'; }
    if (f === 'master') { for (const x of a) await store.saveWord(x, Object.assign(w.ShorashimEngine.newWord('2026-12-01'), { s: 'mastered' })); return 'ok'; }
    return JSON.stringify((await store.load()).words || {});
  }, [fn, arg, CLASS, STUDENTS[0]]);
  const open = async () => {
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 });
  };
  const tab = s.locator('.tab[data-tab="perek"]');
  try {
    await signInBoy(s, boyA2!, CLASS);
    await open();
    await mine('clean');
    // two words of perek 23 already mastered: one on My Path (house of the main bank), one only on its Booklet card
    const onPath = data.perakim['23'].find((id: string) => id.startsWith('cv-') && !data.words[id].same);
    const twin = data.perakim['23'].find((id: string) => id.startsWith('cv-') && (data.words[id].same || []).some((x: string) => x.startsWith('bk-')));
    const twinBk = data.words[twin].same.find((x: string) => x.startsWith('bk-'));
    await mine('master', [onPath, twinBk]);
    await open();
    await expect(s.locator('.tab.on')).toHaveText('My Path');   // the default
    await expect(tab).toHaveCount(1); await expect(tab).toContainText('Perakim');
    await shot(s, 'my-path-is-the-default-with-one-perakim-button');

    // ---- all 50 perakim on one screen, at every size
    await tab.click();
    await expect(s.locator('#perakimBox .pkb')).toHaveCount(50);
    const p23 = s.locator('#perakimBox [data-perek="23"]');
    await expect(p23).toHaveAttribute('aria-label', 'Perek 23, 2 of 74 words mastered');
    for (const size of [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 650 }, { width: 1024, height: 768 }]) {
      await s.setViewportSize(size); await s.waitForTimeout(1000);
      const what = `perakim ${size.width}x${size.height}`;
      await noScroll(s, what); await expect.poll(() => overlaps(s), { message: 'nothing overlaps: ' + what, timeout: 6000 }).toEqual([]);
      expect(await s.evaluate(() => { const c = document.querySelector('.perakimcard')!.getBoundingClientRect(); return Array.from(document.querySelectorAll('.pkb')).filter((b: any) => { const r = b.getBoundingClientRect(); return r.bottom > Math.min(c.bottom, innerHeight) + 1 || r.right > c.right + 1 || b.scrollWidth > b.clientWidth + 1 || r.height < 34; }).length; }), what + ': every perek is whole').toBe(0);
      await shot(s, `pick-a-perek-${size.width}x${size.height}`);
    }
    await s.setViewportSize({ width: 1366, height: 768 });
    await s.locator('#perakimBack').click(); await expect(p23).toBeHidden();
    await tab.click();

    // ---- perek 23: its words only
    await p23.click();
    await expect(s.locator('#v-home')).toBeVisible();
    await expect(s.locator('.tab.on')).toContainText('Perakim: 23');
    await expect(s.locator('#lvlTag')).toHaveText('Level 1');
    expect(await s.locator('#tiles .tile[data-id]').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.id))).toEqual(data.perakim['23'].slice(0, 10));
    await noScroll(s, 'perek 23'); expect(await overlaps(s), 'nothing overlaps in perek 23').toEqual([]);
    await shot(s, 'perek-23-its-own-words');
    await s.locator('#knowBtn').click(); await expect(s.locator('#v-know')).toBeVisible(); await shot(s, 'perek-23-words-by-level'); await s.locator('#knowBack').click();

    // ---- he plays: the new word he meets is one of perek 23 and is saved on the same card My Path uses
    await s.locator('#startBtn').click();
    await expect(s.locator('#v-meet')).toBeVisible({ timeout: 30000 });
    await shot(s, 'perek-23-first-new-word');
    await tab.click(); await expect(s.locator('#v-perakim')).toBeHidden();   // not in the middle of a round
    await s.locator('#v-meet button.primary').first().click();
    await expect.poll(async () => Object.keys(JSON.parse(await mine('words'))).length, { timeout: 20000 }).toBeGreaterThan(2);
    const saved = Object.keys(JSON.parse(await mine('words'))).filter(id => id !== onPath && id !== twinBk);
    for (const id of saved) expect(data.perakim['23'], id + ' is a word of perek 23').toContain(id);
    expect(saved, 'looking at a perek never copies the twin card').not.toContain(twin);

    // ---- after a reload: My Path first, his perek marked, the new word still there
    await open();
    await expect(s.locator('.tab.on')).toHaveText('My Path');
    await tab.click(); await expect(p23).toHaveClass(/last/);
    await expect(p23).toHaveAttribute('aria-label', 'Perek 23, 2 of 74 words mastered');
    await s.locator('#perakimBox [data-perek="50"]').click();
    await expect(s.locator('.tab.on')).toContainText('Perakim: 50');
    await shot(s, 'perek-50');
    await s.locator('.tab[data-tab="booklet"]').click(); await expect(s.locator('.tab.on')).toContainText('Booklet');
    await s.locator('.tab[data-tab="vocab1"]').click(); await expect(s.locator('.tab.on')).toHaveText('My Path');
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    await mine('clean').catch(e => console.warn('cleanup failed', e));
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await ctx.close().catch(() => undefined);
  }
});
