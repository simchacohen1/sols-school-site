import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import Lists from '../shorashim/revamp/lists.js';
import { traceIt } from './shorashim-trace';
import { openMore } from './shorashim-nav';

// Shorashim revamp, Level 1 pilot: the teacher switch, the placement test, a no-limit session, and the teacher view (start level, retake).
// Fictional staging accounts and the session's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-revamp-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const WS = 'b3-2026';
const STUDENTS = ['test_student_alef', 'test_student_alef2'];
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const exact = (t: string) => new RegExp('^\\s*' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$');
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: the page must not scroll down (${r.h} > ${r.ih})`).toBeLessThanOrEqual(r.ih + 1);
  expect(r.w, `${what}: the page must not scroll sideways`).toBeLessThanOrEqual(r.iw + 1);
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
}

/* The page speaks English words with the browser voice: this records what it was asked to say, so the test can answer "listen" questions. */
const recordSpeech = async (ctx: any) => ctx.addInitScript(() => {
  document.addEventListener('sols-voice', (e: any) => { (window as any).__spoken = e.detail.text; });
});

/* Every English word on screen must have its own 🔊 (for boys who cannot read it), and tapping it must ask the browser voice to say exactly that word. */
async function assertAudio(p: Page, what: string, shotName?: string) {
  const r = await p.evaluate(() => {
    const vis = (el: Element) => !!(el as HTMLElement).offsetParent;
    const bad: string[] = [], words: string[] = [];
    const sayOf = (el: Element, holder: Element | null) => (holder && holder.querySelector('button.say, button.speak')) as HTMLElement | null;
    document.querySelectorAll('#v-q:not(.hidden) #choices .choice:not(.he), #v-q:not(.hidden) #matchEn .choice').forEach(el => {
      if (!vis(el)) return;   // the match board keeps its old buttons while it is hidden
      const t = (el.textContent || '').trim(), b = sayOf(el, el.closest('.cw'));
      if (!b || b.dataset.say !== t || !vis(b)) bad.push('choice ' + t); else words.push(t);
    });
    const pe = document.querySelector('#v-q:not(.hidden) #qPrompt .en');
    if (pe) { const t = (pe.textContent || '').trim(), b = sayOf(pe, pe.parentElement); if (!b || b.dataset.say !== t || !vis(b)) bad.push('prompt ' + t); else words.push(t); }
    document.querySelectorAll('#v-more:not(.hidden) .tile:not(.new) .en').forEach(el => { const b = el.querySelector('button.say') as HTMLElement | null; if (!b || !(el.textContent || '').includes(b.dataset.say || '#')) bad.push('tile ' + el.textContent); else words.push(b.dataset.say || ''); });
    const fb = document.querySelector('#v-q:not(.hidden) #feedback'); const learnFb = fb && (fb.textContent || '').trim() && !document.querySelector('#unsureBtn:not(.hidden)');
    if (learnFb && !fb!.querySelector('button.say')) bad.push('feedback');
    return { bad, words };
  });
  expect(r.bad, what + ': an English word without its 🔊').toEqual([]);
  if (shotName) await shot(p, shotName);
  if (r.words.length) {   // tap the last one: it must ask the voice to say exactly that word
    const last = r.words[r.words.length - 1];
    await p.evaluate(() => { (window as any).__spoken = ''; });
    // only a visible 🔊: other screens (a hidden word card or game board) keep their own copy of the same word's button
    await p.locator(`button[data-say="${last.replace(/"/g, '\\"')}"]:visible`).first().click();
    expect(await p.evaluate(() => (window as any).__spoken), what + ': tapping 🔊 must speak the word').toBe(last);
  }
  return r.words.length;
}

