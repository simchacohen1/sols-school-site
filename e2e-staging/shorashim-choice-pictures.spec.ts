import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore } from './shorashim-nav';

// Shorashim pictures on the English answers (owner 2026-12-20). In every Hebrew-to-English multiple choice (word check, round
// questions, word race, speed run) each answer shows the approved picture of ITS OWN word beside the meaning, the same size on every
// answer, with its own 🔊 that only speaks. One answer without a picture, or one picture that fails to load: no pictures on that
// question at all (the English and the 🔊 stay).
// The approved pictures are given to the page by the test (the page's own picture read is answered in the browser), so the shared
// staging picture list is never changed. Fictional staging accounts and the run's OWN temporary class.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-choice-pictures-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = (name: string) => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === name);
const boyA1 = boy('Test Student A1') || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF'), boyA2 = boy('Test Student A2');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !boyA1 || !boyA2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
const A1 = 'test_student_alef', A2 = 'test_student_alef2';
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const noScroll = async (p: Page, what: string) => {
  const r = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(r.h, `${what}: no scrolling down`).toBeLessThanOrEqual(r.ih + 1); expect(r.w, `${what}: no scrolling sideways`).toBeLessThanOrEqual(r.iw + 1);
};
// nothing in the answers' box may sit on top of anything else (pictures, words, speakers, number badges)
const overlaps = (p: Page, box: string) => p.evaluate(sel => {
  const els = Array.from(document.querySelectorAll(`${sel} .cpic, ${sel} .ctext, ${sel} .say, ${sel} .choice, #qPrompt, #unsureBtn, #skipBtn, #stopBtn`)).filter((e: any) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !e.closest('.hidden'); }) as HTMLElement[];
  const bad: string[] = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(), w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 2 && h > 2) bad.push((a.className || a.id) + ' / ' + (b.className || b.id));
  }
  return bad;
}, box);
/* the home screen fits (boys' report 16-17 Dec 2026: "Play a round" and the top tabs cut off or on top of each other): no buttons,
   tabs or tiles on top of each other or of the site's floating pills, nothing outside the window, and the whole Play a round
   button inside its card, below the tabs */
const homeFits = (p: Page) => p.evaluate(() => {
  const vis = (e: Element) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden') && !e.closest('[data-overlap-ok]'); };
  const els = Array.from(document.querySelectorAll('header.top a, header.top .topstat, #tabs .tab, #tabs a, #tabs button, #v-home button, #v-home .tile, #v-home .mywords, #b3-homework-bar button, .b3rb-btn, #fttGalleryShareButton')).filter(vis) as HTMLElement[];
  const bad: string[] = [], nm = (e: HTMLElement) => e.id || String(e.className).split(' ')[0] || e.tagName;
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(), w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 3 && h > 3) bad.push('OVERLAP ' + nm(a) + ' / ' + nm(b));
  }
  for (const e of els) { const r = e.getBoundingClientRect(); if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push('OUTSIDE ' + nm(e)); }
  const tabs = document.getElementById('tabs')!; if (tabs.scrollWidth > tabs.clientWidth + 1) bad.push('TABS CUT OFF');
  const q = (s: string) => document.querySelector(s)!.getBoundingClientRect(), b = q('#startBtn'), c = q('#v-home .start'), t = q('#tabs');
  if (b.top < t.bottom || b.left < c.left - 1 || b.right > c.right + 1 || b.bottom > c.bottom + 1) bad.push('PLAY A ROUND NOT INSIDE ITS CARD');
  const m = document.querySelector('main')!; if (m.scrollHeight > m.clientHeight + 1) bad.push('PAGE AREA SCROLLS');
  return bad;
});
async function checkHome(p: Page, size: { width: number; height: number }, label: string, shotName?: string) {
  // loaded at this size, like a boy's own screen (the site's Report a bug pill picks its free spot when the page loads)
  await p.setViewportSize(size); await p.reload({ waitUntil: 'domcontentloaded' });
  await expect(p.locator('#v-home')).toBeVisible({ timeout: 45000 }); await p.waitForTimeout(1500);
  await expect(p.locator('#startBtn')).toBeVisible();
  await noScroll(p, `home ${label}`);
  expect(await homeFits(p), `home ${label}`).toEqual([]);
  if (shotName) await shot(p, shotName);
}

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

