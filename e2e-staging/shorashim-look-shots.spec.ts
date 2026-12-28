import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { traceIt } from './shorashim-trace';
import { openMore } from './shorashim-nav';

// Screenshots of every boy screen of the Shorashim revamp at 1366x768, named by step, so the look can be compared before and after a restyle.
// Each screen must also fit with no page scrolling. Fictional staging accounts and the run's OWN temporary class.
// Set FTT_SHORASHIM_PREVIEW to the preview address. Screenshots go to FTT_SHORASHIM_SHOTS (default staging-results/shorashim-look-shots).
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-look-shots');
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
const shot = async (p: Page, name: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${name}: the page must not scroll down (${r.h} > ${r.ih})`).toBeLessThanOrEqual(r.ih + 1);
  expect(r.w, `${name}: the page must not scroll sideways`).toBeLessThanOrEqual(r.iw + 1);
  const m = await p.evaluate(() => { const e = document.querySelector('main') as HTMLElement; return { sh: e.scrollHeight, ch: e.clientHeight }; });
  expect(m.sh, `${name}: the work area must not scroll either (${m.sh} > ${m.ch})`).toBeLessThanOrEqual(m.ch + 1);
  n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') });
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

test('Shorashim boy screens: screenshots of every screen, one screen each', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-LOOK'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-look', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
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
        return 'ok';
      }, [fn, args]);
    } finally { await o.close(); }
  };
  const clean = () => ownerDb('clean', { cls: CLASS, ids: STUDENTS }).catch(e => console.warn('cleanup failed', e));
  await clean();
  try {
    const t = await tCtx.newPage(), s = await sCtx.newPage();
    for (const p of [t, s]) p.on('dialog', d => d.accept().catch(() => undefined));
    await s.addInitScript(() => { try { window.speechSynthesis.speak = () => undefined; } catch (_) { /* no speech */ } });
    await signInAdult(t, teacherAccount, SITE);
    await signInBoy(s, alef[0], CLASS);
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    // (the switch that was here is gone: the class's open/close on Teacher Home decides, and the temporary class is open)

    // his own word bank: level 1 has 6 mastered, 3 learning, 1 needing practice and the rest new; level 2 has 4 mastered
    const vocab = JSON.parse(await (await s.request.get(SITE + '/shorashim/revamp/bank.json')).text());
    const L1: string[] = vocab.levels[0].ids, L2: string[] = vocab.levels[1].ids;
    const rec = (state: string, on?: string) => ({ s: state, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, wrong: state === 'needs' ? { heb_to_meaning: 1 } : {}, rightDays: ['2026-12-01'], recheck: 0, due: state === 'mastered' ? '2099-01-01' : '2026-12-08', gap: 1, recent: [], first: '2026-12-01', last: '2026-12-08', lastAct: 'match', m: 0, src: 'new', ...(on ? { masteredOn: on } : {}) });
    const seeded: Record<string, any> = {};
    L1.slice(0, 6).forEach((id, i) => { seeded[id] = rec('mastered', '2026-12-0' + (i + 1)); });
    L1.slice(6, 9).forEach(id => { seeded[id] = rec('learning'); }); seeded[L1[9]] = rec('needs');
    L2.slice(0, 4).forEach(id => { seeded[id] = rec('mastered', '2026-12-07'); });
    await ownerDb('seed', { cls: CLASS, id: STUDENTS[0], words: seeded, profile: { start: 1, startBy: 'test', placedAt: 1, level: 1, openLevels: [1], completed: [] } });

    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });
    await s.waitForTimeout(600);
    await shot(s, 'home');

    // ---- My Words Wall
    await openMore(s); await s.locator('#wallBtn').click(); await expect(s.locator('#v-wall')).toBeVisible();
    await shot(s, 'words-wall');
    await s.locator('#wallBox .wtile').first().click({ position: { x: 14, y: 14 } });
    await shot(s, 'words-wall-tile-flipped');
    await s.locator('#wallBack').click(); await expect(s.locator('#v-home')).toBeVisible();

    // ---- Speed run
    await openMore(s); await s.locator('#speedBtn').click(); await expect(s.locator('#v-speedpick')).toBeVisible();
    await shot(s, 'speed-run-pick');
    await s.locator('.speedn[data-n="10"]').click(); await expect(s.locator('#v-speed')).toBeVisible();
    await shot(s, 'speed-run-question');
    for (let i = 0; i < 10; i++) {
      await expect(s.locator('#speedCount')).toHaveText(`Word ${i + 1} of 10`, { timeout: 8000 });
      const he = (await s.locator('#speedPrompt .he').textContent()) || '';
      const ids = Object.keys(seeded).concat(L1, L2).filter(id => (vocab.entries.find((e: any) => e.id === id) || {}).he === he);
      const dataIds: string[] = await s.locator('#speedChoices .choice').evaluateAll(els => els.map((e: any) => e.dataset.id));
      const right = dataIds.find(d => ids.includes(d)) || dataIds[0];
      await s.locator(`#speedChoices .choice[data-id="${i === 2 ? dataIds.find(d => d !== right) : right}"]`).click();
    }
    await expect(s.locator('#v-speeddone')).toBeVisible({ timeout: 15000 });
    await shot(s, 'speed-run-finish');
    await s.locator('#speedHome').click(); await expect(s.locator('#v-home')).toBeVisible();

    // ---- a round: a shot of every different game that shows up, the word intro and the answered state
    await s.locator('#startBtn').click();
    const seenGames = new Set<string>(); let answeredShot = false, introShot = false;
    for (let g = 0; g < 80; g++) {
      if (await s.locator('#v-done:not(.hidden)').count()) break;
      if (await s.locator('#v-levelup:not(.hidden)').count()) { await shot(s, 'level-complete'); await s.locator('#luGo').click(); continue; }
      if (await s.locator('#v-meet:not(.hidden)').count()) { await s.locator('#meetGo').click().catch(() => undefined); continue; }   // Meet the shoresh
      if (await s.locator('#v-review:not(.hidden)').count()) { await s.locator('#rvSkip').click().catch(() => undefined); continue; }   // quick review
      if (await s.locator('#v-intro:not(.hidden)').count()) {
        if (!introShot) { introShot = true; await s.waitForTimeout(300); await shot(s, 'new-word-card-front'); }
        if (await s.locator('#fcFlip').count()) await s.locator('#fcFlip').click().catch(() => undefined);
        await s.locator('#introBox [data-bi]').last().click(); continue;
      }
      if (!(await s.locator('#v-q:not(.hidden)').count())) { await s.waitForTimeout(150); continue; }
      const game = (await s.locator('#v-q').getAttribute('data-game')) || 'mc';
      if (await s.evaluate(() => { const b = document.querySelector('#nextBtn:not(.hidden)') as HTMLElement | null; if (b) b.click(); return !!b; })) continue;
      if (!seenGames.has(game) && seenGames.size < 9) { seenGames.add(game); await s.waitForTimeout(250); await shot(s, 'round-game-' + game); }
      if (game === 'trace') { await traceIt(s); continue; }
      await s.evaluate(() => {
        const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 2 && r.height > 2 && !(e as HTMLButtonElement).disabled; };
        const board = document.querySelector('#gameBoard:not(.hidden)'); const click = (e: Element | undefined) => { if (e) (e as HTMLElement).click(); return !!e; };
        if (board) {
          const dd = board?.querySelector('.ddword:not(.gone)') as HTMLElement | null; if (dd) { const w = (window as any).__spoken, n = Array.isArray(w) ? w.length : 0; dd.click(); (board!.querySelector('.ddslot[data-id="' + dd.dataset.id + '"] .ddplace') as HTMLElement).click(); if (Array.isArray(w)) w.length = n; return; }   // drag and drop: it says the word he placed (the owner asked for that)
          const bi = Array.from(board.querySelectorAll('[data-bi]')).filter(vis); if (click(bi[0])) return;
          if (click(Array.from(board.querySelectorAll('.tfyes, .tfno')).filter(vis)[0])) return;
          const down = Array.from(board.querySelectorAll('.mc.down')).filter(vis); if (down.length) { click(down[Math.floor(Math.random() * down.length)]); return; }
          const sp = board.querySelector('#spotCheck'); if (sp && vis(sp)) { click(sp); return; }
          const tg = Array.from(board.querySelectorAll('.target:not(.right):not(.wrong)')).filter(vis); if (tg.length) { click(tg[0]); return; }
          const ch = Array.from(board.querySelectorAll('.choice')).filter(vis); if (ch.length) { click(ch[0]); return; }
        }
        const m = document.querySelector('#matchBoard:not(.hidden)');
        if (m) { const a = Array.from(m.querySelectorAll('#matchHe .choice:not(.done)')).filter(vis); const b = Array.from(m.querySelectorAll('#matchEn .choice:not(.done)')).filter(vis); const w = window as any; w.__mi = (w.__mi || 0) + 1; if (a[0] && b.length) { click(a[0]); click(b[(w.__mi - 1) % b.length]); } return; }
        const c = Array.from(document.querySelectorAll('#choices .choice')).filter(vis); if (c.length) click(c[0]);
      });
      if (!answeredShot && game === 'mc') { answeredShot = true; await s.waitForTimeout(250); await shot(s, 'round-answered-feedback'); }
      await s.waitForTimeout(120);
    }
    await expect(s.locator('#v-done')).toBeVisible({ timeout: 30000 });
    await s.waitForTimeout(400);
    await shot(s, 'round-finish');
    await s.locator('#finishBtn').click(); await expect(s.locator('#v-home')).toBeVisible();

    // ---- rewards and play with friends
    await openMore(s); await s.locator('#rewardsBtn').click(); await expect(s.locator('#v-rewards')).toBeVisible();
    await shot(s, 'rewards');
    await s.locator('#rwBack').click(); await expect(s.locator('#v-home')).toBeVisible();
    await openMore(s); await s.locator('#friendsBtn').click(); await expect(s.locator('#v-friends')).toBeVisible();
    await s.waitForTimeout(800);
    await shot(s, 'play-with-friends');
  } finally {
    await clean();
    try { if (ownClass) tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([tCtx, sCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
