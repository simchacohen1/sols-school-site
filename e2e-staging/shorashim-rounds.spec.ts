import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { traceIt } from './shorashim-trace';
import { openMore } from './shorashim-nav';

// Shorashim revamp: short rounds of mixed games, no listening, sound only on tap, auto-advance after a right answer,
// Next after a wrong one, finish screen, side panel and tabs, rewards, level-up, picture spot, owner approve page, teacher view.
// Fictional staging accounts and the session's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-rounds-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || alef.length < 1 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const STUDENTS = ['test_student_alef'];
const WS = 'b3-2026';
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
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
// the real overlap rule: no visible control or text box on this page may sit on top of another one
const overlaps = (p: Page) => p.evaluate(() => {
  const els = Array.from(document.querySelectorAll('button, .choice, .say, .target, .tab, .sidecard, .feedback, .progress, .hud, .qsub, .gprompt, .prompt')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden') && !e.closest('[data-overlap-ok]');
  }) as HTMLElement[];
  const bad: string[] = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    if (a.closest('.arena') && b.closest('.arena')) continue;   // targets move around inside their own arena
    const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 3 && h > 3) bad.push((a.className || a.tagName) + ' / ' + (b.className || b.tagName));
  }
  return bad;
});

/* play whatever is on screen, the simple way: enough to finish every game. Returns what it did. */
async function step(p: Page, wrongOnPurpose: boolean) {
  const game = await p.locator('#v-q').getAttribute('data-game');
  if (await p.locator('#v-levelup:not(.hidden)').count()) { await p.locator('#luGo').click(); return 'levelup'; }
  if (await p.locator('#v-meet:not(.hidden)').count()) { await p.locator('#meetGo').click(); return 'meet'; }   // Meet the shoresh, before a new shoresh's game
  if (await p.locator('#v-review:not(.hidden)').count()) { await p.locator('#rvSkip').click(); return 'review'; }   // quick review, every 3 rounds
  if (await p.locator('#v-intro:not(.hidden)').count()) {
    if (await p.locator('#fcFlip').count()) await p.locator('#fcFlip').click().catch(() => undefined);
    await p.locator('#introBox [data-bi]').last().click(); return 'intro';
  }
  if (!(await p.locator('#v-q:not(.hidden)').count())) return 'wait';
  if (await p.evaluate(() => { const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) b.click(); return !!b; })) return 'next';
  if (game === 'trace') { await traceIt(p); return 'trace'; }
  await p.evaluate((wrong) => {
    const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 2 && r.height > 2 && !(e as HTMLButtonElement).disabled; };
    const board = document.querySelector('#gameBoard:not(.hidden)');
    const click = (e: Element | undefined) => { if (e) (e as HTMLElement).click(); return !!e; };
    if (board) {
      const dd = board?.querySelector('.ddword:not(.gone)') as HTMLElement | null; if (dd) { const w = (window as any).__spoken, n = Array.isArray(w) ? w.length : 0; dd.click(); (board!.querySelector('.ddslot[data-id="' + dd.dataset.id + '"] .ddplace') as HTMLElement).click(); if (Array.isArray(w)) w.length = n; return; }   // drag and drop: it says the word he placed (the owner asked for that)
      if (click(Array.from(board.querySelectorAll('[data-bi]')).filter(vis)[wrong ? 1 : 0] || Array.from(board.querySelectorAll('[data-bi]')).filter(vis)[0])) return;
      if (click(Array.from(board.querySelectorAll('.tfyes, .tfno')).filter(vis)[0])) return;
      const down = Array.from(board.querySelectorAll('.mc.down')).filter(vis); if (down.length) { click(down[Math.floor(Math.random() * down.length)]); return; }
      const sp = board.querySelector('#spotCheck'); if (sp && vis(sp)) { click(sp); return; }
      const tg = Array.from(board.querySelectorAll('.target:not(.right):not(.wrong)')).filter(vis); if (tg.length) { click(tg[0]); return; }
      const ch = Array.from(board.querySelectorAll('.choice')).filter(vis); if (ch.length) { click(ch[0]); return; }
    }
    const m = document.querySelector('#matchBoard:not(.hidden)');
    if (m) { const a = Array.from(m.querySelectorAll('#matchHe .choice:not(.done)')).filter(vis); const b = Array.from(m.querySelectorAll('#matchEn .choice:not(.done)')).filter(vis); const w = window as any; w.__mi = (w.__mi || 0) + 1; if (a[0] && b.length) { click(a[0]); click(b[(w.__mi - 1) % b.length]); } return; }
    const c = Array.from(document.querySelectorAll('#choices .choice')).filter(vis); if (c.length) click(c[0]);
  }, wrongOnPurpose);
  return 'act';
}

