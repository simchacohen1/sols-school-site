import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { setSource } from './shorashim-nav';
import { traceIt } from './shorashim-trace';

// Shorashim revamp: the teacher chooses the word list for his class (built in, or his own), and the boys' placement test, practice and games use only that list.
// Fictional staging accounts and the session's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-lists-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || alef.length < 1 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const WS = 'b3-2026';
const STUDENTS = ['test_student_alef'];
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: the page must not scroll down (${r.h} > ${r.ih})`).toBeLessThanOrEqual(r.ih + 1);
  expect(r.w, `${what}: the page must not scroll sideways`).toBeLessThanOrEqual(r.iw + 1);
};
const dialogFits = async (p: Page, sel: string, what: string) => {
  const r = await p.locator(sel).evaluate((el: HTMLElement) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, ih: innerHeight, iw: innerWidth, sh: el.scrollHeight, ch: el.clientHeight }; });
  expect(r.top, what + ' top').toBeGreaterThanOrEqual(0); expect(r.bottom, what + ' bottom').toBeLessThanOrEqual(r.ih + 1);
  expect(r.left, what + ' left').toBeGreaterThanOrEqual(0); expect(r.right, what + ' right').toBeLessThanOrEqual(r.iw + 1);
  expect(r.sh, what + ': the box itself must not scroll (only lists inside it)').toBeLessThanOrEqual(r.ch + 1);
};

async function signInBoy(p: Page, acct: { name: string; passcode: string }, cls: string) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(acct.name);
  await p.locator('#classPinInput').fill(acct.passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + cls.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  // The home page moves a boy to whichever of his classes has a live lesson. The shared test boy is also in other runs' classes,
  // so make sure he is in THIS run's class (Change class is a choice the home page keeps).
  const classNow = () => p.evaluate(() => sessionStorage.getItem('b3Games_studentClass') || '');
  await p.waitForTimeout(4000);
  for (let i = 0; i < 3 && await classNow() !== cls; i++) {
    console.log('the boy was moved to ' + await classNow() + ', back to ' + cls);
    await p.locator('#changeClassLink').click();
    await p.locator(`#changeClassList [data-class-id="${cls}"]`).click();
    await expect.poll(classNow, { timeout: 30000 }).toBe(cls);
    await p.waitForTimeout(3000);
  }
  expect(await classNow(), 'the boy is signed in to the class of this run').toBe(cls);
}

/* every word on the question screen (Hebrew, English, answer choices, match game) must be a word of the class list */
async function onlyListWords(p: Page, allowed: Set<string>, what: string) {
  const texts: string[] = await p.evaluate(() => {
    const vis = (el: Element) => !!(el as HTMLElement).offsetParent;
    const out: string[] = [];
    document.querySelectorAll('#qPrompt .he, #qPrompt .en, #choices .choice, #matchHe .choice, #matchEn .choice, #introBox .he, #introBox .en, #gameBoard .gprompt .en, #gameBoard .gprompt.he, #gameBoard .target, #gameBoard .mc, #gameBoard .tfpair .he, #gameBoard .tfpair .en, #gameBoard .rc .choice').forEach(el => { if (vis(el)) out.push((el.textContent || '').trim()); });
    const spoken = (window as any).__spoken; if (spoken) out.push(spoken);
    return out;
  });
  const lower = new Set(Array.from(allowed, a => a.toLowerCase()));   // the Whack banner shows its word in capitals
  const outside = texts.filter(t => t && !/^\d+$/.test(t) && !allowed.has(t) && !lower.has(t.toLowerCase()));
  expect(outside, what + ': words from outside the class list on screen').toEqual([]);
  return texts.length;
}
const recordSpeech = async (ctx: any) => ctx.addInitScript(() => {
  document.addEventListener('sols-voice', (e: any) => { (window as any).__spoken = e.detail.text; });
});

/* the placement test with "Not sure" every time (it ends after one level: 5 words), checking every question */
async function takeTest(p: Page, allowed: Set<string>, what: string) {
  await expect(p.locator('#v-pintro')).toBeVisible({ timeout: 45000 });
  await p.locator('#pstartBtn').click();
  let asked = 0;
  for (let g = 0; g < 120; g++) {
    if (await p.locator('#v-pdone:not(.hidden)').count()) break;
    if (!(await p.locator('#v-q:not(.hidden)').count())) { await p.waitForTimeout(150); continue; }
    await expect(p.locator('#unsureBtn')).toBeEnabled();
    await onlyListWords(p, allowed, what + ' test question ' + (asked + 1));
    asked++;
    await noScroll(p, what + ' test question');
    await p.locator('#unsureBtn').click();
    await p.waitForTimeout(450);
  }
  await expect(p.locator('#v-pdone')).toBeVisible({ timeout: 20000 });
  expect(asked).toBeGreaterThanOrEqual(5);
  await p.locator('#pgoBtn').click();
  await expect(p.locator('#v-home')).toBeVisible();
}