const EMO = ['1f3e0', '1f4ee', '1f415', '1f4d6', '1f333', '2b50', '1f34e', '1f697', '26bd', '1f388', '1f511', '1f4a7', '1f525', '1f319', '1f381', '1f41f', '1f6aa', '1f4a1', '1f3b5', '1f9f1'];
const emojiOf = (i: number) => EMO[i % EMO.length];
const emojiText = (hex: string) => hex.split('-').map(h => String.fromCodePoint(parseInt(h, 16))).join('');
const BROKEN = 'https://funtorahtools.com/shorashim/revamp/pics/e2e-no-such-picture.png';
type Kind = 'all' | 'half-missing' | 'some-broken';
/* the approved pictures this boy's page will see: every word (all), every other word (half-missing), or every word with every third one a picture file that is not there (some-broken) */
function picturesFor(bank: any, kind: Kind) {
  const map: Record<string, { url: string; at: number }> = {}, want: Record<string, string> = {};
  bank.entries.forEach((e: any, i: number) => {
    if (kind === 'half-missing' && i % 2 === 0) return;
    const url = kind === 'some-broken' && i % 3 === 0 ? BROKEN : 'https://funtorahtools.com/shorashim/revamp/pics/emoji/' + emojiOf(i);
    map[e.id] = { url, at: 1 }; want[e.id] = url === BROKEN ? 'broken' : emojiText(emojiOf(i));
  });
  return { map, want };
}
/* a boy's browser whose page reads exactly these approved pictures (only the picture read is answered here; everything else is the real staging) */
async function boyContext(browser: any, map: any): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript((pics: any) => {
    let real: any;
    Object.defineProperty(window, 'ShorashimStore', { configurable: true, get: () => real, set: v => { real = Object.assign({}, v, { readPictures: async () => pics }); } });
    (window as any).__spoken = []; document.addEventListener('sols-voice', (e: any) => { (window as any).__spoken.push(e.detail.text); });
  }, map);
  return ctx;
}
/* what the answers' box shows: its data-pics, and per answer its id, English, picture (emoji text, an <img>, or nothing) and 🔊 */
const readBox = (p: Page, box: string) => p.evaluate(sel => {
  const b = document.querySelector(sel) as HTMLElement;
  return { pics: b.dataset.pics || '', answers: Array.from(b.querySelectorAll('.cw')).map(cw => {
    const c = cw.querySelector('.choice') as HTMLElement, pic = c.querySelector('.cpic') as HTMLElement | null, r = pic && pic.getBoundingClientRect();
    return { id: c.dataset.id || '', text: (c.textContent || '').trim(), pic: pic ? (pic.dataset.e || (pic.querySelector('img') ? 'img' : '?')) : '', w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, say: (cw.querySelector(':scope > .say') as HTMLElement | null)?.dataset.say || '', sayInside: !!c.querySelector('.say, [data-say]') };
  }) };
}, box);
/* the rule, checked on what is on screen: all pictures (each its own word's, all the same size) or none at all */
async function checkRule(p: Page, box: string, bank: any, want: Record<string, string>, what: string) {
  const byId = new Map<string, any>(bank.entries.map((e: any) => [e.id, e]));
  await p.waitForTimeout(1200);   // a picture file that is not there has failed by now
  const r = await readBox(p, box);
  expect(r.answers.length, what + ': 4 answers').toBe(4);
  const allOk = r.answers.every(a => want[a.id] && want[a.id] !== 'broken');
  for (const a of r.answers) {
    expect(a.text, what + ': the answer text is just the English').toBe(byId.get(a.id).en);
    expect(a.say, what + ': every answer keeps its own 🔊').toBe(byId.get(a.id).en);
    expect(a.sayInside, what + ': the 🔊 is not part of the answer button').toBe(false);
  }
  // a new word shows its picture on the Hebrew word itself (owner 2026-12-23); then no answer shows one, so he still has to read
  // only what he can SEE: a matching board he skipped keeps its pictures while it is hidden
  if (await p.locator('#v-q .hpic:visible, #v-speed .hpic:visible').count()) { expect(r.pics, what + ': the picture is on the Hebrew word, not on the answers').not.toBe('on'); expect(r.answers.every(a => !a.pic), what).toBe(true); return 'hebrew'; }
  if (allOk) {
    expect(r.pics, what + ': every answer has a picture, so they show').toBe('on');
    for (const a of r.answers) expect(a.pic, what + ': ' + a.id + ' shows the picture of its own word').toBe(want[a.id]);
    const sizes = new Set(r.answers.map(a => a.w + 'x' + a.h)); expect(sizes.size, what + ': the same picture size on every answer').toBe(1);
    expect(r.answers[0].w, what + ': the picture is a real size').toBeGreaterThanOrEqual(40);
  } else {
    expect(r.pics, what + ': one answer has no (working) picture, so none show').toBe('off');
    for (const a of r.answers) expect(a.pic, what + ': no picture on ' + a.id).toBe('');
  }
  return allOk ? 'on' : 'off';
}
/* press the 🔊 of every answer: it speaks that English and answers nothing */
async function speakersOnly(p: Page, box: string) {
  const speed = box === '#speedChoices', countSel = speed ? '#speedCount' : '#qCount', promptSel = speed ? '#speedPrompt' : '#qPrompt';
  const before = await p.locator(countSel).textContent(), prompt = await p.locator(promptSel).innerText();
  const says = p.locator(`${box} .cw > .say`);
  for (let i = 0; i < await says.count(); i++) await says.nth(i).click();
  await p.waitForTimeout(600);
  const spoken: string[] = await p.evaluate(() => (window as any).__spoken.slice(-4));
  const r = await readBox(p, box);
  expect(spoken, 'each 🔊 spoke its own English').toEqual(r.answers.map(a => a.say));
  await expect(p.locator(`${box} .choice:disabled`), 'no answer was given by a 🔊').toHaveCount(0);
  await expect(p.locator(`${box} .choice.sel, ${box} .choice.right, ${box} .choice.wrong`)).toHaveCount(0);
  expect(await p.locator(countSel).textContent(), 'still the same question').toBe(before);
  expect(await p.locator(promptSel).innerText()).toBe(prompt);
}
/* the word check: right on the words of levels 1 and 2, "Not sure" from level 3 on, checking the first `count` Hebrew-to-English questions' pictures as it goes */
async function wordCheck(p: Page, bank: any, want: Record<string, string>, count: number, label: string, shots: boolean) {
  await p.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(p.locator('#v-home')).toBeVisible({ timeout: 45000 }); await openMore(p); await p.locator('#retestBtn').click(); await p.locator('#rstartBtn').click();
  const seen: string[] = [];
  for (let i = 0; i < 200; i++) {
    await p.waitForFunction(() => !!document.querySelector('#v-pdone:not(.hidden)') || (!!document.querySelector('#v-q:not(.hidden)') && !!document.querySelector('#choices .choice:not([disabled])')), null, { timeout: 20000 });
    if (await p.locator('#v-pdone:not(.hidden)').count()) break;
    const hebToEn = (await p.locator('#qPrompt .he').count()) > 0;
    if (hebToEn && seen.length < count) {
      await expect(p.locator('#qPrompt .he'), 'the Hebrew word stays at the top').toBeVisible();
      const r = await checkRule(p, '#choices', bank, want, `${label} word check ${seen.length + 1}`); seen.push(r);
      if (shots && seen.length === 1) {
        await speakersOnly(p, '#choices');
        for (const size of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }]) { await p.setViewportSize(size); await p.waitForTimeout(300); await noScroll(p, `word check ${size.width}x${size.height}`); expect(await overlaps(p, '#choices'), `word check ${size.width}x${size.height}`).toEqual([]); if (label === 'all' && size.width === 1920) await shot(p, `${label}-word-check-pictures-${r}-1920x1080`); }
        await p.setViewportSize({ width: 1366, height: 768 });
        await shot(p, `${label}-word-check-pictures-${r}-1366x768`);
      }
      if (shots && r === 'off' && !seen.slice(0, -1).includes('off')) await shot(p, `${label}-word-check-pictures-hidden`);
    }
    const byHe = new Map<string, any>(bank.entries.map((e: any) => [e.he, e])), he = await p.locator('#qPrompt .he').allTextContents(), en = await p.locator('#qPrompt .en').allTextContents();
    const ids: string[] = await p.locator('#choices .choice').evaluateAll(b => b.map((x: any) => x.dataset.id));
    const word = he[0] ? byHe.get(he[0]) : bank.entries.find((e: any) => ids.includes(e.id) && e.en === en[0]);
    const level = word ? bank.levels.findIndex((l: any) => l.ids.includes(word.id)) + 1 : 99;
    if (level < 3 && ids.includes(word.id)) await p.locator(`#choices .choice[data-id="${word.id}"]`).click(); else await p.locator('#unsureBtn').click();
    await p.waitForTimeout(450);
    if (seen.length >= count && label !== 'all') return seen;   // the other boys only need the checks; their test is left unfinished
  }
  await expect(p.locator('#v-pdone')).toBeVisible({ timeout: 20000 });
  return seen;
}