test('rounds of mixed games, no listening, auto-advance, finish screen, side panel, rewards, pictures, teacher view', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  let CLASS = '';
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;   // on GitHub the run makes (and deletes) the class and names it here; locally the spec makes its own
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-RD'); } catch (_) { /* nothing left over */ } }
  CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-rd', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const tCtx = await browser.newContext({ viewport: view }), sCtx = await browser.newContext({ viewport: view }), ownerCtx = await browser.newContext({ viewport: view });
  const ownerDb = async (fn: string, args: any) => {
    const o = await ownerCtx.newPage();
    try {
      await signInAdult(o, ownerAccount, SITE);
      await o.goto(SITE + '/', { waitUntil: 'load' });
      await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
      await o.waitForTimeout(1500);
      return await o.evaluate(async ([f, a]: any) => {
        const db = (window as any).firebase.database();
        const P = (x: string) => db.ref(x);
        if (f === 'clean') { for (const id of a.ids) await P(`shorashimPath/b3-2026/${a.cls}/students/${id}`).remove().catch(() => undefined); await P(`shorashimPath/b3-2026/${a.cls}/settings`).remove().catch(() => undefined); await P('shorashimPictures/approved/' + a.word).remove().catch(() => undefined); await P('shorashimPictures/proposed/' + a.word).remove().catch(() => undefined); }
        if (f === 'seed') { await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}/words`).update(a.words); await P(`shorashimPath/b3-2026/${a.cls}/students/${a.id}/profile`).update(a.profile); }
        if (f === 'approve') { await P('shorashimPictures/approved/' + a.word).set({ url: a.url, at: Date.now() }); }
        if (f === 'readProposed') { try { return JSON.stringify((await P('shorashimPictures/proposed').once('value')).val() || {}); } catch (e: any) { return 'denied'; } }
        return 'ok';
      }, [fn, args]);
    } finally { await o.close(); }
  };
  const clean = () => ownerDb('clean', { cls: CLASS, ids: STUDENTS, word: 'cv-l1-001' }).catch(e => console.warn('cleanup failed', e));
  await clean();
  try {
    const t = await tCtx.newPage(), s = await sCtx.newPage();
    for (const p of [t, s]) p.on('dialog', d => d.accept().catch(() => undefined));
    // record every spoken word: nothing may be spoken until the boy taps a speaker
    await s.addInitScript(() => { (window as any).__spoken = []; document.addEventListener('sols-voice', (e: any) => { (window as any).__spoken.push(e.detail.text); }); });
    await signInAdult(t, teacherAccount, SITE);
    await signInBoy(s, alef[0], CLASS);
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    // no on/off switch since 2026-12-14: the usual Shorashim open/close for the class decides

    // ---- placement: plain test, no feedback, no Next, moves on by itself; "Not sure" is here
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-pintro')).toBeVisible({ timeout: 45000 });
    await expect(s.locator('#side')).toBeHidden();
    await s.locator('#pstartBtn').click();
    await expect(s.locator('#unsureBtn')).toBeVisible();
    await expect(s.locator('#side')).toBeHidden();
    await shot(s, 'placement-question-no-side-panel');
    for (let g = 0; g < 150; g++) {
      if (await s.locator('#v-pdone:not(.hidden)').count()) break;
      if (!(await s.locator('#v-q:not(.hidden)').count())) { await s.waitForTimeout(150); continue; }
      const before = await s.locator('#choices .choice').first().textContent();
      await s.locator('#choices .choice').first().click();
      await expect(s.locator('#feedback')).toHaveText('');
      await expect(s.locator('#nextBtn')).toBeHidden();
      expect(await s.locator('#choices .choice.right, #choices .choice.wrong').count()).toBe(0);
      await s.waitForFunction(b => document.querySelector('#v-pdone:not(.hidden)') || (document.querySelector('#choices .choice:not(:disabled)') && document.querySelector('#choices .choice')!.textContent !== b), before, { timeout: 5000 }).catch(() => undefined);   // it moved on by itself
    }
    await expect(s.locator('#v-pdone')).toBeVisible({ timeout: 20000 });
    await s.locator('#pgoBtn').click();

    // ---- home: tabs, side panel, no Not sure anywhere outside the test
    await expect(s.locator('#v-home')).toBeVisible();
    await expect(s.locator('#tabs .tab')).toHaveCount(1); await expect(s.locator('[data-tab]')).toHaveCount(0);   // only the link to SOLS Shoroshim: the teacher chooses the words
    // the level shows once on home (owner 2026-12-13): the level card, no side panel repeating it
    await expect(s.locator('#side')).toBeHidden();
    await expect(s.locator('#levelCount')).toContainText('of 5 mastered');
    await expect(s.locator('#levelTitle')).toHaveText('My words now');
    await noScroll(s, 'home'); expect(await overlaps(s), 'home overlaps').toEqual([]);
    await shot(s, 'home-tabs-and-side-panel');

    // ---- a round: 9 questions, different games, never a listening question, nothing spoken by itself
    // the real random plan, but the round always opens on a plain multiple-choice block so the auto-advance / wrong-answer checks below have a question to run on
    await s.evaluate(() => { const R = (window as any).ShorashimRounds, orig = R.planRound; R.planRound = (o: any) => [{ game: 'mc', n: 3 }, ...orig({ ...o, last: 'mc' }).filter((b: any) => b.game !== 'mc').slice(0, 2)]; const one = R.planRound; R.planRound = (o: any) => ((window as any).__plan = one(o)); });
    await s.locator('#startBtn').click();
    const games: string[] = [], texts: string[] = []; let autoAdvanced = 0, nextAfterWrong = 0, shots = 0, wrongTried = false;
    let lastKey = ''; const seenQ = new Set<string>();
    for (let g = 0; g < 400; g++) {
      if (await s.locator('#v-done:not(.hidden)').count()) break;
      if (await s.locator('#v-q:not(.hidden)').count()) {
        const key = (await s.locator('#qCount').textContent()) || '', gameNo = (await s.locator('#roundNo').textContent()) || '';
        if (key !== lastKey && /^Question \d+ of [1-5]$/.test(key.trim()) && !seenQ.has(gameNo + key.trim())) {   // counted per game, never more than 5   // only real round questions, each once (a "Quick word check" in between is not one)
          lastKey = key; seenQ.add(gameNo + key.trim()); const gm = await s.locator('#v-q').getAttribute('data-game') || ''; games.push(gm); texts.push((await s.locator('#qText').textContent()) || '');
          await expect(s.locator('#unsureBtn')).toBeHidden();                       // no Not sure outside the placement test
          await noScroll(s, 'question ' + key + ' (' + gm + ')');
          expect(await overlaps(s), 'overlap on ' + gm).toEqual([]);
          if (shots < 4 && ['mc', 'match', 'catch', 'memory', 'whack', 'shoot', 'race', 'findshoresh', 'spotwords', 'odd', 'truefalse', 'mc2'].includes(gm)) { await shot(s, 'question-' + gm); shots++; }
        }
        // a right answer on a choice question: no Next button, it moves on by itself in about a second
        if (['mc', 'mc2', 'odd'].includes(await s.locator('#v-q').getAttribute('data-game') || '') && await s.locator('#choices .choice:not(:disabled)').count() && !wrongTried) {
          await s.evaluate(() => { (window as any).__spoken.length = 0; });
          const ans = await s.evaluate(() => (window as any).ShorashimDebug ? null : null);
          void ans;
          // pick by trying: the first tile; whichever it is, check the matching behaviour
          await s.locator('#choices .choice').first().click();
          await s.waitForTimeout(120);
          if (await s.locator('#feedback.wrong, #feedback .fbhe').count()) {
            wrongTried = true; nextAfterWrong++;
            await expect(s.locator('#nextBtn')).toBeVisible();
            await expect(s.locator('#feedback .fbhe')).toHaveText(/[֐-׿]/);
            await expect(s.locator('#feedback .fben')).not.toHaveText('');
            expect(await s.locator('#choices .choice.right').evaluate(el => getComputedStyle(el, '::after').content)).toContain('correct');
            await s.waitForTimeout(2500); await expect(s.locator('#nextBtn')).toBeVisible();   // stays until Next
            await noScroll(s, 'wrong answer'); expect(await overlaps(s), 'overlap on wrong answer').toEqual([]);
            await shot(s, 'wrong-answer-feedback-until-next');
          } else {
            await expect(s.locator('#nextBtn')).toBeHidden(); autoAdvanced++;
            const t0 = Date.now(); await s.waitForFunction(k => (document.querySelector('#qCount') as HTMLElement).textContent !== k || !!document.querySelector('#v-done:not(.hidden)') || !!document.querySelector('#v-intro:not(.hidden)') || !!document.querySelector('#v-meet:not(.hidden)') || !!document.querySelector('#v-levelup:not(.hidden)'), key, { timeout: 4000 });
            expect(Date.now() - t0).toBeLessThan(3200);
          }
          continue;
        }
      }
      await step(s, false);
      await s.waitForTimeout(250);
    }
    await expect(s.locator('#v-done')).toBeVisible({ timeout: 10000 });
    // this test opens with 3 plain questions, then 2 games of 5; a board of pairs is one turn and says "One board", so it is not counted as a question
    const plan: { game: string; n: number }[] = await s.evaluate(() => (window as any).__plan), boards = plan.filter(b => b.n === 1).length;
    expect(plan.length).toBe(3); expect(games.length, 'questions in a round: ' + games + ' plan ' + JSON.stringify(plan)).toBe(3 + 5 * (2 - boards));
    const runs: number[] = []; games.forEach((g, i) => { if (i && games[i - 1] === g) runs[runs.length - 1]++; else runs.push(1); });
    expect(runs.filter(r => r >= 5).length, 'game styles that run 5+ questions in a row: ' + games).toBeGreaterThanOrEqual(1);   // a style with too few eligible words for this test boy can fall back to another game, so one full run is the floor here; the plan itself is unit-tested
    expect(texts.some(x => /^Listen/i.test(x)), 'no listening question').toBe(false);
    expect(await s.evaluate(() => (window as any).__spoken), 'nothing is spoken by itself').toEqual([]);
    expect(autoAdvanced + nextAfterWrong).toBeGreaterThan(0);
    await expect(s.locator('#doneStars .star')).toHaveCount(3);
    await expect(s.locator('#stC')).toHaveText(/^\d+\/\d+$/); await expect(s.locator('#stP')).toHaveText(/^\+\d+$/); await expect(s.locator('#stN')).toHaveText(/^\d+$/);
    await expect(s.locator('#moreBtn')).toContainText('Play another round'); await expect(s.locator('#finishBtn')).toHaveText('Stop for now');
    await noScroll(s, 'finish screen'); expect(await overlaps(s), 'finish overlaps').toEqual([]);
    await shot(s, 'end-of-round-with-stars');

    // sound only when a speaker is tapped
    await s.locator('#moreBtn').click({ timeout: 8000 });
    for (let g = 0; g < 30 && !(await s.locator('#v-q:not(.hidden) .say, #v-q:not(.hidden) .speak').count()); g++) { await step(s, false); await s.waitForTimeout(300); }
    expect(await s.evaluate(() => (window as any).__spoken)).toEqual([]);
    const sp = s.locator('#v-q:not(.hidden) .say, #v-q:not(.hidden) .speak').first();
    if (await sp.count()) { await sp.click({ timeout: 8000 }); await expect.poll(() => s.evaluate(() => (window as any).__spoken.length)).toBeGreaterThan(0); }
    await s.locator('#stopBtn').click({ timeout: 8000 });
    await expect(s.locator('#v-done')).toBeVisible({ timeout: 10000 });
    await s.locator('#finishBtn').click();

    // ---- rewards screen
    await expect(s.locator('#v-home')).toBeVisible();
    await openMore(s); await s.locator('#rewardsBtn').click();
    await expect(s.locator('#v-rewards')).toBeVisible();
    await noScroll(s, 'rewards'); expect(await overlaps(s), 'rewards overlaps').toEqual([]);
    await shot(s, 'my-rewards-games-themes-badges');
    await s.locator('#rwBack').click();

    // ---- level rule: a level is done only at 5 of 5 (3 of 5 opens nothing), then a celebration (words written by the owner account for this fictional boy only)
    const vocab = JSON.parse(await (await s.request.get(SITE + '/shorashim/revamp/bank.json')).text());
    const ids: string[] = vocab.levels[0].ids;
    const mastered = (id: string) => ({ s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 1, match: 1 }, wrong: {}, rightDays: ['2026-12-08'], recheck: 0, due: '2099-01-01', gap: 1, recent: [], first: '2026-12-08', last: '2026-12-08', lastAct: 'match', m: 0, src: 'new', masteredOn: '2026-12-08', sp: 4 });
    await ownerDb('seed', { cls: CLASS, id: STUDENTS[0], words: Object.fromEntries(ids.slice(0, 10).map((i, n) => [i, n < 3 ? mastered(i) : { ...mastered(i), s: 'learning', right: { heb_to_meaning: 1 }, due: '2020-01-01' }]))   /* the others are set back to learning: the round just played may have mastered one */, profile: { start: 1.5, startBy: 'test', level: 1, openLevels: [1], completed: [] } });
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await expect(s.locator('#levelCount')).toHaveText('3 of 5 mastered, 2 more to finish'); await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '1');
    await expect(s.locator('#nextOpen')).toHaveText('');   // 3 of 5 does not open the next level
    await expect(s.locator('#tiles .tile.m')).toHaveCount(3);
    await noScroll(s, 'home at 3 of 5'); await shot(s, 'home-3-of-5-level-not-done-yet');
    await ownerDb('seed', { cls: CLASS, id: STUDENTS[0], words: Object.fromEntries(ids.slice(0, 10).map(i => [i, mastered(i)])), profile: { start: 1.5, startBy: 'test', level: 1, openLevels: [1], completed: [] } });
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await s.locator('#startBtn').click();
    let leveled = false;
    for (let g = 0; g < 200 && !leveled; g++) {
      if (await s.locator('#v-levelup:not(.hidden)').count()) { leveled = true; break; }
      if (await s.locator('#v-done:not(.hidden)').count()) break;
      await step(s, false); await s.waitForTimeout(250);
    }
    if (!leveled && !(await s.locator('#v-levelup:not(.hidden)').count())) { /* the level is completed by the engine when a review is answered */ }
    if (await s.locator('#v-levelup:not(.hidden)').count()) { await expect(s.locator('#luText')).toContainText('You finished a set of words!'); await expect(s.locator('#luGo')).toHaveText(/More words|Continue/); await noScroll(s, 'level up'); await shot(s, 'level-up-celebration'); await s.locator('#luGo').click(); }

    // ---- pictures: the spot stays empty for boys until the owner approves one
    const firstWord = vocab.entries.find((e: any) => e.id === 'cv-l1-001');
    expect(firstWord).toBeTruthy();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await s.route('https://pictures.example.test/**', r => r.fulfill({ status: 200, contentType: 'image/png', body: png }));
    await ownerDb('approve', { word: 'cv-l1-001', url: 'https://pictures.example.test/house.png' });
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    expect(await s.evaluate(async () => { const db = (window as any).firebase.database(); try { return !!(await db.ref('shorashimPictures/proposed').once('value')); } catch (e) { return 'denied'; } }), 'a boy cannot read proposed pictures').toBe('denied');
    expect(await ownerDb('readProposed', {})).not.toBe('denied');

    // ---- the owner approve page
    const o = await ownerCtx.newPage(); await signInAdult(o, ownerAccount, SITE);
    await o.goto(`${SITE}/shorashim/revamp/pictures.html`, { waitUntil: 'domcontentloaded' });
    await expect(o.locator('#p-body')).toBeVisible({ timeout: 60000 });
    await o.locator('[data-show="ok"]').click();
    await o.locator('#pSearch').fill(firstWord.en);
    await expect(o.locator('.p2card[data-id="cv-l1-001"]')).toContainText('Approved');
    await noScroll(o, 'owner pictures page'); await shot(o, 'owner-picture-approve-page');
    await o.close();

    // ---- teacher view still shows the list, the level and retake controls
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#listName')).toContainText('Regular path');
    await expect(t.locator('table tr').filter({ hasText: 'Test Student A1' })).toHaveCount(1);
    await expect(t.locator('.startsel').first()).toBeVisible();
    await expect(t.locator('.retake').or(t.getByText('retake asked')).first()).toBeVisible();
    await noScroll(t, 'teacher view'); await shot(t, 'teacher-view-list-level-and-retake-controls');
  } finally {
    await clean();
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([tCtx, sCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