/* a practice sitting over several short rounds: answers `count` questions in whatever game comes (first choice, the right pairs in match), every screen checked */
async function practice(p: Page, allowed: Set<string>, pairs: Map<string, string>, count: number, what: string) {
  let asked = 0, games = 0, lastKey = '';
  p.setDefaultTimeout(15000);   // a click on something that is not there must fail fast, not hang
  for (let g = 0; g < count * 60 && asked < count; g++) {
    if (await p.evaluate(() => { const b = document.querySelector('#v-done:not(.hidden) #moreBtn:not(.hidden)') as HTMLElement | null; if (b) b.click(); return !!document.querySelector('#v-done:not(.hidden)'); })) { await p.waitForTimeout(300); continue; }
    if (await p.locator('#v-levelup:not(.hidden)').count()) { await p.locator('#luGo').click(); continue; }
    if (await p.locator('#v-meet:not(.hidden)').count()) { await p.locator('#meetGo').click().catch(() => undefined); continue; }   // Meet the shoresh
    if (await p.locator('#v-review:not(.hidden)').count()) { await p.locator('#rvSkip').click().catch(() => undefined); continue; }   // quick review
    if (await p.locator('#v-intro:not(.hidden)').count()) { await onlyListWords(p, allowed, what + ' new word'); await p.locator('#introBox [data-bi]').last().click(); continue; }
    if (!(await p.locator('#v-q:not(.hidden)').count())) { await p.waitForTimeout(150); continue; }
    const key = (await p.locator('#roundNo').textContent() || '') + (await p.locator('#qCount').textContent() || '');
    const game = await p.locator('#v-q').getAttribute('data-game') || '';
    if (key !== lastKey) {
      lastKey = key; asked++;
      if (!['findshoresh', 'spotwords'].includes(game)) await onlyListWords(p, allowed, what + ' question ' + asked + ' (' + game + ')');   // the shoresh games use the shoresh bank's own words
      if (['match', 'memory'].includes(game)) games++;
    }
    if (await p.evaluate(() => { const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) b.click(); return !!b; })) continue;
    if (game === 'trace') {
      await traceIt(p);
    } else if (await p.locator('#matchBoard:not(.hidden)').count()) {
      await p.evaluate((map: Record<string, string>) => {   // exact text, so a word that sits inside another word's text is never mistaken for it
        const t = (el: Element) => (el.textContent || '').trim();
        for (const h of Array.from(document.querySelectorAll('#matchHe .choice'))) {
          const en = Array.from(document.querySelectorAll('#matchEn .choice:not(.done)')).find(x => t(x) === map[t(h)]);
          if (en) { (h as HTMLElement).click(); (en as HTMLElement).click(); }
        }
      }, Object.fromEntries(pairs));
    } else {
      await p.evaluate(() => {
        const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 2 && r.height > 2 && !(e as HTMLButtonElement).disabled; };
        const q = (sel: string) => Array.from(document.querySelectorAll(sel)).filter(vis)[0] as HTMLElement | undefined;
        const dd = document.querySelector('#gameBoard:not(.hidden)')?.querySelector('.ddword:not(.gone)') as HTMLElement | null; if (dd) { const w = (window as any).__spoken, n = Array.isArray(w) ? w.length : 0; dd.click(); (document.querySelector('#gameBoard:not(.hidden)')!.querySelector('.ddslot[data-id="' + dd.dataset.id + '"] .ddplace') as HTMLElement).click(); if (Array.isArray(w)) w.length = n; return; }   // drag and drop: it says the word he placed (the owner asked for that)
        (q('#gameBoard:not(.hidden) [data-bi]') || q('#gameBoard:not(.hidden) .tfyes') || (() => { const d = Array.from(document.querySelectorAll('#gameBoard:not(.hidden) .mc.down')).filter(vis); return d[Math.floor(Math.random() * d.length)] as HTMLElement | undefined; })() || q('#gameBoard:not(.hidden) #spotCheck') || q('#gameBoard:not(.hidden) .target:not(.right):not(.wrong)') || q('#gameBoard:not(.hidden) .choice') || q('#choices .choice'))?.click();
      });
    }
    await p.waitForTimeout(300);
  }
  await expect(p.locator('#v-done')).toBeHidden();
  return { asked, games };
}