test('pictures on the English answers: own picture each, same size, 🔊 only speaks; none when one is missing or broken', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  const ownClass = !process.env.FTT_SHORASHIM_CLASS;
  if (ownClass) { try { tempClass('delete', 'TEST-SHORASHIM-CHOICEPICS'); } catch (_) { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_CLASS || tempClass('create', '--name', 'shorashim-choicepics', '--student', A1, '--student', A2, '--teacher', teacherAccount.uid);
  const bank = await (await fetch(SITE + '/shorashim/revamp/bank.json?v=' + Date.now())).json();
  const ownerCtx = await browser.newContext();
  const o = await ownerCtx.newPage(); await signInAdult(o, ownerAccount, SITE); await o.goto(SITE + '/', { waitUntil: 'load' });
  await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 }); await o.waitForTimeout(1000);
  const clear = () => o.evaluate(async ([cls, ids]: any) => { for (const id of ids) await (window as any).firebase.database().ref(`shorashimPath/b3-2026/${cls}/students/${id}`).remove().catch(() => undefined); await (window as any).firebase.database().ref(`shorashimPath/b3-2026/${cls}/settings`).remove().catch(() => undefined); }, [CLASS, [A1, A2]] as any);
  const ctxs: BrowserContext[] = [];
  try {
    await clear();
    // ---- boy 1: every word has a picture
    const all = picturesFor(bank, 'all');
    const c1 = await boyContext(browser, all.map); ctxs.push(c1);
    const s = await c1.newPage(); await signInBoy(s, boyA1!, CLASS);
    const seen1 = await wordCheck(s, bank, all.want, 4, 'all', true);
    expect(seen1, 'the word check showed pictures').toEqual(['on', 'on', 'on', 'on']);
    await s.locator('#pgoBtn').click(); await expect(s.locator('#v-home')).toBeVisible();
    // ---- the main Shorashim screen fits: 1366x768, 1920x1080, a 1366x768 Chromebook zoomed to 125%, and under the homework bar
    await checkHome(s, { width: 1366, height: 768 }, '1366x768', 'home-1366x768');
    await checkHome(s, { width: 1920, height: 1080 }, '1920x1080', 'home-1920x1080');
    await checkHome(s, { width: 1093, height: 526 }, '1093x526 (125% zoom)', 'home-1093x526-zoomed');
    await s.goto(`${SITE}/shorashim/revamp/index.html?hw=e2eHomeFit&hwItem=e2eItem`, { waitUntil: 'domcontentloaded' });   // only looked at: no practice is done, so nothing is ticked
    await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 }); await expect(s.locator('#b3-homework-bar')).toBeVisible();
    await checkHome(s, { width: 1366, height: 768 }, '1366x768 under the homework bar', 'home-1366x768-homework-bar');
    await checkHome(s, { width: 1093, height: 526 }, '1093x526 under the homework bar');
    await s.setViewportSize({ width: 1366, height: 768 });
    await s.goto(`${SITE}/shorashim/revamp/index.html`, { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home')).toBeVisible({ timeout: 45000 });

    // ---- a round: the multiple choice (and a word race, if one comes) show the pictures; the 🔊 only speaks
    await s.locator('#startBtn').click();
    let mc = 0, race = 0, spoke = false;
    for (let i = 0; i < 160 && mc < 2; i++) {
      await s.waitForTimeout(250);
      if (await s.locator('#v-meet:not(.hidden)').count()) { await s.locator('#meetGo').click(); continue; }
      if (await s.locator('#v-review:not(.hidden)').count()) { await s.locator('#rvSkip').click(); continue; }
      if (await s.locator('#v-levelup:not(.hidden)').count()) { await s.locator('#luGo').click(); continue; }
      if (await s.locator('#v-done:not(.hidden)').count()) { await s.locator('#moreBtn').click(); continue; }
      if (!(await s.locator('#v-q:not(.hidden)').count())) continue;
      if (await s.locator('#nextBtn:not(.hidden)').count()) { await s.locator('#nextBtn').click(); continue; }
      const game = await s.locator('#v-q').getAttribute('data-game');
      if (game === 'mc' && await s.locator('#choices .choice:not(:disabled)').count() === 4) {
        mc++;
        await expect(s.locator('#qPrompt .he'), 'the Hebrew word stays at the top').toBeVisible();
        expect(await checkRule(s, '#choices', bank, all.want, 'round question ' + mc)).toMatch(/^(on|hebrew)$/);
        if (!spoke) {
          await speakersOnly(s, '#choices'); spoke = true;
          for (const size of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }]) { await s.setViewportSize(size); await s.waitForTimeout(300); await noScroll(s, `round question ${size.width}x${size.height}`); expect(await overlaps(s, '#choices'), `round question ${size.width}x${size.height}`).toEqual([]); await shot(s, `all-round-question-pictures-on-${size.width}x${size.height}`); }
        }
        const he = (await s.locator('#qPrompt .he').textContent() || '').trim(), ids = await s.locator('#choices .choice').evaluateAll(b => b.map((x: any) => x.dataset.id));
        const right = ids.find(id => bank.entries.find((e: any) => e.id === id)?.he === he) || ids[0];
        await s.locator(`#choices .choice[data-id="${right}"]`).click();
        if (mc === 1) { await s.waitForTimeout(250); await shot(s, 'all-round-right-answer-with-pictures'); }
        await s.waitForTimeout(1300);
        continue;
      }
      if (game === 'race' && await s.locator('#gameBoard .choices.rc .cw.hasSay').count() === 4) {
        race++;
        expect(await checkRule(s, '#gameBoard .choices.rc', bank, all.want, 'word race ' + race)).toMatch(/^(on|hebrew)$/);
        if (race === 1) await shot(s, 'all-word-race-pictures-on');
      }
      // any other game: skip it (a different game comes in its place), or play it the simple way
      if (await s.locator('#skipBtn:not(.hidden):not(:disabled)').count() && game !== 'mc') { await s.locator('#skipBtn').click(); continue; }
      await s.evaluate(() => {
        const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 2 && r.height > 2 && !(e as HTMLButtonElement).disabled; };
        const q = (sel: string) => Array.from(document.querySelectorAll(sel)).filter(vis)[0] as HTMLElement | undefined;
        const dd = document.querySelector('#gameBoard:not(.hidden)')?.querySelector('.ddword:not(.gone)') as HTMLElement | null; if (dd) { const w = (window as any).__spoken, n = Array.isArray(w) ? w.length : 0; dd.click(); (document.querySelector('#gameBoard:not(.hidden)')!.querySelector('.ddslot[data-id="' + dd.dataset.id + '"] .ddplace') as HTMLElement).click(); if (Array.isArray(w)) w.length = n; return; }   // drag and drop: it says the word he placed (the owner asked for that)
        (q('#gameBoard:not(.hidden) [data-bi]') || q('#gameBoard:not(.hidden) .tfyes') || q('#gameBoard:not(.hidden) .mc.down') || q('#gameBoard:not(.hidden) #spotCheck') || q('#gameBoard:not(.hidden) .target:not(.right):not(.wrong)') || q('#gameBoard:not(.hidden) .choice') || q('#matchHe .choice:not(.done)') || q('#matchEn .choice:not(.done)') || q('#choices .choice'))?.click();
      });
    }
    expect(mc, 'two multiple choice questions with pictures in rounds').toBeGreaterThanOrEqual(2);
    // ---- speed run (his own words): the same pictures
    for (let i = 0; i < 20 && !(await s.locator('#v-done:not(.hidden)').count()); i++) {
      if (await s.locator('#v-meet:not(.hidden)').count()) await s.locator('#meetGo').click();
      else if (await s.locator('#v-levelup:not(.hidden)').count()) await s.locator('#luGo').click();
      else if (await s.locator('#stopBtn:visible').count()) await s.locator('#stopBtn').click();
      await s.waitForTimeout(400);
    }
    await expect(s.locator('#v-done')).toBeVisible({ timeout: 15000 }); await s.locator('#finishBtn').click(); await expect(s.locator('#v-home')).toBeVisible();
    await openMore(s); await s.locator('#speedBtn').click(); await s.locator('.speedn[data-n="10"]').click();
    await expect(s.locator('#v-speed')).toBeVisible();
    expect(await checkRule(s, '#speedChoices', bank, all.want, 'speed run')).toMatch(/^(on|hebrew)$/);
    await speakersOnly(s, '#speedChoices');
    await shot(s, 'all-speed-run-pictures-on');
    await s.locator('#speedStop').click();

    // ---- boy 2: every other word has no picture: a question shows pictures only when all 4 answers have one
    const half = picturesFor(bank, 'half-missing');
    const c2 = await boyContext(browser, half.map); ctxs.push(c2);
    const s2 = await c2.newPage(); await signInBoy(s2, boyA2!, CLASS);
    const seen2 = await wordCheck(s2, bank, half.want, 8, 'missing', true);
    expect(seen2, 'a question with a missing picture showed none').toContain('off');
    await c2.close(); ctxs.pop();

    // ---- boy 2 again: every third word's picture file is not there: a question with one of those shows none
    const broken = picturesFor(bank, 'some-broken');
    const c3 = await boyContext(browser, broken.map); ctxs.push(c3);
    const s3 = await c3.newPage(); await signInBoy(s3, boyA2!, CLASS);
    const seen3 = await wordCheck(s3, bank, broken.want, 12, 'broken', true);
    expect(seen3, 'a question with a picture that did not load showed none').toContain('off');
  } finally {
    for (const c of ctxs) await c.close().catch(() => undefined);
    await clear().catch(e => console.warn('cleanup failed', e));
    await ownerCtx.close().catch(() => undefined);
    if (ownClass) { try { tempClass('delete', CLASS); } catch (e) { console.warn('could not delete', CLASS, e); } }
  }
});
