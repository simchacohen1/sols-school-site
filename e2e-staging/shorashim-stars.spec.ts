import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore, setSource } from './shorashim-nav';
// Shorashim stars (owner 2026-12-28: "did boys lose their coins?"). A boy who already has stars and rewards sees and keeps them: after a reload, on every source the
// teacher can choose, on the word-check screen, and when an older tab that was left open earns or saves something after a newer one.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-stars-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boy || !teacherAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const A = 'test_student_alef', VIEW = { width: 1366, height: 768 }, URL = SITE + '/shorashim/revamp/index.html';
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test('a boy keeps his stars and rewards: reload, every source, the word check, and an old tab left open', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  const C = tempClass('create', '--name', 'shorashim-stars-' + Date.now().toString(36),   /* a new name each time: a boy's profile stays behind when a class is deleted, and this needs a boy with no level yet */ '--student', A, '--teacher', teacherAccount.uid);
  const [c1, c2] = await Promise.all([1, 2].map(() => browser.newContext({ viewport: VIEW }))), a = await c1.newPage(), t = await c2.newPage();
  for (const p of [a, t]) { p.setDefaultTimeout(45000); p.on('dialog', d => d.accept().catch(() => undefined)); }
  const bank = JSON.parse(fs.readFileSync('shorashim/revamp/bank.json', 'utf8')), ids: string[] = bank.entries.slice(0, 20).map((e: any) => e.id), LIST = 'c-starlist' + Date.now().toString(36).slice(-5);
  const HAD = 1234, REWARDS = { 'theme:ocean': 1700000000000, 'theme:sunset': 1700000000001 };
  const mine = (f: string, x: any = null): Promise<any> => a.evaluate(async ([f, x, cls, id]: any) => {
    const w = window as any, db = w.firebase.database(), info = await w.FunTorahStudentClass.resolve(db, id); if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(db, info.workspaceId, info.classId, id), E = w.ShorashimEngine, at = db.ref(store.paths.student);
    if (f === 'clean') { for (const k of Object.keys((await store.load()).words || {})) await store.removeWord(k); return null; }
    if (f === 'stars') { await at.child('points').set(x); return null; }
    if (f === 'level') { await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
    if (f === 'words') { const m: any = {}; x.forEach((k: string) => { m[k] = Object.assign(E.newWord('2026-12-01'), { right: { heb_to_meaning: 1 }, last: '2026-12-01' }); }); await store.saveWords(m); return null; }
    return JSON.parse(JSON.stringify(await store.load()));
  }, [f, x, C, A]);
  const load = async (p: Page = a) => { await p.goto(URL, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home').or(p.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const total = async () => Number(((await mine('load')).points || {}).total) || 0;
  const shows = (p: Page, stars: number, what: string) => expect.soft(p.locator('#topPts'), what + ': the stars at the top').toHaveText('⭐ ' + stars);
  // one right answer in a speed run; gives how many stars it was worth
  const answer = async (p: Page) => {
    await openMore(p); await p.locator('#speedBtn').click(); await p.locator('.speedn:not([disabled])').first().click(); await expect(p.locator('#v-speed')).toBeVisible();
    const he = (await p.locator('#speedPrompt .he').innerText()).trim(), right = bank.entries.filter((e: any) => e.he === he).map((e: any) => e.id), shown = await p.locator('#speedChoices .choice').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.id!));
    const was = Number((await p.locator('#topPts').innerText()).replace(/\D/g, '')); await p.locator('#speedChoices .choice[data-id="' + shown.find(x => right.includes(x)) + '"]').click();
    await expect.poll(async () => Number((await p.locator('#topPts').innerText()).replace(/\D/g, ''))).toBeGreaterThan(was);
    const won = Number((await p.locator('#topPts').innerText()).replace(/\D/g, '')) - was; await p.waitForTimeout(1500); await p.locator('#speedStop').click(); await p.locator('#speedHome').click(); await expect(p.locator('#v-home')).toBeVisible(); await p.waitForTimeout(1000); return won;
  };
  try {
    setSource(C, 'vocab1');
    await a.goto(SITE + '/', { waitUntil: 'domcontentloaded' }); await a.locator('#studentNameInput').fill(boy!.name); await a.locator('#classPinInput').fill(boy!.passcode); await a.locator('#studentSignInBtn').click();
    const pick = a.getByRole('button', { name: 'Temp Test ' + C.slice(5) }); await pick.or(a.locator('#studentBar:not(.hidden)')).first().waitFor(); if (await pick.isVisible()) await pick.click(); await expect(a.locator('#studentBar')).toBeVisible();
    await load(); await mine('clean'); await mine('stars', { total: HAD, unlocked: REWARDS }); await mine('words', ids);

    // ---- a boy who never had a level: he is on the booklet, then his teacher chooses the regular path
    setSource(C, 'booklet'); await load(); await shows(a, HAD, 'booklet');
    setSource(C, 'vocab1'); await load(); await expect(a.locator('#v-pintro'), 'a boy with no level gets the word check').toBeVisible(); console.log('BOY WITH NO LEVEL SEES: ' + (await a.locator('#v-pintro').isVisible() ? 'word check' : 'home') + ', ' + await a.locator('#topPts').innerText()); await shows(a, HAD, 'the first screen on the regular path'); await shot(a, 'no-level-yet-first-screen');
    expect.soft(await total(), 'saved, after that screen').toBe(HAD);

    // ---- reload, and every source the teacher can choose
    await mine('level'); await load(); await shows(a, HAD, 'regular path'); await a.reload(); await expect(a.locator('#v-home')).toBeVisible(); await shows(a, HAD, 'after a reload');
    await openMore(a); await a.locator('#rewardsBtn').click(); await expect.soft(a.locator('#rwPts')).toHaveText('⭐ ' + HAD + ' points'); for (const k of ['ocean', 'sunset']) await expect.soft(a.locator('#rwThemes [data-theme="' + k + '"]'), k + ' is still his').toBeEnabled(); await shot(a, 'rewards-under-more');
    await signInAdult(t, teacherAccount, SITE); await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + C, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await t.locator('#changeList').click(); await t.locator('#perekGrid .pk').nth(4).click(); await t.locator('#pickUse').click(); await expect(t.locator('#listName')).toContainText('Perek 5', { timeout: 30000 });
    await load(); await expect(a.locator('#lvlTag')).toHaveText('Perek 5'); await shows(a, HAD, 'the teacher chose Perek 5');
    await t.evaluate(async ([cls, id, es]: any) => { const w = window as any; await w.ShorashimStore.writeList(w.firebase.database(), 'b3-2026', cls, id, { name: 'My list', updatedAt: Date.now(), words: Object.fromEntries(es.map((e: any, i: number) => [e.id, { he: e.he, en: e.en, o: i }])) }); }, [C, LIST, bank.entries.slice(0, 20)]);
    for (const [key, what] of [[LIST, "the teacher's own list"], ['booklet', 'booklet again'], ['vocab1', 'regular path again']]) { setSource(C, key); await load(); await shows(a, HAD, what); }
    let d = await mine('load'); expect.soft(d.points.total, 'saved, after every source').toBe(HAD); expect.soft(d.points.unlocked, 'rewards, after every source').toMatchObject(REWARDS);

    // ---- a tab left open: tab 1 stays at the old number, tab 2 earns, then tab 1 answers one question
    await load(); const opened = c1.waitForEvent('page'); await a.evaluate(u => { window.open(u); }, URL); const b = await opened; b.setDefaultTimeout(45000); await expect(b.locator('#v-home')).toBeVisible(); await shows(b, HAD, 'the second tab');
    await mine('stars', { total: HAD + 500, unlocked: REWARDS });   // 500 more on another computer, after both tabs opened
    const w2 = await answer(b); const mid = await total(); console.log('TAB 2: had ' + (HAD + 500) + ', earned ' + w2 + ', saved ' + mid); expect.soft(mid, 'a tab opened before the 500 keeps them').toBe(HAD + 500 + w2);
    const w1 = await answer(a); const end = await total(); console.log('OLD TAB: had ' + mid + ', earned ' + w1 + ', saved ' + end); expect.soft(end, 'the old tab adds to what is saved').toBe(HAD + 500 + w2 + w1);
    d = await mine('load'); expect.soft(d.points.unlocked, 'rewards at the end').toMatchObject(REWARDS);
    await load(); await shows(a, HAD + 500 + w2 + w1, 'everything he earned, after a reload'); await shot(a, 'after-both-tabs');
  } finally {
    try { setSource(C, 'vocab1'); await load(); await mine('clean'); } catch (e) { console.warn('cleanup failed', String(e).slice(0, 200)); }
    for (const c of [c1, c2]) await c.close().catch(() => undefined);
    try { tempClass('delete', C); } catch (e) { console.warn('class delete failed', String(e).slice(0, 200)); }
  }
});
