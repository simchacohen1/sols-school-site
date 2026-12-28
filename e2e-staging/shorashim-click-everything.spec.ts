import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore } from './shorashim-nav';

// Shorashim boy page: click EVERY button and card on the home and game screens. Each one must be reachable (nothing sits on top of it)
// and must do something: open its screen, play the sound, or show what it is for (Booklet and Perakim open their own words).
// Also "Skip this activity": it moves to a different game style in the same round, counts as neither right nor wrong, is saved per style, and the teacher sees it.
// Fictional staging accounts and the run's OWN temporary class. Set FTT_SHORASHIM_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-click-everything-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || alef.length < 1 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const STUDENTS = ['test_student_alef'];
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
// no visible control or text box may sit on top of another one
const overlaps = (p: Page) => p.evaluate(() => {
  // a long list scrolls inside its own box: only the part of a row that is really on screen counts
  const seen = (e: Element) => { const r = e.getBoundingClientRect(), l = e.parentElement && e.parentElement.closest('.knowbox, .allbox, .prlist, .prsheets'); if (!l) return r; const q = l.getBoundingClientRect(); return { left: Math.max(r.left, q.left), top: Math.max(r.top, q.top), right: Math.min(r.right, q.right), bottom: Math.min(r.bottom, q.bottom) }; };
  const els = Array.from(document.querySelectorAll('button, .choice, .say, .target, .tab, .tile, .sidecard, .feedback, .progress, .hud, .qsub, .gprompt, .prompt, .status')).filter((e: any) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden') && !e.closest('[data-overlap-ok]');
  }) as HTMLElement[];
  const bad: string[] = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    if (a.closest('.arena') && b.closest('.arena')) continue;
    const x = seen(a), y = seen(b);
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 3 && h > 3) bad.push((a.className || a.tagName) + ' / ' + (b.className || b.tagName));
  }
  return bad;
});
// every visible button, link and card on the screen must be reachable: the thing under its centre is itself (or part of it)
const unreachable = (p: Page) => p.evaluate(() => {
  const sel = 'button, a[href], .tab, .tile[data-id], .c10, [data-hint], .say, .choice, #again';
  const bad: string[] = [];
  Array.from(document.querySelectorAll(sel)).forEach((e: any) => {
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || e.closest('.hidden') || e.disabled || e.closest('.arena')) return;
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(x, y);
    if (!top || !(top === e || e.contains(top) || top.contains(e))) bad.push((e.id ? '#' + e.id : '') + '.' + String(e.className).replace(/\s+/g, '.') + ' "' + (e.textContent || '').trim().slice(0, 20) + '" is covered by ' + (top ? ((top as any).id ? '#' + (top as any).id : '') + '.' + String((top as any).className).replace(/\s+/g, '.') : 'nothing'));
  });
  return bad;
});

