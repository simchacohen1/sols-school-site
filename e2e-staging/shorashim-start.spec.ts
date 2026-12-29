import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { problems } from '../e2e/helpers/shorashim-layout';
import { openMore, setSource } from './shorashim-nav';
import { reviewDone } from '../e2e/helpers/shorashim-review-cards';
// Shorashim: nobody is stopped by a word check or a level (owner 2026-12-28, issue 1606). A new boy and a boy with saved progress go straight into the class's words on
// every source; review comes first, then new words; nothing saved is lost or paid twice. The teacher has no start level or retake any more.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-start-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), boyOf = (name: string) => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === name);
const newBoy = boyOf('Test Student A1'), oldBoy = boyOf('Test Student A2'), teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !newBoy || !oldBoy || !teacherAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
const A = 'test_student_alef', B = 'test_student_alef2', VIEW = { width: 1366, height: 768 }, SIZES = [{ width: 1093, height: 614 }, { width: 1280, height: 720 }, VIEW];
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const fits = async (p: Page, what: string) => { for (const z of SIZES) { await p.setViewportSize(z); await p.waitForTimeout(400); await expect.poll(() => problems(p), { message: what + ' ' + z.width, timeout: 6000 }).toEqual([]); } };

test('no word check and no level: a new boy and a returning boy go straight into the words, and nothing saved changes', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  const C = tempClass('create', '--name', 'shorashim-start-' + Date.now().toString(36), '--student', A, '--student', B, '--teacher', teacherAccount.uid);   // a new name each time, so nobody has anything saved
  const [c1, c2, c3] = await Promise.all([1, 2, 3].map(() => browser.newContext({ viewport: VIEW }))), a = await c1.newPage(), b = await c2.newPage(), t = await c3.newPage(), errors: string[] = [];
  for (const p of [a, b, t]) { p.setDefaultTimeout(45000); p.on('pageerror', e => errors.push(String(e))); p.on('dialog', d => d.accept().catch(() => undefined)); }
  const bank = JSON.parse(fs.readFileSync('shorashim/revamp/bank.json', 'utf8')), LIST = 'c-startlist' + Date.now().toString(36).slice(-5);
  const mine = (p: Page, id: string, f: string, x: any = null): Promise<any> => p.evaluate(async ([f, x, cls, id]: any) => {
    const w = window as any, db = w.firebase.database(), info = await w.FunTorahStudentClass.resolve(db, id); if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(db, info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'seed') { const m: any = {}; x.forEach((k: string) => { m[k] = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, last: '2026-12-01', masteredOn: '2026-12-01', due: '2026-12-10' }); }); await store.saveWords(m);
      await db.ref(store.paths.student + '/points').set({ total: 800, unlocked: { 'theme:ocean': 1700000000000 } }); await store.saveProfile({ level: 3, start: 3.5, startBy: 'test', placedAt: Date.now() - 86400000, completed: [1.5, 2.5], lastActive: Date.now(), totalActiveSeconds: 600 }); return null; }
    if (f === 'allBut') { const m: any = {}; x.all.forEach((k: string) => { m[k] = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, last: '2026-12-01', masteredOn: '2026-12-01', due: '2099-01-01' }); }); await store.saveWords(m); for (const k of x.not) await store.removeWord(k); return null; }
    return JSON.parse(JSON.stringify(await store.load()));
  }, [f, x, C, id]);
  const signIn = async (p: Page, acct: any) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' }); await p.locator('#studentNameInput').fill(acct.name); await p.locator('#classPinInput').fill(acct.passcode); await p.locator('#studentSignInBtn').click();
    const pick = p.getByRole('button', { name: 'Temp Test ' + C.slice(5) }); await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor(); if (await pick.isVisible()) await pick.click(); await expect(p.locator('#studentBar')).toBeVisible();
  };
  const home = async (p: Page, tag: string, what: string) => { await p.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home'), what + ': straight to Continue Learning').toBeVisible(); await expect(p.locator('#lvlTag')).toHaveText(tag); await expect(p.locator('#v-home')).not.toContainText(/level|word check/i); };
  try {
    setSource(C, 'vocab1'); await signInAdult(t, teacherAccount, SITE); await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + C, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#boysBody tr')).toHaveCount(2, { timeout: 60000 });
    await t.evaluate(async ([cls, id, es]: any) => { const w = window as any; await w.ShorashimStore.writeList(w.firebase.database(), 'b3-2026', cls, id, { name: 'My list', updatedAt: Date.now(), words: Object.fromEntries(es.map((e: any, i: number) => [e.id, { he: e.he, en: e.en, o: i }])) }); }, [C, LIST, bank.entries.slice(300, 320)]);

    // ---- a new boy: no check, and with nothing to review yet his first new word comes at once
    await signIn(a, newBoy); await home(a, '', 'a new boy'); await fits(a, 'home of a new boy'); await shot(a, 'new-boy-first-screen');
    await a.locator('#startBtn').click(); await expect(a.locator('#v-meet, #v-intro').locator('visible=true').first(), 'a new word is taught first').toBeVisible(); await shot(a, 'new-boy-first-word'); await expect(a.locator('#unsureBtn')).toBeHidden();
    for (const [key, tag] of [['c-perek5', 'Perek 5'], [LIST, ''], ['vocab1', '']]) { setSource(C, key); await home(a, tag, 'a new boy on ' + key); }
    const start = await mine(a, A, 'load'); expect((start.profile || {}).start, 'no level is written for him').toBeUndefined(); expect(Number((start.points || {}).total) || 0, 'no stars for only opening').toBe(0);

    // ---- a boy with progress, whose teacher once asked for a retake: straight in, everything as it was, and what is due comes first
    await signIn(b, oldBoy); await home(b, '', 'returning boy'); await mine(b, B, 'seed', bank.entries.slice(0, 10).map((e: any) => e.id)); await home(b, '', 'returning boy, with progress'); const had = await mine(b, B, 'load'), at = await b.locator('#lvlTag').getAttribute('data-level');
    await t.evaluate(async ([cls, id]: any) => { const w = window as any; await w.ShorashimStore.writeTeacherNote(w.firebase.database(), 'b3-2026', cls, id, { retakeAt: Date.now(), updatedAt: Date.now() }); }, [C, B]);
    await home(b, '', 'an old retake note'); await expect(b.locator('#lvlTag'), 'the same place in the words').toHaveAttribute('data-level', at!); await expect(b.locator('#topPts')).toHaveText('⭐ 800'); await expect(b.locator('#tally .mastered')).toHaveAttribute('data-n', '10'); await shot(b, 'returning-boy-home');
    await b.locator('#startBtn').click(); await expect(b.locator('#v-cards'), 'review comes first').toBeVisible(); await shot(b, 'returning-boy-review-first');
    for (const [key, tag] of [['c-perek5', 'Perek 5'], [LIST, ''], ['vocab1', '']]) { setSource(C, key); await home(b, tag, 'returning boy on ' + key); await home(b, tag, 'again'); }
    const now = await mine(b, B, 'load'); expect(now.words, 'every word as it was').toEqual(had.words); expect(now.points, 'no stars lost, and none paid again').toEqual(had.points); expect([now.profile.start, now.profile.startBy, now.profile.placedAt], 'his old level stays in his record').toEqual([had.profile.start, had.profile.startBy, had.profile.placedAt]); expect(now.teacher.retakeAt).toBeGreaterThan(0);

    // ---- the check is his own choice, under More
    await openMore(b); await b.locator('#retestBtn').click(); await expect(b.locator('#v-rintro')).toBeVisible(); await fits(b, 'optional check'); await shot(b, 'optional-check'); await b.locator('#rbackBtn').click(); await expect(b.locator('#v-home')).toBeVisible();

    // ---- the teacher: progress only
    await t.reload({ waitUntil: 'domcontentloaded' }); const row = t.locator('#boysBody tr[data-sid="' + B + '"]'); await expect(row.locator('td').nth(1)).toHaveText('10', { timeout: 60000 }); await expect(t.locator('.startsel, .retake')).toHaveCount(0); await expect(t.locator('#boys')).not.toContainText(/starts at|retake|level/i); await fits(t, 'teacher page'); await shot(t, 'teacher-page');
    // ---- his old starting level hides no word: with everything else mastered, the three words from before it that he never learned come now
    const early = bank.entries.slice(0, 3); await c2.addInitScript(reviewDone); await b.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('shorashimCards:')).forEach(k => localStorage.removeItem(k)));   // today's review cards are done, so new words come next
    await mine(b, B, 'allBut', { all: bank.entries.map((e: any) => e.id), not: early.map((e: any) => e.id) }); await home(b, '', 'everything but three early words'); await expect(b.locator('#tally .learn')).toHaveAttribute('data-n', '3');
    await b.locator('#startBtn').click(); await expect(b.locator('#v-meet, #v-intro').locator('visible=true').first(), 'an early word is taught').toBeVisible(); expect(early.map((e: any) => e.he), 'one of the three').toContain((await b.locator('#meetHe, #v-intro .he').locator('visible=true').first().innerText()).trim()); await shot(b, 'early-word-comes-too');
    expect((await mine(b, B, 'load')).profile.start, 'his old level is still as it was').toBe(had.profile.start);
    expect(errors).toEqual([]);
  } finally {
    for (const c of [c1, c2, c3]) await c.close().catch(() => undefined);
    try { tempClass('delete', C); } catch (e) { console.warn('class delete failed', String(e).slice(0, 200)); }
  }
});