/* Reads the question on screen: which word is asked, and which choice is the right one. */
async function readQuestion(p: Page, bank: any) {
  const byHe = new Map<string, any>(bank.entries.map((e: any) => [e.he, e]));
  const heText = (await p.locator('#qPrompt .he').allTextContents())[0];
  const enText = (await p.locator('#qPrompt .en').allTextContents())[0];
  const labels = await p.locator('#choices .choice').allTextContents();
  if (heText) { const e = byHe.get(heText); return { entry: e, answer: e?.en as string, kind: 'heb' }; }
  const meaning = enText || (await p.evaluate(() => (window as any).__spoken));
  const answer = labels.find(l => byHe.get(l)?.en === meaning) as string;   // wrong choices never share the meaning, so only one fits
  return { entry: byHe.get(answer), answer, kind: enText ? 'en' : 'listen' };
}

/* The placement test as a boy who knows every word below `knowsBelow` and taps "Not sure" on the rest. */
async function takePlacement(p: Page, bank: any, knowsBelow: number, shots: boolean) {
  p.setDefaultTimeout(20000);   // fail fast instead of hanging
  await expect(p.locator('#v-pintro')).toBeVisible({ timeout: 45000 });
  await noScroll(p, 'placement intro');
  if (shots) await shot(p, 'placement-test-intro');
  await p.locator('#pstartBtn').click();
  let asked = 0, sure = 0;
  for (let guard = 0; guard < 150; guard++) {
    if (await p.locator('#v-pdone:not(.hidden)').count()) break;
    const q = p.locator('#v-q:not(.hidden)');
    if (!(await q.count())) { await p.waitForTimeout(150); continue; }
    await expect(p.locator('#unsureBtn')).toBeVisible();
    await expect(p.locator('#unsureBtn')).toBeEnabled();
    const info = await readQuestion(p, bank);
    asked++;
    await assertAudio(p, 'placement question ' + asked, shots && asked === 1 ? 'AUDIO-placement-test-question-with-speaker-buttons' : undefined);
    await noScroll(p, 'placement question');
    if (shots && asked === 1) await shot(p, 'placement-test-question-with-not-sure');
    if (info.entry && info.entry.level < knowsBelow) {
      sure++;
      await p.locator('#choices .choice').filter({ hasText: exact(info.answer) }).first().click();
    } else await p.locator('#unsureBtn').click();
    // the test never shows whether an answer was right
    await expect(p.locator('#choices .choice.right, #choices .choice.wrong')).toHaveCount(0);
    await p.waitForTimeout(450);
  }
  await expect(p.locator('#v-pdone')).toBeVisible({ timeout: 20000 });
  await noScroll(p, 'placement result');
  if (shots) await shot(p, 'placement-test-result');
  return { asked, sure };
}

