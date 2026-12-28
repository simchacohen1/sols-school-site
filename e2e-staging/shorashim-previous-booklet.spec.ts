import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { problems } from '../e2e/helpers/shorashim-layout';
import { openMore, setSource } from './shorashim-nav';
// Shorashim "My previous booklet words" (owner 2026-12-27): SOLS Shoroshim owns the weekly booklet. A boy who saved booklet words here still sees all of them and
// practices only those in the weeks his class has open; nothing new opens; the locks work as before. A boy without such words sees no entry.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-previous-booklet-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boyOf = (name: string) => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === name);
const withWords = boyOf('Test Student A2'), without = boyOf('Test Student A1');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !withWords || !without || !teacherAccount || !ownerAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const SID = 'test_student_alef2', OTHER = 'test_student_alef', NAME = 'TEST-SHORASHIM-OLDBOOK';
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const fits = async (p: Page, what: string, name = '') => { for (const z of [{ width: 1093, height: 614 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }]) { await p.setViewportSize(z); await p.waitForTimeout(400); await expect.poll(() => problems(p), { message: what + ' ' + z.width, timeout: 6000 }).toEqual([]); if (name && z.width !== 1280) await shot(p, name + '-' + z.width); } };
const covered = (p: Page) => p.getByText(/closed right now|Locked by your teacher/).first();
async function signInBoy(p: Page, acct: { name: string; passcode: string }, cls: string) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(acct.name); await p.locator('#classPinInput').fill(acct.passcode); await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + cls.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 }); if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test('previous booklet words: history, only allowed practice, class locks and the teacher view', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  try { tempClass('delete', NAME); } catch (_) { /* nothing left over */ }
  const CLASS = tempClass('create', '--name', 'shorashim-oldbook', '--student', SID, '--student', OTHER, '--teacher', teacherAccount.uid);
  const view = { viewport: { width: 1366, height: 768 } }, c1 = await browser.newContext(view), c2 = await browser.newContext(view), c3 = await browser.newContext(view), c4 = await browser.newContext(view);
  const s = await c1.newPage(), o = await c2.newPage(), t = await c3.newPage(), owner = await c4.newPage(), errors: string[] = [];
  for (const p of [s, o, t]) { p.on('pageerror', e => errors.push(String(e))); p.on('dialog', d => d.accept().catch(() => undefined)); }
  const lists = JSON.parse(fs.readFileSync('shorashim/revamp/lists.json', 'utf8')).lists, booklet: any[] = lists.find((l: any) => l.key === 'booklet').entries;
  const mine = (p: Page, id: string, f: string, a: any = null): Promise<any> => p.evaluate(async ([f, a, cls, id]: any) => {
    const w = window as any, db = w.firebase.database(), info = await w.FunTorahStudentClass.resolve(db, id); if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(db, info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); return null; }
    if (f === 'start') { await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
    if (f === 'words') { const m: any = {}; a.forEach(([x, done]: any) => { m[x] = Object.assign(E.newWord('2026-12-01'), done ? { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, last: '2026-12-01', masteredOn: '2026-12-01', due: '2099-01-01' } : { right: { heb_to_meaning: 1 }, last: '2026-12-01' }); }); await store.saveWords(m); return null; }
    return JSON.parse(JSON.stringify(await store.load()));
  }, [f, a, CLASS, id]);
  const open = async (p: Page) => { await p.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home')).toBeVisible({ timeout: 45000 }); };
  const load = async (p: Page) => { await p.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(p.locator('#v-home').or(p.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 }); };
  const openOld = async () => { await openMore(s); await s.locator('#oldBtn').click(); await expect(s.locator('#v-old')).toBeVisible({ timeout: 20000 }); };
  const teacherPage = async () => { await t.goto(SITE + '/shorashim/revamp/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 }); };
  const weekRecord = () => t.evaluate(async cls => { const w = window as any, ws = (w.B3SiteSettings && w.B3SiteSettings.workspaceId) || 'b3-2026'; return (await w.ShorashimStore.readAllLists(w.firebase.database(), ws, cls))[w.ShorashimLists.WEEK_ID] || null; }, CLASS) as Promise<any>;
  // the class lock, on the teacher's own "What's open, when" page
  const lock = async (id: string, act: 'Open' | 'Close') => {
    await t.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#pick')).toHaveValue(CLASS, { timeout: 60000 }); await expect(t.locator('#rows .grow')).toHaveCount(4, { timeout: 60000 });
    const item = t.locator(`#rows .item[data-item="${id}"]`), want = act === 'Open' ? 'open' : 'closed'; await expect(item).toBeVisible({ timeout: 30000 }); await t.waitForTimeout(1500);
    if (await item.getAttribute('data-state') === want) return;
    await item.getByRole('button', { name: new RegExp('^' + act + ' ') }).click(); if (await t.locator('#confirm').isVisible()) await t.locator('#confirm').getByRole('button', { name: 'Close it now' }).click();
    await expect(item).toHaveAttribute('data-state', want, { timeout: 60000 });
  };
  // the new lock is on only for this temporary class (staging's list of test classes), as in the other lock tests
  const newLock = async (on: boolean) => {
    if (!CLASS.startsWith('TEST-SHORASHIM-OLDBOOK')) throw new Error('only the temporary class of this test');
    const token = encodeURIComponent(String(process.env.ACCESS_TOKEN || ''));
    const rest = (p: string, init: RequestInit) => fetch(`https://fun-torah-tools-staging-default-rtdb.firebaseio.com/b3Games/workspaces/b3-2026/${p}.json?access_token=${token}`, init);
    const done = [await rest(`oneLockSwitch/testClasses/${CLASS}`, on ? { method: 'PUT', body: 'true' } : { method: 'DELETE' })];
    if (!on) done.push(await rest(`oneLock/${CLASS}`, { method: 'DELETE' }));
    if (done.some(r => !r.ok)) throw new Error('the lock switch of the temporary class: ' + done.map(r => r.status).join(' '));
  };
  const wipe = () => owner.evaluate(async cls => { const at = (window as any).firebase.database().ref('shorashimPath/b3-2026/' + cls); for (const x of ['lists', 'settings']) await at.child(x).remove().catch(() => undefined); }, CLASS);   // deleting the class leaves these
  // one round, always right; which words he was asked
  const round = async () => {
    const asked: string[] = []; let last = '';
    for (let i = 0; i < 500; i++) {
      await s.waitForTimeout(150); if (await s.locator('#v-done:not(.hidden)').count()) return asked;
      expect(await s.locator('#v-meet:not(.hidden)').count(), 'no new word is taught').toBe(0);
      if (await s.locator('#v-review:not(.hidden) #rvSkip').count()) { await s.locator('#rvSkip').click().catch(() => undefined); continue; }
      const right = await s.evaluate(entries => { const he = document.querySelector('#v-q:not(.hidden) #qPrompt .he')?.textContent, en = document.querySelector('#v-q:not(.hidden) #qPrompt .en')?.textContent, on = Array.from(document.querySelectorAll('#v-q:not(.hidden) #choices .choice:not([disabled])')).map(b => (b as HTMLElement).dataset.id); return (entries as any[]).find(e => on.includes(e.id) && (he ? e.he === he : e.en === en))?.id || ''; }, booklet);
      const at = right + (await s.locator('#qCount').innerText().catch(() => '')); if (right && at !== last) { last = at; asked.push(right); await s.locator('#choices .choice[data-id="' + right + '"]').click({ timeout: 2000 }).catch(() => undefined); }
    }
    throw new Error('the round did not end');
  };
  const SAVED: [string, boolean][] = [['bk-w01-1', true], ['bk-w01-2', false], ['bk-w01-4', false], ['bk-w04-1', false], ['bk-w04-2', true], ['bk-w12-3', true]];
  const bk = (d: any) => Object.keys(d.words || {}).filter(x => /^bk-/.test(x)).sort(), all = SAVED.map(x => x[0]).sort();
  try {
    await signInAdult(t, teacherAccount, SITE); await signInAdult(owner, ownerAccount, SITE); await wipe();
    await signInBoy(s, withWords!, CLASS); await signInBoy(o, without!, CLASS);
    for (const [p, id] of [[s, SID], [o, OTHER]] as [Page, string][]) { await load(p); await mine(p, id, 'clean'); await mine(p, id, 'start'); }
    await mine(s, SID, 'words', SAVED); await mine(o, OTHER, 'words', [['bk-w04-4', true]]);   // the other boy: only a card that Perakim saves too, so no booklet progress

    // ---- the boy without booklet words: no entry anywhere, only the link to SOLS Shoroshim
    await open(o); await expect(o.locator('#solsLink')).toBeVisible(); await openMore(o); await expect(o.locator('#oldBtn')).toBeHidden(); await fits(o, 'More without the entry', 'boy-without-booklet-words-more');

    // ---- the boy with saved words: home is clean, the entry is on More
    await open(s); await expect(s.locator('#v-home')).not.toContainText(/previous booklet/i); await expect(s.locator('[data-tab="booklet"]')).toHaveCount(0); await shot(s, 'boy-with-booklet-words-home');
    await openMore(s); await expect(s.locator('#oldBtn')).toHaveText(/My previous booklet words/); await fits(s, 'More with the entry', 'boy-with-booklet-words-more');
    const before = await mine(s, SID, 'load');
    await openOld(); await expect(s.locator('#oldCount')).toHaveText('6 words saved · 3 mastered'); await expect(s.locator('#oldNote')).toContainText('No week is set for your class'); await expect(s.locator('#oldWeeks .weekbtn')).toHaveCount(3); await expect(s.locator('#oldBox .allrow')).toHaveCount(3);
    await expect(s.locator('#oldGo')).toHaveText('Practice my 3 words'); await fits(s, 'previous booklet words', 'previous-words-no-week-set');
    await s.locator('#oldWeeks [data-week="4"]').click(); await expect(s.locator('#oldHead')).toHaveText('Week 4 (only to look at)'); expect(await s.locator('#oldBox .allrow').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.id))).toEqual(['bk-w04-1', 'bk-w04-2']); await fits(s, 'Week 4, only to look at'); await shot(s, 'previous-words-week-4-only-to-look-at');
    expect(await mine(s, SID, 'load'), 'looking saves nothing').toEqual(before);

    // ---- practice: only his saved words of Week 1; nothing new, nothing later
    const plain = () => s.evaluate(() => { (window as any).ShorashimRounds.planRound = () => [{ game: 'mc', n: 5 }, { game: 'mc2', n: 5 }]; });
    await plain(); await s.locator('#oldGo').click(); await expect(s.locator('#v-q')).toBeVisible({ timeout: 20000 }); await expect(s.locator('#lvlTag')).toHaveText('Previous booklet'); await expect.poll(() => problems(s), { message: 'a question: nothing covers anything', timeout: 8000 }).toEqual([]); await shot(s, 'practicing-saved-words');
    const asked = await round(); console.log('no week set, asked: ' + asked.join(' ')); expect(asked.length).toBeGreaterThan(2); expect(asked.every(x => /^bk-w01-[124]$/.test(x)), asked.join(' ')).toBe(true);
    await s.locator('#finishBtn').click(); await expect(s.locator('#v-old')).toBeVisible({ timeout: 20000 });
    let now = await mine(s, SID, 'load'); expect(bk(now), 'no new booklet word').toEqual(all); expect(Object.keys(now.words).sort()).toEqual(Object.keys(before.words).sort());
    for (const x of ['bk-w04-1', 'bk-w04-2', 'bk-w12-3']) expect(now.words[x], x + ' as it was').toEqual(before.words[x]);
    expect(now.profile.start, 'My Path is not touched').toBe(before.profile.start); expect(now.profile.completed).toEqual(before.profile.completed); expect(now.points.total).toBeGreaterThan(before.points?.total || 0);
    await s.locator('#oldBack').click(); await expect(s.locator('#v-more')).toBeVisible(); await s.locator('#moreBack').click(); await expect(s.locator('#startBtn')).toHaveText('Continue Learning'); await expect(s.locator('#lvlTag')).toHaveText('');

    // ---- the teacher: a separate window for the old records, with the same week setting as before
    await teacherPage(); await expect(t.locator('#solsLink')).toBeVisible(); await expect(t.locator('#oldBookBtn')).toBeVisible(); await fits(t, 'teacher page', 'teacher-page');
    // the cards on the left: none on another, and everything in a card is inside it (the Previous booklet button once sat behind the next card on a small laptop)
    for (const z of [{ width: 1024, height: 768 }, { width: 1093, height: 614 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }]) { await t.setViewportSize(z); await t.waitForTimeout(400);
      expect(await t.evaluate(() => { const out: string[] = [], R = (e: Element) => e.getBoundingClientRect(), cards = Array.from(document.querySelectorAll('.tgrid > .card')); cards.forEach((c, i) => cards.slice(i + 1).forEach(d => { const x = R(c), y = R(d); if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) out.push('card on card ' + c.className); }));
        document.querySelectorAll('.tswitch *, .tlist *').forEach(e => { const r = R(e), c = R(e.closest('.card')!); if (r.width && (r.bottom > c.bottom + 1 || r.right > c.right + 1)) out.push('outside its card: ' + (e.id || e.className || e.tagName)); }); return out; }), 'teacher cards ' + z.width).toEqual([]); }
    await t.locator('#oldBookBtn').click(); await expect(t.locator('#oldModal')).toContainText('SOLS Shoroshim'); await expect(t.locator('#oldRows tr')).toHaveCount(1); await expect(t.locator('#oldRows tr')).toContainText(withWords!.name);
    expect(await t.locator('#oldRows td').allInnerTexts()).toEqual([withWords!.name, '6', expect.any(String), '1 to 12', '3'] as any); expect(await weekRecord(), 'opening the window sets no week').toBeNull(); await shot(t, 'teacher-previous-booklet-no-week');
    await t.locator('#weekSel').selectOption('4'); await expect(t.locator('#oldRows td').nth(4)).toHaveText('5'); await expect.poll(async () => (await weekRecord())?.words?.['booklet-week']?.o).toBe(4); await expect(t.locator('#weekNote')).toContainText('never new ones'); await shot(t, 'teacher-previous-booklet-week-4');
    const box = await t.locator('#oldModal .mbox').boundingBox(); expect(box!.y >= 0 && box!.y + box!.height <= 768).toBe(true); await t.locator('#oldClose').click();

    // ---- Week 4: his saved words of weeks 1 and 4, not the other words of weeks 2, 3 or 4
    await open(s); await openOld(); await expect(s.locator('#oldNote')).toContainText('Your class is on Week 4'); await expect(s.locator('#oldGo')).toHaveText('Practice my 5 words'); await shot(s, 'previous-words-week-4-open');
    await plain(); await s.locator('#oldGo').click(); const more = await round(); console.log('Week 4, asked: ' + more.join(' ')); expect(more.every(x => all.includes(x) && x !== 'bk-w12-3'), more.join(' ')).toBe(true);
    now = await mine(s, SID, 'load'); expect(bk(now)).toEqual(all); expect(now.words['bk-w12-3']).toEqual(before.words['bk-w12-3']);
    await open(o); await openMore(o); await expect(o.locator('#oldBtn'), 'a saved week opens nothing for the other boy').toBeHidden();

    // ---- the class locks: SOLS Shoroshim closed, Shorashim open
    await newLock(true); await lock('sols-shoroshim', 'Close'); await lock('shorashim', 'Open'); await open(s); await openOld(); await expect(s.locator('#oldGo')).toBeVisible(); await s.locator('#solsLink').click(); await s.waitForURL(/\/sols-shoroshim\//, { timeout: 30000 }); await expect(covered(s)).toBeVisible({ timeout: 60000 }); await shot(s, 'lock-sols-shoroshim-closed');
    // both closed, then SOLS Shoroshim open and Shorashim closed: Shorashim's own lock covers the old words too
    await lock('shorashim', 'Close');
    for (const sols of ['Close', 'Open'] as const) { await lock('sols-shoroshim', sols); await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(covered(s)).toBeVisible({ timeout: 60000 }); await shot(s, 'lock-shorashim-closed-sols-' + sols.toLowerCase()); }
    await lock('shorashim', 'Open'); await open(s); await openOld(); await expect(s.locator('#oldCount')).toContainText('6 words saved');

    // ---- a class still assigned the old list: the entry is there for every boy, and Continue Learning goes by the week as before
    setSource(CLASS, 'booklet'); await teacherPage(); await expect(t.locator('#listName')).toHaveText(/3rd grade booklet/, { timeout: 30000 }); await t.waitForTimeout(1500);
    await open(o); await expect(o.locator('#lvlTag')).toHaveText('Week 4'); await openMore(o); await o.locator('#oldBtn').click(); await expect(o.locator('#oldGo')).toHaveText('Continue Learning'); await fits(o, 'class on the old list', 'class-still-on-the-old-list'); await o.locator('#oldGo').click(); await expect(o.locator('#v-home')).toBeVisible();
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    await newLock(false).catch(e => console.warn('cleanup of the lock switch failed', String(e).slice(0, 200)));
    for (const [p, id] of [[s, SID], [o, OTHER]] as [Page, string][]) { await load(p).catch(() => undefined); await mine(p, id, 'clean').catch(e => console.warn('cleanup failed', String(e).slice(0, 200))); }
    await wipe().catch(e => console.warn('cleanup failed', String(e).slice(0, 200)));
    for (const c of [c1, c2, c3, c4]) await c.close().catch(() => undefined);
    try { tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
  }
});