test('every button and card on the boy home and game screens does something; Skip this activity works and the teacher sees it', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-CLICK'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-click', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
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
        const base = `shorashimPath/b3-2026/${a.cls}/students/${a.id}`;
        if (f === 'clean') { for (const id of a.ids) await P(`shorashimPath/b3-2026/${a.cls}/students/${id}`).remove().catch(() => undefined); await P(`shorashimPath/b3-2026/${a.cls}/settings`).remove().catch(() => undefined); }
        if (f === 'seed') { await P(base + '/words').update(a.words); await P(base + '/profile').update(a.profile); }
        if (f === 'read') { return JSON.stringify((await P(base + '/' + a.node).once('value')).val() || {}); }
        return 'ok';
      }, [fn, args]);
    } finally { await o.close(); }
  };
  const clean = () => ownerDb('clean', { cls: CLASS, ids: STUDENTS }).catch(e => console.warn('cleanup failed', e));
  await clean();
  try {
    const t = await tCtx.newPage(), s = await sCtx.newPage();
    for (const p of [t, s]) p.on('dialog', d => d.accept().catch(() => undefined));
    // record every spoken word and every message in the top bar, so "it did something" can be checked
    await s.addInitScript(() => {
      (window as any).__spoken = []; (window as any).__statusHits = 0;
      document.addEventListener('sols-voice', (e: any) => { (window as any).__spoken.push(e.detail.text); });
      document.addEventListener('DOMContentLoaded', () => { const st = document.getElementById('status'); if (st) new MutationObserver(() => { (window as any).__statusHits++; }).observe(st, { childList: true, characterData: true, subtree: true }); });
    });
    await signInAdult(t, teacherAccount, SITE);
    await signInBoy(s, alef[0], CLASS);
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    // (the switch that was here is gone: the class's open/close on Teacher Home decides, and the temporary class is open)

    // the boy already took the word check: some words mastered, some learning, one needing work, the rest new
    const vocab = JSON.parse(await (await s.request.get(SITE + '/shorashim/revamp/bank.json')).text());
    const ids: string[] = vocab.levels[0].ids;
    const rec = (state: string) => ({ s: state, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, wrong: state === 'needs' ? { heb_to_meaning: 1 } : {}, rightDays: ['2026-12-08'], recheck: 0, due: state === 'mastered' ? '2099-01-01' : '2026-12-08', gap: 1, recent: [], first: '2026-12-08', last: '2026-12-08', lastAct: 'match', m: 0, src: 'new' });
    const seeded: Record<string, any> = {};
    // a level is 5 words: on level 1 two mastered, one learning, one needs practice, one still new (and some learning words after it)
    ids.slice(0, 2).forEach(i => { seeded[i] = rec('mastered'); }); seeded[ids[2]] = rec('learning'); seeded[ids[3]] = rec('needs'); ids.slice(5, 8).forEach(i => { seeded[i] = rec('learning'); });
    const SAYS: Record<string, string> = { mastered: 'mastered', learning: 'still learning', needs: 'needs practice', '': 'new word' };
    await ownerDb('seed', { cls: CLASS, id: STUDENTS[0], words: seeded, profile: { start: 1, startBy: 'test', placedAt: 1, level: 1, openLevels: [1], completed: [] } });
    const sumCounts = (words: any) => Object.values(words).reduce((tot: number, w: any) => tot + Object.values(w.right || {}).concat(Object.values(w.wrong || {})).reduce((a: number, b: any) => a + Number(b), 0), 0);
    const countsBefore = sumCounts(seeded);

    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await expect(s.locator('#b3-slow-load'), 'the Loading screen goes away').toHaveCount(0);   // it is taken off up to 0.15 seconds after the page is there
    await expect(s.locator('#side')).toBeHidden();   // the level shows once on home: the level card, no side panel
    await noScroll(s, 'home'); expect(await overlaps(s), 'home overlaps').toEqual([]);
    expect(await unreachable(s), 'home: every button and card must be reachable').toEqual([]);

    const mark = (sel: string) => s.evaluate(q => { document.querySelectorAll(q).forEach(e => ((e as HTMLElement).dataset.e2eClicked = '1')); }, sel);
    const hits = () => s.evaluate(() => (window as any).__statusHits as number), spokenN = () => s.evaluate(() => (window as any).__spoken.length as number);
    const statusText = () => s.locator('#status').textContent();
    // click one thing and require that it did something: a message in the top bar, or a sound
    const doesSomething = async (loc: ReturnType<Page['locator']>, what: string, position?: { x: number; y: number }) => {
      const h0 = await hits(), sp0 = await spokenN();
      await loc.click({ timeout: 8000, position });
      await expect.poll(async () => (await hits()) > h0 || (await spokenN()) > sp0, { message: what + ' did nothing', timeout: 4000 }).toBe(true);
    };

    const leftOver = async () => (await s.evaluate(() => Array.from(document.querySelectorAll('#stage button, #stage a[href], #stage [tabindex], header a[href], #tabs a[href], #tabs button')).filter((e: any) => {
      const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && !e.closest('.hidden') && !e.disabled && !e.dataset.e2eClicked;
    }).map((e: any) => e.id || e.className || e.tagName))).sort();
    // ---- tabs: nothing to choose (the teacher chooses the words, owner 2026-12-28); the weekly booklet is a link to SOLS Shoroshim (owner 2026-12-26)
    const tabs = s.locator('#tabs .tab');
    await expect(tabs).toHaveCount(1); await expect(s.locator('[data-tab]')).toHaveCount(0); await expect(s.locator('#solsLink')).toHaveAttribute('href', /sols-shoroshim\/index\.html$/);
    await expect(s.locator('#v-home')).toBeVisible();
    await mark('#tabs .tab');

    // ---- the five word cards of his level: each shows its word and how he is doing (sound only from a speaker button)
    const homeLeft = await leftOver(); expect(homeLeft, 'buttons on home that are clicked below').toEqual(['b3NavHome', 'dictBtn', 'knowBtn', 'moreActs', 'printBtn', 'startBtn']);
    await openMore(s); await noScroll(s, 'more'); expect(await overlaps(s), 'more overlaps').toEqual([]);
    const tiles = s.locator('#tiles .tile');
    await expect(tiles).toHaveCount(5);
    const states: string[] = [];
    for (let i = 0; i < 5; i++) {
      await doesSomething(tiles.nth(i), 'word card ' + (i + 1), { x: 12, y: 12 });   // the corner of the card, away from its small speaker
      const msg = (await statusText()) || '';
      const st = (seeded[(await tiles.nth(i).getAttribute('data-id')) || ''] || { s: '' }).s; states.push(st);
      expect(msg, 'card ' + (i + 1)).toContain(SAYS[st]);
    }
    expect(states.sort(), 'every kind of word was on the screen').toEqual(['', 'learning', 'mastered', 'mastered', 'needs']);
    await mark('#tiles .tile');
    // the little speaker on each learned card
    const tileSay = s.locator('#tiles .tile .say');
    const nSay = await tileSay.count(); expect(nSay).toBeGreaterThan(0);
    for (let i = 0; i < nSay; i++) { const sp0 = await spokenN(); await tileSay.nth(i).click(); await expect.poll(spokenN).toBeGreaterThan(sp0); }
    await mark('#tiles .say');

    // ---- My words (all levels) on the left: one summary, with its stars; the level squares and side cards are only in a game now
    await expect(s.locator('#mwTotal')).toContainText('mastered in all'); await expect(s.locator('#homeStars')).toBeVisible();
    await shot(s, 'home-after-clicking-cards-and-tabs');

    // ---- nothing on the home screen was left unclicked (a new dead button would show up here)
    const left = await leftOver();
    expect(left, 'buttons the screen has that this test has not clicked yet (the rest are clicked below or in the speed-wall spec)').toEqual(['b3NavHome', 'back', 'extraBtn', 'friendsBtn', 'moreBack', 'retestBtn', 'rewardsBtn', 'shoreshBtn', 'speedBtn', 'wallBtn']);

    // ---- Extra games (tracing and memory flip, his own choice), Words I know, Test my level again: each opens its screen and comes back
    for (const [btn, view, back] of [['#extraBtn', '#v-extra', '#extraBack'], ['#knowBtn', '#v-know', '#knowBack'], ['#dictBtn', '#v-dict', '#dictBack'], ['#printBtn', '#v-print', '#prBack'], ['#retestBtn', '#v-rintro', '#rbackBtn']]) {
      if (/extra|retest/.test(btn)) await openMore(s); else if (await s.locator('#v-more').isVisible()) await s.locator('#moreBack').click();
      await s.locator(btn).click(); await expect(s.locator(view), btn + ' opens its screen').toBeVisible();
      expect(await unreachable(s), btn + ': every button reachable').toEqual([]); expect(await overlaps(s), btn + ' overlaps').toEqual([]); await noScroll(s, btn);
      await s.locator(back).click(); await expect(s.locator(btn === '#extraBtn' ? '#v-more' : '#v-home'), back + ' goes back to where he opened it').toBeVisible();
    }
    // Shoresh games are closed until he finishes a level, and the button says so
    await openMore(s); await doesSomething(s.locator('#shoreshBtn'), 'Shoresh games (closed)'); await expect(s.locator('#v-more')).toBeVisible(); await s.locator('#moreBack').click(); await expect(s.locator('#v-home')).toBeVisible();

    // ---- rewards, friends and the two links
    await openMore(s); await s.locator('#rewardsBtn').click();
    await expect(s.locator('#v-rewards')).toBeVisible();
    for (const b of await s.locator('#rwThemes button:not(:disabled)').all()) { await b.click(); await expect(s.locator('#rwThemes .themebtn.cur')).toHaveCount(1); }
    expect(await unreachable(s), 'rewards: every button reachable').toEqual([]);
    await noScroll(s, 'rewards'); await shot(s, 'rewards-screen');
    await s.locator('#rwBack').click(); await expect(s.locator('#v-home')).toBeVisible();
    await openMore(s); await s.locator('#friendsBtn').click();
    await expect(s.locator('#v-friends')).toBeVisible();
    expect(await unreachable(s), 'friends: every button reachable').toEqual([]);
    await noScroll(s, 'friends'); await shot(s, 'play-with-friends-screen');
    await s.locator('#friendsBack').click(); await expect(s.locator('#v-home')).toBeVisible();
    await expect(s.locator('#b3NavHome')).toHaveAttribute('href', /index\.html$/); await expect(s.locator('#b3NavBack')).toBeVisible();   // the shared Back and Home pair
    await expect(s.locator('header .back'), 'the arrow to his levels shows only inside a game or list').toBeHidden();

    // ---- a round: every button on every game screen is reachable, speakers speak, and Skip this activity moves to another style
    await s.locator('#startBtn').click();
    const seen = new Set<string>(); const skippedFrom: string[] = []; let skips = 0, lastKey = '', screens = 0;
    const waitQuestion = async () => {
      for (let g = 0; g < 80; g++) {
        if (await s.locator('#v-done:not(.hidden)').count()) return false;
        if (await s.locator('#v-levelup:not(.hidden)').count()) { await s.locator('#luGo').click(); continue; }
        if (await s.locator('#v-meet:not(.hidden)').count()) { await s.locator('#meetGo').click().catch(() => undefined); continue; }   // Meet the shoresh
        if (await s.locator('#v-review:not(.hidden)').count()) { await s.locator('#rvSkip').click().catch(() => undefined); continue; }   // quick review
        if (await s.locator('#v-intro:not(.hidden)').count()) { if (await s.locator('#fcFlip').count()) await s.locator('#fcFlip').click().catch(() => undefined); await s.locator('#introBox [data-bi]').last().click().catch(() => undefined); await s.waitForTimeout(300); continue; }
        if (await s.locator('#v-q:not(.hidden)').count() && await s.locator('#nextBtn:not(.hidden)').count() === 0) return true;
        if (await s.locator('#nextBtn:not(.hidden)').count()) { await s.locator('#nextBtn').click(); continue; }
        await s.waitForTimeout(250);
      }
      return false;
    };
    while (skips < 2 && await waitQuestion()) {
      const game = (await s.locator('#v-q').getAttribute('data-game')) || '', key = ((await s.locator('#qCount').textContent()) || '') + game;
      if (key === lastKey) { await s.waitForTimeout(300); continue; }
      lastKey = key; screens++;
      // the audit of this game screen
      await expect(s.locator('#skipBtn')).toBeVisible(); await expect(s.locator('#skipBtn')).toBeEnabled();
      await expect(s.locator('#skipBtn')).toHaveText('Skip this activity');
      await expect(s.locator('#unsureBtn')).toBeHidden();
      await noScroll(s, 'question (' + game + ')');
      expect(await overlaps(s), 'overlap on ' + game).toEqual([]);
      expect(await unreachable(s), 'unreachable button on ' + game).toEqual([]);
      seen.add(game);
      for (const sp of await s.locator('#v-q:not(.hidden) .say, #v-q:not(.hidden) #again').all()) {
        if (!(await sp.isVisible())) continue;
        const sp0 = await spokenN(); await sp.click({ timeout: 8000 }); await expect.poll(spokenN, { message: 'a speaker on ' + game }).toBeGreaterThan(sp0);
      }
      if (screens === 1) await shot(s, 'game-screen-with-skip-button-' + game);
      // skip: same question number, same points, nothing marked right or wrong, a different game style
      const qBefore = await s.locator('#qCount').getAttribute('data-n'), pts = await s.locator('#hudPts').textContent();
      await s.locator('#skipBtn').click();
      await expect.poll(async () => ((await s.locator('#v-q').getAttribute('data-game')) || '') + ((await s.locator('#v-q:not(.hidden)').count()) ? 'q' : 'x'), { timeout: 8000 }).not.toBe(game + 'q');
      await waitQuestion();
      skips++; skippedFrom.push(game);
      expect(await s.locator('#qCount').getAttribute('data-n'), 'a skipped question does not move the round on').toBe(qBefore);   // the number itself: a whole-board game shows "One board" instead
      expect(await s.locator('#hudPts').textContent(), 'a skip earns and loses no points').toBe(pts);
      expect(await s.locator('#segs i.ok, #segs i.miss').count(), 'a skip is neither right nor wrong').toBe(0);
      expect(await s.locator('#v-q').getAttribute('data-game'), 'a different game style after the skip').not.toBe(game);
      await shot(s, 'after-skip-a-different-game-' + skips);
    }
    expect(skips, 'two skips were made').toBe(2);
    // finish the round: answer the rest, look at every screen
    for (let g = 0; g < 300; g++) {
      if (await s.locator('#v-done:not(.hidden)').count()) break;
      if (!(await waitQuestion())) break;
      const game = (await s.locator('#v-q').getAttribute('data-game')) || '', key = ((await s.locator('#qCount').textContent()) || '') + game;
      if (key !== lastKey) {
        lastKey = key; seen.add(game);
        expect(await overlaps(s), 'overlap on ' + game).toEqual([]);
        expect(await unreachable(s), 'unreachable button on ' + game).toEqual([]);
        await noScroll(s, 'question (' + game + ')');
        for (const sp of await s.locator('#v-q:not(.hidden) .say, #v-q:not(.hidden) #again').all()) {
          if (!(await sp.isVisible())) continue;
          const sp0 = await spokenN(); await sp.click({ timeout: 8000 }); await expect.poll(spokenN, { message: 'a speaker on ' + game }).toBeGreaterThan(sp0);
        }
      }
      // play it the simple way: whichever answer is first
      await s.evaluate(() => {
        const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 2 && r.height > 2 && !(e as HTMLButtonElement).disabled; };
        const board = document.querySelector('#gameBoard:not(.hidden)'); const click = (e: Element | undefined) => { if (e) (e as HTMLElement).click(); return !!e; };
        if (board) {
          const dd = board?.querySelector('.ddword:not(.gone)') as HTMLElement | null; if (dd) { const w = (window as any).__spoken, n = Array.isArray(w) ? w.length : 0; dd.click(); (board!.querySelector('.ddslot[data-id="' + dd.dataset.id + '"] .ddplace') as HTMLElement).click(); if (Array.isArray(w)) w.length = n; return; }   // drag and drop: it says the word he placed (the owner asked for that)
          const pools = ['[data-bi]', '.tfyes, .tfno', '.mc.down', '#spotCheck', '.target:not(.right):not(.wrong)', '.choice'];
          for (const q of pools) { const l = Array.from(board.querySelectorAll(q)).filter(vis); if (l.length && click(l[0])) return; }
        }
        const m = document.querySelector('#matchBoard:not(.hidden)');
        if (m) { const a = Array.from(m.querySelectorAll('#matchHe .choice:not(.done)')).filter(vis), b = Array.from(m.querySelectorAll('#matchEn .choice:not(.done)')).filter(vis); if (a[0] && b.length) { click(a[0]); click(b[Math.floor(Math.random() * b.length)]); } return; }
        const c = Array.from(document.querySelectorAll('#choices .choice')).filter(vis); if (c.length) click(c[0]);
      });
      await s.waitForTimeout(250);
      if (g > 40) await s.locator('#stopBtn').click().catch(() => undefined);   // enough screens looked at
    }
    await expect(s.locator('#v-done')).toBeVisible({ timeout: 20000 });
    expect(await unreachable(s), 'finish screen: every button reachable').toEqual([]);
    await noScroll(s, 'finish'); await shot(s, 'end-of-round');
    await s.locator('#moreBtn').click(); await waitQuestion();
    await s.locator('#stopBtn').click(); await expect(s.locator('#v-done')).toBeVisible({ timeout: 15000 });
    await s.locator('#finishBtn').click(); await expect(s.locator('#v-home')).toBeVisible();
    await expect(s.locator('#skipBtn')).toBeHidden();

    // ---- the skips were saved per game style (numbers only), and nothing was spoken by itself
    const skipsSaved = JSON.parse(await ownerDb('read', { cls: CLASS, id: STUDENTS[0], node: 'skips' }) as string);
    if (!Object.keys(skipsSaved).length) {   // say WHY nothing was saved: does the staging database accept the boy's write to skips/<style>?
      const probe = await s.evaluate(async (cls: string) => {
        try { const db = (window as any).firebase.database(); const id = sessionStorage.getItem('b3Games_studentId'); await db.ref(`shorashimPath/b3-2026/${cls}/students/${id}/skips/mc`).transaction((n: any) => (Number(n) || 0) + 1); return 'write ok'; } catch (e: any) { return 'write refused: ' + String(e && e.message || e).slice(0, 160); }
      }, CLASS);
      expect(probe, 'nothing was saved for the skips; a direct write by the boy says').toBe('write ok');
    }
    expect(Object.values(skipsSaved).every(v => typeof v === 'number' && (v as number) >= 1)).toBe(true);
    expect(Object.values(skipsSaved).reduce((a: number, b: any) => a + b, 0), 'two skips saved: ' + JSON.stringify(skipsSaved)).toBeGreaterThanOrEqual(2);
    for (const g of skippedFrom) expect(Object.keys(skipsSaved), 'the style he skipped is counted').toContain(g);
    expect(sumCounts(JSON.parse(await ownerDb('read', { cls: CLASS, id: STUDENTS[0], node: 'words' }) as string)), 'right and wrong counts only grow from answers, never from skips').toBeGreaterThanOrEqual(countsBefore);

    // ---- the Home link takes him out of Shorashim
    await s.locator('#b3NavHome').click();
    await expect(s).not.toHaveURL(/\/shorashim\/revamp\//, { timeout: 20000 });

    // ---- the teacher sees which games the boys skip most
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#skipped li').first()).toBeVisible();
    await expect(t.locator('.skiprow'), 'the skip list is fully on screen, not hidden in a scrolling box').toBeInViewport({ ratio: 1 });
    await expect(t.locator('#skipped')).toContainText(/skip/);
    await noScroll(t, 'teacher view'); expect(await overlaps(t), 'teacher overlaps').toEqual([]);
    await shot(t, 'teacher-sees-games-skipped-most');
  } finally {
    await clean();
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([tCtx, sCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