/* A sitting with no limit: answers `count` questions (every one right unless its number is in wrongOn), then taps "I'm done for now". */
async function playSitting(p: Page, bank: any, count: number, wrongOn: number[], shots: boolean) {
  const byHe = new Map<string, any>(bank.entries.map((e: any) => [e.he, e]));
  let wrongLeft = wrongOn.length;
  const stats: any = { asked: 0, intros: 0, games: 0, masteredSeen: 0, wrong: 0, introLevels: [] as number[] };
  let lastKey = '';
  p.setDefaultTimeout(15000);   // a click on something that is not there must fail fast
  // keep going past `count` (up to 40 more) until the deliberate wrong answer has had a multiple-choice question to land on
  for (let guard = 0; guard < count * 60 && (stats.asked < count || (wrongLeft > 0 && stats.asked < count + 40)); guard++) {
    if (await p.evaluate(() => { const b = document.querySelector('#v-done:not(.hidden) #moreBtn:not(.hidden)') as HTMLElement | null; if (b) b.click(); return !!document.querySelector('#v-done:not(.hidden)'); })) { await p.waitForTimeout(300); continue; }
    if (await p.locator('#v-levelup:not(.hidden)').count()) { await p.locator('#luGo').click().catch(() => undefined); continue; }
    if (await p.locator('#v-meet:not(.hidden)').count()) {   // a new word is met here (the batch of 5, one after another); also a new shoresh before its game
      stats.meets = (stats.meets || 0) + 1;
      if (/new word \d+ of \d+/i.test((await p.locator('#meetHead').textContent().catch(() => '')) || '')) {
        const plain = (t: string) => t.replace(/[\u0591-\u05C7]/g, '').trim();
        const raw = ((await p.locator('#meetHe').textContent().catch(() => '')) || '').trim(), he = plain(raw);
        const e = byHe.get(raw) || bank.entries.find((x: any) => plain(x.he) === he);
        stats.intros++; stats.introLevels.push(e?.level);
        if (shots && stats.intros === 1) await shot(p, 'session-new-word-met');
      }
      await p.locator('#meetGo').click().catch(() => undefined); continue;
    }
    if (await p.locator('#v-review:not(.hidden)').count()) { stats.reviews = (stats.reviews || 0) + 1; await p.locator('#rvSkip').click().catch(() => undefined); continue; }   // quick review (every 3 rounds)
    if (await p.locator('#v-intro:not(.hidden)').count()) {
      const he = ((await p.locator('#introBox .front .he').first().textContent().catch(() => '')) || '').trim();
      if (he) { stats.intros++; stats.introLevels.push(byHe.get(he)?.level); }
      if (shots && stats.intros === 1) await shot(p, 'session-new-word-shown-once');
      await p.evaluate(() => { const b = document.querySelectorAll('#introBox [data-bi]'); (b[b.length - 1] as HTMLElement | undefined)?.click(); });
      await p.waitForTimeout(250); continue;
    }
    if (!(await p.locator('#v-q:not(.hidden)').count())) { await p.waitForTimeout(150); continue; }
    const key = (await p.locator('#roundNo').textContent() || '') + (await p.locator('#qCount').textContent() || '');
    const game = (await p.locator('#v-q').getAttribute('data-game')) || '';
    if (key !== lastKey) {
      lastKey = key; stats.asked++;
      await noScroll(p, 'question (' + game + ')');
      if (['match', 'memory', 'drag'].includes(game)) stats.games++;
      if (['mc', 'mc2', 'odd'].includes(game)) await assertAudio(p, 'session question ' + stats.asked);
    }
    if (await p.evaluate(() => { const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) b.click(); return !!b; })) { await p.waitForTimeout(200); continue; }
    if (game === 'trace') {
      await traceIt(p);
    } else if (['mc', 'mc2', 'odd'].includes(game) && (await p.locator('#choices .choice:not(:disabled)').count())) {
      const info = await readQuestion(p, bank);
      const labels = await p.locator('#choices .choice').allTextContents();
      const goWrong = wrongLeft > 0 && stats.asked >= wrongOn[0];
      if (goWrong) wrongLeft--;
      const pickLabel = goWrong ? labels.find(l => l !== info.answer)! : info.answer;
      if (goWrong) stats.wrong++;
      await p.locator('#choices .choice').filter({ hasText: exact(pickLabel) }).first().click();
      if (goWrong) { await expect(p.locator('#choices .choice.wrong')).toHaveCount(1); await expect(p.locator('#choices .choice.right')).toHaveCount(1); await expect(p.locator('#nextBtn')).toBeVisible(); if (shots) await shot(p, 'session-wrong-answer-shows-the-right-one'); }
    } else if (await p.locator('#matchBoard:not(.hidden)').count()) {
      await p.evaluate((map: Record<string, string>) => {
        const t = (el: Element) => (el.textContent || '').trim();
        for (const h of Array.from(document.querySelectorAll('#matchHe .choice'))) {
          const en = Array.from(document.querySelectorAll('#matchEn .choice:not(.done)')).find(x => t(x) === map[t(h)]);
          if (en) { (h as HTMLElement).click(); (en as HTMLElement).click(); }
        }
      }, Object.fromEntries(bank.entries.map((x: any) => [x.he, x.en])));
    } else {
      await p.evaluate((map: Record<string, string>) => {
        const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 2 && r.height > 2 && !(e as HTMLButtonElement).disabled; };
        const q = (sel: string) => Array.from(document.querySelectorAll(sel)).filter(vis)[0] as HTMLElement | undefined;
        // a boy who knows the words: answer the meaning games right (only tracing, flashcards and memory are practice now, so guessing would never master a word)
        const t = (el: Element | null) => ((el && el.textContent) || '').trim(), board = document.querySelector('#gameBoard:not(.hidden)');
        if (board) {
          const dd = board?.querySelector('.ddword:not(.gone)') as HTMLElement | null; if (dd) { const w = (window as any).__spoken, n = Array.isArray(w) ? w.length : 0; dd.click(); (board!.querySelector('.ddslot[data-id="' + dd.dataset.id + '"] .ddplace') as HTMLElement).click(); if (Array.isArray(w)) w.length = n; return; }   // drag and drop: it says the word he placed (the owner asked for that)
          const tf = board.querySelector('.tfpair');
          if (tf) { const yes = map[t(tf.querySelector('.he'))] === t(tf.querySelector('.en')); const b = q(yes ? '#gameBoard .tfyes' : '#gameBoard .tfno'); if (b) { b.click(); return; } }
          const en = t(board.querySelector('.gprompt .en')), he = t(board.querySelector('.gprompt.he'));
          const opts = Array.from(board.querySelectorAll('.target:not(.right):not(.wrong), .choices .choice')).filter(vis) as HTMLElement[];
          const right = en ? opts.find(o => map[t(o)] === en) : (he ? opts.find(o => t(o) === map[he]) : undefined);
          if (right) { right.click(); return; }
        }
        (q('#gameBoard:not(.hidden) [data-bi]') || q('#gameBoard:not(.hidden) .tfyes') || (() => { const d = Array.from(document.querySelectorAll('#gameBoard:not(.hidden) .mc.down')).filter(vis); return d[Math.floor(Math.random() * d.length)] as HTMLElement | undefined; })() || q('#gameBoard:not(.hidden) #spotCheck') || q('#gameBoard:not(.hidden) .target:not(.right):not(.wrong)') || q('#gameBoard:not(.hidden) .choice') || q('#choices .choice'))?.click();
      }, Object.fromEntries(bank.entries.map((x: any) => [x.he, x.en])));
    }
    if ((await p.locator('#feedback').textContent().catch(() => ''))?.includes('Mastered')) stats.masteredSeen++;
    await p.waitForTimeout(300);
  }
  // no end by itself: still in a round after all of these, until he stops
  await expect(p.locator('#v-q:not(.hidden), #v-intro:not(.hidden), #v-done:not(.hidden), #v-meet:not(.hidden), #v-review:not(.hidden)').first()).toBeVisible();
  if (await p.locator('#v-review:not(.hidden)').count()) await p.locator('#rvSkip').click();
  if (await p.locator('#v-meet:not(.hidden)').count()) await p.locator('#meetGo').click();
  if (await p.locator('#v-done:not(.hidden)').count() === 0) {
    if (await p.locator('#v-intro:not(.hidden)').count()) await p.evaluate(() => { const b = document.querySelectorAll('#introBox [data-bi]'); (b[b.length - 1] as HTMLElement | undefined)?.click(); });
    await p.locator('#stopBtn').click({ timeout: 20000 }).catch(async () => { await p.waitForTimeout(1500); await p.locator('#stopBtn').click(); });
  }
  // a level finished by his very last answer is celebrated first, then his results
  for (let i = 0; i < 6; i++) { await expect(p.locator('#v-done:not(.hidden), #v-levelup:not(.hidden)').first()).toBeVisible({ timeout: 15000 }); if (await p.locator('#v-done:not(.hidden)').count()) break; await p.locator('#luGo').click(); }
  await expect(p.locator('#v-done:not(.hidden)')).toBeVisible();
  return stats;
}