test('Shorashim lists: the teacher picks a built-in list, then makes his own; the boy is tested and practices on only those words', async ({ browser }) => {
  test.setTimeout(25 * 60 * 1000);
  const lists = JSON.parse(fs.readFileSync('shorashim/revamp/lists.json', 'utf8')).lists;
  const booklet = lists.find((l: any) => l.key === 'booklet').entries as { he: string; en: string }[];
  const perek18 = lists.find((l: any) => l.key === 'perek18').entries as { he: string; en: string }[];
  let CLASS = '';
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;   // on GitHub the run makes (and deletes) the class and names it here; locally the spec makes its own
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-L2'); } catch (_) { /* nothing left over */ } }
  CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-l2', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const tCtx = await browser.newContext({ viewport: view }), sCtx = await browser.newContext({ viewport: view }), ownerCtx = await browser.newContext({ viewport: view });
  await recordSpeech(sCtx);
  /* remove what the test wrote under shorashimPath (as owner); also run first, so a run that timed out cannot leave data behind */
  const cleanData = async () => {
    try {
      const o = await ownerCtx.newPage();
      await signInAdult(o, ownerAccount, SITE);
      await o.goto(SITE + '/', { waitUntil: 'load' });
      await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
      await o.waitForTimeout(1500);
      await o.evaluate(async ([cls, ids]: any) => {
        const db = (window as any).firebase.database();
        const lists = (await db.ref(`shorashimPath/b3-2026/${cls}/lists`).once('value').catch(() => null))?.val() || {};
        for (const id of Object.keys(lists)) await db.ref(`shorashimPath/b3-2026/${cls}/lists/${id}`).remove().catch(() => undefined);
        for (const id of ids) await db.ref(`shorashimPath/b3-2026/${cls}/students/${id}`).remove().catch(() => undefined);
        await db.ref(`shorashimPath/b3-2026/${cls}/settings`).remove().catch(() => undefined);
      }, [CLASS, STUDENTS]);
      await o.close();
    } catch (e) { console.warn('cleanup of shorashimPath data failed', e); }
  };
  const T0 = Date.now(); const step = (s: string) => console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] ' + s);
  let uid = '';
  await cleanData();
  try {
    const t = await tCtx.newPage(), s = await sCtx.newPage();
    for (const p of [t, s]) p.on('dialog', d => d.accept().catch(() => undefined));
    await signInAdult(t, teacherAccount, SITE);
    await signInBoy(s, alef[0], CLASS);

    // 1. The teacher opens his page: the class is on the Vocab list by default (no separate on/off switch since 2026-12-14)
    step('1 teacher page, default list');
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#listName')).toHaveText(/Regular path \(688 words\)/);
    await noScroll(t, 'teacher page, which list is set');
    await shot(t, 'teacher-page-shows-the-list-that-is-set');
    uid = await t.evaluate(() => (window as any).firebase.auth().currentUser.uid);

    // 2. He chooses a built-in list: the 3rd grade booklet
    step('2 choose a perek, then a class that still has the booklet');
    await t.locator('#changeList').click();
    await expect(t.locator('#pickModal')).toBeVisible();
    await expect(t.locator('#builtinRows .rowitem')).toHaveCount(1); await expect(t.locator('#perekGrid .pk')).toHaveCount(50);
    await expect(t.locator('#pickUse')).toBeDisabled();
    await t.locator('#perekGrid [data-key="c-perek18"]').click();
    await expect(t.locator('#pickUse')).toBeEnabled();
    await expect(t.locator('#pickWarn')).toContainText('nobody takes a word check again');
    await dialogFits(t, '#pickModal .mbox', 'list picker');
    await noScroll(t, 'list picker open');
    await shot(t, 'teacher-chooses-a-built-in-list');
    await t.locator('#pickUse').click();
    await expect(t.locator('#listName')).toHaveText(/Perek 18 \(139 words\)/, { timeout: 30000 }); await expect(t.locator('#switchBack')).toHaveText('↩ Back to Regular path');
    setSource(CLASS, 'booklet'); await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#listName')).toHaveText(/3rd grade booklet \(180 words\)/);
    await noScroll(t, 'teacher page with the booklet');

    // 3. The boy takes the word check and practices: only booklet words, never a Vocab word
    step('3 boy on the booklet');
    const bookletSet = new Set<string>(); booklet.forEach(e => { bookletSet.add(e.he); bookletSet.add(e.en); });
    const bookletPairs = new Map(booklet.map(e => [e.he, e.en] as [string, string]));
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#levelTitle')).toHaveText('Week 1', { timeout: 45000 });   // the booklet goes by week (2026-12-23): no word check
    await expect(s.locator('#lvlTag')).toHaveText('Week 1'); await expect(s.locator('[data-tab="booklet"]')).toHaveCount(0);   // no Booklet tab (owner 2026-12-26); the class's own list still works
    await noScroll(s, 'boy home on the booklet');
    const tile = await s.locator('#tiles .tile .he').allTextContents();
    expect(tile.length).toBe(6);
    await shot(s, 'boy-home-on-the-booklet-list');
    await s.locator('#startBtn').click();
    const pb = await practice(s, bookletSet, bookletPairs, 22, 'booklet');
    expect(pb.asked, 'a round of booklet questions, every one from booklet words only').toBeGreaterThanOrEqual(6);   // which games a round uses is random now; each question is checked against the list as it is asked
    await shot(s, 'boy-question-from-the-booklet');
    await s.locator('#stopBtn').click();
    await expect(s.locator('#v-done')).toBeVisible();

    // 4. The teacher makes his own list: pasted words plus two picked from Perek 18, and removes one
    step('4 make my own list');
    await t.locator('#changeList').click();
    await t.locator('#newList').click();
    await expect(t.locator('#editModal')).toBeVisible();
    await expect(t.locator('#editSave')).toBeDisabled();
    await t.locator('#listTitle').fill('Week 3 test');
    await t.locator('#pasteBox').fill('הָלַךְ | walked\nיָשַׁב | sat down\nאָכַל | ate\nשָׁתָה | drank\nstand - עָמַד\nthis line has no hebrew');
    await t.locator('#addPasted').click();
    await expect(t.locator('#pasteNote')).toContainText('5 added');
    await expect(t.locator('#pasteNote')).toContainText('Could not read 1 line');
    await expect(t.locator('#inCount')).toHaveText('5');
    await expect(t.locator('#editWarn')).toContainText('at least 6');                 // still too few
    await expect(t.locator('#editSave')).toBeDisabled();
    await t.locator('#srcSel').selectOption('perek18');
    await t.locator('#srcRows input[type=checkbox]').nth(0).check();
    await t.locator('#srcRows input[type=checkbox]').nth(1).check();
    await t.locator('#srcRows input[type=checkbox]').nth(2).check();
    await t.locator('#srcRows input[type=checkbox]').nth(3).check();                  // nth(1) is the Hebrew word already pasted (sat): it is skipped, not added twice
    await t.locator('#addTicked').click();
    await expect(t.locator('#inCount')).toHaveText('8');
    await t.locator('#inRows [data-rm]').nth(7).click();                              // take the last one out again
    await expect(t.locator('#inCount')).toHaveText('7');
    await expect(t.locator('#editSave')).toBeEnabled();
    await dialogFits(t, '#editModal .mbox', 'list editor');
    await noScroll(t, 'list editor open');
    await shot(t, 'teacher-makes-his-own-list-pasted-and-picked');
    const own = (await t.locator('#inRows .srcrow').evaluateAll(rows => rows.map(r => [r.children[1].textContent, r.children[2].textContent])));
    expect(own.length).toBe(7);
    await t.locator('#editSave').click();
    await expect(t.locator('#pickModal')).toBeVisible();
    await expect(t.locator('#mineRows .rowitem', { hasText: 'Week 3 test' })).toContainText('7 words');
    await dialogFits(t, '#pickModal .mbox', 'list picker with my list');
    await shot(t, 'teacher-picker-with-his-own-list');
    await t.locator('#mineRows .rowitem', { hasText: 'Week 3 test' }).click();
    await t.locator('#pickUse').click();
    await expect(t.locator('#listName')).toHaveText(/Week 3 test \(7 words\)/, { timeout: 30000 });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#listName')).toHaveText(/Week 3 test \(7 words\)/);
    await expect(t.locator('#listNote')).toHaveText('Your own list.');
    await noScroll(t, 'teacher page with his own list');
    await shot(t, 'teacher-page-with-his-own-list-set');

    // 5. The boy: no word check (owner 2026-12-28), practice on only those 7 words
    step('5 boy on my list');
    const ownSet = new Set<string>(); own.forEach(([h, e]) => { ownSet.add(h!); ownSet.add(e!); });
    const ownPairs = new Map(own.map(([h, e]) => [h!, e!] as [string, string]));
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 }); await expect(s.locator('#levelTitle')).toHaveText('My words now');   // the level is shown once (2026-12-13)
    await expect(s.locator('#tiles .tile')).toHaveCount(7);
    await noScroll(s, 'boy home on his teacher\'s own list');
    await shot(s, 'boy-home-on-the-teachers-own-list');
    await s.locator('#startBtn').click();
    const po = await practice(s, ownSet, ownPairs, 12, 'own list');
    expect(po.asked, 'a round goes on for at least 6 questions').toBeGreaterThanOrEqual(6);
    await shot(s, 'boy-question-from-the-teachers-own-list');
    await s.locator('#stopBtn').click();

    // 6. A boy cannot change the list or write a list; the list in use cannot be deleted; a boy sees nothing of other lists' words
    step('6 safety');
    const attempt = await s.evaluate(async ([cls, ws]) => {
      const db = (window as any).firebase.database(), out: string[] = [];
      for (const [path, val] of [[`shorashimPath/${ws}/${cls}/settings/listKey`, 'vocab1'], [`shorashimPath/${ws}/${cls}/lists/c-boyslist1`, { name: 'x', words: { 'x-aaa111': { he: 'א', en: 'a', o: 0 } } }]] as any) {
        try { await db.ref(path).set(val); out.push('allowed'); } catch (e: any) { out.push(String(e.code || e.message)); }
      }
      return out;
    }, [CLASS, WS]);
    expect(attempt.every((a: string) => /permission/i.test(a)), 'boy writes: ' + attempt.join(',')).toBe(true);
    await t.locator('#changeList').click();
    await t.locator('#mineRows .del').first().click();
    await expect(t.locator('#pickWarn')).toContainText('in use');
    await t.locator('#pickCancel').click();

    // 7. Back to a built-in list: the older Perek 18 list, offered only because this class used it. The teacher sees the change.
    step('7 back to Perek 18');
    setSource(CLASS, 'perek18'); await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#listName')).toHaveText(/Perek 18 \(108 words\)/, { timeout: 30000 });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    const pSet = new Set<string>(); perek18.forEach(e => { pSet.add(e.he); pSet.add(e.en); });
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 }); for (const h of await s.locator('#tiles .tile .he').allTextContents()) expect(pSet.has(h), h).toBe(true);
    await noScroll(s, 'boy home on perek 18');
    // the old list of the teacher is kept: it is still there to pick again, and the boys' words of earlier lists are kept in their record

    // 8. The teacher's earlier Shorashim lists (the old tool's library) can be a source too
    step('8 earlier lists as a source');
    let oldLibrary = false;
    try {
      oldLibrary = await t.evaluate(async (u) => {
        const db = (window as any).firebase.database();
        await db.ref('shorashimLibraries/' + u + '/catalog/shorashim').set([
          { id: 'old-1', front: 'רָאָה', english: 'saw', listName: 'Old week 1', hidden: false }, { id: 'old-2', front: 'שָׁמַע', english: 'heard', listName: 'Old week 1', hidden: false },
          { id: 'old-3', front: 'דִּבֶּר', english: 'spoke', listName: 'Old week 1', hidden: false }]);
        return true;
      }, uid);
    } catch (_) { oldLibrary = false; }
    if (oldLibrary) {
      await t.reload({ waitUntil: 'domcontentloaded' });
      await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
      await t.locator('#changeList').click(); await t.locator('#newList').click();
      await expect(t.locator('#srcSel option', { hasText: 'My earlier list: Old week 1 (3)' })).toHaveCount(1);
      await t.locator('#editCancel').click();
      await t.locator('#pickCancel').click();
      await t.evaluate(async (u) => { await (window as any).firebase.database().ref('shorashimLibraries/' + u + '/catalog/shorashim').remove(); }, uid);
    } else test.info().annotations.push({ type: 'note', description: 'the test teacher could not write an earlier library: that source was not exercised' });

    // 9. A smaller laptop window (1280x720): the teacher page and both dialogs still fit
    step('9 small window');
    await t.setViewportSize({ width: 1280, height: 720 }); await s.setViewportSize({ width: 1280, height: 720 });
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await noScroll(t, 'teacher page at 1280x720');
    await t.locator('#changeList').click(); await dialogFits(t, '#pickModal .mbox', 'picker at 1280x720');
    await t.locator('#newList').click(); await dialogFits(t, '#editModal .mbox', 'editor at 1280x720'); await noScroll(t, 'editor at 1280x720');
    await t.locator('#editCancel').click(); await t.locator('#pickCancel').click();
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await noScroll(s, 'boy home at 1280x720');
  } finally {
    await cleanData();
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([tCtx, sCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
