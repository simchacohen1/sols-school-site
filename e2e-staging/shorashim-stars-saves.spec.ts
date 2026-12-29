import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials } from './staging-common';
import { openMore, setSource } from './shorashim-nav';
// Shorashim stars, the hard cases (review 2026-12-28 on PR 1609): a page of the REAL version from before the fix left open next to the new one, a save that is slow, refused,
// or counted while its answer gets lost, two tabs at the same moment, and a tab closed right after an answer. No star lost or counted twice, never negative or NaN.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-stars-saves-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boy || !teacherAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const A = 'test_student_alef', URL = SITE + '/shorashim/revamp/index.html';
const BEFORE = '163100cda';   // the version that was live before the fix
const oldFile = (f: string) => execFileSync('git', ['show', BEFORE + ':shorashim/revamp/' + f], { encoding: 'utf8', maxBuffer: 1 << 26 });

/* The boy's connection to the database, with a switch for what happens to his star saves. */
type Net = { mode: '' | 'hold' | 'refuse' | 'loseAnswer'; held: (() => void)[]; hits: number };
async function wire(c: BrowserContext, net: Net) {
  await c.routeWebSocket(/firebaseio\.com|firebasedatabase\.app/, ws => {
    const server = ws.connectToServer(), lost = new Set<number>();
    ws.onMessage(m => {
      const s = String(m), put = net.mode && /"a":"[pm]"/.test(s) && /\/students\/[^"]+\/points"/.test(s) ? JSON.parse(s).d : null;
      if (!put) return server.send(m);
      net.hits++;
      if (net.mode === 'hold') { net.held.push(() => server.send(m)); return; }
      if (net.mode === 'refuse') { ws.send(JSON.stringify({ t: 'd', d: { r: put.r, b: { s: 'permission_denied', d: 'Permission denied' } } })); return; }
      lost.add(put.r); server.send(m);
    });
    server.onMessage(m => {
      const s = String(m), r = lost.size && /^\{"t":"d","d":\{"r":(\d+)/.exec(s);
      if (r && lost.has(Number(r[1]))) {
        if (/"s":"datastale"/.test(s)) { lost.delete(Number(r[1])); return ws.send(m); }   // not counted: the page asks again
        net.mode = ''; ws.close(); server.close(); return;   // counted, and the Wi-Fi drops before the answer arrives
      }
      ws.send(m);
    });
  });
}

test('stars: a page from before the fix, slow, refused and lost saves, two tabs at once, a closed tab', async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const C = tempClass('create', '--name', 'shorashim-saves-' + Date.now().toString(36), '--student', A, '--teacher', teacherAccount.uid);
  const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }), net: Net = { mode: '', held: [], hits: 0 }; await wire(c, net);
  const a = await c.newPage(); a.setDefaultTimeout(45000);
  const bank = JSON.parse(fs.readFileSync('shorashim/revamp/bank.json', 'utf8')), ids: string[] = bank.entries.slice(0, 20).map((e: any) => e.id), HAD = 1234, REWARDS = { 'theme:ocean': 1700000000000, 'theme:sunset': 1700000000001 };
  const mine = (f: string, x: any = null, p: Page = a): Promise<any> => p.evaluate(async ([f, x, cls, id]: any) => {
    const w = window as any, db = w.firebase.database(), info = await w.FunTorahStudentClass.resolve(db, id); if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(db, info.workspaceId, info.classId, id), E = w.ShorashimEngine, at = db.ref(store.paths.student);
    if (f === 'clean') { for (const k of Object.keys((await store.load()).words || {})) await store.removeWord(k); return null; }
    if (f === 'seed') {
      await at.child('points').set(x.points); await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 });
      const m: any = {}; x.ids.forEach((k: string) => { m[k] = Object.assign(E.newWord('2026-12-01'), { right: { heb_to_meaning: 1 }, last: '2026-12-01' }); }); await store.saveWords(m); return null;
    }
    return (await at.child('points').once('value')).val();
  }, [f, x, C, A]);
  const saved = async (p: Page = a) => { const v = await mine('points', null, p); for (const n of [v.total, ...Object.values(v.unlocked || {})]) expect(Number.isFinite(n) && (n as number) >= 0, 'no negative number and no NaN: ' + n).toBe(true); return v; };
  const load = async (p: Page = a) => { await p.goto(URL, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home')).toBeVisible({ timeout: 45000 }); };
  const top = async (p: Page) => Number((await p.locator('#topPts').innerText()).replace(/\D/g, ''));
  const newTab = async () => { const came = c.waitForEvent('page'); await a.evaluate(() => { window.open('about:blank'); }); const p = await came; p.setDefaultTimeout(45000); return p; };   // opened from his page: a boy's sign-in belongs to his tab
  const toQuestion = async (p: Page) => { await openMore(p); await p.locator('#speedBtn').click(); await p.locator('.speedn:not([disabled])').first().click(); await expect(p.locator('#v-speed')).toBeVisible(); };
  // the right answer to the question on the screen; gives how many stars it was worth
  const tap = async (p: Page) => {
    const he = (await p.locator('#speedPrompt .he').innerText()).trim(), right = bank.entries.filter((e: any) => e.he === he).map((e: any) => e.id), shown = await p.locator('#speedChoices .choice').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.id!));
    const was = await top(p); await p.locator('#speedChoices .choice[data-id="' + shown.find(x => right.includes(x)) + '"]').click(); await expect.poll(() => top(p)).toBeGreaterThan(was); return (await top(p)) - was;
  };
  const home = async (p: Page) => { await p.locator('#speedStop').click(); await p.locator('#speedHome').click(); await expect(p.locator('#v-home')).toBeVisible(); };
  const answer = async (p: Page) => { await toQuestion(p); const w = await tap(p); await home(p); return w; };
  const becomes = (n: number, what: string) => expect.poll(async () => (await saved()).total, { message: what, timeout: 30000 }).toBe(n);
  const back = (p: Page) => p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });   // he comes back to the tab
  const say = (s: string) => console.log('STARS: ' + s);
  let all = HAD;
  try {
    setSource(C, 'vocab1');
    await a.goto(SITE + '/', { waitUntil: 'domcontentloaded' }); await a.locator('#studentNameInput').fill(boy!.name); await a.locator('#classPinInput').fill(boy!.passcode); await a.locator('#studentSignInBtn').click();
    const pick = a.getByRole('button', { name: 'Temp Test ' + C.slice(5) }); await pick.or(a.locator('#studentBar:not(.hidden)')).first().waitFor(); if (await pick.isVisible()) await pick.click(); await expect(a.locator('#studentBar')).toBeVisible();
    await a.goto(URL, { waitUntil: 'domcontentloaded' }); await expect(a.locator('#v-home').or(a.locator('#v-pintro')).locator('visible=true')).toBeVisible(); await mine('clean'); await mine('seed', { points: { total: HAD, unlocked: REWARDS }, ids });

    // ---- 1. slow: the save is still on its way when he leaves and comes back to the tab
    await load(); net.mode = 'hold'; let w = await answer(a); await back(a); await a.waitForTimeout(2500);
    expect.soft(net.hits, 'the save was really held back').toBeGreaterThan(0); expect.soft(await top(a), 'slow save: the stars on the screen').toBe(all + w);
    net.mode = ''; net.held.splice(0).forEach(f => f()); all += w; await becomes(all, 'slow save: counted once'); await back(a); await a.waitForTimeout(1500); expect.soft(await top(a), 'slow save, afterwards').toBe(all); say('slow save ok, ' + all);

    // ---- 2. refused: he answers nothing more, and the page tries again by itself
    net.mode = 'refuse'; net.hits = 0; w = await answer(a); await expect.poll(() => net.hits).toBeGreaterThan(0); expect.soft((await saved()).total, 'refused: not saved yet').toBe(all);
    await back(a); await a.waitForTimeout(1000); expect.soft(await top(a), 'refused: still on the screen').toBe(all + w); net.mode = ''; all += w; await becomes(all, 'refused, then tried again: counted once'); say('refused save ok, ' + all);

    // ---- 3. counted, but the Wi-Fi drops before the answer arrives: the page sends it again after it is back
    net.mode = 'loseAnswer'; net.hits = 0; w = await answer(a); await expect.poll(() => net.mode, { message: 'the answer was lost' }).toBe(''); all += w; await a.waitForTimeout(12000); await becomes(all, 'answer lost: counted once');
    w = await answer(a); all += w; await becomes(all, 'the next award after it'); say('lost answer ok, ' + all);

    // ---- 4. two tabs at the same moment, several answers each
    const b = await newTab(); await load(b); await load(a); await toQuestion(a); await toQuestion(b); const won = [0, 0];
    for (let i = 0; i < 3; i++) { const got = await Promise.all([tap(a), tap(b)]); won[0] += got[0]; won[1] += got[1]; if (i < 2) await Promise.all([a, b].map(p => expect(p.locator('#speedChoices .choice:not([disabled])').first()).toBeVisible())); }
    await home(a); await home(b); all += won[0] + won[1]; await becomes(all, 'two tabs at once: both kept'); say('two tabs at once: +' + won.join(' and +') + ', ' + all);

    // ---- 5. a tab closed right after an answer, and a page refreshed right after an answer: counted once, at the latest when he opens Shorashim again on this computer
    await toQuestion(b); w = await tap(b); await b.close(); await a.waitForTimeout(3000); let now = (await saved()).total; expect([all, all + w], 'closed at once').toContain(now); const early = now !== all; all += w; await load(a); await becomes(all, 'closed right after an answer: there when he opens Shorashim again'); expect(await top(a)).toBe(all); await load(a); await a.waitForTimeout(1500); await becomes(all, 'and only once'); say('closed right after an answer: +' + w + (early ? ' saved at once' : ' saved the next time he opens Shorashim'));
    await load(a); await toQuestion(a); w = await tap(a); await load(a); all += w; await becomes(all, 'refreshed right after an answer'); expect(await top(a)).toBe(all); await load(a); await a.waitForTimeout(1500); await becomes(all, 'refreshed again: only once'); expect(await top(a)).toBe(all); say('refreshed right after an answer: +' + w + ' saved');

    // ---- 6. the real page from before the fix, open since before the new version came out
    const old = await newTab(); for (const f of ['app.js', 'store.js', 'engine.js', 'source.js', 'style.css']) await old.route('**/shorashim/revamp/' + f + '*', r => r.fulfill({ body: oldFile(f), contentType: f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' }));
    // an old tab has its own old page too; staging adds its own settings to every page, so the old page gets those same lines
    await old.route('**/shorashim/revamp/index.html*', async r => { const add = ((await (await r.fetch()).text()).match(/<script[^>]*src="[^"]*\/staging\/[^"]*"[^>]*><\/script>/g) || []).join(''); expect(add, 'the staging settings').toContain('firebase-config'); await r.fulfill({ body: oldFile('index.html').replace('<head>', '<head>' + add), contentType: 'text/html; charset=utf-8' }); });
    await load(old); expect(await old.evaluate(() => !(window as any).ShorashimStore.starsAfter), 'this tab really runs the old version').toBe(true); expect(await old.locator('#v-pintro').count(), 'on its own old page').toBe(1); const oldAt = all;
    await load(a); w = await answer(a) + await answer(a); all += w; await becomes(all, 'the new page earns');
    const o1 = await answer(old); await expect.poll(async () => (await saved()).total, { message: 'the old page writes its own old total' }).toBe(oldAt + o1); say('old page wrote ' + (oldAt + o1) + ' over ' + all);
    await back(a); await expect.poll(() => top(a), { message: 'the new page still shows every star' }).toBe(all); await load(a); expect(await top(a), 'after a refresh too').toBe(all); await a.screenshot({ path: path.join(SHOTS, '01-new-page-after-the-old-one-wrote.png') });
    w = await answer(a); all += w; await becomes(all, 'the next award puts the saved total right'); say('new page put it back: ' + all + '; not kept: the ' + o1 + ' earned on the old page');
    const o2 = await answer(old); await old.waitForTimeout(1500); await load(old); await old.waitForTimeout(500); say('old page again +' + o2 + ', refreshed while still old it shows ' + await top(old));
    await old.unrouteAll(); await load(old); expect(await top(old), 'the old tab, refreshed to the new version, shows every star').toBe(all); await old.screenshot({ path: path.join(SHOTS, '02-old-tab-after-a-refresh.png') });
    w = await answer(old); all += w; await becomes(all, 'and it adds from there');
    expect((await saved()).unlocked, 'his rewards').toMatchObject(REWARDS);
  } finally {
    net.mode = ''; net.held.splice(0).forEach(f => f());
    try { setSource(C, 'vocab1'); await load(); await mine('clean'); } catch (e) { console.warn('cleanup failed', String(e).slice(0, 200)); }
    await c.close().catch(() => undefined);
    try { tempClass('delete', C); } catch (e) { console.warn('class delete failed', String(e).slice(0, 200)); }
  }
});