/* Removes everything the test wrote under the new node for this class (as the owner). A run that was stopped half way leaves data behind, so it also runs before the test. */
async function wipeNode(ownerCtx: any, CLASS: string) {
  try {
    const o = await ownerCtx.newPage();
    await signInAdult(o, ownerAccount, SITE);
    await o.goto(SITE + '/', { waitUntil: 'load' });
    await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    await o.waitForTimeout(1500);
    await o.evaluate(async ([cls, ids]: any) => {
      const db = (window as any).firebase.database();
      for (const id of ids) await db.ref(`shorashimPath/b3-2026/${cls}/students/${id}`).remove().catch(() => undefined);
      await db.ref(`shorashimPath/b3-2026/${cls}/settings`).remove().catch(() => undefined);
    }, [CLASS, STUDENTS]);
    await o.close();
  } catch (e) { console.warn('cleanup of shorashimPath data failed', e); }
}

const readNode = (p: Page, cls: string, sub: string) => p.evaluate(async ([c, s]) => {
  const db = (window as any).firebase.database(); const sid = sessionStorage.getItem('b3Games_studentId');
  return (await db.ref(`shorashimPath/b3-2026/${c}/students/${sid}${s ? '/' + s : ''}`).once('value')).val();
}, [cls, sub]);

test('Shorashim Level 1: placement test, a no-limit session, teacher sets level and asks for a retake, boys cannot read each other', async ({ browser }) => {
  test.setTimeout(25 * 60 * 1000);
  const bank = Lists.halves(JSON.parse(fs.readFileSync('shorashim/revamp/bank.json', 'utf8')));
  let CLASS = '';
  try { tempClass('delete', 'TEST-SHORASHIM-L1'); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', 'shorashim-l1', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const tCtx = await browser.newContext({ viewport: view });
  const sCtx = await browser.newContext({ viewport: view });
  const s2Ctx = await browser.newContext({ viewport: view });
  const ownerCtx = await browser.newContext({ viewport: view });
  await recordSpeech(sCtx); await recordSpeech(s2Ctx);
  await wipeNode(ownerCtx, CLASS);   // data left by an earlier run that was stopped half way
  const T0 = Date.now();
  const nameA = alef[0].name, nameB = alef[1].name;
  try {
    const t = await tCtx.newPage(), s = await sCtx.newPage(), s2 = await s2Ctx.newPage();
    for (const p of [t, s, s2]) p.on('dialog', d => d.accept().catch(() => undefined));
    await signInAdult(t, teacherAccount, SITE);
    await signInBoy(s, alef[0], CLASS);

    // 1. No separate on/off switch (owner, 2026-12-14): with Shorashim open for the class the boy goes straight in

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 1');
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-pintro')).toBeVisible({ timeout: 45000 });
    await expect(s.locator('#v-blocked')).toBeHidden();
    await noScroll(s, 'boy page, first open');

    // 2. The teacher page has no switch any more, only the note about the usual open/close

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 2');
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#enabled')).toHaveCount(0);
    await expect(t.locator('#gateNote')).toBeVisible();
    // before any boy has taken the test the teacher sees "not tested yet"
    await expect(t.locator('#boysBody tr', { hasText: nameA })).toContainText('not tested yet');
    await noScroll(t, 'teacher page before the tests');

    // 3. Boy A (knows almost nothing) takes the placement test: "Not sure" every time, so he starts at level 1 after one level (5 words)

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 3');
    await s.reload({ waitUntil: 'domcontentloaded' });
    const a = await takePlacement(s, bank, 1, true);
    expect(a.asked).toBe(5);
    await expect(s.locator('#pdoneText')).toHaveText('Your words are ready!');
    await s.locator('#pgoBtn').click();
    await expect(s.locator('#v-home')).toBeVisible();
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '1');
    await noScroll(s, 'boy A home after the test');
    await shot(s, 'boy-A-home-level-1');

    // 4. Boy B (knows levels 1 to 5) takes the test and starts at level 6, with the words he knew saved as "known, to be confirmed"

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 4');
    await signInBoy(s2, alef[1], CLASS);
    await s2.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    const b = await takePlacement(s2, bank, 6, true);
    expect(b.asked).toBeLessThanOrEqual(30);
    expect(b.sure).toBeGreaterThanOrEqual(8);
    await expect(s2.locator('#pdoneText')).toHaveText('Your words are ready!');
    await expect(s2.locator('#pdoneSub')).toContainText('come back once in review');
    const bWords = await readNode(s2, CLASS, 'words');
    const placed = Object.values(bWords || {}) as any[];
    expect(placed.length).toBe(b.sure);
    expect(placed.every(w => w.src === 'placed' && w.pk === 1 && w.s === 'mastered')).toBe(true);
    const bProf = await readNode(s2, CLASS, 'profile');
    expect(bProf.start, 'saved as a level of the new kind').toBe(6.5); expect(bProf.startBy).toBe('test');
    await s2.locator('#pgoBtn').click();
    await expect(s2.locator('#lvlTag')).toHaveAttribute('data-level', '6');
    await noScroll(s2, 'boy B home after the test');
    await shot(s2, 'boy-B-home-level-6');
    // a boy cannot read another boy's node
    const peek = await s2.evaluate(async ([cls, other]) => {
      try { await (window as any).firebase.database().ref(`shorashimPath/b3-2026/${cls}/students/${other}`).once('value'); return 'allowed'; } catch (e: any) { return String(e.code || e.message); }
    }, [CLASS, STUDENTS[0]]);
    expect(peek).toMatch(/permission/i);

    // 5. Boy A plays a long sitting with no daily limit: many new words, a quick game, words mastered, one wrong answer on purpose

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 5');
    await s.locator('#startBtn').click();
    const sitA = await playSitting(s, bank, 70, [9], true);
    expect(sitA.intros, 'several new words in one sitting, no daily limit').toBeGreaterThanOrEqual(3);
    expect(sitA.games, 'a quick game now and then (which games come up is by chance)').toBeGreaterThanOrEqual(1);
    expect(sitA.wrong).toBe(1);
    await noScroll(s, 'done screen');
    await expect(s.locator('#stN')).toHaveText(/^\d+$/);
    await expect(s.locator('#moreBtn')).toBeVisible();
    await shot(s, 'session-finished-keep-going-offered');
    // it was saved: after a refresh the words are still his, and he is NOT asked to take the test again
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    // his words are still his: the home count is what is saved, and every word of his level shows as it is saved. (He may have mastered all he started,
    // so his next level can be all new: the test must not expect a started word there.)
    const kept: Record<string, any> = await readNode(s, CLASS, 'words') || {}, keptMastered = Object.values(kept).filter((w: any) => w.s === 'mastered').length;
    expect(Object.keys(kept).length, 'his words were saved').toBeGreaterThanOrEqual(5);
    await expect(s.locator('#tally .tl.mastered'), 'the mastered count on home is the saved one').toHaveAttribute('data-n', String(keptMastered));
    await openMore(s); await expect(s.locator('#tiles .tile').first()).toBeVisible();
    const tiles = await s.locator('#tiles .tile').evaluateAll(l => l.map((x: any) => ({ id: x.dataset.id, m: x.classList.contains('m'), l: x.classList.contains('l') })));
    for (const t of tiles) expect(t.m, t.id + ': shown as mastered only when it is saved as mastered').toBe(kept[t.id]?.s === 'mastered');
    expect(tiles.filter(t => kept[t.id] && !t.m && !t.l && kept[t.id].s === 'learning').map(t => t.id), 'no word he is learning shows as new').toEqual([]);
    expect(await assertAudio(s, 'home tiles')).toBeGreaterThanOrEqual(1);
    await shot(s, 'boy-A-home-after-refresh-words-remembered');
    const aWords = await readNode(s, CLASS, 'words');
    expect(Object.keys(aWords).length).toBeGreaterThanOrEqual(5);   // his 5 learning words at least: tracing and flashcards are practice only, so new words come in only as meaning games master the old ones
    expect(Object.values(aWords).some((w: any) => Object.keys(w.right || {}).length >= 1)).toBe(true);

    // 6. Boy B plays: his new words come from his starting level or higher, and his known words are not taught as new

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 6');
    await s2.locator('#startBtn').click();
    const sitB = await playSitting(s2, bank, 30, [], false);
    expect(sitB.introLevels.every(l => l >= 6)).toBe(true);
    const bNow = await readNode(s2, CLASS, 'words');
    for (const id of Object.keys(bWords)) expect(bNow[id].src).toBe('placed');

    // 7. The teacher sees both boys' starting levels, changes one, and asks for a retake of the other

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 7');
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#boysBody tr')).toHaveCount(2, { timeout: 45000 });
    const rowA = t.locator('#boysBody tr', { hasText: nameA }), rowB = t.locator('#boysBody tr', { hasText: nameB });
    await expect(rowA.locator('.startsel')).toHaveValue('1');
    await expect(rowB.locator('.startsel')).toHaveValue('6');
    await expect(rowA).toContainText('from the test');
    await noScroll(t, 'teacher page with data');
    await shot(t, 'teacher-view-starting-levels-and-progress');
    // a level he has not reached yet: levels he already finished stay finished, so a lower start would not move him
    const newStart = String(Math.floor(Number((await readNode(s, CLASS, 'profile')).level)) + 2); expect(Number(newStart)).toBeGreaterThan(2);
    await rowA.locator('.startsel').selectOption(newStart);
    await expect(t.locator('#status')).toHaveText('Saved');
    await expect(rowA).toContainText('set by you');
    await rowB.locator('.retake').click();
    await expect(t.locator('#status')).toHaveText('Saved');
    await expect(rowB).toContainText('retake asked');
    await noScroll(t, 'teacher page after changes');
    await shot(t, 'teacher-changed-a-level-and-asked-for-a-retake');
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#boysBody tr', { hasText: nameA }).locator('.startsel')).toHaveValue(newStart);
    await expect(t.locator('#boysBody tr', { hasText: nameB })).toContainText('retake asked');

    // 8. Boy A opens the page: his level is now the one the teacher set (no test). Boy B must take the test again.

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 8');
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', String(newStart));
    await shot(s, 'boy-A-now-on-the-level-the-teacher-set');
    await s2.reload({ waitUntil: 'domcontentloaded' });
    const b2 = await takePlacement(s2, bank, 3, false);
    expect(b2.asked).toBeLessThanOrEqual(20);
    await expect(s2.locator('#pdoneText')).toHaveText('Your words are ready!');
    await s2.reload({ waitUntil: 'domcontentloaded' });
    await expect(s2.locator('#v-home')).toBeVisible({ timeout: 45000 });   // the retake is done: not asked again
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#boysBody tr', { hasText: nameB }).locator('.startsel')).toHaveValue('3');
    await expect(t.locator('#boysBody tr', { hasText: nameB })).not.toContainText('retake asked');

    // 9. A smaller laptop window (1280x720): the pages still fit on one screen

    console.log('[t+' + Math.round((Date.now() - T0) / 1000) + 's] step 9');
    for (const p of [s, t]) await p.setViewportSize({ width: 1280, height: 720 });
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await noScroll(s, 'boy home at 1280x720');
    await s.locator('#startBtn').click();
    await expect(s.locator('#v-intro:not(.hidden), #v-q:not(.hidden), #v-meet:not(.hidden), #v-review:not(.hidden)').first()).toBeVisible();
    await noScroll(s, 'question at 1280x720');
    // get past a new-word card, Meet the shoresh or a quick review to a question, where "I'm done for now" shows
    for (let i = 0; i < 20 && !(await s.locator('#v-q:not(.hidden) #stopBtn:not(.hidden)').count()); i++) {
      await s.evaluate(() => {
        const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
        const b = document.querySelectorAll('#v-intro:not(.hidden) #introBox [data-bi]');
        (b.length ? b[b.length - 1] as HTMLElement : (q('#v-meet:not(.hidden) #meetGo') || q('#v-review:not(.hidden) #rvSkip')))?.click();
      });
      await s.waitForTimeout(400);
    }
    await s.locator('#stopBtn').click();
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#boysBody tr')).toHaveCount(2, { timeout: 45000 });
    await noScroll(t, 'teacher page at 1280x720');
  } finally {
    // clean up: the boys' new-node data (as owner), then the temporary class
    await wipeNode(ownerCtx, CLASS);
    try { tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([tCtx, sCtx, s2Ctx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
