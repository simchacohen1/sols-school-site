import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { problems } from '../e2e/helpers/shorashim-layout';
import { openMore, setSource } from './shorashim-nav';
// Shorashim: the teacher alone chooses the class's one learning source, a perek, the regular path or a list (owner 2026-12-28). Two classes on different sources, the
// teacher's own picker, switching there and back without losing anything, every game from the source only, and everybody who may not change it is refused.
// Fictional staging accounts and the run's OWN two temporary classes. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-source-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), boyOf = (name: string) => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === name);
const boyA = boyOf('Test Student A1'), boyB = boyOf('Test Student A2'), teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA || !boyB || !teacherAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const A = 'test_student_alef', B = 'test_student_alef2', WS = 'b3-2026', VIEW = { width: 1366, height: 768 };
const SIZES = [{ width: 1093, height: 614 }, { width: 1280, height: 720 }, VIEW];
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const fits = async (p: Page, what: string) => { for (const z of SIZES) { await p.setViewportSize(z); await p.waitForTimeout(400); await expect.poll(() => problems(p), { message: what + ' ' + z.width, timeout: 6000 }).toEqual([]); } };
async function signInBoy(p: Page, acct: { name: string; passcode: string }, cls: string) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(acct.name); await p.locator('#classPinInput').fill(acct.passcode); await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + cls.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 }); if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test('the teacher chooses the one source of the class: two classes, there and back, every game, and nobody else can change it', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  for (const x of ['TEST-SHORASHIM-SRC-A', 'TEST-SHORASHIM-SRC-B']) { try { tempClass('delete', x); } catch (_) { /* nothing left over */ } }
  const CA = tempClass('create', '--name', 'shorashim-src-a', '--student', A, '--teacher', teacherAccount.uid), CB = tempClass('create', '--name', 'shorashim-src-b', '--student', B);   // the teacher does not teach class B
  const [c1, c2, c3, c4] = await Promise.all([1, 2, 3, 4].map(() => browser.newContext({ viewport: VIEW })));
  const a = await c1.newPage(), b = await c2.newPage(), t = await c3.newPage(), errors: string[] = [];
  for (const p of [a, b, t]) { p.on('pageerror', e => errors.push(String(e))); p.on('dialog', d => d.accept().catch(() => undefined)); }
  const json = (f: string) => JSON.parse(fs.readFileSync('shorashim/revamp/' + f, 'utf8')), bank = json('bank.json'), perakim = json('perakim.json');
  const own: any[] = bank.entries.slice(300, 320), LIST = 'c-srclist' + Date.now().toString(36).slice(-5);
  const mine = (p: Page, id: string, cls: string, f: string, x: any = null): Promise<any> => p.evaluate(async ([f, x, cls, id]: any) => {
    const w = window as any, db = w.firebase.database(), info = await w.FunTorahStudentClass.resolve(db, id); if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(db, info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'clean') { for (const k of Object.keys((await store.load()).words || {})) await store.removeWord(k); return null; }
    if (f === 'start') { await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
    if (f === 'words') { const m: any = {}; x.forEach(([k, done]: any) => { m[k] = Object.assign(E.newWord('2026-12-01'), done ? { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, last: '2026-12-01', masteredOn: '2026-12-01', due: '2099-01-01' } : { right: { heb_to_meaning: 1 }, last: '2026-12-01' }); }); await store.saveWords(m); return null; }
    return JSON.parse(JSON.stringify(await store.load()));
  }, [f, x, cls, id]);
  const load = async (p: Page, q = '') => { await p.goto(SITE + '/shorashim/revamp/index.html' + q, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home').or(p.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const home = async (p: Page, tag: string, q = '') => { await load(p, q); await expect(p.locator('#v-home')).toBeVisible(); await expect(p.locator('#lvlTag')).toHaveText(tag); };
  const teacherPage = async () => { await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + CA, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 }); };
  const kept = (d: any) => ({ words: d.words, total: (d.points || {}).total || 0, start: d.profile.start, startBy: d.profile.startBy, placedAt: d.profile.placedAt, completed: d.profile.completed || null });
  // every game, one after the other: each word on the board is one of the source's
  const games = async (p: Page, allowed: string[], who: string) => {
    let seen = 0;
    for (const g of ['mc', 'mc2', 'odd', 'match', 'memory', 'whack', 'race', 'shoot', 'catch', 'truefalse']) {
      await load(p); await p.evaluate(g => { (window as any).ShorashimRounds.planRound = () => [{ game: g, n: 5 }]; }, g); await p.locator('#startBtn').click();
      for (let i = 0; i < 40 && !(await p.locator('#v-q:not(.hidden)').count()); i++) { for (const x of ['#meetGo', '#rvSkip', '#introGo']) await p.locator(x).click({ timeout: 300 }).catch(() => undefined); await p.waitForTimeout(200); }
      await expect(p.locator('#v-q'), who + ' ' + g).toBeVisible(); await p.waitForTimeout(1200);
      const ids: string[] = await p.locator('#v-q').evaluate(v => Array.from(v.querySelectorAll('[data-id],[data-k]')).map(e => (e as HTMLElement).dataset.id || (e as HTMLElement).dataset.k!).filter(x => /^[a-z]+-/.test(x)));
      seen += ids.length; expect(ids.filter(x => !allowed.includes(x)), who + ', ' + g + ': only words of the source').toEqual([]);
    }
    expect(seen, who + ': the boards had words on them').toBeGreaterThan(20);
  };
  try {
    // ---- two classes: a perek, and a list of 20 words. Each boy goes straight into his own.
    setSource(CA, 'vocab1'); setSource(CB, 'vocab1');
    await signInAdult(t, teacherAccount, SITE); await teacherPage(); await expect(t.locator('#listName')).toContainText('Regular path');
    await t.evaluate(async ([ws, cls, id, es]: any) => { const w = window as any; await w.ShorashimStore.writeList(w.firebase.database(), ws, cls, id, { name: 'My twenty words', updatedAt: Date.now(), words: Object.fromEntries(es.map((e: any, i: number) => [e.id, { he: e.he, en: e.en, o: i }])) }); }, [WS, CA, LIST, own]);
    await signInBoy(a, boyA!, CA); await load(a); await mine(a, A, CA, 'clean'); await mine(a, A, CA, 'start');
    const p12: string[] = perakim.perakim['12'], inP12 = new Set<string>(p12.flatMap(x => [x, ...(perakim.words[x].same || [])])), first = bank.entries.filter((e: any) => !inP12.has(e.id) && !own.some(w => w.id === e.id)).slice(0, 12).map((e: any) => [e.id, true]);   /* words of no source he plays here: they must stay exactly as they are */ await mine(a, A, CA, 'words', first.concat(p12.slice(0, 3).map(x => [x, true]), p12.slice(3, 9).map(x => [x, false]), own.slice(0, 6).map(e => [e.id, false])));
    await home(a, ''); expect(await a.locator('#v-home').innerText()).not.toMatch(/level|perakim|my path/i); await expect(a.locator('[data-tab], #cdSkip, #sideLvl')).toHaveCount(0); await fits(a, 'regular path'); await shot(a, 'boy-regular-path');
    const before = kept(await mine(a, A, CA, 'load'));

    // ---- the teacher's picker
    await teacherPage(); await fits(t, 'teacher page'); await shot(t, 'teacher-regular-path'); await t.locator('#changeList').click(); await expect(t.locator('#perekGrid .pk')).toHaveCount(50); await expect(t.locator('#pickNow')).toContainText('Now: Regular path'); await expect(t.locator('#pickUse')).toBeDisabled();
    await expect(t.locator('#mineRows')).toContainText('My twenty words'); await expect(t.locator('#pickModal')).not.toContainText(/source log/i);
    await t.locator('#perekGrid [data-key="c-perek12"]').click(); await expect(t.locator('#pickNow')).toContainText('New: Perek 12'); await fits(t, 'picker'); await expect(t.locator('#b3-report-bug-root'), 'the bug button is not on the window').toBeHidden(); await shot(t, 'teacher-picker');
    const use = async (name: string) => { await t.locator('#pickUse').click(); await expect(t.locator('#listName')).toContainText(name, { timeout: 30000 }); await expect(t.locator('#switchBack')).toBeVisible({ timeout: 45000 }); };
    await use('Perek 12'); await expect(t.locator('#switchBack')).toHaveText('↩ Back to Regular path'); await expect(t.locator('#boys'), 'no level columns on a perek').toHaveClass(/nolevels/, { timeout: 45000 }); await expect(t.locator('#boysBody tr')).toHaveCount(1); await shot(t, 'teacher-perek-12');

    // ---- the boy: straight into perek 12, also after a reload, an old link or an old saved choice
    await home(a, 'Perek 12'); await fits(a, 'perek 12'); await shot(a, 'boy-perek-12');
    await openMore(a); await expect(a.locator('#v-more')).not.toContainText(/level/i); await fits(a, 'more'); await shot(a, 'boy-more');
    await a.evaluate(() => { localStorage.setItem('shorashimPerek', '50'); localStorage.setItem('shorashimTab', 'vocab1'); }); await home(a, 'Perek 12', '?perek=50&tab=vocab1&list=booklet&source=c-perek50#perek50');
    expect(kept(await mine(a, A, CA, 'load')), 'nothing of his changed').toEqual(before);
    await games(a, p12, 'perek 12');
    const played = kept(await mine(a, A, CA, 'load')); expect([played.start, played.placedAt], 'his level on the regular path').toEqual([before.start, before.placedAt]); for (const [id] of first) expect(played.words[id], id).toEqual(before.words[id]);

    // ---- the other class at the same time: the regular path, then its own list
    setSource(CB, 'c-perek30'); await signInBoy(b, boyB!, CB); await load(b); await mine(b, B, CB, 'clean'); await home(b, 'Perek 30'); await shot(b, 'other-class-perek-30'); await home(a, 'Perek 12');
    await games(b, perakim.perakim['30'], 'the other class, perek 30');

    // ---- a round he is in is finished first; then the page opens on the new words by itself. The teacher picks his own list.
    await home(a, 'Perek 12'); await a.locator('#startBtn').click(); await expect(a.locator('#v-q, #v-meet, #v-intro, #v-review').locator('visible=true').first()).toBeVisible({ timeout: 20000 });
    await t.locator('#changeList').click(); await t.locator('#mineRows .rowitem', { hasText: 'My twenty words' }).click(); await use('My twenty words'); await a.waitForTimeout(1500); await expect(a.locator('#v-home')).toBeHidden(); await expect(a.locator('#lvlTag')).toHaveText('Perek 12');
    await a.locator('a.back').first().click(); await expect(a.locator('#lvlTag')).toHaveText('', { timeout: 30000 }); await expect(a.locator('#v-home')).toBeVisible({ timeout: 45000 }); await expect(a.locator('#v-pintro')).toBeHidden();
    expect(await a.locator('#tiles .tile[data-id]').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.id)).then(l => l.filter(x => !own.some(e => e.id === x)))).toEqual([]); await shot(a, 'boy-the-teachers-own-list');
    await games(a, own.map(e => e.id), 'the teacher\'s own list');

    // ---- and back to the regular path, with one button: his level, words and points are all there, and no word check
    await teacherPage(); const last = kept(await mine(a, A, CA, 'load')); await t.locator('#changeList').click(); await t.locator('#builtinRows .rowitem', { hasText: 'Regular path' }).click(); await use('Regular path');
    await home(a, ''); const end = kept(await mine(a, A, CA, 'load')); expect(end, 'there and back: every word, level and point').toEqual({ ...last, completed: end.completed }); expect(end.start).toBe(before.start); expect(end.placedAt).toBe(before.placedAt); for (const [id] of first) expect(end.words[id], id).toEqual(before.words[id]); await shot(a, 'boy-back-on-the-regular-path');

    // ---- who may not change it
    const tryAll = (p: Page, list: [string, string, any][]) => p.evaluate(async list => { const db = (window as any).firebase.database(), out: string[] = []; for (const [f, at, v] of list as any) { try { const r = db.ref(at); if (f === 'get') await r.once('value'); else await r.set(v); out.push(f + ' ' + at + ' allowed'); } catch (e: any) { if (!/permission/i.test(String(e.code || e.message))) out.push(String(e)); } } return out; }, list);
    const S = (c: string) => `shorashimPath/${WS}/${c}/settings`, X = (c: string) => `shorashimPath/${WS}/${c}/lists/c-sourcelog`, w = { he: 'מ', en: 'vocab1 c-perek5 1 0', o: 0 };
    expect(await tryAll(a, [['set', S(CA) + '/listKey', 'c-perek5'], ['set', X(CA) + '/words/s-1', w], ['get', S(CB), 0], ['set', S(CB) + '/listKey', 'vocab1']]), 'a boy').toEqual([]);
    expect(await tryAll(b, [['set', S(CB) + '/listKey', 'c-perek5'], ['get', S(CA), 0], ['get', `shorashimPath/${WS}/${CA}/lists/${LIST}`, 0]]), 'a boy of the other class').toEqual([]);
    expect(await tryAll(t, [['set', S(CB) + '/listKey', 'c-perek5'], ['set', X(CB) + '/words/s-1', w], ['get', S(CB), 0]]), 'a teacher of another class').toEqual([]);
    const stranger = await c4.newPage(); expect((await stranger.request.get(`https://fun-torah-tools-staging-default-rtdb.firebaseio.com/${S(CA)}.json`)).status(), 'somebody who is not signed in').toBe(401);
    await home(b, 'Perek 30');

    // ---- a list that is gone, and settings that cannot be read: a clear message, never the regular path, and nothing saved
    const bWas = await mine(b, B, CB, 'load'); setSource(CB, 'c-gone12345'); await b.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(b.locator('#v-blocked')).toBeVisible({ timeout: 45000 }); await expect(b.locator('#v-blocked')).toContainText('Ask your teacher'); await expect(b.locator('html.b3-loading')).toHaveCount(0, { timeout: 20000 }); await b.waitForTimeout(600); await shot(b, 'the-list-is-gone');
    expect(await mine(b, B, CB, 'load')).toEqual(bWas); setSource(CB, 'c-perek30');
    /* in his own signed-in tab: a sign-in belongs to one tab, so a new tab would only show the sign-in page */
    await b.addInitScript(() => { if (!sessionStorage.getItem('testNoSettings')) return; let real: any; Object.defineProperty(window, 'ShorashimStore', { configurable: true, get: () => real, set: v => { real = Object.assign({}, v, { readSettings: async () => { throw new Error('no answer'); } }); } }); });
    await b.evaluate(() => sessionStorage.setItem('testNoSettings', '1')); await b.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(b.locator('#v-blocked')).toBeVisible({ timeout: 45000 }); await expect(b.locator('#v-blocked')).toContainText('Could not load your words'); await expect(b.locator('#v-home, #v-pintro').locator('visible=true')).toHaveCount(0); await shot(b, 'settings-cannot-be-read'); expect(await mine(b, B, CB, 'load')).toEqual(bWas);
    await b.evaluate(() => sessionStorage.removeItem('testNoSettings')); await home(b, 'Perek 30');
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    for (const [p, id, c] of [[a, A, CA], [b, B, CB]] as [Page, string, string][]) { try { setSource(c, 'vocab1'); await load(p); await mine(p, id, c, 'clean'); } catch (e) { console.warn('cleanup failed', String(e).slice(0, 200)); } }
    for (const c of [c1, c2, c3, c4]) await c.close().catch(() => undefined);
    for (const c of [CA, CB]) { try { tempClass('delete', c); } catch (e) { console.warn('class delete failed', String(e).slice(0, 200)); } }
  }
});
